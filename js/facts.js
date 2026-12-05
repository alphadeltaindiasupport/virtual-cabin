// Flight facts that passenger thoughts talk about: where we're going (country, greeting, weather,
// local time), what we're flying, how far and how high, oceans crossed, and how full the cabin is.
// Static facts are computed once per flight; `liveFacts` adds what changes as the flight goes on.
import { parseMetar } from './metar.js';
import { titleCase, fmtDuration, fmtAt } from './format.js';
import { seatingPlan } from './seating.js';
import { timeline, projected, estimatedPosition, delayInfo } from './engine.js';
import { altitudeAt } from './profile.js';
import { cityOf } from './cities.js';

// ICAO prefix → [country, greeting, language]. Two-letter prefixes first, then one-letter regions.
const COUNTRIES = {
  LF: ['France', 'Bonjour', 'French'], ED: ['Germany', 'Guten Tag', 'German'], ET: ['Germany', 'Guten Tag', 'German'],
  EG: ['the UK', 'Hello', 'English'], EI: ['Ireland', 'Dia dhuit', 'Irish'], LE: ['Spain', 'Hola', 'Spanish'], GC: ['the Canary Islands', 'Hola', 'Spanish'],
  LI: ['Italy', 'Ciao', 'Italian'], LP: ['Portugal', 'Olá', 'Portuguese'], EH: ['the Netherlands', 'Hallo', 'Dutch'], EB: ['Belgium', 'Bonjour', 'French'],
  LS: ['Switzerland', 'Grüezi', 'Swiss German'], LO: ['Austria', 'Servus', 'German'], EK: ['Denmark', 'Hej', 'Danish'], EN: ['Norway', 'Hei', 'Norwegian'],
  ES: ['Sweden', 'Hej', 'Swedish'], EF: ['Finland', 'Moi', 'Finnish'], BI: ['Iceland', 'Halló', 'Icelandic'], LG: ['Greece', 'Yassou', 'Greek'],
  LT: ['Türkiye', 'Merhaba', 'Turkish'], EP: ['Poland', 'Dzień dobry', 'Polish'], LK: ['Czechia', 'Dobrý den', 'Czech'], LH: ['Hungary', 'Szia', 'Hungarian'],
  LR: ['Romania', 'Bună', 'Romanian'], LZ: ['Slovakia', 'Ahoj', 'Slovak'], LJ: ['Slovenia', 'Zdravo', 'Slovene'], LD: ['Croatia', 'Bok', 'Croatian'],
  LY: ['Serbia', 'Zdravo', 'Serbian'], LB: ['Bulgaria', 'Zdravei', 'Bulgarian'], LM: ['Malta', 'Bonġu', 'Maltese'], LC: ['Cyprus', 'Yassou', 'Greek'],
  EV: ['Latvia', 'Sveiki', 'Latvian'], EY: ['Lithuania', 'Labas', 'Lithuanian'], EE: ['Estonia', 'Tere', 'Estonian'], LA: ['Albania', 'Tungjatjeta', 'Albanian'],
  LL: ['Israel', 'Shalom', 'Hebrew'], OJ: ['Jordan', 'Marhaba', 'Arabic'], OM: ['the UAE', 'Marhaba', 'Arabic'], OT: ['Qatar', 'Marhaba', 'Arabic'],
  OE: ['Saudi Arabia', 'Marhaba', 'Arabic'], OB: ['Bahrain', 'Marhaba', 'Arabic'], OK: ['Kuwait', 'Marhaba', 'Arabic'], OO: ['Oman', 'Marhaba', 'Arabic'],
  OL: ['Lebanon', 'Marhaba', 'Arabic'], OP: ['Pakistan', 'Assalam-o-alaikum', 'Urdu'], HE: ['Egypt', 'Ahlan', 'Arabic'], GM: ['Morocco', 'Salam', 'Arabic'],
  DT: ['Tunisia', 'Aslema', 'Arabic'], FA: ['South Africa', 'Howzit', 'English'], HK: ['Kenya', 'Jambo', 'Swahili'], HT: ['Tanzania', 'Jambo', 'Swahili'],
  HA: ['Ethiopia', 'Selam', 'Amharic'], DG: ['Ghana', 'Akwaaba', 'Twi'], GO: ['Senegal', 'Bonjour', 'French'], FI: ['Mauritius', 'Bonzour', 'Creole'],
  FM: ['the Indian Ocean islands', 'Bonjour', 'French'], GV: ['Cape Verde', 'Olá', 'Portuguese'],
  VI: ['India', 'Namaste', 'Hindi'], VA: ['India', 'Namaste', 'Hindi'], VO: ['India', 'Vanakkam', 'Tamil'], VE: ['India', 'Namaste', 'Hindi'],
  VC: ['Sri Lanka', 'Ayubowan', 'Sinhala'], VN: ['Nepal', 'Namaste', 'Nepali'], VG: ['Bangladesh', 'Nomoshkar', 'Bengali'], VT: ['Thailand', 'Sawasdee', 'Thai'],
  VV: ['Vietnam', 'Xin chào', 'Vietnamese'], WS: ['Singapore', 'Hello', 'English'], WM: ['Malaysia', 'Selamat datang', 'Malay'], WI: ['Indonesia', 'Halo', 'Indonesian'],
  WA: ['Indonesia', 'Halo', 'Indonesian'], RP: ['the Philippines', 'Mabuhay', 'Filipino'], VH: ['Hong Kong', 'Nei hou', 'Cantonese'], VM: ['Macau', 'Nei hou', 'Cantonese'],
  RC: ['Taiwan', 'Nǐ hǎo', 'Mandarin'], RJ: ['Japan', 'Konnichiwa', 'Japanese'], RO: ['Japan', 'Haisai', 'Okinawan'], RK: ['South Korea', 'Annyeonghaseyo', 'Korean'],
  NZ: ['New Zealand', 'Kia ora', 'Māori'], PH: ['Hawaii', 'Aloha', 'Hawaiian'], MM: ['Mexico', 'Hola', 'Spanish'], MK: ['Jamaica', 'Wah gwaan', 'Patois'],
  MU: ['Cuba', 'Hola', 'Spanish'], MD: ['the Dominican Republic', 'Hola', 'Spanish'], TJ: ['Puerto Rico', 'Hola', 'Spanish'], MY: ['the Bahamas', 'Hello', 'English'],
  MR: ['Costa Rica', 'Pura vida', 'Spanish'], MP: ['Panama', 'Hola', 'Spanish'], TF: ['the French Caribbean', 'Bonjour', 'French'], TN: ['the Dutch Caribbean', 'Bon dia', 'Papiamento'],
  SB: ['Brazil', 'Olá', 'Portuguese'], SD: ['Brazil', 'Olá', 'Portuguese'], SN: ['Brazil', 'Olá', 'Portuguese'], SW: ['Brazil', 'Olá', 'Portuguese'],
  SA: ['Argentina', 'Hola', 'Spanish'], SC: ['Chile', 'Hola', 'Spanish'], SK: ['Colombia', 'Hola', 'Spanish'], SP: ['Peru', 'Hola', 'Spanish'],
  SE: ['Ecuador', 'Hola', 'Spanish'], SU: ['Uruguay', 'Hola', 'Spanish'], UB: ['Azerbaijan', 'Salam', 'Azerbaijani'], UG: ['Georgia', 'Gamarjoba', 'Georgian'],
  UK: ['Ukraine', 'Pryvit', 'Ukrainian'], OI: ['Iran', 'Salaam', 'Persian'], UD: ['Armenia', 'Barev', 'Armenian'], UA: ['Kazakhstan', 'Sälem', 'Kazakh'],
  UT: ['Uzbekistan', 'Salom', 'Uzbek'], EL: ['Luxembourg', 'Moien', 'Luxembourgish'], VR: ['the Maldives', 'Assalaamu alaikum', 'Dhivehi'], NF: ['Fiji', 'Bula', 'Fijian'],
  NT: ['French Polynesia', 'Ia ora na', 'Tahitian'], FS: ['the Seychelles', 'Bonzour', 'Creole'], HR: ['Rwanda', 'Muraho', 'Kinyarwanda'], HU: ['Uganda', 'Oli otya', 'Luganda'],
  DA: ['Algeria', 'Salam', 'Arabic'], DN: ['Nigeria', 'Hello', 'English'], FN: ['Angola', 'Olá', 'Portuguese'], VD: ['Cambodia', 'Suostei', 'Khmer'], VY: ['Myanmar', 'Mingalaba', 'Burmese'],
  MW: ['the Cayman Islands', 'Hello', 'English'], TB: ['Barbados', 'Hello', 'English'], MG: ['Guatemala', 'Hola', 'Spanish'], MS: ['El Salvador', 'Hola', 'Spanish'], SV: ['Venezuela', 'Hola', 'Spanish'],
  K: ['the US', 'Hello', 'English'], C: ['Canada', 'Hello', 'English'], Y: ['Australia', 'G\'day', 'English'], Z: ['China', 'Nǐ hǎo', 'Mandarin'],
  U: ['Russia', 'Privet', 'Russian'], P: ['the US', 'Hello', 'English'],
};
const QUEBEC = new Set(['CYUL', 'CYQB', 'CYMX', 'CYHU', 'CYBG']);
export const WINE_COUNTRIES = new Set(['France', 'Italy', 'Spain', 'Portugal', 'Chile', 'Argentina', 'South Africa', 'Australia', 'New Zealand', 'Germany', 'Georgia']);
const ALPINE = new Set(['Switzerland', 'Austria']);

