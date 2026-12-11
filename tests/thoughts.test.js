import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOfp } from '../js/simbrief.js';
import { createFlight, startBoarding, advancePhase, land, setBelt, startService, announce, catchUp, timeline, nextStep } from '../js/engine.js';
import { cabinThoughts, thoughtsKey } from '../js/thoughts.js';
import { SAMPLE, MIN } from './helpers.js';

const S = 1000;

function boarded(seed = 42) {
  const o = parseOfp(SAMPLE);
  const t0 = o.times.schedOut - 30 * MIN;
  const st = createFlight(o, { now: t0, seed });
  startBoarding(st, t0);
  return { st, t0, tl: timeline(st) };
}

/** Fly to cruise: pushback and takeoff on schedule. Returns the takeoff time. */
function toCruise(st, tl) {
  advancePhase(st, tl.out);
  advancePhase(st, tl.off);
  return tl.off;
}

const texts = (list) => list.map((t) => t.text);
const has = (list, re) => list.some((t) => re.test(t.text));

function assertWellFormed(list, st, count = 6) {
  assert.equal(list.length, count, texts(list).join(' | '));
  assert.equal(new Set(texts(list)).size, list.length, 'no duplicates');
  for (const t of list) {
    assert.ok(st.pax.mix[t.type] > 0, `${t.type} is on board`);
    assert.match(t.seat, /^\d{1,2}[A-F]$/);
    assert.ok(['pos', 'neg', 'neu'].includes(t.mood));
    assert.doesNotMatch(t.text, /[{}]|undefined|null|NaN/, t.text);
  }
}

test('every phase has a full strip of thoughts with placeholders filled', () => {
  const { st, t0, tl } = boarded();
  assertWellFormed(cabinThoughts(st, t0 + MIN), st);
  const T = toCruise(st, tl);
  assertWellFormed(cabinThoughts(st, T + MIN), st);
  catchUp(st, T + 2000 * S);
  const cruise = cabinThoughts(st, T + 2000 * S);
  assertWellFormed(cruise, st);
  advancePhase(st, T + 22827 * S);
  assertWellFormed(cabinThoughts(st, T + 22900 * S), st);
  const approach = nextStep(st, T + 22900 * S).at;
  advancePhase(st, approach);
  assertWellFormed(cabinThoughts(st, approach + MIN), st);
  land(st, 'normal', approach + 8 * MIN);
  assertWellFormed(cabinThoughts(st, approach + 9 * MIN), st);
  advancePhase(st, approach + 15 * MIN);
  assert.equal(st.phase, 'DEBOARDING');
  assertWellFormed(cabinThoughts(st, approach + 16 * MIN), st);
  advancePhase(st, approach + 30 * MIN);
  assert.deepEqual(cabinThoughts(st, approach + 31 * MIN), [], 'nothing once the flight is complete');
});

test('not started → no thoughts; same inputs → same strip; a new salt varies it', () => {
  const o = parseOfp(SAMPLE);
  const st = createFlight(o, { now: o.times.schedOut, seed: 1 });
  assert.deepEqual(cabinThoughts(st, o.times.schedOut), []);
  assert.equal(thoughtsKey(st), '');
  const { st: b, t0 } = boarded(7);
  assert.deepEqual(cabinThoughts(b, t0 + MIN, { salt: 3 }), cabinThoughts(b, t0 + MIN, { salt: 3 }));
  const variants = new Set([0, 1, 2, 3, 4].map((salt) => texts(cabinThoughts(b, t0 + MIN, { salt })).join('|')));
  assert.ok(variants.size > 1, 'chatter changes between passes');
});

