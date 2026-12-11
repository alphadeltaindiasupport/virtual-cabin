// Passenger mood: how every passenger feels at any moment of the flight, 0–100 (content ≈ 80).
//
// A pure function of the flight's history up to that moment, like the cabin map: it survives the
// phone sleeping, can be sampled back in time for the report, and is testable in Node. Nothing in
// the state is mood-specific; everything is derived from what the engine already records.
//
// Moods move with
//   • the flight situation — nerves before take-off and on approach, turbulence (worse with the sign
//     off, and worse each time for nervous flyers), delays and apologies, the seatbelt sign left on
//     in smooth air, announcements, the landing, getting close to the destination;
//   • the environment — weather at either end, a stuffy cabin at the gate on a hot day, night
//     flights, early flights before the coffee comes round;
//   • each passenger's own experience — when the trolley actually reached *their* row, how long since
//     they last ate, used trays left on their table, an incident nearby; good moments build goodwill
//     (a small lift that also softens later bad news), incidents leave a grudge;
//   • their neighbours — complaints and cheer spread a few rows (unhappy families with tired kids most).
// Each passenger also has a temperament and a sensitivity of their own. All numbers: CONFIG.mood.
import { CONFIG } from './config.js';
import { timeline, beltAltitudeTimes, segmentWindow, MIN } from './engine.js';
import { seatingPlan } from './seating.js';
import { flightFacts } from './facts.js';
import { beltAt, hash01, serveOrder } from './cabinsim.js';
import { fmtDuration } from './format.js';

const SEC = 1000;
const HOUR = 60 * MIN;

/** Everything that moves a passenger's mood. The report and the cabin card label them. */
export const MOOD_KEYS = ['fear', 'turbulence', 'hunger', 'served', 'trays', 'restless', 'calm', 'cramped', 'delay', 'announce', 'landing', 'arrival', 'weather', 'heat', 'tired', 'coffee', 'incident', 'memory'];
const K = Object.fromEntries(MOOD_KEYS.map((k, i) => [k, i]));
const NK = MOOD_KEYS.length;
const TYPES = Object.keys(CONFIG.passengers.types);

const fade = (dt, min) => (dt < 0 ? 0 : Math.exp(-dt / (min * MIN)));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const happened = (v, t) => v !== null && v !== undefined && v <= t;
const localHour = (ms, tz) => {
  const d = new Date(ms + (tz || 0) * HOUR);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
};
const inHours = (h, from, to) => (from <= to ? h >= from && h < to : h >= from || h < to);

/** A face for a mood, for the ticker and the cabin map. */
export const moodFace = (m) => (m >= 85 ? '😊' : m >= 72 ? '🙂' : m >= 58 ? '😐' : m >= 45 ? '😟' : '😠');
/** good / mid / bad, for colours. */
export const moodTone = (m) => (m >= 75 ? 'good' : m >= 58 ? 'mid' : 'bad');

// Per-type multipliers for each effect, 1 unless CONFIG.mood.types says otherwise.
const FACTORS = Object.fromEntries(TYPES.map((t) => {
  const f = new Float64Array(NK).fill(1);
  for (const [k, v] of Object.entries(CONFIG.mood.types[t] || {})) if (k in K) f[K[k]] = v;
  return [t, f];
}));

// ------------------------------------------------------------------ per-flight preparation

/** Changes whenever the flight's history does; everything cached here is keyed on it. */
function historyKey(state) {
  const a = state.actual;
  return [
    state.id, state.seed, JSON.stringify(state.pax), state.phaseLog.length, state.belt.log.length, state.incidents.length,
    state.service.done.length, state.service.abandoned.length, state.service.active?.startedAt ?? '',
    state.turbulence.map((s) => `${s.status[0]}${s.startedAt ?? ''}`).join(','),
    Object.values(state.announcements).map((v) => v || 0).join(','), state.landing?.rating ?? '', state.landing?.at ?? '',
    a.boarding, a.out, a.off, a.tod, a.approach, a.on, a.in, a.done,
  ].join('|');
}

let prepCache = { key: null, value: null };

/** History sizes; if none shrank, the change was new events appended at the end of the flight. */
const historySizes = (state) => [state.phaseLog.length, state.belt.log.length, state.incidents.length, state.service.done.length, state.service.abandoned.length, Object.values(state.announcements).filter(Boolean).length];

