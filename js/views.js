// View renderers. Each returns a list of sections { key, slot, html }; the controller patches only
// sections whose HTML changed. Anything that ticks every second goes in a [data-live] element instead,
// so buttons are never replaced under the user's finger.
import { CONFIG, PHASES, PHASE_LABELS } from './config.js';
import * as E from './engine.js';
import { SERVICE_ITEMS, ROUND_LABELS } from './service.js';
import { categoryScores, satisfactionByType, overallScore, gradeFor } from './scoring.js';
import { esc, fmtZ, fmtAt, fmtDuration, fmtDelayMin, fmtFl, fmtDate, titleCase } from './format.js';
import { TICKER_HTML, TICKER_SPEEDS } from './ticker.js';
import { altitudeCrossings } from './profile.js';
import { seatingPlan } from './seating.js';
import { cabinMapHtml } from './cabinmap.js';
import { cabinMood } from './mood.js';

const sec = (key, html, slot = 'top', cls = '') => ({ key, html, slot, cls });
const live = (kind, at, extra = '') => `<span data-live="${kind}"${at !== undefined ? ` data-at="${at}"` : ''}${extra}></span>`;

export const ICONS = {
  plane: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg>',
  belt: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="9" r="5" fill="currentColor"/><path fill="currentColor" d="M15 18c0-2 2-3.5 4-3.5h10c2 0 4 1.5 4 3.5v12h-4v12h-10V30h-4z" opacity=".9"/><path d="M13 27 35 21" stroke="var(--belt-strap)" stroke-width="4" stroke-linecap="round"/><rect x="21" y="21.5" width="6" height="5" rx="1" fill="var(--belt-strap)"/></svg>',
  cog: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.7 7.7 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.3 7.3 0 0 0-1.7-1L15 3h-4l-.4 2.7a7.3 7.3 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.7 7.7 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.3 7.3 0 0 0 1.7 1L11 21h4l.4-2.7a7.3 7.3 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>',
  book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3zm0 15a1 1 0 0 0 0 2h12v-2zM8 6v2h8V6z"/></svg>',
};

const INTENSITY = { light: 'Light', moderate: 'Moderate', severe: 'Severe' };
const SHORT_PHASE = { BOARDING: 'Board', TAXI_TAKEOFF: 'Take-off', CLIMB_CRUISE: 'Cruise', DESCENT: 'Descent', LANDING: 'Landing', DEBOARDING: 'Deboard' };
const scoreClass = (s) => (s === null || s === undefined ? '' : s >= 80 ? 'good' : s >= 55 ? 'mid' : 'bad');
const placeName = (n) => esc(titleCase(String(n || '').replace(/\b(INTL|INTERNATIONAL|AIRPORT|ARPT)\b/gi, '').replace(/\s+/g, ' ').trim()));

// ------------------------------------------------------------------ setup

export function setupView(ctx) {
  const { ui } = ctx;
  const out = [
    sec('hero', `
      <header class="hero">
        <div class="hero-mark">${ICONS.plane}</div>
        <h1>Virtual Cabin</h1>
        <p class="lede">Run the cabin of your airliner while you fly in Microsoft Flight Simulator. Load your SimBrief plan, then tap through the flight — no sim connection needed.</p>
      </header>`),
    sec('form', `
      <form class="card" data-form="fetch" novalidate>
        <label for="sb-user" class="label">SimBrief username or Pilot ID</label>
        <input id="sb-user" name="user" class="input" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" placeholder="e.g. captainjoe or 123456" value="${esc(ui.lastUser)}">
        <button class="btn primary big" type="submit" ${ui.loading ? 'disabled' : ''}>${ui.loading ? 'Fetching your plan…' : 'Fetch latest OFP'}</button>
        <p class="hint">Loads your most recent SimBrief flight plan. Your Pilot ID is under Account → Settings on simbrief.com.</p>
      </form>`),
  ];
  if (ui.error) out.push(sec('error', errorCard(ui.error)));
  out.push(
    sec('alt', `
      <div class="card">
        <h2>Other ways to start</h2>
        <div class="btn-row">
          <button class="btn" type="button" data-action="load-sample">Try a sample flight</button>
          <label class="btn file-btn">Load OFP JSON file<input type="file" accept=".json,application/json" data-change="load-file" hidden></label>
        </div>
        <p class="hint">To save a JSON file, open <code>simbrief.com/api/xml.fetcher.php?username=<i>you</i>&amp;json=1</code> in a browser and save the page.</p>
      </div>`),
    sec('home-nav', navRow([['logbook', `${ICONS.book} Logbook`], ['settings', `${ICONS.cog} Settings`]])),
  );
  return out;
}

function errorCard(err) {
  const recoverable = ['network', 'offline', 'timeout', 'http'].includes(err.code);
  return `
    <div class="card error" role="alert">
      <h2>Couldn't load your flight plan</h2>
      <p>${esc(err.message)}</p>
      ${recoverable ? `<div class="btn-row"><button class="btn" type="button" data-action="retry">Try again</button><button class="btn" type="button" data-action="load-sample">Use the sample flight</button></div>` : ''}
    </div>`;
}

function navRow(items) {
  return `<nav class="nav-row">${items
    .map(([view, label]) => (view === 'settings'
      ? `<button class="btn ghost" type="button" data-action="settings">${label}</button>`
      : `<button class="btn ghost" type="button" data-action="nav" data-view="${view}">${label}</button>`))
    .join('')}</nav>`;
}

// ------------------------------------------------------------------ briefing

