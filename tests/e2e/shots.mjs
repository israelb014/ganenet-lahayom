// Dev tool: screenshots of every screen at phone and desktop size → .tmp/shots. Run with Node 20+ against the local server.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { seed, BASE, ADMIN } from './seed.mjs';

const out = '.tmp/shots'; mkdirSync(out, { recursive: true });
const only = process.argv[2] || '';
const data = await seed();
const b = await chromium.launch();
const sizes = { m: { width: 390, height: 844 }, d: { width: 1440, height: 900 } };
async function session(size, creds, scheme = 'light') {
  const ctx = await b.newContext({ viewport: sizes[size], deviceScaleFactor: 1, colorScheme: scheme, locale: 'he-IL' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()); });
  page.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));
  if (creds) {
    await page.goto(`${BASE}/app/#/login`); await page.fill('[name=phone]', creds.phone); await page.fill('[name=password]', creds.password);
    await Promise.all([page.waitForFunction(() => !location.hash.includes('login')), page.click('[type=submit]')]);
  }
  const shot = async (name, hash, { act, full = true } = {}) => {
    if (only && !name.includes(only)) return;
    await page.goto(`${BASE}/app/#${hash}`); await page.reload(); await page.waitForSelector('#screen h1', { timeout: 8000 }).catch(() => console.log('no h1 on', name));
    await page.waitForTimeout(350);
    if (act) { await act(page); await page.waitForTimeout(450); }
    await page.screenshot({ path: `${out}/${name}-${size}${scheme === 'dark' ? '-dark' : ''}.png`, fullPage: full });
    const over = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    if (over) console.log('HORIZONTAL OVERFLOW on', name, size);
  };
  return { page, shot, close: () => ctx.close() };
}
const tid = data.teachers[0].id;
for (const size of ['m', 'd']) {
  let s = await session(size, null);
  await s.shot('01-home', '/');
  await s.shot('02-results-guest', '/results');
  await s.shot('03-filter', '/results', { act: (p) => p.click('[data-act=filter]'), full: false });
  await s.shot('04-when', '/', { act: (p) => p.click('[data-pick=when]'), full: false });
  await s.shot('05-profile-guest', `/p/${tid}?date=${data.tomorrow}`);
  await s.shot('06-login', '/login');
  await s.shot('07-register', '/register');
  await s.shot('08-settings-guest', '/settings');
  await s.close();
  s = await session(size, data.seeker);
  await s.shot('10-results', '/results');
  await s.shot('11-profile', `/p/${tid}?date=${data.tomorrow}`);
  await s.shot('11b-profile-top', `/p/${tid}?date=${data.tomorrow}`, { full: false });
  await s.shot('12-favorites', '/favorites');
  await s.shot('13-me-seeker', '/me');
  await s.shot('14-settings', '/settings');
  await s.shot('15-report', `/report/${tid}?kind=profile`);
  await s.close();
  s = await session(size, data.teachers[0]);
  await s.shot('20-me', '/me');
  await s.shot('21-availability', '/me/availability');
  await s.shot('22-status', '/me/status');
  await s.shot('23-wizard4', '/wizard/4');
  await s.shot('24-wizard1', '/wizard/1');
  await s.shot('25-contacts', '/me/contacts');
  await s.shot('26-edit-personal', '/me/edit/personal');
  await s.shot('27-edit-details', '/me/edit/details');
  await s.close();
  s = await session(size, ADMIN);
  await s.shot('30-admin-queue', '/admin/queue');
  await s.shot('31-admin-reports', '/admin/reports');
  await s.shot('32-admin-users', '/admin/users?q=' + encodeURIComponent('רונית'));
  await s.shot('33-admin-lists', '/admin/lists');
  await s.shot('34-admin-system', '/admin/system');
  await s.shot('35-admin-stats', '/admin/stats');
  await s.shot('36-admin-log', '/admin/log');
  await s.close();
}
let s = await session('m', data.teachers[0], 'dark');
await s.shot('40-me', '/me'); await s.shot('41-availability', '/me/availability'); await s.shot('42-home', '/'); await s.shot('43-results', '/results');
await s.close();
await b.close();
console.log('done');
