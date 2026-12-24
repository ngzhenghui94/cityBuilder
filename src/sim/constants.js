// Shared data contract. Every module imports from here. Pure data + math: no three.js, no DOM.
// Key names and exports are frozen (other modules depend on them); numeric balance values may be tuned.

export const SIZE = 96; // map is SIZE x SIZE tiles
export const OLD_SIZE = 64; // maps before the land grew: their saves still open, and their terrain is the core of today's
export const N = SIZE * SIZE;
export const idx = (x, y) => y * SIZE + x;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE;

// Tile (x, y) -> world-space centre [wx, wz]. 1 tile = 1 world unit, Y is up, ground at y = 0.
export const tileCenter = (x, y) => [x + 0.5 - SIZE / 2, y + 0.5 - SIZE / 2];

export const TERRAIN = { GRASS: 0, WATER: 1, FOREST: 2 };
// HIGHWAY: the state highway placed with the terrain. No tool builds or removes it; roads connect to it.
// RAIL: train track. STATION: a train station; the track runs through it.
// RUBBLE: what a disaster leaves of anything but a zone. WATERTOWER supplies water; TOWER is the watchtower.
export const KIND = {
  NONE: 0, ROAD: 1, RES: 2, COM: 3, IND: 4, COAL: 5, WIND: 6, PARK: 7, TOWER: 8, HIGHWAY: 9, RAIL: 10, STATION: 11, SCHOOL: 12, CLINIC: 13,
  RUBBLE: 14, POLICE: 15, FIRE: 16, PUMP: 17, WATERTOWER: 18, SOLAR: 19, NUCLEAR: 20, UNIVERSITY: 21, STADIUM: 22, SEAPORT: 23, AIRPORT: 24,
  MAYOR: 25, STATUE: 26, WHEEL: 27,
};
export const KIND_COUNT = Object.keys(KIND).length;
export const ZONES = [KIND.RES, KIND.COM, KIND.IND];
export const isZone = (kind) => kind === KIND.RES || kind === KIND.COM || kind === KIND.IND;
export const MAX_LEVEL = 3; // zone development: 0 = empty zoned lot, 1..3 = built
// world.density: the highest level a zone tile may reach. 0 = dense (no limit), so saves without it keep growing.
export const DENSITY = { DENSE: 0, LIGHT: 1, MEDIUM: 2 };

// Big buildings cover size x size tiles. Every tile has the building's kind and its part number in `level`:
// part 0 is the north-west corner, counting east and then south.
export const FOOTPRINT = {
  [KIND.SOLAR]: 2, [KIND.NUCLEAR]: 3, [KIND.UNIVERSITY]: 2, [KIND.STADIUM]: 3, [KIND.SEAPORT]: 3, [KIND.AIRPORT]: 4, [KIND.MAYOR]: 2, [KIND.WHEEL]: 2,
};
export const sizeOf = (kind) => FOOTPRINT[kind] || 1;
/** Tiles covered when the pointer is on (x, y), in part order. Some may be off the map. */
export function footprint(kind, x, y) {
  const s = sizeOf(kind), o = (s - 1) >> 1;
  return Array.from({ length: s * s }, (_, p) => ({ x: x - o + (p % s), y: y - o + ((p / s) | 0) }));
}
/** Part 0 of the building that covers tile i. */
export function anchorOf({ kind, level }, i) {
  const s = sizeOf(kind[i]);
  return s === 1 ? i : i - (level[i] % s) - ((level[i] / s) | 0) * SIZE;
}
// Road tiles keep flags in `level`: AVENUE = four lanes; RAILX = a railway crosses here, running north-south if NS.
// Station tiles: level NS = the track runs north-south, else east-west.
export const ROADF = { AVENUE: 1, RAILX: 2, NS: 4 };
export const MAX_ROAD_LEVEL = 7;

