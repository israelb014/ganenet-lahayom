// Demo data for LOCAL development and tests only. Never run against the live site.
import { israelDate, addDays, dow } from '../../public/app/logic.js';
export const BASE = process.env.BASE || 'http://localhost:8787';
if (!/localhost|127\.0\.0\.1/.test(BASE)) throw new Error('seed is for local use only');
export const ADMIN = { phone: '0500000000', password: 'admin-local-pass-1' };

export class Client {
  constructor() { this.cookie = ''; }
  async req(method, path, body) {
    const h = { 'x-gl': '1' }; if (this.cookie) h.cookie = this.cookie; if (body !== undefined) h['content-type'] = 'application/json';
    const r = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(data)}`);
    return data;
  }
}
const rnd = () => '05' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
export async function seed() {
  const admin = new Client(); await admin.req('POST', '/api/login', ADMIN);
  const today = israelDate(); let tomorrow = addDays(today, 1); if (dow(tomorrow) === 6) tomorrow = addDays(tomorrow, 1);
  const T = [
    ['רונית', 'כהן', 1, 12, [1], 'mmmm--', 5, 'גננת מוסמכת ומנוסה לגיל הרך, חמה ומסורה. מתמחה בפעילויות יצירה, מוזיקה וליווי התפתחותי לפעוטות וילדים.'],
    ['מיכל', 'דהן', 2, 4, [2], 'fff-f-', 2, 'סייעת עם הרבה סבלנות ואהבה לילדים.'],
    ['יעל', 'שמש', 3, 7, [3, 1], 'fafa-m', 4, ''],
    ['סיגל', 'אברהם', 1, 20, [2, 1], 'ffffff', 1, 'עשרים שנה בגני עירייה.'],
  ];
  const teachers = [];
  for (const [first, last, role, years, towns, week, quals, about] of T) {
    const c = new Client(); const phone = rnd();
    const u = await c.req('POST', '/api/register', { first_name: first, last_name: last, phone, password: 'sisma-tova-1', kind: 'teacher', consent: true });
    await c.req('PUT', '/api/me/profile', { role_id: role, years, quals, ages: 3, langs: 1, work: 7, towns, about, week });
    await admin.req('POST', `/api/admin/profile/${u.user.id}/approve`);
    teachers.push({ c, id: u.user.id, phone, password: 'sisma-tova-1' });
  }
  await teachers[0].c.req('PUT', '/api/me/date', { date: tomorrow, state: 'yes', part: 'f' });
  let d = addDays(today, 5); if (dow(d) === 6) d = addDays(d, 1);
  await teachers[0].c.req('PUT', '/api/me/date', { date: d, state: 'no' });
  const s = new Client(); const sp = rnd();
  await s.req('POST', '/api/register', { first_name: 'דנה', last_name: 'לוי', phone: sp, password: 'sisma-tova-1', kind: 'seeker', seeker_type: 'gan', consent: true });
  for (const t of teachers.slice(0, 3)) await s.req('PUT', `/api/favorites/${t.id}`);
  await s.req('POST', `/api/profile/${teachers[0].id}/reveal`, { channel: 'wa' });
  // one pending profile and one report for the admin screens
  const p = new Client();
  await p.req('POST', '/api/register', { first_name: 'נועה', last_name: 'פרידמן', phone: rnd(), password: 'sisma-tova-1', kind: 'teacher', consent: true });
  await p.req('PUT', '/api/me/profile', { role_id: 2, years: 2, quals: 2, ages: 1, langs: 3, work: 1, towns: [1], about: 'סייעת בתחילת הדרך', week: 'mm-mm-' });
  await s.req('POST', '/api/report', { target_id: teachers[3].id, kind: 'profile', reason: 'details', text: 'כתוב 20 שנות ניסיון, בפועל פחות' });
  return { teachers, seeker: { phone: sp, password: 'sisma-tova-1' }, tomorrow };
}
