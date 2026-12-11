// Short passenger comments for the flight report, chosen from what actually happened. Members of
// the flight's cast also give their own verdict on the trip they were making. Who says what follows
// their own experience (mood.js): complaints come from the passengers who had the worst flight, praise
// from those who had the best, and the unhappiest and happiest describe what made their flight.
import { CONFIG } from './config.js';
import { makeRng } from './rng.js';
import { ROUND_LABELS } from './service.js';
import { seatingPlan, seatFor } from './seating.js';
import { flightCast, purposeById } from './cast.js';
import { flightFacts } from './facts.js';
import { moodSummary, passengerMood } from './mood.js';

const TEMPLATES = [
  // ---- nervous flyers: turbulence & landing
  { type: 'nervous', w: 10, mood: 'neg', when: (c) => c.has('turbulenceInjury'), text: 'Someone across the aisle hit the ceiling when we dropped — and the seatbelt sign wasn\'t even on!' },
  { type: 'nervous', w: 8, mood: 'neg', when: (c) => c.has('turbulenceBeltOff'), text: 'We hit bumps with the seatbelt sign off. I\'m still shaking.' },
  { type: 'nervous', w: 9, mood: 'neg', when: (c) => c.landing === 'hard', text: 'That landing rattled my teeth. I genuinely thought something was wrong.' },
  { type: 'nervous', w: 6, mood: 'neg', when: (c) => c.has('missedTopOfDescent') || c.has('missedPrepareLanding'), text: 'Nobody told us we were going down — my ears popped and I panicked.' },
  { type: 'nervous', w: 5, mood: 'pos', when: (c) => c.securedSegments > 0 && !c.has('turbulenceBeltOff'), text: 'The bumps were scary, but the crew had us buckled in well before. Thank you.' },
  { type: 'nervous', w: 5, mood: 'pos', when: (c) => c.landing === 'smooth', text: 'Didn\'t even feel the touchdown. Please thank the pilots!' },
  { type: 'nervous', w: 3, mood: 'pos', when: (c) => c.cat('comfort') >= 90, text: 'Smoothest flight I\'ve had in years. I actually relaxed.' },
  // ---- business: punctuality
  { type: 'business', w: 9, mood: 'neg', when: (c) => c.arr >= 15 && !c.apologized, text: '{arr} minutes late and not a word of apology. Next time I fly someone else.' },
  { type: 'business', w: 6, mood: 'neg', when: (c) => c.arr >= 15 && c.apologized, text: '{arr} minutes late and I missed my meeting — at least the crew owned up to it.' },
  { type: 'business', w: 4, mood: 'neg', when: (c) => c.arr > CONFIG.delay.graceMin && c.arr < 15, text: 'A few minutes late. Tight for my connection.' },
  { type: 'business', w: 4, mood: 'pos', when: (c) => Math.abs(c.arr) <= CONFIG.delay.graceMin, text: 'Right on schedule. That\'s all I ask.' },
  { type: 'business', w: 5, mood: 'pos', when: (c) => c.arr < -CONFIG.delay.graceMin, text: 'Arrived {early} minutes early — impressive.' },
  { type: 'business', w: 3, mood: 'neg', when: (c) => c.has('missedWelcome'), text: 'The crew never even introduced themselves. Very impersonal.' },
  { type: 'business', w: 2, mood: 'pos', when: (c) => c.hot && c.cat('service') >= 85, text: 'Efficient service and a decent coffee — got through my emails.' },
  // ---- families: service
  { type: 'family', w: 9, mood: 'neg', when: (c) => c.has('hotDrinkSpill'), text: 'Hot coffee went everywhere when we hit the bumps. Why serve it right before turbulence?' },
  { type: 'family', w: 8, mood: 'neg', when: (c) => c.missing.length > 0, text: 'The kids were starving — the {missing} never came round.' },
  { type: 'family', w: 6, mood: 'neg', when: (c) => c.has('unclearedAtDescent') || c.has('unclearedAtLanding'), text: 'Our trays sat there full of rubbish until we landed.' },
  { type: 'family', w: 5, mood: 'neg', when: (c) => c.has('beltOnCalmCruise'), text: 'The seatbelt sign stayed on forever in smooth air — try keeping two toddlers seated that long!' },
  { type: 'family', w: 5, mood: 'neg', when: (c) => c.landing === 'hard', text: 'The baby woke up screaming at that landing.' },
  { type: 'family', w: 4, mood: 'pos', when: (c) => c.cat('service') >= 90, text: 'The crew kept the kids happy with drinks and snacks the whole way!' },
  { type: 'family', w: 3, mood: 'pos', when: (c) => c.hot && !c.has('hotDrinkSpill'), text: 'Lovely hot chocolate for the little one.' },
  // ---- everyone else
  { type: 'standard', w: 7, mood: 'neg', when: (c) => c.has('beltOffTakeoff') || c.has('beltOffLanding'), text: 'Seatbelt sign off for {phase}?! Who\'s running this cabin?' },
  { type: 'standard', w: 5, mood: 'neg', when: (c) => c.has('unclearedAtLanding'), text: 'Trays still out when we touched down. Didn\'t feel safe.' },
  { type: 'standard', w: 4, mood: 'neg', when: (c) => c.has('missedWelcome'), text: 'Not even a "welcome aboard"?' },
  { type: 'standard', w: 3, mood: 'pos', when: (c) => c.meal && c.cat('service') >= 80, text: 'The meal was surprisingly good for airline food.' },
  { type: 'standard', w: 3, mood: 'neg', when: (c) => c.landing === 'firm', text: 'Bit of a firm arrival into {dest}, but we\'re down in one piece.' },
  { type: 'standard', w: 2, mood: 'pos', when: (c) => c.overall >= 85, text: 'Great flight, friendly crew. Would fly again.' },
  { type: 'standard', w: 2, mood: 'neg', when: (c) => c.overall < 50, text: 'Honestly one of the worst flights I\'ve taken.' },
  { type: 'standard', w: 1, mood: 'pos', when: (c) => c.overall >= 60 && c.overall < 85, text: 'Decent enough flight. No complaints.' },
];