function prepare(state) {
  const key = historyKey(state);
  if (prepCache.key === key) return prepCache.value;
  const flightKey = `${state.id}|${state.seed}|${JSON.stringify(state.pax)}`;
  const sizes = historySizes(state);
  const M = CONFIG.mood;
  const plan = seatingPlan(state);
  const L = plan.layout;
  const n = plan.occ.length;
  const facts = flightFacts(state);
  const typeIdx = new Uint8Array(n);
  const temper = new Float32Array(n);
  const sens = new Float32Array(n);
  const premium = new Uint8Array(n);
  const order = new Float32Array(n);
  const rowOf = new Int32Array(n);
  const rowIndex = new Map(L.rows.map((r, i) => [r.row, i]));
  plan.occ.forEach((o, i) => {
    const s = L.seats[o.seat];
    typeIdx[i] = Math.max(0, TYPES.indexOf(o.type));
    temper[i] = (hash01(o.rnd, 7001) - 0.5) * 2 * M.temperament;
    sens[i] = M.sensitivity[0] + hash01(o.rnd, 7002) * (M.sensitivity[1] - M.sensitivity[0]);
    premium[i] = s.cls === 'J' ? 1 : 0;
    order[i] = serveOrder(L, s);
    rowOf[i] = rowIndex.get(s.row) ?? 0;
  });
  // Finished and abandoned rounds: a passenger at serve order q got theirs at start + q × rate.
  const rounds = [];
  for (const d of state.service.done) rounds.push({ round: d.round, hot: d.hot, start: d.startedAt, rate: Math.max(SEC, d.completedAt - d.startedAt), maxP: 1 });
  for (const d of state.service.abandoned) {
    const p = Math.min(1, d.elapsedSec / d.durationSec);
    if (p > 0) rounds.push({ round: d.round, hot: d.hot, start: d.startedAt, rate: Math.max(SEC, (d.abandonedAt - d.startedAt) / p), maxP: p });
  }
  const { climbAt, descentAt } = beltAltitudeTimes(state);
  const value = {
    plan, L, n, typeIdx, temper, sens, premium, order, rowOf, rows: L.rows.length, rounds,
    tl: timeline(state), climbAt, descentAt,
    origWx: facts.origWx, destWx: facts.destWx, origTemp: facts.origTemp, origin: facts.origin, dest: facts.dest,
  };
  prepCache = { key, value };
  evalCache.clear();
  // New events only ever land at the end of the flight (the engine records them as time passes), so
  // samples from before the last few minutes are still right. After an undo, start again.
  const appended = seriesCache.flightKey === flightKey && sizes.every((n, i) => n >= seriesCache.sizes[i]);
  if (appended) {
    const keepBefore = Math.min(seriesCache.lastTick, state.lastTick) - 30 * SEC;
    for (const g of [...seriesCache.points.keys()]) if (g >= keepBefore) seriesCache.points.delete(g);
    seriesCache.sizes = sizes;
  } else seriesCache = { flightKey, sizes, lastTick: state.lastTick, points: new Map() };
  summaryCache = { key: null, value: null };
  return value;
}

/** The round in progress, with its rate so far (pauses included). */
function activeRound(state) {
  const s = state.service.active;
  if (!s || s.elapsedSec <= 0) return null;
  const p = Math.min(1, s.elapsedSec / s.durationSec);
  return { round: s.round, hot: s.hot, start: s.startedAt, rate: Math.max(SEC, (state.lastTick - s.startedAt) / p), maxP: p };
}

// ------------------------------------------------------------------ what the whole cabin shares

function phaseAt(state, t) {
  let ph = 'BOARDING';
  for (const e of state.phaseLog) {
    if (e.at <= t) ph = e.phase;
    else break;
  }
  return ph;
}

