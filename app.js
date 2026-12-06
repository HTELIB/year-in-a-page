import { MONTHS, WEEKDAYS, LAYOUTS, gridCells, monthEdges, monthGrid, dayIndex, marksForYear, parseICS, addDays, diffDays, weekday, todayISO, daysInYear, parse, uid } from './lib.js';
import { fetchCountries, fetchHolidays, presetFor, USES, FIREBASE_CONFIG, cloudWatchUser, cloudSignIn, cloudSignOut, cloudWatch, cloudPush } from './services.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- State ----------
const PALETTE = ['#2F6FDB', '#1F9D55', '#E07A1F', '#D23A2F', '#7A5AF8', '#E0457B', '#0E9AA7', '#B8860B', '#5B6770', '#111111'];
const STYLE_NAMES = { fill: 'Fill the day', text: 'Colour the number', shade: 'Shade with lines', ring: 'Outline', dot: 'Small dot' };
// data is cached in this browser and, when signed in, kept in Firestore.
const STORE = 'yiap-data';
const thisYear = Number(todayISO().slice(0, 4));
const fresh = () => ({
  v: 1, updatedAt: 0, year: thisYear, layout: 'wall', tagline: 'Every day the same size.',
  categories: [], marks: [], country: '', setupDone: false,
});
// Imported files and stored copies are checked before use: these values end up in HTML attributes.
const COLOR = /^#[0-9a-f]{6}$/i, ID = /^[a-z0-9]{1,20}$/i, DATE = /^\d{4}-\d{2}-\d{2}$/;
function clean(d) {
  const base = { ...fresh(), ...d };
  const categories = (Array.isArray(d.categories) ? d.categories : []).filter(c => c && ID.test(c.id)).map(c => ({
    id: c.id, name: String(c.name || 'Category').slice(0, 30), hidden: !!c.hidden,
    color: COLOR.test(c.color) ? c.color : '#5B6770', style: Object.hasOwn(STYLE_NAMES, c.style) ? c.style : 'fill',
  }));
  const ids = new Set(categories.map(c => c.id));
  const marks = (Array.isArray(d.marks) ? d.marks : []).filter(m => m && ID.test(m.id) && ids.has(m.cat) && DATE.test(m.start) && (!m.end || DATE.test(m.end))).map(m => {
    const out = { ...m, label: String(m.label || '').slice(0, 60) };
    if (m.amount == null || !Number.isFinite(Number(m.amount))) delete out.amount; else out.amount = Number(m.amount);
    return out;
  });
  return {
    ...base, categories, marks,
    year: Number.isInteger(base.year) && base.year > 1900 && base.year < 3000 ? base.year : thisYear,
    layout: Object.hasOwn(LAYOUTS, base.layout) ? base.layout : 'wall',
    country: /^[A-Z]{2}$/.test(base.country) ? base.country : '',
    tagline: String(base.tagline ?? ''),
  };
}
let data;
try { data = clean(JSON.parse(localStorage.getItem(STORE) || '{}')); } catch { data = fresh(); }
let brush = null; // category id being painted

function save({ render: r = true, sync = true } = {}) {
  data.updatedAt = Date.now();
  localStorage.setItem(STORE, JSON.stringify(data));
  if (r) render();
  if (sync) queuePush();
}
const cat = id => data.categories.find(c => c.id === id);

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}