export function briefingView(ctx) {
  const f = ctx.flight;
  const o = f.ofp;
  const now = Math.floor(ctx.now / 60_000) * 60_000; // minute resolution keeps sections stable
  const tl = E.timeline(f, now);
  const started = f.started;
  const blockMs = tl.in - tl.out;
  const out = [];

  out.push(sec('brief-head', `
    <div class="card flight-card">
      <div class="callsign">${esc(o.callsign || 'Flight')}</div>
      <div class="od">
        <div><b>${esc(o.origin.icao)}</b><small>${placeName(o.origin.name)}</small></div>
        <div class="od-plane">${ICONS.plane}</div>
        <div><b>${esc(o.destination.icao)}</b><small>${placeName(o.destination.name)}</small></div>
      </div>
      <dl class="facts">
        <div><dt>Aircraft</dt><dd>${esc(o.aircraft.icao)}${o.aircraft.reg ? ` · ${esc(o.aircraft.reg)}` : ''}</dd></div>
        <div><dt>Passengers</dt><dd>${f.pax.total}</dd></div>
        <div><dt>Cruise</dt><dd>${fmtFl(o.cruiseFl)}${o.maxFl && o.maxFl !== o.cruiseFl ? ` → ${fmtFl(o.maxFl)}` : ''}</dd></div>
        <div><dt>Distance</dt><dd>${o.distanceNm ? `${o.distanceNm} nm` : '—'}</dd></div>
        <div><dt>Air time</dt><dd>${fmtDuration(tl.enrouteMs)}</dd></div>
        <div><dt>Block</dt><dd>${fmtDuration(blockMs)}</dd></div>
      </dl>
    </div>`));

  if (!started) {
    out.push(sec('brief-anchor', `
      <div class="card">
        <h2>Schedule</h2>
        <div class="seg" role="radiogroup" aria-label="Schedule clock">
          <label class="seg-opt"><input type="radio" name="anchor" value="absolute" data-change="anchor" ${f.anchor.mode === 'absolute' ? 'checked' : ''}><span>SimBrief times</span></label>
          <label class="seg-opt"><input type="radio" name="anchor" value="relative" data-change="anchor" ${f.anchor.mode === 'relative' ? 'checked' : ''}><span>Start now</span></label>
        </div>
        ${f.anchor.mode === 'relative'
    ? `<label class="inline-field">Pushback <input class="input small" type="number" inputmode="numeric" min="0" max="240" step="1" value="${f.anchor.leadMin}" data-change="lead" aria-label="Minutes until pushback"> min after boarding starts</label>`
    : '<p class="hint">Phases are timed against SimBrief\'s scheduled times on the real clock.</p>'}
      </div>`));
  }

  out.push(sec('brief-times', `
    <div class="card">
      ${started ? '<h2>Schedule</h2>' : ''}
      <table class="times">
        <thead><tr><th></th><th>UTC</th><th>Local</th></tr></thead>
        <tbody>
          ${[['Off-block', tl.out, o.times.origTzHours], ['Take-off', tl.off, o.times.origTzHours], ['Landing', tl.on, o.times.destTzHours], ['On-block', tl.in, o.times.destTzHours]]
    .map(([label, t, tz]) => `<tr><th>${label}</th><td>${fmtZ(t)}</td><td>${fmtAt(t, tz)}</td></tr>`).join('')}
        </tbody>
      </table>
      ${!started ? `<p class="hint">Pushback ${fmtZ(tl.out)} · ${live('rel', tl.out)}</p>` : ''}
    </div>`));

  out.push(sec('brief-pax', `<div class="card"><h2>Passengers</h2>${paxMix(f.pax)}</div>`));

  out.push(sec('brief-service', `
    <div class="card">
      <h2>Service plan <span class="pill">${esc(f.plan.label)}</span></h2>
      <div class="chips">${f.plan.rounds.map((r) => `<span class="chip">${ROUND_LABELS[r]}</span>`).join('<span class="chip-sep">→</span>')}</div>
      <p class="hint">Round lengths: drinks ${Math.round(f.plan.durationsSec.drinks / 60)} min · snacks ${Math.round(f.plan.durationsSec.snack / 60)} · meal ${Math.round(f.plan.durationsSec.meal / 60)} · clear-up ${Math.round(f.plan.durationsSec.clear / 60)}. Clear the tables before descent.</p>
    </div>`));

  out.push(sec('brief-turb', `
    <div class="card">
      <h2>Turbulence forecast</h2>
      ${f.turbulence.length ? `<ul class="turb-list">${f.turbulence.map((s) => turbItem(s, null)).join('')}</ul>` : '<p class="muted">Smooth air expected all the way. 🎉</p>'}
      <p class="hint">From wind and temperature jumps between navlog fixes, SimBrief's shear values, and gusty or convective METARs. Times are after take-off.</p>
    </div>`));

  out.push(sec('brief-wx', `
    <div class="card">
      <h2>Weather</h2>
      <p class="metar"><b>${esc(o.origin.icao)}</b> ${esc(o.origin.metar || 'No METAR')}</p>
      <p class="metar"><b>${esc(o.destination.icao)}</b> ${esc(o.destination.metar || 'No METAR')}</p>
    </div>`));

  out.push(sec('brief-route', `
    <details class="card"><summary><h2>Route</h2></summary><p class="route">${esc(o.route)}</p></details>`));

  out.push(sec('brief-actions', started
    ? `<div class="sticky-actions"><button class="btn primary big" type="button" data-action="nav" data-view="cabin">Back to the cabin</button></div>`
    : `<div class="sticky-actions"><button class="btn primary big" type="button" data-action="start">Start boarding</button><button class="btn ghost" type="button" data-action="discard">Choose another flight</button></div>`));
  return out;
}

