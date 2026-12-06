// Public holidays, smart presets, GitHub Gist sync.
import { parseNotes } from './lib.js';

// ---------- Public holidays (Nager.Date, free, no key) ----------
const NAGER = 'https://date.nager.at/api/v3';
export async function fetchCountries() {
  const r = await fetch(`${NAGER}/AvailableCountries`);
  if (!r.ok) throw new Error('Could not load the country list');
  return (await r.json()).sort((a, b) => a.name.localeCompare(b.name));
}
export async function fetchHolidays(year, country) {
  const r = await fetch(`${NAGER}/PublicHolidays/${year}/${country}`);
  if (r.status === 404) throw new Error(`No holiday data for ${country}`);
  if (!r.ok) throw new Error('The holiday service did not answer. Try again later.');
  // Regional holidays are kept but labelled with their regions.
  return (await r.json()).map(h => ({
    start: h.date, end: h.date,
    label: h.global ? h.name : `${h.name} (${(h.counties || []).map(c => c.split('-')[1]).join(', ')})`,
  }));
}

// ---------- Smart presets ----------

// A starting setup per use, merged with whatever the notes mention.
const PRESETS = {
  project:   { layout: 'timeline', tagline: 'One project, every phase in view.', categories: [['Discovery', '#7A5AF8', 'shade'], ['Build', '#2F6FDB', 'fill'], ['Launch', '#E0457B', 'ring'], ['Milestone', '#111111', 'ring']] },
  habit:     { layout: 'streak', tagline: 'Show up. Fill a square.', categories: [['Done', '#1F9D55', 'fill'], ['Skipped', '#B8B4AC', 'shade']] },
  money:     { layout: 'wall', tagline: 'Where the money goes.', categories: [['Payday', '#1F9D55', 'ring'], ['Bills', '#E07A1F', 'dot'], ['Big spend', '#D23A2F', 'fill'], ['No-spend day', '#2F6FDB', 'dot']] },
  reminders: { layout: 'wall', tagline: 'Nothing slips.', categories: [['Due', '#D23A2F', 'ring'], ['Appointment', '#2F6FDB', 'dot'], ['Renewal', '#E07A1F', 'dot']] },
  events:    { layout: 'classic', tagline: 'Every day worth remembering.', categories: [['Birthday', '#E0457B', 'text'], ['Anniversary', '#7A5AF8', 'text'], ['Trip', '#0E9AA7', 'fill']] },
  general:   { layout: 'wall', tagline: 'Every day the same size.', categories: [['Work', '#2F6FDB', 'fill'], ['Personal', '#1F9D55', 'dot'], ['Travel', '#0E9AA7', 'shade'], ['Important', '#D23A2F', 'ring']] },
};
export const USES = [
  ['project', 'A project with phases'], ['habit', 'A habit'], ['money', 'Personal finance'],
  ['reminders', 'Reminders and deadlines'], ['events', 'Birthdays and events'], ['general', 'A better everyday calendar'],
];

const PHASE_COLORS = ['#7A5AF8', '#2F6FDB', '#0E9AA7', '#1F9D55', '#E07A1F', '#E0457B'];
const HABIT_COLORS = ['#1F9D55', '#0E9AA7', '#7A5AF8', '#E07A1F'];

export function presetFor({ uses, about, year }) {
  const notes = parseNotes(about, year);
  const ranges = notes.marks.filter(m => m.kind === 'range');
  const keys = uses.length ? uses : ['general'];
  const seen = new Set(), categories = [], marks = [];
  const add = (name, color, style) => { if (!seen.has(name)) { seen.add(name); categories.push({ name, color, style }); } };

  // Each phase the notes mention gets its own colour; generic phase names are dropped then.
  ranges.forEach((r, i) => add(r.label, PHASE_COLORS[i % PHASE_COLORS.length], i % 2 ? 'shade' : 'fill'));
  notes.habits.forEach((h, i) => add(h, HABIT_COLORS[i % HABIT_COLORS.length], 'dot'));
  for (const k of keys) for (const [name, color, style] of PRESETS[k].categories)
    if (!(ranges.length && k === 'project' && name !== 'Milestone')) add(name, color, style);

  for (const m of notes.marks) {
    let category = m.label;
    if (m.kind === 'yearly') { category = /anniversary/i.test(m.label) ? 'Anniversary' : 'Birthday'; add(category, category === 'Birthday' ? '#E0457B' : '#7A5AF8', 'text'); }
    if (m.kind === 'day') { category = 'Milestone'; add('Milestone', '#111111', 'ring'); }
    marks.push({ category, label: m.label, start: m.start, end: m.end, repeat: m.kind === 'yearly' ? 'yearly' : 'none' });
  }

  const p = PRESETS[ranges.length ? 'project' : notes.habits.length && !uses.length ? 'habit' : keys[0]];
  const tips = ['Pick a category in the legend, then click or drag across days to paint it.'];
  if (notes.habits.length) tips.push(`Click a day with "${notes.habits[0]}" picked to tick it off. The Streak layout shows your run.`);
  if (!notes.marks.length && about) tips.push('I found no dates in your notes. Try "Build March to June" or "Mum\'s birthday 14 May".');
  return { tagline: p.tagline, layout: p.layout, categories: categories.slice(0, 10), marks, tips };
}

// ---------- GitHub Gist sync ----------
const GH = 'https://api.github.com';
export const GIST_FILE = 'year-in-a-page.json';
const gh = (token, path, opts = {}) => fetch(GH + path, {
  ...opts,
  headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
}).then(async r => {
  if (r.status === 401) throw new Error('GitHub rejected the token. Make a new one with the "gist" permission.');
  if (!r.ok) throw new Error(`GitHub error ${r.status}`);
  return r.json();
});

// Find the existing sync gist, or create a private one.
export async function gistConnect(token, data) {
  for (let page = 1; page <= 5; page++) {
    const list = await gh(token, `/gists?per_page=100&page=${page}`);
    const hit = list.find(g => g.files[GIST_FILE]);
    if (hit) return hit.id;
    if (list.length < 100) break;
  }
  const g = await gh(token, '/gists', { method: 'POST', body: JSON.stringify({ description: 'Year in a page data', public: false, files: { [GIST_FILE]: { content: JSON.stringify(data) } } }) });
  return g.id;
}
export async function gistPull(token, id) {
  const g = await gh(token, `/gists/${id}`);
  const f = g.files[GIST_FILE];
  if (!f) return null;
  const text = f.truncated ? await fetch(f.raw_url).then(r => r.text()) : f.content;
  return JSON.parse(text);
}
export const gistPush = (token, id, data) =>
  gh(token, `/gists/${id}`, { method: 'PATCH', body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(data) } } }) });
