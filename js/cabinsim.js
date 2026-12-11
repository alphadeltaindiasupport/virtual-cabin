// Top-down cabin scene: where every passenger, crew member and trolley is at a given moment.
// A pure function of the flight state and the clock — no per-frame state — so it survives the phone
// sleeping, matches the engine exactly (service progress, seatbelt sign, turbulence, phases), and can
// be tested in Node. Visual only: nothing here affects scoring.
import { CONFIG } from './config.js';
import { timeline, serviceProgress, MIN } from './engine.js';
import { seatingPlan } from './seating.js';
import { crewCount } from './facts.js';
import { SERVICE_ITEMS } from './service.js';

const SEC = 1000;
const WALK = 0.9; // seat pitches per second along the aisle
const STOW_SEC = 6; // standing in the aisle stowing bags before sitting down
const SIT_SEC = 1.5; // shuffling from the aisle into the seat
const LAV_BLOCK_MS = 12 * MIN; // each passenger may make one lavatory trip per block...
const LAV_CHANCE = 0.045; // ...with this chance, if the seatbelt sign is off when they get up
const LAV_INSIDE_SEC = 100;
const CREW_WALK_BLOCK_MS = 15 * MIN; // idle crew stroll the aisle about once per block
const DEMO_MS = 3 * MIN; // safety demonstration after pushback
const CHECK_MS = 3 * MIN; // cabin check walk after the sign comes on for landing
const SHAKE = { light: 0.12, moderate: 0.26, severe: 0.45 };

