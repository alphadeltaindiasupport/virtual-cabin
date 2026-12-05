// Cabin service planning: which rounds a flight of this length needs, and how long each takes.
import { CONFIG } from './config.js';
import { altitudeCrossings } from './profile.js';

/** Buttons the crew can press. `round` is what the item counts as in the service plan. */
export const SERVICE_ITEMS = {
  hotDrinks: { round: 'drinks', hot: true, label: 'Hot & cold drinks', short: 'Hot drinks', icon: '☕' },
  coldDrinks: { round: 'drinks', hot: false, label: 'Cold drinks only', short: 'Cold drinks', icon: '🥤' },
  snack: { round: 'snack', hot: false, label: 'Snacks', short: 'Snacks', icon: '🥨' },
  meal: { round: 'meal', hot: false, label: 'Meal service', short: 'Meal', icon: '🍽️' },
  clear: { round: 'clear', hot: false, label: 'Clear tables', short: 'Clear', icon: '🧹' },
};

export const ROUND_LABELS = { drinks: 'Drinks', snack: 'Snacks', meal: 'Meal', clear: 'Clear tables' };

export function airborneMinutes(ofp) {
  return (ofp.times?.estEnrouteSec ?? 0) / 60;
}

/** Service plan scaled to the flight's estimated airborne time. */
export function servicePlan(ofp, config = CONFIG) {
  const mins = airborneMinutes(ofp);
  const s = config.service;
  // The seatbelt sign stays on below 10,000 ft AGL, so a flight that never climbs above it has no service.
  const lowLevel = ofp.fixes && altitudeCrossings(ofp, config).climbSec === null;
  const plan = lowLevel
    ? { label: `No service (below ${config.seatbelt.altitudeFtAgl.toLocaleString('en-US')} ft)`, rounds: [] }
    : s.plans.find((p) => mins <= p.maxAirborneMin) || s.plans.at(-1);
  const factor = Math.min(1, Math.max(s.durationScale.minFactor, mins / s.durationScale.referenceAirborneMin));
  const durationsSec = Object.fromEntries(
    Object.entries(s.durationsMin).map(([k, m]) => [k, Math.max(60, Math.round(m * 60 * factor))]),
  );
  return { label: plan.label, rounds: [...plan.rounds], durationFactor: Math.round(factor * 100) / 100, durationsSec };
}

const countBy = (arr) => arr.reduce((acc, k) => ((acc[k] = (acc[k] || 0) + 1), acc), {});

/**
 * Compare completed rounds against the plan.
 * @param {string[]} planRounds e.g. ['drinks','meal','drinks']
 * @param {string[]} doneRounds rounds completed so far (excluding 'clear')
 */
export function planProgress(planRounds, doneRounds) {
  const required = countBy(planRounds);
  const done = countBy(doneRounds.filter((r) => r !== 'clear'));
  const missing = {};
  let extra = 0;
  for (const [k, n] of Object.entries(required)) {
    const m = n - (done[k] || 0);
    if (m > 0) missing[k] = m;
  }
  for (const [k, n] of Object.entries(done)) extra += Math.max(0, n - (required[k] || 0));
  const missingCount = Object.values(missing).reduce((a, b) => a + b, 0);
  return { required, done, missing, missingCount, extra };
}
