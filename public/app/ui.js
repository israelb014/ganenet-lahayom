// UI building blocks: safe HTML templates, icons, shared components (avatar, seven dots, cards, calendar, sheets, toast).
import {
  DOW_LETTERS, DOW_NAMES, MONTH_NAMES, PART_LABEL, initials, pastelIndex, updatedText, yearsText, addDays, dow, matchDate, daysBetween,
} from './logic.js';

// ---- templates: every interpolated value is escaped unless it is itself a template result
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const render = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(render).join('') : v == null || v === false || v === true ? '' : esc(v));
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s; if (i < vals.length) out += render(vals[i]); });
  return new Raw(out);
}

// ---- icons: inline SVG only, one stroke width, round caps
const P = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  heart: '<path d="M12 20.5s-7.5-4.4-7.5-10A4.5 4.5 0 0 1 12 7.6a4.5 4.5 0 0 1 7.5 2.9c0 5.6-7.5 10-7.5 10Z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-3.6 3.8-5.5 7.5-5.5s6.700 1.900 7.500 5.500"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.800v2.400M2.800 12h2.400M18.800 12h2.400M5.500 5.500l1.700 1.700M16.800 16.800l1.700 1.700M5.500 18.500l1.700-1.700M16.800 7.200l1.700-1.700"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h9M17 17h3"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="17" r="2"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8.500 3v4M15.500 3v4"/>',
  pin: '<path d="M12 21s-6.500-5.600-6.500-11a6.500 6.500 0 0 1 13 0c0 5.400-6.500 11-6.500 11Z"/><circle cx="12" cy="10" r="2.500"/>',
  briefcase: '<rect x="3.500" y="7.500" width="17" height="12" rx="3"/><path d="M9 7.500V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.500M3.500 13h17"/>',
  phone: '<path d="M6.500 3.500h3l1.500 4-2 1.500a11 11 0 0 0 6 6l1.500-2 4 1.500v3a2 2 0 0 1-2.200 2A17 17 0 0 1 4.500 5.700a2 2 0 0 1 2-2.200Z"/>',
  chat: '<path d="M12 3.500a8.500 8.500 0 0 0-7.300 12.800L3.500 20.500l4.300-1.100A8.500 8.500 0 1 0 12 3.500Z"/><path d="M9 9.500c0 2.500 2 5 5.500 5.500l1-1.500-1.800-1-.7.700c-.800-.300-1.700-1.200-2-2l.7-.700-1-1.800Z"/>',
  back: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chevron: '<path d="m14.500 6-6 6 6 6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.500 6.500 4 4"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  flag: '<path d="M5.500 21V4M5.500 4.500h11l-2 4 2 4h-11"/>',
  block: '<circle cx="12" cy="12" r="8.500"/><path d="m6 6 12 12"/>',
  more: '<circle cx="5.500" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18.500" cy="12" r="1"/>',
  logout: '<path d="M10 4.500H7a2.500 2.500 0 0 0-2.500 2.500v10A2.500 2.500 0 0 0 7 19.500h3M15 8l4 4-4 4M19 12H9.500"/>',
  trash: '<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 12.500h9l1-12.500M10 11v5M14 11v5"/>',
  shield: '<path d="M12 3.500 5 6v5.500c0 4.500 3 7.500 7 9 4-1.500 7-4.500 7-9V6l-7-2.500Z"/><path d="m9 12 2.200 2.200L15 10.500"/>',
  doc: '<path d="M7 3.500h7l4 4V19a1.500 1.500 0 0 1-1.500 1.500h-9.500A1.500 1.500 0 0 1 5.500 19V5A1.500 1.500 0 0 1 7 3.500Z"/><path d="M14 3.500V8h4M9 12.500h6M9 16h6"/>',
  download: '<path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 19.500h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M2.500 12s3.500-6.500 9.500-6.500 9.500 6.500 9.500 6.500-3.500 6.500-9.500 6.500S2.500 12 2.500 12Z"/><circle cx="12" cy="12" r="2.800"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
  info: '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5.500M12 7.700v.1"/>',
  lock: '<rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>',
  medal: '<circle cx="12" cy="9.500" r="5.500"/><path d="m8.500 14-1.500 6.500 5-2.500 5 2.500-1.500-6.500"/>',
  chart: '<path d="M4.500 19.500h15M7.500 16v-5M12 16V6M16.500 16v-8"/>',
  mail: '<rect x="3.500" y="5.500" width="17" height="13" rx="3"/><path d="m4.500 8 7.500 5 7.500-5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1"/>',
  users: '<circle cx="9" cy="8.500" r="3.500"/><path d="M2.500 19.500c.6-3.200 3.200-5 6.500-5s5.900 1.800 6.500 5M16 5.500a3.500 3.500 0 0 1 0 6.500M18.500 15c1.700.700 2.700 2.200 3 4.500"/>',
  list: '<path d="M8.500 7h11M8.500 12h11M8.500 17h11M4.500 7h.1M4.500 12h.1M4.500 17h.1"/>',
  globe: '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c2.500 2.300 3.800 5.200 3.800 8.500s-1.300 6.200-3.800 8.500c-2.500-2.300-3.800-5.200-3.800-8.500S9.500 5.800 12 3.500Z"/>',
};
export function icon(name, { size = 24, cls = '' } = {}) {
  return new Raw(`<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[name] || ''}</svg>`);
}
/** The seven-dots mark: the logo of the app. */
export function logoMark(size = 40) {
  const dots = [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const x = 92 - i * 14; // Sunday on the right
    return i === 6 ? `<circle cx="${x}" cy="50" r="4.500" fill="none" stroke="#B9BDC7" stroke-width="2"/>` : `<circle cx="${x}" cy="50" r="5.500" fill="${i === 2 ? '#D9603B' : '#2FA36B'}"/>`;
  }).join('');
  return new Raw(`<svg class="logo-mark" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><rect width="100" height="100" rx="24" fill="#FFF"/><rect x=".75" y=".75" width="98.500" height="98.500" rx="23.250" fill="none" stroke="#ECE5DA" stroke-width="1.500"/>${dots}</svg>`);
}

