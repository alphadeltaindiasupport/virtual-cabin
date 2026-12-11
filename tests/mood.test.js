import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOfp } from '../js/simbrief.js';
import { createFlight, startBoarding, advancePhase, land, setBelt, setBeltAuto, startService, announce, catchUp, timeline } from '../js/engine.js';
import { cabinMood, passengerMood, moodSeries, moodSummary, moodFace, MOOD_KEYS } from '../js/mood.js';
import { seatingPlan } from '../js/seating.js';
import { categoryScores, computeReport } from '../js/scoring.js';
import { cabinThoughts } from '../js/thoughts.js';
import { CONFIG } from '../js/config.js';
import { SAMPLE, MIN } from './helpers.js';

const S = 1000;
let clock = 0;

/** A boarded flight. Each call gets its own id, so nothing is shared through caches. */
function flight({ seed = 9, edit } = {}) {
  const raw = structuredClone(SAMPLE);
  edit?.(raw);
  const o = parseOfp(raw);
  const t0 = o.times.schedOut - 30 * MIN + (clock++ % 7) * S; // distinct flight ids, same schedule
  const st = createFlight(o, { now: t0, seed });
  startBoarding(st, t0);
  return { st, t0, tl: timeline(st) };
}

/** Pushback and take-off on schedule; returns the Take-off tap time. */
function airborne(st, tl) {
  advancePhase(st, tl.out);
  advancePhase(st, tl.off);
  return tl.off;
}

const typeMood = (st, t, type) => cabinMood(st, t).byType[type];
const has = (m, key) => m.drivers.some((d) => d.key === key);

test('every passenger has a mood in range; the cabin mood is their average and changes over the flight', () => {
  const { st, t0, tl } = flight();
  const m = cabinMood(st, t0 + 5 * MIN);
  const n = seatingPlan(st).occ.length;
  assert.equal(m.pax.length, n);
  for (const v of m.pax) assert.ok(v >= 0 && v <= 100);
  assert.ok(Math.abs(m.avg - m.pax.reduce((s, v) => s + v, 0) / n) < 1e-6);
  assert.ok(m.value >= 70 && m.value <= 88, `content at the gate (${m.value})`);
  assert.equal(m.face, moodFace(m.avg));
  // Deterministic.
  assert.deepEqual([...cabinMood(st, t0 + 5 * MIN).pax], [...m.pax]);

  const T = airborne(st, tl);
  const seen = [];
  for (let min = 0; min < 380; min += 10) {
    catchUp(st, T + min * MIN);
    seen.push(cabinMood(st, T + min * MIN).avg);
  }
  assert.ok(Math.max(...seen) - Math.min(...seen) >= 6, `mood moves: ${Math.round(Math.min(...seen))}–${Math.round(Math.max(...seen))}`);
});

test('take-off nerves and turbulence hit nervous flyers hardest; the seatbelt sign being off makes it worse', () => {
  const a = flight();
  const before = typeMood(a.st, a.t0 + 20 * MIN, 'nervous');
  advancePhase(a.st, a.tl.out);
  const taxi = cabinMood(a.st, a.tl.out + 2 * MIN);
  assert.ok(taxi.byType.nervous < before - 3, 'nervous before take-off');
  assert.ok(has(taxi, 'fear'));
  assert.match(taxi.drivers.find((d) => d.key === 'fear').label, /Take-off nerves/);

  // Moderate segment t3 (13922–15122 s after take-off), sign on (Auto) vs off.
  const T = a.tl.off;
  advancePhase(a.st, T);
  const mid = T + 14500 * S;
  catchUp(a.st, T + 13000 * S);
  const calm = cabinMood(a.st, T + 13000 * S);
  catchUp(a.st, mid);
  const bumpy = cabinMood(a.st, mid);
  assert.ok(has(bumpy, 'turbulence'));
  const drop = (t) => calm.byType[t] - bumpy.byType[t];
  assert.ok(drop('nervous') > drop('business') + 3, `nervous drop ${drop('nervous').toFixed(1)} vs business ${drop('business').toFixed(1)}`);

  const b = flight();
  airborne(b.st, b.tl);
  setBeltAuto(b.st, false, T + 13000 * S);
  setBelt(b.st, false, T + 13000 * S);
  catchUp(b.st, mid);
  const unsafe = cabinMood(b.st, mid);
  assert.ok(unsafe.byType.nervous < bumpy.byType.nervous - 3, 'worse with the sign off');
  assert.match(unsafe.drivers.find((d) => d.key === 'turbulence').label, /with the sign off/);
});