export function countryOf(icao) {
  const code = String(icao || '').toUpperCase();
  if (QUEBEC.has(code)) return { country: 'Canada', hello: 'Bonjour', lang: 'French' };
  const hit = COUNTRIES[code.slice(0, 2)] || COUNTRIES[code.slice(0, 1)];
  return hit ? { country: hit[0], hello: hit[1], lang: hit[2] } : { country: null, hello: null, lang: null };
}

/** Weather in plain words from a METAR. */
export function weatherKind(metarText) {
  const m = parseMetar(metarText);
  if (!m) return { tempC: null, kind: null };
  const tokens = m.raw.split(/\sRMK\s/)[0].split(' ').slice(1).filter((t) => !/^(\d{3}|VRB)\d{2,3}/.test(t) && !/^RE/.test(t));
  const has = (re) => tokens.some((t) => re.test(t));
  let kind = 'cloudy';
  if (has(/^[+-]?(VC)?TS/)) kind = 'thunder';
  else if (has(/^[+-]?(SH)?SN|^[+-]?SG/)) kind = 'snow';
  else if (has(/^[+-]?(SH|FZ)?RA/)) kind = 'rain';
  else if (has(/^[+-]?(FZ)?DZ/)) kind = 'drizzle';
  else if (has(/^(MI|BC|PR|FZ)?FG$/)) kind = 'fog';
  else if (has(/^(BR|HZ)$/)) kind = 'mist';
  else if (has(/^(CAVOK|SKC|CLR|NSC|NCD)$/) || (!has(/^(BKN|OVC)/) && has(/^(FEW|SCT)/))) kind = 'clear';
  const gusty = (m.wind?.gustKt ?? 0) >= 25 || (m.wind?.speedKt ?? 0) >= 25;
  return { tempC: m.tempC, kind, gusty };
}

