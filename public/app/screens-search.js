// Search side: home, results + filter sheet, teacher profile, favourites, report.
import { S, route, go, back, get, post, put, del, needLogin, openExternal, waLink, ApiError, toast } from './main.js';
import {
  html, icon, logoMark, avatar, weekDots, teacherCard, calendar, availabilityCell, chips, bindChips, chipValues, maskOf, bitsOf, openSheet, confirmDialog, spinner,
} from './ui.js';
import {
  addDays, dow, dateLabel, shortDate, thisWeekRange, nextWorkday, DOW_LETTERS, DOW_NAMES, QUALS, AGES, LANGS, WORK_TYPES, REPORT_REASONS, PART_LABEL,
  yearsText, updatedText, maskToList, contactMessage, phonePretty, SPECIAL_DAYS_AHEAD, isValidDate,
} from './logic.js';

// ---------------------------------------------------------------- search state
const KEY = 'gl-search';
function defaults() { return { mode: 'tomorrow', from: '', to: '', dows: [], part: '', towns: [], roles: [], work: 1, ages: 0, langs: 0 }; }
export function searchState() {
  if (!S.search) {
    try { S.search = { ...defaults(), ...JSON.parse(sessionStorage.getItem(KEY) || '{}') }; } catch { S.search = defaults(); }
    const s = S.search; const today = S.boot.today;
    if ((s.mode === 'date' || s.mode === 'range') && (!isValidDate(s.from) || s.from < today)) Object.assign(s, { mode: 'tomorrow', from: '', to: '' });
  }
  return S.search;
}
function save() { try { sessionStorage.setItem(KEY, JSON.stringify(S.search)); } catch { /* private mode */ } }
/** The actual dates behind the chosen "when". */
function range(s) {
  const today = S.boot.today;
  if (s.mode === 'today') return { from: today, to: '' };
  if (s.mode === 'tomorrow') return { from: addDays(today, 1), to: '' };
  if (s.mode === 'week') return thisWeekRange(today);
  if (s.mode === 'dows') return { from: '', to: '' };
  return { from: s.from, to: s.mode === 'range' ? s.to : '' };
}
function queryString(s, over = {}) {
  const r = { ...range(s), ...over };
  const q = new URLSearchParams();
  if (r.from) q.set('from', r.from);
  if (r.to && r.to !== r.from) q.set('to', r.to);
  if (s.dows.length && (s.mode === 'range' || s.mode === 'dows' || s.mode === 'week')) q.set('dows', s.dows.join(','));
  if (s.part) q.set('part', s.part);
  if (s.towns.length) q.set('towns', s.towns.join(','));
  if (s.roles.length) q.set('roles', s.roles.join(','));
  if (s.work) q.set('work', s.work);
  if (s.ages) q.set('ages', s.ages);
  if (s.langs) q.set('langs', s.langs);
  return q.toString();
}
const dowsText = (d) => `ימי ${d.slice().sort().map((i) => DOW_LETTERS[i] + '׳').join(', ')}`;
function whenLong(s) {
  const today = S.boot.today; const r = range(s);
  if (s.mode === 'today' || s.mode === 'tomorrow' || s.mode === 'date') return dateLabel(r.from, today);
  if (s.mode === 'week') return `השבוע, עד יום שישי${s.dows.length ? ` (${dowsText(s.dows)})` : ''}`;
  if (s.mode === 'dows') return `${dowsText(s.dows)}, בשבועיים הקרובים`;
  return `${shortDate(r.from)} עד ${shortDate(r.to)}${s.dows.length ? ` (${dowsText(s.dows)})` : ''}`;
}
function whenShort(s) {
  const r = range(s);
  if (s.mode === 'today') return 'היום';
  if (s.mode === 'tomorrow') return 'מחר';
  if (s.mode === 'week') return 'השבוע';
  if (s.mode === 'dows') return `ב${dowsText(s.dows)}`;
  if (s.mode === 'date') return `ביום ${DOW_NAMES[dow(r.from)]}, ${shortDate(r.from)}`;
  return `בין ${shortDate(r.from)} ל-${shortDate(r.to)}`;
}
const townName = (id) => (S.boot.towns.find((t) => t.id === id) || {}).name || '';
const roleName = (id) => (S.boot.roles.find((t) => t.id === id) || {}).name || '';
function whereText(s) { return s.towns.length ? s.towns.map(townName).join(', ') : 'כל היישובים'; }
function whatText(s) {
  const w = maskToList(s.work, WORK_TYPES);
  const parts = [w.length === 1 ? w[0] : w.length ? `${w.length} סוגי עבודה` : 'כל סוגי העבודה'];
  if (s.roles.length) parts.push(s.roles.map(roleName).join(', '));
  return parts.join(' · ');
}