function addCategory({ name, color, style }) {
  const existing = data.categories.find(c => c.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing;
  const c = { id: uid(), name, color: color || PALETTE[data.categories.length % PALETTE.length], style: style || 'fill', hidden: false };
  data.categories.push(c);
  return c;
}

// ---------- Rendering ----------
function render() {
  const y = data.year;
  document.title = `${y} · Year in a page`;
  $('year').textContent = y;
  $('barYear').textContent = y;
  if (document.activeElement !== $('tagline')) $('tagline').textContent = data.tagline;
  $('layouts').innerHTML = Object.entries(LAYOUTS).map(([id, l]) =>
    `<button role="radio" aria-checked="${data.layout === id}" data-layout="${id}" title="${l.note}">${l.name}</button>`).join('');
  renderCalendar();
  renderLegend();
  renderProgress();
  renderUpcoming();
}

function decorate(date, marks) {
  // Returns { style, sub, dots, title } for one day.
  const vars = {}, dots = [], labels = [];
  for (const m of marks) {
    const c = cat(m.cat); if (!c) continue;
    if (m.label) labels.push(m.label);
    const key = '--' + c.style;
    if (c.style === 'dot' || vars[key]) dots.push(c.color); else vars[key] = c.color;
  }
  const starting = marks.find(m => m.label && (m.start === date || date.endsWith('-01-01')));
  return {
    style: Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';'),
    sub: starting?.label,
    dots: dots.slice(0, 4),
    title: labels.join(', '),
  };
}

function dayButton(date, marks, extraClass = '', extraStyle = '') {
  const dec = decorate(date, marks);
  const today = todayISO();
  const dom = Number(date.slice(8));
  const sub = dec.sub ?? (dom === 1 && data.layout !== 'classic' ? MONTHS[Number(date.slice(5, 7)) - 1] : '');
  const cls = ['d', extraClass, weekday(date) === 6 && 'sun', date === today && 'today', date < today && 'past', dom === 1 && 'first'].filter(Boolean).join(' ');
  const label = parse(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) + (dec.title ? ': ' + dec.title : '');
  return `<button class="${cls}" data-date="${date}" style="${extraStyle};${dec.style}" aria-label="${esc(label)}" title="${esc(dec.title)}">` +
    `<span class="n">${dom}</span>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}` +
    (dec.dots.length ? `<span class="dots">${dec.dots.map(c => `<i style="--c:${c}"></i>`).join('')}</span>` : '') + `</button>`;
}

function renderCalendar() {
  const y = data.year, L = data.layout;
  const visible = data.marks.filter(m => !cat(m.cat)?.hidden);
  const idx = dayIndex(visible, y, data.categories.map(c => c.id));
  const cal = $('cal');

  if (L === 'classic') {
    cal.className = 'classic';
    cal.innerHTML = MONTHS.map((name, m) => `<section><h3>${name}</h3><div class="mgrid">` +
      WEEKDAYS.map((w, i) => `<span class="wd${i === 6 ? ' sun' : ''}">${w}</span>`).join('') +
      monthGrid(y, m).map(d => d ? dayButton(d, idx.get(d) || []) : '<span></span>').join('') + `</div></section>`).join('');
    return;
  }

  const cells = gridCells(y, L);
  const edges = L === 'wall' || L === 'ribbon' ? monthEdges(cells) : null;
  const cols = Math.max(...cells.map(c => c.col)) + 1;
  cal.className = `grid layout-${L}${brush ? ' painting' : ''}`;
  cal.style.setProperty('--cols', cols);
  let html = '';
  const at = (r, c) => `grid-row:${r};grid-column:${c}`;

  // Labels around the grid
  if (L === 'wall' || L === 'streak') {
    const rows = L === 'wall' ? 14 : 7;
    for (let r = 0; r < rows; r++) html += `<span class="wd${r % 7 === 6 ? ' sun' : ''}" style="${at(r + 2, 1)}">${WEEKDAYS[r % 7]}</span>`;
    let lastCol = -1;
    for (let m = 0; m < 12; m++) {
      const first = cells.find(c => c.date.slice(5, 7) === String(m + 1).padStart(2, '0'));
      const col = Math.max(first.col, lastCol + (L === 'wall' ? 1 : 2)); // avoid overlapping names
      lastCol = col;
      html += `<span class="lbl" style="${at(1, col + 2)};grid-column-end:span ${L === 'wall' ? 2 : 4}">${L === 'streak' ? MONTHS[m].slice(0, 3) : MONTHS[m]}</span>`;
    }
  }
  if (L === 'ribbon') {
    for (let r = 0; r < 7; r++) html += `<span class="wd${r === 6 ? ' sun' : ''}" style="${at(1, r + 2)}">${WEEKDAYS[r]}</span>`;
    for (let m = 0; m < 12; m++) {
      const first = cells.find(c => c.date.slice(5, 7) === String(m + 1).padStart(2, '0'));
      html += `<span class="lbl" style="${at(first.row + 2, 1)}" data-short="${MONTHS[m].slice(0, 3)}"><span>${MONTHS[m]}</span></span>`;
    }
  }
  if (L === 'timeline') {
    for (let m = 0; m < 12; m++) html += `<span class="lbl" style="${at(m + 2, 1)}">${MONTHS[m]}</span>`;
    for (let c = 0; c < 31; c++) html += `<span class="wd" style="${at(1, c + 2)};color:var(--muted);font-size:11px">${c + 1}</span>`;
  }

  cells.forEach((c, i) => {
    let shadow = 'inset -1px -1px 0 var(--hair)';
    if (edges) {
      const e = edges[i], w = v => v === 2 ? 2 : 1;
      const s = [];
      if (e.t) s.push(`inset 0 ${w(e.t)}px 0 var(--ink)`);
      if (e.b) s.push(`inset 0 -${w(e.b)}px 0 var(--ink)`);
      if (e.l) s.push(`inset ${w(e.l)}px 0 0 var(--ink)`);
      if (e.r) s.push(`inset -${w(e.r)}px 0 0 var(--ink)`);
      shadow = [...s, shadow].join(',');
    }
    html += dayButton(c.date, idx.get(c.date) || [], '', `${at(c.row + 2, c.col + 2)};box-shadow:${L === 'streak' ? '' : shadow}`);
  });
  cal.innerHTML = html;
}