test('the trolley lifts each passenger as it reaches their row; hunger builds without service', () => {
  const { st, tl } = flight();
  const T = airborne(st, tl);
  const t = T + 40 * MIN;
  catchUp(st, t);
  startService(st, 'meal', t);
  const plan = seatingPlan(st);
  const L = plan.layout;
  const mid = (L.cabin.x0 + L.cabin.x1) / 2;
  const nearest = (x) => plan.occ.reduce((best, o) => (Math.abs(L.seats[o.seat].x - x) < Math.abs(L.seats[best.seat].x - x) ? o : best));
  const front = nearest(L.cabin.x0 + 1).id;
  const middle = nearest(mid).id;
  catchUp(st, t + 6 * MIN);
  const servedOf = (seat) => passengerMood(st, t + 6 * MIN, seat).drivers.find((d) => d.key === 'served')?.value ?? 0;
  assert.ok(servedOf(front) > 2, `front row served (${servedOf(front)})`);
  assert.equal(servedOf(middle), 0, 'middle rows not yet');

  const h = flight();
  const T2 = airborne(h.st, h.tl);
  catchUp(h.st, T2 + 30 * MIN);
  const early = cabinMood(h.st, T2 + 30 * MIN);
  catchUp(h.st, T2 + 4 * 60 * MIN);
  const late = cabinMood(h.st, T2 + 4 * 60 * MIN);
  const hunger = late.drivers.find((d) => d.key === 'hunger');
  assert.ok(hunger && hunger.value <= -4, 'hungry after hours with nothing');
  assert.match(hunger.label, /no service yet/);
  assert.ok(late.byType.family < early.byType.family - 5, 'families feel it most');
});

test('delays frustrate business travellers most; an apology softens it; a smooth landing lifts everyone', () => {
  const { st, tl } = flight();
  const t = tl.out + 30 * MIN; // still at the gate, 30 min late
  const late = cabinMood(st, t);
  const d = late.drivers.find((x) => x.key === 'delay');
  assert.match(d.label, /Running 30 min late — no apology yet/);
  const base = cabinMood(st, tl.out - 10 * MIN);
  assert.ok(base.byType.business - late.byType.business > base.byType.standard - late.byType.standard + 3);
  announce(st, 'delayApology', t);
  assert.ok(cabinMood(st, t + MIN).byType.business > late.byType.business + 2, 'apology helps');

  const g = flight();
  const T = airborne(g.st, g.tl);
  advancePhase(g.st, T + 22827 * S);
  advancePhase(g.st, T + 24000 * S);
  const before = cabinMood(g.st, T + 24400 * S).avg;
  land(g.st, 'smooth', T + 24500 * S);
  const after = cabinMood(g.st, T + 24520 * S);
  assert.ok(after.avg > before + 4, `smooth landing ${Math.round(before)} → ${after.value}`);
  assert.ok(has(after, 'landing'));

  const hard = flight();
  const T3 = airborne(hard.st, hard.tl);
  advancePhase(hard.st, T3 + 22827 * S);
  advancePhase(hard.st, T3 + 24000 * S);
  land(hard.st, 'hard', T3 + 24500 * S);
  assert.ok(cabinMood(hard.st, T3 + 24520 * S).byType.nervous < after.byType.nervous - 15, 'a hard landing scares nervous flyers');
});

test('seatbelt sign on in smooth air makes the cabin restless — except nervous flyers, who like it', () => {
  const { st, tl } = flight();
  const T = airborne(st, tl);
  setBeltAuto(st, false, T + 1900 * S);
  setBelt(st, true, T + 1900 * S);
  const t = T + 3700 * S; // ~30 min of smooth air, sign on
  catchUp(st, t);
  const m = cabinMood(st, t);
  const r = m.drivers.find((d) => d.key === 'restless');
  assert.ok(r && r.value < -2, 'restless');
  assert.match(r.label, /Seatbelt sign on in smooth air for \d+ min/);
  const nervousSeat = seatingPlan(st).occ.find((o) => o.type === 'nervous').id;
  assert.ok(passengerMood(st, t, nervousSeat).drivers.some((d) => d.key === 'calm' && d.value > 0), 'nervous flyers reassured');
});