function context(state, cats, overall) {
  const keys = new Set(state.incidents.map((i) => i.key));
  const doneRounds = state.service.done.map((d) => d.round);
  const priority = ['meal', 'snacks', 'drinks'];
  const missing = state.incidents
    .filter((i) => i.key === 'missedServiceRound')
    .map((i) => i.detail.replace(/\s×\d+$/, '').toLowerCase())
    .sort((x, y) => priority.indexOf(x) - priority.indexOf(y));
  const arrMin = state.actual.in ? arrivalDelay(state) : 0;
  return {
    has: (k) => keys.has(k),
    cat: (k) => cats[k]?.score ?? 100,
    landing: state.landing?.rating ?? null,
    arr: Math.round(arrMin),
    early: Math.round(-arrMin),
    apologized: !!state.announcements.delayApology,
    hot: state.service.done.some((d) => d.hot),
    meal: doneRounds.includes('meal'),
    missing: missing.length ? missing : [],
    securedSegments: state.turbulence.filter((s) => s.status === 'done' && s.beltOffSec < CONFIG.turbulence.beltOffToleranceSec).length,
    dest: flightFacts(state).dest,
    phase: keys.has('beltOffTakeoff') ? 'take-off' : 'landing',
    overall,
  };
}

function arrivalDelay(state) {
  // Same definition as the engine: actual on-block vs (anchored) scheduled on-block.
  const sched = state.ofp.times.schedIn + (state.anchor?.offsetMs || 0);
  return (state.actual.in - sched) / 60000;
}

function fill(text, c) {
  return text
    .replace('{arr}', String(c.arr))
    .replace('{early}', String(c.early))
    .replace('{missing}', c.missing[0] || ROUND_LABELS.meal.toLowerCase())
    .replace('{dest}', c.dest)
    .replace('{phase}', c.phase);
}

/** Each passenger's own verdict on the flight (0–100), from how their mood went; null before boarding. */
function experiences(state) {
  const m = moodSummary(state);
  if (!m) return null;
  const plan = seatingPlan(state);
  return { m, of: (seat) => {
    const k = plan.bySeat.get(seat);
    return k === undefined ? null : m.perPax[k];
  } };
}

