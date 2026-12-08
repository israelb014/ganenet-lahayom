// Worker helpers: responses, validation, password hashing, sessions, rate limiting, notifications.
import { normalizePhone } from '../public/app/logic.js';

export class HttpError extends Error {
  constructor(status, code, message, extra) { super(message || code); this.status = status; this.code = code; this.extra = extra; }
}
export const bad = (message, code = 'invalid') => new HttpError(400, code, message);

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
}

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => new Uint8Array(s.match(/.{2}/g).map((h) => parseInt(h, 16)));
export function randomToken(bytes = 32) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
export async function hmac(key, s) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(s)));
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// ---- passwords: PBKDF2-SHA256, per-user random salt, server-side pepper (a Worker secret that never reaches the database)
export const PBKDF2_ITER = 100000; // the maximum the Workers runtime allows
async function pbkdf2(password, saltBytes, iter, pepper) {
  const peppered = await hmac(needPepper(pepper), password);
  const key = await crypto.subtle.importKey('raw', enc.encode(peppered), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: iter }, key, 256));
}
export async function hashPassword(password, pepper) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITER}$${hex(salt)}$${await pbkdf2(password, salt, PBKDF2_ITER, pepper)}`;
}
export async function verifyPassword(password, stored, pepper) {
  const m = /^pbkdf2\$(\d+)\$([0-9a-f]+)\$([0-9a-f]+)$/.exec(stored || '');
  if (!m) { await pbkdf2(password, new Uint8Array(16), PBKDF2_ITER, pepper); return false; } // same cost when the account does not exist
  return safeEqual(await pbkdf2(password, unhex(m[2]), Number(m[1]), pepper), m[3]);
}

// ---- input validation (every value that reaches the database passes through here)
const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M} '’"׳״.\-]{0,29}$/u;
export function vName(v, label) {
  if (typeof v !== 'string') throw bad(`חסר ${label}`);
  const s = v.replace(/\s+/g, ' ').trim();
  if (!NAME_RE.test(s)) throw bad(`${label} לא תקין (אותיות בלבד, עד 30 תווים)`);
  return s;
}
export function vPhone(v) {
  const p = normalizePhone(typeof v === 'string' ? v : '');
  if (!p) throw bad('מספר הטלפון לא תקין. צריך מספר ישראלי, למשל 050-1234567');
  return p;
}
export function vPassword(v) {
  if (typeof v !== 'string' || v.length < 8) throw bad('הסיסמה צריכה להיות באורך 8 תווים לפחות');
  if (v.length > 128) throw bad('הסיסמה ארוכה מדי');
  return v;
}
export function vText(v, max, label) {
  if (v == null) return '';
  if (typeof v !== 'string') throw bad(`${label} לא תקין`);
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '').replace(/\r\n?/g, '\n').trim();
  if ([...s].length > max) throw bad(`${label}: עד ${max} תווים`);
  return s;
}
export function vInt(v, min, max, label) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw bad(`${label} לא תקין`);
  return v;
}
export function vMask(v, bits, label, required) {
  const n = vInt(v, 0, (1 << bits) - 1, label);
  if (required && n === 0) throw bad(`צריך לבחור ${label}`);
  return n;
}
export function vEnum(v, list, label) {
  if (typeof v !== 'string' || !list.includes(v)) throw bad(`${label} לא תקין`);
  return v;
}
export function vIdList(v, max = 50) {
  if (!Array.isArray(v) || v.length > max) throw bad('רשימה לא תקינה');
  const out = [...new Set(v)];
  for (const n of out) if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 1e9) throw bad('רשימה לא תקינה');
  return out;
}
export function parseId(s) {
  if (!/^[1-9]\d{0,9}$/.test(String(s))) throw new HttpError(404, 'not_found', 'לא נמצא');
  return Number(s);
}
export function qInts(s, min, max, limit = 20) {
  if (!s) return [];
  const parts = String(s).split(',').slice(0, limit);
  const out = [];
  for (const p of parts) { if (!/^\d{1,9}$/.test(p)) throw bad('פרמטר לא תקין'); const n = Number(p); if (n < min || n > max) throw bad('פרמטר לא תקין'); out.push(n); }
  return [...new Set(out)];
}

export async function readBody(request) {
  const ct = request.headers.get('content-type') || '';
  if (!ct.toLowerCase().startsWith('application/json')) throw bad('בקשה לא תקינה');
  const text = await request.text();
  if (text.length > 8192) throw new HttpError(413, 'too_large', 'הבקשה גדולה מדי');
  let data;
  try { data = JSON.parse(text); } catch { throw bad('בקשה לא תקינה'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw bad('בקשה לא תקינה');
  return data;
}

// ---- rate limiting: fixed windows stored in D1
export async function clientKey(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  return (await hmac(needPepper(env.PEPPER), 'ip:' + ip)).slice(0, 20); // the address itself is never stored
}
/** Count one hit; throws 429 when the window is over its limit. */
export async function rate(env, key, limit, windowSec, message) {
  if (env.RATE_OFF === '1') return 0;
  const now = Math.floor(Date.now() / 1000);
  const bucket = now - (now % windowSec);
  const row = await env.DB.prepare('INSERT INTO rate (key, bucket, count) VALUES (?, ?, 1) ON CONFLICT (key, bucket) DO UPDATE SET count = count + 1 RETURNING count').bind(key, bucket).first();
  if (row.count > limit) {
    throw new HttpError(429, 'rate', message || 'יותר מדי ניסיונות. נסו שוב מאוחר יותר.', { retry: bucket + windowSec - now });
  }
  return row.count;
}

// ---- sessions: random token in an HttpOnly cookie, only its SHA-256 is stored
export const COOKIE = '__Host-gl';
const SESSION_DAYS = 30;
export function sessionCookie(token, maxAgeSec) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}
export async function createSession(env, userId) {
  const token = randomToken(32);
  const now = Date.now();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), userId, now, now + SESSION_DAYS * 86400000).run();
  return sessionCookie(token, SESSION_DAYS * 86400);
}
export function readCookie(request, name) {
  const c = request.headers.get('cookie') || '';
  for (const part of c.split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim(); }
  return null;
}
export async function currentUser(request, env) {
  const token = readCookie(request, COOKIE);
  if (!token || token.length > 100) return null;
  const row = await env.DB.prepare(
    'SELECT u.id, u.phone, u.first_name, u.last_name, u.kind, u.seeker_type, u.status, s.token_hash FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
  ).bind(await sha256(token), Date.now()).first();
  if (!row || row.status !== 'active') return null;
  return row;
}

// ---- admin notifications (ntfy): never any personal data, only a fixed sentence
export function notify(env, ctx, text) {
  if (!env.NTFY_TOPIC) return;
  const p = fetch(`https://ntfy.sh/${env.NTFY_TOPIC}`, { method: 'POST', body: text, headers: { 'content-type': 'text/plain; charset=utf-8' } }).catch(() => {});
  if (ctx) ctx.waitUntil(p);
  return p;
}
export async function audit(env, action, targetId, detail = '') {
  await env.DB.prepare('INSERT INTO audit_log (at, action, target_id, detail) VALUES (?, ?, ?, ?)').bind(Date.now(), action, targetId ?? null, String(detail).slice(0, 200)).run();
}

/** The server secret must be configured; nothing falls back to a known value. */
function needPepper(p) { if (!p || p.length < 16) throw new Error('PEPPER secret is not configured'); return p; }
