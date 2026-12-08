// Account side: login, register, password reset, teacher wizard, my profile, availability, profile status, contacts, blocks, settings.
import { S, route, go, back, get, post, put, del, contactAdmin, sessionChanged, toast, shell, parseHash } from './main.js';
import {
  html, icon, logoMark, avatar, weekDots, ring, calendar, availabilityCell, chips, bindChips, chipValues, maskOf, bitsOf, openSheet, confirmDialog,
} from './ui.js';
import {
  addDays, dow, dateLabel, DOW_LETTERS, DOW_NAMES, QUALS, AGES, LANGS, WORK_TYPES, PART_LABEL, yearsText, updatedText, SPECIAL_DAYS_AHEAD, EXPIRE_DAYS, NUDGE_DAYS,
} from './logic.js';

const STATUS = { pending: 'ממתין לאישור', active: 'פעיל', hidden: 'מוסתר', expired: 'פג תוקף', rejected: 'נדחה', blocked: 'חסום' };
const topbar = (title, backTo) => html`<header class="topbar"><button type="button" class="icon-btn" data-back="${backTo}" aria-label="חזרה">${icon('back')}</button><span class="topbar-title">${title}</span><span class="icon-btn ghost-slot" aria-hidden="true"></span></header>`;
function bindBack(root) { const b = root.querySelector('[data-back]'); if (b) b.onclick = () => (b.dataset.back ? go(b.dataset.back) : back('/')); }
function showErr(form, msg) { const p = form.querySelector('.form-err'); p.textContent = msg; p.hidden = false; p.scrollIntoView({ block: 'nearest' }); }
function onSubmit(form, fn) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]'); btn.disabled = true; form.querySelector('.form-err').hidden = true;
    try { await fn(new FormData(form)); } catch (err) { showErr(form, err.message); } finally { btn.disabled = false; }
  });
}
// attributes are fixed strings written in this file (never user data), so they may go in unescaped
function attr(s) { return html([s]); }
const input = (label, name, attrs, value = '') => html`<label class="fld"><span class="fld-label">${label}</span><input name="${name}" value="${value}" ${attr(attrs)}></label>`;

async function afterAuth(next) {
  await sessionChanged();
  if (S.user.kind === 'teacher' && S.boot.fresh && S.boot.fresh.status === 'none') { go('/wizard/1'); return; }
  go(next && next.startsWith('/') && !next.startsWith('//') ? next : '/');
}

// ---------------------------------------------------------------- login / register / reset
route('/login', async ({ query }) => {
  const next = query.get('next') || '';
  if (S.user) { go(next || '/', { replace: true }); return null; }
  return {
    title: 'התחברות', tab: false,
    html: html`<div class="pad auth">${topbar('', '/')}
      <div class="auth-head">${logoMark(64)}<h1 class="h-xl">התחברות</h1><p class="lead">עם מספר הטלפון והסיסמה</p></div>
      <form class="card stack" novalidate>
        ${input('מספר טלפון', 'phone', 'type="tel" inputmode="tel" autocomplete="username" dir="ltr" required placeholder="050-1234567"')}
        ${input('סיסמה', 'password', 'type="password" autocomplete="current-password" required')}
        <p class="form-err" role="alert" hidden></p>
        <button type="submit" class="btn primary big">התחברות</button>
        <button type="button" class="btn link" data-forgot>שכחתי סיסמה</button>
      </form>
      <p class="center muted-strong">עוד אין חשבון? <a href="#/register${next ? `?next=${encodeURIComponent(next)}` : ''}">הרשמה בחינם</a></p></div>`,
    bind(root) {
      bindBack(root);
      const form = root.querySelector('form');
      onSubmit(form, async (f) => { await post('/login', { phone: f.get('phone'), password: f.get('password') }); await afterAuth(next); });
      root.querySelector('[data-forgot]').onclick = async () => {
        const phone = form.phone.value.trim();
        const ok = await confirmDialog({ title: 'שכחתי סיסמה', text: `נפתח ${S.boot.admin_phone ? 'וואטסאפ' : 'מייל'} למנהל עם הודעה מוכנה. המנהל ישלח קישור חד-פעמי לבחירת סיסמה חדשה.`, yes: 'פתיחת ההודעה', no: 'ביטול' });
        if (ok) contactAdmin(`שלום, שכחתי את הסיסמה שלי ב'גננת להיום'. מספר הטלפון שלי: ${phone || '(נא להשלים)'}. אפשר לקבל קישור לאיפוס?`);
      };
    },
  };
});

