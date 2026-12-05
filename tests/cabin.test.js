import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOfp } from '../js/simbrief.js';
import { createFlight, startBoarding, advancePhase, land, setBelt, setBeltAuto, startService, catchUp, timeline } from '../js/engine.js';
import { cabinLayout, KNOWN_TYPES } from '../js/aircraft.js';
import { seatingPlan } from '../js/seating.js';
import { flightCast, seatStory, PURPOSES } from '../js/cast.js';
import { cabinScene } from '../js/cabinsim.js';
import { cabinThoughts } from '../js/thoughts.js';
import { buildComments } from '../js/comments.js';
import { categoryScores, satisfactionByType, overallScore } from '../js/scoring.js';
import { SAMPLE, MIN } from './helpers.js';

const S = 1000;
const ofpFor = (icao, maxPax = 0, name = '') => ({ aircraft: { icao, maxPax, name } });

function flight({ seed = 7, icao = null, pax = null, castAvoid } = {}) {
  const raw = structuredClone(SAMPLE);
  if (icao) {
    raw.aircraft.icaocode = icao;
    raw.aircraft.icao_code = icao;
    raw.aircraft.max_passengers = String(pax);
    raw.weights.pax_count = String(pax);
    raw.weights.pax_count_actual = String(pax);
    raw.general.passengers = String(pax);
  }
  const o = parseOfp(raw);
  const t0 = o.times.schedOut - 30 * MIN;
  const st = createFlight(o, { now: t0, seed, castAvoid });
  startBoarding(st, t0);
  return { st, t0, tl: timeline(st) };
}

// ------------------------------------------------------------------ aircraft layouts

test('cabin layouts follow the SimBrief type: seat counts, abreast, letters, no row 13', () => {
  const cases = [
    ['A21N', 182, 'A321neo', 6, false],
    ['B738', 189, '737-800', 6, false],
    ['B77W', 396, '777-300ER', 10, true],
    ['A359', 325, 'A350-900', 9, true],
    ['DH8D', 78, 'Dash 8 Q400', 4, false],
    ['E190', 100, 'E190', 4, false],
    ['A388', 500, 'A380', 10, true],
  ];
  for (const [icao, seats, name, abreast, wide] of cases) {
    const L = cabinLayout(ofpFor(icao, seats));
    assert.equal(L.seatCount, seats, `${icao} seats`);
    assert.equal(L.name, name);
    assert.equal(L.wide, wide, `${icao} wide-body`);
    assert.equal(L.aisles.length, wide ? 2 : 1, `${icao} aisles`);
    const econRow = L.rows.find((r) => r.cls === 'Y').row;
    assert.equal(L.seats.filter((s) => s.row === econRow).length, abreast, `${icao} economy abreast`);
    assert.ok(!L.rows.some((r) => r.row === 13), `${icao} skips row 13`);
    assert.equal(new Set(L.seats.map((s) => s.id)).size, L.seats.length, `${icao} unique seat ids`);
    for (const s of L.seats) {
      assert.match(s.id, /^\d{1,2}[A-K]$/);
      assert.ok(Math.abs(s.y) + s.w / 2 <= L.interior / 2 + 1e-9, `${icao} ${s.id} inside the fuselage`);
      assert.ok(s.x > L.cabin.x0 && s.x < L.cabin.x1, `${icao} ${s.id} inside the cabin`);
      assert.ok(L.aisles.includes(s.aisleY));
    }
    assert.ok(L.doors.length >= 2 && L.lavs.length >= 2 && L.galleys.length >= 1, `${icao} has doors, lavs and a galley`);
    assert.ok(L.length > L.cabin.x1 && L.cabin.x0 > L.nose);
  }
  // Window seats are A and the last letter; the A side is the aircraft's left (positive y).
  const L = cabinLayout(ofpFor('A21N', 182));
  const row = L.seats.filter((s) => s.row === 10);
  assert.deepEqual(row.map((s) => s.letter), ['A', 'B', 'C', 'D', 'E', 'F']);
  assert.ok(row[0].y > 0 && row[0].window && row.at(-1).window);
  assert.ok(row[2].aisle && row[3].aisle && !row[1].aisle);
});