// Funding scales what a department costs and how far its buildings reach (roads: how much traffic they carry).
export const DEPARTMENTS = [
  { id: 'police', name: 'Police' },
  { id: 'fire', name: 'Fire service' },
  { id: 'health', name: 'Health' },
  { id: 'education', name: 'Education' },
  { id: 'roads', name: 'Roads' },
];
export const FUNDING = { min: 50, max: 120, step: 10, normal: 100 }; // percent
/** Buildings that serve tiles around them. bit: their flag in world.services. reach: Manhattan tiles at normal funding. */
export const SERVICE = {
  [KIND.SCHOOL]: { bit: 1, reach: 5, dept: 'education' },
  [KIND.CLINIC]: { bit: 2, reach: 5, dept: 'health' },
  [KIND.POLICE]: { bit: 4, reach: 9, dept: 'police' },
  [KIND.FIRE]: { bit: 8, reach: 9, dept: 'fire' },
};
export const reachOf = (world, kind) => Math.round((SERVICE[kind].reach * world.funding[SERVICE[kind].dept]) / 100);
/** Buildings that stay closed without power and a road. Pumps need only power; everything else works anywhere. */
export const CIVIC = new Set([...Object.keys(SERVICE).map(Number), KIND.UNIVERSITY, KIND.STADIUM, KIND.SEAPORT, KIND.AIRPORT]);
export const SERVICE_COLORS = ['#cb6752', '#367ebd', '#278865', '#9162bc']; // neither, school, clinic, both

