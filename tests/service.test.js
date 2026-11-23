import { test } from 'node:test';
import assert from 'node:assert/strict';
import { servicePlan, planProgress } from '../js/service.js';
import { generatePassengers } from '../js/passengers.js';
import { makeRng, hashString } from '../js/rng.js';
import { parseOfp } from '../js/simbrief.js';
import { SAMPLE } from './helpers.js';

const withEnroute = (min) => ({ times: { estEnrouteSec: min * 60 } });

test('service plan scales with flight length', () => {
  assert.deepEqual(servicePlan(withEnroute(40)).rounds, ['drinks']);
  assert.deepEqual(servicePlan(withEnroute(90)).rounds, ['drinks', 'snack']);
  assert.deepEqual(servicePlan(withEnroute(180)).rounds, ['drinks', 'meal']);
  const longHaul = servicePlan(parseOfp(SAMPLE)); // ~6h45 airborne
  assert.equal(longHaul.label, 'Long-haul');
  assert.ok(longHaul.rounds.filter((r) => r === 'drinks').length === 2);
  assert.deepEqual(servicePlan(withEnroute(800)).rounds.filter((r) => r === 'meal').length, 2);
});

test('service round durations shrink on short flights but never below a minute', () => {
  const short = servicePlan(withEnroute(40));
  const long = servicePlan(withEnroute(400));
  assert.ok(short.durationsSec.drinks < long.durationsSec.drinks);
  assert.equal(long.durationsSec.meal, 25 * 60);
  for (const s of Object.values(short.durationsSec)) assert.ok(s >= 60);
});

test('planProgress reports missing and extra rounds', () => {
  const p = planProgress(['drinks', 'meal', 'drinks'], ['drinks', 'clear', 'snack']);
  assert.deepEqual(p.missing, { drinks: 1, meal: 1 });
  assert.equal(p.missingCount, 2);
  assert.equal(p.extra, 1);
  assert.equal(planProgress(['drinks'], ['drinks']).missingCount, 0);
});

test('passenger mix is seeded, sums to the total and includes every type', () => {
  const a = generatePassengers(182, makeRng(hashString('x')));
  const b = generatePassengers(182, makeRng(hashString('x')));
  assert.deepEqual(a, b);
  const sum = Object.values(a.mix).reduce((x, y) => x + y, 0);
  assert.equal(sum, 182);
  for (const k of ['business', 'nervous', 'family', 'standard']) assert.ok(a.mix[k] > 0, k);
  assert.ok(a.mix.business / 182 >= 0.09 && a.mix.business / 182 <= 0.36);
  assert.equal(generatePassengers(0, makeRng(1)).total, 150, 'falls back to default count');
  const tiny = generatePassengers(3, makeRng(7));
  assert.equal(Object.values(tiny.mix).reduce((x, y) => x + y, 0), 3);
  for (const v of Object.values(tiny.mix)) assert.ok(v >= 0);
});
