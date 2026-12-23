// Shared data contract. Every module imports from here. Pure data + math: no three.js, no DOM.
// Key names and exports are frozen (other modules depend on them); numeric balance values may be tuned.

export const SIZE = 64; // map is SIZE x SIZE tiles
export const N = SIZE * SIZE;
export const idx = (x, y) => y * SIZE + x;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE;

// Tile (x, y) -> world-space centre [wx, wz]. 1 tile = 1 world unit, Y is up, ground at y = 0.
export const tileCenter = (x, y) => [x + 0.5 - SIZE / 2, y + 0.5 - SIZE / 2];

export const TERRAIN = { GRASS: 0, WATER: 1, FOREST: 2 };
export const KIND = { NONE: 0, ROAD: 1, RES: 2, COM: 3, IND: 4, COAL: 5, WIND: 6, PARK: 7 };
export const ZONES = [KIND.RES, KIND.COM, KIND.IND];
export const isZone = (kind) => kind === KIND.RES || kind === KIND.COM || kind === KIND.IND;
export const MAX_LEVEL = 3; // zone development: 0 = empty zoned lot, 1..3 = built

// drag: how a left-drag paints. 'line' = L-shaped path, 'rect' = filled rectangle, 'single' = one tile.
export const TOOLS = [
  { id: 'road', label: 'Road', kind: KIND.ROAD, cost: 15, key: '1', icon: '🛣️', drag: 'line', tip: 'Connects zones. Bridges over water cost 5x.' },
  { id: 'res', label: 'Homes', kind: KIND.RES, cost: 40, key: '2', icon: '🏠', drag: 'rect', tip: 'Residential zone. People move in when there are jobs.' },
  { id: 'com', label: 'Shops', kind: KIND.COM, cost: 50, key: '3', icon: '🏬', drag: 'rect', tip: 'Commercial zone. Needs customers nearby.' },
  { id: 'ind', label: 'Industry', kind: KIND.IND, cost: 60, key: '4', icon: '🏭', drag: 'rect', tip: 'Industrial zone. Lots of jobs, but pollutes.' },
  { id: 'coal', label: 'Coal Plant', kind: KIND.COAL, cost: 3000, key: '5', icon: '⚡', drag: 'single', tip: 'Lots of power, lots of smoke.' },
  { id: 'wind', label: 'Wind Turbine', kind: KIND.WIND, cost: 600, key: '6', icon: '🌬️', drag: 'single', tip: 'A little clean power.' },
  { id: 'park', label: 'Park', kind: KIND.PARK, cost: 150, key: '7', icon: '🌳', drag: 'single', tip: 'Raises land value and happiness nearby.' },
  { id: 'bulldoze', label: 'Bulldoze', kind: KIND.NONE, cost: 5, key: '8', icon: '🚜', drag: 'rect', tip: 'Remove anything.' },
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
  upkeep: { [KIND.ROAD]: 0.05, [KIND.COAL]: 3, [KIND.WIND]: 1, [KIND.PARK]: 1.5 },
  fuel: 0.05, // per unit of coal power actually drawn, per day
  refund: 0.5, // share of the price returned when a road, plant or park is demolished
  debtFloor: -2000,
  // index = level (0..MAX_LEVEL)
  housing: [0, 4, 10, 24], // residents per RES tile
  jobs: { [KIND.COM]: [0, 3, 8, 18], [KIND.IND]: [0, 4, 10, 22] },
  powerUse: [0, 0, 4, 12], // per zone tile
};

export const MILESTONES = [
  { pop: 50, name: 'Hamlet', bonus: 1000 },
  { pop: 250, name: 'Village', bonus: 2500 },
  { pop: 1000, name: 'Town', bonus: 5000 },
  { pop: 3000, name: 'City', bonus: 10000 },
  { pop: 8000, name: 'Metropolis', bonus: 20000 },
];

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
 */