// ---------------------------------------------------------------- pickers (bottom sheets)
function pickWhen(onDone) {
  const s = searchState(); const today = S.boot.today;
  const st = { mode: s.mode, from: range(s).from || today, to: range(s).to || '', dows: s.dows.slice(), rangeOn: s.mode === 'range', month: (range(s).from || today).slice(0, 7) };
  const max = addDays(today, SPECIAL_DAYS_AHEAD);
  const body = () => html`
    <div class="group"><h3 class="label">בחירה מהירה</h3>${chips('quick', [{ value: 'today', label: 'היום' }, { value: 'tomorrow', label: 'מחר' }, { value: 'week', label: 'השבוע' }], [st.mode], { single: true })}</div>
    <div class="group"><div class="row-between"><h3 class="label">תאריך</h3>
      <button type="button" class="chip primary" data-range aria-pressed="${st.rangeOn ? 'true' : 'false'}">טווח תאריכים</button></div>
      <div data-calwrap>${cal()}</div>
      <p class="hint" aria-live="polite">${st.rangeOn ? (st.to ? `${shortDate(st.from)} עד ${shortDate(st.to)}` : 'בחרו את היום האחרון בטווח') : ''}</p></div>
    <div class="group"><h3 class="label">רק בימים מסוימים בשבוע</h3>${chips('dows', DOW_LETTERS.slice(0, 6).map((l, i) => ({ value: String(i), label: `${l}׳` })), st.dows.map(String))}</div>
    <button type="button" class="btn primary" data-ok>אישור</button>`;
  const cal = () => calendar({
    month: st.month, min: today, max, today, selectable: true,
    cell: (d) => {
      if (dow(d) === 6) return { cls: 'sat', disabled: true, label: 'שבת' };
      const custom = st.mode === 'date' || st.mode === 'range';
      const r = custom ? { from: st.from, to: st.to } : range({ ...s, mode: st.mode });
      const sel = st.mode === 'dows' ? false : d === r.from || (r.to && d >= r.from && d <= r.to);
      return { cls: sel ? 'sel' : '', label: sel ? 'נבחר' : '' };
    },
  });
  const sheet = openSheet(html`<div data-when>${body()}</div>`, { title: 'מתי?' });
  const root = sheet.el.querySelector('[data-when]');
  const redraw = () => { root.innerHTML = body().s; };
  bindChips(root, (name, vals) => {
    if (name === 'quick' && vals[0]) { st.mode = vals[0]; st.rangeOn = false; redraw(); }
    if (name === 'dows') { st.dows = vals.map(Number); if (!st.dows.length && st.mode === 'dows') st.mode = 'tomorrow'; else if (st.dows.length && st.mode !== 'range' && st.mode !== 'week') st.mode = 'dows'; redraw(); }
  });
  root.addEventListener('click', (e) => {
    const c = e.target.closest('[data-cal]'); if (c) { st.month = c.dataset.cal; root.querySelector('[data-calwrap]').innerHTML = cal().s; return; }
    if (e.target.closest('[data-range]')) { st.rangeOn = !st.rangeOn; if (st.rangeOn) { st.mode = 'range'; st.to = ''; } else if (st.mode === 'range') st.mode = 'date'; redraw(); return; }
    const d = e.target.closest('[data-date]');
    if (d) {
      const date = d.dataset.date;
      if (st.rangeOn) { if (!st.from || st.to || date < st.from || st.mode !== 'range') { st.from = date; st.to = ''; } else st.to = date; st.mode = 'range'; } else { st.mode = 'date'; st.from = date; st.to = ''; st.dows = []; }
      redraw(); return;
    }
    if (e.target.closest('[data-ok]')) {
      if (st.mode === 'range' && !st.to) st.mode = 'date';
      Object.assign(s, { mode: st.mode, from: st.mode === 'date' || st.mode === 'range' ? st.from : '', to: st.mode === 'range' ? st.to : '', dows: st.mode === 'date' || st.mode === 'today' || st.mode === 'tomorrow' ? [] : st.dows });
      save(); sheet.close(); onDone();
    }
  });
}
function pickWhere(onDone) {
  const s = searchState();
  const sheet = openSheet(html`<p class="hint">אפשר לבחור כמה יישובים. בלי בחירה – מחפשים בכל היישובים.</p>
    ${chips('towns', S.boot.towns.map((t) => ({ value: String(t.id), label: t.name })), s.towns.map(String))}
    <button type="button" class="btn primary" data-ok>אישור</button>`, { title: 'איפה?' });
  bindChips(sheet.el);
  sheet.el.querySelector('[data-ok]').onclick = () => { s.towns = chipValues(sheet.el, 'towns').map(Number); save(); sheet.close(); onDone(); };
}
function pickWhat(onDone) {
  const s = searchState();
  const sheet = openSheet(html`<div class="group"><h3 class="label">סוג עבודה</h3>${chips('work', WORK_TYPES.map((w, i) => ({ value: String(i), label: w })), bitsOf(s.work, 3))}</div>
    <div class="group"><h3 class="label">תפקיד</h3>${chips('roles', S.boot.roles.map((t) => ({ value: String(t.id), label: t.name })), s.roles.map(String))}</div>
    <button type="button" class="btn primary" data-ok>אישור</button>`, { title: 'מה צריך?' });
  bindChips(sheet.el);
  sheet.el.querySelector('[data-ok]').onclick = () => { s.work = maskOf(chipValues(sheet.el, 'work')); s.roles = chipValues(sheet.el, 'roles').map(Number); save(); sheet.close(); onDone(); };
}

