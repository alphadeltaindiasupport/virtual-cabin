// Flight report: category scores, per-passenger-type satisfaction, overall score and grade.
// All numbers come from CONFIG and from the incidents the engine recorded.
import { CONFIG } from './config.js';
import { timeline, MIN } from './engine.js';
import { buildComments } from './comments.js';

const clamp = (v) => Math.max(0, Math.min(100, v));
const round1 = (v) => Math.round(v * 10) / 10;

/** { service: {score, items}, comfort: ..., punctuality: ..., landing: ... } — landing.score is null if unrated. */
export function categoryScores(state) {
  const cats = {};
  for (const key of Object.keys(CONFIG.categories)) cats[key] = { score: 100, items: [] };
  for (const inc of state.incidents) {
    const c = cats[inc.category];
    if (!c) continue;
    c.score += inc.points;
    c.items.push(inc);
  }
  const rating = state.landing && CONFIG.landing.ratings[state.landing.rating];
  if (rating) cats.landing.score = rating.score + (cats.landing.score - 100);
  else cats.landing.score = null;
  for (const c of Object.values(cats)) if (c.score !== null) c.score = Math.round(clamp(c.score));
  return cats;
}

export function satisfactionByType(cats, pax) {
  return Object.entries(CONFIG.passengers.types).map(([type, t]) => {
    let wsum = 0;
    let total = 0;
    for (const [k, c] of Object.entries(CONFIG.categories)) {
      if (cats[k]?.score === null || cats[k] === undefined) continue;
      const w = c.weight * (t.weights?.[k] ?? 1);
      wsum += w;
      total += w * cats[k].score;
    }
    return { type, label: t.label, count: pax.mix[type] || 0, satisfaction: wsum ? round1(total / wsum) : 0 };
  });
}

export function overallScore(perType) {
  const n = perType.reduce((a, p) => a + p.count, 0);
  if (!n) return 0;
  return Math.round(perType.reduce((a, p) => a + p.count * p.satisfaction, 0) / n);
}

export function gradeFor(score) {
  return (CONFIG.grades.find((g) => score >= g.min) || CONFIG.grades.at(-1)).label;
}

export function computeReport(state) {
  const cats = categoryScores(state);
  const perType = satisfactionByType(cats, state.pax);
  const score = overallScore(perType);
  const tl = timeline(state);
  const a = state.actual;
  const minus = (x, y) => (x && y ? round1((x - y) / MIN) : null);
  return {
    score,
    grade: gradeFor(score),
    categories: cats,
    perType,
    comments: buildComments(state, cats, score),
    writeUps: state.writeUps.map((w) => w.text),
    landing: state.landing?.rating ?? null,
    times: {
      sched: { out: tl.out, off: tl.off, on: tl.on, in: tl.in },
      actual: { out: a.out, off: a.off, on: a.on, in: a.in },
    },
    delays: { departureMin: minus(a.out, tl.out), arrivalMin: minus(a.in, tl.in) },
    service: state.service.done.map((d) => d.item),
    turbulence: state.turbulence.filter((s) => s.status === 'done').map((s) => ({ intensity: s.intensity, from: s.from, to: s.to, beltOffSec: s.beltOffSec })),
  };
}
