// Who sits where: the passenger mix placed on the aircraft's real seat map, with boarding and
// deboarding order. Deterministic from the flight seed, so it is recomputed (and cached) instead of
// being stored with the flight.
import { cabinLayout } from './aircraft.js';
import { makeRng } from './rng.js';

const cache = new Map();

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Scale the type counts to `n` seats, keeping the total exact. */
function scaledCounts(mix, total, n) {
  const out = {};
  let assigned = 0;
  const keys = Object.keys(mix).filter((k) => k !== 'standard');
  for (const k of keys) {
    out[k] = Math.min(n - assigned, Math.round(((mix[k] || 0) / total) * n));
    assigned += out[k];
  }
  out.standard = n - assigned;
  return out;
}

/**
 * @returns {{ layout: object, occ: { seat: number, id: string, type: string, board: number, deboard: number, rnd: number }[], bySeat: Map<string, number> }}
 * `board`/`deboard` are 0..1 positions in the boarding/deboarding queue; `rnd` seeds per-passenger animation.
 */
export function seatingPlan(state) {
  const key = `${state.id}|${state.seed}|${JSON.stringify(state.pax)}`;
  if (cache.has(key)) return cache.get(key);
  const layout = cabinLayout(state.ofp, { pax: state.pax.total });
  const rng = makeRng((state.seed ^ 0x5eed5eed) >>> 0);
  const seats = layout.seats;
  const n = Math.min(state.pax.total, seats.length);
  const rowIndex = new Map(layout.rows.map((r, i) => [r.row, i]));
  const rowFrac = (s) => rowIndex.get(s.row) / Math.max(1, layout.rows.length - 1);

  // Empty seats: middle seats towards the back go first; premium seats are nearly always sold.
  const scored = seats.map((s, i) => ({ i, score: s.cls === 'J' ? rng() * 0.3 : rng() + (!s.window && !s.aisle ? 0.6 : 0) + rowFrac(s) * 0.4 }));
  scored.sort((a, b) => b.score - a.score);
  const empty = new Set(scored.slice(0, seats.length - n).map((x) => x.i));
  const occupied = seats.map((_, i) => i).filter((i) => !empty.has(i));

  const counts = scaledCounts(state.pax.mix, state.pax.total, n);
  const type = new Map();
  const take = (t) => (counts[t] > 0 ? (counts[t]--, t) : null);

  // Business travellers fill the premium cabin first.
  const prem = shuffle(occupied.filter((i) => seats[i].cls === 'J'), rng);
  for (const i of prem) {
    const t = take('business') || take('standard') || take('nervous') || take('family');
    if (t) type.set(i, t);
  }
  // Families sit together in blocks of 2–4, mostly towards the back.
  const blocks = new Map();
  for (const i of occupied) {
    const s = seats[i];
    if (type.has(i) || s.cls !== 'Y') continue;
    const k = `${s.row}|${s.group}`;
    if (!blocks.has(k)) blocks.set(k, []);
    blocks.get(k).push(i);
  }
  const blockList = [...blocks.values()].map((b) => ({ b, score: rng() + rowFrac(seats[b[0]]) * 0.8 })).sort((a, b) => b.score - a.score).map((x) => x.b);
  for (const b of blockList) {
    if (counts.family <= 0) break;
    const size = Math.min(b.length, counts.family, 2 + Math.floor(rng() * 3));
    if (size < 2 && counts.family > 1) continue;
    for (const i of b.slice(0, size)) type.set(i, take('family'));
  }
  // Leftover business travellers take the front rows; nervous flyers scatter; everyone else fills in.
  const rest = occupied.filter((i) => !type.has(i));
  const jitter = new Map(rest.map((i) => [i, seats[i].x + rng() * layout.rows.length * 0.6]));
  const front = [...rest].sort((a, b) => jitter.get(a) - jitter.get(b));
  for (const i of front) {
    if (counts.business <= 0) break;
    type.set(i, take('business'));
  }
  for (const i of shuffle(occupied.filter((x) => !type.has(x)), rng)) {
    type.set(i, take('nervous') || take('standard') || take('family') || take('business') || 'standard');
  }

  const occ = occupied.map((i) => {
    const s = seats[i];
    const t = type.get(i);
    const f = rowFrac(s);
    // Boarding: premium cabin and families first, then economy by zone from the back.
    let board;
    if (s.cls === 'J' || t === 'family') board = rng() * 0.16;
    else {
      const zone = f > 0.66 ? 0 : f > 0.33 ? 1 : 2;
      board = 0.18 + zone * 0.27 + rng() * 0.27;
    }
    const deboard = s.cls === 'J' ? rng() * 0.06 : 0.06 + f * 0.8 + rng() * 0.14;
    return { seat: i, id: s.id, type: t, board: Math.min(0.99, board), deboard: Math.min(0.99, deboard), rnd: Math.floor(rng() * 2 ** 32) >>> 0 };
  });
  const plan = { layout, occ, bySeat: new Map(occ.map((o, k) => [o.id, k])) };
  cache.set(key, plan);
  if (cache.size > 4) cache.delete(cache.keys().next().value);
  return plan;
}

/** A random occupied seat for a passenger type (or any seat if none of that type is aboard). */
export function seatFor(plan, type, rng) {
  const pool = plan.occ.filter((o) => o.type === type);
  const pick = (pool.length ? pool : plan.occ)[Math.floor(rng() * (pool.length || plan.occ.length))];
  return pick ? pick.id : '1A';
}
