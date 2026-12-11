// Horizontal strip of passenger thoughts in the cabin view.
// An endless ticker: scrolls at a constant speed on requestAnimationFrame, drops thoughts once they
// have left on the left and appends a fresh batch before the right end comes into view, so it never
// runs dry. When the cabin situation changes (thoughtsKey), thoughts not yet on screen are replaced
// with new ones, so reactions follow straight behind whatever is currently showing.
// Tap to pause. With "reduce motion" on, thoughts rotate in place instead of scrolling.
// The speed is a setting; the default is slow enough to read each thought comfortably.
import { esc } from './format.js';
import { THOUGHT_ICONS } from './thoughts.js';

/** Scroll speed (px/s) and, with reduced motion, how long each thought stays up. */
export const TICKER_SPEEDS = {
  slow: { label: 'Slow', pxPerSec: 24, rotateMs: 10_000 },
  medium: { label: 'Medium', pxPerSec: 40, rotateMs: 7000 },
  fast: { label: 'Fast', pxPerSec: 60, rotateMs: 5000 },
};
const GAP_PX = 14; // matches .ticker-track gap

export const TICKER_HTML = `
  <div class="ticker" data-ticker role="marquee" aria-label="Passenger thoughts (tap to pause)">
    <div class="ticker-label" aria-hidden="true">💭</div>
    <div class="ticker-view"><div class="ticker-track"></div></div>
  </div>`;

const itemHtml = (t) => `<span class="tk-item ${t.mood} t-${t.type}" data-seat="${esc(t.seat)}"><span class="tk-who">${THOUGHT_ICONS[t.type] || ''} ${esc(t.seat)}${t.name ? ` <span class="tk-name">${esc(t.name)}</span>` : ''}${t.face ? ` <span class="tk-face" title="Their mood right now">${t.face}</span>` : ''}</span><span class="tk-q">“${esc(t.text)}”</span></span>`;

/**
 * @param {{ getItems: (salt: number) => object[], getKey: () => string, getSpeed?: () => string, onShow?: (seat: string) => void }} source
 * `onShow` is called with a thought's seat as it scrolls into view, so the cabin map can point at the speaker.
 */
export function createTicker({ getItems, getKey, getSpeed = () => 'slow', onShow = () => {} }) {
  const speed = () => TICKER_SPEEDS[getSpeed()] || TICKER_SPEEDS.slow;
  const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduced = () => !!reduce?.matches;
  let root = null;
  let view = null;
  let track = null;
  let key = null;
  let salt = 0;
  let x = 0;
  let trackW = 0;
  let viewW = 0;
  let last = 0;
  let raf = 0;
  let paused = false;
  let dry = false; // the source returned nothing; wait for the next situation change
  let rotItems = [];
  let rotIdx = 0;
  let rotAt = 0;

  const place = () => {
    track.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
  };

  function append() {
    const list = getItems(salt++) || [];
    dry = list.length === 0;
    if (!dry) track.insertAdjacentHTML('beforeend', list.map(itemHtml).join(''));
    trackW = track.scrollWidth;
  }

  // ---- reduced motion: one thought at a time
  function rotateFill() {
    rotItems = getItems(salt++) || [];
    rotIdx = 0;
    rotAt = Date.now();
    track.innerHTML = rotItems[0] ? itemHtml(rotItems[0]) : '';
    track.style.transform = '';
    if (rotItems[0]) onShow(rotItems[0].seat);
  }

  /** Tell the cabin map about thoughts whose start has scrolled into view. */
  function announceVisible() {
    for (const child of track.children) {
      if (x + child.offsetLeft > viewW - 40) break;
      if (child.dataset.shown) continue;
      child.dataset.shown = '1';
      onShow(child.dataset.seat);
    }
  }

  // ---- scrolling
  function refresh() {
    // Keep what is on screen; swap everything not yet visible for fresh thoughts.
    for (const child of [...track.children]) if (x + child.offsetLeft > viewW) child.remove();
    if (!track.children.length) x = 0;
    append();
    place();
  }

  function frame(t) {
    raf = 0;
    if (!root || reduced()) return;
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
    last = t;
    if (!paused) {
      x -= speed().pxPerSec * dt;
      const first = track.firstElementChild;
      if (first) {
        const w = first.offsetWidth + GAP_PX;
        if (x + w < 0) {
          first.remove();
          x += w;
          trackW = track.scrollWidth;
        }
      }
      if (!dry && x + trackW < viewW + 40) append();
      place();
      announceVisible();
    }
    raf = requestAnimationFrame(frame);
  }

  function run() {
    if (!raf && !reduced()) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  function halt() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function togglePause() {
    paused = !paused;
    root?.classList.toggle('paused', paused);
  }

  function attach(el) {
    root = el;
    view = el.querySelector('.ticker-view');
    track = el.querySelector('.ticker-track');
    root.classList.toggle('paused', paused);
    root.addEventListener('click', togglePause);
    key = getKey();
    viewW = view.clientWidth;
    track.innerHTML = '';
    x = 0; // starts in view, so the cabin never opens on an empty strip
    if (reduced()) rotateFill();
    else {
      append();
      place();
    }
  }

  /** Call after every render: binds to a new strip, refreshes on a situation change, rotates in reduced mode. */
  function sync() {
    const el = document.querySelector('[data-ticker]');
    if (!el) {
      halt();
      root = null;
      return;
    }
    if (el !== root) attach(el);
    viewW = view.clientWidth;
    const k = getKey();
    if (reduced()) {
      halt();
      if (k !== key) {
        key = k;
        rotateFill();
      } else if (!paused && rotItems.length > 1 && Date.now() - rotAt >= speed().rotateMs) {
        rotIdx = (rotIdx + 1) % rotItems.length;
        rotAt = Date.now();
        if (rotIdx === 0) rotateFill();
        else {
          track.innerHTML = itemHtml(rotItems[rotIdx]);
          onShow(rotItems[rotIdx].seat);
        }
      }
      return;
    }
    if (k !== key) {
      key = k;
      refresh();
    }
    run();
  }

  return { sync, togglePause, get paused() { return paused; } };
}