function renderLegend() {
  const y = data.year;
  const inYear = marksForYear(data.marks, y);
  $('legend').innerHTML = data.categories.map(c => {
    const ms = inYear.filter(m => m.cat === c.id);
    const days = ms.reduce((n, m) => n + diffDays(m.start, m.end) + 1, 0);
    const sum = ms.reduce((n, m) => n + (Number(m.amount) || 0), 0);
    const count = sum ? sum.toLocaleString(undefined, { maximumFractionDigits: 2 }) : days ? `${days} day${days > 1 ? 's' : ''}` : '';
    return `<span class="chip${brush === c.id ? ' armed' : ''}${c.hidden ? ' off' : ''}">` +
      `<button data-brush="${c.id}" aria-pressed="${brush === c.id}" title="Paint days with ${esc(c.name)}"><span class="sw ${c.style}" style="--c:${c.color}">${c.style === 'text' ? '12' : ''}</span>${esc(c.name)}${count ? ` <span class="count">${count}</span>` : ''}</button>` +
      `<button class="edit" data-edit="${c.id}" aria-label="Edit ${esc(c.name)}">Edit</button></span>`;
  }).join('') + `<button class="btn ink" id="newCat">New category</button>`;
  const b = cat(brush);
  $('hint').textContent = b ? `Painting with ${b.name}. Click a day to mark or unmark it, or drag across days for a range. Press Esc to stop.`
    : data.categories.length ? 'Pick a category to paint days with it, or click any day to add a landmark.' : 'Make a category, like a project phase or birthdays, then paint days with it.';
}

function renderProgress() {
  const y = data.year, total = daysInYear(y), t = todayISO();
  const done = t < `${y}-01-01` ? 0 : t > `${y}-12-31` ? total : diffDays(`${y}-01-01`, t) + 1;
  const segs = 52;
  $('progress').innerHTML = Array.from({ length: segs }, (_, i) => {
    const a = (i / segs) * total, b = ((i + 1) / segs) * total;
    return `<i class="${done >= b ? 'on' : done > a ? 'now' : ''}"></i>`;
  }).join('');
  $('progressText').textContent = done === 0 ? `${total} days ahead` : done === total ? `${total} days, all done` : `Day ${done} of ${total}, ${total - done} to go`;
}

