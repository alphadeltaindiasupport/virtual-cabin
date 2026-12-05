// Cabin layouts by aircraft type, built from the ICAO type code and seat count in the SimBrief OFP.
// Pure geometry, no DOM. Units: x runs along the fuselage from the nose (0) to the tail, in economy
// seat pitches; y runs across it in seat widths, 0 on the centreline and positive towards the
// aircraft's LEFT side (seat A, the boarding doors). Drawn nose-left, the left side is the bottom edge.

/**
 * Families share a seat plan and silhouette. `econ`/`prem` are seat groups across the cabin from
 * the left window to the right window, split by aisles. Lengths are in seat pitches.
 */
const FAMILIES = {
  turboprop: { econ: [2, 2], prem: null, premShare: 0, wide: false, engines: 2, mount: 'prop', nose: 3.2, front: 2.2, rear: 2.2, tail: 5, premPitch: 1.2, wingAt: 0.4, sweep: 0.06 },
  regional: { econ: [2, 2], prem: [1, 2], premShare: 0.12, wide: false, engines: 2, mount: 'tail', nose: 3.2, front: 2.2, rear: 2.2, tail: 6, premPitch: 1.35, wingAt: 0.42, sweep: 0.5 },
  ejet: { econ: [2, 2], prem: [1, 2], premShare: 0.12, wide: false, engines: 2, mount: 'wing', nose: 3.2, front: 2.2, rear: 2.4, tail: 5, premPitch: 1.35, wingAt: 0.37, sweep: 0.5 },
  a220: { econ: [2, 3], prem: [2, 2], premShare: 0.08, wide: false, engines: 2, mount: 'wing', nose: 3.4, front: 2.4, rear: 2.6, tail: 5, premPitch: 1.4, wingAt: 0.37, sweep: 0.5 },
  md80: { econ: [2, 3], prem: [2, 2], premShare: 0.09, wide: false, engines: 2, mount: 'tail', nose: 3.4, front: 2.4, rear: 2.6, tail: 6.5, premPitch: 1.4, wingAt: 0.4, sweep: 0.5 },
  narrow: { econ: [3, 3], prem: [2, 2], premShare: 0.09, wide: false, engines: 2, mount: 'wing', nose: 3.6, front: 2.6, rear: 2.8, tail: 5, premPitch: 1.45, wingAt: 0.36, sweep: 0.5 },
  b767: { econ: [2, 3, 2], prem: [1, 2, 1], premShare: 0.12, wide: true, engines: 2, mount: 'wing', nose: 4.6, front: 3.2, rear: 3.6, tail: 7, premPitch: 2, wingAt: 0.37, sweep: 0.58 },
  a330: { econ: [2, 4, 2], prem: [1, 2, 1], premShare: 0.12, wide: true, engines: 2, mount: 'wing', nose: 5, front: 3.4, rear: 4, tail: 8, premPitch: 2.1, wingAt: 0.37, sweep: 0.6 },
  a340: { econ: [2, 4, 2], prem: [1, 2, 1], premShare: 0.12, wide: true, engines: 4, mount: 'wing', nose: 5, front: 3.4, rear: 4, tail: 8, premPitch: 2.1, wingAt: 0.37, sweep: 0.6 },
  wide9: { econ: [3, 3, 3], prem: [1, 2, 1], premShare: 0.11, wide: true, engines: 2, mount: 'wing', nose: 5, front: 3.4, rear: 4, tail: 8, premPitch: 2.1, wingAt: 0.37, sweep: 0.6 },
  wide10: { econ: [3, 4, 3], prem: [1, 2, 1], premShare: 0.1, wide: true, engines: 2, mount: 'wing', nose: 5.4, front: 3.6, rear: 4.2, tail: 8.5, premPitch: 2.1, wingAt: 0.37, sweep: 0.62 },
  quad10: { econ: [3, 4, 3], prem: [1, 2, 1], premShare: 0.1, wide: true, engines: 4, mount: 'wing', nose: 5.6, front: 3.6, rear: 4.2, tail: 9, premPitch: 2.1, wingAt: 0.37, sweep: 0.66 },
};