const placeName = (n) => titleCase(String(n || '').replace(/\b(INTL|INTERNATIONAL|AIRPORT|ARPT|APT|REGIONAL|RGNL|MUNICIPAL|MUNI)\b/gi, '').replace(/\s+/g, ' ').trim());
const thousands = (n) => Math.round(n).toLocaleString('en-US');

/** Ocean name for oceanic lat/long waypoints, e.g. 49N050W. */
function oceanAt(lat, lon) {
  if (lat === null || lon === null) return null;
  if (lat > 0 && lon > -75 && lon < -8) return 'North Atlantic';
  if (lat <= 0 && lon > -50 && lon < 15) return 'South Atlantic';
  if (lon >= 150 || lon <= -120) return 'Pacific';
  if (lat < 25 && lon > 45 && lon < 100) return 'Indian Ocean';
  if (lat > 66) return 'Arctic';
  return null;
}

function seasonAt(lat, monthIdx) {
  if (lat === null || lat === undefined) return null;
  if (Math.abs(lat) < 23.5) return 'tropical';
  const north = lat >= 0;
  const winter = north ? [11, 0, 1] : [5, 6, 7];
  const summer = north ? [5, 6, 7] : [11, 0, 1];
  if (winter.includes(monthIdx)) return 'winter';
  if (summer.includes(monthIdx)) return 'summer';
  return monthIdx >= 2 && monthIdx <= 4 ? (north ? 'spring' : 'autumn') : (north ? 'autumn' : 'spring');
}

export const crewCount = (seatCount) => Math.max(2, Math.ceil(seatCount / 50));

const staticCache = new Map();