test('turbulence with the seatbelt sign off: passengers complain; with it on, they are reassured', () => {
  const { st, tl } = boarded();
  const T = toCruise(st, tl);
  catchUp(st, T + 2000 * S);
  setBelt(st, false, T + 2000 * S); // manual, sign off
  const bump = st.turbulence.find((s) => s.kind === 'enroute');
  const inBump = T + (bump.startSec + 60) * S;
  catchUp(st, inBump);
  assert.equal(bump.status, 'active');
  const off = cabinThoughts(st, inBump);
  assert.ok(has(off, /seatbelt sign/i), texts(off).join(' | '));
  assert.ok(off.slice(0, 3).every((t) => t.mood !== 'pos'), 'reactions lead the strip');
  for (let salt = 0; salt < 8; salt++) assert.ok(!has(cabinThoughts(st, inBump, { salt }), /nap|quiet cabin|Smooth now|cotton wool/), 'no calm-air chatter in the bumps');

  const b = boarded();
  const T2 = toCruise(b.st, b.tl);
  const before = T2 + (bump.startSec - 4 * 60) * S; // Auto has the sign on 5 min ahead
  catchUp(b.st, before);
  assert.equal(b.st.belt.on, true);
  assert.ok(has(cabinThoughts(b.st, before), /Belts on before the bumps|Sign's on ahead of the bumps/), texts(cabinThoughts(b.st, before)).join(' | '));
});

test('service, a long-lit seatbelt sign, delays and hungry passengers all get reactions', () => {
  const { st, tl } = boarded();
  const T = toCruise(st, tl);
  catchUp(st, T + 2000 * S);
  startService(st, 'meal', T + 2000 * S);
  assert.ok(has(cabinThoughts(st, T + 2010 * S), /Chicken or pasta|trolley is at row \d+/), texts(cabinThoughts(st, T + 2010 * S)).join(' | '));

  const b = boarded();
  const T2 = toCruise(b.st, b.tl);
  catchUp(b.st, T2 + 2000 * S);
  setBelt(b.st, true, T2 + 2000 * S);
  const later = T2 + 2000 * S + 15 * MIN; // smooth air, sign on 15 min
  catchUp(b.st, later);
  assert.ok(has(cabinThoughts(b.st, later), /sign's (still on|been on forever)/i), texts(cabinThoughts(b.st, later)).join(' | '));

  const h = boarded();
  const T3 = toCruise(h.st, h.tl);
  catchUp(h.st, T3 + 70 * MIN);
  const hungry = cabinThoughts(h.st, T3 + 70 * MIN);
  assert.ok(has(hungry, /starving|glass of water|emergency snacks/), texts(hungry).join(' | '));

  const d = boarded();
  advancePhase(d.st, d.tl.out + 25 * MIN); // pushback 25 min late, no apology
  const late = cabinThoughts(d.st, d.tl.out + 26 * MIN);
  assert.ok(has(late, /\d+ minutes late and not a word|\d+ minutes late\. An update/), texts(late).join(' | '));
  announce(d.st, 'delayApology', d.tl.out + 27 * MIN);
  const sorry = cabinThoughts(d.st, d.tl.out + 28 * MIN);
  assert.ok(has(sorry, /apologised|updated about the delay/), texts(sorry).join(' | '));
});

test('the landing rating shows up in what passengers think', () => {
  for (const [rating, re] of [['smooth', /Butter/], ['hard', /rattled my teeth|screaming/]]) {
    const { st, tl } = boarded();
    const T = toCruise(st, tl);
    advancePhase(st, T + 22827 * S);
    const approach = nextStep(st, T + 22900 * S).at;
    advancePhase(st, approach);
    land(st, rating, approach + 8 * MIN);
    const list = cabinThoughts(st, approach + 9 * MIN);
    assert.ok(has(list, re), `${rating}: ${texts(list).join(' | ')}`);
  }
});

test('only passenger types on board speak', () => {
  const { st, t0 } = boarded();
  st.pax.mix.standard += st.pax.mix.family;
  st.pax.mix.family = 0;
  for (let salt = 0; salt < 10; salt++) {
    assert.ok(cabinThoughts(st, t0 + MIN, { salt }).every((t) => t.type !== 'family'));
  }
});

test('thoughtsKey changes with phase, seatbelt sign, service and announcements', () => {
  const { st, t0, tl } = boarded();
  const k0 = thoughtsKey(st);
  announce(st, 'welcome', t0 + MIN);
  const k1 = thoughtsKey(st);
  assert.notEqual(k1, k0);
  advancePhase(st, tl.out);
  const k2 = thoughtsKey(st);
  assert.notEqual(k2, k1);
  setBelt(st, false, tl.out + MIN);
  assert.notEqual(thoughtsKey(st), k2);
});