/** ICAO type → [family, friendly name, typical seats]. Seat count from the OFP wins when present. */
const TYPES = {
  A318: ['narrow', 'A318', 132], A319: ['narrow', 'A319', 156], A19N: ['narrow', 'A319neo', 156],
  A320: ['narrow', 'A320', 180], A20N: ['narrow', 'A320neo', 186], A321: ['narrow', 'A321', 220], A21N: ['narrow', 'A321neo', 220],
  B736: ['narrow', '737-600', 130], B737: ['narrow', '737-700', 149], B738: ['narrow', '737-800', 189], B739: ['narrow', '737-900', 215],
  B37M: ['narrow', '737 MAX 7', 172], B38M: ['narrow', '737 MAX 8', 189], B39M: ['narrow', '737 MAX 9', 215], B3XM: ['narrow', '737 MAX 10', 230],
  B752: ['narrow', '757-200', 200], B753: ['narrow', '757-300', 243],
  B712: ['md80', '717', 134], MD81: ['md80', 'MD-81', 155], MD82: ['md80', 'MD-82', 155], MD83: ['md80', 'MD-83', 155], MD87: ['md80', 'MD-87', 130], MD88: ['md80', 'MD-88', 155], MD90: ['md80', 'MD-90', 172],
  BCS1: ['a220', 'A220-100', 135], BCS3: ['a220', 'A220-300', 160],
  E170: ['ejet', 'E170', 78], E75L: ['ejet', 'E175', 88], E75S: ['ejet', 'E175', 88], E190: ['ejet', 'E190', 114], E195: ['ejet', 'E195', 124],
  E290: ['ejet', 'E190-E2', 114], E295: ['ejet', 'E195-E2', 146],
  CRJ1: ['regional', 'CRJ100', 50], CRJ2: ['regional', 'CRJ200', 50], CRJ7: ['regional', 'CRJ700', 78], CRJ9: ['regional', 'CRJ900', 90], CRJX: ['regional', 'CRJ1000', 104],
  AT43: ['turboprop', 'ATR 42', 48], AT45: ['turboprop', 'ATR 42', 48], AT46: ['turboprop', 'ATR 42', 48],
  AT72: ['turboprop', 'ATR 72', 72], AT75: ['turboprop', 'ATR 72', 72], AT76: ['turboprop', 'ATR 72', 72],
  DH8A: ['turboprop', 'Dash 8-100', 37], DH8C: ['turboprop', 'Dash 8-300', 50], DH8D: ['turboprop', 'Dash 8 Q400', 78], SF34: ['turboprop', 'Saab 340', 34],
  B762: ['b767', '767-200', 214], B763: ['b767', '767-300', 261], B764: ['b767', '767-400', 296],
  A306: ['a330', 'A300', 266], A30B: ['a330', 'A300', 266], A310: ['a330', 'A310', 220],
  A332: ['a330', 'A330-200', 247], A333: ['a330', 'A330-300', 300], A338: ['a330', 'A330-800neo', 257], A339: ['a330', 'A330-900neo', 287],
  A342: ['a340', 'A340-200', 261], A343: ['a340', 'A340-300', 295], A345: ['a340', 'A340-500', 313], A346: ['a340', 'A340-600', 380],
  B788: ['wide9', '787-8', 248], B789: ['wide9', '787-9', 290], B78X: ['wide9', '787-10', 330],
  A359: ['wide9', 'A350-900', 325], A35K: ['wide9', 'A350-1000', 369], MD11: ['wide9', 'MD-11', 293], DC10: ['wide9', 'DC-10', 270], L101: ['wide9', 'L-1011', 260],
  B772: ['wide10', '777-200', 314], B77L: ['wide10', '777-200LR', 317], B773: ['wide10', '777-300', 368], B77W: ['wide10', '777-300ER', 396],
  B778: ['wide10', '777-8', 384], B779: ['wide10', '777-9', 426],
  B744: ['quad10', '747-400', 416], B748: ['quad10', '747-8', 410], A388: ['quad10', 'A380', 500],
};

const LETTERS = {
  2: ['A', 'C'],
  3: ['A', 'C', 'D'],
  4: ['A', 'C', 'D', 'F'],
  5: ['A', 'C', 'D', 'E', 'F'],
  6: ['A', 'B', 'C', 'D', 'E', 'F'],
  7: ['A', 'C', 'D', 'E', 'F', 'H', 'K'],
  8: ['A', 'C', 'D', 'E', 'F', 'G', 'H', 'K'],
  9: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'K'],
  10: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K'],
};
const WIDE_PREM_LETTERS = ['A', 'E', 'F', 'K'];

