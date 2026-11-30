# Virtual Cabin ✈️

Run the passenger cabin of your airliner on your phone or a second screen while you fly in **Microsoft Flight Simulator 2024 on Xbox** (or any sim). Virtual Cabin reads your **SimBrief** flight plan and runs boarding, service, seatbelt sign, announcements, turbulence and passengers, then grades the flight.

It's a static Progressive Web App: vanilla JS/HTML/CSS, no backend, no build step, no sim connection. You tap to confirm each phase, and the app suggests when using your OFP times.

---

## Features

| | |
|---|---|
| **SimBrief import** | Username or Pilot ID → latest OFP (route, scheduled/estimated times, cruise FL, aircraft, pax, navlog winds/temps/shear per fix, origin/destination METARs). Or load a saved OFP JSON file, or try the bundled sample. |
| **Phases** | Boarding → Taxi & Takeoff → Climb & Cruise → Descent → Approach & Landing → Deboarding. Each has a suggested time from SimBrief; you tap to confirm. Mis-tap? **Undo** for 10 s. |
| **Schedule clock** | "SimBrief times" uses the real clock. "Start now" re-bases the schedule so pushback is *N* minutes after boarding starts (chosen by default when the OFP is more than 2 h from now). |
| **Cabin service** | Hot drinks, cold drinks, snacks, meals and clear-up. The plan scales with flight length, from one drinks round on a short hop to two meals on ultra long-haul. Rounds take real time and **pause while the seatbelt sign is on**. Tables not cleared before descent cost points. |
| **Turbulence** | Flags navlog legs with big wind-vector or ISA-deviation jumps at similar altitudes, high SimBrief shear values, and gusty/convective METARs (origin → after takeoff, destination → on approach). **Hot drinks served shortly before a bump spill.** |
| **Seatbelt sign** | Manual toggle, or **Auto**: on for taxi, takeoff, climb, 5 min before forecast turbulence, descent and landing. Leaving it on in smooth air makes passengers restless. |
| **Announcements** | One tap each: Welcome, Top of Descent, Prepare for Landing, Delay Apology. Each has a time window and a generated script (flight number, flight time, destination weather, local time). Skipped ones cost points. |
| **Spoken PA** | Tapping an announcement **reads it aloud automatically** at full volume with the device's text-to-speech, one sentence at a time so long scripts aren't cut off. The best English voice is picked automatically; **Settings** has a voice picker with a Test button. Tapping **Done** leaves the PA playing, with a **Stop** button in a toast. |
| **Passenger thoughts** | A strip at the top of the cabin scrolls what passengers are thinking, in every phase. You get everyday chatter (bin space, ears popping, "are we there yet?") plus live reactions to turbulence, the seatbelt sign, service, delays, announcements, the landing and the mood score. New reactions follow straight behind what's on screen. Tap the strip to pause. With *reduce motion* on, thoughts rotate in place instead of scrolling. |
| **Passengers** | A random mix of business travellers (care about punctuality), nervous flyers (turbulence and landing), families (service) and everyone else. Each type weights the scores differently. |
| **Delays** | Your taps are compared with the SimBrief schedule. A long delay with no apology costs points. |
| **Landing** | On *Landed*, rate the touchdown: Smooth < 150 fpm · Normal 150–300 · Firm 300–600 · Hard > 600 (frightened passengers and a maintenance write-up) · or Skip. |
| **Report** | Satisfaction score and grade, a breakdown (service, comfort, punctuality, landing) with every penalty and bonus itemised, satisfaction per passenger type, short passenger comments, write-ups, and planned vs actual times. |
| **Logbook** | Every finished flight is saved in `localStorage`: route, times, score, breakdown, write-ups and comments. Export/import as JSON. |
| **PWA** | Installable, works offline once loaded (except the SimBrief fetch), keeps the screen awake in the cabin, vibrates on alerts, dark and light themes. |

**Announcement audio**: speech plays at the maximum volume the browser allows, so your device's media volume sets the rest. On iPhone, the ring/silent switch can mute it. Speech is on by default and can be turned off in Settings.

The phone sleeping mid-flight is fine. The cabin is simulated in fixed steps between taps, so when you wake the app, seatbelt changes, service progress and turbulence are replayed for the time you were away.

---

## A typical flight

1. Generate your OFP on simbrief.com as usual.
2. Open Virtual Cabin, enter your SimBrief username or Pilot ID, and tap **Fetch latest OFP**.
3. Check the briefing (passenger mix, service plan, turbulence forecast, weather), pick the schedule clock, and tap **Start boarding**.
4. Make the **Welcome** announcement. When the sim's doors close, tap **Doors closed · Pushback**.
5. Tap **Takeoff** when the wheels leave the runway. Once Auto turns the sign off after the climb, run the service. Clear tables between rounds and keep an eye on **Route & turbulence**.
6. Around top of descent: finish and clear the service, announce **Top of Descent**, then tap **Top of descent**.
7. Announce **Prepare for Landing**, tap **Final approach**, then **Landed** at touchdown and rate it from the sim's touchdown vertical speed.
8. Tap **At the gate**, then **Finish flight** for the passengers' verdict.

---

## Scoring

All rules live in one file: **[`js/config.js`](js/config.js)**. Penalties, bonuses, thresholds, durations, passenger weights, grade bands and timing knobs are all there. Edit the numbers and reload.

Each category starts at 100. Penalties subtract and bonuses add, clamped to 0–100. Landing uses the rating's score, and a skipped rating drops landing from the average. Each passenger type averages the categories with its own weights, and the overall score is the passenger-weighted mean.

Highlights of the defaults:

