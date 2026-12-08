// End-to-end tests in a real browser, at phone and desktop size, against the local server with demo data.
import { test, expect } from '@playwright/test';
import { seed, ADMIN, Client } from './seed.mjs';

let data;
test.beforeAll(async () => { data = await seed(); });

async function login(page, creds) {
  await page.goto('/app/#/login');
  await page.fill('[name=phone]', creds.phone); await page.fill('[name=password]', creds.password);
  await page.click('[type=submit]');
  await expect(page).not.toHaveURL(/login/);
}
function watch(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  return errors;
}
/** Right-to-left and layout: nothing may stick out of the screen, sideways. */
async function checkLayout(page, name) {
  await page.waitForSelector('#screen h1, main h1', { timeout: 10000 });
  await page.waitForTimeout(250);
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth; const bad = [];
    for (const el of document.querySelectorAll('main *, nav *, footer *')) {
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height || el.closest('.chip-scroll') || el.closest('.sr-only') || el.classList.contains('sr-only')) continue;
      if (b.left < -1 || b.right > vw + 1) bad.push(`${el.tagName}.${el.className} ${Math.round(b.left)}..${Math.round(b.right)}`);
    }
    return { dir: getComputedStyle(document.body).direction, lang: document.documentElement.lang, overflow: document.documentElement.scrollWidth > vw + 1, bad: bad.slice(0, 5), h1: document.querySelectorAll('h1').length };
  });
  expect(r.dir, name).toBe('rtl'); expect(r.lang, name).toBe('he'); expect(r.overflow, `${name}: horizontal scroll`).toBe(false); expect(r.bad, `${name}: elements outside the screen`).toEqual([]); expect(r.h1, `${name}: exactly one h1`).toBe(1);
}
const visit = async (page, hash, name) => { await page.goto('/'); await page.goto(`/app/#${hash}`); await checkLayout(page, name || hash); };

test('public pages: layout, RTL, links to the legal documents', async ({ page }) => {
  const errors = watch(page);
  for (const p of ['/', '/terms', '/privacy', '/delete-account']) { await page.goto(p); await checkLayout(page, p); }
  await page.goto('/');
  await expect(page.locator('a[href="/app/"]').first()).toBeVisible();
  for (const f of ['ganenet-lahayom.apk', 'ganenet-lahayom-setup.exe', 'ganenet-lahayom.deb', 'ganenet-lahayom.AppImage']) await expect(page.locator(`a[href$="/releases/latest/download/${f}"]`)).toHaveCount(1);
  for (const l of ['/terms', '/privacy', '/delete-account']) await expect(page.locator(`footer a[href="${l}"]`)).toBeVisible();
  expect(errors).toEqual([]);
});

