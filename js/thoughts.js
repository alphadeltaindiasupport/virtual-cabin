// Passenger thoughts for the cabin ticker: what people are thinking right now. Built from the phase,
// the passenger mix and what is actually happening (turbulence, seatbelt sign, service, delays,
// announcements, the landing and the live scores). Pure and seeded, so it can be tested.
import { CONFIG } from './config.js';
import { makeRng, hashString } from './rng.js';
import { timeline, projected, delayInfo, autoBeltWanted, turbulenceOutlook, MIN } from './engine.js';
import { categoryScores, satisfactionByType, overallScore } from './scoring.js';
import { SEAT_ROWS } from './comments.js';
import { fmtDuration, fmtFl, titleCase } from './format.js';

// Everyday chatter for each phase. LANDED = approach phase after touchdown.
const AMBIENT = {
  BOARDING: {
    business: ['Please let there be overhead bin space.', 'Three emails before the doors close. Go.', 'Hope we push on time — tight day.', 'Aisle seat, as always. Quick exit.'],
    nervous: ['Deep breaths. Safest way to travel. Deep breaths.', 'Seats over the wing are smoother, right?', 'Where are the nearest exits again?'],
    family: ['Who wants the window? No fighting!', 'Snacks, tablet, headphones… where are the headphones?', 'Please let the baby sleep this time.'],
    standard: ['Someone\'s in my seat. Classic.', 'Window seat. Nice.', 'Off to {dest}!', 'Is it rude to recline before takeoff?'],
  },
  TAXI_TAKEOFF: {
    business: ['Laptop away. Fine.', 'Let\'s get this show on the road.', 'Flight mode on. The inbox can wait.'],
    nervous: ['What was that noise? Is that normal?', 'Here we go… here we go…', 'Gripping the armrest. Totally fine.'],
    family: ['Look, we\'re going really fast!', 'Chew your sweet so your ears don\'t hurt.', 'Wave goodbye to {origin}!'],
    standard: ['Love that push back into the seat.', 'Goodbye, {origin}!', 'Long taxi today.'],
  },
  CLIMB_CRUISE: {
    business: ['Wi-Fi\'s slow, but it works.', 'Slide deck nearly done.', 'Should have upgraded. Legroom.'],
    nervous: ['If I don\'t look out of the window, I\'m fine.', 'What does that ding mean?', 'Smooth now. Long may it last.'],
    family: ['Are we there yet?', 'Movie number two, here we go.', 'Who needs the loo?'],
    standard: ['Cruising at {fl}. The clouds look like cotton wool.', 'Time for a nap.', '{left} to go.', 'Good book, quiet cabin. Bliss.'],
  },
  DESCENT: {
    business: ['Landing card done. Let\'s go.', 'Hope the taxi queue at {dest} is short.', 'Already planning the dash to passport control.'],
    nervous: ['My ears are popping.', 'Almost down. Almost down.', 'Why are the engines quieter? Is that normal?'],
    family: ['Shoes back on, everyone.', 'Swallow — it helps your ears.', 'Tidy up, we\'re nearly there.'],
    standard: ['First glimpse of {dest}!', 'Wonder what the weather\'s like down there.', 'That went quickly.'],
  },
  LANDING: {
    business: ['Thumb hovering over flight mode.', 'Bag down the moment we stop.'],
    nervous: ['Gear\'s down — I heard it. Good.', 'Holding my breath until we touch down.'],
    family: ['Hold my hand for the landing.', 'Look at all the little cars!'],
    standard: ['Runway lights!', 'Here comes {dest}.'],
  },
  LANDED: {
    business: ['Phone on. 47 notifications.', 'Doors open, doors open…'],
    nervous: ['Solid ground. Thank goodness.', 'We made it.'],
    family: ['Stay seated until the light goes off!', 'Who\'s got the teddy?'],
    standard: ['Welcome to {dest}.', 'Everyone unbuckling at once — here we go.'],
  },
  DEBOARDING: {
    business: ['Straight to the taxi rank.', 'Thanks, crew — no time to chat.'],
    nervous: ['Never been so happy to see a jet bridge.', 'Solid ground. Bliss.'],
    family: ['Has everyone got their bags?', 'Say thank you to the crew!'],
    standard: ['Thanks for the flight!', 'Right, where\'s baggage claim?'],
  },
};