// ---------------------------------------------------------------- home
route('/', async () => {
  const s = searchState();
  const view = () => html`
    <header class="brand">${logoMark(36)}<span class="brand-name">גננת להיום</span></header>
    <h1 class="h-xl">מי פנויה?</h1>
    <p class="lead">מציאת מחליפה לגן במהירות</p>
    <div class="card form-card">
      <button type="button" class="field-row" data-pick="when">${icon('calendar', { size: 28 })}<span class="field-txt"><span class="field-label">מתי</span><span class="field-val">${whenLong(s)}</span></span></button>
      <button type="button" class="field-row" data-pick="where">${icon('pin', { size: 28 })}<span class="field-txt"><span class="field-label">איפה</span><span class="field-val">${whereText(s)}</span></span></button>
      <button type="button" class="field-row" data-pick="what">${icon('briefcase', { size: 28 })}<span class="field-txt"><span class="field-label">מה צריך</span><span class="field-val">${whatText(s)}</span></span></button>
    </div>
    <a class="btn primary big" href="#/results">${icon('search')} מי פנויה</a>
    <div class="quick" role="group" aria-label="חיפוש מהיר">
      ${[['today', 'היום'], ['tomorrow', 'מחר'], ['week', 'השבוע']].map(([m, l]) => html`<button type="button" class="pill ${s.mode === m ? 'on' : ''}" data-quick="${m}" aria-pressed="${s.mode === m ? 'true' : 'false'}">${l}</button>`)}
    </div>
    ${S.user ? '' : html`<p class="guest-note">${icon('info', { size: 20 })}<span>גננת, סייעת או מטפלת? <a href="#/register">הצטרפי ללוח בחינם</a></span></p>`}`;
  return {
    title: 'חיפוש', tab: 'search', cls: 'home', html: html`<div class="pad" data-home>${view()}</div>`,
    bind(root) {
      const box = root.querySelector('[data-home]');
      const redraw = () => { box.innerHTML = view().s; };
      box.addEventListener('click', (e) => {
        const p = e.target.closest('[data-pick]');
        if (p) ({ when: pickWhen, where: pickWhere, what: pickWhat })[p.dataset.pick](redraw);
        const q = e.target.closest('[data-quick]');
        if (q) { Object.assign(s, { mode: q.dataset.quick, from: '', to: '', dows: [] }); save(); go('/results'); }
      });
    },
  };
});