// ---- components
export function avatar(first, li, size = '') {
  return html`<span class="av av-${pastelIndex(`${first} ${li}`)} ${size}" aria-hidden="true">${initials(first, li)}</span>`;
}
/** Seven dots: the weekly schedule, Sunday first. */
export function weekDots(week, cls = '') {
  const on = DOW_NAMES.slice(0, 6).filter((_, i) => (week || '------')[i] !== '-');
  const label = on.length ? `פנויה בדרך כלל בימים: ${on.join(', ')}` : 'אין שבוע קבוע';
  return html`<span class="dots ${cls}" role="img" aria-label="${label}">${DOW_LETTERS.map((l, i) => html`<span class="dot ${i < 6 && (week || '------')[i] !== '-' ? 'on' : ''}"><i></i><b>${l}</b></span>`)}</span>`;
}
export function ring(pct, { size = 120, stroke = 10, cls = '', label = '' } = {}) {
  const r = (size - stroke) / 2; const c = 2 * Math.PI * r; const p = Math.max(0, Math.min(1, pct));
  return new Raw(`<svg class="ring ${cls}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label)}"><circle class="ring-bg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/><circle class="ring-fg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${(c * p).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`);
}
export const spinner = () => new Raw('<div class="loading" role="status" aria-label="טוען"><svg class="spin" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="14" fill="none" stroke-width="4" class="ring-bg"/><circle cx="18" cy="18" r="14" fill="none" stroke-width="4" stroke-linecap="round" stroke-dasharray="30 88" class="ring-fg primary"/></svg></div>');