// Chatter that only makes sense in smooth air.
const CALM_ONLY = new Set(['Smooth now. Long may it last.', 'Time for a nap.', 'Good book, quiet cabin. Bliss.', 'Cruising at {fl}. The clouds look like cotton wool.']);

const LATE_PHASES = ['DESCENT', 'LANDING'];

// Reactions to what is happening now. Higher `w` = more likely to make the strip.
const REACTIONS = [
  // turbulence
  { w: 10, type: 'nervous', mood: 'neg', when: (c) => c.turb && !c.beltOn, text: 'We\'re bouncing all over and the seatbelt sign is OFF?!' },
  { w: 9, type: 'standard', mood: 'neg', when: (c) => c.turb && !c.beltOn, text: 'Shouldn\'t the seatbelt sign be on for this?' },
  { w: 9, type: 'nervous', mood: 'neg', when: (c) => c.turb && c.turb.intensity !== 'light', text: 'White knuckles. Make it stop, make it stop…' },
  { w: 7, type: 'nervous', mood: 'neu', when: (c) => c.turb?.intensity === 'light', text: 'Just a little chop. Just a little chop. Breathe.' },
  { w: 7, type: 'family', mood: 'neu', when: (c) => c.turb, text: 'Hold on tight, sweetie — it\'s like a bumpy road.' },
  { w: 6, type: 'standard', mood: 'neu', when: (c) => c.turb?.intensity === 'severe', text: 'Whoa! My drink just levitated.' },
  { w: 6, type: 'business', mood: 'neg', when: (c) => c.turb, text: 'Can\'t type a single word in this.' },
  { w: 6, type: 'nervous', mood: 'pos', when: (c) => !c.turb && c.turbSoon && c.beltOn, text: 'Belts on before the bumps — good, the crew are on it.' },
  { w: 8, type: 'standard', mood: 'pos', when: (c) => c.throughTurb === 'secure', text: 'Glad we were all buckled in for that.' },
  { w: 10, type: 'family', mood: 'neg', when: (c) => c.recent('hotDrinkSpill', 20), text: 'Hot coffee all over my lap. Why serve it right before the bumps?!' },
  { w: 10, type: 'nervous', mood: 'neg', when: (c) => c.recent('turbulenceInjury', 30), text: 'Someone hit their head on the ceiling. I\'m shaking.' },
  // seatbelt sign
  { w: 8, type: 'family', mood: 'neg', when: (c) => c.calmBeltLong, text: 'Smooth as glass and the sign\'s still on — the kids are desperate for the loo.' },
  { w: 7, type: 'standard', mood: 'neg', when: (c) => c.calmBeltLong, text: 'Seatbelt sign\'s been on forever. Is something wrong?' },
  { w: 6, type: 'standard', mood: 'pos', when: (c) => c.cruising && !c.beltOn && c.beltOffRecently, text: 'Sign\'s off — time to stretch my legs.' },
  { w: 9, type: 'nervous', mood: 'neg', when: (c) => c.phase === 'TAXI_TAKEOFF' && !c.beltOn, text: 'Seatbelt sign off for takeoff? That can\'t be right.' },
  { w: 9, type: 'nervous', mood: 'neg', when: (c) => LATE_PHASES.includes(c.phase) && !c.landed && !c.beltOn, text: 'We\'re coming down and the seatbelt sign is off?' },
  // service
  { w: 7, type: 'family', mood: 'pos', when: (c) => c.serving?.round === 'drinks', text: 'Trolley\'s coming! Apple juice for the little one.' },
  { w: 6, type: 'business', mood: 'pos', when: (c) => c.serving?.hot, text: 'Coffee. Finally. Black, please.' },
  { w: 7, type: 'standard', mood: 'pos', when: (c) => c.serving?.round === 'meal', text: 'Chicken or pasta? I can smell both.' },
  { w: 6, type: 'family', mood: 'pos', when: (c) => c.serving?.round === 'snack', text: 'Please be the cookies, please be the cookies…' },
  { w: 5, type: 'standard', mood: 'pos', when: (c) => c.serving?.round === 'clear', text: 'Thanks for taking the tray — more knee room.' },
  { w: 8, type: 'standard', mood: 'neg', when: (c) => c.svc?.paused, text: 'They parked the trolley next to me and sat down. So close…' },
  { w: 6, type: 'family', mood: 'neg', when: (c) => c.dirty && !c.svc && c.phase === 'CLIMB_CRUISE', text: 'Still got empty cups on the tray. Anyone collecting?' },
  { w: 8, type: 'standard', mood: 'neg', when: (c) => c.dirty && LATE_PHASES.includes(c.phase), text: 'We\'re descending and my tray\'s still full of rubbish.' },
  { w: 7, type: 'family', mood: 'neg', when: (c) => c.hungry, text: 'When\'s the food coming? The kids are starving.' },
  { w: 6, type: 'business', mood: 'neg', when: (c) => c.hungry, text: 'An hour in and not even a glass of water.' },
  { w: 5, type: 'family', mood: 'pos', when: (c) => c.justServed, text: 'Full tummies, happy kids. Thanks, crew!' },
  // punctuality
  { w: 8, type: 'business', mood: 'neg', when: (c) => c.delay >= 10 && !c.apologized, text: '{d} minutes late and not a word from the crew.' },
  { w: 6, type: 'business', mood: 'neg', when: (c) => c.delay >= 10 && c.apologized, text: '{d} minutes late. At least they apologised.' },
  { w: 5, type: 'standard', mood: 'neg', when: (c) => c.delay >= 20, text: 'My connection is looking very tight now.' },
  { w: 4, type: 'business', mood: 'pos', when: (c) => c.phase === 'TAXI_TAKEOFF' && c.delay <= CONFIG.delay.graceMin && c.inPhaseMin <= 5, text: 'Pushed back right on time. Love it.' },
  // announcements
  { w: 6, type: 'standard', mood: 'pos', when: (c) => c.announced('welcome', 10), text: 'Nice welcome from the crew.' },
  { w: 5, type: 'nervous', mood: 'pos', when: (c) => c.announced('welcome', 10) || c.announced('topOfDescent', 10), text: 'The crew sound so calm. That helps.' },
  { w: 7, type: 'business', mood: 'neg', when: (c) => c.phase === 'BOARDING' && !c.welcomed && c.untilPushMin <= 5, text: 'Nobody\'s even said hello yet.' },
  { w: 6, type: 'standard', mood: 'pos', when: (c) => c.announced('topOfDescent', 10), text: 'Landing in {dest} soon — good to know.' },
  { w: 7, type: 'nervous', mood: 'neg', when: (c) => c.phase === 'DESCENT' && !c.todAnnounced && c.inPhaseMin >= 3, text: 'My ears are popping — are we going down? Nobody said.' },
  { w: 8, type: 'nervous', mood: 'neg', when: (c) => c.phase === 'LANDING' && !c.landed && !c.prepAnnounced, text: 'Are we landing? Nobody told us to get ready.' },
  { w: 5, type: 'family', mood: 'pos', when: (c) => c.announced('delayApology', 10), text: 'At least they keep us updated about the delay.' },
  // landing
  { w: 9, type: 'nervous', mood: 'pos', when: (c) => c.landing === 'smooth', text: 'Didn\'t even feel the touchdown. Butter!' },
  { w: 6, type: 'standard', mood: 'pos', when: (c) => c.landing === 'normal', text: 'Nice landing. Welcome to {dest}.' },
  { w: 7, type: 'standard', mood: 'neu', when: (c) => c.landing === 'firm', text: 'Bit of a thud there, but we\'re down.' },
  { w: 10, type: 'nervous', mood: 'neg', when: (c) => c.landing === 'hard', text: 'That landing rattled my teeth. Is the plane okay?!' },
  { w: 9, type: 'family', mood: 'neg', when: (c) => c.landing === 'hard', text: 'The baby woke up screaming at that landing.' },
  // how the flight is going overall
  { w: 4, type: 'standard', mood: 'pos', when: (c) => c.mood >= 90 && c.phase !== 'BOARDING', text: 'Honestly, a really pleasant flight so far.' },
  { w: 5, type: 'standard', mood: 'neg', when: (c) => c.mood < 55, text: 'This crew could really do better.' },
  { w: 5, type: 'family', mood: 'neg', when: (c) => c.cat('service') < 60, text: 'Service has been patchy today.' },
  { w: 5, type: 'nervous', mood: 'neg', when: (c) => c.cat('comfort') < 60, text: 'This flight has been rough on my nerves.' },
  { w: 5, type: 'business', mood: 'pos', when: (c) => c.phase === 'DEBOARDING' && Math.abs(c.arrDelay) <= CONFIG.delay.graceMin, text: 'Right on time — I\'ll make my meeting.' },
  { w: 5, type: 'business', mood: 'neg', when: (c) => c.phase === 'DEBOARDING' && c.arrDelay > 15, text: 'Late again. Rebooking my meeting.' },
];

