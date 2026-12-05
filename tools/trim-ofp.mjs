// Shrink a full SimBrief JSON OFP (~1 MB) down to the fields Virtual Cabin reads,
// so it can be committed as a test fixture.
// Usage: node tools/trim-ofp.mjs full-ofp.json > tests/fixtures/my-flight.json
import { readFileSync } from 'node:fs';

const pick = (obj = {}, keys) => Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]]));
const AIRPORT = ['icao_code', 'iata_code', 'name', 'elevation', 'pos_lat', 'pos_long', 'timezone', 'plan_rwy', 'metar', 'metar_category'];
const FIX = ['ident', 'name', 'type', 'stage', 'via_airway', 'pos_lat', 'pos_long', 'distance', 'altitude_feet',
  'wind_dir', 'wind_spd', 'oat', 'oat_isa_dev', 'shear', 'time_leg', 'time_total', 'groundspeed', 'is_sid_star'];

export function trimOfp(d) {
  const fixes = Array.isArray(d.navlog?.fix) ? d.navlog.fix : d.navlog?.fix ? [d.navlog.fix] : [];
  return {
    fetch: d.fetch,
    params: pick(d.params, ['request_id', 'sequence_id', 'time_generated', 'airac', 'units']),
    general: pick(d.general, ['icao_airline', 'flight_number', 'initial_altitude', 'stepclimb_string', 'passengers',
      'route', 'route_distance', 'air_distance', 'gc_distance', 'cruise_tas', 'costindex']),
    origin: pick(d.origin, AIRPORT),
    destination: pick(d.destination, AIRPORT),
    alternate: pick(d.alternate, AIRPORT),
    atc: pick(d.atc, ['callsign']),
    aircraft: pick(d.aircraft, ['icaocode', 'icao_code', 'name', 'reg', 'max_passengers']),
    times: d.times,
    weights: pick(d.weights, ['pax_count', 'pax_count_actual', 'payload']),
    weather: pick(d.weather, ['orig_metar', 'dest_metar']),
    navlog: { fix: fixes.map((f) => pick(f, FIX)) },
  };
}

if (process.argv[2]) {
  const full = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  process.stdout.write(JSON.stringify(trimOfp(full), null, 1) + '\n');
}