/** Result card. Works for guests too: it only ever shows the reduced fields. */
export function teacherCard(t, { date = '', heart = false } = {}) {
  const href = `#/p/${t.id}${date ? `?date=${date}` : ''}`;
  return html`<article class="card tcard">
    <a class="tcard-link" href="${href}" aria-label="${t.first_name} ${t.li}., ${t.role}, ${t.towns.join(', ')}">
      ${avatar(t.first_name, t.li)}
      <span class="tcard-main">
        <span class="tcard-row"><span class="tcard-name">${t.first_name} ${t.li}.</span>${t.confirmed ? html`<span class="badge-ok"><i aria-hidden="true"></i>אישרה את היום הזה</span>` : ''}</span>
        <span class="tcard-sub">${t.role} <span aria-hidden="true">•</span> ${t.towns.join(', ')}</span>
        <span class="tcard-row end"><span class="tcard-sub">${yearsText(t.years)}</span>${weekDots(t.week)}</span>
        <span class="tcard-upd">${updatedText(t.updated_at)}</span>
      </span>
    </a>
    ${heart ? html`<button class="icon-btn heart-btn on" data-act="unfav" data-id="${t.id}" aria-label="הסרה מהמועדפות">${icon('heart')}</button>` : ''}
  </article>`;
}

/**
 * Real month calendar (Sunday on the right). cell(date) → { cls, label } decides how a day looks; days outside [min, max] are disabled.
 */
export function calendar({ month, min, max, cell, selectable = false, today }) {
  const [y, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = dow(first);
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(html`<span class="cal-cell empty"></span>`);
  for (let d = 1; d <= daysIn; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    const out = date < min || date > max;
    const c = out ? { cls: 'out', label: '' } : cell(date);
    const label = `${d} ב${MONTH_NAMES[m - 1]}, יום ${DOW_NAMES[dow(date)]}${c.label ? ` – ${c.label}` : ''}`;
    const inner = html`<span class="cal-num">${d}</span>`;
    cells.push(selectable && !out && !c.disabled
      ? html`<button type="button" class="cal-cell ${c.cls} ${date === today ? 'today' : ''}" data-date="${date}" aria-label="${label}">${inner}</button>`
      : html`<span class="cal-cell ${c.cls} ${date === today ? 'today' : ''}" role="img" aria-label="${label}">${inner}</span>`);
  }
  const prev = addMonth(month, -1); const next = addMonth(month, 1);
  const canPrev = `${prev}-31` >= min; const canNext = `${next}-01` <= max;
  return html`<div class="cal" data-month="${month}">
    <div class="cal-head">
      <button type="button" class="icon-btn sm" data-cal="${prev}" aria-label="החודש הקודם" ${canPrev ? '' : new Raw('disabled')}>${icon('chevron', { size: 20, cls: 'flip' })}</button>
      <span class="cal-title" aria-live="polite">${MONTH_NAMES[m - 1]} ${y}</span>
      <button type="button" class="icon-btn sm" data-cal="${next}" aria-label="החודש הבא" ${canNext ? '' : new Raw('disabled')}>${icon('chevron', { size: 20 })}</button>
    </div>
    <div class="cal-grid cal-dow" aria-hidden="true">${DOW_LETTERS.map((l) => html`<span>${l}</span>`)}</div>
    <div class="cal-grid">${cells}</div>
  </div>`;
}
export function addMonth(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
/** How a teacher's day looks in a calendar, from her three availability layers. */
export function availabilityCell(p, date) {
  const m = matchDate(p, date, '');
  const sd = p.dates && p.dates[date];
  if (sd && sd.state === 'no') return { cls: 'no', label: 'לא פנויה' };
  if (!m) return { cls: dow(date) === 6 ? 'sat' : '', label: dow(date) === 6 ? '' : 'לא סומן' };
  return m.confirmed ? { cls: 'yes', label: `פנויה, ${PART_LABEL[m.part]} (אישרה)` } : { cls: 'weekly', label: `פנויה בדרך כלל, ${PART_LABEL[m.part]}` };
}

export function chips(name, options, selected, { single = false, color = 'primary' } = {}) {
  return html`<div class="chips" role="group" data-chips="${name}" data-single="${single ? '1' : ''}">${options.map((o) => html`<button type="button" class="chip ${color}" data-value="${o.value}" aria-pressed="${selected.includes(o.value) ? 'true' : 'false'}">${o.label}</button>`)}</div>`;
}
/** Wire chip groups inside root. onChange(name, values). */
export function bindChips(root, onChange) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('.chips .chip');
    if (!b || !root.contains(b)) return;
    const g = b.closest('.chips');
    const on = b.getAttribute('aria-pressed') === 'true';
    if (g.dataset.single) { g.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', on && !g.dataset.required ? 'false' : 'true'); } else b.setAttribute('aria-pressed', on ? 'false' : 'true');
    if (onChange) onChange(g.dataset.chips, chipValues(root, g.dataset.chips));
  });
}
export function chipValues(root, name) {
  return [...root.querySelectorAll(`[data-chips="${name}"] .chip[aria-pressed="true"]`)].map((b) => b.dataset.value);
}
export const maskOf = (vals) => vals.reduce((a, v) => a | (1 << Number(v)), 0);
export const bitsOf = (mask, n) => Array.from({ length: n }, (_, i) => i).filter((i) => mask & (1 << i)).map(String);

