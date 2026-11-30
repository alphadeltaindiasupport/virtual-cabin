// End-to-end smoke test: flies the sample OFP through the real UI in headless Chromium.
// Playwright's fake clock jumps through the 7-hour flight; SimBrief is mocked.
// Run: npm run test:e2e   (needs Playwright + Chromium; set PLAYWRIGHT_PATH if it isn't resolvable)
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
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

const SAMPLE = readFileSync(new URL('../../samples/simbrief-sample.json', import.meta.url), 'utf8');
const SCHED_OUT = Number(JSON.parse(SAMPLE).times.sched_out) * 1000;
const MIN = 60_000;
const SHOTS = new URL('./screenshots/', import.meta.url);
mkdirSync(SHOTS, { recursive: true });

const port = 8000 + Math.floor(Math.random() * 900);
const server = await startServer(port);
const browser = await chromium.launch();
const errors = [];
let step = 0;

async function newPage({ colorScheme = 'dark', serviceWorkers = 'block' } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme, serviceWorkers });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  // Resource errors from the deliberately failing SimBrief mocks are expected; real 4xx/5xx are caught below.
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
  page.on('response', (r) => r.url().startsWith(`http://localhost:${port}/`) && r.status() >= 400 && errors.push(`HTTP ${r.status()} ${r.url()}`));
  await context.route('https://www.simbrief.com/**', (route) => {
    const url = new URL(route.request().url());
    const who = url.searchParams.get('username') || url.searchParams.get('userid');
    if (who === 'offline-test') return route.abort('internetdisconnected');
    if (who === 'testpilot') {
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: SAMPLE });
    }
    return route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ fetch: { status: 'Error: Unknown UserID' } }) });
  });
  return page;
}

const shot = (page, name) => page.screenshot({ path: new URL(`${String(++step).padStart(2, '0')}-${name}.png`, SHOTS).pathname, fullPage: true });
const act = (page, action, extra = '') => page.locator(`[data-action="${action}"]${extra}`).first().click();
const phase = (page) => page.locator('.phase-name').innerText();

