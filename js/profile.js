// Estimated vertical profile from the SimBrief navlog: altitude against time since wheels up.
// There is no sim connection, so this is how the auto seatbelt sign knows when the aircraft passes
// 10,000 ft above the airport on the way up (sign off) and on the way down (sign on).
import { CONFIG } from './config.js';

/** Altitude points [{ t: seconds after wheels up, alt: feet MSL }], runway to runway. */
export function profilePoints(ofp) {
  const originFt = ofp.origin?.elevationFt ?? 0;
  const destFt = ofp.destination?.elevationFt ?? 0;
  const end = ofp.times?.estEnrouteSec ?? 0;
  const pts = [{ t: 0, alt: originFt }];
  for (const f of ofp.fixes || []) {
    // SimBrief lists the destination airport as the last fix with a pattern altitude; use its elevation instead.
    if (f.type === 'apt' || f.timeSec === null || f.altFt === null) continue;
    if (f.timeSec <= pts.at(-1).t || f.timeSec >= end) continue;
    pts.push({ t: f.timeSec, alt: f.altFt });
  }
  pts.push({ t: end, alt: destFt });
  return pts;
}

const cache = new WeakMap();

/**
 * When the aircraft climbs through, and descends back through, the seatbelt altitude above the
 * departure and arrival airports. Seconds after wheels up; both null if it never gets that high.
 * @returns {{ climbSec: number|null, descentSec: number|null, fromNavlog: boolean }}
 */
export function altitudeCrossings(ofp, config = CONFIG) {
  if (config === CONFIG && cache.has(ofp)) return cache.get(ofp);
  const thr = config.seatbelt.altitudeFtAgl;
  const pts = profilePoints(ofp);
  const originFt = pts[0].alt;
  const destFt = pts.at(-1).alt;
  const end = pts.at(-1).t;
  let out;
  if (pts.length <= 2) {
    // No usable navlog: typical airliner timings.
    const climbSec = config.seatbelt.fallbackClimbMin * 60;
    const descentSec = end - config.seatbelt.fallbackDescentMin * 60;
    out = descentSec > climbSec ? { climbSec, descentSec, fromNavlog: false } : { climbSec: null, descentSec: null, fromNavlog: false };
  } else {
    let climbSec = null;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const ha = a.alt - originFt;
      const hb = b.alt - originFt;
      if (hb >= thr) {
        climbSec = ha >= thr ? a.t : a.t + ((thr - ha) / (hb - ha)) * (b.t - a.t);
        break;
      }
    }
    let descentSec = null;
    for (let i = pts.length - 1; i > 0; i--) {
      const a = pts[i - 1];
      const b = pts[i];
      const ha = a.alt - destFt;
      const hb = b.alt - destFt;
      if (ha >= thr) {
        descentSec = hb >= thr ? b.t : a.t + ((ha - thr) / (ha - hb)) * (b.t - a.t);
        break;
      }
    }
    out = climbSec !== null && descentSec !== null && descentSec > climbSec
      ? { climbSec, descentSec, fromNavlog: true }
      : { climbSec: null, descentSec: null, fromNavlog: true };
  }
  if (config === CONFIG) cache.set(ofp, out);
  return out;
}

/** Estimated altitude (ft MSL) a given number of seconds after wheels up. */
export function altitudeAt(ofp, sec) {
  const pts = profilePoints(ofp);
  if (sec <= 0) return pts[0].alt;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (sec <= b.t) return a.alt + ((sec - a.t) / (b.t - a.t || 1)) * (b.alt - a.alt);
  }
  return pts.at(-1).alt;
}