// drag: how a left-drag paints. 'line' = L-shaped path, 'winding' = wandering path, 'rect' = filled rectangle, 'single' = one tile,
// 'route' = click stops one after another (transit lines; built through transport.js, not applyTool).
// group: toolbar section. Keys are matched case-insensitively; tools without one are picked from the toolbar.
// density: zone tools only. rank: how many MILESTONES the city must have reached. once: only one may stand.
// shore: must touch water. plant: grows trees on bare grass instead of building.
export const TOOLS = [
  { id: 'road', label: 'Road', kind: KIND.ROAD, cost: 15, key: '1', drag: 'line', group: 'Transport', tip: 'Two-lane street. Connects zones. Bridges over water cost 5x.' },
  { id: 'winding', label: 'Winding road', kind: KIND.ROAD, cost: 15, key: 'J', drag: 'winding', group: 'Transport', tip: 'Drag to draw a street that curves its way there. Same road, fewer square blocks.' },
  { id: 'avenue', label: 'Avenue', kind: KIND.ROAD, grade: ROADF.AVENUE, cost: 45, key: '2', drag: 'line', group: 'Transport', tip: 'Four lanes: carries three times the traffic of a road. Drag over roads to upgrade them.' },
  { id: 'rail', label: 'Rail', kind: KIND.RAIL, cost: 35, key: '3', drag: 'line', group: 'Transport', tip: 'Double train track. Crosses roads between junctions with a level crossing.' },
  { id: 'station', label: 'Station', kind: KIND.STATION, cost: 1500, key: '4', drag: 'single', group: 'Transport', tip: 'Train station on a straight track. People within 5 tiles take the train.' },
  { id: 'bus', label: 'Bus line', kind: null, mode: 'bus', cost: 400, key: '5', drag: 'route', group: 'Transport', tip: 'Click road tiles to place stops, then Enter. People within 3 tiles of a stop ride the bus.' },
  { id: 'train', label: 'Train line', kind: null, mode: 'train', cost: 2500, key: '6', drag: 'route', group: 'Transport', tip: 'Click stations in order, then Enter. Fast and roomy, but trains are expensive.' },
  { id: 'resLow', label: 'Light homes', kind: KIND.RES, density: DENSITY.LIGHT, cost: 20, drag: 'rect', group: 'Zones', tip: 'Cottages only. Quiet streets raise their land value, and they never need water.' },
  { id: 'resMid', label: 'Medium homes', kind: KIND.RES, density: DENSITY.MEDIUM, cost: 30, drag: 'rect', group: 'Zones', tip: 'Cottages and townhouses. Townhouses need water.' },
  { id: 'res', label: 'Dense homes', kind: KIND.RES, density: DENSITY.DENSE, cost: 40, key: '7', drag: 'rect', group: 'Zones', tip: 'Grows up to apartment blocks where there is water and good land.' },
  { id: 'comLow', label: 'Light shops', kind: KIND.COM, density: DENSITY.LIGHT, cost: 25, drag: 'rect', group: 'Zones', tip: 'Small stores only. They never need water.' },
  { id: 'comMid', label: 'Medium shops', kind: KIND.COM, density: DENSITY.MEDIUM, cost: 38, drag: 'rect', group: 'Zones', tip: 'Stores and mid-rise offices. Offices need water.' },
  { id: 'com', label: 'Dense shops', kind: KIND.COM, density: DENSITY.DENSE, cost: 50, key: '8', drag: 'rect', group: 'Zones', tip: 'Grows up to office towers where there is water and good land. Needs customers.' },
  { id: 'indLow', label: 'Light industry', kind: KIND.IND, density: DENSITY.LIGHT, cost: 30, drag: 'rect', group: 'Zones', tip: 'Sheds and workshops. Pollutes the least.' },
  { id: 'indMid', label: 'Medium industry', kind: KIND.IND, density: DENSITY.MEDIUM, cost: 45, drag: 'rect', group: 'Zones', tip: 'Sheds and factories. Factories need water.' },
  { id: 'ind', label: 'Dense industry', kind: KIND.IND, density: DENSITY.DENSE, cost: 60, key: '9', drag: 'rect', group: 'Zones', tip: 'Grows up to big plants. Lots of jobs, but pollutes. Its trucks drive to the highway.' },
  { id: 'wind', label: 'Wind', kind: KIND.WIND, cost: 500, key: '0', drag: 'single', group: 'Utilities', tip: 'Adds 25 clean power. Gold squares mark sites beside roads.' },
  { id: 'solar', label: 'Solar Farm', kind: KIND.SOLAR, cost: 1800, drag: 'single', group: 'Utilities', tip: 'Adds 80 clean power on 2 × 2 tiles.' },
  { id: 'coal', label: 'Coal Plant', kind: KIND.COAL, cost: 3000, key: 'C', drag: 'single', group: 'Utilities', tip: 'Adds 300 power and pollution. Pick a gold square away from homes.' },
  { id: 'nuclear', label: 'Nuclear Plant', kind: KIND.NUCLEAR, cost: 15000, rank: 4, drag: 'single', group: 'Utilities', tip: 'Adds 1,500 clean power on 3 × 3 tiles. Melts down if a disaster destroys it.' },
  { id: 'watertower', label: 'Water Tower', kind: KIND.WATERTOWER, cost: 250, drag: 'single', group: 'Utilities', tip: 'Adds 120 water anywhere. Mains run under roads and buildings.' },
  { id: 'pump', label: 'Water Pump', kind: KIND.PUMP, cost: 800, key: 'N', shore: true, drag: 'single', group: 'Utilities', tip: 'Adds 500 water. Needs power and must touch a river or lake.' },
  { id: 'police', label: 'Police', kind: KIND.POLICE, cost: 1000, key: 'O', drag: 'single', group: 'Services', tip: 'Cuts crime within 9 tiles. Needs power and a road within 2 tiles.' },
  { id: 'fire', label: 'Fire Station', kind: KIND.FIRE, cost: 900, key: 'I', drag: 'single', group: 'Services', tip: 'Prevents and puts out fires within 9 tiles. Needs power and a road within 2 tiles.' },
  { id: 'clinic', label: 'Clinic', kind: KIND.CLINIC, cost: 1200, key: 'H', drag: 'single', group: 'Services', tip: 'Adds up to 12 happiness as more residents live within 5 tiles. Needs power and a road within 2 tiles.' },
  { id: 'school', label: 'School', kind: KIND.SCHOOL, cost: 900, key: 'U', drag: 'single', group: 'Services', tip: 'Adds 25 land value within 5 tiles. Needs power and a road within 2 tiles.' },
  { id: 'university', label: 'University', kind: KIND.UNIVERSITY, cost: 5000, rank: 3, drag: 'single', group: 'Services', tip: 'Skilled workers: jobs pay 10% more tax and industry pollutes 25% less. One is enough. 2 × 2 tiles.' },
  { id: 'tower', label: 'Watchtower', kind: KIND.TOWER, cost: 400, key: 'T', drag: 'single', group: 'Services', tip: 'Guards shoot zombies and giant crabs within 4 tiles.' },
  { id: 'park', label: 'Park', kind: KIND.PARK, cost: 150, key: 'P', drag: 'single', group: 'Landmarks', tip: 'Raises land value and happiness. Gold squares mark sites beside homes.' },
  { id: 'trees', label: 'Trees', kind: null, plant: true, cost: 10, drag: 'rect', group: 'Landmarks', tip: 'Plants woodland on bare grass. Raises nearby land value a little.' },
  { id: 'stadium', label: 'Stadium', kind: KIND.STADIUM, cost: 6000, rank: 3, drag: 'single', group: 'Landmarks', tip: 'Cities over 3,500 residents need one to keep growing. Adds 4 happiness. 3 × 3 tiles.' },
  { id: 'seaport', label: 'Seaport', kind: KIND.SEAPORT, cost: 8000, rank: 3, shore: true, drag: 'single', group: 'Landmarks', tip: 'Industry over 1,100 jobs needs one to keep growing. Must touch water. 3 × 3 tiles.' },
  { id: 'airport', label: 'Airport', kind: KIND.AIRPORT, cost: 12000, rank: 4, drag: 'single', group: 'Landmarks', tip: 'Shops over 800 jobs need one to keep growing. Noisy: keep it away from homes. 4 × 4 tiles.' },
  { id: 'mayor', label: 'Mayor’s House', kind: KIND.MAYOR, cost: 0, rank: 3, once: true, drag: 'single', group: 'Landmarks', tip: 'A gift for reaching Town. Raises land value around it. 2 × 2 tiles.' },
  { id: 'statue', label: 'Statue', kind: KIND.STATUE, cost: 0, rank: 4, once: true, drag: 'single', group: 'Landmarks', tip: 'A gift for reaching City. Raises land value around it.' },
  { id: 'wheel', label: 'Grand Wheel', kind: KIND.WHEEL, cost: 0, rank: 5, once: true, drag: 'single', group: 'Landmarks', tip: 'A gift for reaching Metropolis. Raises land value around it. 2 × 2 tiles.' },
  { id: 'bulldoze', label: 'Bulldoze', kind: KIND.NONE, cost: 5, key: 'B', drag: 'rect', group: 'Bulldoze', tip: 'Remove anything except the state highway.' },
];
export const TOOL_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

