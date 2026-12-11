// Passenger thoughts for the cabin ticker: what people are thinking right now. Every flight has its
// own cast (cast.js) — named passengers in real seats, each travelling for a reason that suits the
// route — plus lines about this flight's facts (facts.js: destination country and greeting, weather,
// local time, aircraft, oceans crossed, how full the cabin is) and reactions to what is actually
// happening (turbulence, seatbelt sign, service, delays, announcements, the landing, the mood).
// Who speaks follows their own mood (mood.js): complaints come from the unhappiest passengers, praise
// from the happiest, and passengers also voice whatever is moving their mood most — hunger, a stiff
// back, the delay, the turbulence, a lovely meal. Pure and seeded, so it can be tested.
import { CONFIG } from './config.js';
import { makeRng, hashString } from './rng.js';
import { timeline, autoBeltWanted, turbulenceOutlook, beltAltitudeTimes, MIN } from './engine.js';
import { categoryScores, satisfactionByType, overallScore } from './scoring.js';
import { seatingPlan, seatFor } from './seating.js';
import { flightCast, purposeById } from './cast.js';
import { liveFacts } from './facts.js';
import { fmtDuration } from './format.js';
import { cabinMood, passengerMood, moodFace } from './mood.js';

/** Phase → line key. LANDING splits at touchdown. */
export function phaseKey(state) {
  switch (state.phase) {
    case 'BOARDING': return 'BOARD';
    case 'TAXI_TAKEOFF': return 'TAXI';
    case 'CLIMB_CRUISE': return 'AIR';
    case 'DESCENT': return 'DESC';
    case 'LANDING': return state.landing ? 'ARR' : 'DESC';
    case 'DEBOARDING': return 'ARR';
    default: return null;
  }
}

