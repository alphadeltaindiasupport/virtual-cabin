// Turbulence forecast: flag navlog legs with big wind/temperature jumps or shear,
// plus gusty or convective weather at the origin (after takeoff) and destination (on approach).
import { CONFIG } from './config.js';
import { classify, maxIntensity, metarTurbulence } from './metar.js';

const rad = (d) => (d * Math.PI) / 180;

/** Magnitude (kt) of the vector difference between two winds given as direction/speed. */
export function windDeltaKt(dirA, spdA, dirB, spdB) {
  if ([dirA, spdA, dirB, spdB].some((v) => v === null || v === undefined)) return null;
  const ux = spdA * Math.sin(rad(dirA)) - spdB * Math.sin(rad(dirB));
  const uy = spdA * Math.cos(rad(dirA)) - spdB * Math.cos(rad(dirB));
  return Math.hypot(ux, uy);
}

const pad3 = (n) => String(Math.round(n) % 360 || 360).padStart(3, '0');
const isa = (v) => (v >= 0 ? `ISA+${v}` : `ISA${v}`);

/** Analyse one leg between two consecutive fixes. */
export function analyseLeg(a, b, config = CONFIG) {
  const t = config.turbulence;
  let intensity = null;
  const reasons = [];
  const altDiff = Math.abs((a.altFt ?? 0) - (b.altFt ?? 0));
  if (altDiff <= t.maxAltDiffFt) {
    const dw = windDeltaKt(a.windDir, a.windKt, b.windDir, b.windKt);
    const wi = classify(dw, t.windDeltaKt);
    if (wi) {
      intensity = maxIntensity(intensity, wi);
      reasons.push(`wind ${pad3(a.windDir)}°/${a.windKt} kt → ${pad3(b.windDir)}°/${b.windKt} kt (Δ${Math.round(dw)} kt)`);
    }
    if (a.isaDevC !== null && b.isaDevC !== null) {
      const dt = Math.abs(a.isaDevC - b.isaDevC);
      const ti = classify(dt, t.isaDevDeltaC);
      if (ti) {
        intensity = maxIntensity(intensity, ti);
        reasons.push(`temperature ${isa(a.isaDevC)} → ${isa(b.isaDevC)} (Δ${dt}°C)`);
      }
    }
  }
  const si = classify(b.shear, t.shear);
  if (si) {
    intensity = maxIntensity(intensity, si);
    reasons.push(`wind shear index ${b.shear} at ${b.ident}`);
  }
  return intensity ? { intensity, reasons } : null;
}

/**
 * Build the turbulence segment list for a parsed OFP.
 * En-route and departure segments are timed in seconds after takeoff; the arrival segment is
 * anchored to the approach phase (it starts when the pilot confirms final approach).
 */
export function detectTurbulence(ofp, config = CONFIG) {
  const t = config.turbulence;
  const windows = [];
  const fixes = ofp.fixes || [];
  for (let i = 1; i < fixes.length; i++) {
    const a = fixes[i - 1];
    const b = fixes[i];
    if (a.timeSec === null || b.timeSec === null) continue;
    const hit = analyseLeg(a, b, config);
    if (!hit) continue;
    const legSec = Math.max(0, b.timeSec - a.timeSec);
    const len = Math.min(Math.max(legSec, t.segmentMinMin * 60), t.segmentMaxMin * 60);
    const mid = (a.timeSec + b.timeSec) / 2;
    windows.push({
      kind: 'enroute',
      intensity: hit.intensity,
      reasons: hit.reasons,
      from: a.ident,
      to: b.ident,
      startSec: Math.max(0, Math.round(mid - len / 2)),
      endSec: Math.round(mid + len / 2),
    });
  }

  // Merge overlapping / near-adjacent windows.
  const merged = [];
  for (const w of windows.sort((x, y) => x.startSec - y.startSec)) {
    const last = merged.at(-1);
    if (last && w.startSec - last.endSec <= t.mergeGapMin * 60) {
      last.endSec = Math.max(last.endSec, w.endSec);
      last.intensity = maxIntensity(last.intensity, w.intensity);
      last.reasons.push(...w.reasons);
      last.to = w.to;
    } else {
      merged.push({ ...w, reasons: [...w.reasons] });
    }
  }

  const segments = [];
  const dep = metarTurbulence(ofp.origin?.metar, config);
  if (dep) {
    segments.push({
      kind: 'departure',
      intensity: dep.intensity,
      reasons: dep.reasons.map((r) => `${ofp.origin.icao} METAR: ${r}`),
      from: ofp.origin.icao,
      to: 'climb-out',
      startSec: 0,
      endSec: t.departureSegmentMin * 60,
    });
  }
  segments.push(...merged);
  const arr = metarTurbulence(ofp.destination?.metar, config);
  if (arr) {
    segments.push({
      kind: 'arrival',
      intensity: arr.intensity,
      reasons: arr.reasons.map((r) => `${ofp.destination.icao} METAR: ${r}`),
      from: 'approach',
      to: ofp.destination.icao,
      startSec: null,
      endSec: null,
    });
  }
  return segments.map((s, i) => ({ id: `t${i}`, ...s }));
}
