// Flight engine: the cabin state machine. Every function takes `now` (ms) explicitly so the whole
// flight can be simulated in tests. State is a plain JSON-serialisable object, mutated in place.
//
// Time model: phases change only when the pilot taps. Between taps the cabin is simulated in fixed
// steps (CONFIG.simulation.stepSec) from `lastTick` to `now`, so if the phone sleeps for an hour the
// seatbelt sign, service progress and turbulence are replayed correctly when the app wakes up.

import { CONFIG, PHASES, PHASE_LABELS } from './config.js';
import { detectTurbulence } from './turbulence.js';
import { servicePlan, planProgress, SERVICE_ITEMS, ROUND_LABELS } from './service.js';
import { generatePassengers } from './passengers.js';
import { makeRng, hashString } from './rng.js';
import { altitudeCrossings } from './profile.js';

export const MIN = 60_000;
const SEC = 1000;

// ------------------------------------------------------------------ creation & schedule

export function defaultAnchorMode(ofp, now, config = CONFIG) {
  const diffMin = Math.abs(ofp.times.schedOut - now) / MIN;
  return diffMin <= config.schedule.autoAbsoluteWindowMin ? 'absolute' : 'relative';
}

export function createFlight(ofp, { now, seed, castAvoid = [] } = {}) {
  if (!Number.isFinite(now)) throw new Error('createFlight needs `now`');
  const flightSeed = seed ?? hashString(`${ofp.id}:${now}`);
  const rng = makeRng(flightSeed);
  const paxTotal = ofp.pax || ofp.aircraft?.maxPax || CONFIG.passengers.defaultCount;
  return {
    v: 1,
    id: `${ofp.id}-${now}`,
    createdAt: now,
    seed: flightSeed,
    ofp,
    started: false,
    anchor: { mode: defaultAnchorMode(ofp, now), leadMin: CONFIG.schedule.relativeLeadMin, offsetMs: 0 },
    pax: generatePassengers(paxTotal, rng),
    castAvoid: castAvoid.slice(-60), // passenger stories from recent flights, used less often
    plan: servicePlan(ofp),
    turbulence: detectTurbulence(ofp).map((s) => ({ ...s, status: 'pending', beltOffSec: 0, startedAt: null, endedAt: null })),
    phase: 'BOARDING',
    phaseLog: [],
    actual: { boarding: null, out: null, off: null, tod: null, approach: null, on: null, in: null, done: null },
    belt: { on: false, auto: true, log: [] },
    service: { active: null, done: [], abandoned: [], dirty: false },
    announcements: { welcome: null, topOfDescent: null, prepareLanding: null, delayApology: null },
    incidents: [],
    writeUps: [],
    feed: [],
    landing: null,
    stats: { calmBeltSec: 0, calmWarned: false, maxDelayMin: 0, delayWarned: false },
    lastTick: now,
    report: null,
  };
}

/** Choose real-clock or re-based schedule. Only allowed before boarding starts. */
export function setAnchor(state, mode, leadMin = state.anchor.leadMin) {
  if (state.started) return false;
  state.anchor.mode = mode === 'absolute' ? 'absolute' : 'relative';
  state.anchor.leadMin = Math.max(0, Math.min(240, Number(leadMin) || 0));
  return true;
}

function anchorOffset(state, now) {
  if (state.anchor.mode === 'absolute') return 0;
  return now + state.anchor.leadMin * MIN - state.ofp.times.schedOut;
}

