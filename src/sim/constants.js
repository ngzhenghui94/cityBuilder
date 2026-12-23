// Shared data contract. Every module imports from here. Pure data + math: no three.js, no DOM.
// Key names and exports are frozen (other modules depend on them); numeric balance values may be tuned.

export const SIZE = 64; // map is SIZE x SIZE tiles
export const N = SIZE * SIZE;
export const idx = (x, y) => y * SIZE + x;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE;

// Tile (x, y) -> world-space centre [wx, wz]. 1 tile = 1 world unit, Y is up, ground at y = 0.
export const tileCenter = (x, y) => [x + 0.5 - SIZE / 2, y + 0.5 - SIZE / 2];

export const TERRAIN = { GRASS: 0, WATER: 1, FOREST: 2 };
// HIGHWAY: the state highway placed with the terrain. No tool builds or removes it; roads connect to it.
// RAIL: train track. STATION: a train station; the track runs through it.
export const KIND = { NONE: 0, ROAD: 1, RES: 2, COM: 3, IND: 4, COAL: 5, WIND: 6, PARK: 7, TOWER: 8, HIGHWAY: 9, RAIL: 10, STATION: 11, SCHOOL: 12, CLINIC: 13 };
export const KIND_COUNT = Object.keys(KIND).length;
export const ZONES = [KIND.RES, KIND.COM, KIND.IND];
export const isZone = (kind) => kind === KIND.RES || kind === KIND.COM || kind === KIND.IND;
export const MAX_LEVEL = 3; // zone development: 0 = empty zoned lot, 1..3 = built
// Road tiles keep flags in `level`: AVENUE = four lanes; RAILX = a railway crosses here, running north-south if NS.
// Station tiles: level NS = the track runs north-south, else east-west.
export const ROADF = { AVENUE: 1, RAILX: 2, NS: 4 };
export const MAX_ROAD_LEVEL = 7;
export const SERVICE_REACH = 5;
export const SERVICE_COLORS = ['#cb6752', '#367ebd', '#278865', '#9162bc']; // neither, school, clinic, both