function paxMix(pax) {
  const rows = Object.entries(CONFIG.passengers.types).map(([k, t]) => {
    const n = pax.mix[k] || 0;
    const pct = Math.round((n / pax.total) * 100);
    return `<div class="mix-row"><span class="mix-label">${esc(t.label)}</span><span class="bar"><i class="t-${k}" style="width:${pct}%"></i></span><span class="mix-n">${n}</span></div>`;
  });
  return `<div class="mix">${rows.join('')}</div><p class="hint">Business travellers care about punctuality, nervous flyers about turbulence and landing, families about service.</p>`;
}

function turbItem(s, now) {
  let when;
  if (s.kind === 'arrival') when = 'on approach';
  else if (s.kind === 'departure') when = 'after take-off';
  else when = `T+${fmtDuration(s.startSec * 1000)}`;
  let status = '';
  if (now !== null && s.status === 'active') status = '<span class="badge live">now</span>';
  else if (now !== null && s.status === 'pending' && s.etaMs !== null) status = live('eta', now + s.etaMs);
  return `
    <li class="turb ${s.intensity}">
      <div class="turb-head"><span class="badge ${s.intensity}">${INTENSITY[s.intensity]}</span><b>${esc(s.from)} → ${esc(s.to)}</b><span class="turb-when">${status || when}</span></div>
      <div class="turb-why">${s.reasons.map(esc).join(' · ')}</div>
    </li>`;
}

// ------------------------------------------------------------------ cabin

const PHASE_HELP = {
  BOARDING: 'Passengers are boarding. Make the welcome announcement before pushback.',
  TAXI_TAKEOFF: 'Cabin secured for departure. Tap Take-off as you line up on the runway.',
  CLIMB_CRUISE: 'Run the service while the seatbelt sign is off. Watch the turbulence ahead.',
  DESCENT: 'Cabin secured for arrival. Announce the descent and prepare for landing.',
  LANDING: 'Final approach. Tap Landed at touchdown.',
  LANDING_TAXI: 'Taxiing to the gate — keep the sign on until parked.',
  DEBOARDING: 'Passengers are leaving. Finish the flight to see their verdict.',
};

/** The score the flight is heading for, if it ended like this. */
export function projectedScore(flight) {
  const cats = categoryScores(flight);
  return overallScore(satisfactionByType(cats, flight.pax));
}

const MOOD_CLASS = { good: 'good', mid: 'mid', bad: 'bad' };
const trendArrow = (m) => (!m || Math.abs(m.trend) < 1.5 ? '' : m.trend > 0 ? '↑' : '↓');

/** Cabin mood right now: per passenger type, and what is moving it. */
function moodCard(f, m) {
  if (!m) return '';
  const projected = projectedScore(f);
  const types = Object.entries(CONFIG.passengers.types).filter(([t]) => (f.pax.mix[t] || 0) > 0 && m.byType[t] !== null);
  const drivers = [...m.drivers.filter((d) => d.value < 0).slice(0, 3), ...m.drivers.filter((d) => d.value > 0).slice(0, 2)];
  const trend = Math.abs(m.trend) >= 1.5 ? `<small>${m.trend > 0 ? '↑ up' : '↓ down'} ${Math.abs(Math.round(m.trend))} in ${CONFIG.mood.trendMin} min</small>` : '<small>steady</small>';
  return `
    <div class="card mood-now">
      <div class="mood-head">
        <h2>Cabin mood</h2>
        <div class="mood-big ${MOOD_CLASS[m.tone]}"><span aria-hidden="true">${m.face}</span> <b>${m.value}</b>${trend}</div>
      </div>
      <div class="mix">
        ${types.map(([t, c]) => {
    const v = Math.round(m.byType[t]);
    return `<div class="mix-row"><span class="mix-label">${esc(c.label)} <small>×${f.pax.mix[t]}</small></span><span class="bar"><i class="${MOOD_CLASS[v >= 75 ? 'good' : v >= 58 ? 'mid' : 'bad']}" style="width:${v}%"></i></span><span class="mix-n">${v}</span></div>`;
  }).join('')}
      </div>
      ${drivers.length ? `<ul class="mood-drivers">${drivers.map((d) => `<li class="${d.value < 0 ? 'neg' : 'pos'}"><span>${esc(d.label)}</span><b>${d.value > 0 ? '+' : '−'}${Math.max(1, Math.round(Math.abs(d.value)))}</b></li>`).join('')}</ul>` : '<p class="hint">Nothing in particular — a calm cabin.</p>'}
      <p class="hint">Projected score <b>${projected}</b> · ${esc(gradeFor(projected))}</p>
    </div>`;
}

