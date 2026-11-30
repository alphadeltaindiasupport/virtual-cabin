// PA scripts for the one-tap announcements. Text only — the UI shows it and can read it aloud.
import { parseMetar } from './metar.js';
import { delayInfo, projected, MIN } from './engine.js';

const titleCase = (s) => String(s || '').toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
const cleanName = (n) => titleCase(String(n || '').replace(/\b(INTL|INTERNATIONAL|AIRPORT|ARPT|APT)\b/gi, '').replace(/\s+/g, ' ').trim());

function hhmmAt(ms, tzHours) {
  const d = new Date(ms + (tzHours || 0) * 3600_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function greeting(ms, tzHours) {
  const h = new Date(ms + (tzHours || 0) * 3600_000).getUTCHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

function spokenDuration(min) {
  const m = Math.max(1, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  const parts = [];
  if (h) parts.push(`${h} hour${h > 1 ? 's' : ''}`);
  if (r) parts.push(`${r} minute${r > 1 ? 's' : ''}`);
  return parts.join(' and ');
}

function weatherPhrase(metarText) {
  const m = parseMetar(metarText);
  if (!m) return '';
  const bits = [];
  if (m.tempC !== null) bits.push(`a temperature of ${m.tempC} degrees Celsius`);
  if (m.wind) {
    if (m.wind.speedKt < 5) bits.push('light winds');
    else bits.push(`winds of ${m.wind.speedKt} knots${m.wind.gustKt ? ` gusting ${m.wind.gustKt}` : ''}`);
  }
  if (m.convective.length) bits.push(`some ${m.convective[0].label} in the area`);
  return bits.length ? ` The weather on the ground: ${bits.join(', ')}.` : '';
}

export function announcementScript(key, state, now) {
  const o = state.ofp;
  const dest = cleanName(o.destination.name) || o.destination.icao;
  const flight = o.airline && o.flightNumber ? `flight ${o.flightNumber}` : `flight ${o.callsign || ''}`.trim();
  switch (key) {
    case 'welcome': {
      const fl = o.cruiseFl ? ` We'll be cruising at flight level ${o.cruiseFl}.` : '';
      return `${greeting(now, o.times.origTzHours)}, ladies and gentlemen, and welcome aboard ${flight} to ${dest}. `
        + `Our flight time today is ${spokenDuration(o.times.estEnrouteSec / 60)}.${fl} `
        + 'Please make sure your seatbelt is fastened, your seat back is upright and your tray table is stowed. '
        + 'Sit back, relax, and thank you for flying with us.';
    }
    case 'topOfDescent': {
      const p = projected(state, now);
      const toLand = Math.max(5, Math.round((p.on - now) / MIN));
      return `Ladies and gentlemen, we have begun our descent into ${dest} and expect to land in about ${toLand} minutes. `
        + `The local time is ${hhmmAt(p.on, o.times.destTzHours)}.${weatherPhrase(o.destination.metar)} `
        + 'Please make your way back to your seats and make sure your belongings are stowed. Cabin crew will be coming through to collect any remaining items.';
    }
    case 'prepareLanding':
      return 'Cabin crew, please prepare the cabin for landing. '
        + 'Ladies and gentlemen, please make sure your seatbelt is securely fastened, your seat back is fully upright, '
        + 'your tray table is stowed, window blinds are open and electronic devices are in flight mode. Thank you.';
    case 'delayApology': {
      const d = Math.max(1, Math.round(delayInfo(state, now).currentMin));
      return `Ladies and gentlemen, we're currently running about ${d} minutes behind schedule. `
        + 'We sincerely apologise for the delay and thank you for your patience. '
        + "We'll do everything we can to make up time, and we'll keep you updated.";
    }
    default:
      return '';
  }
}
