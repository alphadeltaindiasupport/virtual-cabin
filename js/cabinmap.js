// Canvas renderer for the top-down cabin. The aircraft is drawn nose-left from its real layout
// (aircraft.js); passengers, crew, trolleys and trays come from cabinScene() every frame. The static
// airframe is cached in an offscreen layer. Animates at ~15 fps while something moves, otherwise
// redraws twice a second; with reduced motion, once a second and without the turbulence shake.
// Stops drawing while scrolled out of view or while the app is in the background.
// Tap a seat to see who is sitting there. Thoughts from the ticker pop up as speech bubbles.
import { cabinScene } from './cabinsim.js';
import { cabinMood } from './mood.js';
import { esc } from './format.js';

export const cabinMapHtml = (title) => `
  <div class="card cabin-map" data-cabinmap>
    <div class="cm-head">
      <div class="cm-title"><h2>Cabin</h2><small>${esc(title)}</small></div>
      <div class="cm-tools">
        <div class="cm-mode" role="group" aria-label="Colour passengers by">
          <button type="button" data-cm-colour="type" aria-pressed="true">Type</button><button type="button" data-cm-colour="mood" aria-pressed="false">Mood</button>
        </div>
        <button class="btn ghost cm-zoom" type="button" data-cm-zoom aria-pressed="false">Zoom</button>
      </div>
    </div>
    <div class="cm-scroll"><div class="cm-stage">
      <canvas class="cm-canvas" role="img" aria-label="Top-down view of the cabin: passengers, crew and service"></canvas>
      <div class="cm-tip" role="status" hidden></div>
    </div></div>
    <div class="cm-foot">
      <span class="cm-status" aria-live="polite"></span>
      <span class="cm-legend cm-legend-type" aria-hidden="true"><i class="t-business"></i>Business <i class="t-nervous"></i>Nervous <i class="t-family"></i>Family <i class="t-standard"></i>Other <i class="cm-crew"></i>Crew</span>
      <span class="cm-legend cm-legend-mood" aria-hidden="true"><i class="m-good"></i>Happy <i class="m-mid"></i>So-so <i class="m-bad"></i>Unhappy <i class="cm-crew"></i>Crew</span>
    </div>
  </div>`;

/** '#rgb' / '#rrggbb' / 'rgb(…)' → [r, g, b]. */
function rgbOf(css) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, (x) => x + x) : hex[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(css);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [136, 136, 136];
}

const COLOR_VARS = ['fuselage', 'floor', 'wing', 'engine', 'seat', 'seat-j', 'galley', 'lav', 'busy', 'door', 'crew', 'trolley', 'tray', 'bridge', 'text', 'line', 'belt', 'bubble'];
const TYPE_VARS = ['business', 'nervous', 'family', 'standard'];
const BUBBLE_MS = 6000;
const MARGIN = 1; // units left and right of the aircraft

/**
 * @param {{ getFlight: () => object|null, describeSeat: (seatId: string) => string,
 *   getColour?: () => 'type'|'mood', setColour?: (mode: string) => void }} source
 * Passengers are coloured by type, or by their current mood (red → amber → green).
 */
