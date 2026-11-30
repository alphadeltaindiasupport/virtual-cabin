import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUrl, fetchOfp, parseOfp, SimbriefError, str, num } from '../js/simbrief.js';
import { SAMPLE } from './helpers.js';

test('parseOfp extracts route, times, aircraft and pax from the sample OFP', () => {
  const ofp = parseOfp(SAMPLE);
  assert.equal(ofp.origin.icao, 'CYUL');
  assert.equal(ofp.destination.icao, 'LFBO');
  assert.equal(ofp.callsign, 'ACA878');
  assert.equal(ofp.aircraft.icao, 'A21N');
  assert.equal(ofp.aircraft.reg, 'C-GXAN');
  assert.equal(ofp.pax, 182);
  assert.equal(ofp.cruiseFl, 330);
  assert.equal(ofp.maxFl, 350);
  assert.match(ofp.route, /^DCT SUXET/);
  assert.equal(ofp.times.schedOut, 1795390200 * 1000);
  assert.equal(ofp.times.schedOff, 1795391400 * 1000);
  assert.equal(ofp.times.schedOn, 1795415820 * 1000);
  assert.equal(ofp.times.schedIn, 1795416300 * 1000);
  assert.equal(ofp.times.estEnrouteSec, 24312);
  assert.equal(ofp.times.taxiOutSec, 1200);
  assert.equal(ofp.times.taxiInSec, 480);
  assert.equal(ofp.tocSec, 1887);
  assert.equal(ofp.todSec, 22827);
  assert.match(ofp.destination.metar, /TCU/);
  assert.doesNotMatch(ofp.destination.metar, /\n/);
});

test('parseOfp maps navlog fixes with winds, temps and shear', () => {
  const ofp = parseOfp(SAMPLE);
  assert.equal(ofp.fixes.length, 30);
  const first = ofp.fixes[0];
  assert.deepEqual(
    { ident: first.ident, stage: first.stage, altFt: first.altFt, windDir: first.windDir, windKt: first.windKt, oatC: first.oatC, timeSec: first.timeSec },
    { ident: 'SUXET', stage: 'CLB', altFt: 13200, windDir: 228, windKt: 28, oatC: -7, timeSec: 601 },
  );
  assert.equal(ofp.fixes.at(-1).ident, 'LFBO');
});

test('parseOfp tolerates a single-fix navlog object and empty {} fields', () => {
  const raw = structuredClone(SAMPLE);
  raw.navlog.fix = raw.navlog.fix[0];
  raw.aircraft.reg = {};
  raw.weights = {};
  raw.general.passengers = '150';
  const ofp = parseOfp(raw);
  assert.equal(ofp.fixes.length, 1);
  assert.equal(ofp.aircraft.reg, null);
  assert.equal(ofp.pax, 150);
});

test('parseOfp rejects data that is not an OFP', () => {
  assert.throws(() => parseOfp(null), (e) => e instanceof SimbriefError && e.code === 'parse');
  assert.throws(() => parseOfp({ fetch: { status: 'Success' } }), (e) => e.code === 'parse');
  const noTimes = structuredClone(SAMPLE);
  noTimes.times = { sched_out: {}, est_time_enroute: {} };
  assert.throws(() => parseOfp(noTimes), (e) => e.code === 'parse');
});

test('str/num normalise SimBrief empty objects', () => {
  assert.equal(str({}), null);
  assert.equal(str('  '), null);
  assert.equal(num('12'), 12);
  assert.equal(num('abc'), null);
});

test('buildUrl picks username vs userid', () => {
  assert.match(buildUrl('captainjoe'), /\?username=captainjoe&json=1$/);
  assert.match(buildUrl('  123456 '), /\?userid=123456&json=1$/);
  assert.match(buildUrl('a b'), /username=a%20b/);
});

// ------------------------------------------------------------------ fetch error handling

const response = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

test('fetchOfp returns a parsed plan on success', async () => {
  let calledUrl;
  const ofp = await fetchOfp('captainjoe', {
    online: true,
    fetchImpl: async (url) => {
      calledUrl = url;
      return response(200, SAMPLE);
    },
  });
  assert.match(calledUrl, /username=captainjoe/);
  assert.equal(ofp.destination.icao, 'LFBO');
});

test('fetchOfp: empty input and offline are reported before any request', async () => {
  await assert.rejects(fetchOfp('   ', { online: true }), (e) => e.code === 'empty');
  await assert.rejects(fetchOfp('joe', { online: false }), (e) => e.code === 'offline');
});

test('fetchOfp: unknown user (HTTP 400 + JSON status) → notfound', async () => {
  const body = { fetch: { userid: '', status: 'Error: Unknown UserID' } };
  await assert.rejects(
    fetchOfp('nobody', { online: true, fetchImpl: async () => response(400, body) }),
    (e) => e instanceof SimbriefError && e.code === 'notfound' && /Pilot ID/.test(e.message),
  );
});

test('fetchOfp: numeric input falls back to username lookup when the ID is unknown', async () => {
  const urls = [];
  const ofp = await fetchOfp('777', {
    online: true,
    fetchImpl: async (url) => {
      urls.push(url);
      return url.includes('userid=') ? response(400, { fetch: { status: 'Error: Unknown UserID' } }) : response(200, SAMPLE);
    },
  });
  assert.equal(urls.length, 2);
  assert.match(urls[1], /username=777/);
  assert.equal(ofp.origin.icao, 'CYUL');
});

test('fetchOfp: network/CORS failure → clear network error', async () => {
  await assert.rejects(
    fetchOfp('joe', { online: true, fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }),
    (e) => e.code === 'network' && /CORS/.test(e.message) && /JSON file/.test(e.message),
  );
});

test('fetchOfp: timeout aborts and reports', async () => {
  const hang = (url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  await assert.rejects(fetchOfp('joe', { online: true, fetchImpl: hang, timeoutMs: 20 }), (e) => e.code === 'timeout');
});

test('fetchOfp: server error and garbage bodies', async () => {
  await assert.rejects(fetchOfp('joe', { online: true, fetchImpl: async () => response(503, '<html>down</html>') }), (e) => e.code === 'http' && /503/.test(e.message));
  await assert.rejects(fetchOfp('joe', { online: true, fetchImpl: async () => response(200, 'not json') }), (e) => e.code === 'parse');
  await assert.rejects(
    fetchOfp('joe', { online: true, fetchImpl: async () => response(200, { fetch: { status: 'Error: Something odd' } }) }),
    (e) => e.code === 'http' && /Something odd/.test(e.message),
  );
});
