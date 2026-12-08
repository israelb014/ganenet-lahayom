// Pure logic shared by the Worker (server) and the web app (client): Israel dates, availability matching, text helpers.
// No DOM, no network. Unit tested in tests/unit/logic.test.mjs.

export const TZ = 'Asia/Jerusalem';
export const PARTS = ['m', 'a', 'f']; // morning, afternoon, full day
export const PART_LABEL = { m: 'בוקר', a: 'צהריים', f: 'יום מלא' };
export const DOW_LETTERS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
export const DOW_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const MONTH_NAMES = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
export const QUALS = ['תעודת הוראה', 'קורס סייעות', 'עזרה ראשונה'];
export const AGES = ['לידה עד 3', '3 עד 6'];
export const LANGS = ['עברית', 'ערבית', 'רוסית', 'אמהרית', 'אנגלית'];
export const WORK_TYPES = ['החלפה ליום בגן', 'מילוי מקום לתקופה', 'עבודה אצל משפחה'];
export const REPORT_REASONS = { phone: 'המספר לא שלה', details: 'פרטים לא נכונים', behavior: 'התנהגות לא הולמת', other: 'אחר' };
export const SPECIAL_DAYS_AHEAD = 60;
export const NUDGE_DAYS = 30;
export const EXPIRE_DAYS = 45;
export const MAX_SEARCH_DAYS = 31;
export const DAILY_REVEAL_CAP = 15;

const fmtCache = {};
/** Calendar date in Israel (YYYY-MM-DD) of an instant. */
export function israelDate(d = new Date()) {
  fmtCache.d ||= new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  return fmtCache.d.format(d);
}
/** Hour (0-23) in Israel of an instant. */
export function israelHour(d = new Date()) {
  fmtCache.h ||= new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' });
  return Number(fmtCache.h.format(d));
}
export function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Day of week of a calendar date: 0 = Sunday … 6 = Saturday. */
export function dow(dateStr) { return new Date(dateStr + 'T00:00:00Z').getUTCDay(); }
export function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }

/** Does an availability part cover what the searcher wants? No wanted part = anything goes. */
export function partCovers(avail, wanted) {
  if (!PARTS.includes(avail)) return false;
  if (!wanted) return true;
  return avail === 'f' || avail === wanted;
}

/**
 * The matching rule for one date. p = { week: 'mmf-a-' (Sun..Fri), dates: { 'YYYY-MM-DD': { state:'yes'|'no', part } }, tomorrow_date }.
 * 1. date marked "no" → null.   2. date marked "yes" or the tomorrow-toggle targets it → confirmed.
 * 3. otherwise the weekly schedule decides.   Saturday never matches through the weekly schedule.
 */
export function matchDate(p, date, wanted) {
  const sd = p.dates && p.dates[date];
  if (sd && sd.state === 'no') return null;
  if (sd && sd.state === 'yes') return partCovers(sd.part, wanted) ? { date, confirmed: true, part: sd.part } : null;
  if (p.tomorrow_date && p.tomorrow_date === date) return { date, confirmed: true, part: 'f' };
  const d = dow(date);
  if (d === 6) return null;
  const w = (p.week || '------')[d];
  return partCovers(w, wanted) ? { date, confirmed: false, part: w } : null;
}

/** Match over several dates: null if none fits; confirmed if any date is confirmed. */
export function matchProfile(p, dates, wanted) {
  const hits = [];
  for (const d of dates) { const m = matchDate(p, d, wanted); if (m) hits.push(m); }
  if (!hits.length) return null;
  return { confirmed: hits.some((h) => h.confirmed), dates: hits };
}

/** Confirmed first; inside each group the most recently updated availability first. */
export function sortResults(list) {
  return list.slice().sort((a, b) => (Number(b.confirmed) - Number(a.confirmed)) || (b.avail_updated_at - a.avail_updated_at) || (a.id - b.id));
}

/**
 * Dates a search covers. q = { from, to, dows:[0..5] }. No "to" → single day. Only dows → the next 14 days.
 * Past days are dropped, Saturdays are dropped, at most MAX_SEARCH_DAYS days.
 */
export function searchDates(q, today) {
  let from = isValidDate(q.from) ? q.from : today;
  if (from < today) from = today;
  const dows = Array.isArray(q.dows) ? q.dows.filter((n) => Number.isInteger(n) && n >= 0 && n <= 5) : [];
  let to = isValidDate(q.to) ? q.to : (dows.length && !isValidDate(q.from) ? addDays(from, 13) : from);
  if (to < from) to = from;
  if (daysBetween(from, to) > MAX_SEARCH_DAYS - 1) to = addDays(from, MAX_SEARCH_DAYS - 1);
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const w = dow(d);
    if (w === 6) continue;
    if (dows.length && !dows.includes(w)) continue;
    out.push(d);
  }
  return out;
}