export const ECON = {
  startMoney: 7500,
  bridgeMult: 5, // road on water
  forestClearCost: 5, // extra cost when building on a forest tile
  defaultTax: 9, // percent
  minTax: 0,
  maxTax: 20,
  roadReach: 2, // a zone needs a road within this Manhattan distance
  power: { [KIND.COAL]: 300, [KIND.WIND]: 25, [KIND.SOLAR]: 80, [KIND.NUCLEAR]: 1500 }, // supply per plant
  water: { [KIND.PUMP]: 500, [KIND.WATERTOWER]: 120 }, // supply per site; pumps also need power
  // per day. A coal plant plus a water tower must stay near what a ~200-person town pays in tax, or a first plant
  // locks new players in debt: at 12 and 1.5 the coal-first opening was broke for 237 days, at 11 and 1 for 13.
  upkeep: {
    [KIND.ROAD]: 0.05, [KIND.COAL]: 11, [KIND.WIND]: 2, [KIND.PARK]: 1.5, [KIND.TOWER]: 3, [KIND.RAIL]: 0.08, [KIND.STATION]: 4, [KIND.SCHOOL]: 4, [KIND.CLINIC]: 6,
    [KIND.POLICE]: 8, [KIND.FIRE]: 7, [KIND.PUMP]: 4, [KIND.WATERTOWER]: 1, [KIND.SOLAR]: 4, [KIND.NUCLEAR]: 60, [KIND.UNIVERSITY]: 18,
    [KIND.STADIUM]: 20, [KIND.SEAPORT]: 15, [KIND.AIRPORT]: 30,
  }, // per building, not per tile
  avenueUpkeep: 0.1, // extra per avenue tile
  // Road wear: each road tile costs this per trip a day, times how full it is (capped at 2x capacity), so
  // jammed streets cost far more than quiet ones and big car-bound cities cannot outgrow their budget for free.
  // 0.002 left the economy bots' unmanaged sprawl broke for a year or more; 0.001 barely dented late-game cash.
  wear: 0.0015,
  wearLoadCap: 2,
  // index = level (0..MAX_LEVEL)
  housing: [0, 4, 10, 24], // residents per RES tile
  jobs: { [KIND.COM]: [0, 3, 8, 18], [KIND.IND]: [0, 4, 10, 22] },
  powerUse: [0, 1, 6, 20], // per zone tile
  waterUse: [0, 0, 3, 8], // cottages, corner shops and sheds have wells
};

// Past this size a zone type stops growing until its landmark stands with power and a road.
export const NEEDS = {
  r: { over: 3500, unit: 'residents', kind: KIND.STADIUM },
  c: { over: 800, unit: 'shop jobs', kind: KIND.AIRPORT },
  i: { over: 1100, unit: 'industry jobs', kind: KIND.SEAPORT },
};

export const LOAN = { amount: 5000, days: 1080, daily: 5.5, max: 4 }; // three years, about 19% interest in all