// ---------------------------------------------------------------- results
function resultsTitle(s, n) {
  const count = n === 0 ? 'אין פנויות' : n === 1 ? 'פנויה אחת' : `${n} פנויות`;
  const where = s.towns.length === 1 ? `ב${townName(s.towns[0])}` : s.towns.length ? `ב${s.towns.map(townName).join(', ')}` : '';
  return `${count} ${whenShort(s)} ${where}`.trim();
}
function openFilter(onDone) {
  const s = searchState();
  const groups = () => html`
    <div class="group"><h3 class="label">חלק מהיום</h3>${chips('part', Object.entries(PART_LABEL).map(([v, l]) => ({ value: v, label: l })), s.part ? [s.part] : [], { single: true })}</div>
    <div class="group"><h3 class="label">תפקיד</h3>${chips('roles', S.boot.roles.map((t) => ({ value: String(t.id), label: t.name })), s.roles.map(String))}</div>
    <div class="group"><h3 class="label">סוג עבודה</h3>${chips('work', WORK_TYPES.map((w, i) => ({ value: String(i), label: w })), bitsOf(s.work, 3))}</div>
    <div class="group"><h3 class="label">גילאים</h3>${chips('ages', AGES.map((w, i) => ({ value: String(i), label: w })), bitsOf(s.ages, 2))}</div>
    <div class="group"><h3 class="label">שפות</h3>${chips('langs', LANGS.map((w, i) => ({ value: String(i), label: w })), bitsOf(s.langs, 5))}</div>
    <div class="group"><h3 class="label">יישוב</h3>${chips('towns', S.boot.towns.map((t) => ({ value: String(t.id), label: t.name })), s.towns.map(String))}</div>`;
  const before = JSON.stringify(s);
  const sheet = openSheet(html`<div data-groups>${groups()}</div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-ok aria-live="polite">הצגת התוצאות</button><button type="button" class="btn link" data-clear>נקה הכול</button></div>`, { title: 'סינון' });
  const el = sheet.el; const okBtn = el.querySelector('[data-ok]');
  let seq = 0;
  const read = () => Object.assign(s, { part: chipValues(el, 'part')[0] || '', roles: chipValues(el, 'roles').map(Number), work: maskOf(chipValues(el, 'work')), ages: maskOf(chipValues(el, 'ages')), langs: maskOf(chipValues(el, 'langs')), towns: chipValues(el, 'towns').map(Number) });
  const count = async () => {
    const my = ++seq;
    try { const r = await get(`/search?${queryString(s)}`); if (my === seq) okBtn.textContent = r.total === 1 ? 'הצג תוצאה אחת' : `הצג ${r.total} תוצאות`; } catch { /* keep the text */ }
  };
  bindChips(el, () => { read(); count(); });
  el.querySelector('[data-clear]').onclick = () => { Object.assign(s, { part: '', roles: [], work: 0, ages: 0, langs: 0, towns: [] }); el.querySelector('[data-groups]').innerHTML = groups().s; count(); };
  okBtn.onclick = () => { read(); save(); sheet.close(); if (JSON.stringify(s) !== before) onDone(); };
  count();
}
route('/results', async () => {
  const s = searchState();
  const data = await get(`/search?${queryString(s)}`);
  const single = data.dates.length === 1 ? data.dates[0] : '';
  const filters = [s.part && PART_LABEL[s.part], ...s.roles.map(roleName), ...maskToList(s.ages, AGES), ...maskToList(s.langs, LANGS)].filter(Boolean);
  const widen = (sg) => {
    if (sg.type === 'day') return html`<button type="button" class="card suggest" data-sg="day" data-date="${sg.date}"><span class="grow"><b>${dateLabel(sg.date, data.today)}</b><span class="muted-strong">${sg.count === 1 ? 'פנויה אחת' : `${sg.count} פנויות`} ביום סמוך</span></span>${icon('chevron')}</button>`;
    if (sg.type === 'town') return html`<button type="button" class="card suggest" data-sg="town"><span class="grow"><b>גם ביישובים שכנים</b><span class="muted-strong">${sg.count === 1 ? 'פנויה אחת' : `${sg.count} פנויות`} בכל היישובים</span></span>${icon('chevron')}</button>`;
    return html`<button type="button" class="card suggest" data-sg="role"><span class="grow"><b>גם תפקידים נוספים</b><span class="muted-strong">${sg.count === 1 ? 'פנויה אחת' : `${sg.count} פנויות`} בכל התפקידים</span></span>${icon('chevron')}</button>`;
  };
  const empty = () => {
    if (!data.dates.length) {
      return html`<div class="card empty"><div class="empty-ic">${icon('calendar', { size: 34 })}</div><h2 class="h-md">הלוח לא פעיל בשבת</h2><p class="muted-strong">אפשר לחפש לכל יום אחר, מראשון עד שישי.</p>
        <button type="button" class="btn primary" data-sg="day" data-date="${nextWorkday(range(s).from || data.today)}">חיפוש ליום ראשון</button></div>`;
    }
    return html`<div class="card empty"><div class="empty-ic">${icon('search', { size: 34 })}</div><h2 class="h-md">לא מצאנו מי שפנויה</h2>
      <p class="muted-strong">${data.suggestions.length ? 'אפשר להרחיב קצת את החיפוש:' : 'נסו יום אחר או פחות מסננים.'}</p></div>
      ${data.suggestions.map(widen)}
      ${!data.suggestions.length && (filters.length || s.work) ? html`<button type="button" class="btn ghost" data-sg="clear">חיפוש בלי מסננים</button>` : ''}`;
  };
  return {
    title: 'תוצאות', tab: 'search',
    html: html`<div class="pad">
      <header class="topbar"><a class="icon-btn" href="#/" aria-label="חזרה לחיפוש">${icon('back')}</a><span class="topbar-title">גננת להיום</span><span class="icon-btn ghost-slot" aria-hidden="true"></span></header>
      <h1 class="h-lg">${resultsTitle(s, data.total)}</h1>
      <div class="chip-scroll">
        <button type="button" class="chip tool" data-act="filter">${icon('sliders', { size: 20 })} סינון${filters.length ? html` <span class="count">${filters.length}</span>` : ''}</button>
        <span class="sep" aria-hidden="true"></span>
        <button type="button" class="chip tool" data-act="where">${whereText(s)}</button>
        <button type="button" class="chip tool" data-act="when">${whenShort(s)}</button>
        <button type="button" class="chip tool" data-act="what">${s.roles.length ? s.roles.map(roleName).join(', ') : 'כל התפקידים'}</button>
      </div>
      <div class="list" aria-live="polite">
        ${data.results.length ? data.results.map((t) => teacherCard(t, { date: single || (t.dates[0] && t.dates[0].date) || '' })) : empty()}
        ${data.total > data.results.length ? html`<p class="hint center">מוצגות ${data.results.length} הראשונות מתוך ${data.total}. אפשר לצמצם בעזרת הסינון.</p>` : ''}
      </div>
      ${S.user ? '' : html`<p class="guest-note">${icon('lock', { size: 20 })}<span>כדי לראות פרופיל מלא וליצור קשר צריך <a href="#/login?next=%2Fresults">להתחבר</a> או <a href="#/register">להירשם</a>. זה בחינם.</span></p>`}
    </div>`,
    bind(root) {
      const again = () => go('/results', { replace: true });
      root.addEventListener('click', (e) => {
        const a = e.target.closest('[data-act]');
        if (a) ({ filter: openFilter, where: pickWhere, when: pickWhen, what: pickWhat })[a.dataset.act](again);
        const g = e.target.closest('[data-sg]');
        if (g) {
          if (g.dataset.sg === 'day') Object.assign(s, { mode: 'date', from: g.dataset.date, to: '', dows: [] });
          if (g.dataset.sg === 'town') s.towns = [];
          if (g.dataset.sg === 'role') s.roles = [];
          if (g.dataset.sg === 'clear') Object.assign(s, { part: '', roles: [], work: 0, ages: 0, langs: 0 });
          save(); again();
        }
      });
    },
  };
});