/** Effective schedule (SimBrief times shifted by the anchor) and planned durations. */
export function timeline(state, now = state.lastTick) {
  const t = state.ofp.times;
  const off = state.started ? state.anchor.offsetMs : anchorOffset(state, now);
  const enrouteMs = t.estEnrouteSec * SEC;
  const tocMs = (state.ofp.tocSec ?? CONFIG.schedule.fallbackTocMin * 60) * SEC;
  const todMs = (state.ofp.todSec ?? Math.max(t.estEnrouteSec / 2, t.estEnrouteSec - CONFIG.schedule.fallbackTodBeforeOnMin * 60)) * SEC;
  return {
    out: t.schedOut + off,
    off: t.schedOff + off,
    on: t.schedOn + off,
    in: t.schedIn + off,
    taxiOutMs: t.taxiOutSec * SEC,
    taxiInMs: t.taxiInSec * SEC,
    enrouteMs,
    tocMs: Math.min(tocMs, todMs),
    todMs,
    approachLeadMs: Math.min(CONFIG.schedule.approachLeadMin * MIN, Math.max(MIN, enrouteMs - todMs) / 2),
  };
}

export function startBoarding(state, now) {
  if (state.started) return [];
  state.anchor.offsetMs = anchorOffset(state, now);
  state.started = true;
  state.actual.boarding = now;
  state.phaseLog.push({ phase: 'BOARDING', at: now });
  state.lastTick = now;
  state.belt.log.push({ at: now, on: false, auto: state.belt.auto });
  const events = [];
  const dest = String(state.ofp.destination.name || state.ofp.destination.icao).toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
  emit(state, events, now, 'info', `Boarding ${state.pax.total} passengers for ${dest}.`);
  applyAutoBelt(state, now, events);
  return events;
}

// ------------------------------------------------------------------ projections & delays

/** Projected out/off/tod/on/in times given what has actually happened so far. */
export function projected(state, now) {
  const a = state.actual;
  const tl = timeline(state, now);
  const out = a.out ?? Math.max(now, tl.out);
  const off = a.off ?? Math.max(now, out + tl.taxiOutMs);
  const tod = a.tod ?? Math.max(now, off + tl.todMs);
  const approach = a.approach ?? Math.max(now, tod + Math.max(MIN, tl.enrouteMs - tl.todMs - tl.approachLeadMs));
  const on = a.on ?? Math.max(now, approach + tl.approachLeadMs);
  const inn = a.in ?? Math.max(now, on + tl.taxiInMs);
  return { out, off, tod, approach, on, in: inn };
}

export function delayInfo(state, now) {
  const tl = timeline(state, now);
  const p = projected(state, now);
  const departureMin = (p.out - tl.out) / MIN;
  const arrivalMin = (p.in - tl.in) / MIN;
  return {
    departureMin,
    arrivalMin,
    currentMin: Math.max(departureMin, arrivalMin),
    projectedIn: p.in,
    scheduledIn: tl.in,
  };
}

// ------------------------------------------------------------------ next step suggestion

export function nextStep(state, now) {
  if (!state.started) return { action: 'start', label: 'Start boarding', at: null };
  const a = state.actual;
  const tl = timeline(state, now);
  const p = projected(state, now);
  switch (state.phase) {
    case 'BOARDING':
      return { action: 'advance', to: 'TAXI_TAKEOFF', label: 'Doors closed · Pushback', at: tl.out };
    case 'TAXI_TAKEOFF':
      // Tapped while lining up on the runway, a moment before SimBrief's wheels-off time.
      return { action: 'advance', to: 'CLIMB_CRUISE', label: 'Take-off', at: a.out + tl.taxiOutMs - CONFIG.seatbelt.lineUpSec * SEC };
    case 'CLIMB_CRUISE':
      return { action: 'advance', to: 'DESCENT', label: 'Top of descent', at: a.off + tl.todMs };
    case 'DESCENT':
      return { action: 'advance', to: 'LANDING', label: 'Final approach', at: p.approach };
    case 'LANDING':
      return state.landing
        ? { action: 'advance', to: 'DEBOARDING', label: 'At the gate · Deboard', at: a.on + tl.taxiInMs }
        : { action: 'land', label: 'Landed', at: a.approach + tl.approachLeadMs };
    case 'DEBOARDING':
      return { action: 'finish', label: 'Finish flight · See report', at: a.in + CONFIG.schedule.deboardingMin * MIN };
    default:
      return null;
  }
}

// ------------------------------------------------------------------ incidents & events