// ------------------------------------------------------------------ flight-specific lines
// `k` = phase keys, `type` = who says it ('any' = whoever), `when(f, c)` gets the live facts and context.
const FACT_LINES = [
  // departure weather and the boarding scene
  { k: ['BOARD'], type: 'standard', when: (f) => f.origWx === 'rain' || f.origWx === 'drizzle', text: ['Got soaked crossing the ramp in {origin}.', 'Rain at {originCode}. Leaving it behind, I hope.'] },
  { k: ['BOARD', 'TAXI'], type: 'nervous', when: (f) => f.origWx === 'snow', text: ['Snowing at {originCode}. They will de-ice us, won\'t they?'] },
  { k: ['BOARD', 'TAXI'], type: 'nervous', when: (f) => f.origWx === 'thunder', text: ['Thunder at {originCode}. Can we wait it out? Please?'] },
  { k: ['BOARD'], type: 'any', when: (f) => f.origTempC !== null && f.origTempC >= 30, text: ['{origTemp}°C on the jet bridge in {origin}. Air con, please!'] },
  { k: ['BOARD'], type: 'any', when: (f) => f.origTempC !== null && f.origTempC <= 0, text: ['{origTemp}°C outside in {origin}. Cold hands, warm cabin.'] },
  { k: ['BOARD'], type: 'standard', when: (f) => f.load >= 0.97, text: ['Completely full — all {seats} seats. Elbow wars begin.', 'Not a single empty seat on this {ac}.'] },
  { k: ['BOARD', 'AIR'], type: 'standard', when: (f) => f.load < 0.75, text: ['{emptySeats} empty seats on this flight. I\'m claiming a whole row.', 'Empty seat next to me. Best day ever.'] },
  { k: ['BOARD'], type: 'family', when: (f) => f.intl, text: ['Passports, boarding passes, passports, boarding passes…'] },
  { k: ['BOARD', 'AIR'], type: 'standard', when: (f) => f.intl && f.lang, text: ['Brushing up on my {lang}. "{hello}" is as far as I\'ve got.', 'How do you say "where\'s my bag" in {lang}?'] },
  { k: ['BOARD'], type: 'business', when: (f) => f.intl === false && f.destCountry, text: ['Domestic hop, no passport queue. Lovely.'] },
  { k: ['BOARD'], type: 'any', when: () => true, text: ['Oh, an {ac}. I like these.', 'First time on an {ac}. Smells new.'] },
  { k: ['BOARD'], type: 'business', when: () => true, text: ['An {ac} again. Let\'s hope it\'s a quiet one.'] },
  { k: ['BOARD'], type: 'standard', when: (f) => f.depHour < 6, text: ['A {depTime} departure. My body thinks it\'s still yesterday.'] },
  { k: ['BOARD', 'TAXI'], type: 'any', when: (f) => f.depHour >= 21, text: ['Night flight. Eye mask on, see you in {destCountry}.', 'Late departure. Lights out soon, I hope.'] },
  { k: ['BOARD'], type: 'standard', when: (f) => f.airMin >= 420, text: ['{dur} in the air. Packed three books and two pillows.'] },
  { k: ['BOARD'], type: 'business', when: (f) => f.airMin <= 60, text: ['Barely an hour to {dest}. Not even worth unpacking the headphones.'] },
  { k: ['BOARD'], type: 'nervous', when: (f) => f.noRow13, text: ['No row 13 on this plane. Good. Very good.'] },
  { k: ['BOARD'], type: 'nervous', when: (f) => f.turbCount > 0, text: ['Checked the turbulence forecast. Bumps near {firstTurb}. Wish I hadn\'t looked.'] },
  { k: ['BOARD'], type: 'nervous', when: (f) => f.turbCount === 0, text: ['Turbulence forecast looks smooth all the way to {dest}. Phew.'] },
  // taxi and take-off
  { k: ['TAXI'], type: 'standard', when: (f) => f.taxiOutMin >= 18, text: ['A {taxiOut}-minute taxi. Are we driving to {dest}?'] },
  { k: ['TAXI'], type: 'nervous', when: (f) => f.origGusty, text: ['It\'s windy out there. The wings are wobbling.'] },
  { k: ['TAXI'], type: 'any', when: () => true, text: ['Next stop: {dest}.', 'Bye, {origin}!'] },
  // climb and cruise
  { k: ['AIR'], type: 'any', when: (f) => f.ocean, text: ['Nothing but {ocean} below us for hours.', 'Somewhere over the {ocean}. Hope the whales are waving.'] },
  { k: ['AIR'], type: 'standard', when: (f) => f.passed && f.next, text: ['Just passed {passed}. No idea where that is.', 'The map says {next} next. Sounds exotic.'] },
  { k: ['AIR'], type: 'any', when: (f) => f.oatC !== null && f.oatC <= -45, text: ['It\'s {oat}°C on the other side of this window. Brr.'] },
  { k: ['AIR'], type: 'business', when: (f) => f.windKind === 'tail', text: ['{wind}-knot tailwind. Might even get in early.'] },
  { k: ['AIR'], type: 'business', when: (f) => f.windKind === 'head', text: ['{wind}-knot headwind. That explains the flight map.'] },
  { k: ['AIR'], type: 'family', when: (f) => f.fraction >= 0.45 && f.fraction <= 0.55, text: ['Halfway to {dest}! Snack to celebrate.'] },
  { k: ['AIR'], type: 'any', when: (f) => f.leftMin !== null && f.leftMin <= 60 && f.leftMin > 20, text: ['Under an hour to {dest} now.'] },
  { k: ['AIR'], type: 'family', when: (f) => f.cruiseFt >= 29000, text: ['We\'re higher than Mount Everest right now. {ft}!'] },
  { k: ['AIR'], type: 'standard', when: (f, c) => f.curFt && f.cruiseFt && f.curFt > f.cruiseFt && c.cruising, text: ['Did we just climb again? Up to {curFl} now.'] },
  { k: ['AIR'], type: 'standard', when: (f) => f.distKm, text: ['{distKm} km today. My step counter is very confused.'] },
  { k: ['AIR'], type: 'any', when: (f) => f.tzAbs, text: ['Set my watch to {dest} time: {destNow}.', '{tzAbs} hours {tzWay} in {dest}. Jet lag, here I come.'] },
  { k: ['AIR'], type: 'business', when: () => true, text: ['We land at {arrLocal} local time. Tight, but fine.'] },
  { k: ['AIR'], type: 'any', when: (f, c) => c.serving && c.serving.round === 'meal', text: ['{meal} at {ft}. What a time to be alive.'] },
  { k: ['AIR', 'DESC'], type: 'any', when: (f) => f.destTempC !== null, text: ['Checked ahead: {destTemp}°C in {dest}.'] },
  { k: ['AIR', 'DESC'], type: 'standard', when: (f) => f.destWx === 'rain' || f.destWx === 'drizzle', text: ['Rain in {dest}. Umbrella\'s in the hold, naturally.'] },
  { k: ['AIR', 'DESC'], type: 'family', when: (f) => f.destWx === 'snow', text: ['Snow in {dest}! The kids are going to lose it.'] },
  { k: ['AIR', 'DESC'], type: 'nervous', when: (f) => f.destWx === 'fog' || f.destWx === 'mist', text: ['Fog at {destCode}? I hope they can see the runway.'] },
  { k: ['AIR', 'DESC'], type: 'nervous', when: (f) => f.destWx === 'thunder', text: ['Thunderstorms around {dest}. Wonderful.'] },
  { k: ['AIR', 'DESC'], type: 'nervous', when: (f) => f.destGusty, text: ['Windy at {destCode} apparently. Bumpy landing, then.'] },
  { k: ['AIR', 'DESC'], type: 'any', when: (f) => f.destWx === 'clear', text: ['Clear skies forecast for {dest}. Perfect.'] },
  { k: ['AIR'], type: 'nervous', when: (f) => f.alternate, text: ['If we can\'t land at {destCode}, we go to {alternate}. I asked.'] },
  { k: ['AIR'], type: 'family', when: () => true, text: ['{crew} cabin crew looking after {pax} of us. Busy day for them.'] },
  // descent and approach
  { k: ['DESC'], type: 'any', when: (f) => f.intl && f.destCountry, text: ['First glimpse of {destCountry}!', 'Passport out. Almost in {destCountry}.'] },
  { k: ['DESC'], type: 'standard', when: (f) => f.cold, text: ['{destTemp}°C down there. Jumper on before we land.'] },
  { k: ['DESC'], type: 'standard', when: (f) => f.hot, text: ['{destTemp}°C in {dest}! Sunglasses at the ready.'] },
  { k: ['DESC'], type: 'business', when: (f) => f.arrHour >= 22 || f.arrHour < 5, text: ['Landing at {arrLocal} local. Straight to bed.'] },
  { k: ['DESC'], type: 'family', when: (f) => f.arrHour >= 17 && f.arrHour < 21, text: ['Arriving at {arrLocal}. Dinner time in {dest}!'] },
  { k: ['DESC'], type: 'any', when: () => true, text: ['Here comes {dest}.', 'Tray table up, seat upright, {dest} ahead.'] },
  // arrival
  { k: ['ARR'], type: 'any', when: (f) => f.hello, text: ['{hello}, {dest}!'] },
  { k: ['ARR'], type: 'any', when: (f) => f.tzAbs, text: ['Local time {destNow}. My body says otherwise.'] },
  { k: ['ARR'], type: 'standard', when: (f) => f.destTempC !== null, text: ['{destTemp}°C outside. Dressed for it? Not really.'] },
  { k: ['ARR'], type: 'business', when: (f) => f.intl, text: ['Passport control, here I come. Fast lane, please.'] },
  { k: ['ARR'], type: 'family', when: (f) => f.intl === false, text: ['No passport queue — straight to the bags!'] },
];

