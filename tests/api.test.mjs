// API tests against a running local server (npm run dev:test). Rate limits are off here (RATE_OFF=1); they are tested in tests/security.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { israelDate, addDays, dow, nextWorkday } from '../public/app/logic.js';

const BASE = process.env.BASE || 'http://localhost:8787';
const ADMIN = { phone: process.env.ADMIN_PHONE || '0500000000', password: process.env.ADMIN_PASSWORD || 'admin-local-pass-1' };
const RUN = String(Date.now()).slice(-6);
let seq = 0;
const phone = () => `052${RUN}${String(seq++).padStart(1, '0')}`.slice(0, 10).padEnd(10, '0');
const uniq = new Set();
function newPhone() { let p; do { p = '05' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'); } while (uniq.has(p)); uniq.add(p); return p; }

class Client {
  constructor() { this.cookie = ''; }
  async req(method, path, body, headers = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (method !== 'GET' && !('x-gl' in h)) h['x-gl'] = '1';
    if (h['x-gl'] === null) delete h['x-gl'];
    if (body !== undefined) h['content-type'] = 'application/json';
    const r = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data, text, headers: r.headers };
  }
  get(p) { return this.req('GET', p); }
  post(p, b = {}) { return this.req('POST', p, b); }
  put(p, b = {}) { return this.req('PUT', p, b); }
  del(p) { return this.req('DELETE', p); }
}
const reg = (over = {}) => ({ first_name: 'דנה', last_name: 'לוינסקי', phone: newPhone(), password: 'sisma-tova-1', kind: 'seeker', seeker_type: 'gan', consent: true, ...over });
async function newUser(over) {
  const c = new Client(); const body = reg(over);
  const r = await c.post('/api/register', body);
  assert.equal(r.status, 200, r.text);
  c.me = r.data.user; c.creds = { phone: body.phone, password: body.password };
  return c;
}
const admin = new Client();
const PROFILE = { role_id: 1, years: 12, quals: 5, ages: 3, langs: 1, work: 1, towns: [1], about: 'גננת מנוסה', week: 'ffffff' };
async function newTeacher(over = {}, profile = {}, approve = true) {
  const c = await newUser({ kind: 'teacher', seeker_type: undefined, first_name: 'רונית', last_name: 'כהנוביץ', ...over });
  const r = await c.put('/api/me/profile', { ...PROFILE, ...profile });
  assert.equal(r.status, 200, r.text);
  if (approve) assert.equal((await admin.post(`/api/admin/profile/${c.me.id}/approve`)).status, 200);
  return c;
}
const today = israelDate();
const workday = dow(today) === 6 ? addDays(today, 1) : today;

test('admin login', async () => {
  const r = await admin.post('/api/login', ADMIN);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.data.user.kind, 'admin');
});

test('security headers on API and on pages', async () => {
  for (const p of ['/api/boot', '/']) {
    const r = await new Client().get(p);
    assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.ok(r.headers.get('strict-transport-security'));
  }
});

test('register: validation of every field', async () => {
  const c = new Client();
  const badOnes = [
    { first_name: '' }, { first_name: '<script>alert(1)</script>' }, { last_name: 'a'.repeat(31) }, { phone: '12345' }, { phone: '+15551234567' },
    { password: 'short' }, { kind: 'admin' }, { kind: 'seeker', seeker_type: 'x' }, { consent: false }, { consent: 'yes' },
  ];
  for (const b of badOnes) { const r = await c.post('/api/register', reg(b)); assert.equal(r.status, 400, JSON.stringify(b) + r.text); }
  assert.equal((await c.req('POST', '/api/register', undefined)).status, 400);
});