function emit(state, events, at, type, text) {
  const e = { at, type, text };
  events.push(e);
  state.feed.push(e);
  if (state.feed.length > 80) state.feed.splice(0, state.feed.length - 80);
}

function addPenalty(state, events, at, key, { mult = 1, detail = '', points } = {}) {
  const p = CONFIG.penalties[key];
  const pts = Math.round((points ?? p.points * mult) * 10) / 10;
  if (pts <= 0) return null;
  const inc = { at, key, category: p.category, points: -pts, label: p.label, detail };
  state.incidents.push(inc);
  emit(state, events, at, 'bad', `${p.label}${detail ? ` — ${detail}` : ''} (−${pts} ${CONFIG.categories[p.category].label.toLowerCase()})`);
  return inc;
}

function addBonus(state, events, at, key, { points, detail = '' } = {}) {
  const b = CONFIG.bonuses[key];
  const pts = Math.round((points ?? b.points) * 10) / 10;
  if (pts <= 0) return null;
  const inc = { at, key, category: b.category, points: pts, label: b.label, detail };
  state.incidents.push(inc);
  emit(state, events, at, 'good', `${b.label}${detail ? ` — ${detail}` : ''} (+${pts})`);
  return inc;
}

const hasIncident = (state, key) => state.incidents.some((i) => i.key === key);

// ------------------------------------------------------------------ seatbelt sign

/** Turbulence window (absolute ms) for a segment, or null if it can't be placed yet. */
export function segmentWindow(state, seg) {
  const a = state.actual;
  if (seg.kind === 'arrival') {
    if (!a.approach) return null;
    return { start: a.approach, end: a.on ?? Infinity };
  }
  if (!a.off) return null;
  return { start: a.off + seg.startSec * SEC, end: a.off + seg.endSec * SEC };
}

function turbulenceNear(state, t) {
  const lead = CONFIG.seatbelt.autoLeadMin * MIN;
  const trail = CONFIG.seatbelt.autoTrailMin * MIN;
  return state.turbulence.some((s) => {
    if (s.status === 'skipped') return false;
    const w = segmentWindow(state, s);
    return w && t >= w.start - lead && t <= w.end + trail;
  });
}

/**
 * Estimated moments the aircraft passes the seatbelt altitude (10,000 ft AGL by default): `climbAt`
 * on the way up, counted from the Take-off tap plus the line-up time; `descentAt` on the way down,
 * counted from the Top of descent tap. Infinity / the TOD itself when the flight never gets that high.
 */
export function beltAltitudeTimes(state) {
  const a = state.actual;
  const c = altitudeCrossings(state.ofp);
  const never = c.climbSec === null;
  const climbAt = a.off ? (never ? Infinity : a.off + (CONFIG.seatbelt.lineUpSec + c.climbSec) * SEC) : null;
  let descentAt = null;
  if (a.tod) {
    const todSec = state.ofp.todSec ?? timeline(state).todMs / SEC;
    descentAt = never ? a.tod : a.tod + Math.max(0, c.descentSec - todSec) * SEC;
  }
  return { climbAt, descentAt, neverAbove: never };
}

/** Above the seatbelt altitude (estimated): after climbing through it, before descending back through it. */
export function aboveBeltAltitude(state, t) {
  const { climbAt, descentAt } = beltAltitudeTimes(state);
  if (state.phase === 'CLIMB_CRUISE') return climbAt !== null && t >= climbAt;
  if (state.phase === 'DESCENT') return descentAt !== null && t < descentAt && climbAt !== null && climbAt !== Infinity;
  return false;
}

/** Auto rule: on for taxi and take-off, below 10,000 ft AGL and near turbulence; off above 10,000 ft in smooth air. */
export function autoBeltWanted(state, t) {
  switch (state.phase) {
    case 'TAXI_TAKEOFF':
    case 'LANDING':
      return true;
    case 'CLIMB_CRUISE':
    case 'DESCENT':
      return !aboveBeltAltitude(state, t) || turbulenceNear(state, t);
    default:
      return false;
  }
}