const AISLE_W = 0.85;
const WALL = 0.35;

const sum = (a) => a.reduce((x, y) => x + y, 0);

function guessFamily(seats) {
  if (seats <= 60) return 'turboprop';
  if (seats <= 110) return 'ejet';
  if (seats <= 240) return 'narrow';
  if (seats <= 330) return 'wide9';
  return 'wide10';
}

/** "A321-271NY" → "A321-271NY"; trims SimBrief's long airframe names a little. */
const prettyName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 24);

/**
 * Seat positions across the cabin for one row. Every class uses the same aisles, so premium groups
 * spread their seats over the space the economy group would take.
 */
function acrossPositions(econ, groups) {
  const wi = sum(econ) + (econ.length - 1) * AISLE_W;
  const out = [];
  const aisles = [];
  let edge = wi / 2; // left wall, on the positive side
  for (let g = 0; g < econ.length; g++) {
    const span = econ[g];
    const n = groups[g];
    const w = span / n;
    for (let i = 0; i < n; i++) out.push({ y: edge - w * (i + 0.5), w, group: g, edge: i === 0 || i === n - 1 });
    edge -= span;
    if (g < econ.length - 1) {
      aisles.push(edge - AISLE_W / 2);
      edge -= AISLE_W;
    }
  }
  return { positions: out, aisles, interior: wi };
}

/** Seat letter order to drop from a short last row: middle seats first. */
function dropOrder(econ) {
  const idx = [];
  let base = 0;
  for (const n of econ) {
    const mid = [];
    for (let i = 1; i < n - 1; i++) mid.push(base + i);
    idx.push(...mid);
    base += n;
  }
  base = 0;
  for (const n of econ) {
    idx.push(base + n - 1, base);
    base += n;
  }
  return [...new Set(idx)];
}

const rowLabel = (n) => (n >= 13 ? n + 1 : n); // no row 13

/**
 * Cabin layout for an OFP.
 * @param {object} ofp parsed OFP (aircraft.icao, aircraft.maxPax, aircraft.name)
 * @param {{ pax?: number }} [opts] passengers on board (the layout grows if they don't fit)
 */
