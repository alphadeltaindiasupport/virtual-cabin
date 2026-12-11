// The flight's cast: a dozen or so named passengers, each in a real seat on this aircraft and each
// travelling for a reason that suits the route (a ski trip to somewhere cold, a wine tour to a wine
// country, going home, a first flight…). Each reason has its own little storyline, phase by phase,
// so every flight's thoughts follow different people. Purposes used on recent flights are avoided.
import { makeRng } from './rng.js';
import { seatingPlan } from './seating.js';
import { flightFacts } from './facts.js';

const NAMES = [
  'Priya', 'Mateo', 'Aisha', 'Lukas', 'Mei', 'Kwame', 'Sofia', 'Arjun', 'Ingrid', 'Tomás', 'Yuki', 'Amara', 'Oliver', 'Leila', 'Ravi',
  'Chloé', 'Dmitri', 'Fatima', 'Henrik', 'Isabela', 'Jonas', 'Keiko', 'Liam', 'Nadia', 'Omar', 'Paloma', 'Quentin', 'Rosa', 'Sanjay', 'Tariq',
  'Uma', 'Viktor', 'Wen', 'Ximena', 'Yusuf', 'Zara', 'Ana', 'Bram', 'Carmen', 'Diego', 'Elif', 'Femi', 'Greta', 'Hiro', 'Ines', 'Jamal',
  'Kirsten', 'Lorenzo', 'Maya', 'Nikolai', 'Olga', 'Pedro', 'Rania', 'Stefan', 'Thandi', 'Ugo', 'Valentina', 'Wiremu', 'Xavier', 'Yara',
  'Zeynep', 'Alex', 'Bea', 'Callum', 'Dana', 'Emeka', 'Freya', 'Gabriel', 'Hana', 'Ivan', 'Jun', 'Kai', 'Lea', 'Malik', 'Noor', 'Oskar',
  'Pia', 'Rafael', 'Saoirse', 'Theo', 'Ula', 'Vera', 'Wyatt', 'Yasmin', 'Zoltan', 'Ama', 'Ben', 'Camille', 'Dev', 'Esme', 'Felix', 'Gita',
  'Hugo', 'Ilse', 'Joaquín', 'Kalani', 'Lars', 'Mariam', 'Nils', 'Ophelia', 'Pablo', 'Rin', 'Sami', 'Tess', 'Vikram', 'Wanjiru', 'Yosef',
  'Aiko', 'Bilal', 'Cora', 'Darius', 'Eva', 'Farah', 'Gus', 'Helga', 'Ishaan', 'Jade', 'Kofi', 'Lucía', 'Marek', 'Nia', 'Orla', 'Piotr',
  'Rohan', 'Selin', 'Tobias', 'Ayşe', 'Bao', 'Cyrus', 'Dalia', 'Erik', 'Fern', 'Goran', 'Hamid', 'Iris', 'Jakob', 'Kemal', 'Luz', 'Mo',
];

/**
 * Lines per phase key: BOARD, TAXI, AIR (climb & cruise), DESC (descent & approach), ARR (landed, deboarding).
 * Placeholders come from facts.js; a line whose placeholder has no value is skipped.
 * `good`/`bad` are the passenger's verdict in the flight report.
 */