route('/register', async ({ query }) => {
  const next = query.get('next') || '';
  if (S.user) { go('/', { replace: true }); return null; }
  return {
    title: 'הרשמה', tab: false,
    html: html`<div class="pad auth">${topbar('', '/')}
      <div class="auth-head">${logoMark(64)}<h1 class="h-xl">הרשמה</h1><p class="lead">בחינם, בלי פרסומות</p></div>
      <form class="card stack" novalidate>
        <fieldset class="choice"><legend class="fld-label">מי אני?</legend>
          <label class="choice-row"><input type="radio" name="kind" value="seeker" checked><span><b>אני מחפש/ת</b><small>גן או הורה שמחפשים מחליפה</small></span></label>
          <label class="choice-row"><input type="radio" name="kind" value="teacher"><span><b>אני גננת, סייעת או מטפלת</b><small>רוצה לפרסם מתי אני פנויה</small></span></label>
        </fieldset>
        <fieldset class="choice inline" data-seeker><legend class="fld-label">אני מחפש/ת בשביל</legend>
          <label class="choice-row"><input type="radio" name="seeker_type" value="gan" checked><span><b>גן</b></span></label>
          <label class="choice-row"><input type="radio" name="seeker_type" value="parent"><span><b>הורה</b></span></label>
        </fieldset>
        <div class="two">${input('שם פרטי', 'first_name', 'autocomplete="given-name" required maxlength="30"')}${input('שם משפחה', 'last_name', 'autocomplete="family-name" required maxlength="30"')}</div>
        ${input('מספר טלפון', 'phone', 'type="tel" inputmode="tel" autocomplete="tel" dir="ltr" required placeholder="050-1234567"')}
        ${input('סיסמה (8 תווים לפחות)', 'password', 'type="password" autocomplete="new-password" required minlength="8"')}
        <label class="check-row"><input type="checkbox" name="consent"><span>אני מעל גיל 18 ומסכים/ה ל<a href="/terms" target="_blank" rel="noopener">תנאי השימוש</a> ול<a href="/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a></span></label>
        <p class="form-err" role="alert" hidden></p>
        <button type="submit" class="btn primary big">הרשמה</button>
      </form>
      <p class="center muted-strong">כבר יש חשבון? <a href="#/login${next ? `?next=${encodeURIComponent(next)}` : ''}">התחברות</a></p></div>`,
    bind(root) {
      bindBack(root);
      const form = root.querySelector('form');
      form.addEventListener('change', () => { root.querySelector('[data-seeker]').hidden = form.kind.value !== 'seeker'; });
      onSubmit(form, async (f) => {
        if (!f.get('consent')) throw new Error('צריך לסמן את תיבת האישור כדי להירשם');
        const kind = f.get('kind');
        await post('/register', { first_name: f.get('first_name'), last_name: f.get('last_name'), phone: f.get('phone'), password: f.get('password'), kind, seeker_type: kind === 'seeker' ? f.get('seeker_type') : undefined, consent: true });
        await afterAuth(next);
      });
    },
  };
});

route('/reset/:token', async ({ params }) => ({
  title: 'סיסמה חדשה', tab: false,
  html: html`<div class="pad auth"><div class="auth-head">${logoMark(64)}<h1 class="h-xl">סיסמה חדשה</h1><p class="lead">בחרו סיסמה חדשה לחשבון</p></div>
    <form class="card stack" novalidate>${input('סיסמה חדשה (8 תווים לפחות)', 'password', 'type="password" autocomplete="new-password" required minlength="8"')}
      <p class="form-err" role="alert" hidden></p><button type="submit" class="btn primary big">שמירה</button></form></div>`,
  bind(root) {
    onSubmit(root.querySelector('form'), async (f) => {
      await post('/reset', { token: params.token, password: f.get('password') });
      toast('הסיסמה הוחלפה. אפשר להתחבר.'); go('/login', { replace: true });
    });
  },
}));

// ---------------------------------------------------------------- profile fields (shared by the wizard and the edit screens)
const W_KEY = 'gl-wizard';
function wizardState() {
  if (!S.wizard) { try { S.wizard = JSON.parse(sessionStorage.getItem(W_KEY) || 'null'); } catch { S.wizard = null; } }
  S.wizard ||= { role_id: S.boot.roles[0].id, years: 0, quals: 0, ages: 0, langs: 1, work: 1, towns: [], about: '', week: '------' };
  return S.wizard;
}
const saveWizard = () => { try { sessionStorage.setItem(W_KEY, JSON.stringify(S.wizard)); } catch { /* ignore */ } };
const F = {
  role: (d) => html`<div class="group"><h2 class="label">תפקיד</h2>${chips('role', S.boot.roles.map((r) => ({ value: String(r.id), label: r.name })), [String(d.role_id)], { single: true })}</div>
    <label class="fld"><span class="fld-label">שנות ניסיון</span><input name="years" type="number" inputmode="numeric" min="0" max="60" value="${d.years}" required></label>
    <div class="group"><h2 class="label">הכשרות <small>(לא חובה)</small></h2>${chips('quals', QUALS.map((q, i) => ({ value: String(i), label: q })), bitsOf(d.quals, 3))}<p class="hint">יוצג בפרופיל עם הכיתוב "לפי הצהרת הגננת".</p></div>`,
  details: (d) => html`<div class="group"><h2 class="label">גילאים</h2>${chips('ages', AGES.map((q, i) => ({ value: String(i), label: q })), bitsOf(d.ages, 2))}</div>
    <div class="group"><h2 class="label">שפות</h2>${chips('langs', LANGS.map((q, i) => ({ value: String(i), label: q })), bitsOf(d.langs, 5))}</div>
    <div class="group"><h2 class="label">סוגי עבודה</h2>${chips('work', WORK_TYPES.map((q, i) => ({ value: String(i), label: q })), bitsOf(d.work, 3))}</div>`,
  towns: (d) => html`<div class="group"><h2 class="label">לאילו יישובים את מגיעה?</h2>${chips('towns', S.boot.towns.map((t) => ({ value: String(t.id), label: t.name })), d.towns.map(String))}</div>`,
  about: (d) => html`<label class="fld"><span class="fld-label">כמה מילים עלייך <small>(לא חובה, עד 300 תווים)</small></span><textarea name="about" rows="5" maxlength="300" placeholder="ניסיון, גישה, מה חשוב לך שידעו">${d.about}</textarea><span class="counter" aria-live="polite" data-counter>${[...d.about].length}/300</span></label>`,
  week: (d) => html`<div class="card week-card">${DOW_NAMES.slice(0, 6).map((n, i) => html`<div class="week-row"><span class="week-day" id="wd${i}">יום ${n}</span>
      <div class="chips tight" role="group" aria-labelledby="wd${i}" data-chips="w${i}" data-single="1">${Object.entries(PART_LABEL).map(([v, l]) => html`<button type="button" class="chip green" data-value="${v}" aria-pressed="${d.week[i] === v ? 'true' : 'false'}">${l}</button>`)}</div></div>`)}</div>`,
};
function readFields(root, d, which) {
  const num = (n) => Number(root.querySelector(`[name=${n}]`).value);
  if (which.includes('role')) {
    d.role_id = Number(chipValues(root, 'role')[0] || d.role_id); d.quals = maskOf(chipValues(root, 'quals'));
    const y = num('years'); if (!Number.isInteger(y) || y < 0 || y > 60) throw new Error('שנות ניסיון: מספר בין 0 ל-60'); d.years = y;
  }
  if (which.includes('details')) {
    d.ages = maskOf(chipValues(root, 'ages')); d.langs = maskOf(chipValues(root, 'langs')); d.work = maskOf(chipValues(root, 'work'));
    if (!d.ages) throw new Error('צריך לבחור לפחות קבוצת גיל אחת'); if (!d.langs) throw new Error('צריך לבחור לפחות שפה אחת'); if (!d.work) throw new Error('צריך לבחור לפחות סוג עבודה אחד');
  }
  if (which.includes('towns')) { d.towns = chipValues(root, 'towns').map(Number); if (!d.towns.length) throw new Error('צריך לבחור לפחות יישוב אחד'); }
  if (which.includes('about')) d.about = root.querySelector('[name=about]').value.trim();
  if (which.includes('week')) d.week = [0, 1, 2, 3, 4, 5].map((i) => chipValues(root, `w${i}`)[0] || '-').join('');
  return d;
}
function bindFields(root) {
  bindChips(root);
  const ta = root.querySelector('[name=about]');
  if (ta) ta.addEventListener('input', () => { root.querySelector('[data-counter]').textContent = `${[...ta.value].length}/300`; });
}