test('unknown or missing types fall back to a sensible layout sized by passengers', () => {
  assert.equal(cabinLayout(ofpFor('ZZZZ', 150)).family, 'narrow');
  assert.equal(cabinLayout(ofpFor('ZZZZ', 50)).family, 'turboprop');
  assert.equal(cabinLayout(ofpFor('ZZZZ', 90)).family, 'ejet');
  assert.equal(cabinLayout(ofpFor('ZZZZ', 350)).wide, true);
  assert.equal(cabinLayout({}).seatCount, 150);
  // More passengers than the type's seats: the cabin grows rather than leaving people standing.
  assert.ok(cabinLayout(ofpFor('A320', 0), { pax: 200 }).seatCount >= 200);
  assert.ok(KNOWN_TYPES.length >= 75);
});

// ------------------------------------------------------------------ seating and cast

test('seating plan puts the passenger mix in real seats, deterministically', () => {
  const { st } = flight();
  const plan = seatingPlan(st);
  assert.equal(plan.occ.length, st.pax.total);
  const byType = {};
  for (const o of plan.occ) byType[o.type] = (byType[o.type] || 0) + 1;
  assert.deepEqual(byType, Object.fromEntries(Object.entries(st.pax.mix).filter(([, n]) => n > 0)));
  assert.equal(new Set(plan.occ.map((o) => o.seat)).size, plan.occ.length, 'one passenger per seat');
  for (const o of plan.occ) {
    assert.equal(plan.layout.seats[o.seat].id, o.id);
    assert.equal(plan.bySeat.get(o.id), plan.occ.indexOf(o));
    assert.ok(o.board >= 0 && o.board <= 1 && o.deboard >= 0 && o.deboard <= 1);
  }
  const again = seatingPlan(structuredClone(st));
  assert.deepEqual(again.occ.map((o) => o.id), plan.occ.map((o) => o.id));
});

test('the cast sits in occupied seats, covers every passenger type and changes from flight to flight', () => {
  const { st } = flight({ seed: 11 });
  const plan = seatingPlan(st);
  const cast = flightCast(st);
  assert.ok(cast.length >= 8 && cast.length <= 16, `cast of ${cast.length}`);
  for (const m of cast) {
    const k = plan.bySeat.get(m.seat);
    assert.ok(k !== undefined, `${m.seat} is occupied`);
    assert.equal(plan.occ[k].type, m.type, 'cast member matches the passenger type in that seat');
  }
  for (const [t, n] of Object.entries(st.pax.mix)) if (n > 0) assert.ok(cast.some((m) => m.type === t), `${t} in the cast`);
  assert.equal(new Set(cast.map((m) => m.name)).size, cast.length, 'unique names');
  assert.equal(new Set(cast.map((m) => m.purpose)).size, cast.length, 'unique storylines');

  const m = cast[0];
  assert.match(seatStory(st, m.seat), new RegExp(`^${m.name}, ${m.seat} — `));
  assert.doesNotMatch(seatStory(st, m.seat), /[{}]/);
  const other = plan.occ.find((o) => !cast.some((c) => c.seat === o.id));
  assert.match(seatStory(st, other.id), /^Seat \w+ · /);

  // Storylines used on recent flights are mostly avoided next time.
  const used = cast.map((x) => x.purpose);
  const next = flightCast(flight({ seed: 12, castAvoid: used }).st);
  const repeats = next.filter((x) => used.includes(x.purpose)).length;
  assert.ok(repeats <= Math.ceil(next.length / 4), `${repeats} of ${next.length} storylines repeated`);
  assert.ok(PURPOSES.length >= 35);
});