/** Facts fixed for the whole flight. Cached per flight. */
export function flightFacts(state) {
  const key = `${state.id}|${state.seed}|${JSON.stringify(state.pax)}`;
  if (staticCache.has(key)) return staticCache.get(key);
  const o = state.ofp;
  const plan = seatingPlan(state);
  const L = plan.layout;
  const dest = countryOf(o.destination.icao);
  const orig = countryOf(o.origin.icao);
  const dWx = weatherKind(o.destination.metar);
  const oWx = weatherKind(o.origin.metar);
  const fixes = o.fixes || [];
  const oceanFix = fixes.find((f) => f.type === 'ltlg' && /^\d{2}[NS]\d{3}[EW]$/.test(f.ident) && oceanAt(f.lat, f.lon));
  const destLat = o.destination.lat ?? fixes.at(-1)?.lat ?? null;
  const month = new Date(o.times.schedOut).getUTCMonth();
  const cruiseAlts = [...new Set(fixes.filter((f) => f.stage === 'CRZ' && f.altFt).map((f) => f.altFt))];
  const tzDiff = Number.isFinite(o.times.destTzHours) && Number.isFinite(o.times.origTzHours) ? o.times.destTzHours - o.times.origTzHours : 0;
  const airMin = o.times.estEnrouteSec / 60;
  const facts = {
    dest: cityOf(o.destination.icao) || placeName(o.destination.name) || o.destination.icao,
    origin: cityOf(o.origin.icao) || placeName(o.origin.name) || o.origin.icao,
    destCode: o.destination.iata || o.destination.icao,
    originCode: o.origin.iata || o.origin.icao,
    destCountry: dest.country,
    origCountry: orig.country,
    intl: !!dest.country && !!orig.country && dest.country !== orig.country,
    hello: dest.hello,
    lang: dest.lang && dest.lang !== 'English' ? dest.lang : null,
    homeHello: orig.hello,
    ac: L.name,
    acFamily: L.family,
    wide: L.wide,
    reg: o.aircraft.reg,
    flight: o.callsign || [o.airline, o.flightNumber].filter(Boolean).join('') || null,
    fl: Number.isFinite(o.cruiseFl) ? `FL${String(o.cruiseFl).padStart(3, '0')}` : null,
    ft: Number.isFinite(o.cruiseFl) ? `${thousands(o.cruiseFl * 100)} feet` : null,
    cruiseFt: Number.isFinite(o.cruiseFl) ? o.cruiseFl * 100 : null,
    stepClimbs: Math.max(0, cruiseAlts.length - 1),
    distNm: o.distanceNm ? thousands(o.distanceNm) : null,
    distKm: o.distanceNm ? thousands(o.distanceNm * 1.852) : null,
    distMi: o.distanceNm ? thousands(o.distanceNm * 1.15078) : null,
    airMin,
    dur: fmtDuration(o.times.estEnrouteSec * 1000),
    destTemp: dWx.tempC,
    destWx: dWx.kind,
    destGusty: dWx.gusty,
    origTemp: oWx.tempC,
    origWx: oWx.kind,
    origGusty: oWx.gusty,
    tzDiff,
    ocean: oceanFix ? oceanAt(oceanFix.lat, oceanFix.lon) : null,
    alternate: o.alternate,
    seats: L.seatCount,
    pax: state.pax.total,
    load: state.pax.total / Math.max(1, L.seatCount),
    emptySeats: Math.max(0, L.seatCount - state.pax.total),
    crew: crewCount(L.seatCount),
    turbCount: state.turbulence.filter((s) => s.kind === 'enroute').length,
    firstTurb: state.turbulence.find((s) => s.kind === 'enroute')?.from ?? null,
    depRwy: o.origin.runway,
    arrRwy: o.destination.runway,
    season: seasonAt(destLat, month),
    taxiOutMin: Math.round(o.times.taxiOutSec / 60),
    rows: L.rows.length,
    noRow13: L.rows.length >= 13,
    wine: WINE_COUNTRIES.has(dest.country),
    alpine: ALPINE.has(dest.country),
    ski: ALPINE.has(dest.country) || (dWx.tempC !== null && dWx.tempC <= 3) || (seasonAt(destLat, month) === 'winter' && Math.abs(destLat ?? 0) > 40),
    beach: (dWx.tempC !== null && dWx.tempC >= 22) || seasonAt(destLat, month) === 'tropical',
    cold: dWx.tempC !== null && dWx.tempC <= 8,
    hot: dWx.tempC !== null && dWx.tempC >= 27,
  };
  staticCache.set(key, facts);
  if (staticCache.size > 4) staticCache.delete(staticCache.keys().next().value);
  return facts;
}