const STEPS = [
  { title: 'מה התפקיד שלך?', sub: 'כך יופיע בכרטיס שלך בלוח', fields: ['role'] },
  { title: 'עם מי ואיך את עובדת?', sub: 'עוזר לגנים ולהורים למצוא התאמה', fields: ['details'] },
  { title: 'איפה את עובדת?', sub: 'ומשהו קצר עלייך', fields: ['towns', 'about'] },
  { title: 'באילו ימים את פנויה?', sub: 'בחרי את השבוע הקבוע שלך. אפשר לשנות בכל רגע', fields: ['week'] },
];
route('/wizard/:n', async ({ params }) => {
  if (!S.user || S.user.kind !== 'teacher') { go('/', { replace: true }); return null; }
  const n = Math.min(4, Math.max(1, Number(params.n) || 1));
  const d = wizardState(); const step = STEPS[n - 1];
  return {
    title: `צעד ${n} מתוך 4`, tab: false,
    html: html`<div class="pad wizard">
      <header class="topbar">${n > 1 ? html`<a class="icon-btn" href="#/wizard/${n - 1}" aria-label="לצעד הקודם">${icon('back')}</a>` : html`<a class="icon-btn" href="#/me" aria-label="סגירה">${icon('close')}</a>`}
        <span class="step-ind">${ring(n / 4, { size: 30, stroke: 4, cls: 'primary', label: '' })}<span>צעד ${n} מתוך 4</span></span><span class="icon-btn ghost-slot" aria-hidden="true"></span></header>
      <h1 class="h-lg center">${step.title}</h1><p class="lead center">${step.sub}</p>
      <form class="stack" novalidate>
        ${n === 4 ? F.week(d) : html`<div class="card stack">${step.fields.map((f) => F[f](d))}</div>`}
        <p class="form-err" role="alert" hidden></p>
        <button type="submit" class="btn primary big">${n === 4 ? 'שליחה לאישור' : 'המשך'}</button>
        ${n === 4 ? html`<p class="hint center">הפרטים ייבדקו ויוצגו בלוח הציבורי</p>` : ''}
      </form></div>`,
    bind(root) {
      bindFields(root);
      onSubmit(root.querySelector('form'), async () => {
        readFields(root, d, step.fields); saveWizard();
        if (n < 4) { go(`/wizard/${n + 1}`); return; }
        if (!/[maf]/.test(d.week)) throw new Error('בחרי לפחות יום אחד שבו את פנויה');
        await put('/me/profile', d);
        S.wizard = null; sessionStorage.removeItem(W_KEY);
        await sessionChanged();
        toast('נשלח לאישור. נעדכן כאן כשהפרופיל יעלה ללוח.'); go('/me/status', { replace: true });
      });
    },
  };
});

