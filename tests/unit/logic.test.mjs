import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../../public/app/logic.js';

const P = (o = {}) => ({ week: '------', dates: {}, tomorrow_date: null, ...o });
// 2026-12-06 is a Sunday
const SUN = '2026-12-06', MON = '2026-12-07', WED = '2026-12-09', FRI = '2026-12-11', SAT = '2026-12-12';

test('dates: weekday, arithmetic, validation', () => {
  assert.equal(L.dow(SUN), 0); assert.equal(L.dow(SAT), 6);
  assert.equal(L.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(L.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(L.daysBetween(SUN, SAT), 6);
  assert.ok(L.isValidDate('2026-02-28')); assert.ok(!L.isValidDate('2026-02-30')); assert.ok(!L.isValidDate('2026-2-3')); assert.ok(!L.isValidDate(null));
});

test('Israel time: date flips at Israeli midnight, in winter and in summer (DST)', () => {
  assert.equal(L.israelDate(new Date('2026-12-08T21:59:00Z')), '2026-12-08'); // 23:59 IST (UTC+2)
  assert.equal(L.israelDate(new Date('2026-12-08T22:00:00Z')), '2026-12-09'); // 00:00 IST
  assert.equal(L.israelDate(new Date('2026-07-08T20:59:00Z')), '2026-07-08'); // 23:59 IDT (UTC+3)
  assert.equal(L.israelDate(new Date('2026-07-08T21:00:00Z')), '2026-07-09');
  assert.equal(L.israelHour(new Date('2026-12-08T22:30:00Z')), 0);
});

test('rule 1: a date marked "not available" never matches, even with weekly schedule and the tomorrow switch', () => {
  const p = P({ week: 'ffffff', dates: { [MON]: { state: 'no', part: 'f' } }, tomorrow_date: MON });
  assert.equal(L.matchDate(p, MON, ''), null);
  assert.ok(L.matchDate(p, SUN, ''));
});

test('rule 2: a date marked "available" is confirmed; so is the date of the tomorrow switch', () => {
  assert.deepEqual(L.matchDate(P({ dates: { [MON]: { state: 'yes', part: 'm' } } }), MON, ''), { date: MON, confirmed: true, part: 'm' });
  assert.deepEqual(L.matchDate(P({ tomorrow_date: WED }), WED, 'a'), { date: WED, confirmed: true, part: 'f' });
  assert.equal(L.matchDate(P({ tomorrow_date: WED }), MON, ''), null);
});

test('rule 3: otherwise the weekly schedule decides, without the confirmed badge', () => {
  const p = P({ week: 'm-f-a-' });
  assert.deepEqual(L.matchDate(p, SUN, ''), { date: SUN, confirmed: false, part: 'm' });
  assert.equal(L.matchDate(p, MON, ''), null);
  assert.equal(L.matchDate(p, FRI, ''), null);
});

test('part of day: full day covers everything, a half day covers only itself', () => {
  const p = P({ week: 'maf---' });
  assert.ok(L.matchDate(p, SUN, 'm')); assert.equal(L.matchDate(p, SUN, 'a'), null); assert.equal(L.matchDate(p, SUN, 'f'), null);
  assert.ok(L.matchDate(p, '2026-12-08', 'm')); assert.ok(L.matchDate(p, '2026-12-08', 'a')); assert.ok(L.matchDate(p, '2026-12-08', 'f'));
  // an explicit "available in the morning" does not match an afternoon search, even if the weekly schedule says full day
  assert.equal(L.matchDate(P({ week: 'ffffff', dates: { [MON]: { state: 'yes', part: 'm' } } }), MON, 'a'), null);
});

test('Saturday: never through the weekly schedule', () => {
  assert.equal(L.matchDate(P({ week: 'ffffff' }), SAT, ''), null);
});

test('several dates: matches if any date fits, confirmed if any is confirmed', () => {
  const p = P({ week: 'f-----', dates: { [WED]: { state: 'yes', part: 'f' }, [SUN]: { state: 'no', part: 'f' } } });
  const m = L.matchProfile(p, [SUN, MON, WED], '');
  assert.equal(m.confirmed, true); assert.deepEqual(m.dates.map((d) => d.date), [WED]);
  assert.equal(L.matchProfile(p, [SUN, MON], ''), null);
});

test('order: confirmed first, then the most recently updated availability', () => {
  const r = L.sortResults([
    { id: 1, confirmed: false, avail_updated_at: 500 }, { id: 2, confirmed: true, avail_updated_at: 100 },
    { id: 3, confirmed: false, avail_updated_at: 900 }, { id: 4, confirmed: true, avail_updated_at: 300 },
  ]);
  assert.deepEqual(r.map((x) => x.id), [4, 2, 3, 1]);
});

test('search dates: single day, range, weekdays, no past, no Saturday, capped', () => {
  assert.deepEqual(L.searchDates({ from: WED }, SUN), [WED]);
  assert.deepEqual(L.searchDates({}, SUN), [SUN]);
  assert.deepEqual(L.searchDates({ from: '2026-12-01' }, SUN), [SUN]); // past → today
  assert.deepEqual(L.searchDates({ from: FRI, to: '2026-12-14' }, SUN), [FRI, '2026-12-13', '2026-12-14']);
  assert.deepEqual(L.searchDates({ from: SUN, to: SAT, dows: [1, 3] }, SUN), [MON, WED]);
  assert.deepEqual(L.searchDates({ dows: [0] }, SUN), [SUN, '2026-12-13']); // weekdays only → next 14 days
  assert.equal(L.searchDates({ from: SUN, to: '2027-06-01' }, SUN).length, 27); // 31 days minus Saturdays
  assert.deepEqual(L.searchDates({ from: SAT }, SUN), []);
});

test('this week pill', () => {
  assert.deepEqual(L.thisWeekRange(WED), { from: WED, to: FRI });
  assert.deepEqual(L.thisWeekRange(FRI), { from: FRI, to: FRI });
  assert.deepEqual(L.thisWeekRange(SAT), { from: '2026-12-13', to: '2026-12-18' });
  assert.equal(L.nextWorkday(FRI), '2026-12-13'); assert.equal(L.prevWorkday(SUN), '2026-12-04');
});

test('freshness: nudge at 30 days, expired at 45, text', () => {
  const now = Date.UTC(2026, 11, 8); const d = 86400000;
  assert.equal(L.freshness(now - 29 * d, now).state, 'ok');
  assert.equal(L.freshness(now - 30 * d, now).state, 'nudge');
  assert.equal(L.freshness(now - 44 * d, now).state, 'nudge');
  assert.equal(L.freshness(now - 45 * d, now).state, 'expired');
  assert.equal(L.updatedText(now, now), 'עודכן היום');
  assert.equal(L.updatedText(now - d, now), 'עודכן אתמול');
  assert.equal(L.updatedText(now - 2 * d, now), 'עודכן לפני יומיים');
  assert.equal(L.updatedText(now - 12 * d, now), 'עודכן לפני 12 ימים');
});

test('phone numbers', () => {
  assert.equal(L.normalizePhone('050-123 4567'), '0501234567');
  assert.equal(L.normalizePhone('+972501234567'), '0501234567');
  assert.equal(L.normalizePhone('972-50-1234567'), '0501234567');
  assert.equal(L.normalizePhone('08-9123456'), '089123456');
  assert.equal(L.normalizePhone('0771234567'), '0771234567');
  for (const b of ['', '12345', '050123456', '05012345678', '0501234abc', '+15551234567', '0612345678', null, 5]) assert.equal(L.normalizePhone(b), null);
  assert.equal(L.phoneIntl('0501234567'), '972501234567');
});

test('initials, versions, contact message', () => {
  assert.equal(L.initials('רונית', 'כ'), 'ר.כ.');
  assert.equal(L.initials('רונית', 'כהן'), 'ר.כ.');
  assert.ok(L.pastelIndex('רונית כ') >= 0 && L.pastelIndex('רונית כ') < 8);
  assert.ok(L.cmpVer('1.0.10', '1.0.9') > 0); assert.equal(L.cmpVer('v1.2.0', '1.2.0'), 0); assert.ok(L.cmpVer('0.9.9', '1.0.0') < 0);
  assert.equal(L.contactMessage('רונית', WED), "היי רונית, ראיתי ב'גננת להיום' שאת פנויה ביום רביעי, 9.12. זה עדיין רלוונטי?");
});