test('the environment matters: a hot, stormy departure and night flights', () => {
  const hot = flight({ edit: (raw) => { raw.origin.metar = 'CYUL 222000Z 27010KT 9999 TS SCT030CB 34/22 Q1010'; } });
  const normal = flight();
  const t = hot.t0 + 20 * MIN;
  const mh = cabinMood(hot.st, t);
  const mn = cabinMood(normal.st, normal.t0 + 20 * MIN);
  assert.ok(mh.avg < mn.avg - 2, `stuffy and stormy at the gate (${mh.value} vs ${mn.value})`);
  assert.ok(mh.drivers.some((d) => d.key === 'heat' && /Stuffy cabin — 34°C outside/.test(d.label)));
  assert.ok(mh.byType.nervous < mn.byType.nervous - 3, 'storms make nervous flyers more anxious');
  // Air-conditioning after pushback.
  advancePhase(hot.st, hot.tl.out);
  assert.ok(!cabinMood(hot.st, hot.tl.out + 2 * MIN).drivers.some((d) => d.key === 'heat'));

  // The sample departs Montreal in the evening: somewhere over the Atlantic it's night for the cabin.
  const n = flight();
  const T = airborne(n.st, n.tl);
  let tired = false;
  for (let min = 30; min < 380 && !tired; min += 15) {
    catchUp(n.st, T + min * MIN);
    tired = has(cabinMood(n.st, T + min * MIN), 'tired');
  }
  assert.ok(tired, 'night flight tiredness');
});

test('experience sticks: incidents leave a grudge after they fade, good moments build goodwill', () => {
  const { st, tl } = flight();
  const T = airborne(st, tl);
  setBeltAuto(st, false, T + 600 * S);
  setBelt(st, false, T + 600 * S);
  catchUp(st, T + 7600 * S); // light and moderate segments with the sign off
  const later = cabinMood(st, T + 7600 * S + 3 * 60 * MIN);
  const memory = later.drivers.find((d) => d.key === 'memory');
  assert.ok(memory && memory.value < 0, 'still annoyed hours later');

  const g = flight();
  const T2 = airborne(g.st, g.tl);
  catchUp(g.st, T2 + 1900 * S);
  startService(g.st, 'hotDrinks', T2 + 1900 * S);
  startService(g.st, 'clear', T2 + 2700 * S);
  startService(g.st, 'snack', T2 + 3400 * S);
  catchUp(g.st, T2 + 4000 * S);
  const gw = cabinMood(g.st, T2 + 4000 * S).drivers.find((d) => d.key === 'memory');
  assert.ok(gw && gw.value > 0, 'goodwill after being looked after');
});

test('neighbours: complaints and cheer spread along the rows', () => {
  const saved = CONFIG.mood.neighbours;
  try {
    const spread = (w) => {
      CONFIG.mood.neighbours = w;
      const { st, t0 } = flight({ seed: 77 });
      const plan = seatingPlan(st);
      const m = cabinMood(st, t0 + 10 * MIN);
      // Average gap between passengers in the same row.
      const rows = new Map();
      plan.occ.forEach((o, k) => {
        const r = plan.layout.seats[o.seat].row;
        if (!rows.has(r)) rows.set(r, []);
        rows.get(r).push(m.pax[k]);
      });
      let gap = 0;
      let n = 0;
      for (const vals of rows.values()) for (let i = 1; i < vals.length; i++, n++) gap += Math.abs(vals[i] - vals[i - 1]);
      return gap / n;
    };
    assert.ok(spread(0.2) < spread(0) * 0.9, 'neighbours pull moods together');
  } finally {
    CONFIG.mood.neighbours = saved;
  }
});

test('mood only depends on what had happened by then, so the history can be replayed for the report', () => {
  const { st, tl } = flight();
  const T = airborne(st, tl);
  const t1 = T + 50 * MIN;
  catchUp(st, t1);
  const live = cabinMood(st, t1).avg;
  // Lots happens afterwards…
  startService(st, 'hotDrinks', t1 + MIN);
  setBeltAuto(st, false, t1 + 30 * MIN);
  setBelt(st, true, t1 + 30 * MIN);
  catchUp(st, t1 + 2 * 60 * MIN);
  // …but the cabin at t1 felt the same.
  assert.ok(Math.abs(cabinMood(st, t1).avg - live) < 0.01);
  const pts = moodSeries(st, t1 + 2 * 60 * MIN);
  assert.equal(pts[0].at, st.actual.boarding);
  assert.equal(pts.at(-1).at, t1 + 2 * 60 * MIN);
  assert.ok(pts.every((p, i) => i === 0 || p.at > pts[i - 1].at));
});

