import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOfp } from '../js/simbrief.js';
import {
  createFlight, startBoarding, advancePhase, land, setBelt, setBeltAuto, startService, announce,
  catchUp, timeline, nextStep, delayInfo, announcementStatus, autoBeltWanted, canStartService,
  setAnchor, estimatedPosition, turbulenceOutlook, beltAltitudeTimes,
} from '../js/engine.js';
import { computeReport } from '../js/scoring.js';
import { SAMPLE, MIN } from './helpers.js';

const S = 1000;
const ofp = () => parseOfp(SAMPLE);
const keys = (state) => state.incidents.map((i) => i.key);

/** Board at sched_out - 30 min on the real clock. Returns state + effective timeline. */
function boarded({ seed = 42, late = 0 } = {}) {
  const o = ofp();
  const t0 = o.times.schedOut - 30 * MIN;
  const st = createFlight(o, { now: t0, seed });
  assert.equal(st.anchor.mode, 'absolute');
  startBoarding(st, t0);
  return { st, t0, tl: timeline(st), late };
}

test('a perfect long-haul flight scores Outstanding with no write-ups', () => {
  const { st, t0, tl } = boarded();
  announce(st, 'welcome', t0 + 5 * MIN);
  assert.equal(st.belt.on, false, 'sign off while boarding');

  advancePhase(st, tl.out);
  assert.equal(st.phase, 'TAXI_TAKEOFF');
  assert.equal(st.belt.on, true, 'auto sign on for taxi');
  const T = tl.off;
  advancePhase(st, T);
  assert.equal(st.phase, 'CLIMB_CRUISE');
  const at = (sec) => T + sec * S;

  // Climb — sign on below 10,000 ft AGL (≈ 60 s line-up + 459 s), service blocked.
  assert.equal(canStartService(st, 'hotDrinks').ok, false);
  catchUp(st, at(1900));
  assert.equal(st.belt.on, false, 'auto sign off above 10,000 ft in smooth air');

  startService(st, 'hotDrinks', at(1900)); // done 2620, >20 min before first bump at 4104
  startService(st, 'clear', at(2700));
  startService(st, 'meal', at(5500)); // pauses for the 6836 s segment (sign on from 6536)
  catchUp(st, at(6700));
  assert.equal(st.service.active.paused, true, 'meal pauses while sign is on');
  startService(st, 'clear', at(8100));
  assert.equal(st.service.done.at(-1).item, 'meal');
  startService(st, 'coldDrinks', at(8800));
  startService(st, 'clear', at(9600));
  startService(st, 'snack', at(12400));
  startService(st, 'clear', at(13000));
  catchUp(st, at(13610));
  assert.equal(st.service.dirty, false);

  announce(st, 'topOfDescent', at(22827 - 10 * 60));
  advancePhase(st, at(22827));
  assert.equal(st.phase, 'DESCENT');
  assert.equal(st.belt.on, true, 'still on for the TUPAR → TOD chop');
  announce(st, 'prepareLanding', at(22827 + 300));
  const approach = nextStep(st, at(22900)).at;
  advancePhase(st, approach);
  assert.equal(st.phase, 'LANDING');
  const arrival = st.turbulence.find((s) => s.kind === 'arrival');
  assert.equal(arrival.status, 'active', 'TCU at destination shakes the approach');
  const touchdown = nextStep(st, approach).at;
  land(st, 'smooth', touchdown);
  advancePhase(st, touchdown + tl.taxiInMs);
  assert.equal(st.phase, 'DEBOARDING');
  advancePhase(st, touchdown + tl.taxiInMs + 12 * MIN);
  assert.equal(st.phase, 'COMPLETE');

  const penalties = st.incidents.filter((i) => i.points < 0);
  assert.deepEqual(penalties, [], `unexpected penalties: ${penalties.map((p) => p.key)}`);
  const report = computeReport(st);
  assert.ok(report.score >= 95, `score ${report.score}`);
  assert.equal(report.grade, 'Outstanding');
  assert.deepEqual(report.writeUps, []);
  assert.equal(report.landing, 'smooth');
  assert.ok(report.comments.length >= 2 && report.comments.length <= 5);
  assert.ok(report.comments.every((c) => c.text && c.seat && c.label));
  assert.ok(st.turbulence.filter((s) => s.status === 'done').every((s) => s.beltOffSec === 0));
});