// Cabin life: small scenes built fresh each pass from seat numbers, films and snacks, so a long
// cruise keeps changing. {other} is another occupied seat, {film} a made-up in-flight film.
const FILM_A = ['Midnight', 'Silent', 'Golden', 'Last', 'Frozen', 'Hidden', 'Paper', 'Crimson', 'Distant', 'Velvet', 'Iron', 'Lost', 'Electric', 'Quiet'];
const FILM_B = ['Harbour', 'Protocol', 'Garden', 'Orbit', 'Detective', 'Summer', 'Kingdom', 'Signal', 'Lighthouse', 'Heist', 'Recipe', 'Comet', 'Ballroom', 'Archive'];
const SNACKS = ['pretzels', 'cheese crackers', 'biscuits', 'peanuts', 'crisps', 'chocolate'];
const LIFE = [
  { k: ['AIR'], type: 'any', calm: true, text: ['Watching "The {film}". Third time. Still crying.', '"The {film}" is surprisingly good at {ft}.', 'Just finished "The {film}". Two stars.'] },
  { k: ['AIR'], type: 'any', calm: true, text: ['Whoever is in {other} is snoring like a jet engine.', 'The passenger in {other} has been asleep since {origin}.'] },
  { k: ['AIR'], type: 'family', calm: true, text: ['Seat {other} is doing a jigsaw on the tray table. Respect.', 'The kids are playing I-spy. Everything is "cloud".'] },
  { k: ['AIR'], type: 'standard', calm: true, text: ['Seat {other} just asked for their third bag of {snack}. Legend.', 'Saving my {snack} for later. Discipline.'] },
  { k: ['AIR'], type: 'business', calm: true, text: ['The laptop in {other} is louder than the engines.', 'Seat {other} is on a video call. At {ft}.'] },
  { k: ['BOARD'], type: 'standard', text: ['Someone\'s in my seat. Oh. Wait. That\'s {other}. My bad.', 'The overhead bin above {other} is a game of Tetris.'] },
  { k: ['DESC'], type: 'any', text: ['Seat {other} is already standing. Sit down!', 'Everyone around {other} is packing up at once.'] },
];

// Everyday chatter — the filler when the cast and the flight facts have nothing new to add.
const AMBIENT = {
  BOARD: { any: ['Please let there be overhead bin space.', 'Is it rude to recline before take-off?'] },
  TAXI: { nervous: ['Here we go… here we go…'], family: ['Chew your sweet so your ears don\'t hurt.'], any: ['Love that push back into the seat.'] },
  AIR: { nervous: ['Smooth now. Long may it last.'], any: ['Time for a nap.', 'Good book, quiet cabin. Bliss.', 'Cruising at {fl}. The clouds look like cotton wool.'] },
  DESC: { nervous: ['My ears are popping.'], any: ['That went quickly.'] },
  ARR: { any: ['Everyone unbuckling at once — here we go.', 'Right, where\'s baggage claim?'] },
};
const CALM_ONLY = new Set(['Smooth now. Long may it last.', 'Time for a nap.', 'Good book, quiet cabin. Bliss.', 'Cruising at {fl}. The clouds look like cotton wool.']);

const LATE_PHASES = ['DESCENT', 'LANDING'];