// One row of world.history per month, in this order. The oldest months drop off after `months`.
export const HISTORY = { keys: ['population', 'jobs', 'money', 'net', 'happiness', 'crime', 'pollution', 'commute', 'land'], months: 240 };

// Commuting and public transport (see transport.js). Times are minutes; volumes are commuters per day.
export const WORK_RATIO = 0.55; // workers per resident
export const TRAFFIC = {
  carMin: 0.5, // minutes to drive one road tile at free flow
  cap: [560, 1700], // commuters per day a road / an avenue tile carries before it slows down
  jam: 1, // delay = 1 + jam * (volume / cap)^3, so a road at capacity takes twice as long
  maxDelay: 4,
  park: 5, // minutes to find parking and walk, at each end of a car trip
  trucks: [0, 3, 6, 10], // freight trucks per industry tile per day, by level, driven to the highway
  errands: 1.35, // shopping and other trips on top of the commute
};
export const MODES = {
  bus: { price: 300, cap: 40, perTile: 0.65, dwell: 0.6, walk: 3, upkeep: 3.5, fare: 0.25, maxVehicles: 20 },
  train: { price: 2000, cap: 220, perTile: 0.18, dwell: 1, walk: 5, upkeep: 24, fare: 0.45, maxVehicles: 12 },
};
export const TRANSIT = {
  peak: 150, // minutes of rush hour: vehicles must carry the commuters within it
  walkMin: 1.2, // minutes per tile walked to a stop
  pull: 9, // minutes: how sharply riders prefer the faster of car and transit
  carFree: 0.1, // share of commuters who ride whenever transit is there, however slow
  maxLines: 16,
  maxStops: 24,
  // line colours, picked in turn
  colors: ['#e2a63b', '#3f7fc0', '#c8553d', '#4e9a5a', '#8f6fc0', '#2fa3a8', '#d9774b', '#5b6b8a'],
};

export const MILESTONES = [
  { pop: 50, name: 'Hamlet', bonus: 1000 },
  { pop: 250, name: 'Village', bonus: 2500 },
  { pop: 1000, name: 'Town', bonus: 5000 },
  { pop: 3000, name: 'City', bonus: 10000 },
  { pop: 8000, name: 'Metropolis', bonus: 20000 },
];

// Zombie outbreak scenario (see zombies.js). A zombie walks one tile per day.
export const ZOMBIE = {
  waves: [6, 12, 20], // zombies per wave, plus one per `perPop` residents
  perPop: 120,
  firstWave: 4, // days from the alarm to the first wave
  waveGap: 30, // days between waves
  walk: 24, // days a wave needs to reach the first building, however far the map's edge is
  range: 4, // watchtower reach in tiles (straight line)
  shots: 2, // zombies each watchtower drops per day
  bite: 0.3, // daily chance a zombie inside a building knocks it down a level
  turn: 0.35, // chance a bitten home adds a zombie
  max: 150,
  reward: 5000, // paid when the last wave is cleared
};

// Fires and disasters (see disasters.js). The storm walks one tile per day.
export const DISASTER = {
  maxFires: 80,
  burnDays: 20, // a fire nobody puts out destroys its tile after this long: time to build a station or a firebreak
  quietDays: 360, // no accidental fires or random disasters this soon after a start or a disaster
  population: 1000, // random disasters spare smaller places: one quake could cut a hamlet's only road for good
  crabHealth: 24, // each watchtower in range takes one off per day
  crabReward: 2500, // only for a crab that came by itself
};

export const DAYS_PER_MONTH = 30;
export const MONTHS_PER_YEAR = 12;
export const SAVE_KEY = 'citybuilder.save.v1';
export const CITY_NAMES = ['Copperford', 'Fernhaven', 'Bellwater', 'Mallow Bay', 'Juniper Bend', 'Alder Quay', 'Saltmarsh', 'Wrenfield', 'Harrow Point', 'Lantern Hill'];