/**
 * Cast members' verdicts on their trip: good if *they* had a good flight, bad if they had a poor one,
 * nothing in between. Without mood data, the overall score decides.
 */
function castVerdicts(state, overall, xp) {
  const facts = flightFacts(state);
  return flightCast(state).map((m) => {
    const own = xp?.of(m.seat) ?? overall;
    const good = own >= 76;
    if (!good && own >= 62) return null;
    const p = purposeById(m.purpose);
    const raw = good ? p?.good : p?.bad;
    if (!raw) return null;
    const text = raw.replace(/\{(\w+)\}/g, (_, k) => (facts[k] ?? m[k] ?? ''));
    return { type: m.type, w: 6.5 + Math.abs(own - 70) / 20, mood: good ? 'pos' : 'neg', text, member: m };
  }).filter(Boolean);
}

// What the unhappiest and happiest passengers say made their flight, by what moved their mood most
// at their worst moment (or, for the happy ones, at the end).
const EXPERIENCE = {
  neg: {
    hunger: (x) => `Hardly anything to eat on a ${x.dur} flight. I was starving by the end.`,
    turbulence: (x) => (x.unsafe ? 'We hit turbulence with the seatbelt sign off. I\'ve never been so scared on a plane.' : `The turbulence over ${x.where} shook me up badly.`),
    fear: () => 'I\'m a nervous flyer and the take-off was awful. A few reassuring words would have helped.',
    delay: (x) => `${x.late} minutes late${x.apologized ? ', even with the apology' : ' and nobody even said sorry'}. My whole day is wrecked.`,
    restless: () => 'Strapped in for ages in perfectly smooth air. My legs still hurt.',
    trays: () => 'My dirty tray sat on my lap for what felt like hours.',
    cramped: (x) => `${x.dur} in that seat. My back is done.`,
    tired: () => 'Overnight flight and I didn\'t get a wink of sleep.',
    heat: () => 'We sat sweltering at the gate before we even pushed back.',
    landing: (x) => (x.landing === 'firm' ? 'Bit of a thump on arrival — not the best end to the flight.' : null), // hard landings have their own comments
    incident: (x) => INCIDENT_LINES[x.incident] || 'Something went wrong in the cabin and it spoiled the flight for me.',
    memory: () => 'One thing after another on this flight.',
    announce: () => 'Nobody told us anything. Not even a welcome.',
  },
  pos: {
    served: () => 'Lovely service — I never went hungry or thirsty.',
    landing: (x) => (x.landing === 'normal' ? 'Nice landing, nice flight.' : null), // smooth landings have their own comments
    announce: () => 'The crew kept us informed the whole way. Very reassuring.',
    memory: () => 'Felt really looked after from start to finish.',
    calm: () => 'I felt safe the whole way. That means a lot to me.',
    arrival: () => 'Arrived happy and relaxed. Can\'t ask for more.',
    delay: () => 'Early arrival — what a treat.',
  },
};
const INCIDENT_LINES = {
  hotDrinkSpill: 'Hot coffee all over me when we hit the bumps. Still sticky.',
  turbulenceInjury: 'Someone near me was hurt in the turbulence. I\'m still shaking.',
  turbulenceBeltOff: 'They let us walk around right into the turbulence.',
  beltOffTakeoff: 'The seatbelt sign was off for take-off. That\'s just unsafe.',
  beltOffLanding: 'Seatbelt sign off for landing? Really?',
  missedServiceRound: 'Half the service just never happened.',
  unclearedAtDescent: 'My tray was still full of rubbish when we started down.',
  unclearedAtLanding: 'We landed with trays still out.',
};

