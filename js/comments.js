// Short passenger comments for the flight report, chosen from what actually happened. Members of
// the flight's cast also give their own verdict on the trip they were making.
import { CONFIG } from './config.js';
import { makeRng } from './rng.js';
import { ROUND_LABELS } from './service.js';
import { seatingPlan, seatFor } from './seating.js';
import { flightCast, purposeById } from './cast.js';
import { flightFacts } from './facts.js';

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

/** Cast members' verdicts on their trip: good on a good flight, bad on a poor one, nothing in between. */
function castVerdicts(state, overall) {
  if (overall < 60 || overall >= 72) {
    const facts = flightFacts(state);
    const good = overall >= 72;
    return flightCast(state).map((m) => {
      const p = purposeById(m.purpose);
      const raw = good ? p?.good : p?.bad;
      if (!raw) return null;
      const text = raw.replace(/\{(\w+)\}/g, (_, k) => (facts[k] ?? m[k] ?? ''));
      return { type: m.type, w: 6.5, mood: good ? 'pos' : 'neg', text, member: m };
    }).filter(Boolean);
  }
  return [];
}

export function buildComments(state, cats, overall) {
  const rng = makeRng((state.seed ^ 0x9e3779b9) >>> 0);
  const c = context(state, cats, overall);
  const max = CONFIG.report.maxComments;
  const verdicts = castVerdicts(state, overall).map((t) => ({ ...t, score: t.w + rng() * 2 })).sort((a, b) => b.score - a.score).slice(0, 2);
  const candidates = [...TEMPLATES.filter((t) => (state.pax.mix[t.type] || 0) > 0 && t.when(c)), ...verdicts]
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
  // Real seats on this aircraft; cast members speak under their own names.
  const plan = seatingPlan(state);
  const unused = flightCast(state).filter((m) => !picked.some((p) => p.member === m));
  return picked.map((t) => {
    let who = t.member;
    if (!who) {
      const i = unused.findIndex((m) => m.type === t.type);
      if (i >= 0) [who] = unused.splice(i, 1);
    }
    const seat = who?.seat ?? seatFor(plan, t.type, rng);
    return { type: t.type, label: CONFIG.passengers.types[t.type].label, seat, name: who?.name ?? null, mood: t.mood, text: t.member ? t.text : fill(t.text, c) };
  });
}