test('thoughts differ between flights on the same route and follow named passengers', () => {
  const lines = (seed) => {
    const { st, tl } = flight({ seed });
    advancePhase(st, tl.out);
    advancePhase(st, tl.off);
    const out = new Set();
    for (const min of [40, 90, 150, 200]) {
      catchUp(st, tl.off + min * MIN);
      for (let salt = 0; salt < 3; salt++) for (const t of cabinThoughts(st, tl.off + min * MIN, { salt })) out.add(t.text);
    }
    return { out, st };
  };
  const a = lines(101);
  const b = lines(202);
  const shared = [...a.out].filter((t) => b.out.has(t)).length;
  assert.ok(shared / a.out.size < 0.45, `${shared} of ${a.out.size} lines shared between two flights`);
  const named = cabinThoughts(a.st, a.st.lastTick, { count: 6 }).filter((t) => t.name);
  assert.ok(named.length >= 2, 'cast members speak by name');
});

test('report comments come from real seats, with cast names', () => {
  const { st, tl } = flight({ seed: 5 });
  advancePhase(st, tl.out);
  advancePhase(st, tl.off);
  catchUp(st, tl.off + 3 * 3600 * S);
  const cats = categoryScores(st);
  const overall = overallScore(satisfactionByType(cats, st.pax));
  const list = buildComments(st, cats, overall);
  const plan = seatingPlan(st);
  assert.ok(list.length >= 2);
  for (const c of list) assert.ok(plan.bySeat.has(c.seat), `comment from occupied seat ${c.seat}`);
});

// ------------------------------------------------------------------ cabin scene

test('cabin scene: boarding fills the cabin from the door, then everyone is seated for taxi', () => {
  const { st, t0, tl } = flight();
  const total = seatingPlan(st).occ.length;
  const start = cabinScene(st, t0 + 10 * S);
  assert.equal(start.pax.filter((p) => p.seated).length, 0, 'nobody seated yet');
  assert.ok(start.bridge, 'jet bridge attached');
  assert.match(start.status, /Boarding/);

  const mid = cabinScene(st, t0 + 12 * MIN);
  const seated = mid.pax.filter((p) => p.seated).length;
  const walking = mid.pax.filter((p) => !p.seated && !p.hidden);
  assert.ok(seated > total * 0.2 && seated < total * 0.8, `${seated}/${total} seated mid-boarding`);
  assert.ok(walking.length >= 1 && mid.moving, 'someone is walking down the aisle');
  for (const p of walking) assert.ok(Math.abs(p.y) <= mid.layout.width / 2 + 1.3);
  assert.match(mid.status, new RegExp(`${seated}/${total} seated`));

  advancePhase(st, tl.out);
  const taxi = cabinScene(st, tl.out + 30 * S);
  assert.equal(taxi.pax.filter((p) => p.seated).length, total, 'all seated after pushback');
  assert.equal(taxi.bridge, false);
  assert.match(taxi.status, /Safety demonstration/);
  assert.ok(taxi.crew.every((c) => !c.seated), 'crew up for the demo');
  assert.match(cabinScene(st, tl.out + 10 * MIN).status, /Cabin secure/);
  assert.ok(cabinScene(st, tl.out + 10 * MIN).crew.every((c) => c.seated), 'crew strapped in for take-off');
});

test('cabin scene: trolleys work from both ends while serving; trays follow the trolleys', () => {
  const { st, tl } = flight();
  advancePhase(st, tl.out);
  advancePhase(st, tl.off);
  const t = tl.off + 30 * MIN;
  catchUp(st, t);
  assert.equal(st.belt.on, false);
  startService(st, 'meal', t);
  catchUp(st, t + 2 * MIN);
  const early = cabinScene(st, t + 2 * MIN);
  assert.equal(early.trolleys.length, 2 * early.layout.aisles.length);
  assert.ok(early.trolleys.some((tr) => tr.x < (early.layout.cabin.x0 + early.layout.cabin.x1) / 2), 'one from the front');
  assert.ok(early.trolleys.some((tr) => tr.x > (early.layout.cabin.x0 + early.layout.cabin.x1) / 2), 'one from the back');
  const servedEarly = early.trays.reduce((s, v) => s + v, 0);
  catchUp(st, t + 12 * MIN);
  const later = cabinScene(st, t + 12 * MIN);
  const servedLater = later.trays.reduce((s, v) => s + v, 0);
  assert.ok(servedLater > servedEarly, `trays out: ${servedEarly} → ${servedLater}`);
  assert.match(later.status, /Meal service · \d+%/);
  assert.ok(later.crew.filter((c) => !c.seated).length >= 2, 'crew pushing the trolleys');
});

