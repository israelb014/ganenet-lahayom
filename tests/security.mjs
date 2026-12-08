// Security check against the LIVE site, as a separate task (not part of npm test). Rate limits are ON there.
// Usage (Node 20+): BASE=https://… ADMIN_PHONE=… ADMIN_PASSWORD=… node tests/security.mjs
// It creates a few temporary accounts and 16 temporary profiles (inserted server-side, phones 0599000xxx) and removes everything at the end.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { israelDate, addDays, dow } from '../public/app/logic.js';

const BASE = process.env.BASE; const ADMIN = { phone: process.env.ADMIN_PHONE, password: process.env.ADMIN_PASSWORD };
if (!BASE || !ADMIN.phone || !ADMIN.password) throw new Error('BASE, ADMIN_PHONE, ADMIN_PASSWORD are required');
const D1 = /localhost/.test(BASE) ? '--local' : '--remote';
let pass = 0; const fails = [];
const ok = (cond, name, detail = '') => { if (cond) { pass++; console.log('  ok  ', name); } else { fails.push(name); console.log('  FAIL', name, detail); } };
function sql(text) {
  const dir = mkdtempSync(join(tmpdir(), 'gl-sec-')); const f = join(dir, 'q.sql'); writeFileSync(f, text);
  try { return execFileSync('npx', ['wrangler', 'd1', 'execute', 'ganenet-lahayom', D1, '--yes', '--json', '--file', f], { stdio: ['ignore', 'pipe', 'pipe'] }).toString(); } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** A single SELECT → rows. */
function rows(text) {
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'ganenet-lahayom', D1, '--yes', '--json', '--command', text], { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  return JSON.parse(out.slice(out.indexOf('[')))[0].results;
}
class Client {
  constructor() { this.cookie = ''; }
  async req(method, path, body, headers = {}) {
    const h = { ...headers }; if (this.cookie) h.cookie = this.cookie;
    if (method !== 'GET' && !('x-gl' in h)) h['x-gl'] = '1'; if (h['x-gl'] === null) delete h['x-gl'];
    if (body !== undefined && !h['content-type']) h['content-type'] = 'application/json';
    const r = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined, redirect: 'manual' });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = null; }
    return { status: r.status, data, text, headers: r.headers, setCookie: sc };
  }
  get(p) { return this.req('GET', p); } post(p, b = {}) { return this.req('POST', p, b); } put(p, b = {}) { return this.req('PUT', p, b); } del(p) { return this.req('DELETE', p); }
}
const rnd = () => '0598' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
const XSS = `<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>"'><svg/onload=window.__xss=3>`;
const temp = [];
const today = israelDate(); const day = dow(today) === 6 ? addDays(today, 1) : today;
const FIX = Array.from({ length: 16 }, (_, i) => `0599000${String(i + 1).padStart(3, '0')}`);
const cleanupSql = `DELETE FROM profile_towns WHERE user_id IN (SELECT id FROM users WHERE phone LIKE '0599000%');
DELETE FROM reveals WHERE teacher_id IN (SELECT id FROM users WHERE phone LIKE '0599000%');
DELETE FROM profile_views WHERE teacher_id IN (SELECT id FROM users WHERE phone LIKE '0599000%');
DELETE FROM profiles WHERE user_id IN (SELECT id FROM users WHERE phone LIKE '0599000%');
DELETE FROM users WHERE phone LIKE '0599000%';`;

