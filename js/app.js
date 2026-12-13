// Virtual Cabin — app controller. Owns UI state, wires DOM events to the engine, persists to storage.
import { CONFIG } from './config.js';
import { fetchOfp, parseOfp, SimbriefError } from './simbrief.js';
import * as E from './engine.js';
import { computeReport } from './scoring.js';
import { createStore, logEntryFromFlight } from './storage.js';
import { announcementScript } from './announcements.js';
import { fmtZ, fmtLocal, fmtRel } from './format.js';
import { createSpeaker } from './speech.js';
import { cabinThoughts, thoughtsKey } from './thoughts.js';
import { createTicker } from './ticker.js';
import { createCabinMap } from './cabinmap.js';
import { flightCast, seatStory } from './cast.js';
import { cabinMood, passengerMood } from './mood.js';
import * as V from './views.js';

const store = createStore();
const $app = document.getElementById('app');
const $toasts = document.getElementById('toasts');
const $modal = document.getElementById('modal');

const ctx = {
  view: 'setup',
  flight: null,
  settings: store.loadSettings(),
  logbook: [],
  now: Date.now(),
  ui: { loading: false, error: null, lastUser: store.getLastUser(), entryId: null },
};

let undoSnapshot = null;
let pendingConfirm = null;
let lastAnnouncement = null;
let lastSave = 0;
let dueNotified = '';
let wakeLock = null;
let logbookCache = null; // parsed logbook; reset whenever it changes

const speaker = createSpeaker();
// Recently shown thoughts, so the ticker doesn't repeat itself.
const RECENT_THOUGHTS = 40;
let recentThoughts = [];
function nextThoughts(salt) {
  if (!ctx.flight?.started) return [];
  const list = cabinThoughts(ctx.flight, Date.now(), { salt, avoid: new Set(recentThoughts) });
  recentThoughts = [...recentThoughts, ...list.map((t) => t.text)].slice(-RECENT_THOUGHTS);
  return list;
}
/** Tap a seat on the map: who's there, why they're flying, and how they feel right now. */
function describeSeat(seat) {
  const f = ctx.flight;
  if (!f) return '';
  const pm = passengerMood(f, Date.now(), seat);
  const why = pm?.drivers.find((d) => (pm.mood < 72 ? d.value < 0 : d.value > 0)) || pm?.drivers[0];
  return `${seatStory(f, seat)}${pm ? ` · ${pm.face} ${Math.round(pm.mood)}${why ? ` — ${why.label.charAt(0).toLowerCase()}${why.label.slice(1)}` : ''}` : ''}`;
}
const cabinMap = createCabinMap({
  getFlight: () => ctx.flight,
  describeSeat,
  getColour: () => ctx.settings.mapColour,
  setColour: (mode) => {
    ctx.settings.mapColour = mode === 'mood' ? 'mood' : 'type';
    store.saveSettings(ctx.settings);
  },
});
const ticker = createTicker({
  getItems: nextThoughts,
  getKey: () => thoughtsKey(ctx.flight),
  getSpeed: () => ctx.settings.tickerSpeed,
  onShow: (seat) => cabinMap.bubble(seat),
});

function logbookList() {
  if (!logbookCache) logbookCache = store.logbook.list();
  return logbookCache;
}
const invalidateLogbook = () => {
  logbookCache = null;
};

// ------------------------------------------------------------------ rendering

const sectionCache = new Map();

function sectionsFor(view) {
  switch (view) {
    case 'briefing':
      return ctx.flight ? V.briefingView(ctx) : V.setupView(ctx);
    case 'cabin':
      return ctx.flight?.started ? V.cabinView(ctx) : V.setupView(ctx);
    case 'logbook':
      return V.logbookView(ctx);
    case 'report':
    case 'entry': {
      const entry = logbookList().find((e) => e.id === ctx.ui.entryId);
      return entry ? V.reportView(entry, { fresh: view === 'report' }) : V.logbookView(ctx);
    }
    default:
      return V.setupView(ctx);
  }
}