export const PURPOSES = [
  // ------------------------------------------------------------------ business travellers
  {
    id: 'pitch', type: 'business', label: 'pitching to investors in {dest}',
    lines: {
      BOARD: ['Investor pitch in {dest} tomorrow. Slide 14 still isn\'t right.', 'Pitch deck open before the doors even close.'],
      TAXI: ['Rehearsing my opening line under my breath. Again.'],
      AIR: ['Rewrote the pitch ending somewhere around {passed}.', '{left} to perfect this deck. Plenty. Probably.', 'If the Wi-Fi holds, the final deck goes out before {dest}.'],
      DESC: ['Pitch in a few hours. Coffee at {destCode}, then go.'],
      ARR: ['Investors at nine. Taxi first, nerves later.'],
    },
    good: 'Arrived on time with the pitch polished on board. Exactly what I needed.',
    bad: 'The flight nearly cost me my investor meeting.',
  },
  {
    id: 'keynote', type: 'business', label: 'giving a conference keynote in {dest}',
    lines: {
      BOARD: ['Keynote in {dest}. Fifteen minutes, forty slides. Realistic.', 'Badge, clicker, adapter. Adapter? Adapter.'],
      AIR: ['Practising my talk to the seat-back screen. Tough crowd.', 'My keynote is about efficiency. This flight is a live case study.'],
      DESC: ['Conference opens in {dest} tonight. Hope the hotel has an iron.'],
      ARR: ['Straight to the conference centre.'],
    },
    good: 'Smooth flight, got through my keynote twice. Ready for the stage.',
    bad: 'I needed rest before my keynote. I didn\'t get it on this flight.',
  },
  {
    id: 'deal', type: 'business', label: 'signing a contract in {dest}',
    lines: {
      BOARD: ['Contract gets signed in {dest} tomorrow, if all goes to plan.', 'Told the client I\'d be there for lunch. Don\'t make me a liar, {flight}.'],
      AIR: ['Reading the contract one more time. Clause 9 still bugs me.', 'Negotiating with myself over the last biscuit. Lost.'],
      DESC: ['Client dinner in {dest} tonight. I need to look less like I\'ve flown {dur}.'],
      ARR: ['Deal day. Let\'s go.'],
    },
    good: 'On time and calm — the client never knew I\'d just flown in.',
    bad: 'Turned up to the signing frazzled. Not the flight\'s finest hour.',
  },
  {
    id: 'audit', type: 'business', label: 'auditing a factory near {dest}',
    lines: {
      BOARD: ['Factory audit near {dest}. Steel-toe boots are in the hold. Hopefully.'],
      AIR: ['Auditing a factory tomorrow; auditing this cabin service today.', 'A spreadsheet with 4,000 rows and {left} to go. Fair fight.'],
      DESC: ['Hire car, motorway, factory. Glamorous life.'],
      ARR: ['Right. Hard hat on, metaphorically.'],
    },
    good: 'Efficient crew. I\'d pass this flight in an audit.',
    bad: 'If I audited this flight, it would fail.',
  },
  {
    id: 'commuter', type: 'business', label: 'on the weekly {originCode}–{destCode} commute',
    lines: {
      BOARD: ['Same flight every week. I could do the safety demo myself.', 'Fourth time on an {ac} this month. I know every rattle.'],
      TAXI: ['Ah, the {originCode} taxiway tour. Hello, old friend.'],
      AIR: ['Frequent-flyer tip: ask for the {meal} early.', '{distKm} km, same as last week. I should get a medal.'],
      DESC: ['Home by dinner, if the queue at {destCode} behaves.'],
      ARR: ['See you next week, {flight}.'],
    },
    good: 'As routine as my weekly flight should be. Well done.',
    bad: 'I fly this route every week. This was one of the worst.',
  },
  {
    id: 'consultant', type: 'business', label: 'flying out to a client in {dest}',
    lines: {
      BOARD: ['Billable hours start at the gate.', 'Client workshop in {dest}. Sticky notes packed.'],
      AIR: ['Billing hours at {ft}. My client is paying for this view.', 'Turning 90 slides into 12. That\'s consulting.'],
      DESC: ['Workshop tomorrow at eight in {dest}. Sleep is a rumour.'],
      ARR: ['Expense report: started.'],
    },
    good: 'Productive flight. Got a full day\'s work done.',
    bad: 'Couldn\'t get anything done on this flight.',
  },
  {
    id: 'tradefair', type: 'business', label: 'exhibiting at a trade fair in {dest}',
    lines: {
      BOARD: ['Two suitcases of product samples in the hold. Please arrive.'],
      AIR: ['Rehearsing the elevator pitch for the trade fair stand.', 'Counting brochures in my head. 500. Should be enough.'],
      DESC: ['Stand build starts the moment we land.'],
      ARR: ['Now, where did they put my samples?'],
    },
    good: 'Good flight — I\'ll arrive at the trade fair fresh.',
    bad: 'Arriving at the trade fair exhausted and late.',
  },
  {
    id: 'remote', type: 'business', label: 'working remotely from {dest} for a month',
    when: (f) => f.airMin >= 90,
    lines: {
      BOARD: ['A month of working from {dest}. Laptop, charger, sunglasses.'],
      AIR: ['Inbox zero at {ft}. Personal best.', 'Video call muted, cabin noise ignored, deadline met.'],
      DESC: ['Next video call from {dest}. Background: fabulous.'],
      ARR: ['New office, new time zone. Same inbox.'],
    },
    good: 'Wi-Fi, quiet cabin, good service. My kind of office.',
    bad: 'Worst office I\'ve worked from all year.',
  },
  // ------------------------------------------------------------------ families
  {
    id: 'grandparents', type: 'family', label: 'taking the kids to see their grandparents',
    lines: {
      BOARD: ['Grandma has been counting the days. So have the kids — loudly.', 'Yes, Grandma really lives in {dest}. Yes, it\'s that far.'],
      TAXI: ['Everyone wave at the other planes!'],
      AIR: ['Drawing a picture for Grandpa. It\'s a plane. Obviously.', '"Is Grandma\'s house under us yet?" Not yet, love. {left} to go.'],
      DESC: ['Grandparents are already at arrivals. They sent a photo.'],
      ARR: ['Grandma is going to cry at arrivals. So am I.'],
    },
    good: 'The kids were happy all the way to Grandma\'s. Thank you, crew!',
    bad: 'Two cranky kids and a rough trip. Grandma noticed.',
  },
  {
    id: 'beach', type: 'family', label: 'on a beach holiday in {dest}',
    when: (f) => f.beach,
    lines: {
      BOARD: ['Sun cream: packed. Kids: packed. Sanity: optional.', '{destTemp}°C in {dest}! Swimming pool, here we come.'],
      AIR: ['Countdown to the pool: {left}.', 'The kids have already chosen tonight\'s ice cream flavours.'],
      DESC: ['Is that the sea? Kids, I think that\'s the sea!'],
      ARR: ['Holiday mode: ON.'],
    },
    good: 'Holiday started the moment we boarded. Lovely crew.',
    bad: 'Not the relaxing start to our holiday we\'d hoped for.',
  },
  {
    id: 'ski', type: 'family', label: 'on a family ski trip',
    when: (f) => f.ski,
    lines: {
      BOARD: ['Ski boots in the hand luggage, because they\'re precious.', 'Snow forecast near {dest}. The kids are vibrating.'],
      AIR: ['Practising snowplough turns in my head.', 'Explaining to the kids why we can\'t ski on clouds.'],
      DESC: ['Look for snow on the mountains, everyone!'],
      ARR: ['Hats on, it\'s {destTemp}°C out there.'],
    },
    good: 'Great flight — the ski holiday started early.',
    bad: 'Rough start to the ski trip. The kids are grumpy.',
  },
  {
    id: 'wedding', type: 'family', label: 'travelling to a family wedding in {dest}',
    lines: {
      BOARD: ['Wedding outfits in the overhead bin. Nobody touch them.', 'Cousin\'s wedding in {dest}. The kids are ring bearers. Help.'],
      AIR: ['Practising the speech while the little one naps.', 'If the suit creases, I\'m blaming turbulence.'],
      DESC: ['Wedding in two days and the shoes are in the hold. Fingers crossed.'],
      ARR: ['Wedding weekend starts now!'],
    },
    good: 'We\'ll make the wedding in good spirits. Thanks, crew!',
    bad: 'Arriving at the wedding frazzled thanks to this flight.',
  },
  {
    id: 'moving', type: 'family', label: 'moving the family to {dest}',
    lines: {
      BOARD: ['One-way tickets. Our whole life is in six suitcases.', 'Goodbye, {origin}. Hello, new home.'],
      AIR: ['The kids are asking if their new school has a pool.', 'Watching the map. Our new life is {left} away.'],
      DESC: ['First proper look at our new city!'],
      ARR: ['Welcome home, everyone. Our new home.'],
    },
    good: 'A gentle start to our new life. Thank you.',
    bad: 'Moving countries is stressful enough without a flight like that.',
  },
  {
    id: 'firstflightkids', type: 'family', label: 'on the kids\' very first flight',
    lines: {
      BOARD: ['The twins\' first flight. Both want the window.', 'The kids have named the plane already. It\'s called Gerald.'],
      TAXI: ['"Are we flying yet?" Not yet. "Now?" Not yet.'],
      AIR: ['My little one asked if the clouds are soft.', 'First-flight verdict from the back seat: "better than the car".'],
      DESC: ['"My ears feel funny!" Swallow, sweetheart.'],
      ARR: ['The kids clapped at touchdown. Proud parent moment.'],
    },
    good: 'The kids\' first flight was magical. They want to be pilots now.',
    bad: 'The kids\' first flight scared them. Not a great memory.',
  },
  {
    id: 'themepark', type: 'family', label: 'heading for a theme park trip',
    when: (f) => f.airMin >= 60,
    lines: {
      BOARD: ['Theme park in {dest}. The kids have a ride list. It\'s laminated.'],
      AIR: ['"Is this flight a ride?" Kind of, sweetie.', 'Negotiating how many rollercoasters is too many. The answer is none.'],
      DESC: ['Kids, the theme park is closed until tomorrow. Yes, really.'],
      ARR: ['Operation Theme Park: phase one complete.'],
    },
    good: 'Smooth flight — the kids saved their energy for the rides.',
    bad: 'The kids were overtired before the holiday even began.',
  },
  {
    id: 'reunion', type: 'family', label: 'going to a big family reunion',
    lines: {
      BOARD: ['Family reunion in {dest}. Forty relatives, one barbecue.'],
      AIR: ['Making a family tree with the kids. It has many branches.'],
      DESC: ['Auntie says she\'s already at the airport. Of course she is.'],
      ARR: ['Brace for hugs.'],
    },
    good: 'We arrive ready for forty relatives. Lovely flight.',
    bad: 'Arrived late to the reunion. Auntie will never let it go.',
  },
  // ------------------------------------------------------------------ nervous flyers
  {
    id: 'firstflight', type: 'nervous', label: 'on a first flight ever',
    lines: {
      BOARD: ['First flight ever. Is it normal that the wings are bendy?', 'Took a photo of the safety card. For later.'],
      TAXI: ['Why are we going so slowly? Why are we going so fast?'],
      AIR: ['{ft} up. I\'m {ft} up. Don\'t think about it.', 'The crew keep smiling. That\'s a good sign, right?'],
      DESC: ['Descending. The worst part. Or the best part. Unclear.'],
      ARR: ['I did it! First flight — done!'],
    },
    good: 'My first ever flight, and the crew made it easy. I\'d fly again!',
    bad: 'My first flight ever, and honestly it frightened me.',
  },
  {
    id: 'comeback', type: 'nervous', label: 'flying for the first time in twelve years',
    lines: {
      BOARD: ['First flight in twelve years. Breathing exercise number three.', 'My therapist said to name the fear. Hello, {ac}.'],
      AIR: ['Only {left} left. Totally fine. Absolutely fine.', 'The turbulence app says smooth. The app had better be right.'],
      DESC: ['Almost there. Twelve years of dread for {dur} in the air.'],
      ARR: ['That wasn\'t so bad. Don\'t tell my therapist I said that.'],
    },
    good: 'After twelve years of avoiding planes, that was genuinely okay.',
    bad: 'Twelve years without flying, and this reminded me why.',
  },
  {
    id: 'surprise', type: 'nervous', label: 'flying to {dest} to surprise their partner',
    lines: {
      BOARD: ['Flying to {dest} to surprise my partner. They have no idea!', 'I hate flying, but I love my partner. Love wins. Barely.'],
      AIR: ['Rehearsing the surprise. Flowers at the door? Too much?', 'Partner just texted "miss you". If only you knew.'],
      DESC: ['They think I\'m at home on the sofa. Ha!'],
      ARR: ['Now to sneak across {dest} to their front door…'],
    },
    good: 'Arrived calm and in time for the surprise. Thank you!',
    bad: 'Arrived too shaken to enjoy the surprise.',
  },
  {
    id: 'funeral', type: 'nervous', label: 'travelling to a funeral',
    lines: {
      BOARD: ['Not the trip I wanted to take. Just get me there, please.'],
      AIR: ['Looking through old photos. A quiet flight is all I need.', 'The crew were kind when I boarded. That matters today.'],
      DESC: ['Family are waiting in {dest}.'],
      ARR: ['Thank you for getting me here.'],
    },
    good: 'A hard day, but the crew made the journey gentle. Thank you.',
    bad: 'A hard day made harder by this flight.',
  },
  {
    id: 'thesis', type: 'nervous', label: 'defending a PhD thesis in {dest}',
    lines: {
      BOARD: ['PhD defence in {dest} on Friday. The flight is the easy part.'],
      AIR: ['Re-reading chapter four for the fortieth time.', 'If the examiners ask about methodology, I\'ll talk about this turbulence.'],
      DESC: ['Five years of research, {dur} of flying, one exam.'],
      ARR: ['Dr. Almost has landed.'],
    },
    good: 'A calm flight before a big exam. Much appreciated.',
    bad: 'I needed calm before my thesis defence. Didn\'t get it.',
  },
  {
    id: 'interview', type: 'nervous', label: 'flying to a job interview in {dest}',
    lines: {
      BOARD: ['Job interview in {dest} on Monday. Wearing the lucky socks.'],
      AIR: ['"Where do you see yourself in five years?" In seat {seat}, apparently.', 'Reading up on the company. They seem nice. Please hire me.'],
      DESC: ['New job, new city — {dest} looks good from up here.'],
      ARR: ['Wish me luck, {dest}.'],
    },
    good: 'I arrive calm and ready for my interview. Thank you!',
    bad: 'This flight did nothing for my interview nerves.',
  },
  // ------------------------------------------------------------------ everyone else
  {
    id: 'honeymoon', type: 'standard', label: 'on honeymoon',
    lines: {
      BOARD: ['Just married! There\'s still confetti in my hair.', 'Honeymoon in {dest}. The crew congratulated us at the door!'],
      AIR: ['Honeymoon plan: eat everything in {dest}.', 'Married life, day two: sharing an armrest. Compromise.'],
      DESC: ['Married life, chapter one: {dest}.'],
      ARR: ['Honeymoon officially starts NOW.'],
    },
    good: 'The perfect start to our honeymoon. Thank you!',
    bad: 'Not how we imagined starting our honeymoon.',
  },
  {
    id: 'backpacker', type: 'standard', label: 'backpacking, no fixed plan',
    lines: {
      BOARD: ['Everything I own is in a 40-litre backpack.', '{dest}: no plan, no hostel booked, no problem.'],
      AIR: ['Learning {lang} from an app. "{hello}" — nailed it.', 'Planning a route with a paper map. Retro.'],
      DESC: ['Hostel hunting starts in {left}.'],
      ARR: ['{hello}, {dest}! Where\'s the cheapest coffee?'],
    },
    good: 'Great flight to start the adventure!',
    bad: 'Rough start to the trip. The backpack survived better than I did.',
  },
  {
    id: 'football', type: 'standard', label: 'travelling to an away match',
    lines: {
      BOARD: ['Away match in {dest}! Scarf\'s in the carry-on.'],
      TAXI: ['If we win this weekend, I\'m buying the crew a drink.'],
      AIR: ['Predicting 2–1 to us. Don\'t jinx it.', 'Half the plane is wearing our colours. Love it.'],
      DESC: ['The stadium\'s somewhere down there!'],
      ARR: ['Matchday mode. Let\'s go!'],
    },
    good: 'Smooth flight to the match. Now we just need a win.',
    bad: 'Flight was worse than our defence.',
  },
  {
    id: 'gig', type: 'standard', label: 'going to a concert in {dest}',
    lines: {
      BOARD: ['Gig in {dest} tomorrow night. Front row or bust.'],
      AIR: ['Listening to the setlist on repeat. Preparing my vocal cords.'],
      DESC: ['Concert in {dest} tomorrow. Already hoarse from singing along.'],
      ARR: ['{dest}, are you ready to rock?'],
    },
    good: 'Good flight! Saving my voice for the concert.',
    bad: 'Arrived for the gig wrung out.',
  },
  {
    id: 'goinghome', type: 'standard', label: 'going home to {dest}',
    lines: {
      BOARD: ['Going home to {dest} after six months away.'],
      AIR: ['Mum is making my favourite dinner. {left} to go.', 'Home in {left}. Haven\'t seen my dog in six months.'],
      DESC: ['There it is — home!'],
      ARR: ['Home. Finally. {hello}, {dest}!'],
    },
    good: 'Got me home safe and sound. Thank you!',
    bad: 'Glad to be home — not glad about that flight.',
  },
  {
    id: 'student', type: 'standard', label: 'starting a semester abroad',
    when: (f) => f.intl,
    lines: {
      BOARD: ['Semester abroad in {destCountry}! Language app streak: 41 days.'],
      AIR: ['Practising my {lang}: "{hello}!" The person next to me nodded.', 'Reading the student handbook. Rule 1: find good coffee.'],
      DESC: ['First glimpse of my new home, {destCountry}.'],
      ARR: ['Student life in {destCountry} starts now.'],
    },
    good: 'Great first impression of {destCountry}. Thank you!',
    bad: 'Not the welcome to {destCountry} I hoped for.',
  },
  {
    id: 'avgeek', type: 'standard', label: 'an aviation enthusiast logging every flight',
    lines: {
      BOARD: ['Tail number {reg}. Logged.', 'An {ac}! Window seat, camera ready.'],
      TAXI: ['Runway {depRwy} today. Lovely.', 'Listen to those engines spool up. Music.'],
      AIR: ['Next waypoint: {next}. I have the navlog app open, obviously.', 'Levelled off at {fl}. Textbook.', 'Outside air temperature about {oat}°C. Perfect day for it.', '{wind}-knot {windKind}wind. You can see it on the ground speed.'],
      DESC: ['Expecting runway {arrRwy} at {destCode}. Called it.', 'Spoilers twitching. We\'re on the way down.'],
      ARR: ['Rating that landing for my logbook. Hmm…'],
    },
    good: 'Logged it: a textbook flight on the {ac}.',
    bad: 'Logged it — but I won\'t be bragging about this one.',
  },
  {
    id: 'foodie', type: 'standard', label: 'on a food tour of {dest}',
    lines: {
      BOARD: ['Food tour of {dest}: nine restaurants in three days.'],
      AIR: ['Rating the {meal} 6/10 so I save room for {dest}.', 'Compiling a list of {dest} dishes. Page two.'],
      DESC: ['Dinner reservation in {dest} at eight. Don\'t be late, captain.'],
      ARR: ['First stop: the nearest bakery.'],
    },
    good: 'Even the onboard {meal} was decent. Great flight!',
    bad: 'The flight left a bad taste.',
  },
  {
    id: 'wine', type: 'standard', label: 'on a wine tour in {destCountry}',
    when: (f) => f.wine,
    lines: {
      BOARD: ['Wine tour around {dest}. Purely educational, of course.'],
      AIR: ['Studying tasting notes. "Hints of… airline coffee."', 'Empty suitcase on the way out. Not on the way back.'],
      DESC: ['Vineyards somewhere down there. I can sense them.'],
      ARR: ['{hello}, wine country!'],
    },
    good: 'A smooth flight to wine country. Cheers to the crew!',
    bad: 'I\'ll need a glass of wine after that flight.',
  },
  {
    id: 'hiker', type: 'standard', label: 'heading off on a hiking trip',
    lines: {
      BOARD: ['Wearing my hiking boots because they wouldn\'t fit in the bag.'],
      AIR: ['Plotting tomorrow\'s trail on the offline map.', 'Stretching my calves in the aisle. Trail starts soon.'],
      DESC: ['Can you see mountains? I think I see mountains.'],
      ARR: ['Boots are already laced. Let\'s walk.'],
    },
    good: 'Smooth flight — legs fresh for the trail!',
    bad: 'Stiff, tired and grumpy before the hike even starts.',
  },
  {
    id: 'retiree', type: 'standard', label: 'on a first trip since retiring',
    lines: {
      BOARD: ['First trip since I retired. No laptop. Bliss.'],
      AIR: ['Forty years of business trips, and I finally get to look out of the window.', 'Crossword at {ft}. Seven across: "airborne". Fitting.'],
      DESC: ['{dest} at last. We\'ve talked about this trip for years.'],
      ARR: ['Retirement suits me.'],
    },
    good: 'Unhurried and pleasant — retirement travel at its best.',
    bad: 'I retired to avoid stress. This flight didn\'t help.',
  },
  {
    id: 'photographer', type: 'standard', label: 'a photographer chasing the light',
    lines: {
      BOARD: ['Window seat for the photos. Clouds, please cooperate.'],
      AIR: ['Golden light on the wing. Took 200 photos of it.', 'Shooting the clouds at {ft}. Gallery wall material.'],
      DESC: ['Approach photos coming up. Lens cleaned.'],
      ARR: ['Memory card full. Worth it.'],
    },
    good: 'Gorgeous flight. Got some great shots out of the window.',
    bad: 'My photos came out shakier than the flight.',
  },
  {
    id: 'marathon', type: 'standard', label: 'running a marathon in {dest}',
    lines: {
      BOARD: ['Marathon in {dest} on Sunday. Hydrating like a professional.'],
      AIR: ['Walking the aisle to keep the legs loose. Lap three.', 'Carb loading with the {meal}. That\'s science.'],
      DESC: ['42 km on Sunday. Today: one jet bridge.'],
      ARR: ['Legs feel fine. Mostly.'],
    },
    good: 'Arrived fresh for race day. Thank you!',
    bad: 'Not ideal marathon prep, that flight.',
  },
  {
    id: 'novelist', type: 'standard', label: 'writing a novel on the way',
    lines: {
      BOARD: ['Writing my novel. Chapter three is set on a plane. Research!'],
      AIR: ['Seat {seat} is now a character in my book.', '1,200 words over the {ocean}. Productive.', 'Plot twist idea: the waypoint {next} is a secret code.'],
      DESC: ['Final chapter idea: landing in {dest} at dusk.'],
      ARR: ['Word count up, flight down. Good day.'],
    },
    good: 'Wrote a whole chapter on board. Wonderful flight.',
    bad: 'This flight will appear in my novel. As the villain.',
  },
  {
    id: 'musician', type: 'standard', label: 'touring with a guitar in the overhead bin',
    lines: {
      BOARD: ['My guitar is in the overhead bin and I\'m watching it like a hawk.'],
      AIR: ['Writing a song about {passed}. Rhymes with nothing.', 'Humming tonight\'s setlist. The kid in front is humming along.'],
      DESC: ['Soundcheck in {dest} at six.'],
      ARR: ['Guitar survived! Gig\'s on.'],
    },
    good: 'Guitar and I arrived in tune. Thanks, crew!',
    bad: 'Arrived out of tune after that one.',
  },
  {
    id: 'volunteer', type: 'standard', label: 'starting three months of volunteering',
    when: (f) => f.intl,
    lines: {
      BOARD: ['Three months volunteering in {destCountry}. Nervous and excited.'],
      AIR: ['Practising "{hello}" for my first day.', 'Reading about the project in {dest}. Can\'t wait to start.'],
      DESC: ['There\'s my home for the next three months.'],
      ARR: ['{hello}, {destCountry}! Let\'s get to work.'],
    },
    good: 'Kind crew and a smooth flight. A great start to my trip.',
    bad: 'Rocky start to three months away from home.',
  },
  {
    id: 'reunionfriends', type: 'standard', label: 'meeting old university friends',
    lines: {
      BOARD: ['Ten-year uni reunion in {dest}. Hope everyone has aged worse than me.'],
      AIR: ['Group chat is going wild. Everyone else has landed already.', 'Rehearsing my "what I\'ve been up to" speech.'],
      DESC: ['The group chat has moved to the bar at arrivals.'],
      ARR: ['The gang\'s all here. Well, almost.'],
    },
    good: 'Smooth flight to the reunion. Thanks!',
    bad: 'Late to the reunion. The group chat is merciless.',
  },
];

