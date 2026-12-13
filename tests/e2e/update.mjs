// End-to-end test of shipping a new version to a phone that already has Virtual Cabin open.
// The server swaps the files under the open page, as a GitHub Pages deploy does, and the test
// checks the page ends up on the new version on its own: straight away when idle, after the flight
// when one is under way, and also from the old releases that only updated on a toast tap.
// Run: npm run test:e2e   (needs Playwright + Chromium; set PLAYWRIGHT_PATH if it isn't resolvable)
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { startServer } from '../../tools/serve.mjs';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  for (const p of [process.env.PLAYWRIGHT_PATH, 'playwright', '/opt/node-tools/node_modules/playwright'].filter(Boolean)) {
    try {
      return require(p);
    } catch { /* try next */ }
  }
  throw new Error('Playwright not found. Install it (npm i -D playwright) or set PLAYWRIGHT_PATH.');
}
const { chromium } = loadPlaywright();

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const APP_FILES = ['index.html', 'sw.js', 'manifest.webmanifest', 'css', 'js', 'icons', 'samples'];
// Releases that switched version only when the user tapped "Reload" in a 15-second toast.
const LEGACY = { 'vc-1.0.0': '66c01fa', 'vc-1.1.0': '19e8aa9', 'vc-1.2.0': '92919ca', 'vc-1.3.0': '8c5b89d' };

const work = mkdtempSync(join(tmpdir(), 'vc-update-'));
const version = (dir) => readFileSync(join(dir, 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/)[1];
// Tag each release so the test can tell which one a page is running.
const tag = (dir, name) => appendFileSync(join(dir, 'js/app.js'), `\nwindow.__release = ${JSON.stringify(name)};\n`);

function release(name, { from = REPO, ref = null, bump = null } = {}) {
  const dir = join(work, name);
  mkdirSync(dir);
  if (ref) execSync(`git -C "${REPO}" archive --format=tar ${ref} ${APP_FILES.join(' ')} | tar -x -C "${dir}"`);
  else for (const f of APP_FILES) cpSync(join(from, f), join(dir, f), { recursive: true });
  if (bump) {
    const sw = join(dir, 'sw.js');
    writeFileSync(sw, readFileSync(sw, 'utf8').replace(/const VERSION = '[^']+'/, `const VERSION = '${bump}'`));
  }
  tag(dir, name);
  return dir;
}

const current = release('current');
const CURRENT = version(current);
const next = release('next', { from: current, bump: `${CURRENT}-next` });
const legacy = {};
for (const [v, ref] of Object.entries(LEGACY)) {
  try {
    execSync(`git -C "${REPO}" cat-file -e ${ref}^{commit}`, { stdio: 'ignore' });
    legacy[v] = release(v, { ref });
  } catch {
    console.warn(`⚠ skipping ${v}: commit ${ref} isn't in this clone (fetch more history to test it)`);
  }
}

let serving = current;
const port = 8000 + Math.floor(Math.random() * 900);
const server = await startServer(port, { root: () => serving });
const browser = await chromium.launch();
const errors = [];
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function open(root) {
  serving = root;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'allow' });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  await page.goto(`http://localhost:${port}/`);
  // Wait until the service worker controls the page, as on a phone that has used the app before.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
    }
  });
  await sleep(500);
  await page.evaluate(() => { window.__stay = true; }); // gone after a reload
  return page;
}

async function startFlight(page) {
  await page.click('[data-action="load-sample"]');
  await page.waitForSelector('[data-action="start"]');
  await page.click('[data-action="start"]');
  await page.waitForSelector('.belt-sign');
}

// Deploy `root` and let the open page notice, as the browser does on its periodic update check.
async function deploy(page, root) {
  serving = root;
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update())).catch(() => { /* page reloading */ });
}

async function until(page, fn, arg, what, timeout = 20_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const ok = await page.evaluate(fn, arg).catch(() => false);
    if (ok) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(200);
  }
}
const onRelease = (page, name) => until(page, (n) => window.__release === n && document.querySelector('#app')?.children.length > 0, name, `release ${name}`);
const cacheIs = (page, v) => until(page, async (c) => (await caches.keys()).join() === c, `virtual-cabin-${v}`, `cache virtual-cabin-${v}`);
const view = (page) => page.evaluate(() => document.body.dataset.view);
const stayed = (page) => page.evaluate(() => window.__stay === true);

try {
  // --- First install doesn't reload the page.
  {
    const page = await open(current);
    await sleep(1000);
    assert.equal(await stayed(page), true, 'first install must not reload the page');
    await page.context().close();
  }

  // --- Idle on the home screen: the new version takes over and the page reloads onto it.
  {
    const page = await open(current);
    await deploy(page, next);
    await onRelease(page, 'next');
    await cacheIs(page, `${CURRENT}-next`);
    assert.equal(await view(page), 'setup');
    console.log('✔ idle page reloads onto the new version');
    await page.context().close();
  }

  // --- On the logbook: reloads and stays on the logbook.
  {
    const page = await open(current);
    await page.click('[data-action="nav"][data-view="logbook"]');
    await page.waitForFunction(() => document.body.dataset.view === 'logbook');
    await deploy(page, next);
    await onRelease(page, 'next');
    assert.equal(await view(page), 'logbook');
    console.log('✔ logbook page reloads onto the new version and stays on the logbook');
    await page.context().close();
  }

  // --- Mid-flight: no reload until the crew says so (or the flight is over).
  {
    const page = await open(current);
    await startFlight(page);
    await deploy(page, next);
    await cacheIs(page, `${CURRENT}-next`);
    await sleep(2500);
    assert.equal(await stayed(page), true, 'a flight in progress must not be reloaded');
    assert.equal(await page.evaluate(() => window.__release), 'current');
    await page.waitForSelector('[data-action="sw-update"]');
    assert.match(await page.locator('.toast', { has: page.locator('[data-action="sw-update"]') }).innerText(), /new version/i);
    await page.click('[data-action="sw-update"]');
    await onRelease(page, 'next');
    assert.equal(await view(page), 'cabin', 'flight resumes in the cabin after the update');
    console.log('✔ mid-flight update waits, then reloads into the same flight on request');
    await page.context().close();
  }

  // --- Phones still on an old release, mid-flight: the new worker moves them onto it.
  for (const [v, dir] of Object.entries(legacy)) {
    const page = await open(dir);
    await startFlight(page);
    await deploy(page, current);
    await onRelease(page, 'current');
    await cacheIs(page, CURRENT);
    await page.waitForSelector('.belt-sign');
    assert.equal(await view(page), 'cabin', `${v} flight resumes in the cabin`);
    console.log(`✔ ${v} → ${CURRENT}: page moved onto the new version, flight carried over`);
    await page.context().close();
  }

  assert.deepEqual(errors, [], `browser errors:\n${errors.join('\n')}`);
  console.log('✔ e2e update passed');
} catch (err) {
  console.error('✘ e2e update failed:', err);
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
  rmSync(work, { recursive: true, force: true });
}