test('a careless flight collects every penalty and a hard-landing write-up', () => {
  const o = ofp();
  const t0 = o.times.schedOut - 6 * 60 * MIN; // far from schedule → re-based to "now"
  const st = createFlight(o, { now: t0, seed: 7 });
  assert.equal(st.anchor.mode, 'relative');
  startBoarding(st, t0);
  const tl = timeline(st);
  assert.equal(tl.out, t0 + 20 * MIN, 'pushback re-based to 20 min after boarding starts');

  // 30 min late off-block, no welcome; belt switched off manually during taxi.
  catchUp(st, tl.out + 25 * MIN);
  assert.ok(st.feed.some((e) => /Delay Apology/.test(e.text)), 'warned about the delay');
  advancePhase(st, tl.out + 30 * MIN);
  setBelt(st, false, tl.out + 31 * MIN);
  assert.equal(st.belt.auto, false);
  const T = tl.out + 45 * MIN;
  advancePhase(st, T);
  assert.ok(keys(st).includes('beltOffTakeoff'));
  assert.ok(keys(st).includes('missedWelcome'));
  const at = (sec) => T + sec * S;

  startService(st, 'hotDrinks', at(3500)); // still pouring when the 4104 s chop arrives
  catchUp(st, at(4200));
  assert.ok(keys(st).includes('hotDrinkSpill'));
  catchUp(st, at(15200));
  assert.ok(keys(st).filter((k) => k === 'turbulenceBeltOff').length >= 3);

  advancePhase(st, at(22827)); // no clear-up, meal/snack/2nd drinks missed
  assert.ok(keys(st).includes('unclearedAtDescent'));
  assert.ok(keys(st).includes('missedServiceRound'));
  advancePhase(st, at(23800)); // no TOD announcement
  assert.ok(keys(st).includes('missedTopOfDescent'));
  land(st, 'hard', at(24300));
  assert.ok(keys(st).includes('beltOffLanding'));
  assert.ok(keys(st).includes('missedPrepareLanding'));
  assert.ok(keys(st).includes('unclearedAtLanding'));
  assert.ok(keys(st).includes('hardLandingScare'));
  advancePhase(st, at(24900));
  advancePhase(st, at(25500));
  assert.equal(st.phase, 'COMPLETE');
  assert.ok(keys(st).includes('missedDelayApology'));
  assert.ok(keys(st).includes('lateness'));

  const r = computeReport(st);
  assert.ok(r.score < 50, `score ${r.score}`);
  assert.ok(['Poor', 'Disastrous'].includes(r.grade));
  assert.ok(r.writeUps.some((w) => /Hard landing/.test(w)));
  assert.ok(r.categories.landing.score <= 20);
  assert.ok(r.delays.arrivalMin > 15);
  assert.ok(r.comments.some((c) => c.mood === 'neg'));
  const business = r.perType.find((p) => p.type === 'business');
  const nervous = r.perType.find((p) => p.type === 'nervous');
  assert.ok(business.satisfaction < 70 && nervous.satisfaction < 70);
});

test('backgrounded app: one big catch-up replays seatbelt and service correctly', () => {
  const { st, tl } = boarded();
  advancePhase(st, tl.out);
  const T = tl.off;
  advancePhase(st, T);
  catchUp(st, T + 1900 * S);
  startService(st, 'meal', T + 5500 * S);
  // Phone sleeps for ~1h until T+9000 s
  const events = catchUp(st, T + 9000 * S);
  const meal = st.service.done.find((d) => d.item === 'meal');
  assert.ok(meal, 'meal completed during catch-up');
  // 1036 s served before the sign came on at 6536, paused until 7562, 464 s more → ~8026
  assert.ok(Math.abs((meal.completedAt - T) / S - 8026) <= 30, `meal completed at ${(meal.completedAt - T) / S}`);
  assert.ok(events.some((e) => /paused/.test(e.text)) && events.some((e) => /resumed/.test(e.text)));
  const onAt = st.belt.log.filter((l) => l.on && l.at > T + 1900 * S).map((l) => (l.at - T) / S);
  assert.ok(onAt.some((s) => Math.abs(s - (4104 - 300)) <= 15), 'sign on 5 min before first segment');
  assert.ok(onAt.some((s) => Math.abs(s - (6836 - 300)) <= 15), 'sign on 5 min before second segment');
});