// ---------------------------------------------------------------- my profile
const payload = (p) => ({ role_id: p.role_id, years: p.years, quals: p.quals, ages: p.ages, langs: p.langs, work: p.work, towns: p.towns, about: p.about });
const townNames = (ids) => ids.map((id) => (S.boot.towns.find((t) => t.id === id) || {}).name).filter(Boolean).join(', ');
const roleName = (id) => (S.boot.roles.find((t) => t.id === id) || {}).name || '';
const row = (href, ic, title, sub = '') => html`<a class="menu-row" href="${href}">${icon(ic)}<span class="grow"><span>${title}</span>${sub ? html`<small>${sub}</small>` : ''}</span>${icon('chevron', { size: 20, cls: 'muted' })}</a>`;

route('/me', async () => {
  if (!S.user) {
    return { title: 'הפרופיל שלי', tab: 'me', html: html`<div class="pad"><h1 class="h-xl">הפרופיל שלי</h1>
      <div class="card empty"><div class="empty-ic">${icon('user', { size: 34 })}</div><h2 class="h-md">עוד לא התחברת</h2><p class="muted-strong">גננת, סייעת או מטפלת? כאן מפרסמים מתי פנויים. מחפשים מחליפה? כאן שומרים מועדפות.</p>
      <a class="btn primary" href="#/register">הרשמה בחינם</a><a class="btn ghost" href="#/login?next=%2Fme">התחברות</a></div></div>` };
  }
  const { user: u, profile: p } = await get('/me');
  const li = [...u.last_name][0];
  if (u.kind !== 'teacher') {
    return { title: 'הפרופיל שלי', tab: 'me', html: html`<div class="pad"><h1 class="h-xl">הפרופיל שלי</h1>
      <div class="card me-card"><div class="me-top">${avatar(u.first_name, li, 'av-lg')}<div><div class="tcard-name">${u.first_name} ${u.last_name}</div><div class="tcard-sub">${u.kind === 'admin' ? 'מנהל המערכת' : u.seeker_type === 'gan' ? 'מחפש/ת בשביל גן' : 'הורה'}</div></div></div></div>
      <nav class="card menu" aria-label="החשבון שלי">${u.kind === 'admin' ? row('#/admin', 'shield', 'מסך המנהל') : ''}${row('#/me/edit/personal', 'user', 'פרטים אישיים')}${row('#/favorites', 'heart', 'המועדפות שלי')}${row('#/me/blocks', 'block', 'משתמשים חסומים')}</nav></div>` };
  }
  if (!p) {
    return { title: 'הפרופיל שלי', tab: 'me', html: html`<div class="pad"><h1 class="h-xl">הפרופיל שלי</h1>
      <div class="card empty"><div class="empty-ic primary">${icon('edit', { size: 34 })}</div><h2 class="h-md">נשארו 4 צעדים קצרים</h2><p class="muted-strong">אחרי שתמלאי תפקיד, יישובים וימים פנויים, הפרופיל יישלח לאישור ויעלה ללוח.</p><a class="btn primary" href="#/wizard/1">מתחילים</a></div></div>` };
  }
  return {
    title: 'הפרופיל שלי', tab: 'me',
    html: html`<div class="pad"><h1 class="h-xl">הפרופיל שלי</h1>
      <div class="card me-card">
        <div class="me-top">${avatar(u.first_name, li, 'av-lg')}<div class="grow"><div class="tcard-name">${u.first_name} ${li}.</div><div class="tcard-sub">${roleName(p.role_id)} • ${townNames(p.towns)} • ${yearsText(p.years)}</div></div></div>
        <div class="me-dots">${weekDots(p.week, 'lg')}<span class="status-chip st-${p.report_hidden ? 'hidden' : p.status}">${p.report_hidden ? 'בבדיקת מנהל' : STATUS[p.status]}</span></div>
        <a class="btn outline" href="#/me/edit/role">${icon('edit', { size: 20 })} עריכה</a>
      </div>
      <nav class="card menu" aria-label="ניהול הפרופיל">
        ${row('#/me/status', 'chart', 'מצב הפרופיל', p.status === 'active' && !p.report_hidden ? `${p.views_week} צפיות ו-${p.contacts_week} פניות השבוע` : STATUS[p.status])}
        ${row('#/me/availability', 'calendar', 'הגדרות זמינות', updatedText(p.updated_at))}
        ${row('#/me/edit/personal', 'user', 'פרטים אישיים')}
        ${row('#/me/edit/role', 'medal', 'תפקיד וניסיון')}
        ${row('#/me/edit/towns', 'pin', 'יישובים ואזורי פעילות', townNames(p.towns))}
        ${row('#/me/edit/details', 'list', 'גילאים, שפות וסוגי עבודה')}
        ${row('#/me/contacts', 'users', 'מי פנה אליי')}
        ${row(`#/p/${u.id}`, 'eye', 'כך רואים אותי בלוח')}
      </nav></div>`,
  };
});

const EDIT = {
  role: { title: 'תפקיד וניסיון', fields: ['role'] },
  details: { title: 'גילאים, שפות וסוגי עבודה', fields: ['details', 'about'] },
  towns: { title: 'יישובים ואזורי פעילות', fields: ['towns'] },
};
route('/me/edit/:section', async ({ params }) => {
  const { user: u, profile: p } = await get('/me');
  if (params.section === 'personal') {
    const teacher = u.kind === 'teacher' && p;
    return {
      title: 'פרטים אישיים', tab: 'me',
      html: html`<div class="pad">${topbar('פרטים אישיים', '/me')}<h1 class="sr-only">פרטים אישיים</h1>
        <form class="card stack" novalidate>
          <div class="two">${input('שם פרטי', 'first_name', 'autocomplete="given-name" required maxlength="30"', u.first_name)}${input('שם משפחה', 'last_name', 'autocomplete="family-name" required maxlength="30"', u.last_name)}</div>
          ${input('מספר טלפון', 'phone', `type="tel" inputmode="tel" autocomplete="tel" dir="ltr" required ${u.kind === 'admin' ? 'readonly' : ''}`, u.phone)}
          <div data-pass hidden>${input('הסיסמה הנוכחית (נדרשת לשינוי טלפון)', 'password', 'type="password" autocomplete="current-password"')}</div>
          ${teacher ? html`<p class="note">${icon('info', { size: 20 })}<span>שינוי שם או טלפון מחזיר את הפרופיל לאישור המנהל, ועד אז הוא לא מופיע בחיפוש.</span></p>` : ''}
          <p class="form-err" role="alert" hidden></p>
          <button type="submit" class="btn primary">שמירה</button>
        </form></div>`,
      bind(root) {
        bindBack(root);
        const form = root.querySelector('form');
        form.phone.addEventListener('input', () => { root.querySelector('[data-pass]').hidden = form.phone.value.replace(/\D/g, '') === u.phone; });
        onSubmit(form, async (f) => {
          const r = await put('/me/account', { first_name: f.get('first_name'), last_name: f.get('last_name'), phone: f.get('phone'), password: f.get('password') || undefined });
          await sessionChanged();
          toast(r.repending ? 'נשמר. הפרופיל חזר לאישור המנהל.' : 'נשמר'); go('/me');
        });
      },
    };
  }
  const def = EDIT[params.section];
  if (!def || !p) { go('/me', { replace: true }); return null; }
  const d = payload(p);
  return {
    title: def.title, tab: 'me',
    html: html`<div class="pad">${topbar(def.title, '/me')}<h1 class="sr-only">${def.title}</h1>
      <form class="stack" novalidate><div class="card stack">${def.fields.map((f) => F[f](d))}</div>
        ${p.status === 'rejected' ? html`<p class="note">${icon('info', { size: 20 })}<span>שמירה תשלח את הפרופיל שוב לאישור.</span></p>` : ''}
        <p class="form-err" role="alert" hidden></p><button type="submit" class="btn primary">שמירה</button></form></div>`,
    bind(root) {
      bindBack(root); bindFields(root);
      onSubmit(root.querySelector('form'), async () => { readFields(root, d, def.fields); await put('/me/profile', d); await sessionChanged(); toast('נשמר'); go('/me'); });
    },
  };
});

// ---------------------------------------------------------------- availability
route('/me/availability', async () => {
  const me = await get('/me');
  if (!me.profile) { go('/me', { replace: true }); return null; }
  let p = me.profile;
  const st = { month: S.boot.today.slice(0, 7) };
  const today = S.boot.today; const tomorrow = S.boot.tomorrow; const sat = dow(tomorrow) === 6;
  const view = () => {
    const av = { week: p.week, dates: p.special, tomorrow_date: p.tomorrow_date };
    return html`
    <h1 class="h-xl">הזמינות שלי</h1><p class="lead">נהלי את ימי הזמינות שלך בלוח</p>
    <div class="card toggle-card"><div class="grow"><h2 class="h-md" id="tg-l">פנויה מחר</h2><p class="muted-strong">${sat ? 'מחר שבת' : dateLabel(tomorrow)}</p></div>
      <button type="button" class="switch" role="switch" aria-checked="${p.tomorrow_on ? 'true' : 'false'}" aria-labelledby="tg-l" data-act="tomorrow" ${sat ? attr('disabled') : ''}><i></i></button></div>
    <div class="card"><h2 class="h-md">שבוע קבוע</h2><p class="muted-strong">לחצי על יום כדי לשנות זמינות קבועה</p>
      <div class="week-circles">${DOW_LETTERS.map((l, i) => {
    const v = i < 6 ? p.week[i] : '-';
    return html`<button type="button" class="wc ${v !== '-' ? 'on' : ''}" data-act="wday" data-i="${i}" ${i === 6 ? attr('disabled') : ''} aria-label="יום ${DOW_NAMES[i]}: ${i === 6 ? 'הלוח לא פעיל' : v === '-' ? 'לא פנויה' : PART_LABEL[v]}"><i>${v !== '-' ? icon('check', { size: 22 }) : ''}</i><b>${l}</b><small>${v === '-' ? '' : v === 'f' ? 'מלא' : PART_LABEL[v]}</small></button>`;
  })}</div></div>
    <div class="card"><h2 class="h-md">תאריכים מיוחדים</h2><p class="muted-strong">חגים, חופשות או ימים חריגים. לחצי על תאריך כדי לסמן</p>
      <div data-calwrap>${calendar({ month: st.month, min: today, max: addDays(today, SPECIAL_DAYS_AHEAD), today, selectable: true, cell: (d) => (dow(d) === 6 ? { cls: 'sat', disabled: true, label: 'שבת' } : availabilityCell(av, d)) })}</div>
      <div class="legend"><span><i class="lgd yes"></i>פנויה</span><span><i class="lgd weekly"></i>לפי השבוע הקבוע</span><span><i class="lgd no"></i>לא פנויה</span></div></div>
    <p class="hint center">${updatedText(p.updated_at)}. כל שינוי כאן מעדכן את הלוח מיד.</p>`;
  };
  return {
    title: 'הזמינות שלי', tab: 'me', html: html`<div class="pad">${topbar('', '/me')}<div data-view>${view()}</div></div>`,
    bind(root) {
      bindBack(root);
      const box = root.querySelector('[data-view]');
      const apply = async (fn) => { try { p = (await fn()).profile; box.innerHTML = view().s; if (S.boot.fresh) S.boot.fresh = { status: p.status, ...p.fresh }; } catch (e) { toast(e.message, 'bad'); } };
      box.addEventListener('click', (e) => {
        const c = e.target.closest('[data-cal]'); if (c) { st.month = c.dataset.cal; box.innerHTML = view().s; return; }
        const a = e.target.closest('[data-act]');
        if (a && a.dataset.act === 'tomorrow') { apply(() => put('/me/tomorrow', { on: !p.tomorrow_on })); return; }
        if (a && a.dataset.act === 'wday') {
          const i = Number(a.dataset.i); const cur = p.week[i];
          const sh = openSheet(html`<div class="stack">${[['m', 'בוקר'], ['a', 'צהריים'], ['f', 'יום מלא'], ['-', 'לא פנויה']].map(([v, l]) => html`<button type="button" class="btn ${cur === v ? 'primary' : 'outline'}" data-v="${v}">${l}</button>`)}</div>`, { title: `יום ${DOW_NAMES[i]} – קבוע` });
          sh.el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-v]'); if (!b) return; sh.close(); const w = p.week.split(''); w[i] = b.dataset.v; apply(() => put('/me/week', { week: w.join('') })); });
          return;
        }
        const d = e.target.closest('[data-date]');
        if (d) {
          const date = d.dataset.date; const cur = p.special[date];
          const sh = openSheet(html`<div class="stack"><h3 class="label">פנויה</h3><div class="chips">${Object.entries(PART_LABEL).map(([v, l]) => html`<button type="button" class="chip green" data-s="yes" data-v="${v}" aria-pressed="${cur && cur.state === 'yes' && cur.part === v ? 'true' : 'false'}">${l}</button>`)}</div>
            <button type="button" class="btn ${cur && cur.state === 'no' ? 'primary' : 'outline'}" data-s="no">לא פנויה ביום הזה</button>
            ${cur ? html`<button type="button" class="btn link" data-s="clear">ניקוי הסימון (לפי השבוע הקבוע)</button>` : ''}</div>`, { title: dateLabel(date, today) });
          sh.el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-s]'); if (!b) return; sh.close(); apply(() => put('/me/date', { date, state: b.dataset.s, part: b.dataset.v })); });
        }
      });
    },
  };
});

// ---------------------------------------------------------------- profile status
route('/me/status', async () => {
  const me = await get('/me');
  if (!me.profile) { go('/me', { replace: true }); return null; }
  let p = me.profile;
  const view = () => {
    const left = Math.max(0, EXPIRE_DAYS - p.fresh.days);
    const live = p.status === 'active' && !p.report_hidden;
    const msg = p.report_hidden ? 'הפרופיל הוסתר זמנית עד בדיקת המנהל.'
      : { pending: 'הפרופיל ממתין לאישור המנהל. ברגע שיאושר הוא יופיע בחיפוש.', active: `הפרופיל מופיע בחיפוש. כדי שיישאר בלוח צריך לעדכן זמינות לפחות פעם ב-${EXPIRE_DAYS} יום.`, hidden: 'הסתרת את הפרופיל. הוא לא מופיע בחיפוש עד שתחזירי אותו.', expired: `עברו ${EXPIRE_DAYS} יום בלי עדכון זמינות, אז הפרופיל ירד מהלוח. לחיצה אחת מחזירה אותו.`, rejected: 'המנהל לא אישר את הפרופיל. אפשר לתקן ולשלוח שוב.', blocked: 'הפרופיל נחסם על ידי המנהל.' }[p.status];
    return html`
      <div class="card status-card">
        <div class="ring-wrap">${ring(live ? left / EXPIRE_DAYS : 0, { size: 148, stroke: 12, cls: live ? 'green' : 'off', label: live ? `נשארו ${left} ימים עד שהפרופיל ירד מהלוח` : STATUS[p.status] })}
          <div class="ring-in"><b>${live ? left : '–'}</b><span>${live ? 'ימים בלוח' : ''}</span></div></div>
        <span class="status-chip st-${p.report_hidden ? 'hidden' : p.status}">${p.report_hidden ? 'בבדיקת מנהל' : STATUS[p.status]}</span>
        <p class="muted-strong center">${msg}</p>
        ${p.status === 'rejected' && p.reject_reason ? html`<p class="note">${icon('info', { size: 20 })}<span>סיבת הדחייה: ${p.reject_reason}</span></p>` : ''}
        ${p.status === 'rejected' ? html`<a class="btn primary" href="#/me/edit/role">תיקון ושליחה מחדש</a>` : ''}
      </div>
      ${(p.status === 'active' && p.fresh.days >= NUDGE_DAYS) || p.status === 'expired' ? html`<div class="card nudge"><h2 class="h-md">עדיין פנויה?</h2><p class="muted-strong">${p.status === 'expired' ? 'אישור אחד מחזיר את הפרופיל ללוח.' : `לא עדכנת זמינות ${p.fresh.days} ימים. אישור אחד משאיר אותך בלוח.`}</p><button type="button" class="btn primary" data-act="confirm">${icon('check')} כן, אני פנויה</button></div>` : ''}
      <div class="stats-2"><div class="card stat"><b>${p.views_week}</b><span>צפיות השבוע</span></div><div class="card stat"><b>${p.contacts_week}</b><span>פניות השבוע</span></div></div>
      ${['active', 'hidden', 'expired'].includes(p.status) ? html`<div class="card toggle-card"><div class="grow"><h2 class="h-md" id="hd-l">הסתרת הפרופיל</h2><p class="muted-strong">הפסקה זמנית. לא מופיעה בחיפוש</p></div>
        <button type="button" class="switch neutral" role="switch" aria-checked="${p.status === 'hidden' ? 'true' : 'false'}" aria-labelledby="hd-l" data-act="hide"><i></i></button></div>` : ''}
      <nav class="card menu">${row('#/me/availability', 'calendar', 'עדכון זמינות', updatedText(p.updated_at))}${row('#/me/contacts', 'users', 'מי פנה אליי')}</nav>`;
  };
  return {
    title: 'מצב הפרופיל', tab: 'me', html: html`<div class="pad">${topbar('מצב הפרופיל', '/me')}<h1 class="sr-only">מצב הפרופיל</h1><div data-view>${view()}</div></div>`,
    bind(root) {
      bindBack(root);
      const box = root.querySelector('[data-view]');
      box.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-act]'); if (!a) return;
        try {
          p = (a.dataset.act === 'confirm' ? await post('/me/confirm') : await put('/me/hidden', { hidden: p.status !== 'hidden' })).profile;
          if (S.boot.fresh) S.boot.fresh = { status: p.status, ...p.fresh };
          box.innerHTML = view().s; if (a.dataset.act === 'confirm') toast('מעולה, הפרופיל שלך מעודכן');
        } catch (err) { toast(err.message, 'bad'); }
      });
    },
  };
});

/** Shown once per visit when a teacher has not updated her availability for 30 days (or the profile already expired). */
export function maybeNudge() {
  const f = S.boot && S.boot.fresh;
  if (!f || S.nudged || !((f.status === 'active' && f.state !== 'ok') || f.status === 'expired')) return;
  if (['/login', '/register'].includes(parseHash().path)) return;
  S.nudged = true;
  const sh = openSheet(html`<div class="center-col"><div class="empty-ic green">${icon('calendar', { size: 34 })}</div>
    <p class="muted-strong">${f.status === 'expired' ? 'הפרופיל שלך ירד מהלוח כי עבר הרבה זמן בלי עדכון. אישור אחד מחזיר אותו.' : `עברו ${f.days} ימים מאז שעדכנת זמינות. אישור אחד משאיר אותך בלוח.`}</p>
    <button type="button" class="btn primary big" data-yes>${icon('check')} כן, אני פנויה</button><a class="btn ghost" href="#/me/availability" data-close>עדכון הימים שלי</a></div>`, { title: 'עדיין פנויה?', modal: true });
  sh.el.querySelector('[data-yes]').onclick = async () => {
    try { const r = await post('/me/confirm'); S.boot.fresh = { status: r.profile.status, ...r.profile.fresh }; toast('מעולה, הפרופיל שלך מעודכן'); } catch (e) { toast(e.message, 'bad'); }
    sh.close();
  };
}

// ---------------------------------------------------------------- who contacted me, blocked users
route('/me/contacts', async () => {
  const { contacts } = await get('/me/contacts');
  return {
    title: 'מי פנה אליי', tab: 'me',
    html: html`<div class="pad">${topbar('מי פנה אליי', '/me')}<h1 class="sr-only">מי פנה אליי</h1>
      <p class="lead">מי שפתח את מספר הטלפון שלך ב-30 הימים האחרונים</p>
      <div class="list">${contacts.length ? contacts.map((c) => html`<div class="card contact">${avatar(c.first_name, c.li)}<div class="grow"><div class="tcard-name">${c.first_name} ${c.li}.</div><div class="tcard-sub">${c.kind === 'teacher' ? 'אשת צוות' : c.seeker_type === 'gan' ? 'גן' : 'הורה'} • ${dateLabel(c.day, S.boot.today)}</div></div>
        <a class="icon-btn" href="#/report/${c.id}?kind=seeker" aria-label="דיווח על ${c.first_name}">${icon('flag')}</a>
        <button type="button" class="icon-btn ${c.blocked ? 'on' : ''}" data-block="${c.id}" data-on="${c.blocked ? '1' : ''}" aria-label="${c.blocked ? 'ביטול חסימה של' : 'חסימת'} ${c.first_name}">${icon('block')}</button></div>`)
    : html`<div class="card empty"><div class="empty-ic">${icon('users', { size: 34 })}</div><p class="muted-strong">עוד אף אחד לא פתח את המספר שלך. כשזה יקרה, תראי את זה כאן.</p></div>`}</div></div>`,
    bind(root) {
      bindBack(root);
      root.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-block]'); if (!b) return;
        const on = !b.dataset.on;
        if (on && !(await confirmDialog({ title: 'לחסום?', text: 'אחרי חסימה לא תופיעי לו בחיפוש והוא לא יוכל לפתוח את המספר שלך.', yes: 'חסימה', danger: true }))) return;
        try { await (on ? put(`/blocks/${b.dataset.block}`) : del(`/blocks/${b.dataset.block}`)); toast(on ? 'נחסם' : 'החסימה בוטלה'); go('/me/contacts', { replace: true }); } catch (err) { toast(err.message, 'bad'); }
      });
    },
  };
});
route('/me/blocks', async () => {
  const { blocks } = await get('/blocks');
  return {
    title: 'משתמשים חסומים', tab: 'settings',
    html: html`<div class="pad">${topbar('משתמשים חסומים', '')}<h1 class="sr-only">משתמשים חסומים</h1>
      <div class="list">${blocks.length ? blocks.map((c) => html`<div class="card contact">${avatar(c.first_name, c.li)}<div class="grow"><div class="tcard-name">${c.first_name} ${c.li}.</div></div><button type="button" class="btn sm outline" data-unblock="${c.id}">ביטול חסימה</button></div>`)
    : html`<div class="card empty"><div class="empty-ic">${icon('block', { size: 34 })}</div><p class="muted-strong">לא חסמת אף אחד.</p></div>`}</div></div>`,
    bind(root) {
      bindBack(root);
      root.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-unblock]'); if (!b) return;
        try { await del(`/blocks/${b.dataset.unblock}`); toast('החסימה בוטלה'); go('/me/blocks', { replace: true }); } catch (err) { toast(err.message, 'bad'); }
      });
    },
  };
});

// ---------------------------------------------------------------- settings
route('/settings', async () => {
  const u = S.user;
  const ext = (href, ic, title) => html`<a class="menu-row" href="${href}" target="_blank" rel="noopener">${icon(ic)}<span class="grow">${title}</span>${icon('chevron', { size: 20, cls: 'muted' })}</a>`;
  const btn = (act, ic, title, cls = '') => html`<button type="button" class="menu-row ${cls}" data-act="${act}">${icon(ic)}<span class="grow">${title}</span></button>`;
  return {
    title: 'הגדרות', tab: 'settings',
    html: html`<div class="pad"><h1 class="h-xl">הגדרות</h1>
      ${u ? html`<p class="lead">מחוברים בתור ${u.first_name} ${u.last_name}</p>` : html`<div class="card stack"><p class="muted-strong">לא מחוברים</p><a class="btn primary" href="#/login?next=%2Fsettings">התחברות</a><a class="btn ghost" href="#/register">הרשמה בחינם</a></div>`}
      ${u && u.kind === 'admin' ? html`<nav class="card menu">${row('#/admin', 'shield', 'מסך המנהל')}${row('#/admin/stats', 'chart', 'נתונים')}</nav>` : ''}
      <nav class="card menu" aria-label="עזרה ומידע">
        ${btn('contact', S.boot.admin_phone ? 'chat' : 'mail', 'יצירת קשר עם המנהל')}
        ${ext('/terms', 'doc', 'תנאי שימוש')}${ext('/privacy', 'shield', 'מדיניות פרטיות')}${ext('/delete-account', 'info', 'איך מוחקים חשבון')}
        ${shell ? '' : ext('/', 'download', 'הורדת האפליקציה')}
      </nav>
      ${u ? html`<nav class="card menu" aria-label="החשבון">
        ${row('#/me/blocks', 'block', 'משתמשים חסומים')}${btn('password', 'lock', 'שינוי סיסמה')}${btn('logout', 'logout', 'התנתקות')}
        ${u.kind === 'admin' ? '' : btn('delete', 'trash', 'מחיקת חשבון', 'danger')}</nav>` : ''}
      <p class="version">גננת להיום · גרסה ${S.boot.version}${shell ? ` · אפליקציה ${shell.version}` : ''}</p></div>`,
    bind(root) {
      const acts = {
        contact: () => contactAdmin(`שלום, פנייה מתוך 'גננת להיום':\n`),
        logout: async () => { try { await post('/logout'); } catch { /* already out */ } S.search = null; await sessionChanged(); toast('התנתקת'); go('/'); },
        password: () => {
          const sh = openSheet(html`<form class="stack" novalidate>${input('הסיסמה הנוכחית', 'current', 'type="password" autocomplete="current-password" required')}${input('סיסמה חדשה (8 תווים לפחות)', 'next', 'type="password" autocomplete="new-password" required minlength="8"')}
            <p class="form-err" role="alert" hidden></p><button type="submit" class="btn primary">שמירה</button></form>`, { title: 'שינוי סיסמה', modal: true });
          onSubmit(sh.el.querySelector('form'), async (f) => { await put('/me/password', { current: f.get('current'), next: f.get('next') }); sh.close(); toast('הסיסמה הוחלפה'); });
        },
        delete: () => {
          const sh = openSheet(html`<form class="stack" novalidate><p class="muted-strong">המחיקה סופית: החשבון, הפרופיל, הזמינות והמועדפות נמחקים מהשרת ואי אפשר לשחזר אותם.</p>
            ${input('הסיסמה שלך, לאישור', 'password', 'type="password" autocomplete="current-password" required')}
            <p class="form-err" role="alert" hidden></p><button type="submit" class="btn danger">${icon('trash')} מחיקת החשבון לצמיתות</button><button type="button" class="btn ghost" data-close>ביטול</button></form>`, { title: 'מחיקת חשבון', modal: true });
          onSubmit(sh.el.querySelector('form'), async (f) => { await post('/me/delete', { password: f.get('password') }); sh.close(); S.search = null; sessionStorage.clear(); await sessionChanged(); toast('החשבון נמחק'); go('/'); });
        },
      };
      root.addEventListener('click', (e) => { const a = e.target.closest('[data-act]'); if (a && acts[a.dataset.act]) acts[a.dataset.act](); });
    },
  };
});
export { del };
