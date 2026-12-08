// App core: state, API client, hash router, tab bar, boot, shell (Android / desktop) update checks.
import { html, icon, spinner, toast, openSheet, logoMark } from './ui.js';
import { cmpVer, phoneIntl } from './logic.js';

export const S = { boot: null, user: null, search: null, nudged: false };
const RELEASE = 'https://github.com/israelb014/ganenet-lahayom/releases/latest/download/';
export const DOWNLOADS = { apk: `${RELEASE}ganenet-lahayom.apk`, exe: `${RELEASE}ganenet-lahayom-setup.exe`, deb: `${RELEASE}ganenet-lahayom.deb`, appimage: `${RELEASE}ganenet-lahayom.AppImage` };

export class ApiError extends Error { constructor(status, data) { super((data && data.message) || 'משהו השתבש. נסו שוב.'); this.status = status; this.code = data && data.error; this.data = data; } }
export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, { method, credentials: 'same-origin', headers: body !== undefined || method !== 'GET' ? { 'content-type': 'application/json', 'x-gl': '1' } : {}, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
  } catch { throw new ApiError(0, { error: 'network', message: 'אין חיבור לרשת. בדקו את החיבור ונסו שוב.' }); }
  let data = null;
  try { data = await res.json(); } catch { /* not json */ }
  if (!res.ok) {
    if (res.status === 401 && S.user && path !== '/login') { S.user = null; renderTabs(); }
    if (res.status === 503 && data && data.error === 'maintenance') { S.boot.maintenance = true; }
    throw new ApiError(res.status, data);
  }
  return data;
}
export const get = (p) => api('GET', p);
export const post = (p, b) => api('POST', p, b);
export const put = (p, b) => api('PUT', p, b);
export const del = (p) => api('DELETE', p);

// ---- shell detection (the Android and desktop apps add their version to the user agent)
const ua = navigator.userAgent;
const mA = /GananetApp\/(\d+\.\d+\.\d+)/.exec(ua);
const mD = /GananetDesktop\/(\d+\.\d+\.\d+)( deb)?/.exec(ua);
export const shell = mA ? { kind: 'android', version: mA[1] } : mD ? { kind: mD[2] ? 'deb' : 'desktop', version: mD[1] } : null;

/** Open something outside the app: WhatsApp, phone, mail, downloads. */
export function openExternal(url) {
  if (/^(tel:|mailto:)/.test(url) || (shell && shell.kind === 'android')) { location.href = url; return; }
  const w = window.open(url, '_blank'); // the desktop shell hands this to the system browser
  if (w) w.opener = null; else if (!shell) location.href = url;
}
export function waLink(phoneLocal, text) { return `https://wa.me/${phoneIntl(phoneLocal)}?text=${encodeURIComponent(text)}`; }
/** Contact the admin: WhatsApp when the admin set a number, e-mail otherwise. */
export function contactAdmin(text) {
  const b = S.boot;
  if (b.admin_phone) openExternal(waLink(b.admin_phone, text));
  else openExternal(`mailto:${b.contact_email}?subject=${encodeURIComponent('גננת להיום')}&body=${encodeURIComponent(text)}`);
}

// ---- router
const routes = [];
export function route(pattern, handler) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ re, keys, handler });
}
export function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  return { path: path || '/', query: new URLSearchParams(qs) };
}
export function go(path, { replace = false } = {}) {
  if (replace) { history.replaceState(null, '', `#${path}`); renderRoute(); return; }
  if (location.hash === `#${path}`) renderRoute(); else location.hash = path;
}
export function back(fallback = '/') { if (history.length > 1) history.back(); else go(fallback); }
/** Send a guest to the login screen and bring them back afterwards. */
export function needLogin() { const { path, query } = parseHash(); const q = query.toString(); go(`/login?next=${encodeURIComponent(path + (q ? `?${q}` : ''))}`); }

