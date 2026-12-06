// Pure helpers: dates, layouts, marks, .ics parsing. No DOM here, so test.mjs can run it in Node.

export const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
export const WEEKDAYS = ['M','T','W','T','F','S','S']; // Monday first

// Dates are 'YYYY-MM-DD' strings; arithmetic in UTC so DST never shifts a day.
export const iso = d => d.toISOString().slice(0, 10);
export const parse = s => new Date(s + 'T00:00:00Z');
export const addDays = (s, n) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
export const weekday = s => (parse(s).getUTCDay() + 6) % 7; // 0 = Monday
export const todayISO = () => { const d = new Date(); return iso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))); };
export const daysInYear = y => diffDays(`${y}-01-01`, `${y + 1}-01-01`);

export function yearDays(y) {
  const out = [];
  for (let s = `${y}-01-01`; s.startsWith(String(y)); s = addDays(s, 1)) out.push(s);
  return out;
}

// Grid layouts place each day at (row, col). Cells outside the year stay empty.
// wall:     the prototype, every column is two stacked weeks
// streak:   rows are weekdays, columns are weeks (habit view)
// ribbon:   rows are weeks (scrolls well on a phone)
// timeline: rows are months, columns are day-of-month (phases read as bars)
export const LAYOUTS = {
  wall:     { name: 'Wall',     note: 'Two weeks per column, like the poster' },
  streak:   { name: 'Streak',   note: 'One square per day, weeks left to right' },
  ribbon:   { name: 'Ribbon',   note: 'One week per row, easy on a phone' },
  timeline: { name: 'Timeline', note: 'One month per row, phases read as bars' },
  classic:  { name: 'Classic',  note: 'Twelve small months' },
};

export function gridCells(y, layout) {
  const first = `${y}-01-01`;
  const lead = weekday(first); // days before Jan 1 in the first week
  return yearDays(y).map((date, i) => {
    const k = i + lead;
    const m = Number(date.slice(5, 7)) - 1, dom = Number(date.slice(8));
    switch (layout) {
      case 'wall':     return { date, row: k % 14, col: Math.floor(k / 14) };
      case 'streak':   return { date, row: k % 7, col: Math.floor(k / 7) };
      case 'ribbon':   return { date, row: Math.floor(k / 7), col: k % 7 };
      case 'timeline': return { date, row: m, col: dom - 1 };
      default: throw new Error('no grid for ' + layout);
    }
  });
}

// Which sides of each cell need a month outline: a neighbour in another month or outside the year.
export function monthEdges(cells) {
  const at = new Map(cells.map(c => [c.row + ',' + c.col, c.date.slice(0, 7)]));
  return cells.map(c => {
    // 0 same month, 1 another month, 2 outside the year (outer edge, drawn thicker)
    const mo = c.date.slice(0, 7), diff = (r, k) => { const n = at.get(r + ',' + k); return n === undefined ? 2 : n === mo ? 0 : 1; };
    return { t: diff(c.row - 1, c.col), b: diff(c.row + 1, c.col), l: diff(c.row, c.col - 1), r: diff(c.row, c.col + 1) };
  });
}

// Classic layout: one 7-column grid per month.
export function monthGrid(y, m) {
  const first = `${y}-${String(m + 1).padStart(2, '0')}-01`;
  const out = Array(weekday(first)).fill(null);
  for (let s = first; s.slice(5, 7) === first.slice(5, 7); s = addDays(s, 1)) out.push(s);
  return out;
}

// A mark covers start..end (inclusive). Yearly marks repeat on the same month-day every year.
export function marksForYear(marks, y) {
  const out = [];
  for (const mk of marks) {
    if (mk.repeat === 'yearly') {
      const len = diffDays(mk.start, mk.end || mk.start);
      const start = `${y}${mk.start.slice(4)}`;
      if (start.slice(5) === '02-29' && daysInYear(y) === 365) continue;
      out.push({ ...mk, start, end: addDays(start, len) });
    } else if (mk.start.slice(0, 4) <= String(y) && (mk.end || mk.start).slice(0, 4) >= String(y)) {
      out.push({ ...mk, end: mk.end || mk.start });
    }
  }
  return out;
}

