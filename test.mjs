// Run: node test.mjs
import assert from 'node:assert/strict';
import { gridCells, monthEdges, marksForYear, dayIndex, parseICS, monthGrid, daysInYear } from './lib.js';

// Wall layout matches the 2027 prototype: Jan 1 is a Friday in the first column, Feb 1 is the Monday of week two in column 3.
const wall = gridCells(2027, 'wall');
assert.deepEqual(wall[0], { date: '2027-01-01', row: 4, col: 0 });
assert.deepEqual(wall.find(c => c.date === '2027-01-11'), { date: '2027-01-11', row: 0, col: 1 });
assert.deepEqual(wall.find(c => c.date === '2027-02-01'), { date: '2027-02-01', row: 7, col: 2 });
assert.equal(wall.length, 365);
assert.equal(daysInYear(2028), 366);

// Month outlines are drawn where the neighbouring cell is another month or empty.
const edges = monthEdges(wall);
const e = d => edges[wall.findIndex(c => c.date === d)];
assert.equal(e('2027-01-01').t, 2);   // nothing above Jan 1
assert.equal(e('2027-01-15').t, 0);  // Jan 14 above it
assert.equal(e('2027-02-01').t, 1);   // Jan 31 above Feb 1

// Yearly marks repeat; ranges clip to the year.
const marks = [
  { id: 'a', cat: 'b', start: '1990-03-05', end: '1990-03-05', repeat: 'yearly' },
  { id: 'b', cat: 'p', start: '2026-12-20', end: '2027-01-03' },
  { id: 'c', cat: 'b', start: '2000-02-29', end: '2000-02-29', repeat: 'yearly' },
];
assert.deepEqual(marksForYear(marks, 2027).map(m => m.start), ['2027-03-05', '2026-12-20']);
const idx = dayIndex(marks, 2027, ['p', 'b']);
assert.equal(idx.get('2027-01-03')[0].id, 'b');
assert.equal(idx.has('2026-12-31'), false);
assert.equal(dayIndex(marks, 2028).has('2028-02-29'), true);

// .ics: all-day end is exclusive, folded lines join, yearly rule kept.
const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270410\r\nDTEND;VALUE=DATE:20270413\r\nSUMMARY:Trip to\r\n  Lisbon\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:19880704\r\nRRULE:FREQ=YEARLY\r\nSUMMARY:Sam\\, birthday\r\nEND:VEVENT\r\nEND:VCALENDAR';
assert.deepEqual(parseICS(ics), [
  { start: '2027-04-10', end: '2027-04-12', label: 'Trip to Lisbon', repeat: 'none' },
  { start: '1988-07-04', end: '1988-07-04', label: 'Sam, birthday', repeat: 'yearly' },
]);

assert.equal(monthGrid(2027, 0).indexOf('2027-01-01'), 4);
console.log('all checks pass');

// Smart presets read plain notes.
import { parseNotes } from './lib.js';
const n = parseNotes("Launching an app: design in January and February, build March to June, beta in July. Running three times a week. Mum's birthday 14 May. Demo day June 3rd", 2027);
assert.deepEqual(n.marks, [
  { kind: 'range', label: 'Design', start: '2027-01-01', end: '2027-02-28' },
  { kind: 'range', label: 'Build', start: '2027-03-01', end: '2027-06-30' },
  { kind: 'range', label: 'Beta', start: '2027-07-01', end: '2027-07-31' },
  { kind: 'yearly', label: "Mum's birthday", start: '2027-05-14', end: '2027-05-14' },
  { kind: 'day', label: 'Demo day', start: '2027-06-03', end: '2027-06-03' },
]);
assert.deepEqual(n.habits, ['Running']);
console.log('notes checks pass');