const rad = (d) => (d * Math.PI) / 180;
function bearing(a, b) {
  if ([a?.lat, a?.lon, b?.lat, b?.lon].some((v) => v === null || v === undefined)) return null;
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function mealFor(hour) {
  if (hour >= 4 && hour < 10.5) return 'breakfast';
  if (hour >= 10.5 && hour < 15) return 'lunch';
  if (hour >= 17 && hour < 22) return 'dinner';
  return 'meal';
}

const localHour = (ms, tz) => {
  const d = new Date(ms + (tz || 0) * 3600_000);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
};

/** Facts that change during the flight: position, remaining time, local times, outside air. */
export function liveFacts(state, now) {
  const f = flightFacts(state);
  const o = state.ofp;
  const a = state.actual;
  const tl = timeline(state, now);
  const p = state.started ? projected(state, now) : null;
  const pos = estimatedPosition(state, now);
  const airborne = !!a.off && !a.on;
  const elapsedSec = airborne ? (now - a.off) / 1000 : null;
  let oat = null;
  let wind = null;
  let windKind = null;
  let curFt = null;
  if (airborne && pos?.next) {
    const fixes = o.fixes.filter((x) => x.timeSec !== null);
    const iNext = fixes.findIndex((x) => x.ident === pos.next && x.timeSec > elapsedSec);
    const prev = fixes[iNext - 1];
    const next = fixes[iNext];
    if (prev && Number.isFinite(prev.oatC)) oat = Math.round(prev.oatC);
    const trk = bearing(prev, next);
    if (trk !== null && Number.isFinite(prev?.windDir) && Number.isFinite(prev?.windKt)) {
      const comp = Math.round(prev.windKt * Math.cos(rad(prev.windDir - ((trk + 180) % 360))));
      if (Math.abs(comp) >= 40) {
        wind = String(Math.abs(comp));
        windKind = comp > 0 ? 'tail' : 'head';
      }
    }
    curFt = Math.round(altitudeAt(o, elapsedSec) / 100) * 100;
  }
  const fraction = airborne ? Math.min(1, elapsedSec / o.times.estEnrouteSec) : null;
  const depHour = localHour(a.off ?? tl.off, o.times.origTzHours);
  const arrMs = p ? p.on : tl.on;
  const arrHour = localHour(arrMs, o.times.destTzHours);
  const delay = state.started ? Math.round(delayInfo(state, now).currentMin) : 0;
  const tzAbs = Math.abs(f.tzDiff);
  return {
    ...f,
    passed: airborne ? pos?.passed ?? null : null,
    next: airborne ? pos?.next ?? null : null,
    oat: oat !== null ? String(oat) : null,
    oatC: oat,
    wind,
    windKind,
    curFt,
    curFl: curFt ? `FL${String(Math.round(curFt / 100)).padStart(3, '0')}` : null,
    fraction,
    left: airborne && p ? fmtDuration(p.on - now) : null,
    leftMin: airborne && p ? (p.on - now) / 60_000 : null,
    elapsed: airborne ? fmtDuration(now - a.off) : null,
    depTime: fmtAt(a.off ?? tl.off, o.times.origTzHours),
    depHour,
    arrLocal: fmtAt(arrMs, o.times.destTzHours),
    arrHour,
    destNow: fmtAt(now, o.times.destTzHours),
    originNow: fmtAt(now, o.times.origTzHours),
    meal: mealFor(localHour(now, o.times.origTzHours)),
    tzAbs: tzAbs ? String(tzAbs % 1 ? tzAbs.toFixed(1) : tzAbs) : null,
    tzWay: f.tzDiff > 0 ? 'ahead' : f.tzDiff < 0 ? 'behind' : null,
    delay,
    d: String(delay),
    destTemp: f.destTemp !== null ? String(f.destTemp) : null,
    origTemp: f.origTemp !== null ? String(f.origTemp) : null,
    destTempC: f.destTemp,
    origTempC: f.origTemp,
    pax: String(f.pax),
    seats: String(f.seats),
    crew: String(f.crew),
    emptySeats: String(f.emptySeats),
    taxiOut: String(f.taxiOutMin),
  };
}