const beltAltLabel = () => `${CONFIG.seatbelt.altitudeFtAgl.toLocaleString('en-US')} ft`;

function setBeltInternal(state, on, t, events, why) {
  if (state.belt.on === on) return;
  state.belt.on = on;
  state.belt.log.push({ at: t, on, auto: state.belt.auto });
  emit(state, events, t, on ? 'belt-on' : 'belt-off', `Seatbelt sign ${on ? 'ON' : 'OFF'}${why ? ` — ${why}` : ''}`);
}

function applyAutoBelt(state, t, events) {
  if (!state.belt.auto) return;
  const want = autoBeltWanted(state, t);
  if (want === state.belt.on) return;
  let why = 'auto';
  const airborne = state.phase === 'CLIMB_CRUISE' || state.phase === 'DESCENT';
  if (want && airborne && aboveBeltAltitude(state, t)) why = 'auto, turbulence ahead';
  else if (want && airborne) why = `auto, below ${beltAltLabel()}`;
  else if (!want && airborne) why = `auto, above ${beltAltLabel()}`;
  setBeltInternal(state, want, t, events, why);
}

export function setBelt(state, on, now) {
  const events = catchUp(state, now);
  if (state.belt.auto) {
    state.belt.auto = false;
    emit(state, events, now, 'info', 'Seatbelt sign switched to manual.');
  }
  setBeltInternal(state, !!on, now, events, 'manual');
  return events;
}

export function setBeltAuto(state, auto, now) {
  const events = catchUp(state, now);
  state.belt.auto = !!auto;
  state.belt.log.push({ at: now, on: state.belt.on, auto: state.belt.auto });
  emit(state, events, now, 'info', auto ? 'Seatbelt sign on Auto.' : 'Seatbelt sign on manual.');
  if (state.started) applyAutoBelt(state, now, events);
  return events;
}

// ------------------------------------------------------------------ service

export function canStartService(state, itemKey) {
  const item = SERVICE_ITEMS[itemKey];
  if (!item) return { ok: false, reason: 'Unknown service item.' };
  if (!state.started || state.phase !== 'CLIMB_CRUISE') return { ok: false, reason: 'Cabin service runs during climb & cruise.' };
  if (state.service.active) return { ok: false, reason: `${SERVICE_ITEMS[state.service.active.item].label} still in progress.` };
  if (state.belt.on) return { ok: false, reason: 'Seatbelt sign is on — crew seated.' };
  if (item.round === 'clear' && !state.service.dirty) return { ok: false, reason: 'Nothing to clear.' };
  return { ok: true, reason: '' };
}

export function startService(state, itemKey, now) {
  const events = catchUp(state, now);
  const check = canStartService(state, itemKey);
  if (!check.ok) {
    emit(state, events, now, 'warn', check.reason);
    return events;
  }
  const item = SERVICE_ITEMS[itemKey];
  state.service.active = {
    item: itemKey,
    round: item.round,
    hot: item.hot,
    startedAt: now,
    elapsedSec: 0,
    durationSec: state.plan.durationsSec[item.round],
    paused: false,
  };
  if (item.round !== 'clear') state.service.dirty = true;
  emit(state, events, now, 'info', `${item.label} started.`);
  return events;
}

/** Progress 0..1 of the active round. */
export function serviceProgress(state) {
  const s = state.service.active;
  return s ? Math.min(1, s.elapsedSec / s.durationSec) : 0;
}

export function serviceSummary(state) {
  return planProgress(state.plan.rounds, state.service.done.map((d) => d.round));
}

function abandonService(state, t, events, why) {
  const s = state.service.active;
  if (!s) return;
  state.service.abandoned.push({ ...s, abandonedAt: t });
  state.service.active = null;
  emit(state, events, t, 'warn', `${SERVICE_ITEMS[s.item].label} abandoned — ${why}.`);
}

// ------------------------------------------------------------------ announcements

