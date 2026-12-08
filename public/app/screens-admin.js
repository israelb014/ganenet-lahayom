// Admin: approval queue, reports, users, lists, system settings, journal – and the numbers screen. The server checks the admin role on every call.
import { S, route, go, get, post, put, waLink, openExternal, toast, refreshBoot } from './main.js';
import { html, icon, avatar, confirmDialog, openSheet, ring } from './ui.js';
import { QUALS, REPORT_REASONS, maskToList, yearsText, phonePretty } from './logic.js';

const TABS = [['queue', 'ממתינים'], ['reports', 'דיווחים'], ['users', 'משתמשים'], ['lists', 'רשימות'], ['system', 'מערכת'], ['log', 'יומן']];
const head = (title, cur) => html`<header class="topbar"><a class="icon-btn" href="#/settings" aria-label="חזרה להגדרות">${icon('back')}</a><span class="topbar-title">${title}</span><a class="icon-btn" href="#/admin/stats" aria-label="נתונים">${icon('chart')}</a></header>
  <nav class="chip-scroll" aria-label="מסכי ניהול">${TABS.map(([id, l]) => html`<a class="chip tool ${id === cur ? 'cur' : ''}" href="#/admin/${id}" ${id === cur ? html`aria-current="page"` : ''}>${l}</a>`)}</nav>`;
const when = (ms) => new Date(ms).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const guard = () => { if (!S.user || S.user.kind !== 'admin') { go('/', { replace: true }); return false; } return true; };
const reload = () => go(location.hash.slice(1), { replace: true });
async function run(fn, okText) { try { await fn(); if (okText) toast(okText); reload(); } catch (e) { toast(e.message, 'bad'); } }
const KIND = { seeker: 'מחפש/ת', teacher: 'אשת צוות' };
const PSTATUS = { pending: 'ממתין לאישור', active: 'פעיל', hidden: 'מוסתר', expired: 'פג תוקף', rejected: 'נדחה', blocked: 'חסום' };

route('/admin', async () => { go('/admin/queue', { replace: true }); return null; });

route('/admin/queue', async () => {
  if (!guard()) return null;
  const { pending } = await get('/admin/overview');
  return {
    title: 'ממתינים לאישור', tab: 'settings',
    html: html`<div class="pad admin">${head('מסך המנהל', 'queue')}<h1 class="h-lg">${pending.length ? `${pending.length} פרופילים ממתינים` : 'אין פרופילים ממתינים'}</h1>
      <div class="list">${pending.map((p) => html`<article class="card stack" data-id="${p.id}" data-name="${p.first_name}" data-phone="${p.phone}">
        <div class="me-top">${avatar(p.first_name, [...p.last_name][0])}<div class="grow"><div class="tcard-name">${p.first_name} ${p.last_name}</div><div class="tcard-sub">${p.role} • ${p.towns.join(', ')} • ${yearsText(p.years)}</div><div class="tcard-sub ltr">${phonePretty(p.phone)}</div></div></div>
        ${p.quals ? html`<div class="tags">${maskToList(p.quals, QUALS).map((q) => html`<span class="tag">${q}</span>`)}</div>` : ''}
        ${p.about ? html`<p class="about">${p.about}</p>` : ''}
        <p class="hint">נשלח ב-${when(p.created_at)}</p>
        <button type="button" class="btn outline" data-act="wa">${icon('chat')} וואטסאפ לאימות</button>
        <div class="bar-btns"><button type="button" class="btn primary" data-act="approve">${icon('check')} אישור</button><button type="button" class="btn ghost" data-act="reject">דחייה</button></div>
      </article>`)}</div></div>`,
    bind(root) {
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const card = b.closest('[data-id]'); const id = card.dataset.id;
        if (b.dataset.act === 'wa') openExternal(waLink(card.dataset.phone, `שלום ${card.dataset.name}, כאן מנהל 'גננת להיום'. נרשמת ללוח עם המספר הזה. אפשר לאשר שזו את, כדי שאעלה את הפרופיל שלך?`));
        if (b.dataset.act === 'approve') run(() => post(`/admin/profile/${id}/approve`), 'הפרופיל אושר');
        if (b.dataset.act === 'reject') {
          const sh = openSheet(html`<form class="stack" novalidate><label class="fld"><span class="fld-label">סיבת הדחייה (תוצג לגננת)</span><textarea name="reason" rows="3" maxlength="200" required></textarea></label><button type="submit" class="btn danger">דחייה</button></form>`, { title: 'דחיית פרופיל', modal: true });
          sh.el.querySelector('form').addEventListener('submit', (ev) => { ev.preventDefault(); const reason = new FormData(ev.target).get('reason'); sh.close(); run(() => post(`/admin/profile/${id}/reject`, { reason }), 'הפרופיל נדחה'); });
        }
      });
    },
  };
});