/** Effects every passenger shares at time t (before type scaling), plus what's needed to label them. */
function cabinAt(state, P, t) {
  const M = CONFIG.mood;
  const a = state.actual;
  const G = new Float64Array(NK);
  const lineUp = CONFIG.seatbelt.lineUpSec * SEC;
  const off = happened(a.off, t) ? a.off : null;
  const on = happened(a.on, t) ? a.on : null;
  const airborne = off !== null && on === null;
  const beltOn = beltAt(state, t);
  const info = { t, phase: phaseAt(state, t), airborne, beltOn };
  let goodwill = 0;

  // Nerves: before the doors close, through taxi and take-off, and on approach.
  const thunder = P.origWx === 'thunder' ? M.fear.thunder : 0;
  if (!happened(a.out, t)) {
    G[K.fear] = -(M.fear.boarding + thunder);
    info.fear = 'boarding';
  } else if (off === null || t < off + lineUp) {
    G[K.fear] = -(M.fear.takeoff + thunder);
    info.fear = 'takeoff';
  } else {
    G[K.fear] = -M.fear.takeoff * fade(t - off - lineUp, M.fear.takeoffFadeMin);
    info.fear = 'takeoff';
  }
  if (happened(a.approach, t) && on === null) {
    G[K.fear] -= M.fear.approach;
    info.fear = 'approach';
  }

  // Turbulence: the bump in progress, and the shake-up from earlier ones fading. Nervous flyers get
  // more sensitive each time; a sign that was off makes everything worse.
  const T = M.turbulence;
  let turb = 0;
  for (const s of state.turbulence) {
    if (!happened(s.startedAt, t)) continue;
    const before = state.turbulence.filter((x) => x !== s && x.endedAt !== null && x.endedAt <= s.startedAt).length;
    const base = T[s.intensity] * Math.min(T.sensitizeMax, 1 + T.sensitize * before);
    const end = s.endedAt ?? (s.status === 'active' ? Infinity : s.startedAt);
    if (t < end) {
      turb -= base * (beltOn ? 1 : T.signOff);
      info.turb = s;
      info.turbUnsafe = !beltOn;
    } else {
      const unsafe = s.beltOffSec >= CONFIG.turbulence.beltOffToleranceSec;
      turb -= base * (unsafe ? T.signOff : 1) * T.linger * fade(t - end, T.lingerMin);
      if (!unsafe && t - end <= 60 * MIN) goodwill++; // the crew had everyone buckled in
      info.turbLater = info.turbLater || s;
    }
  }
  G[K.turbulence] = turb;

  // Seatbelt sign on in smooth air above 10,000 ft: minutes of it in the last while.
  if (off !== null) {
    const R = M.restless;
    const lead = CONFIG.seatbelt.autoLeadMin * MIN;
    const trail = CONFIG.seatbelt.autoTrailMin * MIN;
    const windows = state.turbulence.filter((s) => s.status !== 'skipped').map((s) => segmentWindow(state, s)).filter(Boolean);
    let calm = 0;
    for (let k = 0; k < R.windowMin; k += 2) {
      const s = t - k * MIN;
      if (s < off) break;
      if (on !== null && s >= on) continue;
      const above = P.climbAt !== null && s >= P.climbAt && (P.descentAt === null || s < P.descentAt);
      if (!above || !beltAt(state, s)) continue;
      if (windows.some((w) => s >= w.start - lead && s <= w.end + trail)) continue;
      calm += 2;
    }
    G[K.restless] = -Math.min(R.max, R.perMin * Math.max(0, calm - R.graceMin));
    info.calmMin = calm;
  }
  if (airborne && beltOn && !info.turb) G[K.calm] = M.calm;

  // A long time in the seat.
  if (off !== null && !happened(a.in, t)) {
    const h = (Math.min(t, on ?? t) - off) / HOUR;
    G[K.cramped] = -Math.min(M.cramped.max, M.cramped.perHour * Math.max(0, h - M.cramped.afterHours));
  }

  // Delays, as passengers experience them: waiting past the departure time at the gate, then the
  // departure delay, then the arrival delay once down.
  let late;
  if (!happened(a.out, t)) late = (t - P.tl.out) / MIN;
  else if (on === null) late = (a.out - P.tl.out) / MIN;
  else late = ((happened(a.in, t) ? a.in : on + P.tl.taxiInMs) - P.tl.in) / MIN;
  const apologized = happened(state.announcements.delayApology, t);
  let d = -Math.min(M.delay.max, M.delay.perMin * Math.max(0, late - CONFIG.delay.graceMin));
  if (apologized) d *= M.delay.apologyFactor;
  if (on !== null && late < -CONFIG.delay.graceMin) d += M.delay.earlyLift;
  G[K.delay] = d;
  info.late = late;
  info.apologized = apologized;

  // Announcements reassure for a while; silence before take-off doesn't.
  for (const key of ['welcome', 'topOfDescent', 'prepareLanding', 'delayApology']) {
    const at = state.announcements[key];
    if (!happened(at, t)) continue;
    G[K.announce] += M.announce[key] * fade(t - at, M.announce.fadeMin);
    goodwill++;
  }
  if (!happened(state.announcements.welcome, t) && happened(a.out, t) && (off === null || t < off + 30 * MIN)) {
    G[K.announce] -= M.announce.missedWelcome;
    info.noWelcome = true;
  }

  // The landing.
  if (state.landing && happened(state.landing.at, t) && M.landing[state.landing.rating] !== undefined) {
    const r = state.landing.rating;
    G[K.landing] = M.landing[r] * fade(t - state.landing.at, M.landing.fadeMin) + (M.landing.lasting[r] || 0);
    if (r === 'smooth') goodwill++;
    info.landing = r;
  }

  // Getting there.
  if (happened(a.in, t)) {
    G[K.arrival] = M.arrival.deboarding;
    info.arrived = true;
  } else if (happened(a.tod, t)) G[K.arrival] = M.arrival.descent * Math.min(1, (t - a.tod) / (10 * MIN));

  // Weather at the origin while still there; at the destination from the top of descent.
  if (off === null || t < off + 5 * MIN) {
    G[K.weather] = M.weather.origin[P.origWx] || 0;
    info.wx = { kind: P.origWx, place: P.origin };
  } else if (happened(a.tod, t)) {
    G[K.weather] = M.weather.dest[P.destWx] || 0;
    info.wx = { kind: P.destWx, place: P.dest };
  }
  if (!happened(a.out, t) && P.origTemp !== null && P.origTemp !== undefined) {
    const ramp = Math.min(1, 0.4 + (t - a.boarding) / (15 * MIN));
    if (P.origTemp >= M.heat.hotC) G[K.heat] = M.heat.hot * ramp;
    else if (P.origTemp <= M.heat.coldC) G[K.heat] = M.heat.cold;
    info.temp = P.origTemp;
  }

  // Local time: tired on night flights, craving coffee on early ones.
  const tz = happened(a.tod, t) ? state.ofp.times.destTzHours : state.ofp.times.origTzHours;
  const hour = localHour(t, tz);
  info.night = inHours(hour, M.night.from, M.night.to);
  if (info.night && on === null) G[K.tired] = -M.night.tired;
  info.coffeeTime = inHours(hour, M.coffee.from, M.coffee.to) && on === null;

  // Incidents fade, but leave a grudge.
  let grudge = 0;
  let worst = 0;
  for (const i of state.incidents) {
    const v = M.incidents[i.key];
    if (!v || i.at > t) continue;
    const now = v * fade(t - i.at, M.incidentFadeMin);
    G[K.incident] += now;
    grudge += M.memory.grudgePerIncident;
    if (now < worst) {
      worst = now;
      info.incident = i; // the one weighing most right now
    }
  }
  G[K.memory] = -Math.min(M.memory.grudgeMax, grudge);

  const doneRounds = state.service.done.filter((r) => r.round !== 'clear' && r.completedAt <= t);
  info.lastService = doneRounds.at(-1)?.completedAt ?? null;
  return { G, goodwill, info };
}