let renderSeq = 0;
let cleanup = null;
export async function renderRoute() {
  const seq = ++renderSeq;
  const main = document.getElementById('screen');
  const { path, query } = parseHash();
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  document.querySelectorAll('#overlay-root .overlay').forEach((o) => o.remove());
  document.body.classList.remove('no-scroll');
  if (blockingScreen(main)) return;
  let match = null;
  for (const r of routes) { const m = r.re.exec(path); if (m) { match = { r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) }; break; } }
  if (!match) { go('/', { replace: true }); return; }
  const slow = setTimeout(() => { if (seq === renderSeq) main.innerHTML = spinner().s; }, 150);
  let view;
  try {
    view = await match.r.handler({ params: match.params, query, path });
  } catch (e) {
    clearTimeout(slow);
    if (seq !== renderSeq) return;
    if (e instanceof ApiError && e.status === 401) { needLogin(); return; }
    if (blockingScreen(main)) return;
    view = errorView(e);
  }
  clearTimeout(slow);
  if (seq !== renderSeq || !view) return;
  main.className = `screen ${view.cls || ''} ${view.tab === false ? 'no-tabs' : ''} ${view.bar ? 'has-bar' : ''}`;
  // a fresh wrapper per screen, so one screen's event listeners never leak into the next
  main.innerHTML = '<div class="view"></div>';
  const root = main.firstChild;
  root.innerHTML = view.html.s;
  document.title = view.title ? `${view.title} – גננת להיום` : 'גננת להיום';
  renderTabs(view.tab);
  window.scrollTo(0, 0);
  if (view.bind) cleanup = view.bind(root) || null;
  const h = main.querySelector('h1');
  if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  lastScreen = path.replace(/\d+/g, 'n').replace(/\/reset\/.*/, '/reset');
}
let lastScreen = '';
function errorView(e) {
  return {
    title: 'תקלה', tab: 'search',
    html: html`<div class="pad center-col"><div class="empty-ic">${icon('info', { size: 36 })}</div><h1 class="h-lg">${e instanceof ApiError && e.status === 404 ? 'לא מצאנו את זה' : 'משהו השתבש'}</h1><p class="muted-strong">${e.message || ''}</p><a class="btn primary" href="#/">חזרה לחיפוש</a></div>`,
  };
}
function blockingScreen(main) {
  const b = S.boot;
  if (!b) return false;
  const admin = S.user && S.user.kind === 'admin';
  const onLogin = parseHash().path === '/login';
  if (b.maintenance && !admin && !onLogin) {
    main.className = 'screen no-tabs';
    main.innerHTML = html`<div class="pad center-col full">${logoMark(72)}<h1 class="h-lg">תחזוקה קצרה</h1><p class="muted-strong">האפליקציה בתחזוקה ותחזור בקרוב. תודה על הסבלנות.</p><button class="btn ghost" data-reload>ניסיון נוסף</button></div>`.s;
    main.querySelector('[data-reload]').onclick = () => location.reload();
    renderTabs(false);
    return true;
  }
  if (shell && b.min_version && cmpVer(shell.version, b.min_version) < 0) {
    main.className = 'screen no-tabs';
    const url = shell.kind === 'android' ? DOWNLOADS.apk : shell.kind === 'deb' ? DOWNLOADS.deb : '/';
    main.innerHTML = html`<div class="pad center-col full">${logoMark(72)}<h1 class="h-lg">צריך לעדכן את האפליקציה</h1><p class="muted-strong">הגרסה שמותקנת אצלך (${shell.version}) כבר לא נתמכת. ההורדה קצרה ולא מוחקת שום דבר.</p><button class="btn primary" data-dl>${icon('download')} הורדת הגרסה החדשה</button></div>`.s;
    main.querySelector('[data-dl]').onclick = () => openExternal(url.startsWith('/') ? location.origin + url : url);
    renderTabs(false);
    return true;
  }
  return false;
}

// ---- tab bar
const TABS = [
  { id: 'search', label: 'חיפוש', icon: 'search', href: '#/' },
  { id: 'favorites', label: 'מועדפות', icon: 'heart', href: '#/favorites' },
  { id: 'me', label: 'הפרופיל שלי', icon: 'user', href: '#/me' },
  { id: 'settings', label: 'הגדרות', icon: 'gear', href: '#/settings' },
];
let currentTab = 'search';
export function renderTabs(tab) {
  if (tab !== undefined) currentTab = tab;
  const nav = document.getElementById('tabbar');
  nav.hidden = currentTab === false;
  nav.innerHTML = html`${TABS.map((t) => html`<a class="tab ${t.id === currentTab ? 'on' : ''}" href="${t.href}" ${t.id === currentTab ? html`aria-current="page"` : ''}>${icon(t.icon, { size: 26 })}<span>${t.label}</span></a>`)}`.s;
}

