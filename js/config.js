// Virtual Cabin — every scoring rule, threshold and timing knob lives here.
// Tweak numbers in this file to rebalance the game; no other module hard-codes rules.
//
// Units: minutes (Min), seconds (Sec), knots (Kt), feet (Ft), degrees Celsius (C), points (0–100 scale).

export const CONFIG = {
  // ---------------------------------------------------------------- categories
  // Every passenger scores the flight on these four categories (each 0–100).
  // `weight` is the baseline importance; passenger types multiply these.
  categories: {
    service: { label: 'Service', weight: 0.3 },
    comfort: { label: 'Comfort', weight: 0.3 },
    punctuality: { label: 'Punctuality', weight: 0.2 },
    landing: { label: 'Landing', weight: 0.2 },
    // How passengers felt along the way (see `mood` below): a blend of their average mood, their
    // lowest moment and how they felt at the end. Set the weight to 0 to make mood display-only.
    mood: { label: 'Cabin mood', weight: 0.2 },
  },

  // ---------------------------------------------------------------- passengers
  // `share` = random [min, max] fraction of the cabin; whatever is left is "standard".
  // `weights` multiply the category weights above for that type.
  passengers: {
    defaultCount: 150, // used when the OFP has no passenger count
    types: {
      business: { label: 'Business travellers', share: [0.1, 0.35], weights: { punctuality: 2.5 } },
      nervous: { label: 'Nervous flyers', share: [0.05, 0.2], weights: { comfort: 2, landing: 2 } },
      family: { label: 'Families', share: [0.1, 0.35], weights: { service: 2.2 } },
      standard: { label: 'Other passengers', weights: {} },
    },
  },

  // ---------------------------------------------------------------- schedule / phases
  schedule: {
    // If SimBrief's scheduled off-block time is within this window of "now" we use the real clock,
    // otherwise the schedule is re-based so pushback happens `relativeLeadMin` after boarding starts.
    autoAbsoluteWindowMin: 120,
    relativeLeadMin: 20,
    approachLeadMin: 8, // suggest "Final approach" this long before estimated touchdown
    deboardingMin: 12, // suggest finishing the flight this long after arriving at the gate
    fallbackTocMin: 20, // climb length if the navlog has no TOC
    fallbackTodBeforeOnMin: 25, // descent length if the navlog has no TOD
  },

  // Simulation catch-up step. When the phone wakes the app after being backgrounded,
  // the cabin is simulated forward in steps of this size.
  simulation: { stepSec: 15 },

  // ---------------------------------------------------------------- seatbelt sign
  seatbelt: {
    // Auto keeps the sign on below this height above the airport and switches it off above it,
    // unless turbulence is near. The crossing times are estimated from the navlog's altitudes.
    altitudeFtAgl: 10000,
    lineUpSec: 60, // Take-off is tapped on entering the runway; the wheels leave the ground about this much later
    fallbackClimbMin: 8, // no navlog: wheels up → passing 10,000 ft AGL
    fallbackDescentMin: 12, // no navlog: passing 10,000 ft AGL on the way down → touchdown
    autoLeadMin: 5, // Auto switches the sign on this long before a flagged turbulence segment
    autoTrailMin: 2, // ...and keeps it on this long after it
    calmCruiseGraceMin: 10, // sign on in smooth air above 10,000 ft is tolerated this long before passengers get restless
    calmCruiseBlockMin: 15, // after the grace period, one penalty per block of this many minutes
  },

  // ---------------------------------------------------------------- service
  service: {
    // Base durations at the reference flight length. Shorter flights scale durations down.
    durationsMin: { drinks: 12, snack: 10, meal: 25, clear: 10 },
    durationScale: { referenceAirborneMin: 150, minFactor: 0.35 },
    // Service plan by estimated airborne time. `rounds` lists required rounds in order.
    plans: [
      { maxAirborneMin: 50, label: 'Short hop', rounds: ['drinks'] },
      { maxAirborneMin: 120, label: 'Short-haul', rounds: ['drinks', 'snack'] },
      { maxAirborneMin: 240, label: 'Medium-haul', rounds: ['drinks', 'meal'] },
      { maxAirborneMin: 420, label: 'Long-haul', rounds: ['drinks', 'meal', 'drinks', 'snack'] },
      { maxAirborneMin: Infinity, label: 'Ultra long-haul', rounds: ['drinks', 'meal', 'snack', 'drinks', 'meal'] },
    ],
    hotDrinkWindowMin: 20, // hot drinks served this long before a flagged segment spill when it hits
    extraRoundBonusMax: 2, // at most this many unplanned rounds earn a bonus
  },

  // ---------------------------------------------------------------- turbulence detection
  turbulence: {
    intensityMultiplier: { light: 1, moderate: 2, severe: 3.5 },
    // Change between consecutive navlog fixes that flags the leg between them.
    windDeltaKt: { light: 30, moderate: 45, severe: 75 }, // vector difference of the winds
    isaDevDeltaC: { light: 5, moderate: 7, severe: 10 }, // jump in temperature deviation from ISA
    shear: { light: 5, moderate: 7, severe: 9 }, // SimBrief's per-fix wind shear value
    maxAltDiffFt: 2000, // ignore wind/temp jumps across big altitude changes (normal in climb/descent)
    segmentMinMin: 5, // a flagged leg becomes a bumpy window of at least this length...
    segmentMaxMin: 20, // ...and at most this, centred on the middle of the leg
    mergeGapMin: 3, // flagged windows closer than this merge into one segment
    beltOffToleranceSec: 30, // sign off for less than this inside a segment is forgiven
    departureSegmentMin: 8, // gusty/convective origin weather affects the first minutes after takeoff
    // METAR rules (origin → after takeoff, destination → during final approach)
    metar: {
      gustKt: { light: 20, moderate: 30, severe: 45 },
      sustainedKt: { light: 25, moderate: 35, severe: 50 },
      // Weather/cloud codes → intensity. Checked against METAR body tokens (remarks ignored).
      convective: [
        { pattern: '\\+TS', intensity: 'severe', label: 'heavy thunderstorm' },
        { pattern: 'TS', intensity: 'moderate', label: 'thunderstorm' },
        { pattern: 'GR', intensity: 'severe', label: 'hail' },
        { pattern: 'FC', intensity: 'severe', label: 'funnel cloud' },
        { pattern: 'SQ', intensity: 'moderate', label: 'squalls' },
        { pattern: 'CB', intensity: 'moderate', label: 'cumulonimbus' },
        { pattern: 'TCU', intensity: 'light', label: 'towering cumulus' },
        { pattern: '\\+SH', intensity: 'light', label: 'heavy showers' },
      ],
    },
  },

  // ---------------------------------------------------------------- announcements
  // `phases` = when the button is available. `missedAt` = the moment a skipped announcement is penalised.
  announcements: {
    welcome: { label: 'Welcome', phases: ['BOARDING', 'TAXI_TAKEOFF'], missedAt: 'takeoff', penalty: 'missedWelcome' },
    topOfDescent: {
      label: 'Top of Descent',
      phases: ['CLIMB_CRUISE', 'DESCENT'],
      earliestBeforeTodMin: 15, // in cruise, available from this long before the estimated TOD
      missedAt: 'finalApproach',
      penalty: 'missedTopOfDescent',
    },
    prepareLanding: { label: 'Prepare for Landing', phases: ['DESCENT', 'LANDING'], missedAt: 'landed', penalty: 'missedPrepareLanding' },
    delayApology: { label: 'Delay Apology', phases: ['BOARDING', 'TAXI_TAKEOFF', 'CLIMB_CRUISE', 'DESCENT', 'LANDING', 'DEBOARDING'], missedAt: 'finish', penalty: 'missedDelayApology' },
  },

  // ---------------------------------------------------------------- delays / punctuality
  delay: {
    graceMin: 5, // lateness up to this is "on time"
    pointsPerMinLate: 1.2,
    departureWeight: 0.3, // share of the lateness penalty from off-block delay
    arrivalWeight: 0.7, // share from on-block (arrival) delay
    apologyEligibleMin: 5, // Delay Apology button unlocks once the flight is this late
    apologyRequiredMin: 15, // a delay this long with no apology is penalised
    apologyMitigation: 0.25, // fraction of the lateness penalty forgiven after an apology
    earlyBonusPerMin: 0.3,
    earlyBonusMax: 3,
  },

  // ---------------------------------------------------------------- landing
  landing: {
    ratings: {
      smooth: { label: 'Smooth', range: '< 150 fpm', score: 100 },
      normal: { label: 'Normal', range: '150–300 fpm', score: 88 },
      firm: { label: 'Firm', range: '300–600 fpm', score: 60 },
      hard: {
        label: 'Hard',
        range: '> 600 fpm',
        score: 15,
        scaresPassengers: true,
        writeUp: 'Hard landing reported — airframe and landing gear inspection required before next departure.',
      },
    },
  },

  // ---------------------------------------------------------------- penalties
  // Each entry: category it hits, points removed (turbulence ones are multiplied by intensity), report label.
  penalties: {
    missedServiceRound: { category: 'service', points: 12, label: 'Planned service round not completed' },
    unclearedAtDescent: { category: 'service', points: 10, label: 'Tables not cleared before descent' },
    unclearedAtLanding: { category: 'comfort', points: 8, label: 'Trays still out at landing' },
    hotDrinkSpill: { category: 'service', points: 6, label: 'Hot drinks spilled in turbulence' },
    turbulenceBeltOff: { category: 'comfort', points: 8, label: 'Turbulence with seatbelt sign off' },
    turbulenceInjury: { category: 'comfort', points: 25, label: 'Passenger injured — severe turbulence, sign off' },
    beltOffTakeoff: { category: 'comfort', points: 15, label: 'Seatbelt sign off for take-off' },
    beltOffLanding: { category: 'comfort', points: 15, label: 'Seatbelt sign off for landing' },
    beltOnCalmCruise: { category: 'comfort', points: 2, label: 'Seatbelt sign left on in smooth air' },
    hardLandingScare: { category: 'comfort', points: 10, label: 'Passengers frightened by hard landing' },
    missedWelcome: { category: 'service', points: 6, label: 'No welcome announcement' },
    missedTopOfDescent: { category: 'comfort', points: 5, label: 'No top-of-descent announcement' },
    missedPrepareLanding: { category: 'comfort', points: 8, label: 'No prepare-for-landing announcement' },
    missedDelayApology: { category: 'punctuality', points: 15, label: 'Long delay with no apology' },
    lateness: { category: 'punctuality', points: 0, label: 'Late running' }, // points computed from `delay`
  },

  // ---------------------------------------------------------------- bonuses
  bonuses: {
    hotDrinks: { category: 'service', points: 3, label: 'Fresh coffee & tea served' }, // once per flight
    extraServiceRound: { category: 'service', points: 3, label: 'Extra service round' },
    earlyArrival: { category: 'punctuality', points: 0, label: 'Early arrival' }, // points computed from `delay`
  },

  // ---------------------------------------------------------------- passenger mood
  // Every passenger has a mood (0–100, content ≈ 80) that moves with what happens to them. All
  // values are mood points for a typical passenger; `types` scales each effect per passenger type,
  // and each passenger has their own temperament and sensitivity. Negative effects fade with
  // `…FadeMin` (exponential), and passengers remember: good experiences build goodwill (a small
  // lift that also softens later bad news), incidents leave a grudge.
  mood: {
    base: 80,
    temperament: 6, // ± spread of passengers' baseline mood
    sensitivity: [0.75, 1.3], // individual multiplier on bad things
    premiumComfort: 4, // premium-cabin seats
    saturation: 70, // bad things add up with diminishing effect: a passenger's total gloom tends towards this many points
    neighbours: 0.2, // share of a passenger's mood taken from the rows around them (complaints and cheer spread)
    unhappyFamilyWeight: 1.5, // unhappy families (crying kids) weigh more on their neighbours
    // Per-type multipliers (1 when not listed). `fear` covers take-off/landing nerves and turbulence.
    types: {
      business: { fear: 0.3, turbulence: 0.4, delay: 2.2, restless: 1.2, cramped: 1.2, hunger: 0.8, served: 0.8, coffee: 1.5, weather: 0.5, arrival: 0.6, calm: 0 },
      nervous: { fear: 2.5, turbulence: 2.4, landing: 1.6, announce: 1.6, restless: 0.5, delay: 0.8, hunger: 0.8, calm: 1 },
      family: { fear: 0.5, turbulence: 0.8, hunger: 1.5, served: 1.4, restless: 1.5, trays: 1.3, tired: 1.6, arrival: 1.4, weather: 1.2, delay: 1.1, calm: 0 },
      standard: { fear: 0.5, calm: 0 },
    },
    fear: { boarding: 2, thunder: 2, takeoff: 5, takeoffFadeMin: 4, approach: 3 },
    turbulence: { light: 2, moderate: 4.5, severe: 9, signOff: 1.6, sensitize: 0.15, sensitizeMax: 1.6, linger: 0.4, lingerMin: 20 },
    // Hunger builds once the last thing they had has worn off (minutes of fullness per round).
    hunger: { boardingFullMin: 100, fullMin: { drinks: 60, snack: 105, meal: 240 }, perHour: 4, max: 18, nightFactor: 0.5 },
    served: { drinks: 3, hot: 4, snack: 4, meal: 7, fadeMin: 45 },
    trays: { afterMin: 25, perMin: 0.15, max: 6 }, // used trays left on the table
    restless: { graceMin: 5, perMin: 0.3, windowMin: 40, max: 12 }, // seatbelt sign on in smooth air
    calm: 2, // nervous flyers are reassured by the sign on in the air
    cramped: { afterHours: 3, perHour: 1.5, max: 8, premiumFactor: 0.4 },
    delay: { perMin: 0.3, max: 15, apologyFactor: 0.6, earlyLift: 3 },
    announce: { welcome: 3, topOfDescent: 2, prepareLanding: 2, delayApology: 3, fadeMin: 40, missedWelcome: 1.5 },
    landing: { smooth: 8, normal: 3, firm: -4, hard: -14, fadeMin: 30, lasting: { smooth: 2, normal: 0, firm: -1, hard: -4 } },
    arrival: { descent: 3, deboarding: 2 },
    // Weather at the origin (boarding, taxi) and the destination (descent onwards).
    weather: { origin: { thunder: -2, snow: -2, rain: -1, drizzle: -1, fog: -1, clear: 1 }, dest: { thunder: -2, snow: -2, rain: -2, drizzle: -1, fog: -1, clear: 2 } },
    heat: { hotC: 30, hot: -3, coldC: -5, cold: -1 }, // stuffy (or chilly) cabin at the gate
    night: { from: 23, to: 5, tired: 2.5 }, // local time
    coffee: { from: 5, to: 9, penalty: 2 }, // early flights want their coffee
    incidents: {
      hotDrinkSpill: -5, turbulenceBeltOff: -4, turbulenceInjury: -18, beltOffTakeoff: -4, beltOffLanding: -4,
      missedServiceRound: -4, unclearedAtDescent: -2, unclearedAtLanding: -3, missedTopOfDescent: -2, missedPrepareLanding: -3,
    },
    incidentFadeMin: 45,
    memory: { goodwillPerEvent: 1, goodwillMax: 5, resilience: 0.04, grudgePerIncident: 1.5, grudgeMax: 10 },
    score: { average: 0.4, end: 0.35, lowest: 0.25, sampleMin: 5 }, // `Cabin mood` category, per passenger type
    trendMin: 10, // the ↑/↓ in the cabin compares with this long ago
  },

  // ---------------------------------------------------------------- report
  grades: [
    { min: 90, label: 'Outstanding' },
    { min: 80, label: 'Excellent' },
    { min: 70, label: 'Good' },
    { min: 55, label: 'Mixed' },
    { min: 40, label: 'Poor' },
    { min: 0, label: 'Disastrous' },
  ],
  report: { maxComments: 5 },
  logbook: { maxEntries: 200 },
};

export const PHASES = ['BOARDING', 'TAXI_TAKEOFF', 'CLIMB_CRUISE', 'DESCENT', 'LANDING', 'DEBOARDING', 'COMPLETE'];

export const PHASE_LABELS = {
  BOARDING: 'Boarding',
  TAXI_TAKEOFF: 'Taxi & Take-off',
  CLIMB_CRUISE: 'Climb & Cruise',
  DESCENT: 'Descent',
  LANDING: 'Approach & Landing',
  DEBOARDING: 'Deboarding',
  COMPLETE: 'Complete',
};