// ---- overlays
let toastTimer;
export function toast(text, kind = '') {
  const t = document.getElementById('toast');
  t.textContent = text; t.className = `toast show ${kind}`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = 'toast'; }, 3800);
}
/** Bottom sheet / dialog. Returns { el, close }. Esc and the backdrop close it; focus returns to where it was. */
export function openSheet(content, { title = '', modal = false, onClose } = {}) {
  const root = document.getElementById('overlay-root');
  const prevFocus = document.activeElement;
  const wrap = document.createElement('div');
  wrap.className = `overlay ${modal ? 'is-modal' : 'is-sheet'}`;
  wrap.innerHTML = html`<div class="overlay-bg" data-close></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${title}" tabindex="-1">
      ${modal ? '' : html`<span class="sheet-grip" aria-hidden="true"></span>`}
      ${title ? html`<div class="sheet-head"><h2>${title}</h2><button type="button" class="icon-btn" data-close aria-label="סגירה">${icon('close')}</button></div>` : ''}
      <div class="sheet-body">${content}</div>
    </div>`.s;
  root.appendChild(wrap);
  document.body.classList.add('no-scroll');
  const sheet = wrap.querySelector('.sheet');
  let closed = false;
  const close = (result) => {
    if (closed) return; closed = true;
    wrap.classList.add('closing');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => { wrap.remove(); if (!root.children.length) document.body.classList.remove('no-scroll'); }, 180);
    if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch { /* gone */ }
    if (onClose) onClose(result);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Tab') {
      const f = [...sheet.querySelectorAll('button:not([disabled]), a[href], input, select, textarea')].filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0]; const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } else if (!sheet.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    }
  };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  requestAnimationFrame(() => { wrap.classList.add('open'); sheet.focus(); });
  return { el: sheet, close };
}
/** Yes/No question. Resolves true/false. */
export function confirmDialog({ title, text = '', yes = 'אישור', no = 'ביטול', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const s = openSheet(html`<p class="muted-strong">${text}</p><div class="stack"><button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-yes>${yes}</button><button type="button" class="btn ghost" data-close>${no}</button></div>`, { title, modal: true, onClose: () => resolve(answer) });
    s.el.querySelector('[data-yes]').addEventListener('click', () => { answer = true; s.close(); });
  });
}
export function daysLeftText(from, to) { const n = daysBetween(from, to); return n === 0 ? 'היום' : n === 1 ? 'מחר' : `בעוד ${n} ימים`; }
export { addDays };