test('cabin scene: nobody leaves their seat while the sign is on; turbulence shakes the cabin', () => {
  const { st, tl } = flight();
  advancePhase(st, tl.out);
  advancePhase(st, tl.off);
  setBeltAuto(st, false, tl.off + 20 * MIN);
  setBelt(st, true, tl.off + 20 * MIN);
  for (let m = 25; m < 200; m += 1) {
    const sc = cabinScene(st, tl.off + m * MIN);
    assert.equal(sc.pax.filter((p) => !p.seated).length, 0, `everyone seated at +${m} min with the sign on`);
    assert.equal(sc.lavBusy.size, 0);
  }
  setBelt(st, false, tl.off + 200 * MIN);
  let up = 0;
  for (let m = 205; m < 260; m += 1) up += cabinScene(st, tl.off + m * MIN).pax.filter((p) => !p.seated).length;
  assert.ok(up > 0, 'passengers stretch their legs once the sign is off');

  setBeltAuto(st, true, tl.off + 260 * MIN);
  catchUp(st, tl.off + 4104 * S + MIN);
  const turb = st.turbulence.find((s) => s.status === 'active');
  if (turb) assert.ok(cabinScene(st, tl.off + 4104 * S + MIN).shake > 0);
});

test('cabin scene: deboarding empties the cabin through the door', () => {
  const { st, tl } = flight();
  advancePhase(st, tl.out);
  advancePhase(st, tl.off);
  advancePhase(st, tl.off + tl.todMs);
  advancePhase(st, tl.on - 8 * MIN);
  land(st, 'smooth', tl.on);
  advancePhase(st, tl.in);
  assert.equal(st.phase, 'DEBOARDING');
  const total = seatingPlan(st).occ.length;
  const first = cabinScene(st, tl.in + 20 * S);
  assert.equal(first.pax.filter((p) => p.seated).length, total, 'seated until the door opens');
  const mid = cabinScene(st, tl.in + 3 * MIN);
  const aboard = mid.pax.filter((p) => !p.hidden).length;
  assert.ok(aboard > 0 && aboard < total, `${aboard} still aboard`);
  assert.match(mid.status, /Deboarding · \d+ still aboard/);
  const end = cabinScene(st, tl.in + 30 * MIN);
  assert.equal(end.pax.filter((p) => !p.hidden).length, 0);
  assert.equal(end.status, 'Cabin empty');
});

test('cabin scene works for other aircraft: wide-body twin aisles, turboprops', () => {
  for (const [icao, pax] of [['B77W', 350], ['DH8D', 70], ['CRJ9', 76]]) {
    const { st, t0, tl } = flight({ icao, pax });
    assert.equal(seatingPlan(st).layout.icao, icao);
    const sc = cabinScene(st, t0 + 15 * MIN);
    assert.equal(sc.pax.length, pax);
    for (const p of sc.pax.filter((x) => !x.hidden)) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `${icao} positions are numbers`);
    advancePhase(st, tl.out);
    advancePhase(st, tl.off);
    catchUp(st, tl.off + 30 * MIN);
    startService(st, 'hotDrinks', tl.off + 30 * MIN);
    assert.equal(cabinScene(st, tl.off + 32 * MIN).trolleys.length, 2 * sc.layout.aisles.length, `${icao} trolleys per aisle`);
  }
});