test('auto seatbelt follows phases, climb and turbulence windows', () => {
  const { st, tl } = boarded();
  assert.equal(autoBeltWanted(st, tl.out - MIN), false);
  advancePhase(st, tl.out);
  assert.equal(autoBeltWanted(st, tl.out + MIN), true);
  const T = tl.off;
  advancePhase(st, T);
  assert.equal(autoBeltWanted(st, T + 5 * MIN), true, 'climbing, below 10,000 ft AGL');
  assert.equal(autoBeltWanted(st, T + 10 * MIN), false, 'above 10,000 ft AGL in smooth air, still climbing');
  assert.equal(autoBeltWanted(st, T + 3000 * S), false, 'smooth cruise');
  assert.equal(autoBeltWanted(st, T + (13922 - 200) * S), true, 'lead into moderate segment');
  setBeltAuto(st, false, T + 3000 * S);
  setBelt(st, true, T + 3001 * S);
  setBeltAuto(st, true, T + 3002 * S);
  assert.equal(st.belt.on, false, 're-enabling Auto applies the rule immediately');
});

test('announcement windows and delay apology eligibility', () => {
  const { st, t0, tl } = boarded();
  let a = announcementStatus(st, t0);
  assert.equal(a.welcome.available, true);
  assert.equal(a.prepareLanding.available, false);
  assert.equal(a.delayApology.available, false);
  assert.equal(a.delayApology.hint, 'on schedule');
  a = announcementStatus(st, tl.out + 6 * MIN); // still boarding, 6 min late
  assert.equal(a.delayApology.available, true);
  announce(st, 'delayApology', tl.out + 6 * MIN);
  assert.ok(st.announcements.delayApology);
  announce(st, 'welcome', tl.out + 7 * MIN);
  announce(st, 'welcome', tl.out + 8 * MIN);
  assert.ok(st.feed.some((e) => /already made/.test(e.text)));

  advancePhase(st, tl.out + 10 * MIN);
  advancePhase(st, tl.out + 30 * MIN);
  const T = tl.out + 30 * MIN;
  assert.equal(announcementStatus(st, T + 2000 * S).topOfDescent.available, false, 'too early for TOD');
  assert.equal(announcementStatus(st, T + (22827 - 600) * S).topOfDescent.available, true);
  assert.equal(delayInfo(st, T).departureMin, 10);
});

test('schedule anchoring can be changed before boarding only', () => {
  const o = ofp();
  const now = o.times.schedOut - 10 * 60 * MIN;
  const st = createFlight(o, { now, seed: 1 });
  assert.equal(st.anchor.mode, 'relative');
  setAnchor(st, 'absolute');
  assert.equal(timeline(st, now).out, o.times.schedOut);
  setAnchor(st, 'relative', 35);
  assert.equal(timeline(st, now).out, now + 35 * MIN);
  startBoarding(st, now);
  assert.equal(setAnchor(st, 'absolute'), false);
});

test('position estimate and turbulence outlook track time since takeoff', () => {
  const { st, tl } = boarded();
  const before = turbulenceOutlook(st, tl.out - MIN);
  assert.ok(before.every((s) => s.etaMs === null || s.etaMs > 0));
  advancePhase(st, tl.out);
  advancePhase(st, tl.off);
  const pos = estimatedPosition(st, tl.off + 7000 * S);
  assert.equal(pos.passed, 'JOOPY');
  assert.equal(pos.next, '49N050W');
  catchUp(st, tl.off + 7000 * S);
  const out = turbulenceOutlook(st, tl.off + 7000 * S);
  assert.equal(out.find((s) => s.status === 'active')?.from, 'JOOPY');
  assert.equal(out.find((s) => s.id === 't0').status, 'done');
  const next = out.find((s) => s.status === 'pending' && s.kind === 'enroute');
  assert.equal(Math.round(next.etaMs / S), 11019 - 7000);
});