try {
  const page = await newPage();
  await page.clock.install({ time: new Date(SCHED_OUT - 30 * MIN) });
  const ff = async (min) => {
    await page.clock.fastForward(Math.round(min * MIN));
    await page.waitForTimeout(50);
  };
  await page.goto(`http://localhost:${port}/`);
  await page.waitForSelector('.hero');

  // --- SimBrief error handling
  await page.fill('#sb-user', 'nobody-here');
  await page.click('button[type=submit]');
  await page.waitForSelector('.card.error');
  assert.match(await page.locator('.card.error').innerText(), /doesn't know that username/);
  await page.fill('#sb-user', 'offline-test');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => /Couldn't reach SimBrief/.test(document.querySelector('.card.error')?.textContent || ''));
  assert.ok(await page.locator('.card.error [data-action="retry"]').isVisible(), 'retry offered on network errors');
  await shot(page, 'fetch-error');

  // --- Load OFP → briefing
  await page.fill('#sb-user', 'testpilot');
  await page.click('button[type=submit]');
  await page.waitForSelector('.flight-card');
  assert.match(await page.locator('.flight-card').innerText(), /ACA878[\s\S]*CYUL[\s\S]*LFBO/);
  assert.equal(await page.locator('input[value="absolute"]').isChecked(), true, 'SimBrief clock chosen when within 2h of schedule');
  assert.ok((await page.locator('.turb-list li').count()) >= 5, 'turbulence forecast listed');
  await shot(page, 'briefing');

  // --- Boarding
  await act(page, 'start');
  await page.waitForSelector('.belt-sign');
  assert.equal(await phase(page), 'Boarding');
  assert.equal(await page.locator('.belt-sign').getAttribute('aria-pressed'), 'false');
  await act(page, 'announce', '[data-key="welcome"]');
  await page.waitForSelector('dialog[open] .script');
  assert.match(await page.locator('dialog .script').innerText(), /welcome aboard flight 878/);
  await act(page, 'modal-close');
  await shot(page, 'boarding');

  // --- Pushback, with an undo round-trip
  await ff(30);
  await act(page, 'advance');
  await page.waitForFunction(() => document.querySelector('.phase-name')?.textContent === 'Taxi & Takeoff');
  await act(page, 'undo');
  await page.waitForFunction(() => document.querySelector('.phase-name')?.textContent === 'Boarding');
  await act(page, 'advance');
  await page.waitForFunction(() => document.querySelector('.phase-name')?.textContent === 'Taxi & Takeoff');
  assert.equal(await page.locator('.belt-sign').getAttribute('aria-pressed'), 'true', 'Auto sign on for taxi');

  // --- Takeoff, climb
  await ff(20);
  await act(page, 'advance');
  await page.waitForFunction(() => document.querySelector('.phase-name')?.textContent === 'Climb & Cruise');
  assert.equal(await page.locator('[data-action="service"][data-item="meal"]').isDisabled(), true, 'no service while climbing');

  // Reload mid-flight: state survives.
  await page.reload();
  await page.waitForSelector('.belt-sign');
  assert.equal(await phase(page), 'Climb & Cruise');

  // Minutes after takeoff. Smooth-air (sign off) windows in the sample: 31–63, 90–109, 126–178, 206–227, 254–263, 290–361.
  let tMin = 0;
  const ffTo = async (target) => {
    await ff(target - tMin);
    tMin = target;
  };
  await ffTo(33); // past TOC (31.5 min) → sign off in smooth air
  await page.waitForFunction(() => document.querySelector('.belt-sign')?.getAttribute('aria-pressed') === 'false');

  // --- Service: hot drinks well clear of the first chop, then clear, a meal that pauses for turbulence, etc.
  const serve = async (item, untilMin) => {
    await page.waitForFunction((i) => !document.querySelector(`[data-action="service"][data-item="${i}"]`)?.disabled, item, { timeout: 5000 });
    await act(page, 'service', `[data-item="${item}"]`);
    await ffTo(untilMin);
  };
  await serve('hotDrinks', 46);
  await shot(page, 'cruise-service');
  await serve('clear', 57);
  await serve('meal', 64); // sign comes on at 63.4 for the first chop → meal pauses
  assert.match(await page.locator('.svc-active').innerText(), /paused/i);
  await ffTo(129); // ...resumes, pauses again, completes during catch-up
  await serve('clear', 140);
  await serve('coldDrinks', 153);
  await serve('clear', 164);
  await page.waitForFunction(() => document.querySelectorAll('.sec-service .chip.ok').length === 3);
  await ffTo(240); // inside the moderate segment
  await page.waitForSelector('.turb-alert');
  await shot(page, 'cruise-turbulence');
  await ffTo(292);
  await serve('snack', 303);
  await serve('clear', 314);
  await page.waitForFunction(() => document.querySelectorAll('.sec-service .chip.ok').length === 4);

  // --- Top of descent (TOD at T+380 min)
  await ffTo(370);
  await act(page, 'announce', '[data-key="topOfDescent"]');
  await page.waitForSelector('dialog[open] .script');
  await act(page, 'modal-close');
  await ffTo(380);
  await act(page, 'advance');
  await page.waitForFunction(() => document.querySelector('.phase-name')?.textContent === 'Descent');
  assert.equal(await page.locator('.belt-sign').getAttribute('aria-pressed'), 'true');
  await act(page, 'announce', '[data-key="prepareLanding"]');
  await act(page, 'modal-close');

  // --- Approach & landing
  await ff(16);
  await act(page, 'advance');
  await page.waitForFunction(() => document.querySelector('.phase-name')?.textContent === 'Approach & Landing');
  await ff(8);
  await act(page, 'land-open');
  await page.waitForSelector('dialog[open] .land-grid');
  await shot(page, 'landing-dialog');
  await act(page, 'land', '[data-rating="smooth"]');
  await ff(8);
  await act(page, 'advance');
  await page.waitForFunction(() => document.querySelector('.phase-name')?.textContent === 'Deboarding');
  await ff(5);
  await act(page, 'finish');

  // --- Report
  await page.waitForSelector('.report-head');
  const score = Number(await page.locator('.ring-text b').innerText());
  assert.ok(score >= 90, `expected a near-perfect score, got ${score}`);
  assert.ok((await page.locator('.comment').count()) >= 2, 'passenger comments shown');
  assert.match(await page.locator('.sec-report-writeups').innerText(), /None/);
  await shot(page, 'report');

  // --- Logbook persists across reloads
  await act(page, 'nav', '[data-view="logbook"]');
  await page.waitForSelector('.log-item');
  await page.reload();
  await page.waitForSelector('.hero');
  await act(page, 'nav', '[data-view="logbook"]');
  await page.waitForSelector('.log-item');
  assert.equal(await page.locator('.log-item').count(), 1);
  assert.match(await page.locator('.log-item').innerText(), /CYUL → LFBO/);
  await shot(page, 'logbook');

  // --- Light theme + service worker registration in a fresh context
  const page2 = await newPage({ colorScheme: 'light', serviceWorkers: 'allow' });
  await page2.goto(`http://localhost:${port}/`);
  const swScope = await page2.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  assert.ok(swScope.startsWith(`http://localhost:${port}/`), 'service worker active');
  const cached = await page2.evaluate(async () => (await caches.keys()).length);
  assert.ok(cached >= 1, 'app shell cached');
  await page2.click('text=Try a sample flight');
  await page2.waitForSelector('.flight-card');
  await shot(page2, 'briefing-light');

  assert.deepEqual(errors, [], `browser errors:\n${errors.join('\n')}`);
  console.log(`✔ e2e smoke passed (score ${score}). Screenshots in tests/e2e/screenshots/`);
} catch (err) {
  console.error('✘ e2e smoke failed:', err);
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
