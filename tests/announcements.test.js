import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOfp } from '../js/simbrief.js';
import { createFlight, startBoarding, timeline } from '../js/engine.js';
import { announcementScript } from '../js/announcements.js';
import { SAMPLE, MIN } from './helpers.js';

test('announcement scripts mention flight details', () => {
  const o = parseOfp(SAMPLE);
  const t0 = o.times.schedOut - 30 * MIN;
  const st = createFlight(o, { now: t0, seed: 3 });
  startBoarding(st, t0);
  const welcome = announcementScript('welcome', st, t0);
  assert.match(welcome, /welcome aboard flight 878 to Blagnac/);
  assert.match(welcome, /6 hours and 45 minutes/);
  assert.match(welcome, /flight level 330/);
  const tod = announcementScript('topOfDescent', st, timeline(st).out + 6 * 3600_000);
  assert.match(tod, /descent into Blagnac/);
  assert.match(tod, /11 degrees Celsius/);
  assert.match(tod, /towering cumulus/);
  assert.match(announcementScript('delayApology', st, timeline(st).out + 12 * MIN), /about 12 minutes behind/);
  assert.match(announcementScript('prepareLanding', st, t0), /prepare the cabin for landing/);
});
