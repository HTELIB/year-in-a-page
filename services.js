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
  // Keep 10 categories at most, and only the landmarks whose category survived.
  const kept = categories.slice(0, 10), names = new Set(kept.map(c => c.name));
  return { tagline: p.tagline, layout: p.layout, categories: kept, marks: marks.filter(m => names.has(m.category)), tips };
}

// ---------- Cloud sync: Firebase (Google sign-in + Firestore) ----------
// Paste the web app config from the Firebase console here. It is not a secret:
// the Firestore rules (firestore.rules) are what keep each person's data private.
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBizhabSWhkyBmw2s8hYdmYorxjiBna6Sg',
  authDomain: 'year-in-a-page.firebaseapp.com',
  projectId: 'year-in-a-page',
  storageBucket: 'year-in-a-page.firebasestorage.app',
  messagingSenderId: '154456715274',
  appId: '1:154456715274:web:c8cef51c9f6081b06faff3',
};

const SDK = 'https://www.gstatic.com/firebasejs/13.4.0';
let fb = null; // loaded only when a config is set, so the app works without it
async function firebase() {
  if (fb) return fb;
  const [{ initializeApp }, auth, store] = await Promise.all([
    import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`),
  ]);
  const app = initializeApp(FIREBASE_CONFIG);
  return fb = { auth, store, a: auth.getAuth(app), db: store.getFirestore(app) };
}

// Calls onUser(user | null) now and on every sign-in / sign-out.
export async function cloudWatchUser(onUser) {
  const { auth, a } = await firebase();
  auth.onAuthStateChanged(a, onUser);
}
export async function cloudSignIn() {
  const { auth, a } = await firebase();
  // Popup, not redirect: redirects break in Safari when the site isn't on firebaseapp.com.
  await auth.signInWithPopup(a, new auth.GoogleAuthProvider());
}
export async function cloudSignOut() {
  const { auth, a } = await firebase();
  await auth.signOut(a);
}
// Live copy of users/{uid}: onData(remoteData | null) on load and whenever another device saves.
export async function cloudWatch(uid, onData, onError) {
  const { store, db } = await firebase();
  return store.onSnapshot(store.doc(db, 'users', uid), snap => {
    if (snap.metadata.hasPendingWrites) return; // our own save echoing back
    onData(snap.exists() ? JSON.parse(snap.data().json) : null);
  }, onError);
}
// Stored as a JSON string: Firestore rejects undefined values and nested arrays.
export async function cloudPush(uid, data) {
  const { store, db } = await firebase();
  await store.setDoc(store.doc(db, 'users', uid), { json: JSON.stringify(data), updatedAt: data.updatedAt });
}