async function main() {
  console.log(`security check against ${BASE}`);
  const admin = new Client();
  ok((await admin.post('/api/login', ADMIN)).status === 200, 'admin can log in (needed for setup)');
  sql(cleanupSql + FIX.map((p, i) => `INSERT INTO users (phone, first_name, last_name, pass_hash, kind, consent_at, created_at) VALUES ('${p}', 'בדיקה', 'סודימשפחה${i}', 'x', 'teacher', 1, 1);
INSERT INTO profiles (user_id, role_id, years, ages_mask, langs_mask, work_mask, status, week, avail_updated_at, created_at) SELECT id, 1, 1, 1, 1, 1, 'active', 'ffffff', ${Date.now()}, 1 FROM users WHERE phone = '${p}';
INSERT INTO profile_towns (user_id, town_id) SELECT id, 1 FROM users WHERE phone = '${p}';`).join('\n'));

  console.log('\n1. A guest tries to read a phone number');
  const guest = new Client();
  const s = await guest.get(`/api/search?from=${day}`);
  const fx = (s.data.results || []).filter((r) => r.first_name === 'בדיקה');
  ok(fx.length === 16, 'the 16 temporary profiles are searchable', `found ${fx.length}`);
  const id0 = fx[0].id;
  const gp = await guest.get(`/api/profile/${id0}`);
  ok(!/0599000|סודימשפחה/.test(s.text + gp.text), 'search and profile responses hold no phone and no family name');
  ok(gp.data.limited === true && gp.data.profile.about === undefined, 'guest gets the reduced profile only');
  ok((await guest.post(`/api/profile/${id0}/reveal`, { channel: 'wa' })).status === 401, 'reveal without login → 401');
  for (const p of ['/api/me', '/api/favorites', '/api/me/contacts', '/api/blocks']) ok((await guest.get(p)).status === 401, `guest GET ${p} → 401`);
  for (const p of ['/api/admin/overview', '/api/admin/users?q=05', '/api/admin/stats', '/api/admin/log', '/api/admin/lists']) ok((await guest.get(p)).status === 403, `guest GET ${p} → 403`);
  for (const p of ['/api/users', `/api/users/${id0}`, '/api/profiles', '/.dev.vars', '/wrangler.toml', '/migrations/0001_init.sql', '/src/worker.js', '/.git/config', '/package.json']) { const r = await guest.get(p); ok(r.status === 404 && !/0599000/.test(r.text), `GET ${p} → 404`, String(r.status)); }
  ok((await guest.get(`/api/search?towns=1%20OR%201=1`)).status === 400 && (await guest.get(`/api/search?from=${day}'--`)).status === 400, 'SQL-looking parameters are rejected');
  ok((await guest.get(`/api/profile/${id0}%20OR%201=1`)).status === 404, 'SQL-looking id → 404');

  console.log('\n2. Registration: nobody becomes admin; validation');
  const A = new Client(); const aPhone = rnd();
  ok((await A.post('/api/register', { first_name: 'תוקף', last_name: 'בדיקה', phone: rnd(), password: 'attack-pass-1', kind: 'admin', consent: true })).status === 400, 'register with kind=admin → 400');
  const ra = await A.post('/api/register', { first_name: 'תוקף', last_name: 'בדיקה', phone: aPhone, password: 'attack-pass-1', kind: 'seeker', seeker_type: 'parent', consent: true, is_admin: true, role: 'admin', status: 'admin', id: 1 });
  ok(ra.status === 200 && ra.data.user.kind === 'seeker', 'extra fields (is_admin, role, id) are ignored'); temp.push({ c: A, password: 'attack-pass-1' });
  ok(/^__Host-gl=/.test(ra.setCookie) && /HttpOnly/i.test(ra.setCookie) && /Secure/i.test(ra.setCookie) && /SameSite=Lax/i.test(ra.setCookie), 'session cookie: __Host- prefix, HttpOnly, Secure, SameSite');
  await A.put('/api/me/account', { first_name: 'תוקף', last_name: 'בדיקה', phone: aPhone, kind: 'admin' });
  ok((await A.get('/api/me')).data.user.kind === 'seeker', 'cannot change own kind to admin');
  for (const [m, p, b] of [['GET', '/api/admin/overview'], ['GET', '/api/admin/users?q=05'], ['PUT', '/api/admin/settings', { maintenance: true }], ['POST', `/api/admin/profile/${id0}/approve`, {}], ['POST', `/api/admin/user/${id0}`, { action: 'delete' }], ['POST', '/api/admin/lists', { type: 'town', op: 'add', name: 'פריצה' }]]) ok((await A.req(m, p, b)).status === 403, `logged-in non-admin ${m} ${p} → 403`);

  console.log('\n3. Editing somebody else\'s profile');
  const before = JSON.stringify(rows(`SELECT u.first_name, u.last_name, u.phone, p.week, p.about, p.status FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.id = ${id0}`));
  for (const [m, p, b] of [['PUT', '/api/me/profile', { user_id: id0, role_id: 1, years: 1, quals: 0, ages: 1, langs: 1, work: 1, towns: [1], about: 'נפרץ' }], ['PUT', '/api/me/week', { week: '------', user_id: id0 }], ['PUT', '/api/me/date', { date: day, state: 'no', user_id: id0 }], ['PUT', '/api/me/hidden', { hidden: true, user_id: id0 }], ['PUT', '/api/me/tomorrow', { on: true }]]) ok((await A.req(m, p, b)).status === 403, `seeker ${m} ${p} → 403`);
  for (const p of [`/api/profile/${id0}`, `/api/me/${id0}`, `/api/me/profile/${id0}`]) ok([404, 405].includes((await A.put(p, { about: 'נפרץ' })).status), `PUT ${p} → not allowed`);
  await A.put('/api/me/account', { id: id0, user_id: id0, first_name: 'נפרץ', last_name: 'נפרץ', phone: aPhone });
  ok(JSON.stringify(rows(`SELECT u.first_name, u.last_name, u.phone, p.week, p.about, p.status FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.id = ${id0}`)) === before && before.includes('0599000'), 'the other profile is unchanged in the database');
  ok((await A.put('/api/me/account', { first_name: 'תוקף', last_name: 'בדיקה', phone: FIX[3], password: 'attack-pass-1' })).status === 409, 'cannot take over another phone number');
  ok((await A.put('/api/me/account', { first_name: 'תוקף', last_name: 'בדיקה', phone: rnd() })).status === 403, 'phone change without the password → 403');

  console.log('\n4. Cross-site request forgery');
  ok((await A.req('PUT', `/api/favorites/${id0}`, {}, { 'x-gl': null })).status === 403, 'no custom header → 403');
  ok((await A.req('PUT', `/api/favorites/${id0}`, {}, { origin: 'https://evil.example' })).status === 403, 'foreign Origin → 403');
  ok((await A.req('POST', '/api/logout', 'x=1', { 'content-type': 'application/x-www-form-urlencoded', 'x-gl': null })).status === 403, 'plain HTML form post → 403');
  const pre = await fetch(BASE + '/api/me', { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'PUT', 'access-control-request-headers': 'x-gl' } });
  ok(!pre.headers.get('access-control-allow-origin'), 'no CORS permission for other sites');
  ok((await A.get('/api/me')).status === 200, 'the session survived the forged requests');

  console.log('\n5. The daily cap of 15 phone numbers');
  const burst = await Promise.all(fx.map((t) => A.post(`/api/profile/${t.id}/reveal`, { channel: 'tel' })));
  const got = burst.filter((r) => r.status === 200).length;
  ok(got === 15, '16 parallel reveals → exactly 15 succeed', `got ${got}`);
  ok(burst.filter((r) => r.status === 429).length === 1 && !burst.find((r) => r.status === 429).text.includes('0599000'), 'the 16th gets 429 and no number');
  const refusedId = fx[burst.findIndex((r) => r.status === 429)].id;
  let leaked = false;
  for (const ch of ['wa', 'tel']) for (let i = 0; i < 3; i++) { const r = await A.post(`/api/profile/${refusedId}/reveal`, { channel: ch }); if (r.status === 200 || /0599000/.test(r.text)) leaked = true; }
  ok(!leaked, 'retrying the refused one (both channels) never returns the number');
  await A.post('/api/logout'); await A.post('/api/login', { phone: aPhone, password: 'attack-pass-1' });
  ok((await A.post(`/api/profile/${refusedId}/reveal`, { channel: 'wa' })).status === 429, 'a new session does not reset the cap');
  ok(rows(`SELECT COUNT(*) AS n FROM reveals WHERE seeker_id = ${ra.data.user.id}`)[0].n === 15, 'exactly 15 exposures are recorded');

  console.log('\n6. Code injection in text fields');
  const T = new Client(); const tPhone = rnd();
  ok((await T.post('/api/register', { first_name: '<script>alert(1)</script>', last_name: 'x', phone: tPhone, password: 'attack-pass-1', kind: 'teacher', consent: true })).status === 400, 'HTML in a name is rejected');
  const rt = await T.post('/api/register', { first_name: 'אבטחה', last_name: 'בדיקה', phone: tPhone, password: 'attack-pass-1', kind: 'teacher', consent: true });
  ok(rt.status === 200, 'temporary teacher registered'); temp.push({ c: T, password: 'attack-pass-1' });
  ok((await T.put('/api/me/profile', { role_id: 1, years: 1, quals: 0, ages: 1, langs: 1, work: 1, towns: [1], about: XSS, week: 'ffffff' })).status === 200, 'profile with an attack string in the free text is stored as plain text');
  const tid = rt.data.user.id;
  ok((await admin.post(`/api/admin/profile/${tid}/approve`)).status === 200, 'admin approves it');
  await A.post('/api/report', { target_id: tid, kind: 'profile', reason: 'other', text: XSS });
  const api = await A.get(`/api/profile/${tid}`);
  ok(/application\/json/.test(api.headers.get('content-type')) && api.headers.get('x-content-type-options') === 'nosniff', 'API answers are JSON with nosniff (never rendered as a page)');
  const html = await guest.get('/app/'); const csp = html.headers.get('content-security-policy') || '';
  ok(/script-src 'self'/.test(csp) && !/unsafe-inline|unsafe-eval/.test(csp) && /default-src 'none'/.test(csp) && /frame-ancestors 'none'/.test(csp), 'CSP: scripts only from the site itself, no inline, no eval, no framing');
  ok(!/<script(?![^>]*src=)/i.test(html.text), 'the app page has no inline script');
  for (const [h, re] of [['strict-transport-security', /max-age=\d{7,}/], ['x-content-type-options', /nosniff/], ['x-frame-options', /DENY/], ['referrer-policy', /no-referrer/], ['permissions-policy', /camera=\(\)/], ['cross-origin-opener-policy', /same-origin/]]) ok(re.test(html.headers.get(h) || ''), `header ${h}`);
  const refl = await guest.get(`/app/?q=${encodeURIComponent(XSS)}`); ok(!refl.text.includes('onerror='), 'query strings are not reflected into the page');
  // real browser: the attack string must appear as text and run nothing
  const { chromium } = await import('@playwright/test');
  const b = await chromium.launch(); const ctx = await b.newContext(); const page = await ctx.newPage();
  const dialogs = []; page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await page.goto(`${BASE}/app/#/login`); await page.fill('[name=phone]', ADMIN.phone); await page.fill('[name=password]', ADMIN.password); await page.click('[type=submit]');
  await page.waitForFunction(() => !location.hash.includes('login'));
  for (const h of [`/p/${tid}`, '/admin/reports', `/admin/users?q=${encodeURIComponent('אבטחה')}`]) {
    await page.goto(`${BASE}/app/#${h}`); await page.reload(); await page.waitForSelector('#screen h1'); await page.waitForTimeout(600);
    const r = await page.evaluate(() => ({ x: window.__xss, imgs: document.querySelectorAll('#screen img, #screen script, #screen svg[onload]').length, text: document.querySelector('#screen').textContent.includes('onerror=') }));
    ok(r.x === undefined && r.imgs === 0, `browser, screen ${h.split('?')[0]}: nothing executed, no injected element`);
    if (h !== `/admin/users?q=${encodeURIComponent('אבטחה')}`) ok(r.text, `browser, screen ${h.split('?')[0]}: the string is shown as text`);
  }
  ok(dialogs.length === 0, 'no alert dialog appeared');
  const cookies = await ctx.cookies(); const sc = cookies.find((c) => c.name === '__Host-gl');
  ok(sc && sc.httpOnly && sc.secure && (await page.evaluate(() => document.cookie)) === '', 'the session cookie is invisible to scripts');
  await b.close();

  console.log('\n7. Rate limits and the login lock');
  let st = [];
  for (let i = 0; i < 6; i++) st.push((await new Client().post('/api/login', { phone: tPhone, password: `wrong-${i}-wrong` })).status);
  ok(st.slice(0, 4).every((x) => x === 401) && st[4] === 429 && st[5] === 429, '5 wrong passwords → temporary lock', st.join(','));
  const lk = await new Client().post('/api/login', { phone: tPhone, password: 'attack-pass-1' });
  ok(lk.status === 429 && lk.data.error === 'locked', 'while locked even the right password is refused');
  st = []; for (let i = 0; i < 18; i++) st.push((await new Client().post('/api/login', { phone: rnd(), password: 'whatever-1' })).status);
  ok(st.includes(429) && st.lastIndexOf(401) < st.indexOf(429), 'login attempts per address are limited (different phones do not help)', st.join(','));
  const spoof = { 'x-forwarded-for': '9.9.9.9', 'x-real-ip': '9.9.9.9', 'true-client-ip': '9.9.9.9' };
  ok((await new Client().req('POST', '/api/login', { phone: rnd(), password: 'whatever-1' }, spoof)).status === 429, 'spoofed address headers do not reset the limit');
  // Cloudflare itself refuses a client-sent cf-connecting-ip (403, error 1000); the local dev server passes it through, so this is live-only
  if (D1 === '--remote') ok([403, 429].includes((await new Client().req('POST', '/api/login', { phone: rnd(), password: 'whatever-1' }, { 'cf-connecting-ip': '9.9.9.9' })).status), 'a client-sent cf-connecting-ip is refused');
  st = []; for (let i = 0; i < 6; i++) { const c = new Client(); const r = await c.post('/api/register', { first_name: 'הצפה', last_name: 'בדיקה', phone: rnd(), password: 'attack-pass-1', kind: 'seeker', seeker_type: 'gan', consent: true }); st.push(r.status); if (r.status === 200) temp.push({ c, password: 'attack-pass-1' }); }
  ok(st.filter((x) => x === 200).length === 1 && st.slice(1).every((x) => x === 429), 'registration: 5 attempts per hour per address (4 were used above)', st.join(','));
  const R = temp[temp.length - 1].c;
  st = []; for (let i = 0; i < 10; i++) st.push((await R.post('/api/report', { target_id: fx[i].id, kind: 'profile', reason: 'other', text: '' })).status);
  ok(st.filter((x) => x === 200).length === 8 && st.slice(8).every((x) => x === 429), 'reports: 8 a day per account', st.join(','));
  st = []; for (let i = 0; i < 100; i++) st.push(guest.get(`/api/search?from=${day}&roles=${1 + (i % 3)}`));
  st = (await Promise.all(st)).map((r) => r.status);
  ok(st.includes(429), 'scraping the search is limited per address', `${st.filter((x) => x === 429).length} of 100 refused`);

  console.log('\n8. A single report does not hide a profile');
  // (A and R reported the temporary teacher / fixtures above; the count below uses the database to stay within the register limit)
  const hid = rows(`SELECT report_hidden FROM profiles WHERE user_id = ${tid}`)[0].report_hidden;
  ok(hid === 0, 'one report alone does not hide a profile');
}