test('register + session cookie flags + duplicate phone + login/logout', async () => {
  const c = new Client(); const body = reg();
  const r = await fetch(BASE + '/api/register', { method: 'POST', headers: { 'content-type': 'application/json', 'x-gl': '1' }, body: JSON.stringify(body) });
  const sc = r.headers.get('set-cookie');
  assert.match(sc, /^__Host-gl=/); assert.match(sc, /HttpOnly/); assert.match(sc, /Secure/); assert.match(sc, /SameSite=Lax/); assert.match(sc, /Path=\//);
  assert.equal((await c.post('/api/register', body)).status, 409);
  assert.equal((await c.post('/api/login', { phone: body.phone, password: 'wrong-password' })).status, 401);
  const ok = await c.post('/api/login', { phone: body.phone.replace(/^0/, '+972'), password: body.password });
  assert.equal(ok.status, 200);
  assert.equal((await c.get('/api/me')).status, 200);
  await c.post('/api/logout');
  assert.equal((await c.get('/api/me')).status, 401);
});

test('nobody becomes admin through the API', async () => {
  const c = await newUser({ is_admin: true, role: 'admin', status: 'active' });
  assert.equal(c.me.kind, 'seeker');
  for (const p of ['/api/admin/overview', '/api/admin/users?q=aa', '/api/admin/stats', '/api/admin/lists', '/api/admin/log']) assert.equal((await c.get(p)).status, 403, p);
  assert.equal((await c.put('/api/admin/settings', { maintenance: true })).status, 403);
  assert.equal((await c.post('/api/admin/user/1', { action: 'block' })).status, 403);
  assert.equal((await c.post('/api/admin/profile/1/approve')).status, 403);
  await c.put('/api/me/account', { first_name: 'דנה', last_name: 'לוינסקי', phone: c.creds.phone, kind: 'admin' });
  assert.equal((await c.get('/api/me')).data.user.kind, 'seeker');
  assert.equal((await new Client().get('/api/admin/overview')).status, 403);
});

test('5 wrong passwords lock the account', async () => {
  const c = await newUser(); const x = new Client();
  for (let i = 0; i < 4; i++) assert.equal((await x.post('/api/login', { phone: c.creds.phone, password: 'nope-nope-' + i })).status, 401);
  assert.equal((await x.post('/api/login', { phone: c.creds.phone, password: 'nope-nope-5' })).status, 429);
  const r = await x.post('/api/login', c.creds); // even the right password is refused while locked
  assert.equal(r.status, 429); assert.equal(r.data.error, 'locked');
});

test('CSRF: state-changing calls need the custom header and our own Origin', async () => {
  const c = await newUser();
  assert.equal((await c.req('POST', '/api/logout', {}, { 'x-gl': null })).status, 403);
  assert.equal((await c.req('POST', '/api/logout', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await c.req('POST', '/api/logout', {}, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await c.get('/api/me')).status, 200);
  const pre = await fetch(BASE + '/api/me', { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'PUT' } });
  assert.equal(pre.headers.get('access-control-allow-origin'), null);
});

test('teacher profile: new profile waits for approval and is not searchable; approval makes it searchable', async () => {
  const t = await newTeacher({}, {}, false);
  const guest = new Client();
  const find = async () => (await guest.get(`/api/search?from=${workday}`)).data.results.find((r) => r.id === t.me.id);
  assert.equal(await find(), undefined);
  assert.equal((await t.get('/api/me')).data.profile.status, 'pending');
  const ov = await admin.get('/api/admin/overview');
  const row = ov.data.pending.find((p) => p.id === t.me.id);
  assert.equal(row.phone, t.creds.phone); assert.equal(row.last_name, 'כהנוביץ');
  await admin.post(`/api/admin/profile/${t.me.id}/approve`);
  assert.ok(await find());
});

test('guest gets the reduced card only: no phone, no full family name, anywhere', async () => {
  const t = await newTeacher({ last_name: 'זלמנוביץ' });
  const guest = new Client();
  const s = await guest.get(`/api/search?from=${workday}`);
  const cardRow = s.data.results.find((r) => r.id === t.me.id);
  assert.deepEqual(Object.keys(cardRow).sort(), ['confirmed', 'dates', 'fav', 'first_name', 'id', 'li', 'role', 'towns', 'tomorrow', 'updated_at', 'week', 'years'].sort());
  assert.equal(cardRow.li, 'ז');
  const p = await guest.get(`/api/profile/${t.me.id}`);
  assert.equal(p.data.limited, true);
  for (const txt of [s.text, p.text]) { assert.ok(!txt.includes(t.creds.phone)); assert.ok(!txt.includes('זלמנוביץ')); assert.ok(!txt.includes(t.creds.phone.slice(1))); }
  assert.equal(p.data.profile.about, undefined); assert.equal(p.data.profile.quals, undefined);
  assert.equal((await guest.post(`/api/profile/${t.me.id}/reveal`, { channel: 'wa' })).status, 401);
  for (const path of ['/api/favorites', '/api/me', '/api/blocks', '/api/me/contacts']) assert.equal((await guest.get(path)).status, 401);
  // logged in: full profile, but phone and family name still only after the reveal call
  const seeker = await newUser();
  const full = await seeker.get(`/api/profile/${t.me.id}`);
  assert.equal(full.data.profile.about, 'גננת מנוסה');
  assert.ok(!full.text.includes(t.creds.phone)); assert.ok(!full.text.includes('זלמנוביץ'));
  const rv = await seeker.post(`/api/profile/${t.me.id}/reveal`, { channel: 'wa' });
  assert.deepEqual(rv.data, { phone: t.creds.phone, last_name: 'זלמנוביץ', first_name: 'רונית' });
  // the teacher sees who contacted her (first name + initial only)
  const ct = await t.get('/api/me/contacts');
  assert.equal(ct.data.contacts[0].id, seeker.me.id); assert.ok(!ct.text.includes('לוינסקי')); assert.ok(!ct.text.includes(seeker.creds.phone));
});

test('matching rules through the API: "no" hides, "yes" and the tomorrow switch confirm and come first, weekly otherwise', async () => {
  const d1 = nextWorkday(workday); const d2 = nextWorkday(d1);
  const tomorrow = addDays(today, 1);
  const weekly = await newTeacher({}, { towns: [3], week: 'ffffff' });
  const yes = await newTeacher({}, { towns: [3], week: '------' });
  const no = await newTeacher({}, { towns: [3], week: 'ffffff' });
  assert.equal((await yes.put('/api/me/date', { date: d1, state: 'yes', part: 'm' })).status, 200);
  assert.equal((await no.put('/api/me/date', { date: d1, state: 'no' })).status, 200);
  const g = new Client();
  const ids = async (q) => (await g.get(`/api/search?towns=3&${q}`)).data.results.filter((r) => [weekly, yes, no].some((t) => t.me.id === r.id));
  let r = await ids(`from=${d1}`);
  assert.deepEqual(r.map((x) => x.id), [yes.me.id, weekly.me.id]);
  assert.equal(r[0].confirmed, true); assert.equal(r[1].confirmed, false);
  r = await ids(`from=${d1}&part=a`); // "yes" was for the morning only
  assert.deepEqual(r.map((x) => x.id), [weekly.me.id]);
  r = await ids(`from=${d2}`); // no special date → weekly only
  assert.deepEqual(r.map((x) => x.id).sort(), [weekly.me.id, no.me.id].sort());
  // the weekly teacher updates her availability now → she is the freshest of the unconfirmed
  await no.put('/api/me/week', { week: 'mfmfmf' });
  r = await ids(`from=${d2}`);
  assert.equal(r[0].id, no.me.id);
  // tomorrow switch
  if (dow(tomorrow) !== 6) {
    assert.equal((await weekly.put('/api/me/tomorrow', { on: true })).status, 200);
    r = await ids(`from=${tomorrow}`);
    const w = r.find((x) => x.id === weekly.me.id);
    assert.equal(w.confirmed, true); assert.equal(w.tomorrow, true);
    assert.equal((await weekly.get('/api/me')).data.profile.tomorrow_on, true);
  } else assert.equal((await weekly.put('/api/me/tomorrow', { on: true })).status, 400);
  // filters: role, languages (all), ages
  assert.equal((await ids(`from=${d2}&roles=2`)).length, 0);
  assert.equal((await ids(`from=${d2}&langs=3`)).length, 0);
  assert.equal((await ids(`from=${d2}&langs=1&ages=1&work=1&roles=1`)).length, 2);
  // nothing found → suggestions to widen
  const z = await g.get(`/api/search?towns=3&roles=2&from=${d2}`);
  assert.equal(z.data.total, 0); assert.ok(z.data.suggestions.some((s) => s.type === 'role' && s.count >= 2));
});

test('availability validation', async () => {
  const t = await newTeacher();
  const sat = addDays(today, 6 - dow(today) || 7);
  for (const b of [{ date: addDays(today, -1), state: 'yes', part: 'f' }, { date: addDays(today, 61), state: 'yes', part: 'f' }, { date: sat, state: 'yes', part: 'f' }, { date: workday, state: 'maybe' }, { date: workday, state: 'yes', part: 'x' }, { date: 'abc', state: 'no' }]) {
    assert.equal((await t.put('/api/me/date', b)).status, 400, JSON.stringify(b));
  }
  for (const w of ['fffff', 'fffffff', 'xxxxxx', 5, null]) assert.equal((await t.put('/api/me/week', { week: w })).status, 400);
  assert.equal((await t.put('/api/me/tomorrow', { on: 'yes' })).status, 400);
  const bad = [{ role_id: 99 }, { towns: [] }, { towns: [99] }, { years: -1 }, { years: 1.5 }, { quals: 8 }, { ages: 0 }, { langs: 32 }, { work: 0 }, { about: 'x'.repeat(301) }];
  for (const b of bad) assert.equal((await t.put('/api/me/profile', { ...PROFILE, ...b })).status, 400, JSON.stringify(b));
  assert.equal((await t.put('/api/me/profile', { ...PROFILE, about: 'א'.repeat(300) })).status, 200);
});

test('a user can only change what is theirs', async () => {
  const t = await newTeacher(); const s = await newUser(); const before = (await t.get('/api/me')).data;
  for (const [m, p, b] of [['PUT', '/api/me/profile', { ...PROFILE, user_id: t.me.id }], ['PUT', '/api/me/week', { week: '------', user_id: t.me.id }], ['PUT', '/api/me/date', { date: workday, state: 'no', user_id: t.me.id }], ['PUT', '/api/me/tomorrow', { on: true }], ['POST', '/api/me/confirm', {}], ['PUT', '/api/me/hidden', { hidden: true }]]) {
    assert.equal((await s.req(m, p, b)).status, 403, p);
  }
  for (const p of [`/api/profile/${t.me.id}`, `/api/me/profile/${t.me.id}`, `/api/users/${t.me.id}`]) assert.ok([404, 405].includes((await s.put(p, PROFILE)).status), p);
  await s.put('/api/me/account', { id: t.me.id, user_id: t.me.id, first_name: 'האקר', last_name: 'רע', phone: s.creds.phone });
  assert.deepEqual((await t.get('/api/me')).data, before);
  // phone change needs the current password, and cannot take somebody else's number
  assert.equal((await s.put('/api/me/account', { first_name: 'דנה', last_name: 'לוינסקי', phone: newPhone() })).status, 403);
  assert.equal((await s.put('/api/me/account', { first_name: 'דנה', last_name: 'לוינסקי', phone: t.creds.phone, password: s.creds.password })).status, 409);
});

test('changing name or phone sends an approved profile back to the approval queue', async () => {
  const t = await newTeacher();
  const g = new Client();
  const visible = async () => !!(await g.get(`/api/search?from=${workday}`)).data.results.find((r) => r.id === t.me.id);
  assert.equal(await visible(), true);
  const r = await t.put('/api/me/account', { first_name: 'רונית', last_name: 'כהן', phone: t.creds.phone });
  assert.equal(r.data.repending, true);
  assert.equal(await visible(), false);
  await admin.post(`/api/admin/profile/${t.me.id}/approve`);
  const np = newPhone();
  assert.equal((await t.put('/api/me/account', { first_name: 'רונית', last_name: 'כהן', phone: np, password: t.creds.password })).data.repending, true);
  assert.equal(await visible(), false);
  // other profile edits do not need a new approval
  await admin.post(`/api/admin/profile/${t.me.id}/approve`);
  await t.put('/api/me/profile', { ...PROFILE, years: 13 });
  assert.equal(await visible(), true);
});

test('daily cap: at most 15 different phone numbers a day, parallel requests included', async () => {
  const teachers = [];
  for (let i = 0; i < 17; i++) teachers.push(await newTeacher());
  const s = await newUser();
  const res = await Promise.all(teachers.map((t) => s.post(`/api/profile/${t.me.id}/reveal`, { channel: 'tel' })));
  assert.equal(res.filter((r) => r.status === 200).length, 15);
  assert.equal(res.filter((r) => r.status === 429 && r.data.error === 'cap').length, 2);
  const okId = teachers[res.findIndex((r) => r.status === 200)].me.id;
  assert.equal((await s.post(`/api/profile/${okId}/reveal`, { channel: 'wa' })).status, 200); // the same teacher again is not a new exposure
  const blockedOne = teachers[res.findIndex((r) => r.status === 429)];
  assert.ok(!(await s.post(`/api/profile/${blockedOne.me.id}/reveal`, { channel: 'wa' })).text.includes(blockedOne.creds.phone));
  assert.equal((await s.post(`/api/profile/${s.me.id}/reveal`, { channel: 'wa' })).status, 400);
  assert.equal((await s.post(`/api/profile/${okId}/reveal`, { channel: 'sms' })).status, 400);
});

test('favourites, blocks: a blocked user neither sees nor is seen', async () => {
  const t = await newTeacher(); const s = await newUser();
  assert.equal((await s.put(`/api/favorites/${t.me.id}`)).status, 200);
  assert.equal((await s.get('/api/favorites')).data.results[0].id, t.me.id);
  assert.equal((await s.put('/api/favorites/999999')).status, 404);
  await s.post(`/api/profile/${t.me.id}/reveal`, { channel: 'wa' });
  // the teacher blocks the seeker who contacted her
  assert.equal((await t.put(`/api/blocks/${s.me.id}`)).status, 200);
  assert.equal((await s.get(`/api/profile/${t.me.id}`)).status, 404);
  assert.equal((await s.post(`/api/profile/${t.me.id}/reveal`, { channel: 'wa' })).status, 404);
  assert.equal((await s.get(`/api/search?from=${workday}`)).data.results.find((r) => r.id === t.me.id), undefined);
  assert.equal((await s.get('/api/favorites')).data.results.length, 0);
  assert.equal((await t.get('/api/blocks')).data.blocks[0].id, s.me.id);
  assert.equal((await t.del(`/api/blocks/${s.me.id}`)).status, 200);
  assert.equal((await s.get(`/api/profile/${t.me.id}`)).status, 200);
  // the other direction: a seeker blocks a teacher
  await s.put(`/api/blocks/${t.me.id}`);
  assert.equal((await s.get(`/api/search?from=${workday}`)).data.results.find((r) => r.id === t.me.id), undefined);
});

test('reports: 3 different reporters hide a profile until the admin checks; teacher can report only a seeker who contacted her', async () => {
  const t = await newTeacher(); const g = new Client();
  const visible = async () => !!(await g.get(`/api/search?from=${workday}`)).data.results.find((r) => r.id === t.me.id);
  const reporters = [await newUser(), await newUser(), await newUser()];
  assert.equal((await reporters[0].post('/api/report', { target_id: t.me.id, kind: 'profile', reason: 'nope', text: '' })).status, 400);
  assert.equal((await reporters[0].post('/api/report', { target_id: t.me.id, kind: 'profile', reason: 'other', text: 'x'.repeat(501) })).status, 400);
  for (let i = 0; i < 2; i++) await reporters[0].post('/api/report', { target_id: t.me.id, kind: 'profile', reason: 'phone', text: '<img src=x onerror=alert(1)>' });
  await reporters[1].post('/api/report', { target_id: t.me.id, kind: 'profile', reason: 'details', text: '' });
  assert.equal(await visible(), true); // two reporters (one twice) are not enough
  await reporters[2].post('/api/report', { target_id: t.me.id, kind: 'profile', reason: 'behavior', text: '' });
  assert.equal(await visible(), false);
  const ov = await admin.get('/api/admin/overview');
  assert.equal(ov.data.reports.filter((r) => r.target_id === t.me.id).length, 3);
  assert.equal((await admin.post(`/api/admin/user/${t.me.id}`, { action: 'unhide' })).status, 200);
  assert.equal(await visible(), true);
  // teacher → seeker
  const stranger = await newUser();
  assert.equal((await t.post('/api/report', { target_id: stranger.me.id, kind: 'seeker', reason: 'behavior', text: '' })).status, 404);
  await stranger.post(`/api/profile/${t.me.id}/reveal`, { channel: 'wa' });
  assert.equal((await t.post('/api/report', { target_id: stranger.me.id, kind: 'seeker', reason: 'behavior', text: 'הטריד' })).status, 200);
});

test('hide by the teacher herself, reject with a reason and resubmit', async () => {
  const t = await newTeacher(); const g = new Client();
  const visible = async () => !!(await g.get(`/api/search?from=${workday}`)).data.results.find((r) => r.id === t.me.id);
  assert.equal((await t.put('/api/me/hidden', { hidden: true })).data.profile.status, 'hidden');
  assert.equal(await visible(), false);
  assert.equal((await t.put('/api/me/hidden', { hidden: false })).data.profile.status, 'active');
  const p = await newTeacher({}, {}, false);
  assert.equal((await admin.post(`/api/admin/profile/${p.me.id}/reject`, { reason: '' })).status, 400);
  assert.equal((await admin.post(`/api/admin/profile/${p.me.id}/reject`, { reason: 'חסר שם מלא' })).status, 200);
  const me = (await p.get('/api/me')).data.profile;
  assert.equal(me.status, 'rejected'); assert.equal(me.reject_reason, 'חסר שם מלא');
  assert.equal((await p.put('/api/me/profile', PROFILE)).data.profile.status, 'pending');
});

test('admin: block, password reset link (single use, old sessions die), lists, settings, stats, journal', async () => {
  const t = await newTeacher();
  await admin.post(`/api/admin/user/${t.me.id}`, { action: 'block' });
  assert.equal((await t.get('/api/me')).status, 401);
  assert.equal((await new Client().post('/api/login', t.creds)).status, 403);
  await admin.post(`/api/admin/user/${t.me.id}`, { action: 'unblock' });
  assert.equal((await t.post('/api/login', t.creds)).status, 200);
  assert.equal((await t.get('/api/me')).data.profile.status, 'pending');

  const link = (await admin.post(`/api/admin/user/${t.me.id}`, { action: 'reset_link' })).data.link;
  const token = link.split('/reset/')[1];
  assert.ok(token.length >= 40);
  const anon = new Client();
  assert.equal((await anon.post('/api/reset', { token: token.slice(0, -2) + 'xx', password: 'brand-new-pass' })).status, 400);
  assert.equal((await anon.post('/api/reset', { token, password: 'short' })).status, 400);
  assert.equal((await anon.post('/api/reset', { token, password: 'brand-new-pass' })).status, 200);
  assert.equal((await anon.post('/api/reset', { token, password: 'another-pass-2' })).status, 400);
  assert.equal((await t.get('/api/me')).status, 401);
  assert.equal((await anon.post('/api/login', { phone: t.creds.phone, password: 'brand-new-pass' })).status, 200);

  const name = 'נס ציונה ' + RUN.replace(/\d/g, (d) => 'אבגדהוזחטי'[d]);
  const l = await admin.post('/api/admin/lists', { type: 'town', op: 'add', name });
  const town = l.data.towns.find((x) => x.name === name);
  assert.ok(town);
  assert.ok((await new Client().get('/api/boot')).data.towns.some((x) => x.id === town.id));
  await admin.post('/api/admin/lists', { type: 'town', op: 'toggle', id: town.id });
  assert.ok(!(await new Client().get('/api/boot')).data.towns.some((x) => x.id === town.id));
  assert.equal((await admin.post('/api/admin/lists', { type: 'users', op: 'add', name: 'x' })).status, 400);

  assert.equal((await admin.put('/api/admin/settings', { system_message: 'שלום לכולם', min_version: '1.0.0', admin_phone: '050-1112233' })).status, 200);
  const boot = (await new Client().get('/api/boot')).data;
  assert.equal(boot.system_message, 'שלום לכולם'); assert.equal(boot.admin_phone, '0501112233');
  assert.equal((await admin.put('/api/admin/settings', { min_version: 'abc' })).status, 400);
  await admin.put('/api/admin/settings', { system_message: '', min_version: '', admin_phone: '' });

  const st = (await admin.get('/api/admin/stats')).data;
  assert.ok(st.active_teachers > 0); assert.ok(st.searches_week > 0); assert.ok(st.contacts_week > 0); assert.equal(st.towns.length >= 3, true);
  const log = await admin.get('/api/admin/log');
  assert.ok(log.data.log.some((e) => e.action === 'user_block')); assert.ok(log.data.log.some((e) => e.action === 'profile_approved'));
  assert.ok(!/05\d{8}/.test(log.text));
});

test('maintenance mode stops everything except boot and login, the admin keeps working', async () => {
  const s = await newUser();
  await admin.put('/api/admin/settings', { maintenance: true });
  try {
    assert.equal((await s.get(`/api/search?from=${workday}`)).status, 503);
    assert.equal((await s.get('/api/boot')).data.maintenance, true);
    assert.equal((await admin.get('/api/admin/stats')).status, 200);
  } finally { await admin.put('/api/admin/settings', { maintenance: false }); }
  assert.equal((await s.get(`/api/search?from=${workday}`)).status, 200);
});

test('deleting an account really deletes it', async () => {
  const t = await newTeacher(); const s = await newUser();
  await s.put(`/api/favorites/${t.me.id}`);
  await s.post(`/api/profile/${t.me.id}/reveal`, { channel: 'wa' });
  assert.equal((await t.post('/api/me/delete', { password: 'wrong-wrong' })).status, 403);
  assert.equal((await t.post('/api/me/delete', { password: t.creds.password })).status, 200);
  assert.equal((await t.get('/api/me')).status, 401);
  assert.equal((await new Client().post('/api/login', t.creds)).status, 401);
  assert.equal((await s.get(`/api/profile/${t.me.id}`)).status, 404);
  assert.equal((await s.get('/api/favorites')).data.results.length, 0);
  assert.equal((await admin.get(`/api/admin/users?q=${t.creds.phone}`)).data.users.length, 0);
  const log = (await admin.get('/api/admin/log')).data.log.find((e) => e.action === 'account_deleted_by_user');
  assert.deepEqual([log.target_id, log.detail], [null, 'teacher']);
  // the phone number is free again
  assert.equal((await new Client().post('/api/register', reg({ phone: t.creds.phone }))).status, 200);
  // admin deletion
  await admin.post(`/api/admin/user/${s.me.id}`, { action: 'delete' });
  assert.equal((await s.get('/api/me')).status, 401);
  assert.equal((await admin.post(`/api/admin/user/${admin.me?.id || 1}`, { action: 'delete' })).status, 404);
});

test('unknown paths, wrong methods, oversized bodies, bad ids', async () => {
  const c = await newUser();
  assert.equal((await c.get('/api/nope')).status, 404);
  assert.equal((await c.post('/api/boot')).status, 405);
  assert.equal((await c.get('/api/profile/0')).status, 404);
  assert.equal((await c.get('/api/profile/1e3')).status, 404);
  assert.equal((await c.get("/api/search?towns=1'%20OR%201=1--")).status, 400);
  assert.equal((await c.get('/api/search?from=2026-13-45')).status, 400);
  assert.equal((await c.post('/api/report', { target_id: 1, kind: 'profile', reason: 'other', text: 'x'.repeat(9000) })).status, 413);
  const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'x-gl': '1', 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(r.status, 400);
});