// ---- system message, freshness nudge, shell updates
function showBanner(text, kind, actions = []) {
  const el = document.getElementById('banner');
  el.className = `banner show ${kind}`;
  el.innerHTML = html`<span class="grow">${text}</span>${actions.map((a, i) => html`<button type="button" class="btn sm ${a.primary ? 'primary' : 'ghost'}" data-i="${i}">${a.label}</button>`)}<button type="button" class="icon-btn sm" data-x aria-label="סגירה">${icon('close', { size: 20 })}</button>`.s;
  el.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.i) actions[Number(b.dataset.i)].run();
    el.className = 'banner';
  };
}
function checkShellUpdate() {
  const b = S.boot;
  if (!shell || !b.shell_version || cmpVer(b.shell_version, shell.version) <= 0) return;
  const key = `gl-skip-${b.shell_version}`;
  if (sessionStorage.getItem(key)) return;
  if (shell.kind === 'android') {
    const s = openSheet(html`<div class="center-col"><div class="empty-ic primary">${icon('download', { size: 34 })}</div>
      <p class="muted-strong">גרסה ${b.shell_version} של האפליקציה מוכנה להורדה (מותקנת אצלך ${shell.version}). התוכן כבר מעודכן, זה עדכון לאפליקציה עצמה.</p>
      <button type="button" class="btn primary" data-dl>${icon('download')} הורדה והתקנה</button><button type="button" class="btn ghost" data-close>אחר כך</button></div>`, { title: 'גרסה חדשה זמינה', modal: true, onClose: () => sessionStorage.setItem(key, '1') });
    s.el.querySelector('[data-dl]').onclick = () => { s.close(); openExternal(DOWNLOADS.apk); };
  } else if (shell.kind === 'deb') {
    showBanner(`גרסה ${b.shell_version} של גננת להיום זמינה`, 'info', [{ label: 'הורדה', primary: true, run: () => openExternal(DOWNLOADS.deb) }]);
    sessionStorage.setItem(key, '1');
  } // Windows and AppImage update themselves in the background
}

export async function refreshBoot() {
  S.boot = await get('/boot');
  S.user = S.boot.user;
  return S.boot;
}
/** After login / register / logout: reload who we are and what the server says. */
export async function sessionChanged() { await refreshBoot(); S.nudged = false; renderTabs(); }

let errorSent = false;
function reportError(type) {
  if (errorSent) return; errorSent = true;
  fetch('/api/client-error', { method: 'POST', headers: { 'content-type': 'application/json', 'x-gl': '1' }, body: JSON.stringify({ type: String(type || 'Error'), screen: lastScreen }) }).catch(() => {});
}

export async function start() {
  window.addEventListener('error', (e) => reportError(e.error && e.error.name));
  window.addEventListener('unhandledrejection', (e) => { if (!(e.reason instanceof ApiError)) reportError(e.reason && e.reason.name); });
  const main = document.getElementById('screen');
  main.innerHTML = spinner().s;
  try { await refreshBoot(); } catch (e) {
    main.innerHTML = html`<div class="pad center-col full">${logoMark(72)}<h1 class="h-lg">אין חיבור</h1><p class="muted-strong">לא הצלחנו להתחבר לשרת. בדקו את החיבור לרשת.</p><button class="btn primary" data-reload>ניסיון נוסף</button></div>`.s;
    main.querySelector('[data-reload]').onclick = () => location.reload();
    return;
  }
  if (S.boot.system_message) showBanner(S.boot.system_message, 'msg');
  window.addEventListener('hashchange', renderRoute);
  await renderRoute();
  checkShellUpdate();
  if ('serviceWorker' in navigator && !shell) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
export { toast };
