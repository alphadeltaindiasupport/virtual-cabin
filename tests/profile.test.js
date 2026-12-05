import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOfp } from '../js/simbrief.js';
import { profilePoints, altitudeCrossings, altitudeAt } from '../js/profile.js';
import { SAMPLE } from './helpers.js';

test('profile runs runway to runway, using airport elevations instead of the destination fix', () => {
  const o = parseOfp(SAMPLE);
  const pts = profilePoints(o);
  assert.deepEqual(pts[0], { t: 0, alt: 120 });
  assert.deepEqual(pts.at(-1), { t: o.times.estEnrouteSec, alt: 499 });
  assert.ok(pts.every((p, i) => i === 0 || p.t > pts[i - 1].t), 'strictly increasing in time');
  assert.equal(altitudeAt(o, 1887), 33000, 'TOC');
  assert.equal(altitudeAt(o, 0), 120);
});

test('crossings of 10,000 ft above the departure and arrival airports', () => {
  const o = parseOfp(SAMPLE);
  const c = altitudeCrossings(o);
  assert.equal(c.fromNavlog, true);
  assert.ok(Math.abs(c.climbSec - 459) < 2, `climb ${c.climbSec}`); // 120 ft → 13,200 ft at SUXET (601 s)
  assert.ok(Math.abs(c.descentSec - 23582) < 2, `descent ${c.descentSec}`); // AGN 13,500 → AGENO 5,700, LFBO at 499 ft
});

test('no navlog falls back to typical timings; a low-level flight never crosses', () => {
  const raw = structuredClone(SAMPLE);
  delete raw.navlog;
  const o = parseOfp(raw);
  const c = altitudeCrossings(o);
  assert.equal(c.fromNavlog, false);
  assert.equal(c.climbSec, 8 * 60);
  assert.equal(c.descentSec, o.times.estEnrouteSec - 12 * 60);

  const low = structuredClone(SAMPLE);
  for (const f of low.navlog.fix) f.altitude_feet = '9000';
  assert.deepEqual(altitudeCrossings(parseOfp(low)), { climbSec: null, descentSec: null, fromNavlog: true });
});