const placeName = (n) => titleCase(String(n || '').replace(/\b(INTL|INTERNATIONAL|AIRPORT|ARPT|APT)\b/gi, '').replace(/\s+/g, ' ').trim());

function context(state, now) {
  const a = state.actual;
  const o = state.ofp;
  const tl = timeline(state, now);
  const turb = state.turbulence.find((s) => s.status === 'active') || null;
  const cruising = state.phase === 'CLIMB_CRUISE' && !!a.off && now >= a.off + tl.tocMs;
  const leadMs = (CONFIG.seatbelt.autoLeadMin + 3) * MIN;
  const turbSoon = turbulenceOutlook(state, now).some((s) => s.status === 'pending' && s.etaMs !== null && s.etaMs >= 0 && s.etaMs <= leadMs);
  const lastThrough = state.turbulence.filter((s) => s.status === 'done' && s.endedAt && now - s.endedAt <= 5 * MIN).at(-1);
  const beltLog = state.belt.log;
  const lastOn = [...beltLog].reverse().find((e) => e.on);
  const lastOff = [...beltLog].reverse().find((e) => !e.on);
  const calmSince = cruising && lastOn ? Math.max(lastOn.at, a.off + tl.tocMs) : null;
  const svc = state.service.active;
  const doneRounds = state.service.done.filter((d) => d.round !== 'clear');
  const lastServed = doneRounds.at(-1);
  const cats = categoryScores(state);
  const delay = Math.round(delayInfo(state, now).currentMin);
  const phaseAt = state.phaseLog.at(-1)?.at ?? now;
  const announced = (key, min) => !!state.announcements[key] && now - state.announcements[key] <= min * MIN;
  return {
    phase: state.phase,
    beltOn: state.belt.on,
    turb,
    turbSoon,
    throughTurb: lastThrough ? (lastThrough.beltOffSec < CONFIG.turbulence.beltOffToleranceSec ? 'secure' : 'unsecured') : null,
    cruising,
    calmBeltLong: state.belt.on && calmSince !== null && !autoBeltWanted(state, now) && now - calmSince >= CONFIG.seatbelt.calmCruiseGraceMin * MIN,
    beltOffRecently: !!lastOff && now - lastOff.at <= 5 * MIN,
    svc,
    serving: svc && !svc.paused ? svc : null,
    dirty: state.service.dirty,
    hungry: cruising && !svc && doneRounds.length === 0 && state.plan.rounds.length > 0 && now - a.off >= 60 * MIN,
    justServed: !!lastServed && now - lastServed.completedAt <= 10 * MIN,
    delay,
    arrDelay: a.in ? Math.round((a.in - tl.in) / MIN) : delay,
    apologized: !!state.announcements.delayApology,
    inPhaseMin: (now - phaseAt) / MIN,
    untilPushMin: (tl.out - now) / MIN,
    welcomed: !!state.announcements.welcome,
    todAnnounced: !!state.announcements.topOfDescent,
    prepAnnounced: !!state.announcements.prepareLanding,
    announced,
    recent: (key, min) => state.incidents.some((i) => i.key === key && now - i.at <= min * MIN),
    landed: !!state.landing,
    landing: state.landing?.rating && state.landing.rating !== 'skip' ? state.landing.rating : null,
    mood: overallScore(satisfactionByType(cats, state.pax)),
    cat: (k) => cats[k]?.score ?? 100,
    vars: {
      dest: placeName(o.destination.name) || o.destination.icao,
      origin: placeName(o.origin.name) || o.origin.icao,
      fl: Number.isFinite(o.cruiseFl) ? fmtFl(o.cruiseFl) : null,
      left: a.off && !a.on ? fmtDuration(projected(state, now).on - now) : null,
      d: String(delay),
    },
  };
}