// ------------------------------------------------------------------ one passenger

/**
 * Writes passenger i's contributions (after type scaling and their sensitivity) into `out`;
 * returns their mood before neighbours have their say.
 */
function paxAt(state, P, C, rounds, i, t, out, meta = null) {
  const M = CONFIG.mood;
  const F = FACTORS[TYPES[P.typeIdx[i]]];
  const q = P.order[i];

  // Their own service: what they had and when.
  let fullUntil = state.actual.boarding + M.hunger.boardingFullMin * MIN;
  let lastServed = -Infinity;
  let lastCleared = -Infinity;
  let served = 0;
  let lift = 0;
  let hadHot = false;
  for (const r of rounds) {
    if (q > r.maxP) continue;
    const at = r.start + q * r.rate;
    if (at > t) continue;
    if (r.round === 'clear') {
      lastCleared = Math.max(lastCleared, at);
      continue;
    }
    served++;
    lastServed = Math.max(lastServed, at);
    fullUntil = Math.max(fullUntil, at + (M.hunger.fullMin[r.round] || 60) * MIN);
    lift += (r.hot ? M.served.hot : M.served[r.round] || 0) * fade(t - at, M.served.fadeMin);
    if (r.hot) hadHot = true;
  }
  const hungry = Math.max(0, t - fullUntil) / HOUR * (C.info.night ? M.hunger.nightFactor : 1);
  if (meta) Object.assign(meta, { lastServed: Number.isFinite(lastServed) ? lastServed : null, served, hadHot });

  const goodwill = Math.min(M.memory.goodwillMax, (C.goodwill + served) * M.memory.goodwillPerEvent);
  const soften = P.sens[i] * (1 - M.memory.resilience * goodwill);
  let gain = 0;
  let loss = 0;
  for (let k = 0; k < NK; k++) {
    let v;
    if (k === K.hunger) v = -Math.min(M.hunger.max, M.hunger.perHour * hungry);
    else if (k === K.served) v = lift;
    else if (k === K.trays) v = lastServed > lastCleared ? -Math.min(M.trays.max, M.trays.perMin * Math.max(0, (t - lastServed) / MIN - M.trays.afterMin)) : 0;
    else if (k === K.coffee) v = C.info.coffeeTime && !hadHot ? -M.coffee.penalty : 0;
    else v = C.G[k];
    if (k === K.cramped && P.premium[i]) v *= M.cramped.premiumFactor;
    v *= F[k];
    if (v < 0) v *= soften;
    if (k === K.memory) v += goodwill;
    out[k] = v;
    if (v < 0) loss += v;
    else gain += v;
  }
  // Diminishing returns on stacked bad news, so the cabin never pins at zero.
  if (loss < 0) {
    const soft = -M.saturation * (1 - Math.exp(loss / M.saturation));
    const f = soft / loss;
    for (let k = 0; k < NK; k++) if (out[k] < 0) out[k] *= f;
    loss = soft;
  }
  return M.base + P.temper[i] + (P.premium[i] ? M.premiumComfort : 0) + gain + loss;
}