export function cabinView(ctx) {
  const f = ctx.flight;
  const now = ctx.now;
  const o = f.ofp;
  const out = [];
  const mood = cabinMood(f, now);

  out.push(sec('top', `
    <header class="topbar">
      <div class="tb-flight"><b>${esc(o.callsign || '')}</b><span>${esc(o.origin.icao)} → ${esc(o.destination.icao)}</span></div>
      <div class="tb-clock">${live('clock')}<small>${live('clock-local')} local</small></div>
      <div class="tb-mood ${mood ? MOOD_CLASS[mood.tone] : ''}" title="Cabin mood right now, 0–100 (content ≈ 80)"><small>Mood</small><b>${mood ? `${mood.value}<i class="tb-trend">${trendArrow(mood)}</i>` : '—'}</b></div>
    </header>`));

  const idx = PHASES.indexOf(f.phase);
  out.push(sec('stepper', `
    <ol class="stepper" aria-label="Flight phases">
      ${PHASES.slice(0, 6).map((p, i) => `<li class="${i < idx ? 'done' : i === idx ? 'current' : ''}" ${i === idx ? 'aria-current="step"' : ''}><i></i><span>${SHORT_PHASE[p]}</span></li>`).join('')}
    </ol>`));

  // Passenger thoughts. Static shell: the ticker controller fills and scrolls it, so re-renders never restart it.
  out.push(sec('ticker', TICKER_HTML));

  // Top-down cabin. Static shell per aircraft: the cabin map controller draws into its canvas.
  const L = seatingPlan(f).layout;
  out.push(sec('cabinmap', cabinMapHtml(`${L.name} · ${L.seatCount} seats`)));

  // Alerts: delay and active turbulence.
  const alerts = [];
  const delay = E.delayInfo(f, now);
  const delayMin = Math.floor(delay.currentMin);
  if (delayMin >= CONFIG.delay.apologyEligibleMin) {
    const needApology = !f.announcements.delayApology;
    alerts.push(`<div class="alert warn"><b>Running ${delayMin} min late.</b> ${needApology ? (delayMin >= CONFIG.delay.apologyRequiredMin ? 'Passengers expect a Delay Apology.' : 'Consider a Delay Apology.') : 'Apology made ✓'}</div>`);
  }
  const activeTurb = f.turbulence.find((s) => s.status === 'active');
  if (activeTurb) {
    alerts.push(`<div class="alert turb-alert ${activeTurb.intensity}"><b>${INTENSITY[activeTurb.intensity]} turbulence</b> ${esc(activeTurb.from)} → ${esc(activeTurb.to)}${f.belt.on ? '' : ' — <b>seatbelt sign is OFF</b>'}</div>`);
  }
  out.push(sec('alerts', alerts.join('')));

  // Next step.
  const step = E.nextStep(f, now);
  const due = step?.at && now >= step.at;
  const helpKey = f.phase === 'LANDING' && f.landing ? 'LANDING_TAXI' : f.phase;
  out.push(sec('next', `
    <div class="card next ${due ? 'due' : ''}">
      <div class="eyebrow">Current phase</div>
      <h2 class="phase-name">${PHASE_LABELS[f.phase]}</h2>
      <p class="muted">${PHASE_HELP[helpKey] || ''}</p>
      ${step ? `
        <button class="btn primary huge" type="button" data-action="${step.action === 'land' ? 'land-open' : step.action}">${esc(step.label)}</button>
        <div class="next-time">${step.at ? `Suggested ${fmtZ(step.at)} · ${live('rel', step.at)}` : ''}</div>` : ''}
    </div>`, 'a'));

  // Seatbelt sign.
  out.push(sec('belt', `
    <div class="card belt-card">
      <button class="belt-sign ${f.belt.on ? 'on' : ''}" type="button" data-action="belt-toggle" aria-pressed="${f.belt.on}">
        <span class="belt-icon">${ICONS.belt}</span>
        <span class="belt-text"><small>Fasten seatbelt</small><b>${f.belt.on ? 'ON' : 'OFF'}</b></span>
      </button>
      <label class="switch">
        <input type="checkbox" data-change="belt-auto" ${f.belt.auto ? 'checked' : ''}>
        <span class="switch-track"><i></i></span>
        <span class="switch-label">Auto</span>
      </label>
      <p class="hint">${f.belt.auto ? 'Auto: on below 10,000 ft AGL and for turbulence, off above 10,000 ft in smooth air. Tap the sign to take manual control.' : 'Manual. The sign belongs on below 10,000 ft AGL and for turbulence — and off above 10,000 ft in smooth air.'}</p>
      ${beltAltitudeHint(f, now)}
    </div>`, 'a'));

  // Announcements.
  const pa = E.announcementStatus(f, now);
  out.push(sec('pa', `
    <div class="card">
      <h2>Announcements</h2>
      <div class="pa-grid">
        ${Object.values(pa).map((a) => `
          <button class="pa-btn ${a.done ? 'done' : ''}" type="button" data-action="announce" data-key="${a.key}" ${a.available ? '' : 'disabled'}>
            <b>${esc(a.label)}</b>
            <small>${a.done ? `✓ ${fmtZ(a.done)}` : a.available ? 'Tap to announce' : esc(a.hint)}</small>
          </button>`).join('')}
      </div>
    </div>`, 'a'));

  out.push(sec('mood', moodCard(f, mood), 'b'));
  out.push(sec('service', serviceCard(f), 'b'));
  out.push(sec('route', routeCard(f, now), 'b'));

  const feed = f.feed.slice(-10).reverse();
  out.push(sec('feed', `
    <div class="card">
      <h2>Cabin log</h2>
      <ul class="feed">${feed.map((e) => `<li class="ev ev-${e.type}"><time>${fmtZ(e.at)}</time><span>${esc(e.text)}</span></li>`).join('')}</ul>
    </div>`, 'b'));

  out.push(sec('cabin-nav', `
    <nav class="nav-row">
      <button class="btn ghost" type="button" data-action="nav" data-view="briefing">Briefing</button>
      <button class="btn ghost" type="button" data-action="nav" data-view="logbook">${ICONS.book} Logbook</button>
      <button class="btn ghost" type="button" data-action="settings">${ICONS.cog} Settings</button>
      <button class="btn ghost danger" type="button" data-action="abandon">Abandon flight</button>
    </nav>`, 'b'));
  return out;
}