test('Cabin mood is a scored category (peak-end blend per passenger type) and is saved with the report', () => {
  const { st, tl } = flight();
  const T = airborne(st, tl);
  catchUp(st, T + 2 * 60 * MIN);
  const sum = moodSummary(st);
  const W = CONFIG.mood.score;
  const vals = sum.series;
  const expect = W.average * (vals.reduce((s, v) => s + v, 0) / vals.length) + W.end * vals.at(-1) + W.lowest * Math.min(...vals);
  assert.ok(Math.abs(sum.score - expect) <= 1.5, `${sum.score} ≈ ${expect.toFixed(1)}`);
  assert.ok(sum.low.value <= sum.avg && sum.avg <= sum.high.value);
  const cats = categoryScores(st);
  assert.equal(cats.mood.score, sum.score);
  for (const [t, n] of Object.entries(st.pax.mix)) if (n > 0) assert.equal(typeof cats.mood.byType[t], 'number');

  const saved = CONFIG.categories.mood.weight;
  try {
    CONFIG.categories.mood.weight = 0;
    assert.equal(categoryScores(st).mood.score, null, 'weight 0 → display only');
  } finally {
    CONFIG.categories.mood.weight = saved;
  }

  advancePhase(st, T + 22827 * S);
  advancePhase(st, T + 24000 * S);
  land(st, 'normal', T + 24500 * S);
  advancePhase(st, T + 25000 * S);
  advancePhase(st, T + 25600 * S);
  const rep = computeReport(st);
  assert.equal(rep.mood.score, rep.categories.mood.score);
  assert.ok(rep.mood.series.length > 50 && rep.mood.endAt === st.actual.done);
  assert.ok(rep.mood.low.reason, 'the lowest moment has a reason');
});

test('who speaks follows their mood: complaints from unhappy passengers, faces on every thought', () => {
  const { st, tl } = flight({ seed: 31 });
  const T = airborne(st, tl);
  const t = T + 4 * 60 * MIN; // hungry, no service at all
  catchUp(st, t);
  const list = cabinThoughts(st, t, { count: 8 });
  assert.ok(list.every((x) => typeof x.face === 'string' && x.face.length > 0));
  const moodOf = (seat) => passengerMood(st, t, seat).mood;
  const neg = list.filter((x) => x.mood === 'neg');
  assert.ok(neg.length >= 2, list.map((x) => x.text).join(' | '));
  // Relative to others of their own type (business travellers, say, may be happier overall).
  const byType = cabinMood(st, t).byType;
  const rel = neg.reduce((s, x) => s + moodOf(x.seat) - byType[x.type], 0) / neg.length;
  assert.ok(rel < 0, `complaints come from the unhappier passengers of each type (${rel.toFixed(1)})`);
  assert.ok(list.some((x) => /starving|without a bite|to eat|snack|pretzel|food/i.test(x.text)), 'hunger voiced');
});

test('report comments come from the passengers with the worst and best experience', () => {
  const { st, tl } = flight({ seed: 13 });
  const T = airborne(st, tl);
  setBeltAuto(st, false, T + 600 * S);
  setBelt(st, false, T + 600 * S);
  catchUp(st, T + 20000 * S);
  advancePhase(st, T + 22827 * S);
  advancePhase(st, T + 24000 * S);
  land(st, 'hard', T + 24500 * S);
  advancePhase(st, T + 25000 * S);
  advancePhase(st, T + 25600 * S);
  const rep = computeReport(st);
  const plan = seatingPlan(st);
  const sum = moodSummary(st);
  const xp = (seat) => sum.perPax[plan.bySeat.get(seat)];
  const neg = rep.comments.filter((c) => c.mood === 'neg');
  assert.ok(neg.length >= 3);
  const cabinAvg = sum.perPax.reduce((s, v) => s + v, 0) / sum.perPax.length;
  const avgNeg = neg.reduce((s, c) => s + xp(c.seat), 0) / neg.length;
  assert.ok(avgNeg <= cabinAvg + 1, `complainers had a worse flight (${avgNeg.toFixed(0)} vs ${cabinAvg.toFixed(0)})`);
  assert.ok(MOOD_KEYS.includes('hunger'));
});