function userActions(u) {
  const hasProfile = u.profile_status != null;
  return html`<div class="chips tight" data-uid="${u.id}">
    ${hasProfile ? html`<button type="button" class="chip tool" data-ua="${u.report_hidden ? 'unhide' : 'hide'}">${u.report_hidden ? 'החזרה ללוח' : 'הסתרה'}</button>` : ''}
    <button type="button" class="chip tool" data-ua="${u.status === 'blocked' ? 'unblock' : 'block'}">${u.status === 'blocked' ? 'ביטול חסימה' : 'חסימה'}</button>
    <button type="button" class="chip tool" data-ua="reset_link">קישור איפוס סיסמה</button>
    <button type="button" class="chip tool danger" data-ua="delete">מחיקה</button></div>`;
}
function bindUserActions(root) {
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ua]'); if (!b) return;
    const id = b.closest('[data-uid]').dataset.uid; const action = b.dataset.ua;
    const ask = { block: ['לחסום את המשתמש?', 'הוא ינותק ולא יוכל להתחבר.'], delete: ['למחוק את המשתמש לצמיתות?', 'החשבון וכל מה ששייך לו יימחקו. אי אפשר לבטל.'] }[action];
    if (ask && !(await confirmDialog({ title: ask[0], text: ask[1], yes: action === 'delete' ? 'מחיקה' : 'חסימה', danger: true }))) return;
    try {
      const r = await post(`/admin/user/${id}`, { action });
      if (action === 'reset_link') {
        const sh = openSheet(html`<div class="stack"><p class="muted-strong">הקישור חד-פעמי ותקף ל-24 שעות. שלחו אותו למשתמש בוואטסאפ.</p><textarea class="ltr" rows="3" readonly>${r.link}</textarea><button type="button" class="btn primary" data-copy>${icon('link')} העתקה</button></div>`, { title: 'קישור איפוס סיסמה', modal: true });
        sh.el.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(r.link); toast('הועתק'); } catch { sh.el.querySelector('textarea').select(); } };
        return;
      }
      toast('בוצע'); reload();
    } catch (err) { toast(err.message, 'bad'); }
  });
}

route('/admin/reports', async () => {
  if (!guard()) return null;
  const { reports } = await get('/admin/overview');
  return {
    title: 'דיווחים', tab: 'settings',
    html: html`<div class="pad admin">${head('מסך המנהל', 'reports')}<h1 class="h-lg">${reports.length ? `${reports.length} דיווחים פתוחים` : 'אין דיווחים פתוחים'}</h1>
      <div class="list">${reports.map((r) => html`<article class="card stack">
        <div class="tcard-name">${REPORT_REASONS[r.reason] || r.reason}</div>
        <div class="tcard-sub">על ${r.target_kind === 'profile' ? 'הפרופיל של' : 'המחפש/ת'} ${r.t_first} ${r.t_last} · <span class="ltr">${phonePretty(r.t_phone)}</span>${r.hidden ? html` · <b>מוסתר אוטומטית</b>` : ''}</div>
        ${r.text ? html`<p class="about">${r.text}</p>` : ''}
        <p class="hint">דיווח/ה: ${r.r_first ? `${r.r_first} ${r.r_last}` : 'משתמש שנמחק'} · ${when(r.created_at)}</p>
        ${userActions({ id: r.target_id, profile_status: r.target_kind === 'profile' ? 'x' : null, report_hidden: r.hidden, status: 'active' })}
        <button type="button" class="btn ghost" data-close-report="${r.id}">סגירת הדיווח בלי פעולה</button>
      </article>`)}</div></div>`,
    bind(root) {
      bindUserActions(root);
      root.addEventListener('click', (e) => { const b = e.target.closest('[data-close-report]'); if (b) run(() => post(`/admin/report/${b.dataset.closeReport}/close`), 'הדיווח נסגר'); });
    },
  };
});

