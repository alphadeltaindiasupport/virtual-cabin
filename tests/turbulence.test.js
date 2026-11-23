import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMetar, metarTurbulence, classify } from '../js/metar.js';
import { detectTurbulence, windDeltaKt, analyseLeg } from '../js/turbulence.js';
import { parseOfp } from '../js/simbrief.js';
import { SAMPLE } from './helpers.js';

test('parseMetar reads wind, gusts and unit conversions', () => {
  const m = parseMetar('KDEN 231853Z 27025G38KT 10SM FEW080 SCT200 10/M08 A2992 RMK AO2 PK WND 27045/1820');
  assert.equal(m.station, 'KDEN');
  assert.deepEqual(m.wind, { dir: 270, speedKt: 25, gustKt: 38 });
  assert.deepEqual(parseMetar('UUEE 231800Z 24010MPS 9999 BKN020 M02/M05 Q1010').wind, { dir: 240, speedKt: 19, gustKt: null });
  assert.equal(parseMetar('LFBO 222000Z AUTO VRB03KT CAVOK 11/06 Q1024').wind.dir, null);
  assert.equal(parseMetar(''), null);
});

test('parseMetar finds convective weather in the body but ignores remarks', () => {
  const m = parseMetar('KMIA 231753Z 09012KT 6SM +TSRA BKN020CB OVC080 27/24 A2990');
  const labels = m.convective.map((c) => c.label);
  assert.ok(labels.includes('heavy thunderstorm'));
  assert.ok(labels.includes('cumulonimbus'));
  assert.equal(parseMetar('CYUL 222000Z 13003KT 30SM FEW180 16/05 A2995 RMK CB DSNT TS').convective.length, 0);
  assert.equal(parseMetar('LFBO 222000Z AUTO 27016KT 9999 FEW079/// ///TCU 11/06 Q1024').convective[0].label, 'towering cumulus');
});

test('metarTurbulence grades gusts and convection', () => {
  assert.equal(metarTurbulence('CYUL 222000Z 13003KT 30SM FEW180 OVC250 16/05 A2995'), null);
  assert.equal(metarTurbulence('EGLL 231750Z 24022G33KT 9999 SCT030 12/06 Q1001').intensity, 'moderate');
  assert.equal(metarTurbulence('KJFK 231751Z 31018G24KT 10SM FEW050 08/M04 A3001').intensity, 'light');
  assert.equal(metarTurbulence('KMIA 231753Z 09012KT 6SM +TSRA BKN020CB 27/24 A2990').intensity, 'severe');
  assert.equal(metarTurbulence('KORD 231751Z 22048G60KT 10SM 08/M04 A2960').intensity, 'severe');
});

test('classify and windDeltaKt', () => {
  const th = { light: 30, moderate: 45, severe: 75 };
  assert.equal(classify(10, th), null);
  assert.equal(classify(30, th), 'light');
  assert.equal(classify(50, th), 'moderate');
  assert.equal(classify(80, th), 'severe');
  assert.equal(Math.round(windDeltaKt(270, 100, 270, 60)), 40);
  assert.equal(Math.round(windDeltaKt(360, 50, 180, 50)), 100); // full reversal
  assert.equal(Math.round(windDeltaKt(355, 80, 5, 80)), 14); // wraps across north correctly
  assert.equal(windDeltaKt(null, 10, 20, 10), null);
});

test('analyseLeg ignores wind/temperature jumps across large altitude changes', () => {
  const climbA = { ident: 'A', altFt: 10000, windDir: 200, windKt: 10, isaDevC: 0, shear: 0 };
  const climbB = { ident: 'B', altFt: 30000, windDir: 280, windKt: 110, isaDevC: 9, shear: 0 };
  assert.equal(analyseLeg(climbA, climbB), null);
  const cruiseB = { ...climbB, altFt: 11000 };
  assert.equal(analyseLeg(climbA, cruiseB).intensity, 'severe');
  assert.equal(analyseLeg(climbA, { ...climbB, shear: 7 }).intensity, 'moderate');
});

test('detectTurbulence on the sample OFP flags jet-stream legs and the TCU at Toulouse', () => {
  const segs = detectTurbulence(parseOfp(SAMPLE));
  const enroute = segs.filter((s) => s.kind === 'enroute');
  assert.ok(enroute.length >= 3, 'expected several en-route segments over the North Atlantic');
  const big = enroute.find((s) => s.from === '49N030W' && s.to === '50N020W');
  assert.ok(big, 'the 70 kt wind shift between 49N030W and 50N020W should be flagged');
  assert.equal(big.intensity, 'moderate');
  assert.ok(big.endSec - big.startSec <= 20 * 60);
  for (const s of enroute) assert.ok(s.startSec < s.endSec);
  // segments are sorted and non-overlapping
  for (let i = 1; i < enroute.length; i++) assert.ok(enroute[i].startSec > enroute[i - 1].endSec);

  const arrival = segs.find((s) => s.kind === 'arrival');
  assert.ok(arrival);
  assert.equal(arrival.intensity, 'light');
  assert.match(arrival.reasons[0], /towering cumulus/);
  assert.equal(segs.find((s) => s.kind === 'departure'), undefined, 'calm Montreal METAR → no departure segment');
});

test('detectTurbulence adds a departure segment for gusty origin weather', () => {
  const raw = structuredClone(SAMPLE);
  raw.origin.metar = 'CYUL 222000Z 26028G42KT 15SM FEW040 09/M02 A2971';
  const dep = detectTurbulence(parseOfp(raw)).find((s) => s.kind === 'departure');
  assert.equal(dep.intensity, 'moderate');
  assert.equal(dep.startSec, 0);
  assert.equal(dep.endSec, 8 * 60);
});

test('parseMetar reads temperature including minus values', () => {
  assert.equal(parseMetar('LFBO 222000Z 27016KT 9999 11/06 Q1024').tempC, 11);
  assert.equal(parseMetar('CYYZ 231800Z 31010KT 15SM M05/M12 A3012').tempC, -5);
  assert.equal(parseMetar('KXYZ 231800Z 31010KT 15SM A3012').tempC, null);
});
