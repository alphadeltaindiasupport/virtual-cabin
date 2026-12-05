// SimBrief OFP fetching and parsing. Pure functions — no DOM access — so they run in Node tests too.

export const SIMBRIEF_ENDPOINT = 'https://www.simbrief.com/api/xml.fetcher.php';

export class SimbriefError extends Error {
  /**
   * @param {'empty'|'offline'|'network'|'timeout'|'notfound'|'http'|'parse'|'noplan'} code
   * @param {string} message user-facing explanation
   */
  constructor(code, message, detail) {
    super(message);
    this.name = 'SimbriefError';
    this.code = code;
    this.detail = detail;
  }
}

/** Build the fetch URL. Digits-only input is treated as a Pilot ID unless `kind` says otherwise. */
export function buildUrl(input, kind = 'auto') {
  const q = String(input ?? '').trim();
  const asId = kind === 'userid' || (kind === 'auto' && /^\d+$/.test(q));
  const param = asId ? 'userid' : 'username';
  return `${SIMBRIEF_ENDPOINT}?${param}=${encodeURIComponent(q)}&json=1`;
}

/**
 * Fetch and parse the latest OFP for a SimBrief username or Pilot ID.
 * Throws SimbriefError with a user-facing message on every failure path.
 */
export async function fetchOfp(input, { fetchImpl = globalThis.fetch, timeoutMs = 20000, online } = {}) {
  const q = String(input ?? '').trim();
  if (!q) throw new SimbriefError('empty', 'Enter your SimBrief username or Pilot ID.');
  const isOnline = online ?? (typeof navigator !== 'undefined' ? navigator.onLine !== false : true);
  if (!isOnline) {
    throw new SimbriefError('offline', 'You appear to be offline. Connect to the internet to fetch your SimBrief flight plan, or load a saved OFP JSON file.');
  }

  const kind = /^\d+$/.test(q) ? 'userid' : 'username';
  try {
    return await fetchOnce(buildUrl(q, kind), { fetchImpl, timeoutMs });
  } catch (err) {
    // A digits-only *username* exists in the wild: retry as username before giving up.
    if (err instanceof SimbriefError && err.code === 'notfound' && kind === 'userid') {
      return fetchOnce(buildUrl(q, 'username'), { fetchImpl, timeoutMs });
    }
    throw err;
  }
}

async function fetchOnce(url, { fetchImpl, timeoutMs }) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetchImpl(url, { signal: controller?.signal, cache: 'no-store', credentials: 'omit' });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new SimbriefError('timeout', `SimBrief didn't answer within ${Math.round(timeoutMs / 1000)} seconds. Try again in a moment.`, err);
    }
    // fetch() rejects with a TypeError for DNS/offline failures *and* CORS blocks — the browser can't tell us which.
    throw new SimbriefError(
      'network',
      "Couldn't reach SimBrief. Check your connection. If you are online, something is blocking the request (an ad/content blocker, a corporate network filter, or a CORS restriction) — allow simbrief.com or load your OFP as a JSON file instead.",
      err,
    );
  } finally {
    if (timer) clearTimeout(timer);
  }

  const text = await res.text().catch(() => '');
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  const status = str(json?.fetch?.status);
  if (!res.ok || (status && status !== 'Success')) {
    if (status && /unknown user|no user|invalid user/i.test(status)) {
      throw new SimbriefError('notfound', 'SimBrief doesn\'t know that username or Pilot ID. Check the spelling — your Pilot ID is on simbrief.com under Account Settings.', status);
    }
    if (status && /no flight plan|no ofp|not found/i.test(status)) {
      throw new SimbriefError('noplan', 'No flight plan found for this account. Generate an OFP on simbrief.com first.', status);
    }
    const why = status ? status.replace(/^Error:\s*/i, '') : `HTTP ${res.status}`;
    throw new SimbriefError('http', `SimBrief returned an error: ${why}.`, status || res.status);
  }
  if (!json) throw new SimbriefError('parse', 'SimBrief sent a response that isn\'t valid JSON. Try again in a moment.');
  return parseOfp(json);
}

// ------------------------------------------------------------------ parsing helpers

/** SimBrief's XML→JSON turns empty elements into `{}`; normalise those to null. */
export function str(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'object') return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