// ---------------------------------------------------------------- teacher profile
route('/p/:id', async ({ params, query }) => {
  const id = Number(params.id);
  const qd = query.get('date');
  const date = isValidDate(qd) && qd >= S.boot.today ? qd : '';
  const { profile: p, limited, own } = await get(`/profile/${id}${date ? `?date=${date}` : ''}`);
  const today = S.boot.today;
  const av = { week: p.week, dates: p.special, tomorrow_date: p.tomorrow_date };
  const st = { month: (date || today).slice(0, 7), revealed: null, fav: !!p.fav };
  const cal = () => calendar({ month: st.month, min: today, max: addDays(today, SPECIAL_DAYS_AHEAD), today, cell: (d) => { const c = availabilityCell(av, d); return d === date ? { ...c, cls: `${c.cls} picked` } : c; } });
  const dateMatch = p.dates && p.dates[0];
  const chipsRow = (title, list) => (list.length ? html`<div class="info-row"><h3 class="label">${title}</h3><div class="tags">${list.map((x) => html`<span class="tag">${x}</span>`)}</div></div>` : '');
  return {
    title: `${p.first_name} ${p.li}.`, tab: false, bar: true,
    html: html`<div class="pad profile">
      <header class="topbar">
        <button type="button" class="icon-btn" data-act="back" aria-label="חזרה">${icon('back')}</button>
        <span class="grow"></span>
        ${limited || own ? '' : html`<button type="button" class="icon-btn heart-btn ${st.fav ? 'on' : ''}" data-act="fav" aria-pressed="${st.fav ? 'true' : 'false'}" aria-label="שמירה במועדפות">${icon('heart')}</button>
        <button type="button" class="icon-btn" data-act="more" aria-label="אפשרויות נוספות: דיווח וחסימה">${icon('more')}</button>`}
      </header>
      ${avatar(p.first_name, p.li, 'av-xl')}
      <h1 class="h-xl" data-name>${p.first_name} ${p.li}.</h1>
      <p class="lead">${p.role} · ${p.towns.join(', ')} · ${yearsText(p.years)}</p>
      <p class="tcard-upd">${updatedText(p.updated_at)}</p>
      ${date && dateMatch ? html`<p class="match-line ${dateMatch.confirmed ? 'ok' : ''}"><i aria-hidden="true"></i>${dateMatch.confirmed ? 'אישרה את היום הזה' : 'פנויה בדרך כלל'} · ${dateLabel(date, today)} · ${PART_LABEL[dateMatch.part]}</p>` : ''}
      ${limited ? '' : html`
        ${p.quals ? html`<div class="tags quals">${maskToList(p.quals, QUALS).map((q) => html`<span class="tag strong">${q}</span>`)}</div><p class="hint">לפי הצהרת הגננת</p>` : ''}
        ${p.about ? html`<p class="about">${p.about}</p>` : ''}
        ${chipsRow('גילאים', maskToList(p.ages, AGES))}${chipsRow('שפות', maskToList(p.langs, LANGS))}${chipsRow('סוגי עבודה', maskToList(p.work, WORK_TYPES))}`}
      <section class="card cal-card" aria-label="לוח הזמינות">
        <div class="row-between"><h2 class="h-md">${icon('calendar', { size: 22 })} הזמינות שלה</h2>${weekDots(p.week)}</div>
        <div data-calwrap>${cal()}</div>
        <div class="legend"><span><i class="lgd yes"></i>אישרה</span><span><i class="lgd weekly"></i>פנויה בדרך כלל</span><span><i class="lgd no"></i>לא פנויה</span></div>
      </section>
      ${limited ? html`<div class="card login-card"><h2 class="h-md">רוצים לראות את הפרופיל המלא?</h2><p class="muted-strong">ההתחברות בחינם ולוקחת דקה. אחריה אפשר לראות את כל הפרטים וליצור קשר.</p>
        <button type="button" class="btn primary" data-act="login">התחברות או הרשמה</button></div>` : ''}
      <div data-revealed aria-live="polite"></div>
    </div>
    <div class="bottom-bar">
      <p class="disclaimer">${icon('info', { size: 18 })}<span>הפרטים נמסרו על ידי הגננת ולא נבדקו. לפני העסקה בקשו תעודות והמלצות, ובדקו את האישורים שהחוק מחייב.</span></p>
      ${own ? html`<a class="btn ghost" href="#/me">חזרה לפרופיל שלי</a>` : html`<div class="bar-btns">
        <button type="button" class="btn primary" data-act="wa">${icon('chat')} וואטסאפ</button>
        <button type="button" class="btn outline" data-act="tel">${icon('phone')} התקשר</button></div>`}
    </div>`,
    bind(root) {
      const contact = async (channel) => {
        if (!S.user) { needLogin(); return; }
        try {
          if (!st.revealed) st.revealed = await post(`/profile/${id}/reveal`, { channel });
          const r = st.revealed;
          root.querySelector('[data-name]').textContent = `${r.first_name} ${r.last_name}`;
          const wa = waLink(r.phone, contactMessage(r.first_name, date));
          root.querySelector('[data-revealed]').innerHTML = html`<div class="card revealed"><h2 class="h-md">${r.first_name} ${r.last_name}</h2>
            <a class="phone-big ltr" href="tel:${r.phone}">${phonePretty(r.phone)}</a>
            <p class="hint">אם וואטסאפ או החייגן לא נפתחו, אפשר ללחוץ על המספר או להעתיק אותו.</p></div>`.s;
          openExternal(channel === 'wa' ? wa : `tel:${r.phone}`);
        } catch (e) { toast(e.message, 'bad'); }
      };
      const acts = {
        back: () => back('/results'),
        login: () => needLogin(),
        wa: () => contact('wa'),
        tel: () => contact('tel'),
        fav: async (b) => {
          try {
            st.fav = !st.fav;
            await (st.fav ? put(`/favorites/${id}`) : del(`/favorites/${id}`));
            b.classList.toggle('on', st.fav); b.setAttribute('aria-pressed', String(st.fav));
            toast(st.fav ? 'נשמרה במועדפות' : 'הוסרה מהמועדפות');
          } catch (e) { st.fav = !st.fav; toast(e.message, 'bad'); }
        },
        more: () => {
          const sh = openSheet(html`<div class="menu"><a class="menu-row" href="#/report/${id}?kind=profile">${icon('flag')}<span>דיווח על הפרופיל</span></a>
            <button type="button" class="menu-row danger" data-block>${icon('block')}<span>חסימה</span></button></div>`, { title: 'אפשרויות' });
          sh.el.querySelector('[data-block]').onclick = async () => {
            sh.close();
            if (!(await confirmDialog({ title: `לחסום את ${p.first_name}?`, text: 'אחרי חסימה לא תראו אותה בחיפוש והיא לא תראה אתכם. אפשר לבטל בהגדרות.', yes: 'חסימה', danger: true }))) return;
            try { await put(`/blocks/${id}`); toast('נחסמה'); go('/results'); } catch (e) { toast(e.message, 'bad'); }
          };
        },
      };
      root.addEventListener('click', (e) => {
        const c = e.target.closest('[data-cal]'); if (c) { st.month = c.dataset.cal; root.querySelector('[data-calwrap]').innerHTML = cal().s; return; }
        const a = e.target.closest('[data-act]'); if (a && acts[a.dataset.act]) acts[a.dataset.act](a);
      });
    },
  };
});