// Reactions to what is happening now. Higher `w` = more likely to make the strip. Several wordings each.
const REACTIONS = [
  // turbulence
  { w: 10, type: 'nervous', mood: 'neg', when: (c) => c.turb && !c.beltOn, text: ['We\'re bouncing all over and the seatbelt sign is OFF?!', 'The seatbelt sign is off in THIS? Somebody switch it on!'] },
  { w: 9, type: 'standard', mood: 'neg', when: (c) => c.turb && !c.beltOn, text: ['Shouldn\'t the seatbelt sign be on for this?', 'Bumpy, and nobody has told us to sit down. Odd.'] },
  { w: 9, type: 'nervous', mood: 'neg', when: (c) => c.turb && c.turb.intensity !== 'light', text: ['White knuckles. Make it stop, make it stop…', 'Gripping the armrest so hard it might come off.'] },
  { w: 7, type: 'nervous', mood: 'neu', when: (c) => c.turb?.intensity === 'light', text: ['Just a little chop. Just a little chop. Breathe.', 'Light bumps. Like a cobbled street. Totally normal.'] },
  { w: 7, type: 'family', mood: 'neu', when: (c) => c.turb, text: ['Hold on tight, sweetie — it\'s like a bumpy road.', 'The kids think the bumps are a ride. Whatever works.'] },
  { w: 6, type: 'standard', mood: 'neu', when: (c) => c.turb?.intensity === 'severe', text: ['Whoa! My drink just levitated.', 'That drop left my stomach somewhere near {passed}.'] },
  { w: 6, type: 'business', mood: 'neg', when: (c) => c.turb, text: ['Can\'t type a single word in this.', 'Laptop closed. This chop wins.'] },
  { w: 6, type: 'nervous', mood: 'pos', when: (c) => !c.turb && c.turbSoon && c.beltOn, text: ['Belts on before the bumps — good, the crew are on it.', 'Sign\'s on ahead of the bumps. Someone up front is paying attention.'] },
  { w: 8, type: 'standard', mood: 'pos', when: (c) => c.throughTurb === 'secure', text: ['Glad we were all buckled in for that.', 'Well, that was lively. Good call on the seatbelts.'] },
  { w: 10, type: 'family', mood: 'neg', when: (c) => c.recent('hotDrinkSpill', 20), text: ['Hot coffee all over my lap. Why serve it right before the bumps?!', 'Tea everywhere. Who serves hot drinks right before turbulence?'] },
  { w: 10, type: 'nervous', mood: 'neg', when: (c) => c.recent('turbulenceInjury', 30), text: ['Someone hit their head on the ceiling. I\'m shaking.'] },
  // seatbelt sign
  { w: 8, type: 'family', mood: 'neg', when: (c) => c.calmBeltLong, text: ['Smooth as glass and the sign\'s still on — the kids are desperate for the loo.', 'Seatbelt sign on for ages and not a bump. The kids are climbing the walls.'] },
  { w: 7, type: 'standard', mood: 'neg', when: (c) => c.calmBeltLong, text: ['Seatbelt sign\'s been on forever. Is something wrong?', 'We\'re way above 10,000 feet and still strapped in. Why?'] },
  { w: 6, type: 'standard', mood: 'pos', when: (c) => c.airborne && !c.beltOn && c.beltOffRecently, text: ['Sign\'s off — time to stretch my legs.', 'Ding! Seatbelt sign off. Queue for the loo forms instantly.'] },
  { w: 5, type: 'any', mood: 'neu', when: (c) => c.phase === 'CLIMB_CRUISE' && c.beltOn && c.climbAt && c.now < c.climbAt, text: ['Still climbing. Sign stays on until 10,000 feet.', 'Waiting for the ding at 10,000 feet.'] },
  { w: 6, type: 'any', mood: 'neu', when: (c) => c.phase === 'DESCENT' && c.beltOn && c.descentAt && c.now >= c.descentAt && c.now - c.descentAt < 4 * MIN, text: ['Ding — sign\'s back on. Below 10,000 feet now.', 'Seatbelt sign on again. We must be getting low.'] },
  { w: 9, type: 'nervous', mood: 'neg', when: (c) => c.phase === 'TAXI_TAKEOFF' && !c.beltOn, text: ['Seatbelt sign off for take-off? That can\'t be right.'] },
  { w: 9, type: 'nervous', mood: 'neg', when: (c) => c.belowBeltAlt && !c.beltOn, text: ['We\'re low and the seatbelt sign is off?', 'Below 10,000 feet with the sign off? That doesn\'t feel right.'] },
  // service
  { w: 7, type: 'family', mood: 'pos', when: (c) => c.serving?.round === 'drinks', text: ['Trolley\'s coming! Apple juice for the little one.', 'Drinks trolley spotted at row {trolleyRow}!'] },
  { w: 6, type: 'business', mood: 'pos', when: (c) => c.serving?.hot, text: ['Coffee. Finally. Black, please.', 'Proper coffee at {ft}. Civilisation.'] },
  { w: 7, type: 'standard', mood: 'pos', when: (c) => c.serving?.round === 'meal', text: ['Chicken or pasta? I can smell both.', 'The {meal} trolley is at row {trolleyRow}. Nearly my turn.'] },
  { w: 6, type: 'family', mood: 'pos', when: (c) => c.serving?.round === 'snack', text: ['Please be the cookies, please be the cookies…', 'Snack time! The kids are drumming on the tray tables.'] },
  { w: 5, type: 'standard', mood: 'pos', when: (c) => c.serving?.round === 'clear', text: ['Thanks for taking the tray — more knee room.', 'Rubbish collected. Tray table freedom.'] },
  { w: 8, type: 'standard', mood: 'neg', when: (c) => c.svc?.paused, text: ['They parked the trolley next to me and sat down. So close…', 'Service paused. My drink is right there on the trolley.'] },
  { w: 6, type: 'family', mood: 'neg', when: (c) => c.dirty && !c.svc && c.phase === 'CLIMB_CRUISE', text: ['Still got empty cups on the tray. Anyone collecting?'] },
  { w: 8, type: 'standard', mood: 'neg', when: (c) => c.dirty && LATE_PHASES.includes(c.phase), text: ['We\'re descending and my tray\'s still full of rubbish.'] },
  { w: 7, type: 'family', mood: 'neg', when: (c) => c.hungry, text: ['When\'s the food coming? The kids are starving.', 'An hour in and the kids have eaten all our emergency snacks.'] },
  { w: 6, type: 'business', mood: 'neg', when: (c) => c.hungry, text: ['An hour in and not even a glass of water.'] },
  { w: 5, type: 'family', mood: 'pos', when: (c) => c.justServed, text: ['Full tummies, happy kids. Thanks, crew!', 'That hit the spot. Nap time for the little ones.'] },
  // punctuality
  { w: 8, type: 'business', mood: 'neg', when: (c) => c.delay >= 10 && !c.apologized, text: ['{d} minutes late and not a word from the crew.', 'Running {d} minutes late. An update would be nice.'] },
  { w: 6, type: 'business', mood: 'neg', when: (c) => c.delay >= 10 && c.apologized, text: ['{d} minutes late. At least they apologised.'] },
  { w: 5, type: 'standard', mood: 'neg', when: (c) => c.delay >= 20, text: ['My connection in {dest} is looking very tight now.'] },
  { w: 4, type: 'business', mood: 'pos', when: (c) => c.phase === 'TAXI_TAKEOFF' && c.delay <= CONFIG.delay.graceMin && c.inPhaseMin <= 5, text: ['Pushed back right on time. Love it.'] },
  // announcements
  { w: 6, type: 'standard', mood: 'pos', when: (c) => c.announced('welcome', 10), text: ['Nice welcome from the crew.', 'Friendly welcome aboard. Good start.'] },
  { w: 5, type: 'nervous', mood: 'pos', when: (c) => c.announced('welcome', 10) || c.announced('topOfDescent', 10), text: ['The crew sound so calm. That helps.'] },
  { w: 7, type: 'business', mood: 'neg', when: (c) => c.phase === 'BOARDING' && !c.welcomed && c.untilPushMin <= 5, text: ['Nobody\'s even said hello yet.'] },
  { w: 6, type: 'standard', mood: 'pos', when: (c) => c.announced('topOfDescent', 10), text: ['Landing in {dest} soon — good to know.', '{destTemp}°C in {dest}, they said. Noted.'] },
  { w: 7, type: 'nervous', mood: 'neg', when: (c) => c.phase === 'DESCENT' && !c.todAnnounced && c.inPhaseMin >= 3, text: ['My ears are popping — are we going down? Nobody said.'] },
  { w: 8, type: 'nervous', mood: 'neg', when: (c) => c.phase === 'LANDING' && !c.landed && !c.prepAnnounced, text: ['Are we landing? Nobody told us to get ready.'] },
  { w: 5, type: 'family', mood: 'pos', when: (c) => c.announced('delayApology', 10), text: ['At least they keep us updated about the delay.'] },
  // landing
  { w: 9, type: 'nervous', mood: 'pos', when: (c) => c.landing === 'smooth', text: ['Didn\'t even feel the touchdown. Butter!', 'Was that it? Butter! Applause from row {row}.'] },
  { w: 6, type: 'standard', mood: 'pos', when: (c) => c.landing === 'normal', text: ['Nice landing. Welcome to {dest}.'] },
  { w: 7, type: 'standard', mood: 'neu', when: (c) => c.landing === 'firm', text: ['Bit of a thud there, but we\'re down.', 'Firm one! Wide awake now.'] },
  { w: 10, type: 'nervous', mood: 'neg', when: (c) => c.landing === 'hard', text: ['That landing rattled my teeth. Is the plane okay?!'] },
  { w: 9, type: 'family', mood: 'neg', when: (c) => c.landing === 'hard', text: ['The baby woke up screaming at that landing.'] },
  // how the flight is going overall
  { w: 4, type: 'standard', mood: 'pos', when: (c) => c.mood >= 86 && c.phase !== 'BOARDING', text: ['Honestly, a really pleasant flight so far.', 'Top crew on this one.'] },
  { w: 5, type: 'standard', mood: 'neg', when: (c) => c.mood < 58, text: ['This crew could really do better.'] },
  { w: 5, type: 'family', mood: 'neg', when: (c) => c.cat('service') < 60, text: ['Service has been patchy today.'] },
  { w: 5, type: 'nervous', mood: 'neg', when: (c) => c.cat('comfort') < 60, text: ['This flight has been rough on my nerves.'] },
  { w: 5, type: 'business', mood: 'pos', when: (c) => c.phase === 'DEBOARDING' && Math.abs(c.arrDelay) <= CONFIG.delay.graceMin, text: ['Right on time — I\'ll make my meeting.'] },
  { w: 5, type: 'business', mood: 'neg', when: (c) => c.phase === 'DEBOARDING' && c.arrDelay > 15, text: ['Late again. Rebooking my meeting.'] },
];