// drag: how a left-drag paints. 'line' = L-shaped path, 'rect' = filled rectangle, 'single' = one tile,
// 'route' = click stops one after another (transit lines; built through transport.js, not applyTool).
// group: toolbar section. Keys are matched case-insensitively.
export const TOOLS = [
  { id: 'road', label: 'Road', kind: KIND.ROAD, cost: 15, key: '1', drag: 'line', group: 'Transport', tip: 'Two-lane street. Connects zones. Bridges over water cost 5x.' },
  { id: 'avenue', label: 'Avenue', kind: KIND.ROAD, grade: ROADF.AVENUE, cost: 45, key: '2', drag: 'line', group: 'Transport', tip: 'Four lanes: carries three times the traffic of a road. Drag over roads to upgrade them.' },
  { id: 'rail', label: 'Rail', kind: KIND.RAIL, cost: 35, key: '3', drag: 'line', group: 'Transport', tip: 'Double train track. Crosses roads between junctions with a level crossing.' },
  { id: 'station', label: 'Station', kind: KIND.STATION, cost: 1500, key: '4', drag: 'single', group: 'Transport', tip: 'Train station on a straight track. People within 5 tiles take the train.' },
  { id: 'bus', label: 'Bus line', kind: null, mode: 'bus', cost: 400, key: '5', drag: 'route', group: 'Transport', tip: 'Click road tiles to place stops, then Enter. People within 3 tiles of a stop ride the bus.' },
  { id: 'train', label: 'Train line', kind: null, mode: 'train', cost: 2500, key: '6', drag: 'route', group: 'Transport', tip: 'Click stations in order, then Enter. Fast and roomy, but trains are expensive.' },
  { id: 'res', label: 'Homes', kind: KIND.RES, cost: 40, key: '7', drag: 'rect', group: 'Zones', tip: 'Residential zone. People move in when there are jobs.' },
  { id: 'com', label: 'Shops', kind: KIND.COM, cost: 50, key: '8', drag: 'rect', group: 'Zones', tip: 'Commercial zone. Needs customers nearby.' },
  { id: 'ind', label: 'Industry', kind: KIND.IND, cost: 60, key: '9', drag: 'rect', group: 'Zones', tip: 'Industrial zone. Lots of jobs, but pollutes. Its trucks drive to the highway.' },
  { id: 'wind', label: 'Wind', kind: KIND.WIND, cost: 500, key: '0', drag: 'single', group: 'Services', tip: 'Adds 25 clean power. Gold squares mark sites beside roads.' },
  { id: 'coal', label: 'Coal Plant', kind: KIND.COAL, cost: 3000, key: 'C', drag: 'single', group: 'Services', tip: 'Adds 300 power and pollution. Pick a gold square away from homes.' },
  { id: 'park', label: 'Park', kind: KIND.PARK, cost: 150, key: 'P', drag: 'single', group: 'Services', tip: 'Raises land value and happiness. Gold squares mark sites beside homes.' },
  { id: 'school', label: 'School', kind: KIND.SCHOOL, cost: 900, key: 'U', drag: 'single', group: 'Services', tip: `Adds 25 land value within ${SERVICE_REACH} tiles. Needs power and a road within 2 tiles.` },
  { id: 'clinic', label: 'Clinic', kind: KIND.CLINIC, cost: 1200, key: 'H', drag: 'single', group: 'Services', tip: `Adds up to 12 happiness based on residents within ${SERVICE_REACH} tiles. Needs power and a road within 2 tiles.` },
  { id: 'tower', label: 'Watchtower', kind: KIND.TOWER, cost: 400, key: 'T', drag: 'single', group: 'Services', tip: 'Guards shoot zombies within 4 tiles.' },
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
  power: { [KIND.COAL]: 300, [KIND.WIND]: 25 }, // supply per plant
  // per day. Coal at 25 cost more than a ~250-person town pays in tax, so a first plant locked new players in debt.
  upkeep: { [KIND.ROAD]: 0.05, [KIND.COAL]: 12, [KIND.WIND]: 2, [KIND.PARK]: 1.5, [KIND.TOWER]: 3, [KIND.RAIL]: 0.08, [KIND.STATION]: 4, [KIND.SCHOOL]: 4, [KIND.CLINIC]: 6 },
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
};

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
  range: 4, // watchtower reach in tiles (straight line)
  shots: 2, // zombies each watchtower drops per day
  bite: 0.3, // daily chance a zombie inside a building knocks it down a level
  turn: 0.35, // chance a bitten home adds a zombie
  max: 150,
  reward: 5000, // paid when the last wave is cleared
};

export const DAYS_PER_MONTH = 30;
export const MONTHS_PER_YEAR = 12;
export const SAVE_KEY = 'citybuilder.save.v1';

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
 * @property {Uint8Array} level    zone level 0..MAX_LEVEL (0 for non-zones)
 * @property {Uint8Array} variant  random 0..255 per tile, fixed at creation, for visual variety
 * @property {Uint8Array} powered  0/1, recomputed each tick and after each build
 * @property {Uint16Array} powerGrid  network id by tile, 0 if disconnected from all plants
 * @property {Uint32Array} powerSpare  unused supply by network id
 * @property {Uint8Array} services  active coverage bits: 1 school, 2 clinic
 * @property {number} schoolResidents
 * @property {number} clinicResidents
 * @property {Uint8Array} roadAccess 0/1, recomputed each tick and after each build
 * @property {Uint8Array} pollution 0..255
 * @property {Uint8Array} landValue 0..255
 * @property {number} money
 * @property {number} day          days elapsed since start (1 tick = 1 day)
 * @property {number} population
 * @property {number} jobs
 * @property {{r:number,c:number,i:number}} demand  each -1..1
 * @property {number} taxRate      percent, ECON.minTax..ECON.maxTax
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