// ---------------------------------------------------------------- favourites
route('/favorites', async () => {
  if (!S.user) {
    return { title: 'מועדפות', tab: 'favorites', html: html`<div class="pad"><h1 class="h-xl">המועדפות שלי</h1>
      <div class="card empty"><div class="empty-ic">${icon('heart', { size: 34 })}</div><h2 class="h-md">שמרו את מי שעבדתם איתה</h2><p class="muted-strong">אחרי התחברות אפשר לשמור נשות צוות ולמצוא אותן כאן בלחיצה.</p><a class="btn primary" href="#/login?next=%2Ffavorites">התחברות או הרשמה</a></div></div>` };
  }
  const data = await get('/favorites');
  const n = data.results.length;
  return {
    title: 'מועדפות', tab: 'favorites',
    html: html`<div class="pad"><h1 class="h-xl">המועדפות שלי</h1>
      <p class="lead">${n === 0 ? 'עוד לא שמרתם אף אחת' : n === 1 ? 'אשת צוות אחת שמורה' : `${n} נשות צוות שמורות`}</p>
      <div class="list">${n ? data.results.map((t) => teacherCard(t, { heart: true })) : html`<div class="card empty"><div class="empty-ic">${icon('heart', { size: 34 })}</div><p class="muted-strong">בפרופיל של כל גננת יש לב. לחיצה עליו שומרת אותה כאן.</p><a class="btn primary" href="#/">לחיפוש</a></div>`}</div>
      ${data.unavailable ? html`<p class="hint center">${data.unavailable === 1 ? 'מועדפת אחת לא זמינה כרגע בלוח.' : `${data.unavailable} מועדפות לא זמינות כרגע בלוח.`}</p>` : ''}</div>`,
    bind(root) {
      root.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-act="unfav"]'); if (!b) return;
        try { await del(`/favorites/${b.dataset.id}`); toast('הוסרה מהמועדפות'); go('/favorites', { replace: true }); } catch (err) { toast(err.message, 'bad'); }
      });
    },
  };
});