// What passengers say about whatever is moving their own mood most. `neg` when they're unhappy and
// it's their biggest gripe, `pos` when they're happy and it's their biggest joy. A type-specific list
// replaces `any` for that type.
const MOOD_LINES = {
  hunger: { neg: { any: ['Nothing to eat in {seat} for {fedAgo}. My stomach is louder than the engines.', '{fedAgo} without a bite. I\'d trade {seat} for a sandwich.', 'Row {row} is starving back here. Anything coming?', 'Seat {seat}, {fedAgo} since anything to eat. Just saying.'], family: ['{fedAgo} since the kids in row {row} last ate. Is any food coming?', 'Row {row}: out of emergency snacks, out of patience.'], business: ['{fedAgo} without so much as a pretzel in {seat}. Skipped lunch for this, too.', 'Row {row}, running on airport coffee from {fedAgo} ago.'] } },
  served: { pos: { any: ['That really hit the spot.', 'Fed and watered in row {row}. Feeling human again.', 'Good food, good mood. Thanks, crew.'], family: ['Full tummies, happy kids, happy parents in row {row}.'], business: ['Decent coffee and a quiet tray table. Productive.'] } },
  trays: { neg: { any: ['Been sitting with my empty cup for {trayAgo} now…', 'Could someone take this tray? I can\'t move in {seat}.'], family: ['Juice boxes and crumbs everywhere in row {row}. Anyone collecting?'] } },
  restless: { neg: { any: ['Smooth as glass and still strapped into {seat}. My legs have gone numb.', 'I really need the loo, but the sign is still on.', 'Row {row} would like to stand up now, please.'], family: ['Two toddlers, one seatbelt sign, zero turbulence. Help.'], business: ['Can\'t even get my laptop down from the bin with the sign on.'] } },
  calm: { pos: { any: ['Sign\'s on. I feel safer buckled in.', 'Belt on, sign on — that\'s how I like it.'] } },
  cramped: { neg: { any: ['My knees are filing a formal complaint from {seat}.', '{elapsed} in {seat}. I can\'t feel my legs.', 'Need to stand up and stretch before row {row} seizes up.'] } },
  delay: {
    neg: { any: ['{d} minutes late and counting. My patience is going.', 'This delay is eating my whole evening.'], business: ['{d} minutes late. That meeting isn\'t happening.', 'Every minute of this delay is costing me.'] },
    pos: { any: ['Early! I\'ll take that.'] },
  },
  announce: { pos: { any: ['Nice to be kept in the loop.', 'The crew sound like they\'ve got everything under control.'] }, neg: { any: ['Nobody\'s said a word to us since we boarded.'] } },
  landing: { pos: { any: ['Still smiling about that landing.'] }, neg: { any: ['Still shaking after that landing.'], family: ['The baby\'s still crying after that landing.'] } },
  arrival: { pos: { any: ['Nearly in {dest} — I can\'t wait.', 'Almost there. {left} to go.'], family: ['"Are we there yet?" Finally, almost yes.'] } },
  weather: { pos: { any: ['Sunshine waiting in {dest}!'] }, neg: { any: ['Grim weather out there. Not helping my mood.'] } },
  heat: { neg: { any: ['It\'s boiling in here. When does the air-con kick in?', 'So stuffy at the gate. I\'m melting.'] } },
  tired: { neg: { any: ['So tired. Wake {seat} up in {dest}.', 'Night flights and I do not get along. {left} to go.'], family: ['The kids in row {row} are overtired and so am I.'] } },
  coffee: { neg: { any: ['Too early for anything without coffee.', 'Need a coffee before I can be a person.'], business: ['No coffee yet. Emails will have to wait.'] } },
  incident: { neg: { any: ['I\'m still rattled by what happened earlier.', 'After that, I won\'t relax for the rest of the flight.'] } },
  memory: { pos: { any: ['Honestly, this crew has been great all flight.', 'They\'ve really looked after us today.'] }, neg: { any: ['After everything today, I just want to get off.', 'This flight has tested my patience.'] } },
  fear: { neg: { any: ['Deep breaths. Planes are safe. Planes are safe.', 'Palms sweating already.'], nervous: ['Deep breaths. Planes are safe. Planes are safe.', 'Counting the minutes until we\'re up and level.', 'I always hate this part.'] } },
  turbulence: { neg: { any: ['Every bump makes my heart jump.', 'I hate this. I really hate this.'], business: ['Can\'t read a word in this.'] } },
};