export function createCabinMap({ getFlight, describeSeat, getColour = () => 'type', setColour = () => {} }) {
  const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduced = () => !!reduce?.matches;
  let root = null;
  let canvas = null;
  let ctx = null;
  let scroll = null;
  let stage = null;
  let tip = null;
  let statusEl = null;
  let zoomBtn = null;
  let zoom = false;
  let raf = 0;
  let lastDraw = 0;
  let colors = null;
  let colorsAt = 0;
  let layer = null;
  let layerKey = '';
  let geom = null; // { scale, dpr, w, h, L }
  let bubbles = [];
  let lastScene = null;
  let tipTimer = 0;
  let resizeObs = null;
  let visObs = null;
  let onScreen = true; // paused while scrolled out of view

  // ------------------------------------------------------------ colours & geometry
  function readColors() {
    const cs = getComputedStyle(root);
    const c = {};
    for (const k of COLOR_VARS) c[k] = cs.getPropertyValue(`--cm-${k}`).trim() || '#888';
    c.types = {};
    for (const t of TYPE_VARS) c.types[t] = cs.getPropertyValue(`--t-${t}`).trim() || '#888';
    c.mood = ['bad', 'mid', 'good'].map((k) => rgbOf(cs.getPropertyValue(`--${k}`).trim()));
    c.font = cs.fontFamily;
    return c;
  }

  /** Mood → colour: red below 45, amber around 65, green from 85. */
  function moodColour(m) {
    const [bad, mid, good] = colors.mood;
    const mix = (a, b, f) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * f)).join(',')})`;
    if (m <= 45) return mix(bad, bad, 0);
    if (m < 65) return mix(bad, mid, (m - 45) / 20);
    if (m < 85) return mix(mid, good, (m - 65) / 20);
    return mix(good, good, 0);
  }

  function measure(L) {
    const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    const base = scroll.clientWidth || 320;
    const w = Math.round(zoom ? Math.max(base * 2.2, 640) : base);
    const scale = w / (L.length + 2 * MARGIN);
    const h = Math.round(L.height * scale);
    return { w, h, scale, dpr, L };
  }

  function resize(L) {
    const g = measure(L);
    if (geom && g.w === geom.w && g.h === geom.h && g.dpr === geom.dpr && geom.L === L) return false;
    geom = g;
    stage.style.width = `${g.w}px`;
    stage.style.height = `${g.h}px`;
    canvas.width = Math.round(g.w * g.dpr);
    canvas.height = Math.round(g.h * g.dpr);
    canvas.style.width = `${g.w}px`;
    canvas.style.height = `${g.h}px`;
    layerKey = '';
    return true;
  }

  // unit → canvas px (before dpr): x from the nose, y positive = aircraft's left = down the screen
  const X = (x) => (x + MARGIN) * geom.scale;
  const Y = (y) => geom.h / 2 + y * geom.scale;
  const U = (u) => u * geom.scale;

  function roundRect(c, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  }

  // ------------------------------------------------------------ static airframe layer
  function drawAirframe(L) {
    const off = document.createElement('canvas');
    off.width = canvas.width;
    off.height = canvas.height;
    const c = off.getContext('2d');
    c.scale(geom.dpr, geom.dpr);
    const half = L.width / 2;

    // Wings and tailplane at their real proportions; the canvas cuts them off at its edges.
    c.fillStyle = colors.wing;
    const semispan = L.width * (L.mount === 'prop' ? 5.2 : 4.4);
    const tailSpan = L.width * (L.mount === 'tail' ? 1.5 : 1.75);
    const tx = L.length - L.tail * 0.92;
    for (const s of [1, -1]) {
      const rootLe = L.wing.x;
      const tipLe = rootLe + L.wing.sweep * (semispan - half);
      c.beginPath();
      c.moveTo(X(rootLe), Y(s * half * 0.9));
      c.lineTo(X(tipLe), Y(s * semispan));
      c.lineTo(X(tipLe + L.wing.chord * 0.28), Y(s * semispan));
      c.lineTo(X(rootLe + L.wing.chord * 0.62), Y(s * half * 1.6));
      c.lineTo(X(rootLe + L.wing.chord), Y(s * half * 0.9));
      c.closePath();
      c.fill();
      const tSweep = Math.max(0.35, L.wing.sweep * 1.15);
      const tChord = L.tail * 0.5;
      c.beginPath();
      c.moveTo(X(tx), Y(s * half * 0.4));
      c.lineTo(X(tx + tSweep * (tailSpan - half * 0.4)), Y(s * tailSpan));
      c.lineTo(X(tx + tSweep * (tailSpan - half * 0.4) + tChord * 0.4), Y(s * tailSpan));
      c.lineTo(X(tx + tChord), Y(s * half * 0.25));
      c.closePath();
      c.fill();
    }
    // Engines.
    for (const e of L.engines) {
      c.fillStyle = colors.engine;
      roundRect(c, X(e.x), Y(e.y - e.w / 2), U(e.len), U(e.w), U(e.w / 2));
      c.fill();
      if (e.prop) {
        c.strokeStyle = colors.line;
        c.lineWidth = Math.max(1, U(0.12));
        c.beginPath();
        c.moveTo(X(e.x - 0.15), Y(e.y - e.w * 1.9));
        c.lineTo(X(e.x - 0.15), Y(e.y + e.w * 1.9));
        c.stroke();
      }
    }

    // Fuselage.
    const n = L.nose;
    const tailStart = L.length - L.tail;
    c.beginPath();
    c.moveTo(X(0), Y(0));
    c.bezierCurveTo(X(0), Y(-half * 0.75), X(n * 0.45), Y(-half), X(n), Y(-half));
    c.lineTo(X(tailStart), Y(-half));
    c.quadraticCurveTo(X(L.length - L.tail * 0.3), Y(-half * 0.55), X(L.length), Y(-half * 0.12));
    c.lineTo(X(L.length), Y(half * 0.12));
    c.quadraticCurveTo(X(L.length - L.tail * 0.3), Y(half * 0.55), X(tailStart), Y(half));
    c.lineTo(X(n), Y(half));
    c.bezierCurveTo(X(n * 0.45), Y(half), X(0), Y(half * 0.75), X(0), Y(0));
    c.closePath();
    c.fillStyle = colors.fuselage;
    c.fill();
    c.strokeStyle = colors.line;
    c.lineWidth = 1;
    c.stroke();

    // Cockpit windows.
    c.fillStyle = colors.engine;
    c.beginPath();
    c.moveTo(X(n * 0.42), Y(-half * 0.62));
    c.quadraticCurveTo(X(n * 0.22), Y(0), X(n * 0.42), Y(half * 0.62));
    c.lineTo(X(n * 0.58), Y(half * 0.55));
    c.quadraticCurveTo(X(n * 0.45), Y(0), X(n * 0.58), Y(-half * 0.55));
    c.closePath();
    c.fill();

    // Cabin floor.
    const yIn = L.interior / 2;
    c.fillStyle = colors.floor;
    roundRect(c, X(n - 0.1), Y(-yIn), U(tailStart - n + 0.4), U(L.interior), U(0.4));
    c.fill();

    // Galleys and lavatories.
    for (const z of L.zones) {
      c.fillStyle = z.kind === 'lav' ? colors.lav : colors.galley;
      roundRect(c, X(z.x0), Y(z.y0), U(z.x1 - z.x0), U(z.y1 - z.y0), U(0.12));
      c.fill();
      if (geom.scale >= 8 && z.x1 - z.x0 > 0.7 && z.y1 - z.y0 > 0.7) {
        c.fillStyle = colors.text;
        c.font = `600 ${Math.max(7, U(0.42))}px ${colors.font}`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(z.kind === 'lav' ? 'WC' : 'G', X((z.x0 + z.x1) / 2), Y((z.y0 + z.y1) / 2));
      }
    }
    // Doors and over-wing exits.
    c.fillStyle = colors.door;
    for (const d of L.doors) {
      for (const s of [1, -1]) c.fillRect(X(d.x - 0.45), Y(s * half) - (s > 0 ? U(0.12) : U(0.06)), U(0.9), U(0.18));
    }
    for (const e of L.exits) {
      for (const s of [1, -1]) c.fillRect(X(e.x - 0.3), Y(s * half) - (s > 0 ? U(0.1) : U(0.04)), U(0.6), U(0.14));
    }
    // Class dividers.
    c.strokeStyle = colors.line;
    c.lineWidth = Math.max(1, U(0.08));
    for (const dx of L.dividers) {
      c.beginPath();
      c.moveTo(X(dx), Y(-yIn + 0.1));
      c.lineTo(X(dx), Y(yIn - 0.1));
      c.stroke();
    }
    // Empty seats.
    for (const s of L.seats) {
      c.fillStyle = s.cls === 'J' ? colors['seat-j'] : colors.seat;
      const sw = s.w * (s.cls === 'J' ? 0.72 : 0.84);
      roundRect(c, X(s.x - s.len / 2), Y(s.y - sw / 2), U(s.len), U(sw), U(0.16));
      c.fill();
    }
    // Row numbers every fifth row, in the aisle, when there is room.
    if (geom.scale >= 9) {
      c.fillStyle = colors.text;
      c.globalAlpha = 0.55;
      c.font = `500 ${Math.max(7, U(0.4))}px ${colors.font}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (const r of L.rows) if (r.row === 1 || r.row % 5 === 0) c.fillText(String(r.row), X(r.x), Y(L.aisles[0]));
      c.globalAlpha = 1;
    }
    return off;
  }

  // ------------------------------------------------------------ frame
  function draw(scene, ts, moods = null) {
    const L = scene.layout;
    if (!colors || ts - colorsAt > 2000) {
      const next = readColors();
      if (colors && JSON.stringify(next) !== JSON.stringify(colors)) layerKey = '';
      colors = next;
      colorsAt = ts;
    }
    resize(L);
    const key = `${geom.w}x${geom.h}@${geom.dpr}|${L.icao}|${L.seatCount}`;
    if (key !== layerKey) {
      layer = drawAirframe(L);
      layerKey = key;
    }
    const c = ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.setTransform(geom.dpr, 0, 0, geom.dpr, 0, 0);
    let sx = 0;
    let sy = 0;
    if (scene.shake && !reduced()) {
      const t = ts / 1000;
      sx = U(scene.shake) * (Math.sin(t * 23.1) + Math.sin(t * 37.7)) * 0.35;
      sy = U(scene.shake) * (Math.sin(t * 29.3) + Math.sin(t * 17.9)) * 0.5;
    }
    c.translate(sx, sy);

    // Jet bridge at the forward door while boarding or deboarding.
    if (scene.bridge) {
      c.fillStyle = colors.bridge;
      const d = L.boardingDoors[0];
      roundRect(c, X(d - 0.7), Y(L.width / 2 - 0.05), U(1.4), geom.h, U(0.2));
      c.fill();
    }
    c.drawImage(layer, 0, 0, geom.w, geom.h);

    // Busy lavatories.
    c.fillStyle = colors.busy;
    for (const i of scene.lavBusy) {
      const z = L.lavs[i]?.zone;
      if (!z) continue;
      roundRect(c, X(z.x0), Y(z.y0), U(z.x1 - z.x0), U(z.y1 - z.y0), U(0.12));
      c.fill();
    }

    // Seated passengers fill their seat; trays sit in front of them.
    const seats = L.seats;
    const fill = (p, i) => (moods ? moodColour(moods[i]) : colors.types[p.type] || colors.types.standard);
    scene.pax.forEach((p, i) => {
      if (!p.seated) return;
      const s = seats[p.seat];
      const sw = s.w * (s.cls === 'J' ? 0.66 : 0.78);
      c.fillStyle = fill(p, i);
      roundRect(c, X(s.x - s.len * 0.42), Y(s.y - sw / 2), U(s.len * 0.84), U(sw), U(0.15));
      c.fill();
      if (scene.trays[i]) {
        c.fillStyle = colors.tray;
        c.fillRect(X(s.x - s.len / 2 - 0.2), Y(s.y - sw * 0.3), U(0.22), U(sw * 0.6));
      }
    });

    // Trolleys.
    for (const t of scene.trolleys) {
      c.fillStyle = colors.trolley;
      roundRect(c, X(t.x - 0.45), Y(t.y - 0.28), U(0.9), U(0.56), U(0.1));
      c.fill();
      c.strokeStyle = colors.line;
      c.lineWidth = 1;
      c.stroke();
    }

    // People on the move.
    const r = Math.max(2.2, U(0.3));
    scene.pax.forEach((p, i) => {
      if (p.seated || p.hidden) return;
      c.beginPath();
      c.arc(X(p.x), Y(p.y), r, 0, Math.PI * 2);
      c.fillStyle = fill(p, i);
      c.fill();
      c.lineWidth = Math.max(1, r * 0.35);
      c.strokeStyle = colors.fuselage;
      c.stroke();
    });
    for (const m of scene.crew) {
      c.fillStyle = colors.crew;
      if (m.seated) {
        roundRect(c, X(m.x - 0.25), Y(m.y - 0.25), U(0.5), U(0.5), U(0.1));
        c.fill();
        continue;
      }
      c.beginPath();
      c.arc(X(m.x), Y(m.y), r * 1.05, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = Math.max(1, r * 0.4);
      c.strokeStyle = colors.fuselage;
      c.stroke();
    }

    // Seatbelt sign.
    if (scene.beltOn) {
      const label = 'Seatbelt sign ON';
      c.font = `700 ${Math.max(9, Math.min(12, U(0.55)))}px ${colors.font}`;
      const w = c.measureText(label).width + 14;
      c.fillStyle = colors.belt;
      roundRect(c, 6 - sx, 6 - sy, w, 18, 9);
      c.fill();
      c.fillStyle = colors.fuselage;
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      c.fillText(label, 13 - sx, 15.5 - sy);
    }

    // Speech bubbles for thoughts on the ticker.
    const now = performance.now();
    bubbles = bubbles.filter((b) => now - b.at < BUBBLE_MS);
    for (const b of bubbles) {
      const k = scene.plan.bySeat.get(b.seat);
      if (k === undefined) continue;
      const p = scene.pax[k];
      if (!p || p.hidden) continue;
      const age = (now - b.at) / BUBBLE_MS;
      const alpha = age < 0.1 ? age / 0.1 : age > 0.8 ? (1 - age) / 0.2 : 1;
      const px = X(p.x);
      const py = Y(p.y);
      c.globalAlpha = alpha;
      c.strokeStyle = colors.bubble;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(px, py, r + 2 + 4 * ((now - b.at) % 1200) / 1200, 0, Math.PI * 2);
      c.stroke();
      const bw = Math.max(18, U(1.5));
      const bh = Math.max(12, U(0.95));
      const above = py - bh - r - 6 > 0;
      const by = above ? py - r - 4 - bh : py + r + 4;
      c.fillStyle = colors.bubble;
      roundRect(c, px - bw / 2, by, bw, bh, bh / 2);
      c.fill();
      c.beginPath();
      c.moveTo(px - 3, above ? by + bh : by);
      c.lineTo(px, above ? by + bh + 4 : by - 4);
      c.lineTo(px + 3, above ? by + bh : by);
      c.fill();
      c.fillStyle = colors.fuselage;
      c.font = `700 ${Math.max(8, bh * 0.7)}px ${colors.font}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('…', px, by + bh * 0.45);
      c.globalAlpha = 1;
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  function frame(ts) {
    raf = 0;
    const flight = getFlight();
    if (!root || !flight?.started || !onScreen) return;
    // ~15 fps is plenty for people walking a few pixels a second, and kind to the battery on a long flight.
    const active = (lastScene?.moving || lastScene?.shake || bubbles.length) && !reduced();
    const interval = reduced() ? 1000 : lastScene?.shake ? 50 : active ? 66 : 500;
    if (!lastDraw || ts - lastDraw >= interval) {
      lastDraw = ts;
      const now = Date.now();
      const scene = cabinScene(flight, now);
      lastScene = scene;
      draw(scene, ts, getColour() === 'mood' ? cabinMood(flight, now)?.pax ?? null : null);
      if (statusEl.textContent !== scene.status) statusEl.textContent = scene.status;
    }
    raf = requestAnimationFrame(frame);
  }

  function run() {
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function halt() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  // ------------------------------------------------------------ interaction
  function showTip(ev) {
    if (!lastScene || !geom) return;
    const rect = canvas.getBoundingClientRect();
    const ux = (ev.clientX - rect.left) / geom.scale - MARGIN;
    const uy = (ev.clientY - rect.top - geom.h / 2) / geom.scale;
    let best = null;
    lastScene.pax.forEach((p) => {
      if (p.hidden) return;
      const d = Math.hypot(p.x - ux, p.y - uy);
      if (d < 0.9 && (!best || d < best.d)) best = { d, p };
    });
    clearTimeout(tipTimer);
    if (!best) {
      tip.hidden = true;
      return;
    }
    const seat = lastScene.layout.seats[best.p.seat];
    tip.textContent = describeSeat(seat.id);
    tip.hidden = false;
    const x = ev.clientX - rect.left;
    tip.style.left = `${Math.max(4, Math.min(geom.w - 4, x))}px`;
    tip.style.top = `${Math.max(0, ev.clientY - rect.top - 8)}px`;
    tip.classList.toggle('flip', x > geom.w * 0.6);
    bubble(seat.id);
    tipTimer = setTimeout(() => {
      tip.hidden = true;
    }, 4000);
  }

  function toggleZoom() {
    zoom = !zoom;
    zoomBtn.setAttribute('aria-pressed', String(zoom));
    zoomBtn.textContent = zoom ? 'Fit' : 'Zoom';
    root.classList.toggle('zoomed', zoom);
    geom = null;
    if (lastScene) resize(lastScene.layout); // size the stage now, not on the next frame
    lastDraw = 0;
    run();
  }

  function applyColourMode() {
    const mode = getColour() === 'mood' ? 'mood' : 'type';
    root.classList.toggle('cm-by-mood', mode === 'mood');
    for (const b of root.querySelectorAll('[data-cm-colour]')) b.setAttribute('aria-pressed', String(b.dataset.cmColour === mode));
  }

  function attach(el) {
    root = el;
    canvas = el.querySelector('.cm-canvas');
    ctx = canvas.getContext('2d');
    scroll = el.querySelector('.cm-scroll');
    stage = el.querySelector('.cm-stage');
    tip = el.querySelector('.cm-tip');
    statusEl = el.querySelector('.cm-status');
    zoomBtn = el.querySelector('[data-cm-zoom]');
    root.classList.toggle('zoomed', zoom);
    zoomBtn.setAttribute('aria-pressed', String(zoom));
    zoomBtn.textContent = zoom ? 'Fit' : 'Zoom';
    zoomBtn.addEventListener('click', toggleZoom);
    canvas.addEventListener('click', showTip);
    for (const b of el.querySelectorAll('[data-cm-colour]')) {
      b.addEventListener('click', () => {
        setColour(b.dataset.cmColour);
        applyColourMode();
        lastDraw = 0;
        run();
      });
    }
    applyColourMode();
    geom = null;
    colors = null;
    layerKey = '';
    lastDraw = 0;
    resizeObs?.disconnect();
    if (globalThis.ResizeObserver) {
      resizeObs = new ResizeObserver(() => {
        lastDraw = 0;
      });
      resizeObs.observe(scroll);
    }
    visObs?.disconnect();
    onScreen = true;
    if (globalThis.IntersectionObserver) {
      visObs = new IntersectionObserver(([e]) => {
        onScreen = e.isIntersecting;
        if (onScreen) {
          lastDraw = 0;
          run();
        }
      });
      visObs.observe(root);
    }
  }

  /** Call after every render: binds to a new map element and keeps the loop running while it's on screen. */
  function sync() {
    const el = document.querySelector('[data-cabinmap]');
    if (!el || !getFlight()?.started) {
      halt();
      if (!el) {
        resizeObs?.disconnect();
        visObs?.disconnect();
        root = null;
      }
      return;
    }
    if (el !== root) attach(el);
    lastDraw = 0; // the flight may have changed: redraw on the next frame
    if (onScreen) run();
  }

  /** Point at a passenger: a speech bubble over their seat for a few seconds. */
  function bubble(seatId) {
    if (!seatId) return;
    bubbles = bubbles.filter((b) => b.seat !== seatId).concat({ seat: seatId, at: performance.now() }).slice(-5);
    lastDraw = 0;
  }

  return { sync, bubble, get zoomed() { return zoom; } };
}