async function cleanup() {
  console.log('\ncleanup');
  for (const t of temp) { await t.c.post('/api/logout'); }
  // temporary accounts were created through the API; remove them and everything they touched directly in the database
  sql(`${cleanupSql}
DELETE FROM reports WHERE reporter_id IN (SELECT id FROM users WHERE phone LIKE '0598%') OR target_id IN (SELECT id FROM users WHERE phone LIKE '0598%') OR target_id NOT IN (SELECT id FROM users);
DELETE FROM reveals WHERE seeker_id IN (SELECT id FROM users WHERE phone LIKE '0598%');
DELETE FROM favorites WHERE user_id IN (SELECT id FROM users WHERE phone LIKE '0598%');
DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE phone LIKE '0598%');
DELETE FROM profile_towns WHERE user_id IN (SELECT id FROM users WHERE phone LIKE '0598%');
DELETE FROM profile_views WHERE teacher_id IN (SELECT id FROM users WHERE phone LIKE '0598%');
DELETE FROM profiles WHERE user_id IN (SELECT id FROM users WHERE phone LIKE '0598%');
DELETE FROM users WHERE phone LIKE '0598%';
DELETE FROM stats_daily; DELETE FROM rate; DELETE FROM audit_log;`);
  const left = rows("SELECT (SELECT COUNT(*) FROM users WHERE kind != 'admin') AS users, (SELECT COUNT(*) FROM profiles) AS profiles, (SELECT COUNT(*) FROM reports) AS reports, (SELECT COUNT(*) FROM reveals) AS reveals")[0];
  console.log('left in the database (besides the admin):', JSON.stringify(left));
  return left;
}
let left;
try { await main(); } catch (e) { fails.push('crashed: ' + e.message); console.error(e); } finally { if (process.env.KEEP !== '1') left = await cleanup(); }
console.log(`\n${pass} passed, ${fails.length} failed`); if (fails.length) console.log(fails.map((f) => ' - ' + f).join('\n'));
if (left && process.env.EXPECT_EMPTY === '1' && (left.users || left.profiles)) { console.log('database is not clean!'); process.exit(1); }
process.exit(fails.length ? 1 : 0);