function renderUpcoming() {
  const t = todayISO(), y = Number(t.slice(0, 4));
  const list = [...marksForYear(data.marks, y), ...marksForYear(data.marks, y + 1)]
    .filter(m => m.start >= t && cat(m.cat))
    .sort((a, b) => a.start.localeCompare(b.start)).slice(0, 6);
  $('upcoming').innerHTML = list.length ? list.map(m => {
    const c = cat(m.cat);
    const d = parse(m.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return `<li><time datetime="${m.start}">${d}</time><span class="sw ${c.style}" style="--c:${c.color}"></span>${esc(m.label || c.name)}</li>`;
  }).join('') : '<li class="note">Nothing coming up yet.</li>';
}

// ---------- Painting days ----------
let drag = null;
const dateAt = (x, y) => document.elementFromPoint(x, y)?.closest('.d')?.dataset.date;

function markPending(a, b) {
  const [s, e] = a < b ? [a, b] : [b, a];
  for (const el of $('cal').querySelectorAll('.d')) el.classList.toggle('pending', el.dataset.date >= s && el.dataset.date <= e);
}

$('cal').addEventListener('pointerdown', e => {
  const d = e.target.closest('.d'); if (!d || !brush || e.button > 0) return;
  e.preventDefault();
  drag = { start: d.dataset.date, end: d.dataset.date };
  $('cal').style.setProperty('--brush', cat(brush).color);
  markPending(drag.start, drag.end);
});
window.addEventListener('pointermove', e => {
  if (!drag) return;
  const d = dateAt(e.clientX, e.clientY);
  if (d && d !== drag.end) { drag.end = d; markPending(drag.start, drag.end); }
});
window.addEventListener('pointerup', () => {
  if (!drag) return;
  const [s, e] = drag.start < drag.end ? [drag.start, drag.end] : [drag.end, drag.start];
  drag = null;
  if (s === e) {
    // Single click toggles a one-day mark of this category.
    const i = data.marks.findIndex(m => m.cat === brush && m.start === s && (m.end || m.start) === s && m.repeat !== 'yearly');
    if (i >= 0) data.marks.splice(i, 1); else data.marks.push({ id: uid(), cat: brush, start: s, end: s, label: '', repeat: 'none' });
    save();
  } else {
    const m = { id: uid(), cat: brush, start: s, end: e, label: '', repeat: 'none' };
    data.marks.push(m);
    save();
    openDay(s, m.id); // name the new range
  }
});
$('cal').addEventListener('click', e => {
  const d = e.target.closest('.d');
  if (d && !brush) openDay(d.dataset.date);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && brush && !document.querySelector('dialog[open]')) { brush = null; render(); }
});