export function announcementStatus(state, now) {
  const out = {};
  const delay = state.started ? delayInfo(state, now) : null;
  for (const [key, cfg] of Object.entries(CONFIG.announcements)) {
    const done = state.announcements[key];
    let available = state.started && !done && cfg.phases.includes(state.phase);
    let hint = '';
    if (key === 'topOfDescent' && available && state.phase === 'CLIMB_CRUISE') {
      const tod = projected(state, now).tod;
      const from = tod - cfg.earliestBeforeTodMin * MIN;
      if (now < from) {
        available = false;
        hint = `from ${cfg.earliestBeforeTodMin} min before TOD`;
      }
    }
    if (key === 'prepareLanding' && state.landing) available = false;
    if (key === 'delayApology' && available && delay.currentMin < CONFIG.delay.apologyEligibleMin) {
      available = false;
      hint = 'on schedule';
    }
    if (!available && !hint && !done) hint = cfg.phases.map((p) => PHASE_LABELS[p]).slice(0, 2).join(' / ');
    out[key] = { key, label: cfg.label, done, available, hint };
  }
  return out;
}

export function announce(state, key, now) {
  const events = catchUp(state, now);
  const status = announcementStatus(state, now)[key];
  if (!status) return events;
  if (!status.available) {
    emit(state, events, now, 'warn', status.done ? `${status.label} already made.` : `${status.label} isn't appropriate right now.`);
    return events;
  }
  state.announcements[key] = now;
  emit(state, events, now, 'announce', `📢 ${status.label} announcement made.`);
  return events;
}

// ------------------------------------------------------------------ simulation step

export function catchUp(state, now) {
  const events = [];
  if (!state.started || state.phase === 'COMPLETE') {
    state.lastTick = Math.max(state.lastTick, now);
    return events;
  }
  const stepMs = CONFIG.simulation.stepSec * SEC;
  let t = state.lastTick;
  while (t < now) {
    const next = Math.min(now, t + stepMs);
    step(state, next, (next - t) / SEC, events);
    t = next;
  }
  state.lastTick = Math.max(state.lastTick, now);
  return events;
}

const INTENSITY_LABEL = { light: 'Light chop', moderate: 'Moderate turbulence', severe: 'Severe turbulence' };

function step(state, t, dt, events) {
  applyAutoBelt(state, t, events);

  // Service progresses only with the sign off, during climb & cruise.
  const s = state.service.active;
  if (s) {
    if (state.belt.on) {
      if (!s.paused) {
        s.paused = true;
        emit(state, events, t, 'warn', `${SERVICE_ITEMS[s.item].label} paused — seatbelt sign on.`);
      }
    } else {
      if (s.paused) {
        s.paused = false;
        emit(state, events, t, 'info', `${SERVICE_ITEMS[s.item].label} resumed.`);
      }
      s.elapsedSec += dt;
      if (s.elapsedSec >= s.durationSec) {
        state.service.done.push({ item: s.item, round: s.round, hot: s.hot, startedAt: s.startedAt, completedAt: t });
        state.service.active = null;
        if (s.round === 'clear') state.service.dirty = false;
        emit(state, events, t, 'good', `${SERVICE_ITEMS[s.item].label} complete.`);
      }
    }
  }

  // Turbulence segments.
  for (const seg of state.turbulence) {
    if (seg.status === 'done' || seg.status === 'skipped') continue;
    const w = segmentWindow(state, seg);
    if (!w) continue;
    if (seg.status === 'pending' && t >= w.start) {
      const okPhase = seg.kind === 'arrival' ? state.phase === 'LANDING' : ['CLIMB_CRUISE', 'DESCENT'].includes(state.phase);
      if (!okPhase) {
        seg.status = 'skipped';
        continue;
      }
      seg.status = 'active';
      seg.startedAt = w.start;
      emit(state, events, t, 'turb', `${INTENSITY_LABEL[seg.intensity]} — ${seg.from} → ${seg.to}.`);
      checkSpills(state, seg, w.start, events);
    }
    if (seg.status === 'active') {
      if (!state.belt.on) seg.beltOffSec += dt;
      if (t >= w.end) finishSegment(state, seg, w.end, events);
    }
  }

  // Seatbelt sign left on in smooth air above 10,000 ft.
  if (state.belt.on && (state.phase === 'CLIMB_CRUISE' || state.phase === 'DESCENT')) {
    if (aboveBeltAltitude(state, t) && !turbulenceNear(state, t)) {
      state.stats.calmBeltSec += dt;
      if (!state.stats.calmWarned && state.stats.calmBeltSec >= CONFIG.seatbelt.calmCruiseGraceMin * 60) {
        state.stats.calmWarned = true;
        emit(state, events, t, 'warn', 'Passengers are restless — the seatbelt sign has been on in smooth air for a while.');
      }
    }
  }

  // Delay tracking.
  const d = delayInfo(state, t);
  state.stats.maxDelayMin = Math.max(state.stats.maxDelayMin, d.currentMin);
  if (!state.stats.delayWarned && !state.announcements.delayApology && d.currentMin >= CONFIG.delay.apologyRequiredMin) {
    state.stats.delayWarned = true;
    emit(state, events, t, 'warn', `Running ${Math.round(d.currentMin)} min late — passengers expect a Delay Apology.`);
  }
}