export function num(v) {
  const s = str(v);
  if (s === null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function asArray(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object' && Object.keys(v).length) return [v];
  return [];
}

const tsMs = (v) => {
  const n = num(v);
  return n === null ? null : n * 1000;
};

function airport(a = {}, metarFallback) {
  return {
    icao: str(a.icao_code) || '????',
    iata: str(a.iata_code),
    name: str(a.name) || str(a.icao_code) || 'Unknown airport',
    elevationFt: num(a.elevation),
    lat: num(a.pos_lat),
    lon: num(a.pos_long),
    tzHours: num(a.timezone),
    runway: str(a.plan_rwy),
    metar: (str(a.metar) || str(metarFallback) || '').replace(/\s+/g, ' ').trim() || null,
  };
}

/**
 * Turn a raw SimBrief JSON OFP into the compact plan object the app uses.
 * Throws SimbriefError('parse') when essential data is missing.
 */
export function parseOfp(raw) {
  if (!raw || typeof raw !== 'object') throw new SimbriefError('parse', 'That file is not a SimBrief OFP.');
  const general = raw.general || {};
  const times = raw.times || {};
  const origin = airport(raw.origin, raw.weather?.orig_metar);
  const destination = airport(raw.destination, raw.weather?.dest_metar);

  if (origin.icao === '????' || destination.icao === '????' || !raw.times) {
    throw new SimbriefError('parse', 'The OFP is missing its origin, destination or times — is this a SimBrief JSON flight plan?');
  }

  const fixes = asArray(raw.navlog?.fix).map((f) => ({
    ident: str(f.ident) || '?',
    name: str(f.name),
    type: str(f.type),
    stage: str(f.stage),
    airway: str(f.via_airway),
    lat: num(f.pos_lat),
    lon: num(f.pos_long),
    distNm: num(f.distance),
    altFt: num(f.altitude_feet),
    windDir: num(f.wind_dir),
    windKt: num(f.wind_spd),
    oatC: num(f.oat),
    isaDevC: num(f.oat_isa_dev),
    shear: num(f.shear),
    timeSec: num(f.time_total),
  }));

  const schedOut = tsMs(times.sched_out);
  const schedOff = tsMs(times.sched_off);
  const schedOn = tsMs(times.sched_on);
  const schedIn = tsMs(times.sched_in);
  const estEnrouteSec = num(times.est_time_enroute) ?? num(times.sched_time_enroute) ?? (schedOn && schedOff ? (schedOn - schedOff) / 1000 : null);
  if (!schedOut || !estEnrouteSec) {
    throw new SimbriefError('parse', 'The OFP has no scheduled times, so phases can\'t be planned.');
  }
  const taxiOutSec = num(times.taxi_out) ?? (schedOff && schedOut ? (schedOff - schedOut) / 1000 : 900);
  const taxiInSec = num(times.taxi_in) ?? (schedIn && schedOn ? (schedIn - schedOn) / 1000 : 300);

  const toc = fixes.find((f) => f.ident === 'TOC');
  const tod = fixes.find((f) => f.ident === 'TOD');
  const initialAlt = num(general.initial_altitude);
  const maxAlt = Math.max(initialAlt || 0, ...fixes.map((f) => f.altFt || 0));

  const airline = str(general.icao_airline);
  const flightNumber = str(general.flight_number);
  const callsign = str(raw.atc?.callsign) || `${airline || ''}${flightNumber || ''}` || null;

  return {
    id: str(raw.params?.request_id) || str(raw.params?.sequence_id) || String(num(raw.params?.time_generated) || Date.now()),
    generatedAt: tsMs(raw.params?.time_generated),
    airac: str(raw.params?.airac),
    units: str(raw.params?.units) || 'kgs',
    airline,
    flightNumber,
    callsign,
    origin,
    destination,
    alternate: str(raw.alternate?.icao_code),
    aircraft: {
      icao: str(raw.aircraft?.icaocode) || str(raw.aircraft?.icao_code) || '?',
      name: str(raw.aircraft?.name) || str(raw.aircraft?.icaocode) || 'Aircraft',
      reg: str(raw.aircraft?.reg),
      maxPax: num(raw.aircraft?.max_passengers),
    },
    route: str(general.route) || '',
    distanceNm: num(general.route_distance) ?? num(general.gc_distance),
    cruiseFl: initialAlt ? Math.round(initialAlt / 100) : null,
    maxFl: maxAlt ? Math.round(maxAlt / 100) : null,
    pax: num(raw.weights?.pax_count_actual) ?? num(raw.weights?.pax_count) ?? num(general.passengers),
    times: {
      schedOut,
      schedOff: schedOff ?? schedOut + taxiOutSec * 1000,
      schedOn: schedOn ?? (schedOff ?? schedOut + taxiOutSec * 1000) + estEnrouteSec * 1000,
      schedIn: schedIn ?? (schedOn ?? schedOut + (taxiOutSec + estEnrouteSec) * 1000) + taxiInSec * 1000,
      estOut: tsMs(times.est_out),
      estOn: tsMs(times.est_on),
      estEnrouteSec,
      taxiOutSec,
      taxiInSec,
      origTzHours: num(times.orig_timezone) ?? origin.tzHours,
      destTzHours: num(times.dest_timezone) ?? destination.tzHours,
    },
    tocSec: toc?.timeSec ?? null,
    todSec: tod?.timeSec ?? null,
    fixes,
  };
}