/** "This week" pill: today … Friday (on Saturday: next Sunday … Friday). */
export function thisWeekRange(today) {
  const w = dow(today);
  if (w === 6) return { from: addDays(today, 1), to: addDays(today, 6) };
  return { from: today, to: addDays(today, 5 - w) };
}
/** Next day that can be searched (skips Saturday). */
export function nextWorkday(date) { let d = addDays(date, 1); if (dow(d) === 6) d = addDays(d, 1); return d; }
export function prevWorkday(date) { let d = addDays(date, -1); if (dow(d) === 6) d = addDays(d, -1); return d; }

/** Freshness of a profile: days since availability was last updated and what should happen. */
export function freshness(availUpdatedAtMs, nowMs = Date.now()) {
  const days = Math.max(0, Math.floor((nowMs - availUpdatedAtMs) / 86400000));
  return { days, state: days >= EXPIRE_DAYS ? 'expired' : days >= NUDGE_DAYS ? 'nudge' : 'ok' };
}
export function updatedText(availUpdatedAtMs, nowMs = Date.now()) {
  const { days } = freshness(availUpdatedAtMs, nowMs);
  if (days <= 0) return 'עודכן היום';
  if (days === 1) return 'עודכן אתמול';
  if (days === 2) return 'עודכן לפני יומיים';
  return `עודכן לפני ${days} ימים`;
}

/** Israeli phone → canonical local form (0501234567) or null. Mobile, landline and 07x numbers. */
export function normalizePhone(input) {
  if (typeof input !== 'string' || input.length > 24) return null;
  let s = input.replace(/[\s\-().]/g, '');
  if (s.startsWith('+972')) s = '0' + s.slice(4);
  else if (s.startsWith('972') && s.length >= 11) s = '0' + s.slice(3);
  if (!/^\d+$/.test(s)) return null;
  if (/^05\d{8}$/.test(s) || /^07\d{8}$/.test(s) || /^0[23489]\d{7}$/.test(s)) return s;
  return null;
}
export function phoneIntl(local) { return '972' + String(local).slice(1); }
export function phonePretty(local) { const s = String(local); return s.length === 10 ? `${s.slice(0, 3)}-${s.slice(3)}` : `${s.slice(0, 2)}-${s.slice(2)}`; }

/** Initials always as "ר.כ." */
export function initials(first, lastInitial) {
  const a = [...String(first || '').trim()][0] || '';
  const b = [...String(lastInitial || '').trim()][0] || '';
  return (a ? a + '.' : '') + (b ? b + '.' : '');
}
/** Stable pastel index (0-7) derived from the name. */
export function pastelIndex(name) {
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h % 8;
}

export function maskToList(mask, names) { return names.filter((_, i) => mask & (1 << i)); }
export function dateLabel(date, today) {
  const d = new Date(date + 'T00:00:00Z');
  const base = `יום ${DOW_NAMES[d.getUTCDay()]}`;
  if (today && date === today) return `היום, ${base}`;
  if (today && date === addDays(today, 1)) return `מחר, ${base}`;
  return `${base}, ${d.getUTCDate()} ב${MONTH_NAMES[d.getUTCMonth()]}`;
}
export function shortDate(date) { const d = new Date(date + 'T00:00:00Z'); return `${d.getUTCDate()}.${d.getUTCMonth() + 1}`; }
export function yearsText(n) { return n === 0 ? 'בלי ניסיון קודם' : n === 1 ? 'שנת ניסיון אחת' : n === 2 ? 'שנתיים ניסיון' : `${n} שנות ניסיון`; }

/** Semantic version compare: <0, 0, >0. */
export function cmpVer(a, b) {
  const pa = String(a || '0').replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '0').replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

/** The ready-made WhatsApp message to a teacher. */
export function contactMessage(firstName, date) {
  return date
    ? `היי ${firstName}, ראיתי ב'גננת להיום' שאת פנויה ביום ${DOW_NAMES[dow(date)]}, ${shortDate(date)}. זה עדיין רלוונטי?`
    : `היי ${firstName}, ראיתי ב'גננת להיום' שאת פנויה. זה עדיין רלוונטי?`;
}