/** Deterministic 0..1 from two integers. */
export function hash01(a, b) {
  let h = (a ^ Math.imul((b + 0x9e3779b9) | 0, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const segLen = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const pathLen = (pts) => pts.slice(1).reduce((s, p, i) => s + segLen(pts[i], p), 0);

/** Point `dist` units along a polyline. */
function along(pts, dist) {
  let d = Math.max(0, dist);
  for (let i = 1; i < pts.length; i++) {
    const l = segLen(pts[i - 1], pts[i]);
    if (d <= l) {
      const f = l ? d / l : 1;
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
    }
    d -= l;
  }
  return pts.at(-1);
}

/** Seatbelt sign at time t, from the belt log (sorted by time). */
export function beltAt(state, t) {
  const log = state.belt.log;
  let lo = 0;
  let hi = log.length - 1;
  let on = false;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (log[mid].at <= t) {
      on = log[mid].on;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return on;
}

function boardingDoorFor(L, seat) {
  return L.boardingDoors.length > 1 && seat.cls === 'Y' ? L.boardingDoors[1] : L.boardingDoors[0];
}

/** Nearest lavatory reachable from this aisle. */
function lavFor(L, seat) {
  let best = null;
  for (const lav of L.lavs) {
    const centre = lav.zone.y1 < L.aisles[0] && lav.zone.y0 > L.aisles.at(-1);
    const aisleY = centre ? seat.aisleY : lav.aisleY;
    if (aisleY !== seat.aisleY) continue;
    const d = Math.abs(lav.x - seat.x);
    if (!best || d < best.d) best = { lav, d, aisleY };
  }
  return best;
}

const outside = (L) => L.width / 2 + 1.2;

/**
 * When the trolleys reach a seat: 0..1 of the round's progress. Two trolleys per aisle work from the
 * front and the back of the cabin towards the middle, so the middle rows are served last.
 */
export function serveOrder(L, seat) {
  const mid = (L.cabin.x0 + L.cabin.x1) / 2;
  const fromFront = (seat.x - 0.3 - (L.cabin.x0 + 0.4)) / Math.max(0.1, mid - L.cabin.x0 - 0.4);
  const fromRear = (L.cabin.x1 - 0.4 - 0.3 - seat.x) / Math.max(0.1, L.cabin.x1 - mid - 0.4);
  return Math.max(0, Math.min(1, Math.min(fromFront, fromRear)));
}

/**
 * The cabin at `now`.
 * @returns {{
 *   layout: object, pax: { x: number, y: number, type: string, seat: number, seated: boolean, hidden: boolean }[],
 *   crew: { x: number, y: number, seated: boolean }[], trolleys: { x: number, y: number, kind: string }[],
 *   trays: Uint8Array, lavBusy: Set<number>, shake: number, beltOn: boolean, bridge: boolean, moving: boolean, status: string
 * }}
 */
export function cabinScene(state, now) {
  const plan = seatingPlan(state);
  const L = plan.layout;
  const seats = L.seats;
  const a = state.actual;
  const phase = state.phase;
  const tl = timeline(state, now);
  const beltOn = state.belt.on;
  const pax = [];
  const crew = [];
  const trolleys = [];
  const trays = new Uint8Array(plan.occ.length);
  const lavBusy = new Set();
  let moving = false;
  let seatedCount = 0;
  let aboard = 0;
  let up = 0;

  const seatedAt = (o) => {
    const s = seats[o.seat];
    return { x: s.x, y: s.y, type: o.type, seat: o.seat, seated: true, hidden: false };
  };
  const walker = (o, x, y, hidden = false) => {
    moving = true;
    return { x, y, type: o.type, seat: o.seat, seated: false, hidden };
  };

  // ---------------------------------------------------------------- passengers
  const airborneCabin = phase === 'CLIMB_CRUISE' || phase === 'DESCENT';
  for (const o of plan.occ) {
    const s = seats[o.seat];
    if (phase === 'BOARDING' && a.boarding) {
      const dur = Math.min(40 * MIN, Math.max(5 * MIN, tl.out - a.boarding - 3 * MIN));
      const t = (now - (a.boarding + o.board * dur)) / SEC;
      if (t < 0) {
        pax.push({ x: 0, y: 0, type: o.type, seat: o.seat, seated: false, hidden: true });
        continue;
      }
      aboard++;
      const door = boardingDoorFor(L, s);
      const path = [[door, outside(L)], [door, s.aisleY], [s.x, s.aisleY]];
      const walkT = pathLen(path) / WALK;
      if (t < walkT) {
        const [x, y] = along(path, t * WALK);
        pax.push(walker(o, x, y, y > L.width / 2));
      } else if (t < walkT + STOW_SEC) pax.push(walker(o, s.x, s.aisleY));
      else if (t < walkT + STOW_SEC + SIT_SEC) {
        const f = (t - walkT - STOW_SEC) / SIT_SEC;
        pax.push(walker(o, s.x, s.aisleY + (s.y - s.aisleY) * f));
      } else {
        pax.push(seatedAt(o));
        seatedCount++;
      }
      continue;
    }
    if (phase === 'DEBOARDING' && a.in) {
      const dur = Math.max(4 * MIN, CONFIG.schedule.deboardingMin * 0.75 * MIN);
      const t = (now - (a.in + 40 * SEC + o.deboard * dur)) / SEC;
      if (t < 0) {
        pax.push(seatedAt(o));
        aboard++;
        continue;
      }
      const door = boardingDoorFor(L, s);
      const path = [[s.x, s.y], [s.x, s.aisleY], [door, s.aisleY], [door, outside(L)]];
      const d = t * WALK;
      if (d >= pathLen(path)) {
        pax.push({ x: 0, y: 0, type: o.type, seat: o.seat, seated: false, hidden: true });
        continue;
      }
      aboard++;
      const [x, y] = along(path, d);
      pax.push(walker(o, x, y, y > L.width / 2));
      continue;
    }
    aboard++;
    // Lavatory trips in the air: only if the sign was off when they got up.
    if (airborneCabin && a.off) {
      let trip = null;
      const b = Math.floor(now / LAV_BLOCK_MS);
      for (const blk of [b, b - 1]) {
        if (hash01(o.rnd, blk) >= LAV_CHANCE) continue;
        const start = blk * LAV_BLOCK_MS + hash01(o.rnd ^ 0x51ed, blk) * (LAV_BLOCK_MS - 5 * MIN);
        if (start > now || start < a.off || beltAt(state, start)) continue;
        const target = lavFor(L, s);
        if (!target) continue;
        const go = [[s.x, s.y], [s.x, s.aisleY], [target.lav.x, target.aisleY]];
        const goT = pathLen(go) / WALK;
        const t = (now - start) / SEC;
        if (t < goT) trip = along(go, t * WALK);
        else if (t < goT + LAV_INSIDE_SEC) {
          lavBusy.add(L.lavs.indexOf(target.lav));
          trip = 'inside';
        } else if (t < goT * 2 + LAV_INSIDE_SEC) trip = along([...go].reverse(), (t - goT - LAV_INSIDE_SEC) * WALK);
        if (trip) break;
      }
      if (trip === 'inside') {
        up++;
        pax.push({ x: 0, y: 0, type: o.type, seat: o.seat, seated: false, hidden: true });
        continue;
      }
      if (trip) {
        up++;
        pax.push(walker(o, trip[0], trip[1]));
        continue;
      }
    }
    pax.push(seatedAt(o));
    seatedCount++;
  }

  // ---------------------------------------------------------------- service: trolleys and trays
  const svc = state.service.active;
  const cabinMid = (L.cabin.x0 + L.cabin.x1) / 2;
  if (svc && phase === 'CLIMB_CRUISE') {
    const p = serviceProgress(state);
    const front = L.cabin.x0 + 0.4 + p * (cabinMid - L.cabin.x0 - 0.4);
    const rear = L.cabin.x1 - 0.4 - p * (L.cabin.x1 - cabinMid - 0.4);
    const kind = svc.round;
    for (const y of L.aisles) trolleys.push({ x: front, y, kind }, { x: rear, y, kind });
    if (!svc.paused) moving = true;
    // Trays already out from an earlier round that hasn't been cleared yet.
    const lastDone = state.service.done.at(-1);
    const trayOut = !!lastDone && lastDone.round !== 'clear';
    plan.occ.forEach((o, i) => {
      const covered = serveOrder(L, seats[o.seat]) <= p;
      if (kind === 'clear') trays[i] = covered ? 0 : 1;
      else trays[i] = covered || trayOut ? 1 : 0;
    });
  } else if (state.service.dirty && state.service.done.length) {
    trays.fill(1);
  }

  // ---------------------------------------------------------------- crew
  const nCrew = crewCount(L.seatCount);
  const js = L.jumpseats;
  const galleys = L.galleys.length ? L.galleys : [{ x0: L.cabin.x0 - 1, x1: L.cabin.x0, y0: 0, y1: 0 }];
  const station = (i) => js[i % js.length];
  const aisleOf = (i) => L.aisles[i % L.aisles.length];
  const galleyStand = (i) => {
    const g = galleys[i % galleys.length];
    const y = L.aisles.reduce((best, ay) => (Math.abs(ay - (g.y0 + g.y1) / 2) < Math.abs(best - (g.y0 + g.y1) / 2) ? ay : best), L.aisles[0]);
    return { x: (g.x0 + g.x1) / 2, y: (y + (g.y0 + g.y1) / 2) / 2 };
  };
  const lastBeltOn = [...state.belt.log].reverse().find((e) => e.on)?.at ?? null;
  const serving = svc && !svc.paused && phase === 'CLIMB_CRUISE' && !beltOn;
  for (let i = 0; i < nCrew; i++) {
    const seat = station(i);
    const sitting = { x: seat.x, y: seat.y, seated: true };
    if (phase === 'BOARDING' || phase === 'DEBOARDING') {
      // One greets at each boarding door; the rest help with bags in the aisles.
      const door = L.boardingDoors[i % L.boardingDoors.length];
      if (i < L.boardingDoors.length) crew.push({ x: door + 0.5, y: L.aisles[0] + 0.55, seated: false });
      else crew.push({ x: L.cabin.x0 + ((i + 0.5) / nCrew) * (L.cabin.x1 - L.cabin.x0), y: aisleOf(i), seated: false });
    } else if (phase === 'TAXI_TAKEOFF' && a.out && now - a.out < DEMO_MS) {
      const k = Math.floor(i / L.aisles.length);
      const per = Math.ceil(nCrew / L.aisles.length);
      crew.push({ x: L.cabin.x0 + ((k + 0.5) / per) * (L.cabin.x1 - L.cabin.x0), y: aisleOf(i), seated: false });
    } else if (serving && i < trolleys.length) {
      const tr = trolleys[i];
      crew.push({ x: tr.x + (tr.x < cabinMid ? -0.75 : 0.75), y: tr.y, seated: false });
      moving = true;
    } else if (phase === 'DESCENT' && beltOn && lastBeltOn && now - lastBeltOn < CHECK_MS) {
      // Cabin check: down the aisle and back.
      const f = (now - lastBeltOn) / CHECK_MS;
      const span = L.cabin.x1 - L.cabin.x0;
      const half = Math.ceil(nCrew / 2);
      const start = i < half ? L.cabin.x0 : L.cabin.x1;
      const dir = i < half ? 1 : -1;
      const reach = (f < 0.5 ? f * 2 : (1 - f) * 2) * span * 0.5;
      crew.push({ x: start + dir * reach, y: aisleOf(i), seated: false });
      moving = true;
    } else if (airborneCabin && !beltOn) {
      const blk = Math.floor(now / CREW_WALK_BLOCK_MS);
      const walkStart = blk * CREW_WALK_BLOCK_MS + hash01(i + 77, blk) * (CREW_WALK_BLOCK_MS - 3 * MIN);
      const t = (now - walkStart) / SEC;
      const g = galleyStand(i);
      const span = L.cabin.x1 - L.cabin.x0;
      const walkT = span / WALK;
      if (t >= 0 && t < walkT * 2) {
        const from = g.x < cabinMid ? L.cabin.x0 : L.cabin.x1;
        const dir = g.x < cabinMid ? 1 : -1;
        crew.push({ x: from + dir * (t < walkT ? t : walkT * 2 - t) * WALK, y: aisleOf(i), seated: false });
        moving = true;
      } else crew.push({ ...g, seated: false });
    } else crew.push(sitting);
  }

  // ---------------------------------------------------------------- status
  const turb = state.turbulence.find((s) => s.status === 'active');
  let status;
  const total = plan.occ.length;
  if (phase === 'BOARDING') status = aboard === 0 ? `Boarding · ${total} passengers at the gate` : `Boarding · ${seatedCount}/${total} seated`;
  else if (phase === 'TAXI_TAKEOFF') status = a.out && now - a.out < DEMO_MS ? 'Safety demonstration' : 'Cabin secure for take-off';
  else if (phase === 'CLIMB_CRUISE') {
    if (svc) status = `${SERVICE_ITEMS[svc.item].label} · ${Math.floor(serviceProgress(state) * 100)}%${svc.paused ? ' · paused' : ''}`;
    else if (beltOn) status = turb ? 'Turbulence · everyone seated' : 'Seatbelt sign on · everyone seated';
    else status = up ? `${up} passenger${up > 1 ? 's' : ''} up and about` : 'Seatbelt sign off';
  } else if (phase === 'DESCENT') status = beltOn ? 'Cabin secure for landing' : `Descending · ${up} up and about`;
  else if (phase === 'LANDING') status = state.landing ? 'Taxiing to the gate' : 'Final approach · cabin secure';
  else if (phase === 'DEBOARDING') status = aboard ? `Deboarding · ${aboard} still aboard` : 'Cabin empty';
  else status = '';

  return {
    layout: L,
    plan,
    pax,
    crew,
    trolleys,
    trays,
    lavBusy,
    shake: turb ? SHAKE[turb.intensity] || 0 : 0,
    beltOn,
    bridge: phase === 'BOARDING' || phase === 'DEBOARDING',
    moving,
    status,
  };
}
