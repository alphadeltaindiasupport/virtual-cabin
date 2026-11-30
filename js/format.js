// Formatting helpers shared by the views. Pure functions.

const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => HTML_ESC[c]);

const pad = (n) => String(n).padStart(2, '0');

/** "14:30Z" */
export function fmtZ(ms) {
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}Z`;
}

/** Device-local "09:30" */
export function fmtLocal(ms) {
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Airport-local time given a UTC offset in hours. */
export function fmtAt(ms, tzHours) {
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms + (tzHours || 0) * 3600_000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function fmtDate(ms) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** "6h 45m", "12m", "45s" */
export function fmtDuration(ms) {
  if (!Number.isFinite(ms)) return '—';
  const totalMin = Math.round(Math.abs(ms) / 60_000);
  if (totalMin === 0) return `${Math.round(Math.abs(ms) / 1000)}s`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h ? `${h}h ${pad(m)}m` : `${m}m`;
}

/** Relative countdown: "in 4:12", "4:12 ago", "in 1h 12m", "now". */
export function fmtRel(targetMs, nowMs) {
  if (!Number.isFinite(targetMs)) return '';
  const diff = targetMs - nowMs;
  const abs = Math.abs(diff);
  if (abs < 1000) return 'now';
  let body;
  if (abs >= 3600_000) body = fmtDuration(abs);
  else {
    const s = Math.floor(abs / 1000);
    body = `${Math.floor(s / 60)}:${pad(s % 60)}`;
  }
  return diff > 0 ? `in ${body}` : `${body} ago`;
}

/** "+12 min", "−3 min", "on time" given minutes late (negative = early). */
export function fmtDelayMin(min, grace = 5) {
  if (!Number.isFinite(min)) return '—';
  const m = Math.round(min);
  if (Math.abs(m) <= grace) return 'on time';
  return m > 0 ? `+${m} min late` : `${-m} min early`;
}

export function fmtFl(fl) {
  return Number.isFinite(fl) ? `FL${String(fl).padStart(3, '0')}` : '—';
}

export const cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);

export function titleCase(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\b\w/g, (m) => m.toUpperCase());
}