// ---------------------------------------------------------------- report
route('/report/:id', async ({ params, query }) => {
  if (!S.user) { needLogin(); return null; }
  const kind = query.get('kind') === 'seeker' ? 'seeker' : 'profile';
  const reasons = Object.entries(REPORT_REASONS).filter(([k]) => kind === 'profile' || k === 'behavior' || k === 'other');
  return {
    title: 'דיווח', tab: false,
    html: html`<div class="pad"><header class="topbar"><button type="button" class="icon-btn" data-back aria-label="חזרה">${icon('back')}</button><span class="topbar-title">דיווח</span><span class="icon-btn ghost-slot" aria-hidden="true"></span></header>
      <h1 class="h-lg">${kind === 'profile' ? 'מה לא בסדר בפרופיל?' : 'מה קרה?'}</h1>
      <p class="lead">הדיווח מגיע למנהל בלבד. ${kind === 'profile' ? 'הגננת לא רואה מי דיווח.' : ''}</p>
      <form class="card stack" novalidate>
        <fieldset class="radio-list"><legend class="sr-only">סיבת הדיווח</legend>
          ${reasons.map(([k, l], i) => html`<label class="radio-row"><input type="radio" name="reason" value="${k}" ${i === 0 ? html`checked` : ''}><span>${l}</span></label>`)}
        </fieldset>
        <label class="fld"><span class="fld-label">פירוט (לא חובה)</span><textarea name="text" rows="4" maxlength="500" placeholder="מה חשוב שהמנהל ידע?"></textarea></label>
        <p class="form-err" role="alert" hidden></p>
        <button type="submit" class="btn primary">${icon('flag')} שליחת הדיווח</button>
      </form></div>`,
    bind(root) {
      root.querySelector('[data-back]').onclick = () => back('/');
      const form = root.querySelector('form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = new FormData(form); const btn = form.querySelector('[type=submit]'); btn.disabled = true;
        try {
          await post('/report', { target_id: Number(params.id), kind, reason: f.get('reason'), text: f.get('text') });
          toast('הדיווח נשלח. תודה.'); back('/');
        } catch (err) { const p = form.querySelector('.form-err'); p.textContent = err.message; p.hidden = false; btn.disabled = false; }
      });
    },
  };
});
export { ApiError, spinner };