function checkSpills(state, seg, start, events) {
  const windowMs = CONFIG.service.hotDrinkWindowMin * MIN;
  const hotRounds = [
    ...state.service.done.filter((r) => r.hot && r.completedAt >= start - windowMs && r.startedAt <= start),
    ...(state.service.active?.hot && state.service.active.elapsedSec > 0 ? [state.service.active] : []),
    ...state.service.abandoned.filter((r) => r.hot && r.elapsedSec > 0 && r.abandonedAt >= start - windowMs),
  ];
  if (hotRounds.length) {
    const mult = CONFIG.turbulence.intensityMultiplier[seg.intensity];
    addPenalty(state, events, start, 'hotDrinkSpill', { mult, detail: `${seg.intensity} turbulence ${seg.from} → ${seg.to}` });
  }
}

function finishSegment(state, seg, end, events) {
  seg.status = 'done';
  seg.endedAt = end;
  const mult = CONFIG.turbulence.intensityMultiplier[seg.intensity];
  const beltOff = seg.beltOffSec >= CONFIG.turbulence.beltOffToleranceSec;
  if (beltOff) {
    addPenalty(state, events, end, 'turbulenceBeltOff', { mult, detail: `${seg.intensity}, ${seg.from} → ${seg.to}` });
    if (seg.intensity === 'severe') {
      addPenalty(state, events, end, 'turbulenceInjury', { detail: `${seg.from} → ${seg.to}` });
      state.writeUps.push({ at: end, text: `Cabin injury report: passenger injured during severe turbulence (${seg.from} → ${seg.to}) with seatbelt sign off.` });
    }
  } else {
    emit(state, events, end, 'good', `Through the ${seg.intensity === 'light' ? 'chop' : 'turbulence'} — cabin was secure.`);
  }
  if (seg.intensity === 'severe') {
    state.writeUps.push({ at: end, text: `Severe turbulence encountered (${seg.from} → ${seg.to}) — structural inspection required.` });
  }
}

function closeSegments(state, t, events, kinds) {
  for (const seg of state.turbulence) {
    if (!kinds.includes(seg.kind)) continue;
    if (seg.status === 'active') finishSegment(state, seg, t, events);
    else if (seg.status === 'pending') seg.status = 'skipped';
  }
}

// ------------------------------------------------------------------ phase transitions

function enterPhase(state, phase, now, events) {
  state.phase = phase;
  state.phaseLog.push({ phase, at: now });
  emit(state, events, now, 'phase', `Phase: ${PHASE_LABELS[phase]}.`);
  applyAutoBelt(state, now, events);
}

const fmtDelay = (min) => {
  const m = Math.round(min);
  if (Math.abs(m) <= CONFIG.delay.graceMin) return 'on time';
  return m > 0 ? `${m} min late` : `${-m} min early`;
};