// ---------- Day dialog ----------
let dayDate = null;
function openDay(date, focusId) {
  dayDate = date;
  renderDay(focusId);
  if (!$('dayDlg').open) $('dayDlg').showModal();
}
function renderDay(focusId) {
  const date = dayDate, y = Number(date.slice(0, 4));
  $('dayTitle').textContent = parse(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const on = (dayIndex(data.marks, y).get(date) || []);
  const opts = sel => data.categories.map(c => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
  $('dayMarks').innerHTML = on.length ? on.map(m => {
    const orig = data.marks.find(x => x.id === m.id);
    return `<li data-id="${m.id}">
      <label class="full">Label<input type="text" data-f="label" value="${esc(orig.label || '')}" placeholder="${esc(cat(orig.cat)?.name || '')}" maxlength="40"></label>
      <label>Category<select data-f="cat">${opts(orig.cat)}</select></label>
      <label>Amount<input type="number" step="any" data-f="amount" value="${orig.amount ?? ''}" placeholder="Optional"></label>
      <label>From<input type="date" data-f="start" value="${orig.start}"></label>
      <label>To<input type="date" data-f="end" value="${orig.end || orig.start}"></label>
      <label class="check"><input type="checkbox" data-f="repeat"${orig.repeat === 'yearly' ? ' checked' : ''}> Every year</label>
      <span class="row end" style="margin:0"><button type="button" class="btn ink danger" data-del="${m.id}">Remove</button></span>
    </li>`;
  }).join('') : '<li class="empty">No landmarks on this day.</li>';
  $('dayNewCat').innerHTML = opts(brush) || '<option value="">Make a category first</option>';
  $('dayAdd').disabled = !data.categories.length;
  if (focusId) $('dayMarks').querySelector(`[data-id="${focusId}"] [data-f=label]`)?.focus();
}
$('dayMarks').addEventListener('change', e => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  const m = data.marks.find(x => x.id === li.dataset.id), f = e.target.dataset.f;
  if (f === 'repeat') m.repeat = e.target.checked ? 'yearly' : 'none';
  else if (f === 'amount') { if (e.target.value === '') delete m.amount; else m.amount = Number(e.target.value); }
  else if (f === 'start' || f === 'end') {
    if (!e.target.value) return;
    m[f] = e.target.value;
    if (m.end < m.start) [m.start, m.end] = [m.end, m.start];
  } else m[f] = e.target.value.trim();
  save();
  if (f === 'start' || f === 'end' || f === 'cat') renderDay();
});
$('dayMarks').addEventListener('click', e => {
  const id = e.target.dataset.del; if (!id) return;
  data.marks = data.marks.filter(m => m.id !== id);
  save(); renderDay();
});
$('dayAdd').addEventListener('click', () => {
  const c = $('dayNewCat').value; if (!c) return;
  const m = { id: uid(), cat: c, start: dayDate, end: dayDate, label: '', repeat: 'none' };
  data.marks.push(m); save(); renderDay(m.id);
});

// ---------- Category dialog ----------
let editing = null;
function openCat(id) {
  editing = id ? cat(id) : { id: null, name: '', color: PALETTE[data.categories.length % PALETTE.length], style: 'fill', hidden: false };
  $('catTitle').textContent = id ? 'Edit category' : 'New category';
  $('catName').value = editing.name;
  $('catColor').value = editing.color;
  $('catHidden').checked = editing.hidden;
  $('catDelete').hidden = !id;
  drawCatPicker(editing.color, editing.style);
  $('catDlg').showModal();
}
function drawCatPicker(color, style) {
  $('catSwatches').innerHTML = PALETTE.map(c => `<button type="button" style="--c:${c}" data-c="${c}" aria-label="Colour ${c}" aria-pressed="${c.toLowerCase() === color.toLowerCase()}"></button>`).join('');
  $('catStyles').innerHTML = Object.entries(STYLE_NAMES).map(([k, n]) =>
    `<label><input type="radio" name="catStyle" value="${k}"${k === style ? ' checked' : ''}><span class="sw ${k}" style="--c:${color}">${k === 'text' ? '12' : ''}</span>${n}</label>`).join('');
}
const pickerStyle = () => document.querySelector('input[name=catStyle]:checked')?.value || 'fill';
$('catSwatches').addEventListener('click', e => { const c = e.target.dataset.c; if (c) { $('catColor').value = c; drawCatPicker(c, pickerStyle()); } });
$('catColor').addEventListener('input', e => drawCatPicker(e.target.value, pickerStyle()));
$('catCancel').addEventListener('click', () => $('catDlg').close());
$('catForm').addEventListener('submit', e => {
  const name = $('catName').value.trim(); if (!name) { e.preventDefault(); return; }
  const v = { name, color: $('catColor').value, style: pickerStyle(), hidden: $('catHidden').checked };
  if (editing.id) Object.assign(editing, v); else { const c = addCategory(v); Object.assign(c, v); brush = c.id; }
  save();
});
$('catDelete').addEventListener('click', () => {
  const n = data.marks.filter(m => m.cat === editing.id).length;
  if (n && !confirm(`Delete "${editing.name}" and its ${n} landmark${n > 1 ? 's' : ''}? This can't be undone.`)) return;
  data.categories = data.categories.filter(c => c.id !== editing.id);
  data.marks = data.marks.filter(m => m.cat !== editing.id);
  if (brush === editing.id) brush = null;
  if (data.country && editing.name === 'Public holidays') data.country = '';
  $('catDlg').close(); save();
});

$('legend').addEventListener('click', e => {
  const b = e.target.closest('[data-brush]'), ed = e.target.closest('[data-edit]');
  if (b) { brush = brush === b.dataset.brush ? null : b.dataset.brush; render(); }
  else if (ed) openCat(ed.dataset.edit);
  else if (e.target.id === 'newCat') openCat(null);
});

// ---------- Toolbar ----------
$('layouts').addEventListener('click', e => { const l = e.target.dataset.layout; if (l) { data.layout = l; save(); } });
$('prevYear').addEventListener('click', () => { data.year--; save(); ensureHolidays(); });
$('nextYear').addEventListener('click', () => { data.year++; save(); ensureHolidays(); });
$('print').addEventListener('click', () => window.print());
$('tagline').addEventListener('blur', e => { const t = e.target.textContent.trim(); if (t !== data.tagline) { data.tagline = t; save({ render: false }); } });
$('tagline').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
function setPanel(open) {
  $('panel').hidden = !open;
  $('openPanel').setAttribute('aria-expanded', open);
  if (open) $('closePanel').focus();
}
$('openPanel').addEventListener('click', () => setPanel($('panel').hidden));
$('closePanel').addEventListener('click', () => { setPanel(false); $('openPanel').focus(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('panel').hidden && !document.querySelector('dialog[open]')) setPanel(false); });

// ---------- Holidays ----------
let countries = [];
async function loadCountries() {
  try {
    countries = await fetchCountries();
    const opts = '<option value="">None</option>' + countries.map(c => `<option value="${c.countryCode}">${esc(c.name)}</option>`).join('');
    $('country').innerHTML = opts; $('wizCountry').innerHTML = opts;
    $('country').value = data.country || '';
    const guess = (navigator.language.split('-')[1] || '').toUpperCase();
    $('wizCountry').value = data.country || (countries.some(c => c.countryCode === guess) ? guess : '');
  } catch { $('holidayStatus').textContent = 'The holiday service is unreachable right now.'; }
}
async function addHolidays(year, country) {
  const c = addCategory({ name: 'Public holidays', color: '#D23A2F', style: 'text' });
  const list = await fetchHolidays(year, country);
  data.marks = data.marks.filter(m => !(m.source === 'holiday' && m.start.startsWith(String(year))));
  data.marks.push(...list.map(h => ({ id: uid(), cat: c.id, ...h, repeat: 'none', source: 'holiday' })));
  save();
  return list.length;
}
async function ensureHolidays() {
  if (!data.country || data.marks.some(m => m.source === 'holiday' && m.start.startsWith(String(data.year)))) return;
  try { await addHolidays(data.year, data.country); } catch (e) { toast(e.message); }
}
$('country').addEventListener('change', async e => {
  const code = e.target.value;
  data.marks = data.marks.filter(m => m.source !== 'holiday');
  data.country = code; save();
  if (!code) { $('holidayStatus').textContent = 'Holidays removed.'; return; }
  $('holidayStatus').innerHTML = '<span class="spinner"></span>Adding holidays…';
  try { const n = await addHolidays(data.year, code); $('holidayStatus').textContent = `Added ${n} holidays for ${data.year}. Other years are added when you open them.`; }
  catch (err) { $('holidayStatus').textContent = err.message; }
});

// ---------- .ics import ----------
$('icsFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  const events = parseICS(await f.text());
  if (!events.length) { $('icsStatus').textContent = 'No events found in that file.'; return; }
  const c = addCategory({ name: f.name.replace(/\.ics$/i, '').slice(0, 30) || 'Calendar', style: 'dot' });
  const seen = new Set(data.marks.map(m => m.start + '|' + m.label));
  const newEvents = events.filter(ev => !seen.has(ev.start + '|' + ev.label));
  data.marks.push(...newEvents.map(ev => ({ id: uid(), cat: c.id, ...ev, source: 'ics' })));
  save();
  $('icsStatus').textContent = `Imported ${newEvents.length} event${newEvents.length === 1 ? '' : 's'} into "${c.name}"${events.length > newEvents.length ? `, skipped ${events.length - newEvents.length} already here` : ''}.`;
  e.target.value = '';
});