// date -> marks on that day, in category order then start order.
export function dayIndex(marks, y, catOrder = []) {
  const idx = new Map();
  const rank = id => { const i = catOrder.indexOf(id); return i < 0 ? 1e9 : i; };
  const sorted = marksForYear(marks, y).sort((a, b) => rank(a.cat) - rank(b.cat) || a.start.localeCompare(b.start));
  for (const mk of sorted) {
    let s = mk.start < `${y}-01-01` ? `${y}-01-01` : mk.start;
    const end = mk.end > `${y}-12-31` ? `${y}-12-31` : mk.end;
    for (; s <= end; s = addDays(s, 1)) (idx.get(s) || idx.set(s, []).get(s)).push(mk);
  }
  return idx;
}

// Minimal .ics reader: VEVENT with DTSTART, DTEND, SUMMARY and yearly RRULE.
export function parseICS(text) {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/); // unfold continuation lines
  const events = [];
  let ev = null;
  const toDate = v => { const m = v.match(/(\d{4})(\d{2})(\d{2})/); return m && `${m[1]}-${m[2]}-${m[3]}`; };
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') ev = {};
    else if (line === 'END:VEVENT') { if (ev?.start) events.push(ev); ev = null; }
    else if (ev) {
      const i = line.indexOf(':'); if (i < 0) continue;
      const key = line.slice(0, i), val = line.slice(i + 1);
      const name = key.split(';')[0];
      if (name === 'DTSTART') { ev.start = toDate(val); ev.allDay = key.includes('VALUE=DATE') || val.length === 8; }
      else if (name === 'DTEND') ev.endRaw = toDate(val);
      else if (name === 'SUMMARY') ev.label = val.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/g, ' ').trim();
      else if (name === 'RRULE' && /FREQ=YEARLY/.test(val)) ev.repeat = 'yearly';
    }
  }
  return events.map(e => {
    // All-day DTEND is exclusive; timed events end on their own day.
    let end = e.endRaw && e.endRaw > e.start ? (e.allDay ? addDays(e.endRaw, -1) : e.endRaw) : e.start;
    return { start: e.start, end, label: e.label || 'Event', repeat: e.repeat || 'none' };
  });
}

export const uid = () => Math.random().toString(36).slice(2, 10);

// "Smart presets": read plain-English notes about the year into dated landmarks, no AI needed.
// Understands "14 May", "May 14th", "March to June", "in July", birthdays and "3 times a week" habits.
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const monthNum = s => ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(s.slice(0, 3).toLowerCase()) + 1;
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const lastDay = (y, m) => addDays(ymd(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1), -1);

export function parseNotes(text, y) {
  const out = { marks: [], habits: [] };
  const clauses = (text || '').split(/[.;\n]+|,\s*/).map(s => s.trim()).filter(Boolean);
  for (let raw of clauses) {
    const clause = raw.includes(':') ? raw.split(':').pop().trim() : raw;
    let m, start, end, rest = clause;
    const take = re => { const hit = rest.match(re); if (hit) rest = rest.replace(hit[0], ' '); return hit; };
    if ((m = take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b`, 'i')))) start = ymd(y, monthNum(m[2]), +m[1]);
    else if ((m = take(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i')))) start = ymd(y, monthNum(m[1]), +m[2]);
    if (start) end = start;
    else if ((m = take(new RegExp(`\\b${MONTH_RE}\\s*(?:to|until|till|through|thru|and|-|–)\\s*${MONTH_RE}\\b`, 'i')))) {
      start = ymd(y, monthNum(m[1]), 1); end = lastDay(y, monthNum(m[2]));
    } else if ((m = take(new RegExp(`\\b${MONTH_RE}\\b`, 'i')))) { start = ymd(y, monthNum(m[1]), 1); end = lastDay(y, monthNum(m[1])); }

    const label = rest.replace(/\b(in|from|on|during|starts?|starting|the|of|by|until|is|are|at)\b/gi, ' ')
      .replace(/\s+/g, ' ').trim().replace(/^./, c => c.toUpperCase()).slice(0, 24);
    if (start && end >= start && !isNaN(parse(start))) {
      const kind = /birthday|bday|anniversary/i.test(clause) ? 'yearly' : start === end ? 'day' : 'range';
      out.marks.push({ kind, label: label || (kind === 'range' ? 'Phase' : 'Milestone'), start, end });
    } else if (/(times? (a|per) (week|day|month)|every ?day|daily|weekly|each (day|week))/i.test(clause)) {
      const name = clause.replace(/\b(\w+|once|twice) times?.*$|\b(once|twice|every|daily|weekly|each).*$/i, '').trim();
      if (name) out.habits.push(name.replace(/^./, c => c.toUpperCase()).slice(0, 24));
    }
  }
  return out;
}