/** When the flight passes 10,000 ft AGL (estimated from the SimBrief profile). */
function beltAltitudeHint(f, now) {
  const alt = CONFIG.seatbelt.altitudeFtAgl.toLocaleString('en-US');
  const t = E.beltAltitudeTimes(f);
  let text = '';
  if (t.neverAbove) text = `This flight stays below ${alt} ft — the sign stays on.`;
  else if (f.phase === 'BOARDING' || f.phase === 'TAXI_TAKEOFF') {
    const c = altitudeCrossings(f.ofp);
    const min = Math.round((CONFIG.seatbelt.lineUpSec + c.climbSec) / 60);
    text = `Passing ${alt} ft about ${min} min after take-off${c.fromNavlog ? '' : ' (estimate)'}.`;
  } else if (f.phase === 'CLIMB_CRUISE' && t.climbAt > now) text = `Passing ${alt} ft ≈ ${fmtZ(t.climbAt)} · ${live('rel', t.climbAt)}`;
  else if (f.phase === 'DESCENT' && t.descentAt > now) text = `Back below ${alt} ft ≈ ${fmtZ(t.descentAt)} · ${live('rel', t.descentAt)}`;
  return text ? `<p class="hint alt-hint">${text}</p>` : '';
}

function serviceCard(f) {
  const sum = E.serviceSummary(f);
  const seen = {};
  const chips = f.plan.rounds.map((r) => {
    seen[r] = (seen[r] || 0) + 1;
    const ok = (sum.done[r] || 0) >= seen[r];
    return `<span class="chip ${ok ? 'ok' : ''}">${ok ? '✓ ' : ''}${ROUND_LABELS[r]}</span>`;
  }).join('');
  const a = f.service.active;
  const inService = f.phase === 'CLIMB_CRUISE';
  let status = '';
  if (a) {
    const item = SERVICE_ITEMS[a.item];
    status = `
      <div class="svc-active ${a.paused ? 'paused' : ''}">
        <div class="svc-active-head"><span>${item.icon} ${esc(item.label)}</span><span>${a.paused ? '<span class="badge warn">Paused</span>' : live('service-pct')}</span></div>
        <div class="progress"><i data-live="service-bar"></i></div>
      </div>`;
  }
  const checks = Object.keys(SERVICE_ITEMS).map((k) => [k, E.canStartService(f, k)]);
  const blocker = !a && inService ? checks.find(([k, c]) => !c.ok && k !== 'clear')?.[1].reason : '';
  let note = '';
  if (!inService) {
    note = PHASES.indexOf(f.phase) < PHASES.indexOf('CLIMB_CRUISE') ? 'Service starts after take-off, once the seatbelt sign is off.' : 'Service is over for this flight.';
  } else if (blocker) note = blocker;
  return `
    <div class="card">
      <h2>Cabin service <span class="pill">${esc(f.plan.label)}</span></h2>
      <div class="chips">${chips}</div>
      ${status}
      <div class="svc-grid">
        ${checks.map(([k, c]) => `<button class="svc-btn" type="button" data-action="service" data-item="${k}" ${c.ok ? '' : 'disabled'}><span class="svc-icon">${SERVICE_ITEMS[k].icon}</span>${esc(SERVICE_ITEMS[k].short)}</button>`).join('')}
      </div>
      ${note ? `<p class="hint">${esc(note)}</p>` : ''}
      ${f.service.dirty && !a ? '<p class="hint warn-text">Tables need clearing before descent.</p>' : ''}
      ${f.service.dirty && a && a.round !== 'clear' ? '<p class="hint">Clear the tables when this round is done.</p>' : ''}
    </div>`;
}

function routeCard(f, now) {
  const pos = E.estimatedPosition(f, now);
  let where;
  if (!f.actual.off) where = `On the ground at <b>${esc(f.ofp.origin.icao)}</b>`;
  else if (f.actual.on) where = `Arrived <b>${esc(f.ofp.destination.icao)}</b>`;
  else if (pos?.next) where = `Past <b>${esc(pos.passed)}</b> · next <b>${esc(pos.next)}</b>${pos.altFt ? ` · ${fmtFl(Math.round(pos.altFt / 100))}` : ''}`;
  else where = `Approaching <b>${esc(f.ofp.destination.icao)}</b>`;
  const outlook = E.turbulenceOutlook(f, now);
  const upcoming = outlook.filter((s) => s.status === 'pending' || s.status === 'active').slice(0, 3);
  const passed = outlook.filter((s) => s.status === 'done').length;
  // ETAs are absolute times so the section HTML stays stable between ticks.
  const stable = upcoming.map((s) => ({ ...s, etaMs: s.etaMs === null ? null : Math.round((now + s.etaMs) / 60_000) * 60_000 - now }));
  return `
    <div class="card">
      <h2>Route & turbulence</h2>
      <p class="pos">${where}</p>
      ${upcoming.length ? `<ul class="turb-list">${stable.map((s) => turbItem(s, now)).join('')}</ul>` : '<p class="muted">No more turbulence forecast.</p>'}
      ${passed ? `<p class="hint">${passed} segment${passed > 1 ? 's' : ''} behind you.</p>` : ''}
      <p class="hint">Position is estimated from time since take-off.</p>
    </div>`;
}

// ------------------------------------------------------------------ report (from a logbook entry)