// ---------- Data export / import ----------
$('exportData').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = `year-in-a-page-${todayISO()}.json`; a.click();
  URL.revokeObjectURL(a.href);
});
$('importData').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.categories) || !Array.isArray(d.marks)) throw new Error();
    if (!confirm('Replace everything on this calendar with the file?')) return;
    data = { ...clean(d), owner: data.owner }; brush = null; save(); toast('Imported');
  } catch { toast("That file isn't a Year in a page export."); }
  e.target.value = '';
});
$('eraseData').addEventListener('click', () => {
  if (!confirm('Erase every category and landmark on this device? This can\'t be undone. If you\'re signed in, your account copy is erased too.')) return;
  data = { ...fresh(), setupDone: true, owner: data.owner }; brush = null; save(); toast('Erased');
});

// ---------- Setup wizard ----------
$('wizUses').innerHTML = USES.map(([k, n]) => `<label><input type="checkbox" value="${k}">${n}</label>`).join('');
let suggestion = null;
function openWizard() {
  $('wizAsk').hidden = false; $('wizResult').hidden = true;
  $('wizard').showModal();
}
$('openWizard').addEventListener('click', openWizard);
$('wizSkip').addEventListener('click', () => { data.setupDone = true; save(); $('wizard').close(); });
$('wizBack').addEventListener('click', () => { $('wizAsk').hidden = false; $('wizResult').hidden = true; });
$('wizGo').addEventListener('click', () => {
  suggestion = presetFor({
    uses: [...$('wizUses').querySelectorAll('input:checked')].map(i => i.value),
    about: $('wizAbout').value.trim(), year: data.year,
  });
  showSuggestion();
});
function showSuggestion() {
  const s = suggestion;
  const box = (name, value, label, checked = true) => `<li><label><input type="checkbox" name="${name}" value="${esc(value)}"${checked ? ' checked' : ''}>${label}</label></li>`;
  const catColor = n => s.categories.find(c => c.name === n);
  $('wizSource').textContent = "Untick anything you don't want. You can change all of it later.";
  $('wizPicks').innerHTML =
    `<h3>Look</h3><ul>${box('tagline', s.tagline, `Headline: "${esc(s.tagline)}"`)}${box('layout', s.layout, `Layout: ${LAYOUTS[s.layout].name}, ${LAYOUTS[s.layout].note.toLowerCase()}`)}</ul>` +
    `<h3>Categories</h3><ul>${s.categories.map((c, i) => box('cat', i, `<span class="sw ${c.style}" style="--c:${c.color}">${c.style === 'text' ? '12' : ''}</span>${esc(c.name)} <span class="muted">${STYLE_NAMES[c.style].toLowerCase()}</span>`)).join('')}</ul>` +
    (s.marks.length ? `<h3>Landmarks</h3><ul>${s.marks.map((m, i) => { const c = catColor(m.category); return box('mark', i, `<span class="sw ${c.style}" style="--c:${c.color}">${c.style === 'text' ? '12' : ''}</span>${esc(m.label)} <span class="muted">${m.start}${m.end !== m.start ? ' to ' + m.end : ''}${m.repeat === 'yearly' ? ', every year' : ''}</span>`); }).join('')}</ul>` : '') +
    ($('wizCountry').value ? `<h3>Holidays</h3><ul>${box('holidays', $('wizCountry').value, `Public holidays for ${esc($('wizCountry').selectedOptions[0].text)}`)}</ul>` : '') +
    (s.tips.length ? `<h3>Tips</h3><ul class="tips">${s.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '');
  $('wizAsk').hidden = true; $('wizResult').hidden = false;
}
$('wizApply').addEventListener('click', async () => {
  const s = suggestion, picked = n => [...$('wizPicks').querySelectorAll(`input[name=${n}]:checked`)].map(i => i.value);
  if (picked('tagline').length) data.tagline = s.tagline;
  if (picked('layout').length) data.layout = s.layout;
  const ids = {};
  for (const i of picked('cat')) { const c = s.categories[i]; ids[c.name] = addCategory(c).id; }
  for (const i of picked('mark')) {
    const m = s.marks[i];
    const id = ids[m.category] || addCategory(s.categories.find(c => c.name === m.category)).id;
    data.marks.push({ id: uid(), cat: id, start: m.start, end: m.end, label: m.label, repeat: m.repeat });
  }
  data.setupDone = true;
  const country = picked('holidays')[0];
  save();
  $('wizard').close();
  if (country) { data.country = country; $('country').value = country; try { await addHolidays(data.year, country); } catch (e) { toast(e.message); } }
  toast('Your calendar is set up. Click a category to paint days with it.');
});

// ---------- Cloud sync ----------
let user = null, unwatch = null, pushTimer = null;
function queuePush() {
  if (!user) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushNow, 1500);
}
async function pushNow() {
  if (!user) return;
  try { await cloudPush(user.uid, data); syncMsg(`Saved to your account at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`); return true; }
  catch (e) { syncMsg(`Couldn't save to your account: ${e.message}`); return false; }
}
// ponytail: last write wins by updatedAt; per-mark merge if two devices edit at once becomes a problem.
function onRemote(remote) {
  const take = () => {
    data = clean(remote); brush = null;
    localStorage.setItem(STORE, JSON.stringify(data));
    render();
    if (data.setupDone && $('wizard').open) $('wizard').close();
    syncMsg('Up to date with your account.');
  };
  // First sign-in on this browser: the local calendar wasn't made in this account.
  if (data.owner !== user.uid) {
    const keepLocal = data.categories.length && (!remote || confirm(
      'Use the calendar saved in your account?\n\nCancel keeps the calendar in this browser and saves it to your account instead.') === false);
    if (remote && !keepLocal) return take();
    data.owner = user.uid; save({ sync: false }); return pushNow();
  }
  if (remote && remote.updatedAt > data.updatedAt) take();
  else if (!remote || remote.updatedAt < data.updatedAt) pushNow();
}
function syncMsg(t) { $('syncStatus').textContent = t; }
function accountUi() {
  $('signIn').hidden = !!user; $('signOut').hidden = !user;
  $('cloudNote').textContent = user
    ? `Signed in as ${user.email}. Your calendar is saved to your account and shows up on every device you sign in on.`
    : 'Sign in with Google to keep your calendar in the cloud and see it on every device. Without signing in, it stays in this browser only.';
}
async function startCloud() {
  if (!FIREBASE_CONFIG) { $('cloudNote').textContent = 'Cloud sign-in isn\'t set up yet. Your calendar is saved in this browser.'; return; }
  try {
    await cloudWatchUser(async u => {
      if (unwatch) { unwatch(); unwatch = null; }
      user = u; accountUi();
      if (u) unwatch = await cloudWatch(u.uid, onRemote, e => syncMsg(`Couldn't reach your account: ${e.message}`));
    });
  } catch { syncMsg('Couldn\'t load sign-in. Check your connection and reload.'); }
}
$('signIn').addEventListener('click', async () => {
  syncMsg('Signing in…');
  try { await cloudSignIn(); syncMsg(''); }
  catch (e) {
    syncMsg(e.code === 'auth/popup-closed-by-user' ? '' :
      e.code === 'auth/popup-blocked' ? 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.' :
      `Sign-in didn't work (${e.code || e.message}). On iPhone, open the site in Safari rather than from the home screen.`);
  }
});
$('signOut').addEventListener('click', async () => {
  clearTimeout(pushTimer);
  if (!await pushNow() && !confirm("Your latest changes didn't reach your account. Sign out anyway? They'll be lost on this device.")) return;
  try { await cloudSignOut(); } catch (e) { syncMsg(`Couldn't sign out: ${e.message}`); return; }
  // Signed out = this browser forgets the calendar; it's safe in the account.
  data = fresh(); brush = null; localStorage.removeItem(STORE); render();
  syncMsg('Signed out. Your calendar is saved in your account.');
});

// ---------- Start ----------
render();
startCloud();
loadCountries();
ensureHolidays();
if (!data.setupDone) openWizard();