/** Replace {placeholders}; null if one has no value (the line is then skipped). */
function fill(text, vars) {
  let missing = false;
  const out = text.replace(/\{(\w+)\}/g, (_, k) => {
    const v = vars[k];
    if (v === null || v === undefined || v === '') missing = true;
    return v ?? '';
  });
  return missing ? null : out;
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Thoughts for the ticker: reactions to what's happening first, then everyday chatter for the phase.
 * `salt` varies the pick from one pass of the ticker to the next.
 * @returns {{ type: string, seat: string, mood: 'pos'|'neg'|'neu', text: string }[]}
 */
export function cabinThoughts(state, now, { count = 6, salt = 0 } = {}) {
  if (!state?.started || state.phase === 'COMPLETE') return [];
  const rng = makeRng((state.seed ^ hashString(`${state.phase}:${salt}`)) >>> 0);
  const c = context(state, now);
  const present = Object.keys(CONFIG.passengers.types).filter((t) => (state.pax.mix[t] || 0) > 0);
  const seen = new Set();
  const out = [];
  const add = (type, mood, raw) => {
    const text = fill(raw, c.vars);
    if (!text || seen.has(text) || out.length >= count) return;
    seen.add(text);
    const [lo, hi] = SEAT_ROWS[type] || [1, 30];
    out.push({ type, seat: `${rng.int(lo, hi)}${rng.pick(['A', 'B', 'C', 'D', 'E', 'F'])}`, mood, text });
  };

  const reactions = REACTIONS.filter((r) => present.includes(r.type) && r.when(c))
    .map((r) => ({ ...r, score: r.w + rng() * 3 }))
    .sort((x, y) => y.score - x.score)
    .slice(0, Math.ceil(count / 2));
  for (const r of reactions) add(r.type, r.mood, r.text);

  const phaseKey = state.phase === 'LANDING' && state.landing ? 'LANDED' : state.phase;
  const pool = AMBIENT[phaseKey] || {};
  const lines = (t) => (pool[t] || []).filter((text) => !(c.turb && CALM_ONLY.has(text)));
  const ambient = shuffle(present.flatMap((t) => lines(t).map((text) => ({ type: t, text }))), rng);
  for (const a of ambient) add(a.type, 'neu', a.text);
  return out;
}

/** Changes whenever the cabin situation does, so the ticker can refresh straight away. */
export function thoughtsKey(state) {
  if (!state?.started) return '';
  const s = state.service.active;
  return [
    state.phase,
    state.landing?.rating || '',
    state.turbulence.findIndex((t) => t.status === 'active'),
    state.belt.on ? 1 : 0,
    s ? `${s.item}${s.paused ? '-paused' : ''}` : '',
    state.incidents.length,
    Object.values(state.announcements).filter(Boolean).length,
  ].join('|');
}

export const THOUGHT_ICONS = { business: '💼', nervous: '😰', family: '👪', standard: '🙂' };