// ------------------------------------------------------------------ the whole cabin

const evalCache = new Map();

/**
 * Every passenger's mood at time t.
 * @returns {{ at: number, pax: Float32Array, avg: number, byType: Record<string, number|null>, comps: Float64Array, info: object }}
 * `pax` follows seatingPlan(state).occ; `comps` is the cabin-average contribution of each MOOD_KEYS entry.
 */
function evaluate(state, t) {
  const P = prepare(state);
  const ck = Math.round(t / SEC);
  if (evalCache.has(ck)) return evalCache.get(ck);
  const M = CONFIG.mood;
  const C = cabinAt(state, P, t);
  const active = activeRound(state);
  const rounds = active && active.start <= t ? [...P.rounds, active] : P.rounds;
  const n = P.n;
  const own = new Float32Array(n);
  const comps = new Float64Array(NK);
  const tmp = new Float64Array(NK);
  for (let i = 0; i < n; i++) {
    own[i] = clamp(paxAt(state, P, C, rounds, i, t, tmp), 0, 100);
    for (let k = 0; k < NK; k++) comps[k] += tmp[k];
  }
  // Neighbours: the rows in front and behind (and their own row) pull a passenger's mood their way.
  const rowSum = new Float64Array(P.rows + 2);
  const rowW = new Float64Array(P.rows + 2);
  const familyIdx = TYPES.indexOf('family');
  const weight = (i) => (P.typeIdx[i] === familyIdx && own[i] < 65 ? M.unhappyFamilyWeight : 1);
  for (let i = 0; i < n; i++) {
    const w = weight(i);
    rowSum[P.rowOf[i] + 1] += own[i] * w;
    rowW[P.rowOf[i] + 1] += w;
  }
  const pax = new Float32Array(n);
  const sums = Object.fromEntries(TYPES.map((x) => [x, [0, 0]]));
  let total = 0;
  for (let i = 0; i < n; i++) {
    const r = P.rowOf[i] + 1;
    const w = weight(i);
    const S = rowSum[r - 1] + rowSum[r] + rowSum[r + 1] - own[i] * w;
    const W = rowW[r - 1] + rowW[r] + rowW[r + 1] - w;
    const m = W > 0 ? (1 - M.neighbours) * own[i] + M.neighbours * (S / W) : own[i];
    pax[i] = clamp(m, 0, 100);
    total += pax[i];
    const s = sums[TYPES[P.typeIdx[i]]];
    s[0] += pax[i];
    s[1]++;
  }
  for (let k = 0; k < NK; k++) comps[k] /= Math.max(1, n);
  const byType = Object.fromEntries(TYPES.map((x) => [x, sums[x][1] ? sums[x][0] / sums[x][1] : null]));
  const res = { at: t, pax, avg: n ? total / n : M.base, byType, comps, info: C.info, cabin: C, rounds };
  evalCache.set(ck, res);
  if (evalCache.size > 12) evalCache.delete(evalCache.keys().next().value);
  return res;
}

