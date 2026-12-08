// גננת להיום – one Worker: static site + JSON API + scheduled jobs.
// Every API action checks by itself who the caller is and what they may do. The device never reaches the database.
import {
  israelDate, addDays, dow, isValidDate, matchProfile, sortResults, searchDates, freshness, nextWorkday, prevWorkday,
  QUALS, AGES, LANGS, WORK_TYPES, REPORT_REASONS, SPECIAL_DAYS_AHEAD, EXPIRE_DAYS, DAILY_REVEAL_CAP, cmpVer,
} from '../public/app/logic.js';
import {
  HttpError, bad, json, readBody, rate, clientKey, hashPassword, verifyPassword, createSession, sessionCookie, currentUser, readCookie, COOKIE,
  sha256, randomToken, notify, audit, vName, vPhone, vPassword, vText, vInt, vMask, vEnum, vIdList, parseId, qInts,
} from './util.js';
import pkg from '../package.json';

const VERSION = pkg.version;
const REPO = 'israelb014/ganenet-lahayom';
const CONTACT_EMAIL = 'ib@ib-fix.com';
const DAY = 86400000;

// ---------------------------------------------------------------- security headers
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
function secure(res, extra = {}) {
  const h = new Headers(res.headers);
  h.set('content-security-policy', CSP);
  h.set('strict-transport-security', 'max-age=63072000; includeSubDomains');
  h.set('x-content-type-options', 'nosniff');
  h.set('x-frame-options', 'DENY');
  h.set('referrer-policy', 'no-referrer');
  h.set('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  h.set('cross-origin-opener-policy', 'same-origin');
  h.set('cross-origin-resource-policy', 'same-origin');
  for (const [k, v] of Object.entries(extra)) h.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

// ---------------------------------------------------------------- small db helpers
const db = (env) => env.DB;
const all = async (stmt) => (await stmt.all()).results || [];
async function getSettings(env) {
  const rows = await all(db(env).prepare('SELECT key, value FROM settings'));
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
async function lists(env, onlyActive = true) {
  const w = onlyActive ? 'WHERE active = 1' : '';
  const [roles, towns] = await Promise.all([
    all(db(env).prepare(`SELECT id, name, active FROM roles ${w} ORDER BY sort, id`)),
    all(db(env).prepare(`SELECT id, name, active FROM towns ${w} ORDER BY sort, id`)),
  ]);
  return { roles, towns };
}
const publicUser = (u) => u && ({ id: u.id, first_name: u.first_name, last_name: u.last_name, phone: u.phone, kind: u.kind, seeker_type: u.seeker_type });
function requireUser(c) { if (!c.user) throw new HttpError(401, 'auth', 'צריך להתחבר'); return c.user; }
function requireAdmin(c) { if (!c.user || c.user.kind !== 'admin') throw new HttpError(403, 'forbidden', 'אין הרשאה'); return c.user; }
function requireTeacher(c) { const u = requireUser(c); if (u.kind !== 'teacher') throw new HttpError(403, 'forbidden', 'אין הרשאה'); return u; }

async function blockedIds(env, userId) {
  if (!userId) return new Set();
  const rows = await all(db(env).prepare('SELECT blocker_id, blocked_id FROM blocks WHERE blocker_id = ?1 OR blocked_id = ?1').bind(userId));
  return new Set(rows.map((r) => (r.blocker_id === userId ? r.blocked_id : r.blocker_id)));
}
async function touchAvailability(env, userId) {
  await db(env).prepare("UPDATE profiles SET avail_updated_at = ?, status = CASE WHEN status = 'expired' THEN 'active' ELSE status END WHERE user_id = ?").bind(Date.now(), userId).run();
}
/** Really deletes an account and everything that belongs to it. */
async function deleteUserData(env, id) {
  const d = db(env);
  await d.batch([
    d.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    d.prepare('DELETE FROM profile_towns WHERE user_id = ?').bind(id),
    d.prepare('DELETE FROM special_dates WHERE user_id = ?').bind(id),
    d.prepare('DELETE FROM profiles WHERE user_id = ?').bind(id),
    d.prepare('DELETE FROM favorites WHERE user_id = ?1 OR teacher_id = ?1').bind(id),
    d.prepare('DELETE FROM reveals WHERE seeker_id = ?1 OR teacher_id = ?1').bind(id),
    d.prepare('DELETE FROM blocks WHERE blocker_id = ?1 OR blocked_id = ?1').bind(id),
    d.prepare('DELETE FROM reports WHERE target_id = ?').bind(id),
    d.prepare('UPDATE reports SET reporter_id = NULL WHERE reporter_id = ?').bind(id),
    d.prepare('DELETE FROM reset_tokens WHERE user_id = ?').bind(id),
    d.prepare('DELETE FROM profile_views WHERE teacher_id = ?').bind(id),
    d.prepare('DELETE FROM rate WHERE key LIKE ?').bind(`%:u:${id}`),
    d.prepare('DELETE FROM users WHERE id = ?').bind(id),
  ]);
}

// ---------------------------------------------------------------- search
const CARD_SQL = `SELECT p.user_id AS id, u.first_name, substr(u.last_name, 1, 1) AS li, r.name AS role, p.role_id, p.years, p.week, p.tomorrow_date,
  p.avail_updated_at, p.quals_mask, p.ages_mask, p.langs_mask, p.work_mask, p.about,
  (SELECT group_concat(t.name, '|') FROM profile_towns pt JOIN towns t ON t.id = pt.town_id WHERE pt.user_id = p.user_id) AS towns
  FROM profiles p JOIN users u ON u.id = p.user_id JOIN roles r ON r.id = p.role_id
  WHERE p.status = 'active' AND p.report_hidden = 0 AND u.status = 'active'`;

/** What a guest may get. Never a phone number, never a full family name. */
function card(row, match, today) {
  return {
    id: row.id, first_name: row.first_name, li: row.li, role: row.role, towns: row.towns ? row.towns.split('|') : [], years: row.years,
    week: row.week, tomorrow: row.tomorrow_date === addDays(today, 1), updated_at: row.avail_updated_at,
    confirmed: match ? match.confirmed : false, dates: match ? match.dates.slice(0, 31) : [],
  };
}
function parseFilters(url) {
  const q = url.searchParams;
  const f = {
    from: q.get('from') || '', to: q.get('to') || '', dows: qInts(q.get('dows'), 0, 5, 6),
    part: q.get('part') || '', towns: qInts(q.get('towns'), 1, 1e9), roles: qInts(q.get('roles'), 1, 1e9),
    work: qInts(q.get('work'), 0, 7, 1)[0] || 0, ages: qInts(q.get('ages'), 0, 3, 1)[0] || 0, langs: qInts(q.get('langs'), 0, 31, 1)[0] || 0,
  };
  if (f.from && !isValidDate(f.from)) throw bad('תאריך לא תקין');
  if (f.to && !isValidDate(f.to)) throw bad('תאריך לא תקין');
  if (f.part && !['m', 'a', 'f'].includes(f.part)) throw bad('חלק יום לא תקין');
  return f;
}
async function runSearch(env, f, dates, excluded) {
  let sql = CARD_SQL;
  const args = [];
  if (f.roles.length) { sql += ` AND p.role_id IN (${f.roles.map(() => '?').join(',')})`; args.push(...f.roles); }
  if (f.towns.length) { sql += ` AND EXISTS (SELECT 1 FROM profile_towns x WHERE x.user_id = p.user_id AND x.town_id IN (${f.towns.map(() => '?').join(',')}))`; args.push(...f.towns); }
  if (f.work) { sql += ' AND (p.work_mask & ?) != 0'; args.push(f.work); }
  if (f.ages) { sql += ' AND (p.ages_mask & ?) != 0'; args.push(f.ages); }
  if (f.langs) { sql += ' AND (p.langs_mask & ?) = ?'; args.push(f.langs, f.langs); }
  sql += ' LIMIT 2000';
  if (!dates.length) return [];
  const [rows, sd] = await Promise.all([
    all(db(env).prepare(sql).bind(...args)),
    all(db(env).prepare('SELECT user_id, date, state, part FROM special_dates WHERE date >= ? AND date <= ?').bind(dates[0], dates[dates.length - 1])),
  ]);
  const byUser = new Map();
  for (const s of sd) { if (!byUser.has(s.user_id)) byUser.set(s.user_id, {}); byUser.get(s.user_id)[s.date] = { state: s.state, part: s.part }; }
  const out = [];
  for (const row of rows) {
    if (excluded.has(row.id)) continue;
    const m = matchProfile({ week: row.week, tomorrow_date: row.tomorrow_date, dates: byUser.get(row.id) }, dates, f.part);
    if (m) out.push({ row, m, id: row.id, confirmed: m.confirmed, avail_updated_at: row.avail_updated_at });
  }
  return sortResults(out);
}
async function apiSearch(c) {
  const { env, url, user } = c;
  await rate(env, `search:ip:${c.ipKey}`, 90, 60, 'יותר מדי חיפושים. נסו שוב בעוד דקה.');
  const f = parseFilters(url);
  const today = israelDate();
  const dates = searchDates(f, today);
  const excluded = await blockedIds(env, user && user.id);
  if (user) excluded.add(user.id);
  const found = await runSearch(env, f, dates, excluded);
  let favs = new Set();
  if (user && found.length) favs = new Set((await all(db(env).prepare('SELECT teacher_id FROM favorites WHERE user_id = ?').bind(user.id))).map((r) => r.teacher_id));
  const results = found.slice(0, 60).map((x) => ({ ...card(x.row, x.m, today), fav: favs.has(x.id) }));

  // counters only: one for all searches, one per chosen town
  const stat = db(env).prepare('INSERT INTO stats_daily (day, town_id, searches, zero) VALUES (?, ?, 1, ?) ON CONFLICT (day, town_id) DO UPDATE SET searches = searches + 1, zero = zero + excluded.zero');
  const z = found.length ? 0 : 1;
  c.ctx.waitUntil(db(env).batch([0, ...f.towns.slice(0, 5)].map((t) => stat.bind(today, t, z))).catch(() => {}));

  // nothing found → offer to widen: a nearby day, the neighbouring towns, more roles
  const suggestions = [];
  if (!found.length && dates.length) {
    const tries = [];
    if (dates.length === 1) {
      const prev = prevWorkday(dates[0]); const next = nextWorkday(dates[0]);
      if (prev >= today) tries.push({ type: 'day', date: prev, f: { ...f, from: prev, to: '', dows: [] }, d: [prev] });
      tries.push({ type: 'day', date: next, f: { ...f, from: next, to: '', dows: [] }, d: [next] });
    }
    if (f.towns.length) tries.push({ type: 'town', f: { ...f, towns: [] }, d: dates });
    if (f.roles.length) tries.push({ type: 'role', f: { ...f, roles: [] }, d: dates });
    for (const t of tries) {
      const n = (await runSearch(env, t.f, t.d, excluded)).length;
      if (n) suggestions.push({ type: t.type, date: t.date, count: n });
    }
  }
  return json({ today, dates, total: found.length, results, suggestions });
}

async function loadVisibleProfile(c, id) {
  const { env, user } = c;
  const row = await db(env).prepare(CARD_SQL + ' AND p.user_id = ?').bind(id).first();
  if (!row) return null;
  if (user && (await blockedIds(env, user.id)).has(id)) return null;
  return row;
}
async function apiProfile(c, id) {
  const { env, url, user } = c;
  await rate(env, `profile:ip:${c.ipKey}`, 120, 60);
  const today = israelDate();
  let row = await loadVisibleProfile(c, id);
  const own = user && user.id === id;
  if (!row && (own || (user && user.kind === 'admin'))) {
    // the owner and the admin can preview a profile that is not in the search yet
    row = await db(env).prepare(CARD_SQL.replace("WHERE p.status = 'active' AND p.report_hidden = 0 AND u.status = 'active'", 'WHERE 1 = 1') + ' AND p.user_id = ?').bind(id).first();
  }
  if (!row) throw new HttpError(404, 'not_found', 'הפרופיל לא זמין');
  const date = url.searchParams.get('date');
  const horizon = addDays(today, SPECIAL_DAYS_AHEAD);
  const sd = await all(db(env).prepare('SELECT date, state, part FROM special_dates WHERE user_id = ? AND date >= ? AND date <= ?').bind(id, today, horizon));
  const datesMap = Object.fromEntries(sd.map((s) => [s.date, { state: s.state, part: s.part }]));
  const m = isValidDate(date) && date >= today ? matchProfile({ week: row.week, tomorrow_date: row.tomorrow_date, dates: datesMap }, [date], '') : null;
  const out = card(row, m, today);
  out.special = datesMap; // availability is public by design
  out.tomorrow_date = row.tomorrow_date && row.tomorrow_date >= today ? row.tomorrow_date : null;
  if (!user) return json({ profile: out, limited: true });
  Object.assign(out, { quals: row.quals_mask, ages: row.ages_mask, langs: row.langs_mask, work: row.work_mask, about: row.about });
  const fav = await db(env).prepare('SELECT 1 AS x FROM favorites WHERE user_id = ? AND teacher_id = ?').bind(user.id, id).first();
  out.fav = !!fav;
  if (!own && user.kind !== 'admin') {
    c.ctx.waitUntil(db(env).prepare('INSERT INTO profile_views (teacher_id, day, views) VALUES (?, ?, 1) ON CONFLICT (teacher_id, day) DO UPDATE SET views = views + 1').bind(id, today).run().catch(() => {}));
  }
  return json({ profile: out, limited: false, own });
}

/** The only place a phone number and a family name leave the server. */
async function apiReveal(c, id) {
  const { env } = c;
  const user = requireUser(c);
  const body = await readBody(c.request);
  const channel = vEnum(body.channel, ['wa', 'tel'], 'ערוץ');
  await rate(env, `reveal:u:${user.id}`, 40, 3600);
  await rate(env, `reveal:ip:${c.ipKey}`, 60, 3600);
  if (user.id === id) throw bad('זה הפרופיל שלך');
  const row = await loadVisibleProfile(c, id);
  if (!row) throw new HttpError(404, 'not_found', 'הפרופיל לא זמין');
  const today = israelDate();
  // one statement: the insert happens only while the caller is under today's cap (no race between parallel requests)
  const ins = await db(env).prepare(
    `INSERT INTO reveals (seeker_id, teacher_id, day, channel, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM reveals WHERE seeker_id = ?1 AND day = ?3) < ?6
     ON CONFLICT (seeker_id, teacher_id, day) DO NOTHING`,
  ).bind(user.id, id, today, channel, Date.now(), DAILY_REVEAL_CAP).run();
  if (!ins.meta.changes) {
    const again = await db(env).prepare('SELECT 1 AS x FROM reveals WHERE seeker_id = ? AND teacher_id = ? AND day = ?').bind(user.id, id, today).first();
    if (!again) throw new HttpError(429, 'cap', `אפשר לפתוח עד ${DAILY_REVEAL_CAP} מספרי טלפון ביום. נסו שוב מחר.`);
  }
  const t = await db(env).prepare('SELECT phone, last_name, first_name FROM users WHERE id = ?').bind(id).first();
  return json({ phone: t.phone, last_name: t.last_name, first_name: t.first_name });
}

// ---------------------------------------------------------------- auth
async function apiRegister(c) {
  const { env } = c;
  if (c.user) throw bad('כבר מחוברים');
  const b = await readBody(c.request);
  await rate(env, `register:ip:${c.ipKey}`, 5, 3600, 'יותר מדי הרשמות מהכתובת הזאת. נסו שוב בעוד שעה.');
  await rate(env, `register-day:ip:${c.ipKey}`, 15, 86400);
  const first = vName(b.first_name, 'שם פרטי');
  const last = vName(b.last_name, 'שם משפחה');
  const phone = vPhone(b.phone);
  const password = vPassword(b.password);
  const kind = vEnum(b.kind, ['seeker', 'teacher'], 'סוג חשבון'); // "admin" can never be chosen through the API
  const seekerType = kind === 'seeker' ? vEnum(b.seeker_type, ['gan', 'parent'], 'סוג מחפש') : null;
  if (b.consent !== true) throw bad('צריך לאשר גיל 18 ומעלה והסכמה לתנאי השימוש ולמדיניות הפרטיות');
  const exists = await db(env).prepare('SELECT 1 AS x FROM users WHERE phone = ?').bind(phone).first();
  if (exists) throw new HttpError(409, 'exists', 'המספר הזה כבר רשום. אפשר להתחבר.');
  const hash = await hashPassword(password, env.PEPPER);
  const now = Date.now();
  let res;
  try {
    res = await db(env).prepare('INSERT INTO users (phone, first_name, last_name, pass_hash, kind, seeker_type, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(phone, first, last, hash, kind, seekerType, now, now).run();
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'exists', 'המספר הזה כבר רשום. אפשר להתחבר.');
    throw e;
  }
  const id = res.meta.last_row_id;
  const cookie = await createSession(env, id);
  return json({ user: { id, first_name: first, last_name: last, phone, kind, seeker_type: seekerType } }, 200, { 'set-cookie': cookie });
}

async function apiLogin(c) {
  const { env } = c;
  const b = await readBody(c.request);
  await rate(env, `login:ip:${c.ipKey}`, 20, 600, 'יותר מדי ניסיונות התחברות. נסו שוב בעוד כמה דקות.');
  const generic = new HttpError(401, 'login', 'הטלפון או הסיסמה לא נכונים');
  const phone = typeof b.phone === 'string' ? vPhoneOrNull(b.phone) : null;
  const password = typeof b.password === 'string' ? b.password.slice(0, 128) : '';
  if (!phone) { await verifyPassword(password, '', env.PEPPER); throw generic; }
  await rate(env, `login:p:${await sha256(phone)}`, 12, 900, 'יותר מדי ניסיונות התחברות. נסו שוב בעוד כמה דקות.');
  const u = await db(env).prepare('SELECT * FROM users WHERE phone = ?').bind(phone).first();
  const now = Date.now();
  if (u && u.locked_until > now) throw new HttpError(429, 'locked', 'החשבון ננעל זמנית אחרי 5 ניסיונות שגויים. נסו שוב בעוד רבע שעה.');
  const ok = await verifyPassword(password, u ? u.pass_hash : '', env.PEPPER);
  if (!u) throw generic;
  if (!ok) {
    const fails = u.failed_logins + 1;
    if (fails >= 5) await db(env).prepare('UPDATE users SET failed_logins = 0, locked_until = ? WHERE id = ?').bind(now + 15 * 60000, u.id).run();
    else await db(env).prepare('UPDATE users SET failed_logins = ? WHERE id = ?').bind(fails, u.id).run();
    if (fails >= 5) throw new HttpError(429, 'locked', 'החשבון ננעל זמנית אחרי 5 ניסיונות שגויים. נסו שוב בעוד רבע שעה.');
    throw generic;
  }
  if (u.status !== 'active') throw new HttpError(403, 'blocked', 'החשבון חסום. אפשר לפנות למנהל.');
  if (u.failed_logins || u.locked_until) await db(env).prepare('UPDATE users SET failed_logins = 0, locked_until = 0 WHERE id = ?').bind(u.id).run();
  const cookie = await createSession(env, u.id);
  return json({ user: publicUser(u) }, 200, { 'set-cookie': cookie });
}
function vPhoneOrNull(s) { try { return vPhone(s); } catch { return null; } }

async function apiLogout(c) {
  const token = readCookie(c.request, COOKIE);
  if (token) await db(c.env).prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
}

async function apiResetPassword(c) {
  const { env } = c;
  const b = await readBody(c.request);
  await rate(env, `reset:ip:${c.ipKey}`, 10, 3600);
  if (typeof b.token !== 'string' || b.token.length < 20 || b.token.length > 100) throw bad('הקישור לא תקין');
  const password = vPassword(b.password);
  const th = await sha256(b.token);
  const t = await db(env).prepare('SELECT user_id FROM reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?').bind(th, Date.now()).first();
  if (!t) throw bad('הקישור לא תקף או שכבר השתמשו בו. בקשו מהמנהל קישור חדש.', 'token');
  // single use: mark first, continue only if this request was the one that marked it
  const mark = await db(env).prepare('UPDATE reset_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').bind(Date.now(), th).run();
  if (!mark.meta.changes) throw bad('הקישור לא תקף או שכבר השתמשו בו. בקשו מהמנהל קישור חדש.', 'token');
  const hash = await hashPassword(password, env.PEPPER);
  await db(env).batch([
    db(env).prepare('UPDATE users SET pass_hash = ?, failed_logins = 0, locked_until = 0 WHERE id = ?').bind(hash, t.user_id),
    db(env).prepare('DELETE FROM sessions WHERE user_id = ?').bind(t.user_id),
  ]);
  return json({ ok: true });
}

// ---------------------------------------------------------------- boot
async function apiBoot(c) {
  const { env, user } = c;
  const [s, l] = await Promise.all([getSettings(env), lists(env)]);
  const today = israelDate();
  const out = {
    version: VERSION, shell_version: s.shell_version || '', min_version: s.min_version || '', system_message: s.system_message || '',
    maintenance: s.maintenance === '1', admin_phone: s.admin_phone || '', contact_email: CONTACT_EMAIL,
    today, tomorrow: addDays(today, 1), roles: l.roles.map(({ id, name }) => ({ id, name })), towns: l.towns.map(({ id, name }) => ({ id, name })),
    user: publicUser(user), fresh: null,
  };
  if (user && user.kind === 'teacher') {
    const p = await db(env).prepare('SELECT status, avail_updated_at FROM profiles WHERE user_id = ?').bind(user.id).first();
    out.fresh = p ? { status: p.status, ...freshness(p.avail_updated_at) } : { status: 'none' };
  }
  return json(out);
}

// ---------------------------------------------------------------- my account / my profile
async function myProfile(env, userId) {
  const p = await db(env).prepare('SELECT * FROM profiles WHERE user_id = ?').bind(userId).first();
  if (!p) return null;
  const today = israelDate();
  const weekAgo = addDays(today, -6);
  const [towns, sd, views, contacts] = await Promise.all([
    all(db(env).prepare('SELECT town_id FROM profile_towns WHERE user_id = ?').bind(userId)),
    all(db(env).prepare('SELECT date, state, part FROM special_dates WHERE user_id = ? AND date >= ?').bind(userId, today)),
    db(env).prepare('SELECT COALESCE(SUM(views), 0) AS n FROM profile_views WHERE teacher_id = ? AND day >= ?').bind(userId, weekAgo).first(),
    db(env).prepare('SELECT COUNT(*) AS n FROM reveals WHERE teacher_id = ? AND day >= ?').bind(userId, weekAgo).first(),
  ]);
  const tomorrow = addDays(today, 1);
  return {
    role_id: p.role_id, years: p.years, quals: p.quals_mask, ages: p.ages_mask, langs: p.langs_mask, work: p.work_mask, about: p.about,
    status: p.status, reject_reason: p.reject_reason, report_hidden: !!p.report_hidden, week: p.week,
    tomorrow_on: p.tomorrow_date === tomorrow, tomorrow_date: p.tomorrow_date && p.tomorrow_date >= today ? p.tomorrow_date : null,
    updated_at: p.avail_updated_at, fresh: freshness(p.avail_updated_at),
    towns: towns.map((t) => t.town_id), special: Object.fromEntries(sd.map((s) => [s.date, { state: s.state, part: s.part }])),
    views_week: views.n, contacts_week: contacts.n,
  };
}
async function apiMe(c) {
  const user = requireUser(c);
  return json({ user: publicUser(user), profile: user.kind === 'teacher' ? await myProfile(c.env, user.id) : null });
}

async function apiMeAccount(c) {
  const { env } = c;
  const user = requireUser(c);
  const b = await readBody(c.request);
  await rate(env, `account:u:${user.id}`, 10, 3600);
  const first = vName(b.first_name, 'שם פרטי');
  const last = vName(b.last_name, 'שם משפחה');
  const phone = vPhone(b.phone);
  const changedPhone = phone !== user.phone;
  const changedName = first !== user.first_name || last !== user.last_name;
  if (changedPhone) {
    if (user.kind === 'admin') throw bad('אי אפשר לשנות את מספר המנהל');
    const u = await db(env).prepare('SELECT pass_hash FROM users WHERE id = ?').bind(user.id).first();
    if (!(await verifyPassword(typeof b.password === 'string' ? b.password : '', u.pass_hash, env.PEPPER))) throw new HttpError(403, 'password', 'כדי לשנות מספר טלפון צריך להקליד את הסיסמה הנוכחית');
    const taken = await db(env).prepare('SELECT 1 AS x FROM users WHERE phone = ? AND id != ?').bind(phone, user.id).first();
    if (taken) throw new HttpError(409, 'exists', 'המספר הזה כבר רשום במערכת');
  }
  if (!changedPhone && !changedName) return json({ user: publicUser(user), repending: false });
  await db(env).prepare('UPDATE users SET first_name = ?, last_name = ?, phone = ? WHERE id = ?').bind(first, last, phone, user.id).run();
  let repending = false;
  if (user.kind === 'teacher') {
    // a change of name or phone always goes back to the admin before the profile is searchable again
    const r = await db(env).prepare("UPDATE profiles SET status = 'pending', reject_reason = '' WHERE user_id = ? AND status != 'blocked'").bind(user.id).run();
    if (r.meta.changes) { repending = true; notify(env, c.ctx, 'פרופיל חדש ממתין'); }
  }
  return json({ user: { ...publicUser(user), first_name: first, last_name: last, phone }, repending });
}

async function apiMeProfile(c) {
  const { env } = c;
  const user = requireTeacher(c);
  const b = await readBody(c.request);
  await rate(env, `profile-edit:u:${user.id}`, 30, 3600);
  const l = await lists(env);
  const roleId = vInt(b.role_id, 1, 1e9, 'תפקיד');
  if (!l.roles.some((r) => r.id === roleId)) throw bad('תפקיד לא תקין');
  const towns = vIdList(b.towns, 30);
  if (!towns.length) throw bad('צריך לבחור לפחות יישוב אחד');
  if (!towns.every((t) => l.towns.some((x) => x.id === t))) throw bad('יישוב לא תקין');
  const years = vInt(b.years, 0, 60, 'שנות ניסיון');
  const quals = vMask(b.quals, QUALS.length, 'הכשרות', false);
  const ages = vMask(b.ages, AGES.length, 'גילאים', true);
  const langs = vMask(b.langs, LANGS.length, 'שפות', true);
  const work = vMask(b.work, WORK_TYPES.length, 'סוג עבודה', true);
  const about = vText(b.about, 300, 'טקסט ההיכרות');
  const existing = await db(env).prepare('SELECT status FROM profiles WHERE user_id = ?').bind(user.id).first();
  const now = Date.now();
  const stmts = [];
  let created = false;
  if (!existing) {
    const week = typeof b.week === 'string' && /^[-maf]{6}$/.test(b.week) ? b.week : '------';
    stmts.push(db(env).prepare('INSERT INTO profiles (user_id, role_id, years, quals_mask, ages_mask, langs_mask, work_mask, about, status, week, avail_updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, \'pending\', ?, ?, ?)')
      .bind(user.id, roleId, years, quals, ages, langs, work, about, week, now, now));
    created = true;
  } else {
    if (existing.status === 'blocked') throw new HttpError(403, 'blocked', 'הפרופיל חסום');
    const resubmit = existing.status === 'rejected';
    stmts.push(db(env).prepare(`UPDATE profiles SET role_id = ?, years = ?, quals_mask = ?, ages_mask = ?, langs_mask = ?, work_mask = ?, about = ?${resubmit ? ", status = 'pending', reject_reason = ''" : ''} WHERE user_id = ?`)
      .bind(roleId, years, quals, ages, langs, work, about, user.id));
    created = resubmit;
  }
  stmts.push(db(env).prepare('DELETE FROM profile_towns WHERE user_id = ?').bind(user.id));
  for (const t of towns) stmts.push(db(env).prepare('INSERT INTO profile_towns (user_id, town_id) VALUES (?, ?)').bind(user.id, t));
  await db(env).batch(stmts);
  if (created) notify(env, c.ctx, 'פרופיל חדש ממתין');
  return json({ profile: await myProfile(env, user.id) });
}

async function needProfile(env, user) {
  const p = await db(env).prepare('SELECT status FROM profiles WHERE user_id = ?').bind(user.id).first();
  if (!p) throw bad('עוד אין פרופיל');
  if (p.status === 'blocked') throw new HttpError(403, 'blocked', 'הפרופיל חסום');
  return p;
}
async function apiMeWeek(c) {
  const user = requireTeacher(c);
  const b = await readBody(c.request);
  await rate(c.env, `avail:u:${user.id}`, 300, 3600);
  if (typeof b.week !== 'string' || !/^[-maf]{6}$/.test(b.week)) throw bad('שבוע לא תקין');
  await needProfile(c.env, user);
  await db(c.env).prepare('UPDATE profiles SET week = ? WHERE user_id = ?').bind(b.week, user.id).run();
  await touchAvailability(c.env, user.id);
  return json({ profile: await myProfile(c.env, user.id) });
}
async function apiMeDate(c) {
  const user = requireTeacher(c);
  const b = await readBody(c.request);
  await rate(c.env, `avail:u:${user.id}`, 300, 3600);
  const today = israelDate();
  if (!isValidDate(b.date) || b.date < today || b.date > addDays(today, SPECIAL_DAYS_AHEAD)) throw bad(`אפשר לסמן תאריכים ב-${SPECIAL_DAYS_AHEAD} הימים הקרובים בלבד`);
  if (dow(b.date) === 6) throw bad('אי אפשר לסמן זמינות בשבת');
  const state = vEnum(b.state, ['yes', 'no', 'clear'], 'סימון');
  await needProfile(c.env, user);
  if (state === 'clear') await db(c.env).prepare('DELETE FROM special_dates WHERE user_id = ? AND date = ?').bind(user.id, b.date).run();
  else {
    const part = state === 'yes' ? vEnum(b.part, ['m', 'a', 'f'], 'חלק היום') : 'f';
    await db(c.env).prepare('INSERT INTO special_dates (user_id, date, state, part) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, date) DO UPDATE SET state = excluded.state, part = excluded.part').bind(user.id, b.date, state, part).run();
  }
  await touchAvailability(c.env, user.id);
  return json({ profile: await myProfile(c.env, user.id) });
}
async function apiMeTomorrow(c) {
  const user = requireTeacher(c);
  const b = await readBody(c.request);
  await rate(c.env, `avail:u:${user.id}`, 300, 3600);
  if (typeof b.on !== 'boolean') throw bad('ערך לא תקין');
  await needProfile(c.env, user);
  const tomorrow = addDays(israelDate(), 1);
  if (b.on && dow(tomorrow) === 6) throw bad('מחר שבת');
  await db(c.env).prepare('UPDATE profiles SET tomorrow_date = ? WHERE user_id = ?').bind(b.on ? tomorrow : null, user.id).run();
  await touchAvailability(c.env, user.id);
  return json({ profile: await myProfile(c.env, user.id) });
}
async function apiMeConfirm(c) {
  const user = requireTeacher(c);
  await rate(c.env, `avail:u:${user.id}`, 300, 3600);
  await needProfile(c.env, user);
  await touchAvailability(c.env, user.id);
  return json({ profile: await myProfile(c.env, user.id) });
}
async function apiMeHidden(c) {
  const user = requireTeacher(c);
  const b = await readBody(c.request);
  if (typeof b.hidden !== 'boolean') throw bad('ערך לא תקין');
  await db(c.env).prepare(b.hidden
    ? "UPDATE profiles SET status = 'hidden' WHERE user_id = ? AND status IN ('active', 'expired')"
    : "UPDATE profiles SET status = 'active', avail_updated_at = ? WHERE user_id = ? AND status = 'hidden'").bind(...(b.hidden ? [user.id] : [Date.now(), user.id])).run();
  return json({ profile: await myProfile(c.env, user.id) });
}
async function apiMePassword(c) {
  const { env } = c;
  const user = requireUser(c);
  const b = await readBody(c.request);
  await rate(env, `password:u:${user.id}`, 5, 3600);
  const next = vPassword(b.next);
  const u = await db(env).prepare('SELECT pass_hash FROM users WHERE id = ?').bind(user.id).first();
  if (!(await verifyPassword(typeof b.current === 'string' ? b.current : '', u.pass_hash, env.PEPPER))) throw new HttpError(403, 'password', 'הסיסמה הנוכחית לא נכונה');
  await db(env).batch([
    db(env).prepare('UPDATE users SET pass_hash = ? WHERE id = ?').bind(await hashPassword(next, env.PEPPER), user.id),
    db(env).prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, user.token_hash),
  ]);
  return json({ ok: true });
}
async function apiMeDelete(c) {
  const { env } = c;
  const user = requireUser(c);
  const b = await readBody(c.request);
  await rate(env, `delete:u:${user.id}`, 5, 3600);
  if (user.kind === 'admin') throw bad('אי אפשר למחוק את חשבון המנהל');
  const u = await db(env).prepare('SELECT pass_hash FROM users WHERE id = ?').bind(user.id).first();
  if (!(await verifyPassword(typeof b.password === 'string' ? b.password : '', u.pass_hash, env.PEPPER))) throw new HttpError(403, 'password', 'הסיסמה לא נכונה');
  await deleteUserData(env, user.id);
  await audit(env, 'account_deleted_by_user', null, user.kind); // no phone, no name, no id
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
}
/** Who opened my phone number lately (so a teacher can report or block a seeker who contacted her). */
async function apiMeContacts(c) {
  const user = requireTeacher(c);
  const since = addDays(israelDate(), -30);
  const rows = await all(db(c.env).prepare(
    `SELECT u.id, u.first_name, substr(u.last_name, 1, 1) AS li, u.kind, u.seeker_type, MAX(r.day) AS day,
      EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = ?1 AND b.blocked_id = u.id) AS blocked
     FROM reveals r JOIN users u ON u.id = r.seeker_id WHERE r.teacher_id = ?1 AND r.day >= ?2 GROUP BY u.id ORDER BY day DESC LIMIT 100`,
  ).bind(user.id, since));
  return json({ contacts: rows.map((r) => ({ ...r, blocked: !!r.blocked })) });
}

// ---------------------------------------------------------------- favourites, reports, blocks
async function apiFavorites(c) {
  const { env } = c;
  const user = requireUser(c);
  const today = israelDate();
  const excluded = await blockedIds(env, user.id);
  const rows = await all(db(env).prepare(CARD_SQL + ' AND p.user_id IN (SELECT teacher_id FROM favorites WHERE user_id = ?) LIMIT 200').bind(user.id));
  const saved = await db(env).prepare('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?').bind(user.id).first();
  const visible = rows.filter((r) => !excluded.has(r.id));
  const tomorrow = addDays(today, 1);
  const results = visible.map((r) => ({ ...card(r, r.tomorrow_date === tomorrow ? { confirmed: true, dates: [] } : null, today), fav: true }));
  return json({ results, unavailable: Math.max(0, saved.n - results.length) });
}
async function apiFavoriteSet(c, id, on) {
  const user = requireUser(c);
  await rate(c.env, `fav:u:${user.id}`, 200, 3600);
  if (on) {
    if (!(await loadVisibleProfile(c, id)) || id === user.id) throw new HttpError(404, 'not_found', 'הפרופיל לא זמין');
    const n = await db(c.env).prepare('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?').bind(user.id).first();
    if (n.n >= 200) throw bad('אפשר לשמור עד 200 מועדפות');
    await db(c.env).prepare('INSERT OR IGNORE INTO favorites (user_id, teacher_id, created_at) VALUES (?, ?, ?)').bind(user.id, id, Date.now()).run();
  } else await db(c.env).prepare('DELETE FROM favorites WHERE user_id = ? AND teacher_id = ?').bind(user.id, id).run();
  return json({ ok: true, fav: on });
}

async function apiReport(c) {
  const { env } = c;
  const user = requireUser(c);
  const b = await readBody(c.request);
  await rate(env, `report:u:${user.id}`, 8, 86400, 'שלחת הרבה דיווחים היום. נסו שוב מחר.');
  await rate(env, `report:ip:${c.ipKey}`, 20, 86400, 'יותר מדי דיווחים מהכתובת הזאת היום.');
  const targetId = vInt(b.target_id, 1, 1e9, 'יעד');
  const kind = vEnum(b.kind, ['profile', 'seeker'], 'סוג');
  const reason = vEnum(b.reason, Object.keys(REPORT_REASONS), 'סיבה');
  const text = vText(b.text, 500, 'הפירוט');
  if (targetId === user.id) throw bad('אי אפשר לדווח על עצמך');
  if (kind === 'profile') {
    const p = await db(env).prepare('SELECT 1 AS x FROM profiles WHERE user_id = ?').bind(targetId).first();
    if (!p) throw new HttpError(404, 'not_found', 'הפרופיל לא נמצא');
  } else {
    // a teacher may report only a seeker who actually opened her number
    const r = await db(env).prepare('SELECT 1 AS x FROM reveals WHERE seeker_id = ? AND teacher_id = ?').bind(targetId, user.id).first();
    if (!r) throw new HttpError(404, 'not_found', 'לא נמצא');
  }
  const dup = await db(env).prepare("SELECT 1 AS x FROM reports WHERE reporter_id = ? AND target_id = ? AND status = 'open'").bind(user.id, targetId).first();
  if (dup) return json({ ok: true, duplicate: true });
  await db(env).prepare('INSERT INTO reports (reporter_id, target_id, target_kind, reason, text, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(user.id, targetId, kind, reason, text, Date.now()).run();
  if (kind === 'profile') {
    const n = await db(env).prepare("SELECT COUNT(DISTINCT reporter_id) AS n FROM reports WHERE target_id = ? AND target_kind = 'profile' AND status = 'open'").bind(targetId).first();
    if (n.n >= 3) {
      const r = await db(env).prepare('UPDATE profiles SET report_hidden = 1 WHERE user_id = ? AND report_hidden = 0').bind(targetId).run();
      if (r.meta.changes) await audit(env, 'auto_hidden_3_reports', targetId);
    }
  }
  notify(env, c.ctx, 'דיווח חדש');
  return json({ ok: true });
}

async function apiBlockSet(c, id, on) {
  const user = requireUser(c);
  await rate(c.env, `block:u:${user.id}`, 60, 3600);
  if (id === user.id) throw bad('אי אפשר לחסום את עצמך');
  if (on) {
    const t = await db(c.env).prepare("SELECT kind FROM users WHERE id = ? AND kind != 'admin'").bind(id).first();
    if (!t) throw new HttpError(404, 'not_found', 'לא נמצא');
    const d = db(c.env);
    await d.batch([
      d.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)').bind(user.id, id, Date.now()),
      d.prepare('DELETE FROM favorites WHERE (user_id = ?1 AND teacher_id = ?2) OR (user_id = ?2 AND teacher_id = ?1)').bind(user.id, id),
    ]);
  } else await db(c.env).prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').bind(user.id, id).run();
  return json({ ok: true, blocked: on });
}
async function apiBlocks(c) {
  const user = requireUser(c);
  const rows = await all(db(c.env).prepare('SELECT u.id, u.first_name, substr(u.last_name, 1, 1) AS li FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC').bind(user.id));
  return json({ blocks: rows });
}

// ---------------------------------------------------------------- admin (every action is written to the journal)
async function apiAdminOverview(c) {
  requireAdmin(c);
  const { env } = c;
  const [pending, reports] = await Promise.all([
    all(db(env).prepare(`SELECT p.user_id AS id, u.first_name, u.last_name, u.phone, r.name AS role, p.years, p.about, p.quals_mask AS quals, p.created_at,
      (SELECT group_concat(t.name, '|') FROM profile_towns pt JOIN towns t ON t.id = pt.town_id WHERE pt.user_id = p.user_id) AS towns
      FROM profiles p JOIN users u ON u.id = p.user_id JOIN roles r ON r.id = p.role_id WHERE p.status = 'pending' ORDER BY p.created_at LIMIT 200`)),
    all(db(env).prepare(`SELECT rp.id, rp.target_id, rp.target_kind, rp.reason, rp.text, rp.created_at, t.first_name AS t_first, t.last_name AS t_last, t.phone AS t_phone,
      rr.first_name AS r_first, rr.last_name AS r_last, COALESCE(p.report_hidden, 0) AS hidden
      FROM reports rp JOIN users t ON t.id = rp.target_id LEFT JOIN users rr ON rr.id = rp.reporter_id LEFT JOIN profiles p ON p.user_id = rp.target_id
      WHERE rp.status = 'open' ORDER BY rp.created_at LIMIT 200`)),
  ]);
  return json({ pending: pending.map((p) => ({ ...p, towns: p.towns ? p.towns.split('|') : [] })), reports });
}
async function apiAdminDecide(c, id, approve) {
  requireAdmin(c);
  const { env } = c;
  if (approve) {
    const r = await db(env).prepare("UPDATE profiles SET status = 'active', reject_reason = '', approved_at = ?1, avail_updated_at = ?1 WHERE user_id = ?2 AND status = 'pending'").bind(Date.now(), id).run();
    if (!r.meta.changes) throw bad('הפרופיל כבר לא ממתין');
    await audit(env, 'profile_approved', id);
  } else {
    const b = await readBody(c.request);
    const reason = vText(b.reason, 200, 'הסיבה');
    if (!reason) throw bad('צריך לכתוב סיבה לדחייה');
    const r = await db(env).prepare("UPDATE profiles SET status = 'rejected', reject_reason = ? WHERE user_id = ? AND status = 'pending'").bind(reason, id).run();
    if (!r.meta.changes) throw bad('הפרופיל כבר לא ממתין');
    await audit(env, 'profile_rejected', id);
  }
  return json({ ok: true });
}
async function apiAdminReportClose(c, id) {
  requireAdmin(c);
  const r = await db(c.env).prepare("UPDATE reports SET status = 'closed', closed_at = ? WHERE id = ? AND status = 'open'").bind(Date.now(), id).run();
  if (!r.meta.changes) throw bad('הדיווח כבר סגור');
  await audit(c.env, 'report_closed', id);
  return json({ ok: true });
}
async function apiAdminUsers(c) {
  requireAdmin(c);
  const q = (c.url.searchParams.get('q') || '').trim().slice(0, 40);
  if (q.length < 2) return json({ users: [] });
  const like = '%' + q.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
  const digits = q.replace(/\D/g, '');
  const rows = await all(db(c.env).prepare(
    `SELECT u.id, u.first_name, u.last_name, u.phone, u.kind, u.seeker_type, u.status, p.status AS profile_status, COALESCE(p.report_hidden, 0) AS report_hidden
     FROM users u LEFT JOIN profiles p ON p.user_id = u.id
     WHERE u.kind != 'admin' AND ((u.first_name || ' ' || u.last_name) LIKE ?1 ESCAPE '\\' OR (?2 != '' AND u.phone LIKE ?3)) ORDER BY u.id DESC LIMIT 40`,
  ).bind(like, digits, '%' + digits + '%'));
  return json({ users: rows });
}
async function apiAdminUserAction(c, id) {
  requireAdmin(c);
  const { env } = c;
  const b = await readBody(c.request);
  const action = vEnum(b.action, ['hide', 'unhide', 'block', 'unblock', 'delete', 'reset_link'], 'פעולה');
  const u = await db(env).prepare('SELECT id, kind, status FROM users WHERE id = ?').bind(id).first();
  if (!u || u.kind === 'admin') throw new HttpError(404, 'not_found', 'המשתמש לא נמצא');
  const d = db(env);
  let extra = {};
  if (action === 'hide') await d.prepare('UPDATE profiles SET report_hidden = 1 WHERE user_id = ?').bind(id).run();
  if (action === 'unhide') {
    await d.batch([
      d.prepare('UPDATE profiles SET report_hidden = 0 WHERE user_id = ?').bind(id),
      d.prepare("UPDATE reports SET status = 'closed', closed_at = ? WHERE target_id = ? AND status = 'open'").bind(Date.now(), id),
    ]);
  }
  if (action === 'block') {
    await d.batch([
      d.prepare("UPDATE users SET status = 'blocked' WHERE id = ?").bind(id),
      d.prepare("UPDATE profiles SET status = 'blocked' WHERE user_id = ?").bind(id),
      d.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    ]);
  }
  if (action === 'unblock') {
    await d.batch([
      d.prepare("UPDATE users SET status = 'active', failed_logins = 0, locked_until = 0 WHERE id = ?").bind(id),
      d.prepare("UPDATE profiles SET status = 'pending' WHERE user_id = ? AND status = 'blocked'").bind(id),
    ]);
  }
  if (action === 'delete') await deleteUserData(env, id);
  if (action === 'reset_link') {
    const token = randomToken(32);
    await d.batch([
      d.prepare('DELETE FROM reset_tokens WHERE user_id = ?').bind(id),
      d.prepare('INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(token), id, Date.now() + DAY),
    ]);
    extra = { link: `${c.url.origin}/app/#/reset/${token}` };
  }
  await audit(env, `user_${action}`, action === 'delete' ? null : id, action === 'delete' ? u.kind : '');
  return json({ ok: true, ...extra });
}
async function apiAdminLists(c) {
  requireAdmin(c);
  return json(await lists(c.env, false));
}
async function apiAdminListEdit(c) {
  requireAdmin(c);
  const { env } = c;
  const b = await readBody(c.request);
  const table = vEnum(b.type, ['role', 'town'], 'רשימה') === 'role' ? 'roles' : 'towns';
  const op = vEnum(b.op, ['add', 'rename', 'toggle'], 'פעולה');
  try {
    if (op === 'add') {
      const name = vName(b.name, 'השם');
      await db(env).prepare(`INSERT INTO ${table} (name, sort) VALUES (?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM ${table}))`).bind(name).run();
    } else if (op === 'rename') {
      await db(env).prepare(`UPDATE ${table} SET name = ? WHERE id = ?`).bind(vName(b.name, 'השם'), vInt(b.id, 1, 1e9, 'מזהה')).run();
    } else {
      const id = vInt(b.id, 1, 1e9, 'מזהה');
      const left = await db(env).prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE active = 1 AND id != ?`).bind(id).first();
      const cur = await db(env).prepare(`SELECT active FROM ${table} WHERE id = ?`).bind(id).first();
      if (!cur) throw bad('לא נמצא');
      if (cur.active && !left.n) throw bad('חייב להישאר לפחות ערך פעיל אחד');
      await db(env).prepare(`UPDATE ${table} SET active = 1 - active WHERE id = ?`).bind(id).run();
    }
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw bad('השם הזה כבר קיים');
    throw e;
  }
  await audit(env, `list_${table}_${op}`, typeof b.id === 'number' ? b.id : null);
  return json(await lists(env, false));
}
async function apiAdminSettings(c) {
  requireAdmin(c);
  const { env } = c;
  const b = await readBody(c.request);
  const set = {};
  if ('system_message' in b) set.system_message = vText(b.system_message, 300, 'הודעת המערכת');
  if ('maintenance' in b) { if (typeof b.maintenance !== 'boolean') throw bad('ערך לא תקין'); set.maintenance = b.maintenance ? '1' : '0'; }
  if ('min_version' in b) { const v = vText(b.min_version, 12, 'גרסה'); if (v && !/^\d+\.\d+\.\d+$/.test(v)) throw bad('גרסה בצורה 1.0.0'); set.min_version = v; }
  if ('admin_phone' in b) set.admin_phone = b.admin_phone === '' ? '' : vPhone(b.admin_phone);
  const stmts = Object.entries(set).map(([k, v]) => db(env).prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v));
  if (stmts.length) await db(env).batch(stmts);
  await audit(env, 'settings_changed', null, Object.keys(set).join(','));
  return json({ settings: await getSettings(env) });
}
async function apiAdminStats(c) {
  requireAdmin(c);
  const { env } = c;
  const today = israelDate();
  const weekAgo = addDays(today, -6);
  const [active, pending, users, st, reveals, perTown, townStats] = await Promise.all([
    db(env).prepare("SELECT COUNT(*) AS n FROM profiles WHERE status = 'active' AND report_hidden = 0").first(),
    db(env).prepare("SELECT COUNT(*) AS n FROM profiles WHERE status = 'pending'").first(),
    db(env).prepare("SELECT COUNT(*) AS n FROM users WHERE kind = 'seeker'").first(),
    db(env).prepare('SELECT COALESCE(SUM(searches), 0) AS s, COALESCE(SUM(zero), 0) AS z FROM stats_daily WHERE town_id = 0 AND day >= ?').bind(weekAgo).first(),
    db(env).prepare('SELECT COUNT(*) AS n FROM reveals WHERE day >= ?').bind(weekAgo).first(),
    all(db(env).prepare("SELECT t.id, t.name, (SELECT COUNT(*) FROM profile_towns pt JOIN profiles p ON p.user_id = pt.user_id WHERE pt.town_id = t.id AND p.status = 'active' AND p.report_hidden = 0) AS teachers FROM towns t WHERE t.active = 1 ORDER BY t.sort, t.id")),
    all(db(env).prepare('SELECT town_id, SUM(searches) AS s, SUM(zero) AS z FROM stats_daily WHERE town_id != 0 AND day >= ? GROUP BY town_id').bind(weekAgo)),
  ]);
  const ts = Object.fromEntries(townStats.map((t) => [t.town_id, t]));
  return json({
    active_teachers: active.n, pending: pending.n, seekers: users.n, searches_week: st.s, contacts_week: reveals.n,
    zero_pct: st.s ? Math.round((st.z / st.s) * 100) : 0,
    towns: perTown.map((t) => ({ name: t.name, teachers: t.teachers, searches: ts[t.id] ? ts[t.id].s : 0, zero_pct: ts[t.id] && ts[t.id].s ? Math.round((ts[t.id].z / ts[t.id].s) * 100) : 0 })),
  });
}
async function apiAdminLog(c) {
  requireAdmin(c);
  return json({ log: await all(db(c.env).prepare('SELECT at, action, target_id, detail FROM audit_log ORDER BY id DESC LIMIT 100')) });
}

/** Client-side crash reports: forwarded to the admin without any personal data (fixed text + screen name + error type). */
async function apiClientError(c) {
  await rate(c.env, `cerr:ip:${c.ipKey}`, 5, 3600);
  const b = await readBody(c.request);
  const screen = String(b.screen || '').replace(/[^a-z/_-]/gi, '').slice(0, 30);
  const type = String(b.type || '').replace(/[^a-z]/gi, '').slice(0, 30);
  await reportProblem(c.env, c.ctx, `תקלה באפליקציה (${VERSION}): ${type || 'Error'} במסך ${screen || '?'}`);
  return json({ ok: true });
}
async function reportProblem(env, ctx, text) {
  try {
    const hour = Math.floor(Date.now() / 3600000) * 3600;
    const row = await db(env).prepare('INSERT INTO rate (key, bucket, count) VALUES (?, ?, 1) ON CONFLICT (key, bucket) DO UPDATE SET count = count + 1 RETURNING count').bind('ntfy-problem', hour).first();
    if (row.count <= 6) notify(env, ctx, text);
  } catch { /* never fail a request because of reporting */ }
}

// ---------------------------------------------------------------- router
const ROUTES = [
  ['GET', /^\/api\/boot$/, apiBoot],
  ['POST', /^\/api\/register$/, apiRegister],
  ['POST', /^\/api\/login$/, apiLogin],
  ['POST', /^\/api\/logout$/, apiLogout],
  ['POST', /^\/api\/reset$/, apiResetPassword],
  ['POST', /^\/api\/client-error$/, apiClientError],
  ['GET', /^\/api\/search$/, apiSearch],
  ['GET', /^\/api\/profile\/(\d+)$/, (c, m) => apiProfile(c, parseId(m[1]))],
  ['POST', /^\/api\/profile\/(\d+)\/reveal$/, (c, m) => apiReveal(c, parseId(m[1]))],
  ['GET', /^\/api\/favorites$/, apiFavorites],
  ['PUT', /^\/api\/favorites\/(\d+)$/, (c, m) => apiFavoriteSet(c, parseId(m[1]), true)],
  ['DELETE', /^\/api\/favorites\/(\d+)$/, (c, m) => apiFavoriteSet(c, parseId(m[1]), false)],
  ['POST', /^\/api\/report$/, apiReport],
  ['GET', /^\/api\/blocks$/, apiBlocks],
  ['PUT', /^\/api\/blocks\/(\d+)$/, (c, m) => apiBlockSet(c, parseId(m[1]), true)],
  ['DELETE', /^\/api\/blocks\/(\d+)$/, (c, m) => apiBlockSet(c, parseId(m[1]), false)],
  ['GET', /^\/api\/me$/, apiMe],
  ['PUT', /^\/api\/me\/account$/, apiMeAccount],
  ['PUT', /^\/api\/me\/profile$/, apiMeProfile],
  ['PUT', /^\/api\/me\/week$/, apiMeWeek],
  ['PUT', /^\/api\/me\/date$/, apiMeDate],
  ['PUT', /^\/api\/me\/tomorrow$/, apiMeTomorrow],
  ['POST', /^\/api\/me\/confirm$/, apiMeConfirm],
  ['PUT', /^\/api\/me\/hidden$/, apiMeHidden],
  ['PUT', /^\/api\/me\/password$/, apiMePassword],
  ['POST', /^\/api\/me\/delete$/, apiMeDelete],
  ['GET', /^\/api\/me\/contacts$/, apiMeContacts],
  ['GET', /^\/api\/admin\/overview$/, apiAdminOverview],
  ['POST', /^\/api\/admin\/profile\/(\d+)\/approve$/, (c, m) => apiAdminDecide(c, parseId(m[1]), true)],
  ['POST', /^\/api\/admin\/profile\/(\d+)\/reject$/, (c, m) => apiAdminDecide(c, parseId(m[1]), false)],
  ['POST', /^\/api\/admin\/report\/(\d+)\/close$/, (c, m) => apiAdminReportClose(c, parseId(m[1]))],
  ['GET', /^\/api\/admin\/users$/, apiAdminUsers],
  ['POST', /^\/api\/admin\/user\/(\d+)$/, (c, m) => apiAdminUserAction(c, parseId(m[1]))],
  ['GET', /^\/api\/admin\/lists$/, apiAdminLists],
  ['POST', /^\/api\/admin\/lists$/, apiAdminListEdit],
  ['PUT', /^\/api\/admin\/settings$/, apiAdminSettings],
  ['GET', /^\/api\/admin\/stats$/, apiAdminStats],
  ['GET', /^\/api\/admin\/log$/, apiAdminLog],
];
const OPEN_IN_MAINTENANCE = new Set([apiBoot, apiLogin, apiLogout]);

async function handleApi(request, env, ctx, url) {
  const method = request.method;
  let routeName = url.pathname.replace(/\d+/g, ':id');
  try {
    if (method !== 'GET') {
      // cross-site request forgery: a custom header (cannot be sent cross-site without a CORS preflight, which we never allow)
      // and, when the browser sends it, the Origin must be ours
      if (request.headers.get('x-gl') !== '1') throw new HttpError(403, 'csrf', 'בקשה לא מורשית');
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) throw new HttpError(403, 'csrf', 'בקשה לא מורשית');
      const site = request.headers.get('sec-fetch-site');
      if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'csrf', 'בקשה לא מורשית');
    }
    const found = ROUTES.map(([m, re, fn]) => ({ m, fn, match: re.exec(url.pathname) })).filter((r) => r.match);
    if (!found.length) throw new HttpError(404, 'not_found', 'לא נמצא');
    const route = found.find((r) => r.m === method);
    if (!route) throw new HttpError(405, 'method', 'פעולה לא נתמכת');
    const c = { request, env, ctx, url, user: await currentUser(request, env), ipKey: await clientKey(request, env) };
    if (route.fn !== apiBoot && !(c.user && c.user.kind === 'admin') && !OPEN_IN_MAINTENANCE.has(route.fn)) {
      const m = await db(env).prepare("SELECT value FROM settings WHERE key = 'maintenance'").first();
      if (m && m.value === '1') throw new HttpError(503, 'maintenance', 'האפליקציה בתחזוקה קצרה. נחזור בקרוב.');
    }
    return await route.fn(c, route.match);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, message: e.message, ...(e.extra || {}) }, e.status, e.extra && e.extra.retry ? { 'retry-after': String(e.extra.retry) } : {});
    console.error('api error', routeName, e && e.stack);
    await reportProblem(env, ctx, `תקלה בשרת (${VERSION}): ${method} ${routeName} – ${String(e && e.name)}: ${String(e && e.message).slice(0, 80)}`);
    return json({ error: 'server', message: 'משהו השתבש. נסו שוב.' }, 500);
  }
}

// ---------------------------------------------------------------- scheduled jobs (hourly; every step is idempotent)
async function scheduled(env, ctx) {
  const now = Date.now();
  const today = israelDate();
  const d = db(env);
  try {
    await d.batch([
      // 45 days without an availability update → out of the search until she confirms with one tap
      d.prepare("UPDATE profiles SET status = 'expired' WHERE status = 'active' AND avail_updated_at < ?").bind(now - EXPIRE_DAYS * DAY),
      // the "available tomorrow" switch belongs to one date; once that date has passed it is gone
      d.prepare('UPDATE profiles SET tomorrow_date = NULL WHERE tomorrow_date IS NOT NULL AND tomorrow_date < ?').bind(today),
      d.prepare('DELETE FROM special_dates WHERE date < ?').bind(today),
      d.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
      d.prepare('DELETE FROM reset_tokens WHERE expires_at < ?').bind(now - 7 * DAY),
      d.prepare('DELETE FROM rate WHERE bucket < ?').bind(Math.floor(now / 1000) - 2 * 86400),
      d.prepare('DELETE FROM reveals WHERE day < ?').bind(addDays(today, -90)),
      d.prepare('DELETE FROM profile_views WHERE day < ?').bind(addDays(today, -60)),
      d.prepare('DELETE FROM stats_daily WHERE day < ?').bind(addDays(today, -400)),
      d.prepare('DELETE FROM audit_log WHERE at < ?').bind(now - 730 * DAY),
    ]);
  } catch (e) {
    await reportProblem(env, ctx, `תקלה במשימה המתוזמנת: ${String(e && e.name)}`);
  }
  // latest released shell version (for the update prompt inside the Android / .deb apps): follow the "latest release" redirect, no API quota
  try {
    const r = await fetch(`https://github.com/${REPO}/releases/latest`, { redirect: 'manual', headers: { 'user-agent': 'ganenet-lahayom-worker' } });
    const m = /\/releases\/tag\/v(\d+\.\d+\.\d+)$/.exec(r.headers.get('location') || '');
    if (m) {
      const cur = await d.prepare("SELECT value FROM settings WHERE key = 'shell_version'").first();
      if (!cur || cmpVer(m[1], cur.value) !== 0) await d.prepare("INSERT INTO settings (key, value) VALUES ('shell_version', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(m[1]).run();
    }
  } catch { /* next hour */ }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return secure(await handleApi(request, env, ctx, url));
    if (url.pathname === '/version.json') return secure(json({ version: VERSION }));
    if (request.method !== 'GET' && request.method !== 'HEAD') return secure(new Response('Method not allowed', { status: 405 }));
    const res = await env.ASSETS.fetch(request);
    const longLived = /^\/(fonts|icons)\//.test(url.pathname);
    return secure(res, { 'cache-control': longLived ? 'public, max-age=31536000, immutable' : 'no-cache' });
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(scheduled(env, ctx)); },
};