function context(state, now) {
  const a = state.actual;
  const tl = timeline(state, now);
  const turb = state.turbulence.find((s) => s.status === 'active') || null;
  const { climbAt, descentAt } = beltAltitudeTimes(state);
  const airborne = !!a.off && !a.on;
  const above = (state.phase === 'CLIMB_CRUISE' && climbAt !== null && now >= climbAt) || (state.phase === 'DESCENT' && (descentAt === null || now < descentAt) && climbAt !== Infinity);
  const cruising = state.phase === 'CLIMB_CRUISE' && !!a.off && now >= a.off + tl.tocMs;
  const leadMs = (CONFIG.seatbelt.autoLeadMin + 3) * MIN;
  const turbSoon = turbulenceOutlook(state, now).some((s) => s.status === 'pending' && s.etaMs !== null && s.etaMs >= 0 && s.etaMs <= leadMs);
  const lastThrough = state.turbulence.filter((s) => s.status === 'done' && s.endedAt && now - s.endedAt <= 5 * MIN).at(-1);
  const beltLog = state.belt.log;
  const lastOn = [...beltLog].reverse().find((e) => e.on);
  const lastOff = [...beltLog].reverse().find((e) => !e.on);
  const calmSince = above && lastOn && climbAt ? Math.max(lastOn.at, climbAt) : null;
  const svc = state.service.active;
  const doneRounds = state.service.done.filter((d) => d.round !== 'clear');
  const lastServed = doneRounds.at(-1);
  const cats = categoryScores(state);
  const phaseAt = state.phaseLog.at(-1)?.at ?? now;
  const announced = (key, min) => !!state.announcements[key] && now - state.announcements[key] <= min * MIN;
  const f = liveFacts(state, now);
  const plan = seatingPlan(state);
  // Row the trolley has reached, for "trolley at row 12" lines.
  let trolleyRow = null;
  if (svc && !svc.paused) {
    const rows = plan.layout.rows;
    const p = Math.min(1, svc.elapsedSec / svc.durationSec);
    trolleyRow = rows[Math.min(rows.length - 1, Math.floor(p * rows.length * 0.5))]?.row ?? null;
  }
  return {
    now,
    phase: state.phase,
    beltOn: state.belt.on,
    turb,
    turbSoon,
    throughTurb: lastThrough ? (lastThrough.beltOffSec < CONFIG.turbulence.beltOffToleranceSec ? 'secure' : 'unsecured') : null,
    cruising,
    airborne,
    climbAt,
    descentAt,
    belowBeltAlt: (state.phase === 'DESCENT' && descentAt !== null && now >= descentAt) || (state.phase === 'LANDING' && !state.landing),
    calmBeltLong: state.belt.on && calmSince !== null && !autoBeltWanted(state, now) && now - calmSince >= CONFIG.seatbelt.calmCruiseGraceMin * MIN,
    beltOffRecently: !!lastOff && now - lastOff.at <= 5 * MIN,
    svc,
    serving: svc && !svc.paused ? svc : null,
    dirty: state.service.dirty,
    hungry: cruising && !svc && doneRounds.length === 0 && state.plan.rounds.length > 0 && now - a.off >= 60 * MIN,
    justServed: !!lastServed && now - lastServed.completedAt <= 10 * MIN,
    delay: f.delay,
    arrDelay: a.in ? Math.round((a.in - tl.in) / MIN) : f.delay,
    apologized: !!state.announcements.delayApology,
    inPhaseMin: (now - phaseAt) / MIN,
    untilPushMin: (tl.out - now) / MIN,
    welcomed: !!state.announcements.welcome,
    todAnnounced: !!state.announcements.topOfDescent,
    prepAnnounced: !!state.announcements.prepareLanding,
    announced,
    recent: (key, min) => state.incidents.some((i) => i.key === key && now - i.at <= min * MIN),
    landed: !!state.landing,
    landing: state.landing?.rating && state.landing.rating !== 'skip' ? state.landing.rating : null,
    mood: cabinMood(state, now)?.avg ?? overallScore(satisfactionByType(cats, state.pax)),
    cat: (k) => cats[k]?.score ?? 100,
    vars: { ...f, trolleyRow: trolleyRow !== null ? String(trolleyRow) : null },
  };
}