// ------------------------------------------------------------------ labels

const WX_WORDS = { thunder: 'Thunderstorms', snow: 'Snow', rain: 'Rain', drizzle: 'Drizzle', fog: 'Fog', clear: 'Sunshine', mist: 'Mist', cloudy: 'Cloud' };

/** Plain-words reason for a mood effect at the moment `info` describes. */
export function moodLabel(key, value, info) {
  const t = info.t;
  switch (key) {
    case 'fear': return info.fear === 'approach' ? 'Landing nerves' : info.fear === 'takeoff' ? 'Take-off nerves' : 'Pre-flight nerves';
    case 'turbulence': return info.turb ? `Turbulence ${info.turb.from} → ${info.turb.to}${info.turbUnsafe ? ' with the sign off' : ''}` : 'Still shaken by the turbulence';
    case 'hunger': return info.lastService ? `Hungry — nothing served for ${fmtDuration(t - info.lastService)}` : 'Hungry — no service yet';
    case 'served': return 'Enjoying the service';
    case 'trays': return 'Used trays still on the tables';
    case 'restless': return `Seatbelt sign on in smooth air for ${Math.round(info.calmMin || 0)} min`;
    case 'calm': return 'Nervous flyers reassured by the seatbelt sign';
    case 'cramped': return 'Long flight — getting stiff';
    case 'delay': {
      if (value > 0) return 'Arrived early';
      const late = Math.round(info.late);
      return `Running ${late} min late${!info.apologized && late >= CONFIG.delay.apologyEligibleMin ? ' — no apology yet' : info.apologized ? ' (apology made)' : ''}`;
    }
    case 'announce': return value >= 0 ? 'Reassured by the crew\'s announcements' : 'Nobody has welcomed them aboard';
    case 'landing': return `${CONFIG.landing.ratings[info.landing]?.label || 'The'} landing`;
    case 'arrival': return info.arrived ? 'Arrived' : 'Nearly there';
    case 'weather': return info.wx ? `${WX_WORDS[info.wx.kind] || 'Weather'} in ${info.wx.place}` : 'The weather';
    case 'heat': return value < 0 && info.temp >= CONFIG.mood.heat.hotC ? `Stuffy cabin — ${info.temp}°C outside` : 'Chilly cabin at the gate';
    case 'tired': return 'Night flight — tired';
    case 'coffee': return 'Waiting for their morning coffee';
    case 'incident': return info.incident ? CONFIG.penalties[info.incident.key]?.label || 'An incident' : 'An incident';
    case 'memory': return value >= 0 ? 'Goodwill from earlier in the flight' : 'Still annoyed about earlier';
    default: return key;
  }
}

/** The biggest reasons the cabin feels the way it does, most important first. */
function driversOf(res, min = 0.8) {
  return MOOD_KEYS.map((key, k) => ({ key, value: res.comps[k] }))
    .filter((d) => Math.abs(d.value) >= min)
    .sort((x, y) => Math.abs(y.value) - Math.abs(x.value))
    .map((d) => ({ ...d, value: Math.round(d.value * 10) / 10, label: moodLabel(d.key, d.value, res.info) }));
}

// ------------------------------------------------------------------ public API

/**
 * The cabin's mood now: average, per type, per passenger, the trend over the last few minutes and
 * what's driving it. Null before boarding.
 */
export function cabinMood(state, now = state.lastTick) {
  if (!state?.started || !state.actual.boarding) return null;
  const t = Math.min(now, state.actual.done ?? now);
  const res = evaluate(state, t);
  const back = t - CONFIG.mood.trendMin * MIN;
  const trend = back >= state.actual.boarding ? res.avg - evaluate(state, back).avg : 0;
  return {
    at: t,
    avg: res.avg,
    value: Math.round(res.avg),
    tone: moodTone(res.avg),
    face: moodFace(res.avg),
    trend: Math.round(trend * 10) / 10,
    byType: res.byType,
    pax: res.pax,
    drivers: driversOf(res),
  };
}

