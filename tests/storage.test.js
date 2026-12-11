import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, logEntryFromFlight, KEYS } from '../js/storage.js';
import { parseOfp } from '../js/simbrief.js';
import { createFlight, startBoarding, advancePhase, land, timeline } from '../js/engine.js';
import { computeReport } from '../js/scoring.js';
import { SAMPLE, MIN } from './helpers.js';

function fakeStorage({ quota = Infinity } = {}) {
  const m = new Map();
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => {
      const size = [...m.entries()].filter(([key]) => key !== k).reduce((n, [, val]) => n + val.length, 0) + String(v).length;
      if (size > quota) throw new Error('QuotaExceededError');
      m.set(k, String(v));
    },
    removeItem: (k) => m.delete(k),
  };
}

function finishedFlight(seed = 1) {
  const o = parseOfp(SAMPLE);
  const t0 = o.times.schedOut - 30 * MIN;
  const st = createFlight(o, { now: t0, seed });
  startBoarding(st, t0);
  const tl = timeline(st);
  advancePhase(st, tl.out);
  advancePhase(st, tl.off);
  advancePhase(st, tl.off + 22827e3);
  advancePhase(st, tl.off + 23800e3);
  land(st, 'firm', tl.off + 24300e3);
  advancePhase(st, tl.off + 24800e3);
  advancePhase(st, tl.off + 25500e3);
  return st;
}

test('logbook stores finished flights newest-first with route, times, score and write-ups', () => {
  const store = createStore(fakeStorage());
  const st = finishedFlight();
  const report = computeReport(st);
  const entry = logEntryFromFlight(st, report, 1000);
  assert.equal(entry.origin.icao, 'CYUL');
  assert.equal(entry.destination.icao, 'LFBO');
  assert.match(entry.route, /SUXET/);
  assert.equal(entry.score, report.score);
  assert.equal(entry.landing, 'firm');
  assert.ok(entry.actual.out && entry.actual.in && entry.sched.out);
  assert.ok(Array.isArray(entry.writeUps));
  store.logbook.add(entry);
  store.logbook.add({ ...entry, id: 'second', savedAt: 2000 });
  assert.deepEqual(store.logbook.list().map((e) => e.id), ['second', entry.id]);
  store.logbook.add({ ...entry, score: 1 }); // same id → replaced, moved to top
  assert.equal(store.logbook.list().length, 2);
  assert.equal(store.logbook.get(entry.id).score, 1);
  store.logbook.remove('second');
  assert.equal(store.logbook.list().length, 1);
});

test('logbook export/import round-trips and rejects junk', () => {
  const a = createStore(fakeStorage());
  const st = finishedFlight();
  a.logbook.add(logEntryFromFlight(st, computeReport(st), 5));
  const b = createStore(fakeStorage());
  assert.equal(b.logbook.importJson(a.logbook.exportJson()), 1);
  assert.equal(b.logbook.list()[0].id, st.id);
  assert.throws(() => b.logbook.importJson('{"nope":1}'));
});

test('active flight survives a save/load cycle', () => {
  const store = createStore(fakeStorage());
  const st = finishedFlight();
  store.saveActive(st);
  assert.deepEqual(store.loadActive(), JSON.parse(JSON.stringify(st)));
  store.clearActive();
  assert.equal(store.loadActive(), null);
});

test('storage failures never throw: corrupt JSON, quota, missing storage', () => {
  const fs = fakeStorage();
  fs.map.set(KEYS.logbook, '{broken');
  fs.map.set(KEYS.settings, 'null');
  const store = createStore(fs);
  assert.deepEqual(store.logbook.list(), []);
  assert.equal(store.loadSettings().theme, 'system');

  const tiny = createStore(fakeStorage({ quota: 50 }));
  assert.equal(tiny.saveActive({ big: 'x'.repeat(100) }), false);

  const broken = createStore({ getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } });
  assert.equal(broken.loadActive(), null);
  assert.doesNotThrow(() => broken.clearActive());
  assert.equal(broken.logbook.add({ id: 'x', score: 1 }), false);
});

test('settings: speech is on by default and switched on once for installs from before v2', () => {
  const fresh = createStore(fakeStorage());
  assert.equal(fresh.loadSettings().speak, true);
  assert.equal(fresh.loadSettings().voice, '');

  const fs = fakeStorage();
  fs.map.set(KEYS.settings, JSON.stringify({ theme: 'dark', speak: false, vibrate: false }));
  const old = createStore(fs);
  const migrated = old.loadSettings();
  assert.equal(migrated.speak, true, 'v1 default (off) is overridden once');
  assert.equal(migrated.theme, 'dark', 'other choices kept');
  assert.equal(migrated.vibrate, false);
  assert.equal(migrated.v, 2);

  old.saveSettings({ ...migrated, speak: false });
  assert.equal(old.loadSettings().speak, false, 'turning it off after the upgrade sticks');
});

test('recent passenger storylines are remembered (most recent 60, no duplicates) and survive bad data', () => {
  const storage = fakeStorage();
  const store = createStore(storage);
  assert.deepEqual(store.getRecentCast(), []);
  store.addRecentCast(['ski', 'wine', 'pitch']);
  store.addRecentCast(['wine', 'thesis']);
  assert.deepEqual(store.getRecentCast(), ['ski', 'pitch', 'wine', 'thesis']);
  store.addRecentCast(Array.from({ length: 70 }, (_, i) => `p${i}`));
  const list = store.getRecentCast();
  assert.equal(list.length, 60);
  assert.equal(list.at(-1), 'p69');
  storage.setItem(KEYS.recentCast, '{"broken":');
  assert.deepEqual(store.getRecentCast(), []);
  assert.equal(store.loadSettings().tickerSpeed, 'slow', 'thoughts scroll slowly by default');
});