export function advancePhase(state, now) {
  if (!state.started) return startBoarding(state, now);
  const events = catchUp(state, now);
  const a = state.actual;
  switch (state.phase) {
    case 'BOARDING': {
      a.out = now;
      enterPhase(state, 'TAXI_TAKEOFF', now, events);
      emit(state, events, now, 'info', `Off-block ${fmtDelay(delayInfo(state, now).departureMin)}.`);
      break;
    }
    case 'TAXI_TAKEOFF': {
      if (!state.belt.on) addPenalty(state, events, now, 'beltOffTakeoff');
      if (!state.announcements.welcome) addPenalty(state, events, now, 'missedWelcome');
      a.off = now;
      enterPhase(state, 'CLIMB_CRUISE', now, events);
      break;
    }
    case 'CLIMB_CRUISE': {
      a.tod = now;
      if (state.service.active) abandonService(state, now, events, 'descent started');
      if (state.service.dirty) addPenalty(state, events, now, 'unclearedAtDescent');
      const prog = serviceSummary(state);
      for (const [round, n] of Object.entries(prog.missing)) {
        addPenalty(state, events, now, 'missedServiceRound', { mult: n, detail: `${ROUND_LABELS[round]}${n > 1 ? ` ×${n}` : ''}` });
      }
      if (prog.extra > 0) {
        const n = Math.min(prog.extra, CONFIG.service.extraRoundBonusMax);
        addBonus(state, events, now, 'extraServiceRound', { points: CONFIG.bonuses.extraServiceRound.points * n, detail: `${n} extra` });
      }
      if (state.service.done.some((r) => r.hot) && !hasIncident(state, 'hotDrinkSpill')) addBonus(state, events, now, 'hotDrinks');
      enterPhase(state, 'DESCENT', now, events);
      break;
    }
    case 'DESCENT': {
      if (!state.announcements.topOfDescent) addPenalty(state, events, now, 'missedTopOfDescent');
      closeSegments(state, now, events, ['enroute', 'departure']);
      a.approach = now;
      enterPhase(state, 'LANDING', now, events);
      // Arrival weather starts as soon as we're on approach.
      catchUpAt(state, now, events);
      break;
    }
    case 'LANDING': {
      if (!state.landing) {
        emit(state, events, now, 'warn', 'Record the landing first.');
        return events;
      }
      a.in = now;
      enterPhase(state, 'DEBOARDING', now, events);
      emit(state, events, now, 'info', `On-block ${fmtDelay(delayInfo(state, now).arrivalMin)}.`);
      break;
    }
    case 'DEBOARDING':
      return events.concat(finishFlight(state, now));
    default:
      break;
  }
  return events;
}

/** Run one zero-length step at `now` so phase-anchored effects (e.g. arrival turbulence) start immediately. */
function catchUpAt(state, now, events) {
  step(state, now, 0, events);
}

/** Record the touchdown. rating ∈ smooth|normal|firm|hard|skip */
export function land(state, rating, now) {
  const events = catchUp(state, now);
  if (state.phase !== 'LANDING' || state.landing) {
    emit(state, events, now, 'warn', 'Not on approach.');
    return events;
  }
  const r = CONFIG.landing.ratings[rating];
  state.actual.on = now;
  state.landing = { rating: r ? rating : 'skip', at: now };
  if (!state.belt.on) addPenalty(state, events, now, 'beltOffLanding');
  if (!state.announcements.prepareLanding) addPenalty(state, events, now, 'missedPrepareLanding');
  if (state.service.dirty) addPenalty(state, events, now, 'unclearedAtLanding');
  closeSegments(state, now, events, ['arrival', 'enroute', 'departure']);
  if (r) {
    emit(state, events, now, r.score >= 80 ? 'good' : r.score >= 50 ? 'info' : 'bad', `Touchdown: ${r.label} (${r.range}).`);
    if (r.scaresPassengers) addPenalty(state, events, now, 'hardLandingScare');
    if (r.writeUp) state.writeUps.push({ at: now, text: r.writeUp });
  } else {
    emit(state, events, now, 'info', 'Touchdown — landing not rated.');
  }
  applyAutoBelt(state, now, events);
  return events;
}