function render() {
  ctx.now = Date.now();
  if (ctx.view === 'logbook') ctx.logbook = logbookList();
  const sections = sectionsFor(ctx.view);
  const signature = `${ctx.view}|${sections.map((s) => `${s.key}:${s.slot}`).join(',')}`;
  if ($app.dataset.signature !== signature) {
    const changedView = $app.dataset.view !== ctx.view;
    const bySlot = { top: [], a: [], b: [] };
    for (const s of sections) bySlot[s.slot || 'top'].push(s);
    const html = (list) => list.map((s) => `<section class="sec sec-${s.key}" data-key="${s.key}">${s.html}</section>`).join('');
    $app.innerHTML = `<div class="slot-top">${html(bySlot.top)}</div>${bySlot.a.length || bySlot.b.length ? `<div class="cols"><div class="slot-a">${html(bySlot.a)}</div><div class="slot-b">${html(bySlot.b)}</div></div>` : ''}`;
    $app.dataset.signature = signature;
    $app.dataset.view = ctx.view;
    document.body.dataset.view = ctx.view;
    sectionCache.clear();
    for (const s of sections) sectionCache.set(s.key, s.html);
    if (changedView) window.scrollTo(0, 0);
  } else {
    for (const s of sections) {
      if (sectionCache.get(s.key) === s.html) continue;
      const el = $app.querySelector(`[data-key="${s.key}"]`);
      if (el) el.innerHTML = s.html;
      sectionCache.set(s.key, s.html);
    }
  }
  updateLive();
}

function updateLive() {
  const now = Date.now();
  for (const el of $app.querySelectorAll('[data-live]')) {
    const kind = el.dataset.live;
    const at = Number(el.dataset.at);
    let text = null;
    if (kind === 'clock') text = fmtZ(now).replace('Z', `:${String(new Date(now).getUTCSeconds()).padStart(2, '0')}Z`);
    else if (kind === 'clock-local') text = fmtLocal(now);
    else if (kind === 'rel' || kind === 'eta') text = fmtRel(at, now);
    else if (kind === 'service-pct') text = `${Math.floor(E.serviceProgress(ctx.flight) * 100)}%`;
    else if (kind === 'service-bar') {
      el.style.width = `${(E.serviceProgress(ctx.flight) * 100).toFixed(1)}%`;
      continue;
    }
    if (text !== null && el.textContent !== text) el.textContent = text;
  }
  ticker.sync();
  cabinMap.sync();
}

// ------------------------------------------------------------------ persistence & feedback

function save() {
  lastSave = Date.now();
  if (ctx.flight) store.saveActive(ctx.flight);
  else store.clearActive();
}

const TOAST_TYPES = new Set(['turb', 'bad', 'warn', 'belt-on', 'belt-off', 'good', 'announce', 'phase']);

function toast(text, { type = 'info', ttl = 4500, action = null } = {}) {
  const el = document.createElement('div');
  el.className = `toast t-${type}`;
  el.setAttribute('role', type === 'bad' || type === 'turb' ? 'alert' : 'status');
  el.innerHTML = `<span></span>${action ? `<button type="button" class="toast-btn" data-action="${action.id}">${action.label}</button>` : ''}`;
  el.firstChild.textContent = text;
  $toasts.appendChild(el);
  while ($toasts.children.length > 4) $toasts.firstChild.remove();
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 300);
  }, ttl);
}

function vibrate(pattern) {
  if (ctx.settings.vibrate && navigator.vibrate) {
    try {
      navigator.vibrate(pattern);
    } catch {
      /* ignore */
    }
  }
}