export function cabinLayout(ofp, { pax = 0 } = {}) {
  const icao = String(ofp?.aircraft?.icao || '').toUpperCase();
  const known = TYPES[icao];
  const seatsWanted = Math.max(1, Math.round(Math.max(ofp?.aircraft?.maxPax || 0, pax || 0) || known?.[2] || 150));
  const familyKey = known?.[0] || guessFamily(seatsWanted);
  const fam = FAMILIES[familyKey];
  const econAbreast = sum(fam.econ);
  const across = acrossPositions(fam.econ, fam.econ);
  const premAcross = fam.prem ? acrossPositions(fam.econ, fam.prem) : null;
  const premAbreast = fam.prem ? sum(fam.prem) : 0;

  let premSeats = 0;
  if (premAbreast && seatsWanted >= 60) {
    const rows = Math.max(2, Math.round((fam.premShare * seatsWanted) / premAbreast));
    premSeats = Math.min(rows * premAbreast, Math.floor(seatsWanted * 0.25 / premAbreast) * premAbreast);
  }
  const econSeats = Math.max(0, seatsWanted - premSeats);
  const premRows = premAbreast ? premSeats / premAbreast : 0;
  const econRows = Math.ceil(econSeats / econAbreast);
  const lastRowSeats = econSeats - (econRows - 1) * econAbreast;

  const interior = across.interior;
  const width = interior + 2 * WALL;
  const half = width / 2;
  const seats = [];
  const rows = [];
  const zones = [];
  const doors = [];
  const lavs = [];
  const jumpseats = [];
  const dividers = [];
  const exits = [];
  let x = fam.nose;
  let rowNo = 0;
  const yIn = interior / 2;
  const aisleSeat = (p) => across.aisles.some((a) => Math.abs(Math.abs(a - p.y) - (p.w / 2 + AISLE_W / 2)) < 0.01);
  const aisleNear = (y) => across.aisles.reduce((best, a) => (Math.abs(a - y) < Math.abs(best - y) ? a : best), across.aisles[0]);

  const L = across.aisles[0];
  const R = across.aisles.at(-1);
  const twin = across.aisles.length > 1;
  /** Lavatory box: 'L' between the left aisle and the left wall, 'R' right of the right aisle, 'C' between twin aisles. */
  const lavBox = (x0, side, len = 1.05) => {
    let y0;
    let y1;
    let aisleY;
    if (side === 'L') [y0, y1, aisleY] = [L + AISLE_W / 2 + 0.05, yIn - 0.1, L];
    else if (side === 'R') [y0, y1, aisleY] = [-yIn + 0.1, R - AISLE_W / 2 - 0.05, R];
    else [y0, y1, aisleY] = [R + AISLE_W / 2 + 0.05, L - AISLE_W / 2 - 0.05, L];
    const zone = { kind: 'lav', x0, x1: x0 + len, y0, y1 };
    zones.push(zone);
    lavs.push({ x: x0 + len / 2, aisleY, zone });
  };
  const galleyBox = (x0, x1, side) => {
    if (x1 - x0 < 0.3) return;
    let y0 = -yIn + 0.1;
    let y1 = yIn - 0.1;
    if (side === 'R') y1 = R - AISLE_W / 2 - 0.05;
    else if (side === 'C') [y0, y1] = [R + AISLE_W / 2 + 0.05, L - AISLE_W / 2 - 0.05];
    zones.push({ kind: 'galley', x0, x1, y0, y1 });
  };
  const addDoor = (doorX, label) => {
    doors.push({ x: doorX, label });
    jumpseats.push({ x: doorX - 0.4, y: yIn - 0.35 }, { x: doorX - 0.4, y: -yIn + 0.35 });
  };

  /** A door zone. kind: front (behind the cockpit), mid (between cabins), door (mid-economy), rear. */
  const serviceZone = (len, kind, label) => {
    const x0 = x;
    const x1 = x + len;
    let doorX;
    if (kind === 'front') {
      doorX = x0 + 0.9;
      const lavLen = Math.min(1.05, x1 - 0.1 - (doorX + 0.55));
      galleyBox(doorX + 0.55, x1 - 0.1, 'R');
      if (twin) galleyBox(doorX + 0.55, x1 - 0.1, 'C');
      if (lavLen > 0.5) lavBox(doorX + 0.55, 'L', lavLen);
    } else if (kind === 'mid') {
      doorX = x0 + 0.9;
      galleyBox(doorX + 0.55, x1 - 0.1, 'C');
      lavBox(doorX + 0.55, 'L', Math.min(1.05, x1 - 0.1 - (doorX + 0.55)));
      lavBox(doorX + 0.55, 'R', Math.min(1.05, x1 - 0.1 - (doorX + 0.55)));
    } else if (kind === 'door') {
      doorX = x0 + 0.8;
      lavBox(x0 + 0.1, 'C', 0.85);
      lavBox(doorX + 0.45, 'L', x1 - 0.1 - (doorX + 0.45));
      lavBox(doorX + 0.45, 'R', x1 - 0.1 - (doorX + 0.45));
    } else {
      lavBox(x0 + 0.1, 'L');
      lavBox(x0 + 0.1, 'R');
      if (twin) {
        lavBox(x0 + 0.1, 'C');
        lavBox(x0 + 1.25, 'C');
      }
      doorX = x0 + (twin ? 2.55 : 1.6);
      galleyBox(doorX + 0.5, x1 - 0.1, 'full');
    }
    addDoor(doorX, label);
    x = x1;
    return { x0, x1, doorX };
  };

  const front = serviceZone(fam.front, 'front', '1');
  const cabinStart = x;

  // Premium cabin.
  for (let r = 0; r < premRows; r++) {
    rowNo++;
    const label = rowLabel(rowNo);
    const rx = x + fam.premPitch / 2;
    rows.push({ row: label, x: rx, cls: 'J' });
    premAcross.positions.forEach((p, i) => {
      const letter = fam.wide && premAbreast === 4 ? WIDE_PREM_LETTERS[i] : LETTERS[premAbreast][i];
      seats.push({ id: `${label}${letter}`, row: label, letter, x: rx, y: p.y, w: p.w, len: fam.premPitch * 0.78, cls: 'J', group: p.group, aisleY: aisleNear(p.y), window: i === 0 || i === premAbreast - 1, aisle: aisleSeat(p) });
    });
    x += fam.premPitch;
  }
  let mid = null;
  if (premRows) {
    dividers.push(x + 0.1);
    x += 0.2;
    if (fam.wide) mid = serviceZone(2.4, 'mid', '2');
  }

  // Economy cabin, with a door zone in the middle of long twin-aisle cabins and over-wing exits on long single-aisle ones.
  const midDoorAfter = fam.wide && econRows > 28 ? Math.round(econRows * 0.42) : null;
  const overwingAt = !fam.wide && econRows >= 20 ? [Math.round(econRows * 0.42), Math.round(econRows * 0.42) + 1] : [];
  const drop = new Set(dropOrder(fam.econ).slice(0, econAbreast - lastRowSeats));
  for (let r = 0; r < econRows; r++) {
    if (midDoorAfter !== null && r === midDoorAfter) serviceZone(2.2, 'door', '3');
    rowNo++;
    const label = rowLabel(rowNo);
    const pitch = overwingAt.includes(r) ? 1.25 : 1;
    const rx = x + pitch / 2;
    rows.push({ row: label, x: rx, cls: 'Y' });
    if (overwingAt.includes(r)) exits.push({ x: rx - pitch / 2 + 0.12 });
    across.positions.forEach((p, i) => {
      if (r === econRows - 1 && drop.has(i)) return;
      const letter = LETTERS[econAbreast][i];
      seats.push({ id: `${label}${letter}`, row: label, letter, x: rx, y: p.y, w: p.w, len: 0.72, cls: 'Y', group: p.group, aisleY: aisleNear(p.y), window: i === 0 || i === econAbreast - 1, aisle: aisleSeat(p) });
    });
    x += pitch;
  }
  const cabinEnd = x;
  const rear = serviceZone(fam.rear, 'rear', fam.wide ? '4' : '2');
  const length = x + fam.tail;

  // Silhouette.
  const wingX = length * fam.wingAt;
  const chord = length * (fam.wide ? 0.19 : 0.2);
  const height = width * (fam.engines === 4 ? 3.8 : fam.mount === 'tail' ? 2.6 : 3.1); // canvas band: wings are cut off at its edges
  const engines = [];
  if (fam.mount === 'tail') {
    for (const s of [1, -1]) engines.push({ x: length - fam.tail - 0.4, y: s * (half + 0.55), len: length * 0.075, w: width * 0.32 });
  } else {
    const stations = fam.engines === 4 ? [0.42, 1.02] : [fam.mount === 'prop' ? 0.62 : 0.58];
    for (const st of stations) {
      for (const s of [1, -1]) {
        const off = half + st * width;
        const le = wingX + fam.sweep * (off - half);
        const len = length * (fam.mount === 'prop' ? 0.1 : fam.wide ? 0.085 : 0.09);
        engines.push({ x: le - len * 0.3, y: s * off, len, w: width * (fam.mount === 'prop' ? 0.2 : fam.wide ? 0.3 : 0.32), prop: fam.mount === 'prop' });
      }
    }
  }

  const premiumDoorX = front.doorX;
  return {
    icao: icao || '?',
    name: known?.[1] || prettyName(ofp?.aircraft?.name) || icao || 'Aircraft',
    family: familyKey,
    wide: fam.wide,
    length,
    width,
    height,
    interior,
    nose: fam.nose,
    tail: fam.tail,
    cabin: { x0: cabinStart, x1: cabinEnd },
    aisles: across.aisles,
    seats,
    rows,
    premRows,
    zones,
    doors,
    exits,
    lavs,
    jumpseats,
    dividers,
    galleys: zones.filter((z) => z.kind === 'galley'),
    boardingDoors: mid ? [premiumDoorX, mid.doorX] : [premiumDoorX],
    serviceStarts: [front.x1, ...(mid ? [mid.x1] : []), rear.x0],
    wing: { x: wingX, chord, sweep: fam.sweep },
    engines,
    mount: fam.mount,
    engineCount: fam.engines,
    seatCount: seats.length,
  };
}

export const KNOWN_TYPES = Object.keys(TYPES);