/** One passenger's mood now, with what's moving it most. */
export function passengerMood(state, now, seatId) {
  if (!state?.started || !state.actual.boarding) return null;
  const P = prepare(state);
  const i = P.plan.bySeat.get(seatId);
  if (i === undefined) return null;
  const t = Math.min(now, state.actual.done ?? now);
  const res = evaluate(state, t);
  const out = new Float64Array(NK);
  const meta = {};
  paxAt(state, P, res.cabin, res.rounds, i, t, out, meta);
  const drivers = MOOD_KEYS.map((key, k) => ({ key, value: out[k] })).filter((d) => Math.abs(d.value) >= 0.8)
    .sort((x, y) => Math.abs(y.value) - Math.abs(x.value))
    .map((d) => ({ ...d, label: moodLabel(d.key, d.value, res.info) }));
  const m = res.pax[i];
  return { seat: seatId, type: P.plan.occ[i].type, mood: m, face: moodFace(m), tone: moodTone(m), drivers, info: res.info, ...meta };
}

let seriesCache = { flightKey: null, sizes: [], lastTick: 0, points: new Map() };

/** Mood samples every CONFIG.mood.score.sampleMin from the start of boarding to `upTo`. */
export function moodSeries(state, upTo = state.lastTick) {
  if (!state?.started || !state.actual.boarding) return [];
  prepare(state); // resets the sample cache if the flight's history changed
  const a = state.actual;
  const end = Math.max(a.boarding, Math.min(upTo, a.done ?? upTo));
  const step = CONFIG.mood.score.sampleMin * MIN;
  const pts = [];
  seriesCache.lastTick = Math.max(seriesCache.lastTick, state.lastTick);
  for (let g = a.boarding; g < end; g += step) {
    if (!seriesCache.points.has(g)) {
      const r = evaluate(state, g);
      seriesCache.points.set(g, { at: g, avg: r.avg, byType: r.byType, pax: r.pax, drivers: driversOf(r, 0.5) });
    }
    pts.push(seriesCache.points.get(g));
  }
  const last = evaluate(state, end);
  pts.push({ at: end, avg: last.avg, byType: last.byType, pax: last.pax, drivers: driversOf(last, 0.5) });
  return pts;
}

let summaryCache = { key: null, value: null };

/**
 * How the flight felt, for scoring and the report. Per passenger type (and per passenger) a blend
 * of the average mood, the end and the lowest moment (people remember the worst bit and how it
 * ended). Null before boarding.
 */
export function moodSummary(state, upTo = state.lastTick) {
  if (!state?.started || !state.actual.boarding) return null;
  const pts = moodSeries(state, upTo);
  const key = `${prepCache.key}|${pts.at(-1).at}`;
  if (summaryCache.key === key) return summaryCache.value;
  const W = CONFIG.mood.score;
  const blend = (vals) => {
    const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
    return W.average * avg + W.end * vals.at(-1) + W.lowest * Math.min(...vals);
  };
  const avgs = pts.map((p) => p.avg);
  let lo = 0;
  let hi = 0;
  avgs.forEach((v, i) => {
    if (v < avgs[lo]) lo = i;
    if (v > avgs[hi]) hi = i;
  });
  const byType = {};
  for (const t of TYPES) {
    const vals = pts.map((p) => p.byType[t]).filter((v) => v !== null);
    byType[t] = vals.length ? Math.round(blend(vals)) : null;
  }
  const n = pts[0].pax.length;
  const perPax = new Float32Array(n);
  const lowAt = new Array(n);
  for (let i = 0; i < n; i++) {
    const vals = pts.map((p) => p.pax[i]);
    perPax[i] = blend(vals);
    let k = 0;
    vals.forEach((v, j) => {
      if (v < vals[k]) k = j;
    });
    lowAt[i] = pts[k].at;
  }
  const worst = pts[lo].drivers.find((d) => d.value < 0);
  const value = {
    score: Math.round(blend(avgs)),
    avg: Math.round(avgs.reduce((s, v) => s + v, 0) / avgs.length),
    end: Math.round(avgs.at(-1)),
    low: { value: Math.round(avgs[lo]), at: pts[lo].at, reason: worst?.label ?? null },
    high: { value: Math.round(avgs[hi]), at: pts[hi].at },
    byType,
    perPax,
    lowAt,
    start: pts[0].at,
    stepMin: W.sampleMin,
    series: avgs.map((v) => Math.round(v)),
    times: pts.map((p) => p.at),
  };
  summaryCache = { key, value };
  return value;
}