/**
 * The whole game state. Plain data so it can be saved, tested in Node, and read by the renderer.
 * Per-tile arrays are indexed with idx(x, y).
 *
 * @typedef {Object} World
 * @property {number} seed
 * @property {number} rng          PRNG state (mulberry32) so ticks are deterministic and survive save/load
 * @property {number} rev          bumped on every tile change; the renderer resyncs when it changes
 * @property {Uint8Array} terrain  TERRAIN.*
 * @property {Uint8Array} kind     KIND.*
 * @property {string} name         city name
 * @property {Uint8Array} level    zone level 0..MAX_LEVEL; road flags; part number of a big building; else 0
 * @property {Uint8Array} density  DENSITY.* the tile was zoned at, 0 elsewhere
 * @property {Uint8Array} variant  random 0..255 per tile, fixed at creation, for visual variety
 * @property {Uint8Array} powered  0/1, recomputed each tick and after each build
 * @property {Uint16Array} powerGrid  network id by tile, 0 if disconnected from all plants
 * @property {Uint32Array} powerSpare  unused supply by network id
 * @property {Uint8Array} services  active coverage, the bits of SERVICE
 * @property {number} schoolResidents  residents covered, like clinicResidents, policeResidents and fireResidents
 * @property {number} clinicResidents
 * @property {number} policeResidents
 * @property {number} fireResidents
 * @property {Uint8Array} watered  0/1: mains water reaches the tile
 * @property {Uint16Array} waterGrid  like powerGrid, for water
 * @property {Uint32Array} waterSpare  like powerSpare, for water
 * @property {number} waterSupply
 * @property {number} waterDemand
 * @property {number} dry          built zone tiles above level 1 without water
 * @property {Uint8Array} crime    0..255
 * @property {number} crimeRate    0..255, average over residents; smog and land are the same for pollution and land value
 * @property {number} smog
 * @property {number} land
 * @property {Uint8Array} operating  by KIND: how many stand with power and road access
 * @property {{r:boolean,c:boolean,i:boolean}} capped  zone type waiting for its landmark (NEEDS)
 * @property {Uint8Array} roadAccess 0/1, recomputed each tick and after each build
 * @property {Uint8Array} pollution 0..255
 * @property {Uint8Array} landValue 0..255
 * @property {number} money
 * @property {number} day          days elapsed since start (1 tick = 1 day)
 * @property {number} population
 * @property {number} jobs
 * @property {{r:number,c:number,i:number}} demand  each -1..1
 * @property {{r:number,c:number,i:number}} taxes  percent, ECON.minTax..ECON.maxTax
 * @property {{r:number,c:number,i:number}} taxBase  derived: what a 100% tax would raise per day
 * @property {Object<string,number>} funding  percent by department id
 * @property {Object<string,number>} upkeep  derived $/day at normal funding, by department id, plus `general` for everything else
 * @property {number[]} loans      days left on each loan
 * @property {number[][]} history  monthly rows, see HISTORY
 * @property {{i:number,left:number}[]} fires  burning tiles and the days until each is lost
 * @property {?{id:'tornado'|'crab',x:number,y:number,left:number,tx:number,ty:number,health:number,lost:number,prize:number}} storm
 *                                 the moving disaster: position, days left, tile it heads for, buildings lost so far,
 *                                 dollars for beating it
 * @property {{random:boolean,safe:number}} disasters  whether they strike by chance, and the first day they may
 * @property {number} happiness    0..100
 * @property {number} powerSupply
 * @property {number} powerDemand
 * @property {number} income       last day's income
 * @property {number} expenses     last day's expenses
 * @property {number} milestone    count of MILESTONES already reached
 * @property {number[]} [targets]  town wish targets once play starts; zero means paid
 * @property {boolean} linked      a road joins the highway to a zone: trade boosts demand
 * @property {?{wave:number,next:number,id:number}} horde  outbreak in progress: waves sent, day of the next, next zombie id
 * @property {{id:number,x:number,y:number}[]} zombies
 * @property {Line[]} lines        bus and train lines (saved); derived fields are refreshed by transport.js
 * @property {number} nextLine     id for the next line
 * @property {Uint16Array} traffic derived: commuters + trucks per day on each road tile
 * @property {Uint8Array} cover    derived: 1 = within walking distance of a bus stop, 2 = of a train station
 * @property {{commute:number,cars:number,riders:number,stranded:number,trucks:number,jam:number,fares:number,upkeep:number,wear:number}} transport
 *                                 derived daily figures: average commute in minutes, car commuters, transit riders,
 *                                 workers who cannot reach a job, freight trucks, share of roads over capacity, transit $/day,
 *                                 road wear $/day
 */

/**
 * @typedef {Object} Line
 * @property {number} id
 * @property {'bus'|'train'} mode
 * @property {number[]} stops     tile indices, visited in order and then back to the first
 * @property {number} vehicles
 * @property {number} color       index into TRANSIT.colors
 * derived: path (tile indices of the whole loop), ok, length, loop (minutes), wait, capacity, demand, riders, fares, upkeep
 */
