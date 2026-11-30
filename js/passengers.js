// Random passenger mix: business travellers, nervous flyers, families and everyone else.
import { CONFIG } from './config.js';

export const PAX_TYPES = Object.keys(CONFIG.passengers.types);

/**
 * @param {number} total passenger count
 * @param {() => number} rng seeded random function
 * @returns {{ total: number, mix: Record<string, number> }}
 */
export function generatePassengers(total, rng, config = CONFIG) {
  const n = Math.max(1, Math.round(total || config.passengers.defaultCount));
  const types = config.passengers.types;
  const shares = {};
  let sum = 0;
  for (const [key, t] of Object.entries(types)) {
    if (!t.share) continue;
    shares[key] = t.share[0] + rng() * (t.share[1] - t.share[0]);
    sum += shares[key];
  }
  if (sum > 0.95) for (const k of Object.keys(shares)) shares[k] *= 0.95 / sum; // always leave some "standard"
  const mix = {};
  let assigned = 0;
  for (const [key, share] of Object.entries(shares)) {
    mix[key] = Math.min(n - assigned, Math.round(share * n));
    assigned += mix[key];
  }
  mix.standard = n - assigned;
  return { total: n, mix };
}