export function finishFlight(state, now) {
  const events = catchUp(state, now);
  if (state.phase !== 'DEBOARDING') {
    emit(state, events, now, 'warn', 'Finish the flight once deboarding has started.');
    return events;
  }
  state.actual.done = now;
  const a = state.actual;
  const tl = timeline(state, now);
  const c = CONFIG.delay;

  // Seatbelt sign left on in smooth air.
  const calmMin = state.stats.calmBeltSec / 60 - CONFIG.seatbelt.calmCruiseGraceMin;
  if (calmMin > 0) {
    const blocks = Math.ceil(calmMin / CONFIG.seatbelt.calmCruiseBlockMin);
    addPenalty(state, events, now, 'beltOnCalmCruise', { mult: blocks, detail: `${Math.round(state.stats.calmBeltSec / 60)} min in smooth air` });
  }

  // Punctuality.
  const dep = (a.out - tl.out) / MIN;
  const arr = (a.in - tl.in) / MIN;
  const late = c.departureWeight * Math.max(0, dep - c.graceMin) + c.arrivalWeight * Math.max(0, arr - c.graceMin);
  let latePts = late * c.pointsPerMinLate;
  if (state.announcements.delayApology) latePts *= 1 - c.apologyMitigation;
  if (latePts > 0) addPenalty(state, events, now, 'lateness', { points: latePts, detail: `off-block ${fmtDelay(dep)}, on-block ${fmtDelay(arr)}` });
  else if (arr < -c.graceMin) {
    addBonus(state, events, now, 'earlyArrival', { points: Math.min(c.earlyBonusMax, (-arr - c.graceMin) * c.earlyBonusPerMin), detail: fmtDelay(arr) });
  }
  if (state.stats.maxDelayMin >= c.apologyRequiredMin && !state.announcements.delayApology && !hasIncident(state, 'missedDelayApology')) {
    addPenalty(state, events, now, 'missedDelayApology', { detail: `up to ${Math.round(state.stats.maxDelayMin)} min late` });
  }

  state.phase = 'COMPLETE';
  state.phaseLog.push({ phase: 'COMPLETE', at: now });
  emit(state, events, now, 'phase', 'Flight complete.');
  return events;
}

// ------------------------------------------------------------------ position estimate

/** Rough position along the navlog from time since takeoff. */
export function estimatedPosition(state, now) {
  const a = state.actual;
  if (!a.off || state.ofp.fixes.length === 0) return null;
  if (a.on) return { passed: state.ofp.destination.icao, next: null, fraction: 1 };
  const elapsed = (now - a.off) / SEC;
  const fixes = state.ofp.fixes.filter((f) => f.timeSec !== null);
  let prev = null;
  for (const f of fixes) {
    if (f.timeSec > elapsed) {
      return { passed: prev?.ident ?? state.ofp.origin.icao, next: f.ident, nextInSec: f.timeSec - elapsed, altFt: prev?.altFt ?? null, fraction: elapsed / state.ofp.times.estEnrouteSec };
    }
    prev = f;
  }
  return { passed: prev?.ident, next: null, fraction: 1 };
}

/** Upcoming/active turbulence with absolute windows, for display. */
export function turbulenceOutlook(state, now) {
  return state.turbulence.map((seg) => {
    const w = segmentWindow(state, seg);
    let eta = null;
    if (w && seg.status === 'pending') eta = w.start - now;
    else if (!w && seg.kind !== 'arrival' && state.started) {
      eta = projected(state, now).off + seg.startSec * SEC - now;
    } else if (!w && seg.kind === 'arrival' && state.started) {
      eta = projected(state, now).approach - now;
    }
    return { ...seg, window: w, etaMs: eta };
  });
}

export { PHASES };
