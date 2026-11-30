// Minimal METAR reader: wind, gusts and convective weather — the bits that shake an airliner.
import { CONFIG } from './config.js';

const INTENSITY_RANK = { light: 1, moderate: 2, severe: 3 };

export function maxIntensity(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return INTENSITY_RANK[b] > INTENSITY_RANK[a] ? b : a;
}

/** Map a value onto {light, moderate, severe} thresholds. Returns null if below "light". */
export function classify(value, thresholds) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (value >= thresholds.severe) return 'severe';
  if (value >= thresholds.moderate) return 'moderate';
  if (value >= thresholds.light) return 'light';
  return null;
}

const UNIT_TO_KT = { KT: 1, MPS: 1.94384, KMH: 0.539957 };

export function parseMetar(text, config = CONFIG) {
  if (!text || typeof text !== 'string') return null;
  const raw = text.replace(/\s+/g, ' ').trim();
  const body = raw.split(/\sRMK\s/)[0];
  let tokens = body.split(' ');
  if (tokens[0] === 'METAR' || tokens[0] === 'SPECI') tokens = tokens.slice(1);
  const station = tokens[0] || null;
  tokens = tokens.slice(1).filter((t) => !/^\d{6}Z$/.test(t)); // drop station + issue time

  let wind = null;
  for (const t of tokens) {
    const m = /^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS|KMH)$/.exec(t);
    if (m) {
      const f = UNIT_TO_KT[m[4]];
      wind = {
        dir: m[1] === 'VRB' ? null : Number(m[1]),
        speedKt: Math.round(Number(m[2]) * f),
        gustKt: m[3] ? Math.round(Number(m[3]) * f) : null,
      };
      break;
    }
  }

  let tempC = null;
  for (const t of tokens) {
    const m = /^(M?\d{2})\/(M?\d{2})?$/.exec(t);
    if (m) {
      tempC = Number(m[1].replace('M', '-'));
      break;
    }
  }

  const convective = [];
  for (const rule of config.turbulence.metar.convective) {
    const re = new RegExp(rule.pattern);
    const hit = tokens.find((t) => re.test(t) && !/^(\d{3}|VRB)\d{2,3}/.test(t));
    if (hit && !convective.some((c) => c.token === hit)) {
      convective.push({ token: hit, intensity: rule.intensity, label: rule.label });
    }
  }
  return { raw, station, wind, tempC, convective };
}

/**
 * Turbulence implied by a METAR, or null if the air should be calm.
 * @returns {{intensity: string, reasons: string[]} | null}
 */
export function metarTurbulence(text, config = CONFIG) {
  const m = parseMetar(text, config);
  if (!m) return null;
  const rules = config.turbulence.metar;
  let intensity = null;
  const reasons = [];
  if (m.wind) {
    const gust = classify(m.wind.gustKt, rules.gustKt);
    if (gust) {
      intensity = maxIntensity(intensity, gust);
      reasons.push(`gusts ${m.wind.gustKt} kt`);
    }
    const sustained = classify(m.wind.speedKt, rules.sustainedKt);
    if (sustained) {
      intensity = maxIntensity(intensity, sustained);
      reasons.push(`strong wind ${m.wind.speedKt} kt`);
    }
  }
  for (const c of m.convective) {
    intensity = maxIntensity(intensity, c.intensity);
    reasons.push(`${c.label} (${c.token})`);
  }
  return intensity ? { intensity, reasons, metar: m } : null;
}