/** Comments from the passengers with the worst and the best experience, about what shaped it. */
function experienceComments(state, xp) {
  if (!xp) return [];
  const plan = seatingPlan(state);
  const facts = flightFacts(state);
  const ranked = plan.occ.map((o, k) => ({ o, v: xp.m.perPax[k], k })).sort((a, b) => a.v - b.v);
  const out = [];
  const pick = (list, tone) => {
    for (const { o, v, k } of list) {
      if (out.filter((x) => x.mood === tone).length >= 2) break;
      if ((tone === 'neg' && v >= 62) || (tone === 'pos' && v < 84)) break;
      const at = tone === 'neg' ? xp.m.lowAt[k] : state.actual.done ?? state.lastTick;
      const pm = passengerMood(state, at, o.id);
      if (!pm) continue;
      const info = pm.info;
      const vars = {
        dur: facts.dur, late: Math.round(info.late), apologized: info.apologized, landing: info.landing,
        unsafe: !!(info.turb ? info.turbUnsafe : info.turbLater && info.turbLater.beltOffSec >= CONFIG.turbulence.beltOffToleranceSec),
        where: info.turb ? `${info.turb.from}` : info.turbLater ? info.turbLater.from : 'the ocean', incident: info.incident?.key,
      };
      let text = null;
      for (const d of pm.drivers) {
        if ((tone === 'neg' ? d.value >= 0 : d.value <= 0) || !EXPERIENCE[tone][d.key]) continue;
        text = EXPERIENCE[tone][d.key](vars);
        if (text) break;
      }
      if (!text || out.some((x) => x.text === text)) continue;
      out.push({ type: o.type, w: tone === 'neg' ? 7.5 + (62 - v) / 10 : 6 + (v - 84) / 10, mood: tone, text, seat: o.id, final: true });
    }
  };
  pick(ranked, 'neg');
  pick([...ranked].reverse(), 'pos');
  return out;
}

export function buildComments(state, cats, overall) {
  const rng = makeRng((state.seed ^ 0x9e3779b9) >>> 0);
  const c = context(state, cats, overall);
  const max = CONFIG.report.maxComments;
  const xp = experiences(state);
  const verdicts = castVerdicts(state, overall, xp).map((t) => ({ ...t, score: t.w + rng() * 2 })).sort((a, b) => b.score - a.score).slice(0, 2);
  const lived = experienceComments(state, xp);
  const candidates = [...TEMPLATES.filter((t) => (state.pax.mix[t.type] || 0) > 0 && t.when(c)), ...verdicts, ...lived]
    .map((t) => ({ ...t, score: t.score ?? t.w + rng() * 0.9 }))
    .sort((a, b) => b.score - a.score);

  const picked = [];
  const perType = {};
  for (const t of candidates) {
    if (picked.length >= max) break;
    if ((perType[t.type] || 0) >= 2) continue;
    picked.push(t);
    perType[t.type] = (perType[t.type] || 0) + 1;
  }
  // Keep the report honest: include at least one of each mood when both exist.
  for (const mood of ['pos', 'neg']) {
    if (picked.some((p) => p.mood === mood)) continue;
    const best = candidates.find((t) => t.mood === mood);
    if (!best) continue;
    if (picked.length < max) picked.push(best);
    else picked[picked.length - 1] = best; // lowest-ranked pick is all the other mood here
  }
  // Real seats on this aircraft; cast members speak under their own names. A complaint comes from
  // whoever of that type had the worst flight, praise from whoever had the best.
  const plan = seatingPlan(state);
  const cast = flightCast(state);
  const used = new Set(picked.map((p) => p.member?.seat ?? p.seat).filter(Boolean));
  const byExperience = (type, tone) => {
    const pool = plan.occ.filter((o) => o.type === type && !used.has(o.id));
    if (!pool.length || !xp) return null;
    pool.sort((a, b) => xp.of(a.id) - xp.of(b.id));
    const end = tone === 'neg' ? pool.slice(0, 5) : pool.slice(-5);
    return end[Math.floor(rng() * end.length)].id;
  };
  return picked.map((t) => {
    let seat = t.member?.seat ?? t.seat ?? null;
    if (!seat) {
      const castSeat = cast.find((m) => m.type === t.type && !used.has(m.seat) && (!xp || (t.mood === 'neg' ? xp.of(m.seat) < 70 : t.mood === 'pos' ? xp.of(m.seat) >= 76 : true)))?.seat;
      seat = castSeat ?? byExperience(t.type, t.mood) ?? seatFor(plan, t.type, rng);
    }
    used.add(seat);
    const who = cast.find((m) => m.seat === seat);
    const text = t.member || t.final ? t.text : fill(t.text, c);
    return { type: t.type, label: CONFIG.passengers.types[t.type].label, seat, name: who?.name ?? null, mood: t.mood, text };
  });
}