route('/admin/users', async ({ query }) => {
  if (!guard()) return null;
  const q = query.get('q') || '';
  const { users } = q.length >= 2 ? await get(`/admin/users?q=${encodeURIComponent(q)}`) : { users: [] };
  return {
    title: 'משתמשים', tab: 'settings',
    html: html`<div class="pad admin">${head('מסך המנהל', 'users')}<h1 class="h-lg">חיפוש משתמשים</h1>
      <form class="search-form" role="search"><label class="sr-only" for="uq">שם או טלפון</label><input id="uq" name="q" value="${q}" placeholder="שם או טלפון" autocomplete="off"><button type="submit" class="btn primary">${icon('search')}<span class="sr-only">חיפוש</span></button></form>
      <div class="list">${users.map((u) => html`<article class="card stack"><div class="tcard-name">${u.first_name} ${u.last_name}</div>
        <div class="tcard-sub">${KIND[u.kind]}${u.profile_status ? ` · פרופיל: ${PSTATUS[u.profile_status]}` : ''}${u.report_hidden ? ' · מוסתר' : ''}${u.status === 'blocked' ? ' · חסום' : ''} · <span class="ltr">${phonePretty(u.phone)}</span></div>
        ${userActions(u)}</article>`)}
        ${q.length >= 2 && !users.length ? html`<p class="hint center">לא נמצאו משתמשים.</p>` : ''}</div></div>`,
    bind(root) {
      bindUserActions(root);
      root.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); go(`/admin/users?q=${encodeURIComponent(new FormData(e.target).get('q').trim())}`); });
    },
  };
});

route('/admin/lists', async () => {
  if (!guard()) return null;
  const l = await get('/admin/lists');
  const block = (type, title, items) => html`<section class="card stack"><h2 class="h-md">${title}</h2>
    ${items.map((it) => html`<div class="list-row" data-type="${type}" data-id="${it.id}" data-name="${it.name}"><span class="grow ${it.active ? '' : 'off'}">${it.name}${it.active ? '' : ' (לא פעיל)'}</span>
      <button type="button" class="icon-btn sm" data-la="rename" aria-label="שינוי שם: ${it.name}">${icon('edit', { size: 20 })}</button>
      <button type="button" class="btn sm ghost" data-la="toggle">${it.active ? 'השבתה' : 'הפעלה'}</button></div>`)}
    <form class="search-form" data-add="${type}"><label class="sr-only" for="add-${type}">שם חדש</label><input id="add-${type}" name="name" maxlength="30" placeholder="הוספה" required><button type="submit" class="btn primary">${icon('plus')}<span class="sr-only">הוספה</span></button></form></section>`;
  return {
    title: 'רשימות', tab: 'settings',
    html: html`<div class="pad admin">${head('מסך המנהל', 'lists')}<h1 class="h-lg">תפקידים ויישובים</h1><p class="lead">שינוי כאן מופיע מיד אצל כולם, בלי גרסה חדשה</p>${block('role', 'תפקידים', l.roles)}${block('town', 'יישובים', l.towns)}</div>`,
    bind(root) {
      const done = async (body) => { await post('/admin/lists', body); await refreshBoot(); };
      root.addEventListener('submit', (e) => { const f = e.target.closest('[data-add]'); if (!f) return; e.preventDefault(); run(() => done({ type: f.dataset.add, op: 'add', name: new FormData(f).get('name') }), 'נוסף'); });
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-la]'); if (!b) return;
        const r = b.closest('[data-id]'); const base = { type: r.dataset.type, id: Number(r.dataset.id) };
        if (b.dataset.la === 'toggle') run(() => done({ ...base, op: 'toggle' }), 'עודכן');
        else {
          const sh = openSheet(html`<form class="stack" novalidate><label class="fld"><span class="fld-label">שם</span><input name="name" maxlength="30" required value="${r.dataset.name}"></label><button type="submit" class="btn primary">שמירה</button></form>`, { title: 'שינוי שם', modal: true });
          sh.el.querySelector('form').addEventListener('submit', (ev) => { ev.preventDefault(); const name = new FormData(ev.target).get('name'); sh.close(); run(() => done({ ...base, op: 'rename', name }), 'עודכן'); });
        }
      });
    },
  };
});