function handleEvents(events, { quiet = false } = {}) {
  const shown = events.filter((e) => TOAST_TYPES.has(e.type));
  if (!shown.length) return;
  if (shown.length > 4) {
    const bad = shown.filter((e) => e.type === 'bad');
    toast(`${shown.length} cabin events while you were away${bad.length ? ` — ${bad.length} problem${bad.length > 1 ? 's' : ''}` : ''}. See the cabin log.`, { type: bad.length ? 'bad' : 'info', ttl: 7000 });
    bad.slice(-2).forEach((e) => toast(e.text, { type: 'bad', ttl: 7000 }));
  } else if (!quiet) {
    shown.forEach((e) => toast(e.text, { type: e.type, ttl: e.type === 'bad' ? 7000 : 4500 }));
  }
  if (shown.some((e) => e.type === 'turb' || e.type === 'bad')) vibrate([120, 60, 120]);
  else if (shown.some((e) => e.type === 'belt-on')) vibrate(80);
}

function checkDue(now) {
  const f = ctx.flight;
  if (!f?.started || f.phase === 'COMPLETE') return;
  const step = E.nextStep(f, now);
  if (!step?.at || now < step.at) return;
  const key = `${f.id}:${f.phase}:${step.action}`;
  if (dueNotified === key) return;
  dueNotified = key;
  toast(`⏰ Time for: ${step.label}`, { type: 'warn', ttl: 6000 });
  vibrate([60, 40, 60]);
}

// ------------------------------------------------------------------ modal

function openModal(html, onConfirm = null) {
  pendingConfirm = onConfirm;
  $modal.innerHTML = `<div class="modal-body">${html}</div>`;
  if (typeof $modal.showModal === 'function') {
    if (!$modal.open) $modal.showModal();
  } else $modal.setAttribute('open', '');
  $modal.querySelector('button.primary, button')?.focus();
}

function closeModal() {
  pendingConfirm = null;
  if (typeof $modal.close === 'function' && $modal.open) $modal.close();
  else $modal.removeAttribute('open');
}

$modal.addEventListener('click', (e) => {
  if (e.target === $modal) closeModal(); // backdrop tap
});

// ------------------------------------------------------------------ speech, wake lock, theme

function speak(text) {
  speaker.speak(text, { voiceURI: ctx.settings.voice });
}

speaker.onSpeakingChange((on) => {
  const btn = $modal.querySelector('[data-action="speak"]');
  if (btn) btn.textContent = on ? '■ Stop' : '🔊 Replay';
  $modal.querySelector('.script')?.classList.toggle('speaking', on);
});

function speechInfo() {
  return {
    supported: speaker.supported,
    voices: speaker.voices().map((v) => ({ uri: v.voiceURI, label: `${v.name} (${v.lang})` })),
  };
}

const openSettings = () => openModal(V.settingsModal(ctx.settings, speechInfo()));

// Chrome loads its voice list after startup: refresh the picker if Settings is open.
speaker.onVoicesChanged(() => {
  if ($modal.open && $modal.querySelector('[data-setting="voice"]')) openSettings();
});