test('nextStep suggests SimBrief-derived times for every phase', () => {
  const { st, tl } = boarded();
  assert.equal(nextStep(st, tl.out - MIN).at, tl.out);
  advancePhase(st, tl.out + 3 * MIN);
  assert.equal(nextStep(st, tl.out + 3 * MIN).label, 'Take-off');
  assert.equal(nextStep(st, tl.out + 3 * MIN).at, tl.out + 3 * MIN + tl.taxiOutMs - 60 * S, 'suggested while lining up, a minute before wheels-off');
  advancePhase(st, tl.off);
  assert.equal(nextStep(st, tl.off).at, tl.off + 22827 * S);
  assert.equal(nextStep(st, tl.off).label, 'Top of descent');
});

test('auto seatbelt: on below 10,000 ft AGL, off above it, back on below it in the descent', () => {
  const { st, tl } = boarded();
  advancePhase(st, tl.out);
  const T = tl.off;
  advancePhase(st, T); // Take-off tapped on entering the runway
  const { climbAt } = beltAltitudeTimes(st);
  assert.ok(Math.abs((climbAt - T) / S - (60 + 459)) <= 2, `passes 10,000 ft AGL at T+${(climbAt - T) / S}s`);
  catchUp(st, climbAt - 20 * S);
  assert.equal(st.belt.on, true, 'below 10,000 ft');
  catchUp(st, climbAt + 20 * S);
  assert.equal(st.belt.on, false, 'above 10,000 ft');
  assert.match(st.feed.at(-1).text, /OFF — auto, above 10,000 ft/);

  // Top of descent tapped late, clear of the TUPAR → TOD chop: sign stays off above 10,000 ft.
  const tod = T + 23100 * S;
  advancePhase(st, tod);
  assert.equal(st.phase, 'DESCENT');
  assert.equal(st.belt.on, false, 'descending but still above 10,000 ft AGL');
  const { descentAt } = beltAltitudeTimes(st);
  assert.ok(Math.abs((descentAt - tod) / S - (23582 - 22827)) <= 2, `back through 10,000 ft at TOD+${(descentAt - tod) / S}s`);
  catchUp(st, descentAt - 20 * S);
  assert.equal(st.belt.on, false);
  catchUp(st, descentAt + 20 * S);
  assert.equal(st.belt.on, true, 'below 10,000 ft on the way down');
  assert.match(st.feed.at(-1).text, /ON — auto, below 10,000 ft/);
});

test('auto seatbelt: turbulence above 10,000 ft still switches it on; smooth air above 10,000 ft with it on is penalised', () => {
  const { st, tl } = boarded();
  advancePhase(st, tl.out);
  const T = tl.off;
  advancePhase(st, T);
  catchUp(st, T + (4104 - 200) * S); // 5 min lead into the first chop at 4104 s
  assert.equal(st.belt.on, true, 'on ahead of turbulence above 10,000 ft');
  assert.match(st.feed.filter((e) => e.type === 'belt-on').at(-1).text, /turbulence ahead/);

  const m = boarded();
  advancePhase(m.st, m.tl.out);
  advancePhase(m.st, m.tl.off);
  setBelt(m.st, true, m.tl.off + 1); // manual: left on all the way up
  catchUp(m.st, m.tl.off + 3000 * S);
  const smoothSec = m.st.stats.calmBeltSec;
  assert.ok(Math.abs(smoothSec - (3000 - 519)) <= 30, `smooth air counted from 10,000 ft (${smoothSec}s)`);
});

test('a flight that never climbs above 10,000 ft AGL keeps the sign on and plans no service', () => {
  const raw = structuredClone(SAMPLE);
  for (const f of raw.navlog.fix) f.altitude_feet = String(Math.min(Number(f.altitude_feet), 8000));
  const o = parseOfp(raw);
  const t0 = o.times.schedOut - 30 * MIN;
  const st = createFlight(o, { now: t0, seed: 3 });
  assert.deepEqual(st.plan.rounds, []);
  startBoarding(st, t0);
  const tl = timeline(st);
  advancePhase(st, tl.out);
  advancePhase(st, tl.off);
  catchUp(st, tl.off + 3000 * S);
  assert.equal(st.belt.on, true);
  assert.equal(beltAltitudeTimes(st).climbAt, Infinity);
});