route('/admin/system', async () => {
  if (!guard()) return null;
  const b = await refreshBoot();
  return {
    title: 'מערכת', tab: 'settings',
    html: html`<div class="pad admin">${head('מסך המנהל', 'system')}<h1 class="h-lg">הגדרות מערכת</h1>
      <form class="card stack" novalidate>
        <label class="fld"><span class="fld-label">הודעת מערכת (מוצגת לכולם בכניסה; ריק = בלי הודעה)</span><textarea name="system_message" rows="3" maxlength="300">${b.system_message}</textarea></label>
        <label class="fld"><span class="fld-label">מספר הוואטסאפ של המנהל (ל"שכחתי סיסמה" ול"יצירת קשר")</span><input name="admin_phone" type="tel" dir="ltr" value="${b.admin_phone}" placeholder="050-1234567"></label>
        <label class="fld"><span class="fld-label">גרסה מינימלית של האפליקציה המותקנת (ריק = בלי הגבלה)</span><input name="min_version" dir="ltr" value="${b.min_version}" placeholder="1.0.0"></label>
        <label class="check-row"><input type="checkbox" name="maintenance" ${b.maintenance ? html`checked` : ''}><span>מצב תחזוקה (האפליקציה סגורה לכולם חוץ מהמנהל)</span></label>
        <p class="form-err" role="alert" hidden></p><button type="submit" class="btn primary">שמירה</button>
      </form>
      <p class="hint">גרסת האתר: ${b.version} · גרסת האפליקציה האחרונה שפורסמה: ${b.shell_version || 'עוד לא ידוע'}</p></div>`,
    bind(root) {
      const form = root.querySelector('form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); const f = new FormData(form);
        try { await put('/admin/settings', { system_message: f.get('system_message'), admin_phone: f.get('admin_phone').trim(), min_version: f.get('min_version').trim(), maintenance: !!f.get('maintenance') }); await refreshBoot(); toast('נשמר'); } catch (err) { const p = form.querySelector('.form-err'); p.textContent = err.message; p.hidden = false; }
      });
    },
  };
});

const LOG = { profile_approved: 'פרופיל אושר', profile_rejected: 'פרופיל נדחה', report_closed: 'דיווח נסגר', user_hide: 'פרופיל הוסתר', user_unhide: 'פרופיל הוחזר ללוח', user_block: 'משתמש נחסם', user_unblock: 'חסימה בוטלה', user_delete: 'משתמש נמחק', user_reset_link: 'הופק קישור איפוס סיסמה', settings_changed: 'הגדרות מערכת שונו', auto_hidden_3_reports: 'הסתרה אוטומטית (3 דיווחים)', account_deleted_by_user: 'משתמש מחק את החשבון שלו' };
route('/admin/log', async () => {
  if (!guard()) return null;
  const { log } = await get('/admin/log');
  return {
    title: 'יומן', tab: 'settings',
    html: html`<div class="pad admin">${head('מסך המנהל', 'log')}<h1 class="h-lg">יומן פעולות</h1><p class="lead">100 הפעולות האחרונות. בלי שמות ובלי טלפונים</p>
      <div class="card log">${log.length ? log.map((e) => html`<div class="log-row"><span class="grow">${LOG[e.action] || (e.action.startsWith('list_') ? 'רשימה עודכנה' : e.action)}${e.target_id ? ` · מס׳ ${e.target_id}` : ''}${e.detail ? ` · ${e.detail}` : ''}</span><span class="hint">${when(e.at)}</span></div>`) : html`<p class="hint">היומן ריק.</p>`}</div></div>`,
  };
});

route('/admin/stats', async () => {
  if (!guard()) return null;
  const s = await get('/admin/stats');
  const stat = (n, l) => html`<div class="card stat"><b>${n}</b><span>${l}</span></div>`;
  return {
    title: 'נתונים', tab: 'settings',
    html: html`<div class="pad admin"><header class="topbar"><a class="icon-btn" href="#/admin/queue" aria-label="חזרה למסך המנהל">${icon('back')}</a><span class="topbar-title">נתונים</span><span class="icon-btn ghost-slot" aria-hidden="true"></span></header>
      <h1 class="h-lg">מה קורה בלוח</h1><p class="lead">ספירות בלבד, 7 הימים האחרונים</p>
      <div class="stats-2">${stat(s.active_teachers, 'גננות פעילות')}${stat(s.pending, 'ממתינות לאישור')}${stat(s.searches_week, 'חיפושים השבוע')}${stat(s.contacts_week, 'פניות השבוע')}</div>
      <div class="card status-card"><div class="ring-wrap">${ring(s.zero_pct / 100, { size: 132, stroke: 12, cls: 'primary', label: `${s.zero_pct} אחוז מהחיפושים בלי תוצאות` })}<div class="ring-in"><b>${s.zero_pct}%</b></div></div><p class="muted-strong center">מהחיפושים הסתיימו בלי תוצאות</p></div>
      <section class="card stack"><h2 class="h-md">לפי יישוב</h2>
        <table class="tbl"><thead><tr><th scope="col">יישוב</th><th scope="col">גננות פעילות</th><th scope="col">חיפושים</th><th scope="col">בלי תוצאות</th></tr></thead>
        <tbody>${s.towns.map((t) => html`<tr><th scope="row">${t.name}</th><td>${t.teachers}</td><td>${t.searches}</td><td>${t.zero_pct}%</td></tr>`)}</tbody></table></section>
      <p class="hint center">${s.seekers} מחפשים רשומים</p></div>`,
  };
});
