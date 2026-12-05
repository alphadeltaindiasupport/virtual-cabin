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