/** Replace {placeholders}; null if one has no value (the line is then skipped). */
function fill(text, vars) {
  let missing = false;
  const out = text.replace(/\{(\w+)\}/g, (_, k) => {
    const v = vars[k];
    if (v === null || v === undefined || v === '' || v === false) missing = true;
    return v ?? '';
  });
  return missing ? null : out;
}

const pickOne = (arr, rng) => (Array.isArray(arr) ? arr[Math.floor(rng() * arr.length)] : arr);

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Thoughts for the ticker: reactions to what's happening first, then the cast's own storylines and
 * lines about this particular flight, with everyday chatter only as filler.
 * `salt` varies the pick from one pass of the ticker to the next; lines in `avoid` (recently shown)
 * go to the back of the queue.
 * @returns {{ type: string, seat: string, name: string|null, mood: 'pos'|'neg'|'neu', text: string }[]}
 */
export function cabinThoughts(state, now, { count = 6, salt = 0, avoid = null } = {}) {
  if (!state?.started || state.phase === 'COMPLETE') return [];
  const rng = makeRng((state.seed ^ hashString(`${state.phase}:${salt}`)) >>> 0);
  const c = context(state, now);
  const key = phaseKey(state);
  const plan = seatingPlan(state);
  const cast = flightCast(state);
  const present = Object.keys(CONFIG.passengers.types).filter((t) => (state.pax.mix[t] || 0) > 0);
  const seen = new Set();
  const spoke = new Set();
  const out = [];
  const recent = avoid instanceof Set ? avoid : new Set(avoid || []);
  const cm = cabinMood(state, now);
  const moodOf = (seat) => {
    const k = plan.bySeat.get(seat);
    return cm && k !== undefined ? cm.pax[k] : CONFIG.mood.base;
  };

  /** Someone of `type` to say a line; complaints go to the unhappiest, praise to the happiest. */
  const speakerFor = (type, tone = 'neu') => {
    const ofType = type === 'any' ? cast : cast.filter((m) => m.type === type);
    const fresh = ofType.filter((m) => !spoke.has(m.id));
    let pool = fresh.length ? fresh : ofType;
    if (pool.length && tone !== 'neu' && pool.length > 2) {
      const sorted = [...pool].sort((x, y) => moodOf(x.seat) - moodOf(y.seat));
      const third = Math.max(1, Math.ceil(sorted.length / 3));
      pool = tone === 'neg' ? sorted.slice(0, third) : sorted.slice(-third);
    }
    const choice = pool.length ? pool[Math.floor(rng() * pool.length)] : null;
    // A complaint from someone happier than most of their kind (or praise from someone glummer)
    // rings false: hand it to an unhappy (or happy) passenger of that type instead.
    if (choice && tone !== 'neu' && cm && type !== 'any') {
      const typical = cm.byType[type];
      const wrong = typical !== null && (tone === 'neg' ? moodOf(choice.seat) > typical : moodOf(choice.seat) < typical);
      if (wrong) {
        const others = plan.occ.filter((o) => o.type === type && !spoke.has(o.id)).sort((x, y) => moodOf(x.id) - moodOf(y.id));
        const quarter = Math.max(1, Math.ceil(others.length / 4));
        const end = tone === 'neg' ? others.slice(0, quarter) : others.slice(-quarter);
        const o = end[Math.floor(rng() * end.length)];
        if (o) return { id: o.id, seat: o.id, row: parseInt(o.id, 10), name: null, type };
      }
    }
    if (choice) return choice;
    const t = type === 'any' ? present[Math.floor(rng() * present.length)] : type;
    let id = seatFor(plan, t, rng);
    if (tone !== 'neu') {
      for (let i = 0; i < 8; i++) {
        const alt = seatFor(plan, t, rng);
        if (tone === 'neg' ? moodOf(alt) < moodOf(id) : moodOf(alt) > moodOf(id)) id = alt;
      }
    }
    return { id, seat: id, row: parseInt(id, 10), name: null, type: t };
  };
  const otherSeat = (speaker) => {
    for (let i = 0; i < 6; i++) {
      const o = plan.occ[Math.floor(rng() * plan.occ.length)];
      if (o && o.id !== speaker.seat) return o.id;
    }
    return null;
  };
  const tryAdd = (speaker, mood, raw, own = null) => {
    if (out.length >= count || !speaker) return false;
    const vars = {
      ...c.vars,
      ...own,
      seat: speaker.seat,
      row: String(speaker.row ?? ''),
      other: otherSeat(speaker),
      film: `${pickOne(FILM_A, rng)} ${pickOne(FILM_B, rng)}`,
      snack: pickOne(SNACKS, rng),
    };
    const text = fill(raw, vars);
    if (!text || seen.has(text)) return false;
    seen.add(text);
    spoke.add(speaker.id);
    out.push({ type: speaker.type, seat: speaker.seat, name: speaker.name || null, mood, text, face: cm ? moodFace(moodOf(speaker.seat)) : null });
    return true;
  };

  // 1. Reactions to what is happening now.
  const reactions = REACTIONS.filter((r) => (r.type === 'any' || present.includes(r.type)) && r.when(c))
    .map((r) => ({ ...r, score: r.w + rng() * 3 - (recent.has(r.text[0]) ? 2 : 0) }))
    .sort((x, y) => y.score - x.score);
  let nReact = 0;
  for (const r of reactions) {
    if (nReact >= Math.ceil(count / 2)) break;
    // A standing situation (a good mood, a delay) cools down once all its wordings were shown recently.
    if (r.w < 8 && r.text.every((v) => recent.has(v) || [...recent].some((x) => x && fill(v, c.vars) === x))) continue;
    const variants = shuffle([...r.text], rng).sort((x, y) => recent.has(x) - recent.has(y));
    for (const v of variants) {
      if (tryAdd(speakerFor(r.type, r.mood), r.mood, v)) {
        nReact++;
        break;
      }
    }
  }

  // 2. The cast's storylines, this flight's facts and cabin life, taken in turn so none crowds out
  //    the others; within each, recently shown lines go last.
  const stories = [];
  for (const m of cast) {
    const lines = purposeById(m.purpose)?.lines?.[key] || [];
    for (const text of lines) stories.push({ speaker: () => m, text });
  }
  const facts = [];
  for (const l of FACT_LINES) {
    if (!l.k.includes(key) || (l.type !== 'any' && !present.includes(l.type)) || !l.when(c.vars, c)) continue;
    for (const text of l.text) facts.push({ speaker: () => speakerFor(l.type), text });
  }
  const life = [];
  for (const l of LIFE) {
    if (!l.k.includes(key) || (l.calm && c.turb) || (l.type !== 'any' && !present.includes(l.type))) continue;
    for (const text of l.text) life.push({ speaker: () => speakerFor(l.type), text });
  }
  // Passengers voicing whatever moves their own mood most (cast first, then whoever feels strongest).
  const moods = [];
  if (cm) {
    const seats = new Set(cast.map((m) => m.seat));
    const extremes = plan.occ.map((o, k) => ({ id: o.id, m: cm.pax[k] })).sort((x, y) => x.m - y.m);
    for (const e of [...extremes.slice(0, 4), ...extremes.slice(-3)]) seats.add(e.id);
    for (const seat of seats) {
      const pm = passengerMood(state, now, seat);
      if (!pm) continue;
      const tone = pm.mood < 70 ? 'neg' : pm.mood >= 80 ? 'pos' : null;
      if (!tone) continue;
      const d = pm.drivers.find((x) => (tone === 'neg' ? x.value <= -2 : x.value >= 2));
      const lines = d && MOOD_LINES[d.key]?.[tone];
      if (!lines) continue;
      const member = cast.find((m) => m.seat === seat);
      const who = member || { id: seat, seat, row: parseInt(seat, 10), name: null, type: pm.type };
      const ago = (at) => fmtDuration(Math.max(MIN, now - at));
      const own = { fedAgo: ago(pm.lastServed ?? state.actual.boarding), trayAgo: pm.lastServed ? ago(pm.lastServed) : null };
      for (const text of lines[pm.type] || lines.any) moods.push({ speaker: () => who, text, tone, weight: Math.abs(d.value), own, member: !!member });
    }
  }
  const rank = (list) => list.map((x) => ({ ...x, score: rng() + (x.weight ? Math.min(1, x.weight / 10) + (x.member ? 0.5 : 0) : 0) - (recent.has(x.text) ? 2 : 0) })).sort((a, b) => b.score - a.score);
  const queues = { story: rank(stories), fact: rank(facts), life: rank(life), mood: rank(moods) };
  const turns = ['mood', 'story', 'fact', 'story', 'mood', 'life', 'fact', 'story', 'fact', 'life'];
  for (let i = 0, idle = 0; out.length < count && idle < turns.length; i++) {
    const q = queues[turns[i % turns.length]];
    let added = false;
    while (q.length && !added) {
      const x = q.shift();
      const who = x.speaker();
      if (x.own && spoke.has(who.id)) continue; // one personal gripe or joy per passenger per batch
      added = tryAdd(who, x.tone || 'neu', x.text, x.own);
    }
    idle = added ? 0 : idle + 1;
  }

  // 3. Filler.
  if (out.length < count) {
    const pool = AMBIENT[key] || {};
    const lines = Object.entries(pool).flatMap(([t, arr]) => arr.filter((txt) => !(c.turb && CALM_ONLY.has(txt))).map((txt) => ({ t, txt })));
    for (const { t, txt } of shuffle(lines, rng)) {
      if (t !== 'any' && !present.includes(t)) continue;
      tryAdd(speakerFor(t), 'neu', txt);
    }
  }
  return out;
}

/** Changes whenever the cabin situation does, so the ticker can refresh straight away. */
export function thoughtsKey(state) {
  if (!state?.started) return '';
  const s = state.service.active;
  return [
    state.phase,
    state.landing?.rating || '',
    state.turbulence.findIndex((t) => t.status === 'active'),
    state.belt.on ? 1 : 0,
    s ? `${s.item}${s.paused ? '-paused' : ''}` : '',
    state.incidents.length,
    Object.values(state.announcements).filter(Boolean).length,
  ].join('|');
}

export const THOUGHT_ICONS = { business: '💼', nervous: '😰', family: '👪', standard: '🙂' };