| Rule | Category | Points |
|---|---|---|
| Planned service round missed | Service | −12 each |
| Tables not cleared before descent | Service | −10 |
| Hot drinks served ≤ 20 min before turbulence | Service | −6 × intensity (light 1, moderate 2, severe 3.5) |
| Turbulence with seatbelt sign off | Comfort | −8 × intensity (+ injury and write-up if severe) |
| Sign off for takeoff / landing | Comfort | −15 |
| Sign on in smooth cruise beyond 10 min | Comfort | −2 per 15 min |
| Missed Welcome / Top of Descent / Prepare for Landing | Service / Comfort / Comfort | −6 / −5 / −8 |
| Lateness beyond 5 min (30 % off-block, 70 % on-block) | Punctuality | −1.2 per min (−25 % after an apology) |
| Delay ≥ 15 min with no apology | Punctuality | −15 |
| Hard landing | Landing / Comfort | score 15, −10 comfort, write-up |

---

## SimBrief notes

- **Username vs Pilot ID**: input that's all digits is tried as a Pilot ID first, then as a username. Your Pilot ID is under *Account → Settings* on simbrief.com.
- SimBrief's API sends `Access-Control-Allow-Origin: *`, so the browser can fetch it directly. If the fetch is blocked (offline, a content blocker, a corporate filter), the app says so and offers the sample flight. You can also save your OFP as JSON from `https://www.simbrief.com/api/xml.fetcher.php?username=YOU&json=1` and use **Load OFP JSON file**.
- Only the JSON format is supported, not the XML.

---

## Run locally

ES modules and service workers need a real HTTP origin; opening `index.html` from disk won't work.

```bash
npm run serve
```

Then open <http://localhost:8080/>. Any static server works, for example `python3 -m http.server 8080`.

## Tests

```bash
npm test
```

Unit tests use Node's built-in test runner (Node ≥ 20) and have no dependencies. They cover SimBrief parsing and every fetch error path, METAR and turbulence detection, service planning, the passenger mix, full engine flights (perfect, careless, and a backgrounded phone catching up), scoring, the logbook and the PWA manifest/service worker. The fixture is [`samples/simbrief-sample.json`](samples/simbrief-sample.json), trimmed from SimBrief's public demo OFP (CYUL → LFBO, A321neo).

```bash
npm run test:e2e
```

The end-to-end smoke test flies the sample OFP through the real UI in headless Chromium, using Playwright's fake clock and a mocked SimBrief. It needs Playwright with Chromium (`npm i -D playwright && npx playwright install chromium`). Screenshots go to `tests/e2e/screenshots/`.

To turn your own OFP into a fixture:

```bash
node tools/trim-ofp.mjs my-full-ofp.json > samples/my-flight.json
```

---

## Deploy to GitHub Pages

The app uses only relative paths, so it works at a project URL like `https://<user>.github.io/<repo>/` with no configuration.

1. **Push the code to GitHub**, with the app files at the repository root (`index.html`, `sw.js`, `manifest.webmanifest`, `js/`, `css/`, `icons/`, `samples/`).
2. On GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
4. Pick the branch, for example `main`, and the folder **`/ (root)`**, then click **Save**.
5. Wait a minute or so for the *pages build and deployment* run to finish (see the **Actions** tab). The site appears at `https://<user>.github.io/<repo>/`.
6. **Install it**:
   - **Android (Chrome)**: menu ⋮ → *Install app* or *Add to Home screen*.
   - **iPhone/iPad (Safari)**: Share → *Add to Home Screen*.
   - **Desktop (Chrome/Edge)**: the install icon in the address bar.

The empty `.nojekyll` file tells Pages to serve the files as-is.

**Shipping updates**: the service worker caches the app for offline use. When you change any file, **bump `VERSION` in [`sw.js`](sw.js)** (e.g. `vc-1.0.1`) and push. Open copies of the app then show *"A new version of Virtual Cabin is ready — Reload"*. If you add a new JS/CSS/icon file, also add it to `ASSETS` in `sw.js`; `npm test` fails if you forget.

**Custom domain (optional)**: add it under *Settings → Pages → Custom domain*. HTTPS is required for installation and service workers; Pages provides it.

---

## Project layout

```
index.html              App shell
manifest.webmanifest    PWA manifest
sw.js                   Service worker (offline cache)
css/app.css             Mobile-first styles, dark + light themes
js/config.js            ★ All scoring rules and thresholds
js/simbrief.js          SimBrief fetch + OFP parser (error handling)
js/metar.js             METAR wind/gust/convective/temperature parsing
js/turbulence.js        Turbulence segment detection from the navlog + METARs
js/service.js           Service plan scaling and progress
js/passengers.js        Passenger mix
js/engine.js            Flight state machine: phases, seatbelt, service, PA, delays, landing
js/scoring.js           Report: categories, per-type satisfaction, grade
js/comments.js          Passenger comments
js/announcements.js     PA scripts
js/speech.js            Text-to-speech: voice choice, sentence chunking, full volume
js/thoughts.js          Passenger thoughts for the ticker (phase chatter + live reactions)
js/ticker.js            Scrolling passenger-thoughts strip
js/storage.js           localStorage: active flight, settings, logbook
js/views.js, js/app.js  UI rendering and controller
samples/                Sample SimBrief OFP (demo flight + test fixture)
tests/                  node --test unit tests, e2e smoke test
tools/                  Dev server, OFP trimmer, icon renderer
```

## Privacy

Everything stays on your device. The only network request is to SimBrief, to fetch your OFP.

## Limitations

There's no sim data: positions, turbulence timing and phase suggestions are estimates from your OFP and your taps. The turbulence forecast is a game heuristic, not meteorology.