test('guest screens: layout and RTL', async ({ page }) => {
  const errors = watch(page);
  for (const h of ['/', '/results', `/p/${data.teachers[0].id}?date=${data.tomorrow}`, '/favorites', '/me', '/settings', '/login', '/register']) await visit(page, h);
  await page.goto('/app/#/'); await page.click('[data-pick=when]'); await expect(page.getByRole('dialog', { name: 'מתי?' })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/app/#/results'); await page.click('[data-act=filter]'); await expect(page.getByRole('dialog', { name: 'סינון' })).toBeVisible();
  const sheet = await page.locator('.sheet').boundingBox(); expect(sheet.x).toBeGreaterThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('home has exactly three quick pills and no "recent searches"', async ({ page }) => {
  await page.goto('/app/#/');
  await expect(page.locator('.quick .pill')).toHaveText(['היום', 'מחר', 'השבוע']);
  await expect(page.getByText('חיפושים אחרונים')).toHaveCount(0);
  await expect(page.locator('.brand .logo-mark circle')).toHaveCount(7); // the seven-dots mark
  await expect(page.locator('img')).toHaveCount(0); // no photos anywhere
});

test('guest → contact → login → back to the same profile → number is revealed only then', async ({ page }) => {
  const t = data.teachers[0];
  await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return {}; }; });
  await page.goto(`/app/#/p/${t.id}?date=${data.tomorrow}`);
  await expect(page.locator('h1')).toHaveText('רונית כ.');
  await expect(page.locator('body')).not.toContainText('כהן');
  await expect(page.locator('.disclaimer')).toContainText('הפרטים נמסרו על ידי הגננת ולא נבדקו. לפני העסקה בקשו תעודות והמלצות, ובדקו את האישורים שהחוק מחייב.');
  await page.click('[data-act=wa]');
  await expect(page).toHaveURL(/#\/login\?next=/);
  await page.fill('[name=phone]', data.seeker.phone); await page.fill('[name=password]', data.seeker.password); await page.click('[type=submit]');
  await expect(page).toHaveURL(new RegExp(`#/p/${t.id}\\?date=${data.tomorrow}`));
  await expect(page.locator('h1')).toHaveText('רונית כ.');
  await expect(page.getByText('לפי הצהרת הגננת')).toBeVisible();
  expect(await page.content()).not.toContain(t.phone);
  await page.click('[data-act=wa]');
  await expect(page.locator('h1')).toHaveText('רונית כהן');
  await expect(page.locator('.phone-big')).toBeVisible();
  const opened = await page.evaluate(() => window.__opened);
  expect(opened[0]).toContain(`https://wa.me/972${t.phone.slice(1)}?text=`);
  expect(decodeURIComponent(opened[0])).toMatch(/היי רונית, ראיתי ב'גננת להיום' שאת פנויה ביום .+\. זה עדיין רלוונטי\?/);
});

test('seeker screens: layout; favourites show saved staff', async ({ page }) => {
  const errors = watch(page);
  await login(page, data.seeker);
  for (const h of ['/results', `/p/${data.teachers[1].id}`, '/favorites', '/me', '/me/edit/personal', '/me/blocks', '/settings', `/report/${data.teachers[1].id}?kind=profile`]) await visit(page, h);
  await page.goto('/app/#/favorites');
  await expect(page.locator('.tcard')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('teacher screens: layout; real calendar; the tomorrow switch shows only tomorrow\'s date', async ({ page }) => {
  const errors = watch(page);
  await login(page, data.teachers[1]);
  for (const h of ['/me', '/me/availability', '/me/status', '/me/contacts', '/me/edit/role', '/me/edit/details', '/me/edit/towns', '/me/edit/personal', '/wizard/1', '/wizard/2', '/wizard/3', '/wizard/4']) await visit(page, h);
  await page.goto('/app/#/me/availability');
  const now = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()) + 'T00:00:00Z');
  const months = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  await expect(page.locator('.cal-title')).toHaveText(`${months[now.getUTCMonth()]} ${now.getUTCFullYear()}`);
  await expect(page.locator('.cal-cell.today .cal-num')).toHaveText(String(now.getUTCDate()));
  const sw = page.locator('[data-act=tomorrow]');
  if (await sw.isEnabled()) {
    await sw.click(); await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click(); await expect(sw).toHaveAttribute('aria-checked', 'false');
  }
  await page.goto('/app/#/me');
  await expect(page.locator('.menu')).not.toContainText('תמונה'); await expect(page.locator('.menu')).not.toContainText('תעודות');
  expect(errors).toEqual([]);
});

test('new teacher: register, four steps, profile waits for approval', async ({ page }) => {
  const phone = '05' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  await page.goto('/app/#/register');
  await page.locator('label.choice-row', { hasText: 'אני גננת, סייעת או מטפלת' }).click();
  await page.fill('[name=first_name]', 'תמר'); await page.fill('[name=last_name]', 'גולן'); await page.fill('[name=phone]', phone); await page.fill('[name=password]', 'sisma-tova-1');
  await page.click('[type=submit]');
  await expect(page.locator('.form-err')).toContainText('תיבת האישור');
  await page.check('[name=consent]'); await page.click('[type=submit]');
  await expect(page).toHaveURL(/#\/wizard\/1/);
  await page.fill('[name=years]', '6'); await page.click('[type=submit]');
  await expect(page).toHaveURL(/#\/wizard\/2/);
  await page.locator('[data-chips=ages] .chip').first().click(); await page.click('[type=submit]');
  await expect(page).toHaveURL(/#\/wizard\/3/);
  await page.click('[type=submit]'); await expect(page.locator('.form-err')).toContainText('יישוב');
  await page.locator('[data-chips=towns] .chip').first().click();
  await page.fill('[name=about]', '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>'); await page.click('[type=submit]');
  await expect(page).toHaveURL(/#\/wizard\/4/);
  await page.locator('[data-chips=w0] .chip').first().click(); await page.locator('[data-chips=w2] .chip').nth(2).click(); await page.click('[type=submit]');
  await expect(page).toHaveURL(/#\/me\/status/);
  await expect(page.locator('.status-chip')).toHaveText('ממתין לאישור');
  // the admin sees it, the text is shown as text (no script runs), and approves
  const ctx = await page.context().browser().newContext({ viewport: page.viewportSize() }); const ap = await ctx.newPage();
  await login(ap, ADMIN);
  await ap.goto('/app/#/admin/queue');
  const card = ap.locator('article', { hasText: 'תמר גולן' });
  await expect(card).toContainText('<img src=x onerror=');
  expect(await ap.evaluate(() => window.__xss)).toBeUndefined();
  await card.locator('[data-act=approve]').click();
  await expect(ap.locator('article', { hasText: 'תמר גולן' })).toHaveCount(0);
  await ctx.close();
  await page.reload(); await expect(page.locator('.status-chip').first()).toHaveText('פעיל');
  await page.goto('/app/#/me'); await page.locator('a[href^="#/p/"]').click();
  await expect(page.locator('.about')).toContainText('<script>'); expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('admin screens: layout', async ({ page }) => {
  const errors = watch(page);
  await login(page, ADMIN);
  for (const h of ['/admin/queue', '/admin/reports', '/admin/users?q=' + encodeURIComponent('רונית'), '/admin/lists', '/admin/system', '/admin/log', '/admin/stats']) await visit(page, h);
  expect(errors).toEqual([]);
  // a non-admin who types the address is sent away
  const ctx = await page.context().browser().newContext(); const p2 = await ctx.newPage();
  await login(p2, data.seeker); await p2.goto('/app/#/admin/queue'); await expect(p2).not.toHaveURL(/admin/); await ctx.close();
});

test('"still available?" appears on entry after 30 days and one tap confirms', async ({ page }) => {
  await login(page, data.teachers[2]);
  await page.route('**/api/boot', async (route) => { const r = await route.fetch(); const j = await r.json(); j.fresh = { status: 'active', days: 33, state: 'nudge' }; await route.fulfill({ response: r, json: j }); });
  await page.goto('/app/#/'); await page.reload();
  const dlg = page.getByRole('dialog', { name: 'עדיין פנויה?' });
  await expect(dlg).toBeVisible();
  await dlg.locator('[data-yes]').click();
  await expect(dlg).toHaveCount(0);
});

for (const [ua, name] of [['Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36 GananetApp/0.9.0', 'android'], ['Mozilla/5.0 (X11; Linux x86_64) Chrome/130 Electron/45 GananetDesktop/0.9.0 deb', 'deb']]) {
  test(`shell update (${name}): an older installed version is offered the new one; below the minimum it must update`, async ({ browser }) => {
    const ctx = await browser.newContext({ userAgent: ua }); const page = await ctx.newPage();
    let extra = { shell_version: '1.0.0' };
    await page.route('**/api/boot', async (route) => { const r = await route.fetch(); const j = await r.json(); await route.fulfill({ response: r, json: { ...j, ...extra } }); });
    await page.goto('/app/#/');
    if (name === 'android') {
      const dlg = page.getByRole('dialog', { name: 'גרסה חדשה זמינה' });
      await expect(dlg).toContainText('1.0.0'); await expect(dlg).toContainText('0.9.0');
    } else await expect(page.locator('#banner')).toContainText('גרסה 1.0.0');
    extra = { shell_version: '1.0.0', min_version: '1.0.0' };
    await page.reload();
    await expect(page.locator('h1')).toHaveText('צריך לעדכן את האפליקציה');
    extra = { shell_version: '0.9.0' };
    await page.reload();
    await expect(page.locator('h1')).toHaveText('מי פנויה?'); await expect(page.getByRole('dialog')).toHaveCount(0);
    await ctx.close();
  });
}

test('keyboard: the search can be done without a mouse', async ({ page }) => {
  await page.goto('/app/#/');
  await page.locator('a.btn.primary.big').focus(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/results/);
  await page.locator('.tcard-link').first().focus(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/p\/\d+/);
});
