# Virtual Cabin ✈️

Run the passenger cabin of your airliner on your phone or a second screen while you fly in **Microsoft Flight Simulator 2024 on Xbox** (or any sim). Virtual Cabin reads your **SimBrief** flight plan and runs boarding, service, seatbelt sign, announcements, turbulence and passengers, then grades the flight.

It's a static Progressive Web App: vanilla JS/HTML/CSS, no backend, no build step, no sim connection. You tap to confirm each phase, and the app suggests when using your OFP times.

---

## Features

| | |
|---|---|
| **SimBrief import** | Username or Pilot ID → latest OFP (route, scheduled/estimated times, cruise FL, aircraft, pax, navlog winds/temps/shear per fix, origin/destination METARs). Or load a saved OFP JSON file, or try the bundled sample. |
| **Phases** | Boarding → Taxi & Take-off → Climb & Cruise → Descent → Approach & Landing → Deboarding. Each has a suggested time from SimBrief; you tap to confirm. **Take-off** is tapped as you line up on the runway, not at wheels-up. Mis-tap? **Undo** for 10 s. |
| **Schedule clock** | "SimBrief times" uses the real clock. "Start now" re-bases the schedule so pushback is *N* minutes after boarding starts (chosen by default when the OFP is more than 2 h from now). |
| **Cabin service** | Hot drinks, cold drinks, snacks, meals and clear-up. The plan scales with flight length, from one drinks round on a short hop to two meals on ultra long-haul. Rounds take real time and **pause while the seatbelt sign is on**. Tables not cleared before descent cost points. |
| **Turbulence** | Flags navlog legs with big wind-vector or ISA-deviation jumps at similar altitudes, high SimBrief shear values, and gusty/convective METARs (origin → after take-off, destination → on approach). **Hot drinks served shortly before a bump spill.** |
| **Seatbelt sign** | Manual toggle, or **Auto**: on for taxi and take-off and **whenever the aircraft is below 10,000 ft AGL**, off above 10,000 ft in smooth air, and back on 5 min before forecast turbulence at any altitude. The 10,000 ft crossings come from the OFP's navlog altitude profile (climb timed from the Take-off tap, descent from the Top of descent tap); the seatbelt card shows the estimated time. A flight that never climbs above 10,000 ft keeps the sign on and has no service. Leaving the sign on in smooth air above 10,000 ft makes passengers restless. |
| **Announcements** | One tap each: Welcome, Top of Descent, Prepare for Landing, Delay Apology. Each has a time window and a generated script (flight number, flight time, destination weather, local time). Skipped ones cost points. |
| **Spoken PA** | Tapping an announcement **reads it aloud automatically** at full volume with the device's text-to-speech, one sentence at a time so long scripts aren't cut off. The best English voice is picked automatically; **Settings** has a voice picker with a Test button. Tapping **Done** leaves the PA playing, with a **Stop** button in a toast. |
| **Passenger thoughts** | A strip at the top of the cabin scrolls what passengers are thinking, in every phase. Every flight has its own **cast**: a dozen or so named passengers in real seats, each travelling for a reason that suits the route (a ski trip to somewhere cold, a wine tour to a wine country, a keynote, a first flight, going home…) with a storyline that runs phase by phase. Storylines used on your recent flights are avoided. Thoughts also pick up this flight's facts (destination city and language, cruise level, time zones, weather, local arrival time, the waypoint just passed) and react live to turbulence, the seatbelt sign, service, delays, announcements, the landing and the mood score. Recently shown lines are held back so the strip doesn't repeat. It scrolls **slowly** by default (Settings → *Passenger thoughts scroll speed*: Slow, Medium, Fast). Tap the strip to pause. With *reduce motion* on, thoughts rotate in place instead of scrolling. |
| **Cabin map** | A live **top-down view of the cabin**, drawn from the SimBrief aircraft type (about 80 ICAO types, from the Dash 8 and CRJ to the 777 and A380, with a sensible fallback): real seat map with premium and economy cabins, aisles, doors, over-wing exits, galleys and lavatories. You see passengers walk on through the jet bridge and stow bags, the safety demo, crew pushing trolleys up the aisles from both ends with tray tables coming down behind them, passengers heading to the lavatories when the sign is off (never while it's on), the cabin check before landing, the cabin shaking in turbulence, and everyone filing off at the gate. Whoever's thought is on the strip gets a speech bubble; tap a seat to see who sits there and why they're flying. **Zoom** for a closer look. |
| **Passenger mood** | Every passenger has a live mood (0–100, content ≈ 80) that rises and falls through the flight. It reacts to **the flight situation**: nerves before take-off and on approach, turbulence (worse with the sign off, and worse each time for nervous flyers), delays (business travellers most; an apology helps), the seatbelt sign left on in smooth air (nervous flyers actually like it), announcements, the landing, getting close to the destination. It reacts to **the environment**: storms or sunshine at either end, a stuffy cabin at the gate on a hot day, night flights, early flights before the coffee comes. It reacts to **each passenger's own experience**: when the trolley actually reached *their* row, how long since *they* last ate, used trays left on their table, a goodwill buffer after good service and a lasting grudge after incidents. And it reacts to **neighbours**: moods spread a few rows (unhappy families with tired kids most). Each passenger also has their own temperament and sensitivity. The top bar shows the cabin mood with a ↑/↓ trend; the **Cabin mood** card shows each passenger type and what's moving the mood right now ("Hungry — nothing served for 2h 10m", "Turbulence MIILS → JOOPY", "Enjoying the service"), plus the projected score. You get a toast when the mood turns. **Thoughts follow mood**: complaints come from the unhappiest passengers and praise from the happiest, passengers voice whatever moves *their* mood most, and each thought shows the speaker's mood face. Tap a seat on the cabin map to see that passenger's mood and why, or switch the map to **Mood** colouring. |
| **Passengers** | A random mix of business travellers (care about punctuality), nervous flyers (turbulence and landing), families (service) and everyone else. Each type weights the scores differently. |
| **Delays** | Your taps are compared with the SimBrief schedule. A long delay with no apology costs points. |
| **Landing** | On *Landed*, rate the touchdown: Smooth < 150 fpm · Normal 150–300 · Firm 300–600 · Hard > 600 (frightened passengers and a maintenance write-up) · or Skip. |
| **Report** | Satisfaction score and grade, a breakdown (service, comfort, punctuality, landing, cabin mood) with every penalty and bonus itemised, a **chart of the cabin mood through the flight** (hover or use the arrow keys for values, or open it as a table) with its lowest moment and why, satisfaction per passenger type, short passenger comments, write-ups, and planned vs actual times. Comments come from the passengers who actually had the best or worst flight, about what shaped it ("Hardly anything to eat on a 6h 45m flight"). |
| **Logbook** | Every finished flight is saved in `localStorage`: route, times, score, breakdown, write-ups and comments. Export/import as JSON. |
| **PWA** | Installable, works offline once loaded (except the SimBrief fetch), keeps the screen awake in the cabin, vibrates on alerts, dark and light themes. **Updates itself**: a new version downloads in the background and the app switches to it on its own, straight away if you're not flying, or after the flight (or when you tap *Reload now*) if you are. |

**Announcement audio**: speech plays at the maximum volume the browser allows, so your device's media volume sets the rest. On iPhone, the ring/silent switch can mute it. Speech is on by default and can be turned off in Settings.

The phone sleeping mid-flight is fine. The cabin is simulated in fixed steps between taps, so when you wake the app, seatbelt changes, service progress and turbulence are replayed for the time you were away.

---

## A typical flight

1. Generate your OFP on simbrief.com as usual.
2. Open Virtual Cabin, enter your SimBrief username or Pilot ID, and tap **Fetch latest OFP**.
3. Check the briefing (passenger mix, service plan, turbulence forecast, weather), pick the schedule clock, and tap **Start boarding**.
4. Make the **Welcome** announcement. When the sim's doors close, tap **Doors closed · Pushback**.
5. Tap **Take-off** as you line up on the runway. Auto keeps the sign on until you pass 10,000 ft AGL, then turns it off: run the service. Clear tables between rounds and keep an eye on **Route & turbulence**, the cabin map and the **Cabin mood** card: it tells you what's bothering people (hunger, a long-lit sign, the delay) while there's still time to fix it.
6. Around top of descent: finish and clear the service, announce **Top of Descent**, then tap **Top of descent**. The sign comes back on as you descend through 10,000 ft (or earlier for turbulence).
7. Announce **Prepare for Landing**, tap **Final approach**, then **Landed** at touchdown and rate it from the sim's touchdown vertical speed.
8. Tap **At the gate**, then **Finish flight** for the passengers' verdict.

---

## Scoring

All rules live in one file: **[`js/config.js`](js/config.js)**. Penalties, bonuses, thresholds, durations, passenger weights, grade bands and timing knobs are all there. Edit the numbers and reload.

Each category starts at 100. Penalties subtract and bonuses add, clamped to 0–100. Landing uses the rating's score, and a skipped rating drops landing from the average. **Cabin mood** is scored per passenger type from how their mood went: 40 % their average, 35 % how they felt at the end, 25 % their lowest moment (people remember the worst bit and how it ended). A well-run flight lands in the 80s. Each passenger type averages the categories with its own weights, and the overall score is the passenger-weighted mean. Every mood effect, type multiplier and the mood category's weight live in `CONFIG.mood` and `CONFIG.categories.mood`; set that weight to 0 to make mood display-only.

Highlights of the defaults:

| Rule | Category | Points |
|---|---|---|
| Planned service round missed | Service | −12 each |
| Tables not cleared before descent | Service | −10 |
| Hot drinks served ≤ 20 min before turbulence | Service | −6 × intensity (light 1, moderate 2, severe 3.5) |
| Turbulence with seatbelt sign off | Comfort | −8 × intensity (+ injury and write-up if severe) |
| Sign off for take-off / landing | Comfort | −15 |
| Sign on in smooth air above 10,000 ft beyond 10 min | Comfort | −2 per 15 min |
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

Unit tests use Node's built-in test runner (Node ≥ 20) and have no dependencies. They cover SimBrief parsing and every fetch error path, METAR and turbulence detection, the 10,000 ft altitude profile, service planning, the passenger mix, full engine flights (perfect, careless, a backgrounded phone catching up, low-level hops), aircraft cabin layouts, seating and cast, thought variety between flights, the cabin map scene (boarding, service, lavatory trips, deboarding), passenger mood (nerves, turbulence, service reaching each row, hunger, delays, weather, night flights, goodwill and grudges, neighbours, replaying the history for the report), scoring, the logbook and the PWA manifest/service worker. The fixture is [`samples/simbrief-sample.json`](samples/simbrief-sample.json), trimmed from SimBrief's public demo OFP (CYUL → LFBO, A321neo).

```bash
npm run test:e2e
```

The end-to-end smoke test flies the sample OFP through the real UI in headless Chromium, using Playwright's fake clock and a mocked SimBrief. The update test then deploys a new version under an open page and checks that it switches over by itself: at once when idle, only on request mid-flight, and from every earlier release (1.0.0–1.3.0) with a flight in progress, which needs those commits in your clone. Both need Playwright with Chromium (`npm i -D playwright && npx playwright install chromium`). Screenshots go to `tests/e2e/screenshots/`.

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

**Shipping updates**: the service worker caches the app for offline use. When you change any file, **bump `VERSION` in [`sw.js`](sw.js)** (e.g. `vc-1.3.2`, and `version` in `package.json` to match) and push. Each copy of the app downloads the new version the next time it's opened, or when it comes back to the front after 30 minutes, and switches to it on its own: immediately on the home, briefing and logbook screens, and after the flight if one is under way (with a *Reload now* button in the meantime). Without a `VERSION` bump, nothing reaches phones that already have the app. If you add a new JS/CSS/icon file, also add it to `ASSETS` in `sw.js`; `npm test` fails if you forget.

Releases up to 1.3.0 switched versions only if you tapped *Reload* in a 15-second toast, so a phone that kept the app open could stay on an old version indefinitely. From 1.3.1 on, the service worker reloads those pages itself when it replaces one of those releases (the `LEGACY` list in `sw.js`, which never needs to change).

If a phone still shows an old version, check that the site itself loads: the app keeps working offline from its cache, so it can look fine on a device that already has it while the site is down for everyone else.

**Custom domain (optional)**: add it under *Settings → Pages → Custom domain*. HTTPS is required for installation and service workers; Pages provides it.

---

## Project layout

```
index.html              App shell
manifest.webmanifest    PWA manifest
sw.js                   Service worker (offline cache)
css/app.css             Mobile-first styles, dark + light themes
js/config.js            ★ All scoring rules and thresholds (incl. the 10,000 ft seatbelt rule)
js/simbrief.js          SimBrief fetch + OFP parser (error handling)
js/metar.js             METAR wind/gust/convective/temperature parsing
js/turbulence.js        Turbulence segment detection from the navlog + METARs
js/profile.js           Altitude profile from the navlog: when the flight passes 10,000 ft AGL
js/service.js           Service plan scaling and progress
js/passengers.js        Passenger mix
js/aircraft.js          Cabin layouts per ICAO type: seats, aisles, doors, galleys, lavs, silhouette
js/seating.js           Who sits where, boarding and deboarding order
js/cast.js              Each flight's named passengers and their storylines
js/facts.js, cities.js  Route facts for thoughts: destination city/country/language, weather, times
js/engine.js            Flight state machine: phases, seatbelt, service, PA, delays, landing
js/scoring.js           Report: categories, per-type satisfaction, grade
js/comments.js          Passenger comments
js/announcements.js     PA scripts
js/speech.js            Text-to-speech: voice choice, sentence chunking, full volume
js/mood.js              Every passenger's live mood: situation, environment, own experience, neighbours
js/thoughts.js          Passenger thoughts for the ticker (cast storylines, flight facts, live reactions, mood)
js/ticker.js            Scrolling passenger-thoughts strip
js/cabinsim.js          Cabin map scene: where every passenger, crew member and trolley is
js/cabinmap.js          Canvas renderer for the top-down cabin
js/storage.js           localStorage: active flight, settings, logbook
js/views.js, js/app.js  UI rendering and controller
samples/                Sample SimBrief OFP (demo flight + test fixture)
tests/                  node --test unit tests, e2e smoke test
tools/                  Dev server, OFP trimmer, icon renderer
```

## Privacy

Everything stays on your device. The only network request is to SimBrief, to fetch your OFP.

## Limitations

There's no sim data: positions, altitudes (and so the 10,000 ft seatbelt times), turbulence timing and phase suggestions are estimates from your OFP and your taps. The cabin map is a typical layout for the type, not your airline's exact seat map. The turbulence forecast is a game heuristic, not meteorology.