async function updateWakeLock() {
  const want = ctx.settings.wakeLock && ctx.view === 'cabin' && document.visibilityState === 'visible' && ctx.flight?.started;
  try {
    if (want && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
    } else if (!want && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
}

function applyTheme() {
  const t = ctx.settings.theme;
  if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}

function setView(view) {
  ctx.view = view;
  render();
  updateWakeLock();
}

// ------------------------------------------------------------------ flight lifecycle

function onOfpLoaded(ofp) {
  ctx.flight = E.createFlight(ofp, { now: Date.now(), castAvoid: store.getRecentCast() });
  recentThoughts = [];
  // Remember this flight's passenger stories so the next flight meets different people.
  try {
    store.addRecentCast(flightCast(ctx.flight).map((m) => m.purpose));
  } catch {
    /* cosmetic only */
  }
  ctx.ui.error = null;
  dueNotified = '';
  save();
  setView('briefing');
}

function showError(err) {
  ctx.ui.error = err instanceof SimbriefError ? err : new SimbriefError('parse', err?.message || 'Something went wrong loading that flight plan.');
  ctx.ui.loading = false;
  setView('setup');
}

async function fetchPlan(user) {
  const name = String(user || '').trim();
  ctx.ui.lastUser = name;
  ctx.ui.error = null;
  if (!name) return showError(new SimbriefError('empty', 'Enter your SimBrief username or Pilot ID.'));
  store.setLastUser(name);
  ctx.ui.loading = true;
  render();
  try {
    const ofp = await fetchOfp(name);
    ctx.ui.loading = false;
    onOfpLoaded(ofp);
  } catch (err) {
    showError(err);
  }
}

async function loadSample() {
  ctx.ui.error = null;
  try {
    const res = await fetch('samples/simbrief-sample.json');
    if (!res.ok) throw new Error(`Couldn't load the sample flight (HTTP ${res.status}).`);
    onOfpLoaded(parseOfp(await res.json()));
  } catch (err) {
    showError(err);
  }
}

function readFile(input, onText) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => onText(String(reader.result || ''));
  reader.onerror = () => showError(new SimbriefError('parse', 'Could not read that file.'));
  reader.readAsText(file);
}

function loadOfpText(text) {
  const t = text.trim();
  if (t.startsWith('<')) {
    return showError(new SimbriefError('parse', 'That looks like the XML version of the OFP. Save the JSON version instead (add &json=1 to the API link).'));
  }
  try {
    onOfpLoaded(parseOfp(JSON.parse(t)));
  } catch (err) {
    showError(err instanceof SyntaxError ? new SimbriefError('parse', 'That file isn\'t valid JSON.') : err);
  }
}

function withUndo(label, fn) {
  const snapshot = JSON.stringify(ctx.flight);
  const events = fn();
  undoSnapshot = { json: snapshot, until: Date.now() + 10_000 };
  save();
  handleEvents(events.filter((e) => e.type !== 'phase'));
  toast(label, { type: 'phase', ttl: 10_000, action: { id: 'undo', label: 'Undo' } });
  render();
}

function finishAndReport() {
  const now = Date.now();
  const f = ctx.flight;
  const events = E.advancePhase(f, now);
  if (f.phase !== 'COMPLETE') {
    handleEvents(events);
    render();
    return;
  }
  const report = computeReport(f);
  const entry = logEntryFromFlight(f, report, now);
  const saved = store.logbook.add(entry);
  invalidateLogbook();
  ctx.flight = null;
  undoSnapshot = null;
  save();
  ctx.ui.entryId = entry.id;
  if (!saved) toast('Couldn\'t save to the logbook — browser storage is full or disabled.', { type: 'bad', ttl: 8000 });
  setView(saved ? 'report' : 'setup');
  if (!saved) openModal(V.reportView(entry, { fresh: true }).map((s) => s.html).join(''));
}

// ------------------------------------------------------------------ actions

const actions = {
  retry: () => fetchPlan(ctx.ui.lastUser),
  'load-sample': () => loadSample(),
  start: () => {
    const events = E.startBoarding(ctx.flight, Date.now());
    save();
    handleEvents(events, { quiet: true });
    toast('Boarding started. Make the welcome announcement before pushback.', { type: 'phase' });
    setView('cabin');
  },
  discard: () => {
    ctx.flight = null;
    save();
    setView('setup');
  },
  advance: () => {
    const f = ctx.flight;
    const label = E.nextStep(f, Date.now())?.label || 'Next phase';
    withUndo(`${label} — confirmed`, () => E.advancePhase(f, Date.now()));
  },
  'land-open': () => openModal(V.landingModal()),
  land: (el) => {
    closeModal();
    const rating = el.dataset.rating;
    withUndo('Touchdown recorded', () => E.land(ctx.flight, rating, Date.now()));
  },
  finish: () => finishAndReport(),
  undo: () => {
    if (!undoSnapshot || Date.now() > undoSnapshot.until) {
      toast('Too late to undo.', { type: 'warn' });
      return;
    }
    ctx.flight = JSON.parse(undoSnapshot.json);
    undoSnapshot = null;
    save();
    toast('Undone.', { type: 'info' });
    render();
  },
  'belt-toggle': () => {
    const events = E.setBelt(ctx.flight, !ctx.flight.belt.on, Date.now());
    save();
    handleEvents(events.filter((e) => e.type === 'bad'));
    render();
  },
  service: (el) => {
    const events = E.startService(ctx.flight, el.dataset.item, Date.now());
    save();
    handleEvents(events);
    render();
  },
  announce: (el) => {
    const key = el.dataset.key;
    const now = Date.now();
    const script = announcementScript(key, ctx.flight, now);
    const events = E.announce(ctx.flight, key, now);
    save();
    render();
    if (!ctx.flight.announcements[key]) {
      handleEvents(events);
      return;
    }
    lastAnnouncement = script;
    openModal(V.announcementModal(CONFIG.announcements[key].label, script, { canSpeak: speaker.supported }));
    if (ctx.settings.speak) speak(script);
  },
  speak: () => (speaker.speaking ? speaker.stop() : speak(lastAnnouncement)),
  'speech-stop': () => speaker.stop(),
  'test-voice': () => speak('Ladies and gentlemen, this is a test of the cabin announcement system. Thank you.'),
  nav: (el) => {
    if (el.dataset.view === 'logbook') invalidateLogbook();
    setView(el.dataset.view);
  },
  settings: () => openSettings(),
  'modal-close': () => {
    // Closing the PA script leaves the announcement playing, like a real PA; offer a Stop instead.
    const wasPa = !!$modal.querySelector('.script');
    closeModal();
    if (wasPa && speaker.speaking) toast('📢 Announcement playing', { type: 'announce', ttl: 8000, action: { id: 'speech-stop', label: 'Stop' } });
  },
  'confirm-yes': () => {
    const fn = pendingConfirm;
    closeModal();
    fn?.();
  },
  abandon: () => openModal(V.confirmModal('Abandon this flight?', 'The flight is discarded and nothing is saved to the logbook.', 'Abandon flight'), () => {
    speaker.stop();
    ctx.flight = null;
    undoSnapshot = null;
    save();
    setView('setup');
  }),
  'open-entry': (el) => {
    ctx.ui.entryId = el.dataset.id;
    setView('entry');
  },
  'delete-entry': (el) => openModal(V.confirmModal('Delete this logbook entry?', 'This can\'t be undone.', 'Delete'), () => {
    store.logbook.remove(el.dataset.id);
    invalidateLogbook();
    setView('logbook');
  }),
  'clear-logbook': () => openModal(V.confirmModal('Clear the whole logbook?', 'Every saved flight is deleted from this device. Export first if you want a copy.', 'Clear logbook'), () => {
    store.logbook.clear();
    invalidateLogbook();
    render();
  }),
  'export-logbook': () => {
    const blob = new Blob([store.logbook.exportJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `virtual-cabin-logbook-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
};

const changeActions = {
  'load-file': (el) => readFile(el, loadOfpText),
  'import-logbook': (el) => readFile(el, (text) => {
    try {
      const n = store.logbook.importJson(text);
      invalidateLogbook();
      toast(`Imported ${n} flight${n === 1 ? '' : 's'}.`, { type: 'good' });
    } catch (err) {
      toast(err.message || 'Import failed.', { type: 'bad' });
    }
    render();
  }),
  anchor: (el) => {
    E.setAnchor(ctx.flight, el.value);
    save();
    render();
  },
  lead: (el) => {
    E.setAnchor(ctx.flight, 'relative', el.value);
    save();
    render();
  },
  'belt-auto': (el) => {
    const events = E.setBeltAuto(ctx.flight, el.checked, Date.now());
    save();
    handleEvents(events.filter((e) => e.type === 'bad'));
    render();
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) {
    e.preventDefault();
    fn(el);
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.change && changeActions[el.dataset.change]) changeActions[el.dataset.change](el);
  if (el.dataset.setting) {
    const key = el.dataset.setting;
    ctx.settings[key] = el.type === 'checkbox' ? el.checked : el.value;
    store.saveSettings(ctx.settings);
    if (key === 'theme') applyTheme();
    if (key === 'wakeLock') updateWakeLock();
  }
});

// Report mood chart: crosshair and readout that snap to the nearest sample (pointer or arrow keys).
function moodPoint(box, i) {
  const xy = box.dataset.xy.split(' ').map((p) => p.split(',').map(Number));
  const vals = box.dataset.series.split(',');
  const times = box.dataset.times.split(',').map(Number);
  const k = Math.max(0, Math.min(xy.length - 1, i));
  box.dataset.idx = String(k);
  const svg = box.querySelector('svg');
  const cross = svg.querySelector('.mc-cross');
  const dot = svg.querySelector('.mc-hover');
  cross.setAttribute('x1', xy[k][0]);
  cross.setAttribute('x2', xy[k][0]);
  dot.setAttribute('cx', xy[k][0]);
  dot.setAttribute('cy', xy[k][1]);
  cross.setAttribute('visibility', 'visible');
  dot.setAttribute('visibility', 'visible');
  const tip = box.querySelector('.mc-tip');
  tip.textContent = `${fmtZ(times[k])} · mood ${vals[k]}`;
  tip.hidden = false;
  const scale = svg.getBoundingClientRect().width / Number(box.dataset.w);
  tip.style.left = `${Math.max(48, Math.min(svg.clientWidth - 48, xy[k][0] * scale))}px`;
}
function moodPointHide(box) {
  box.querySelector('.mc-tip').hidden = true;
  for (const el of box.querySelectorAll('.mc-cross, .mc-hover')) el.setAttribute('visibility', 'hidden');
}
document.addEventListener('pointermove', (e) => {
  const box = e.target.closest?.('.mood-chart');
  for (const other of document.querySelectorAll('.mood-chart')) if (other !== box && !other.querySelector('.mc-tip').hidden && document.activeElement !== other.querySelector('svg')) moodPointHide(other);
  if (!box) return;
  const svg = box.querySelector('svg');
  const r = svg.getBoundingClientRect();
  const ux = ((e.clientX - r.left) / r.width) * Number(box.dataset.w);
  const xy = box.dataset.xy.split(' ').map((p) => Number(p.split(',')[0]));
  let best = 0;
  xy.forEach((x, i) => {
    if (Math.abs(x - ux) < Math.abs(xy[best] - ux)) best = i;
  });
  moodPoint(box, best);
});
document.addEventListener('keydown', (e) => {
  const box = e.target.closest?.('.mood-chart');
  if (!box || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  e.preventDefault();
  const i = box.dataset.idx === undefined ? box.dataset.xy.split(' ').length - 1 : Number(box.dataset.idx);
  moodPoint(box, i + (e.key === 'ArrowRight' ? 1 : -1));
});
document.addEventListener('focusout', (e) => {
  const box = e.target.closest?.('.mood-chart');
  if (box) moodPointHide(box);
});

document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-form="fetch"]');
  if (!form) return;
  e.preventDefault();
  fetchPlan(new FormData(form).get('user'));
});

// ------------------------------------------------------------------ clock

// Tell the crew when the cabin's mood turns (after it has held for a minute), and why.
const MOOD_RANK = { bad: 0, mid: 1, good: 2 };
let moodWatch = { id: null, tone: null, since: 0, told: null, toldAt: 0 };
function checkMood(f, now) {
  const m = cabinMood(f, now);
  if (!m) return;
  if (moodWatch.id !== f.id) moodWatch = { id: f.id, tone: m.tone, since: now, told: m.tone, toldAt: 0 };
  if (m.tone !== moodWatch.tone) moodWatch = { ...moodWatch, tone: m.tone, since: now };
  if (moodWatch.tone === moodWatch.told || now - moodWatch.since < 60_000 || now - moodWatch.toldAt < 5 * 60_000) return;
  const worse = MOOD_RANK[m.tone] < MOOD_RANK[moodWatch.told];
  const why = m.drivers.find((d) => (worse ? d.value < 0 : d.value > 0));
  toast(`${m.face} Cabin mood ${worse ? 'dropping' : 'improving'} (${m.value})${why ? ` — ${why.label.charAt(0).toLowerCase()}${why.label.slice(1)}` : ''}`, { type: worse ? 'warn' : 'good', ttl: 6000 });
  if (worse) vibrate(80);
  moodWatch = { ...moodWatch, told: m.tone, toldAt: now };
}

function tick() {
  if (updateReady && canReloadNow()) return reloadForUpdate();
  const now = Date.now();
  const f = ctx.flight;
  if (f?.started && f.phase !== 'COMPLETE') {
    const events = E.catchUp(f, now);
    if (events.length) handleEvents(events);
    checkDue(now);
    checkMood(f, now);
    if (events.length || now - lastSave > 10_000) save();
  }
  speaker.sync();
  render();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') tick();
  else if (ctx.flight) save();
  updateWakeLock();
});
window.addEventListener('pagehide', () => ctx.flight && save());

// ------------------------------------------------------------------ service worker

// A new version installs in the background and takes over at once (sw.js). The page reloads onto it
// as soon as that interrupts nothing: right away on the home, briefing or logbook screens, otherwise
// once the flight is over and the report closed. Mid-flight the crew can also reload from the toast.
const UPDATE_CHECK_MS = 30 * 60_000;
const RELOAD_VIEW_KEY = 'virtualCabin.reloadView';
const RELOAD_VIEWS = new Set(['setup', 'briefing', 'logbook']);
let updateReady = false;

const flying = () => !!ctx.flight?.started && ctx.flight.phase !== 'COMPLETE';
const canReloadNow = () => !flying() && RELOAD_VIEWS.has(ctx.view) && !$modal.open && !speaker.speaking;

function reloadForUpdate() {
  updateReady = false;
  if (ctx.flight) save();
  try {
    sessionStorage.setItem(RELOAD_VIEW_KEY, ctx.view);
  } catch {
    /* lands on the home screen instead */
  }
  location.reload();
}

function onNewVersion() {
  if (updateReady) return;
  updateReady = true;
  if (canReloadNow()) return reloadForUpdate();
  actions['sw-update'] = reloadForUpdate;
  const when = flying() ? 'after this flight' : 'when you leave this screen';
  toast(`A new version of Virtual Cabin is installed. It switches over ${when}.`, { type: 'info', ttl: 20_000, action: { id: 'sw-update', label: 'Reload now' } });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const sw = navigator.serviceWorker;
  // On a page that loaded without a worker, the first controllerchange is the first install claiming
  // it: nothing new to load. Every later one is a new version taking over.
  let controlled = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (controlled) onNewVersion();
    controlled = true;
  });
  sw.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    // A worker left waiting by an older release, which only took over on a tap: let it in now.
    if (reg.waiting && sw.controller) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    // Phones keep the app open for days; look for a new version whenever it comes back to the front.
    let lastCheck = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastCheck < UPDATE_CHECK_MS) return;
      lastCheck = Date.now();
      reg.update().catch(() => { /* offline: try again next time */ });
    });
  }).catch(() => { /* offline support unavailable; the app still works */ });
}

function takeReloadView() {
  try {
    const view = sessionStorage.getItem(RELOAD_VIEW_KEY);
    sessionStorage.removeItem(RELOAD_VIEW_KEY);
    return view;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ boot

function boot() {
  applyTheme();
  const saved = store.loadActive();
  if (saved && saved.v === 1 && saved.ofp && saved.phase !== 'COMPLETE') {
    ctx.flight = saved;
    if (saved.started) {
      const before = saved.lastTick;
      const events = E.catchUp(saved, Date.now());
      ctx.view = 'cabin';
      const awayMin = Math.round((Date.now() - before) / 60_000);
      if (awayMin >= 2) toast(`Welcome back — the cabin carried on for ${awayMin} min.`, { type: 'info' });
      handleEvents(events);
      save();
    } else {
      ctx.view = 'briefing';
    }
  }
  // Back from an update reload: return to the logbook if that's where the crew was.
  if (takeReloadView() === 'logbook' && ctx.view === 'setup') ctx.view = 'logbook';
  render();
  setInterval(tick, 1000);
  updateWakeLock();
  registerServiceWorker();
}

boot();