export function reportView(entry, { fresh = false } = {}) {
  const out = [];
  const r = 52;
  const circ = 2 * Math.PI * r;
  const dash = (entry.score / 100) * circ;
  out.push(sec('report-head', `
    <div class="card report-head">
      <div class="ring ${scoreClass(entry.score)}">
        <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="${r}" class="ring-bg"/><circle cx="60" cy="60" r="${r}" class="ring-fg" stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}"/></svg>
        <div class="ring-text"><b>${entry.score}</b><small>/ 100</small></div>
      </div>
      <div>
        <div class="eyebrow">${fresh ? 'Flight complete' : esc(fmtDate(entry.savedAt))}</div>
        <h1 class="grade">${esc(entry.grade)}</h1>
        <p class="muted">${esc(entry.callsign || '')} · ${esc(entry.origin.icao)} → ${esc(entry.destination.icao)} · ${esc(entry.aircraft.icao)}${entry.aircraft.reg ? ` ${esc(entry.aircraft.reg)}` : ''}</p>
      </div>
    </div>`));

  const items = (cat) => entry.incidents.filter((i) => i.category === cat);
  const landingLabel = entry.landing && CONFIG.landing.ratings[entry.landing] ? `${CONFIG.landing.ratings[entry.landing].label} (${CONFIG.landing.ratings[entry.landing].range})` : 'Not rated';
  out.push(sec('report-cats', `
    <div class="card">
      <h2>Breakdown</h2>
      ${Object.entries(CONFIG.categories).filter(([k]) => k !== 'mood' || entry.mood).map(([k, c]) => {
    const s = entry.categories[k];
    const list = items(k);
    if (k === 'mood') {
      const m = entry.mood;
      const types = Object.entries(m.byType || {}).filter(([, v]) => v !== null).map(([t, v]) => `${CONFIG.passengers.types[t]?.label.split(' ')[0] ?? t} ${v}`).join(' · ');
      return `
          <details class="cat">
            <summary>
              <span class="cat-label">${c.label}</span>
              <span class="bar"><i class="${scoreClass(s)}" style="width:${s ?? 0}%"></i></span>
              <span class="cat-score">${s ?? '—'}</span>
            </summary>
            <ul class="items">
              <li><span>Average mood</span><span>${m.avg}</span></li>
              <li class="${m.low.value < 58 ? 'neg' : ''}"><span>Lowest moment <small>${fmtZ(m.low.at)}${m.low.reason ? ` · ${esc(m.low.reason)}` : ''}</small></span><span>${m.low.value}</span></li>
              <li class="${m.end >= 75 ? 'pos' : m.end < 58 ? 'neg' : ''}"><span>At the end of the flight</span><span>${m.end}</span></li>
              ${types ? `<li><span><small>By passenger type: ${esc(types)}</small></span><span></span></li>` : ''}
            </ul>
          </details>`;
    }
    return `
          <details class="cat">
            <summary>
              <span class="cat-label">${c.label}</span>
              <span class="bar"><i class="${scoreClass(s)}" style="width:${s ?? 0}%"></i></span>
              <span class="cat-score">${s ?? '—'}</span>
            </summary>
            <ul class="items">
              ${k === 'landing' ? `<li><span>Touchdown</span><span>${esc(landingLabel)}</span></li>` : ''}
              ${list.map((i) => `<li class="${i.points < 0 ? 'neg' : 'pos'}"><span>${esc(i.label)}${i.detail ? ` <small>${esc(i.detail)}</small>` : ''}</span><span>${i.points > 0 ? '+' : ''}${i.points}</span></li>`).join('')}
              ${!list.length && k !== 'landing' ? '<li class="pos"><span>No issues</span><span>✓</span></li>' : ''}
            </ul>
          </details>`;
  }).join('')}
    </div>`));

  if (entry.mood?.series?.length > 1) out.push(sec('report-mood', moodChartCard(entry)));

  out.push(sec('report-pax', `
    <div class="card">
      <h2>Passengers</h2>
      <div class="mix">
        ${entry.perType.filter((p) => p.count > 0).map((p) => `<div class="mix-row"><span class="mix-label">${esc(p.label)} <small>×${p.count}</small></span><span class="bar"><i class="${scoreClass(p.satisfaction)}" style="width:${p.satisfaction}%"></i></span><span class="mix-n">${Math.round(p.satisfaction)}</span></div>`).join('')}
      </div>
    </div>`));

  out.push(sec('report-comments', `
    <div class="card">
      <h2>What passengers said</h2>
      ${entry.comments.length ? entry.comments.map((c) => `
        <blockquote class="comment ${c.mood}">
          <p>“${esc(c.text)}”</p>
          <footer>Seat ${esc(c.seat)}${c.name ? ` · ${esc(c.name)}` : ''} · ${esc(c.label)}</footer>
        </blockquote>`).join('') : '<p class="muted">No comments.</p>'}
    </div>`));

  out.push(sec('report-writeups', `
    <div class="card ${entry.writeUps.length ? 'error' : ''}">
      <h2>Maintenance &amp; incident write-ups</h2>
      ${entry.writeUps.length ? `<ul class="writeups">${entry.writeUps.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '<p class="muted">None — clean tech log. ✓</p>'}
    </div>`));

  const rows = [['Off-block', 'out', 'departureMin'], ['Take-off', 'off'], ['Landing', 'on'], ['On-block', 'in', 'arrivalMin']];
  out.push(sec('report-times', `
    <div class="card">
      <h2>Times</h2>
      <table class="times">
        <thead><tr><th></th><th>Planned</th><th>Actual</th></tr></thead>
        <tbody>${rows.map(([label, k]) => `<tr><th>${label}</th><td>${fmtZ(entry.sched[k])}</td><td>${fmtZ(entry.actual[k])}</td></tr>`).join('')}</tbody>
      </table>
      <p class="hint">Departure ${esc(fmtDelayMin(entry.delays.departureMin, CONFIG.delay.graceMin))} · arrival ${esc(fmtDelayMin(entry.delays.arrivalMin, CONFIG.delay.graceMin))}${entry.blockMin ? ` · block ${fmtDuration(entry.blockMin * 60_000)}` : ''}</p>
    </div>`));

  out.push(sec('report-actions', fresh
    ? `<div class="sticky-actions"><button class="btn primary big" type="button" data-action="nav" data-view="setup">Plan the next flight</button><button class="btn ghost" type="button" data-action="nav" data-view="logbook">${ICONS.book} Logbook</button></div>`
    : `<div class="sticky-actions"><button class="btn big" type="button" data-action="nav" data-view="logbook">Back to logbook</button><button class="btn ghost danger" type="button" data-action="delete-entry" data-id="${esc(entry.id)}">Delete entry</button></div>`));
  return out;
}

/** Cabin mood through the flight: one line (the cabin average) with take-off and landing marked. */
function moodChartCard(entry) {
  const m = entry.mood;
  const vals = m.series;
  const step = m.stepMin * 60_000;
  const times = vals.map((_, i) => (i === vals.length - 1 && m.endAt ? m.endAt : m.start + i * step));
  const W = 320;
  const H = 150;
  const pad = { l: 26, r: 12, t: 14, b: 24 };
  const t0 = times[0];
  const t1 = Math.max(times.at(-1), t0 + 1);
  const x = (t) => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - v / 100) * (H - pad.t - pad.b);
  const pts = vals.map((v, i) => `${x(times[i]).toFixed(1)},${y(v).toFixed(1)}`);
  const line = `M${pts.join('L')}`;
  const area = `${line}L${x(t1).toFixed(1)},${y(0)}L${x(t0).toFixed(1)},${y(0)}Z`;
  const lo = vals.indexOf(Math.min(...vals));
  const grid = [25, 50, 75, 100].map((v) => `<line class="mc-grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text class="mc-axis" x="${pad.l - 6}" y="${y(v) + 3}" text-anchor="end">${v}</text>`).join('');
  const marks = [['Take-off', entry.actual.off], ['Landing', entry.actual.on]]
    .filter(([, t]) => t && t > t0 && t < t1)
    .map(([label, t]) => `<line class="mc-mark" x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="${pad.t}" y2="${y(0)}"/><text class="mc-axis" x="${x(t).toFixed(1)}" y="${H - 8}" text-anchor="middle">${label}</text>`)
    .join('');
  const loX = x(times[lo]);
  const loLabel = `<text class="mc-label" x="${Math.min(W - pad.r - 2, Math.max(pad.l + 2, loX)).toFixed(1)}" y="${(y(vals[lo]) + 16).toFixed(1)}" text-anchor="${loX < pad.l + 30 ? 'start' : loX > W - pad.r - 30 ? 'end' : 'middle'}">low ${vals[lo]}</text>`;
  const endLabel = `<text class="mc-label" x="${(x(t1) - 6).toFixed(1)}" y="${(y(vals.at(-1)) - 8).toFixed(1)}" text-anchor="end">${vals.at(-1)}</text>`;
  const rows = vals.map((v, i) => ({ t: times[i], v })).filter((r, i) => i % 6 === 0 || i === vals.length - 1);
  return `
    <div class="card mood-card">
      <h2>Cabin mood through the flight</h2>
      <div class="mood-chart" data-series="${vals.join(',')}" data-times="${times.join(',')}" data-xy="${pts.join(' ')}" data-w="${W}">
        <svg viewBox="0 0 ${W} ${H}" role="img" tabindex="0" aria-label="Average cabin mood from boarding to the end of the flight: started at ${vals[0]}, lowest ${vals[lo]} at ${fmtZ(times[lo])}, ended at ${vals.at(-1)} out of 100. Use the arrow keys to read values.">
          ${grid}${marks}
          <path class="mc-area" d="${area}"/>
          <path class="mc-line" d="${line}"/>
          <circle class="mc-dot" cx="${loX.toFixed(1)}" cy="${y(vals[lo]).toFixed(1)}" r="4"/>
          <circle class="mc-dot" cx="${x(t1).toFixed(1)}" cy="${y(vals.at(-1)).toFixed(1)}" r="4"/>
          ${loLabel}${endLabel}
          <line class="mc-cross" x1="0" x2="0" y1="${pad.t}" y2="${y(0)}" visibility="hidden"/>
          <circle class="mc-dot mc-hover" r="4" cx="0" cy="0" visibility="hidden"/>
        </svg>
        <div class="mc-tip" hidden></div>
      </div>
      <p class="hint">Average mood of everyone on board (content ≈ 80). ${m.low.reason ? `Lowest at ${fmtZ(m.low.at)}: ${esc(m.low.reason)}.` : ''}</p>
      <details class="mc-table"><summary>Show as table</summary>
        <table class="times"><thead><tr><th>Time</th><th>Mood</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${fmtZ(r.t)}</td><td>${r.v}</td></tr>`).join('')}</tbody></table>
      </details>
    </div>`;
}

// ------------------------------------------------------------------ logbook

export function logbookView(ctx) {
  const list = ctx.logbook;
  const out = [];
  const avg = list.length ? Math.round(list.reduce((a, e) => a + e.score, 0) / list.length) : null;
  const blockMin = list.reduce((a, e) => a + (e.blockMin || 0), 0);
  const writeUps = list.reduce((a, e) => a + (e.writeUps?.length || 0), 0);
  out.push(sec('log-head', `
    <div class="card">
      <h1>Logbook</h1>
      <dl class="facts">
        <div><dt>Flights</dt><dd>${list.length}</dd></div>
        <div><dt>Avg score</dt><dd>${avg ?? '—'}</dd></div>
        <div><dt>Block time</dt><dd>${fmtDuration(blockMin * 60_000)}</dd></div>
        <div><dt>Write-ups</dt><dd>${writeUps}</dd></div>
      </dl>
    </div>`));
  out.push(sec('log-list', list.length
    ? `<ul class="log-list">${list.map((e) => `
        <li><button class="log-item" type="button" data-action="open-entry" data-id="${esc(e.id)}">
          <span class="log-score ${scoreClass(e.score)}">${e.score}</span>
          <span class="log-main"><b>${esc(e.origin.icao)} → ${esc(e.destination.icao)}</b><small>${esc(e.callsign || '')} · ${esc(e.aircraft.icao)} · ${esc(fmtDate(e.savedAt))}</small></span>
          <span class="log-meta">${e.writeUps?.length ? `<span class="badge severe" title="Write-ups">🔧 ${e.writeUps.length}</span>` : ''}<small>${esc(fmtDelayMin(e.delays?.arrivalMin, CONFIG.delay.graceMin))}</small></span>
        </button></li>`).join('')}</ul>`
    : '<div class="card empty"><p>No flights yet. Finish a flight and its report lands here.</p></div>'));
  out.push(sec('log-actions', `
    <nav class="nav-row">
      <button class="btn ghost" type="button" data-action="nav" data-view="${ctx.flight ? (ctx.flight.started ? 'cabin' : 'briefing') : 'setup'}">← Back</button>
      <button class="btn ghost" type="button" data-action="export-logbook" ${list.length ? '' : 'disabled'}>Export JSON</button>
      <label class="btn ghost file-btn">Import<input type="file" accept=".json,application/json" data-change="import-logbook" hidden></label>
      <button class="btn ghost danger" type="button" data-action="clear-logbook" ${list.length ? '' : 'disabled'}>Clear all</button>
    </nav>`));
  return out;
}

// ------------------------------------------------------------------ modals

export function landingModal() {
  return `
    <h2>Touchdown! How firm was it?</h2>
    <p class="muted">Check your vertical speed at touchdown in the sim.</p>
    <div class="land-grid">
      ${Object.entries(CONFIG.landing.ratings).map(([k, r]) => `<button class="land-btn ${k}" type="button" data-action="land" data-rating="${k}"><b>${esc(r.label)}</b><small>${esc(r.range)}</small></button>`).join('')}
    </div>
    <button class="btn ghost" type="button" data-action="land" data-rating="skip">Skip rating</button>`;
}

export function announcementModal(label, script, { canSpeak = true } = {}) {
  return `
    <h2>📢 ${esc(label)}</h2>
    <p class="script">${esc(script)}</p>
    <div class="btn-row">${canSpeak ? '<button class="btn" type="button" data-action="speak">🔊 Read aloud</button>' : ''}<button class="btn primary" type="button" data-action="modal-close">Done</button></div>`;
}

export function confirmModal(title, body, yesLabel, danger = true) {
  return `
    <h2>${esc(title)}</h2>
    <p>${esc(body)}</p>
    <div class="btn-row"><button class="btn" type="button" data-action="modal-close">Cancel</button><button class="btn ${danger ? 'danger-solid' : 'primary'}" type="button" data-action="confirm-yes">${esc(yesLabel)}</button></div>`;
}

/** @param {{ supported: boolean, voices: { uri: string, label: string }[] }} speech */
export function settingsModal(s, speech = { supported: false, voices: [] }) {
  const radio = (v, label) => `<label class="seg-opt"><input type="radio" name="theme" value="${v}" data-setting="theme" ${s.theme === v ? 'checked' : ''}><span>${label}</span></label>`;
  const toggle = (key, label, hint) => `
    <label class="switch row">
      <span class="switch-label"><b>${label}</b><small>${hint}</small></span>
      <input type="checkbox" data-setting="${key}" ${s[key] ? 'checked' : ''}>
      <span class="switch-track"><i></i></span>
    </label>`;
  return `
    <h2>Settings</h2>
    <div class="label">Theme</div>
    <div class="seg" role="radiogroup" aria-label="Theme">${radio('system', 'System')}${radio('dark', 'Dark')}${radio('light', 'Light')}</div>
    ${toggle('speak', 'Speak announcements aloud', speech.supported
    ? 'Plays at full volume through your device\'s text-to-speech. Turn your media volume up.'
    : 'Text-to-speech isn\'t available in this browser.')}
    ${speech.supported ? `
    <label class="label voice-label" for="voice">Announcement voice</label>
    <div class="voice-row">
      <select id="voice" class="input" data-setting="voice">
        <option value="">Auto (best available)</option>
        ${speech.voices.map((v) => `<option value="${esc(v.uri)}" ${v.uri === s.voice ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
      </select>
      <button class="btn" type="button" data-action="test-voice">Test</button>
    </div>` : ''}
    <div class="label">Passenger thoughts scroll speed</div>
    <div class="seg" role="radiogroup" aria-label="Passenger thoughts scroll speed">${Object.entries(TICKER_SPEEDS).map(([v, o]) => `<label class="seg-opt"><input type="radio" name="tickerSpeed" value="${v}" data-setting="tickerSpeed" ${(s.tickerSpeed || 'slow') === v ? 'checked' : ''}><span>${o.label}</span></label>`).join('')}</div>
    ${toggle('vibrate', 'Vibrate on alerts', 'Turbulence, seatbelt changes and phase reminders.')}
    ${toggle('wakeLock', 'Keep screen awake', 'While the cabin view is open.')}
    <p class="hint">Scoring rules live in <code>js/config.js</code>. Data stays on this device.</p>
    <div class="btn-row"><button class="btn primary" type="button" data-action="modal-close">Done</button></div>`;
}