const PURPOSE_BY_ID = new Map(PURPOSES.map((p) => [p.id, p]));
export const purposeById = (id) => PURPOSE_BY_ID.get(id);

const cache = new Map();

/**
 * The cast for a flight, in real occupied seats.
 * @returns {{ id: string, seat: string, row: number, name: string, type: string, purpose: string, label: string }[]}
 */
export function flightCast(state) {
  const key = `${state.id}|${state.seed}|${JSON.stringify(state.pax)}|${(state.castAvoid || []).join(',')}`;
  if (cache.has(key)) return cache.get(key);
  const plan = seatingPlan(state);
  const facts = flightFacts(state);
  const rng = makeRng((state.seed ^ 0xca57ca57) >>> 0);
  const avoid = new Set(state.castAvoid || []);
  const present = Object.keys(state.pax.mix).filter((t) => plan.occ.some((o) => o.type === t));
  const size = Math.max(8, Math.min(16, Math.round(state.pax.total / 12)));

  // How many of each type: at least one per type aboard, the rest by share of the cabin.
  const want = Object.fromEntries(present.map((t) => [t, 1]));
  let left = size - present.length;
  while (left > 0 && present.length) {
    const r = rng() * plan.occ.length;
    let acc = 0;
    for (const t of present) {
      acc += plan.occ.filter((o) => o.type === t).length;
      if (r < acc) {
        want[t]++;
        break;
      }
    }
    left--;
  }

  const usedSeats = new Set();
  const usedNames = new Set();
  const usedPurposes = new Set();
  const cast = [];
  for (const type of present) {
    const eligible = PURPOSES.filter((p) => p.type === type && (!p.when || p.when(facts)));
    const ranked = eligible.map((p) => ({ p, score: rng() + (avoid.has(p.id) ? -1.5 : 0) })).sort((a, b) => b.score - a.score);
    const seats = plan.occ.filter((o) => o.type === type);
    for (let k = 0; k < want[type] && ranked.length; k++) {
      const purpose = ranked.find((r) => !usedPurposes.has(r.p.id))?.p;
      if (!purpose) break;
      usedPurposes.add(purpose.id);
      let seat = null;
      for (let tries = 0; tries < 20 && !seat; tries++) {
        const o = seats[Math.floor(rng() * seats.length)];
        if (o && !usedSeats.has(o.id)) seat = o;
      }
      if (!seat) break;
      usedSeats.add(seat.id);
      let name;
      do name = NAMES[Math.floor(rng() * NAMES.length)];
      while (usedNames.has(name) && usedNames.size < NAMES.length);
      usedNames.add(name);
      const s = plan.layout.seats[seat.seat];
      cast.push({ id: `${seat.id}-${purpose.id}`, seat: seat.id, row: s.row, name, type, purpose: purpose.id, label: purpose.label });
    }
  }
  cache.set(key, cast);
  if (cache.size > 4) cache.delete(cache.keys().next().value);
  return cast;
}

const TYPE_NAMES = { business: 'Business traveller', nervous: 'Nervous flyer', family: 'Travelling with family', standard: 'Passenger' };

/** One line about whoever sits in `seatId`: a cast member's name and story, or just their type. */
export function seatStory(state, seatId) {
  const plan = seatingPlan(state);
  const k = plan.bySeat.get(seatId);
  if (k === undefined) return `Seat ${seatId} · empty`;
  const member = flightCast(state).find((m) => m.seat === seatId);
  if (!member) return `Seat ${seatId} · ${TYPE_NAMES[plan.occ[k].type] || 'Passenger'}`;
  const facts = flightFacts(state);
  const story = member.label.replace(/\{(\w+)\}/g, (_, key) => facts[key] ?? '');
  return `${member.name}, ${seatId} — ${story}`;
}
