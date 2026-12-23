import { KIND, ROADF } from './constants.js';
import { step } from './transport.js';

export const WISHES = [
  { id: 'wind', name: 'A fresh breeze', goal: 1, bonus: 650, tip: 'Add a wind turbine right beside a road.' },
  { id: 'park', name: 'Backyard picnics', goal: 2, bonus: 500, tip: 'Add two parks that share an edge with homes.' },
  { id: 'avenue', name: 'Main Street', goal: 6, bonus: 400, tip: 'Add six avenue tiles. Drag over roads to widen them.' },
  { id: 'bus', name: 'All aboard', goal: 1, bonus: 750, tip: 'Open a bus line with three different stops or more.' },
  { id: 'com', name: 'Now hiring', goal: 12, bonus: 900, tip: 'Grow 12 more jobs with powered shops or industry.' },
  { id: 'res', name: 'Welcome home', goal: 40, bonus: 1200, tip: 'Attract 40 more residents. Homes need power, roads and jobs.' },
];

export function beside(kind, i, neighbour) {
  for (let d = 0; d < 4; d++) if (kind[step(i, d)] === neighbour) return true;
  return false;
}

// Count the whole town, not clicks: upgrades and either order of placement count, demolition reverses progress.
function counts({ kind, level, lines, population, jobs }) {
  const totals = { wind: 0, park: 0, avenue: 0, bus: 0, com: jobs, res: population };
  for (let i = 0; i < kind.length; i++) {
    if (kind[i] === KIND.WIND && beside(kind, i, KIND.ROAD)) totals.wind++;
    if (kind[i] === KIND.PARK && beside(kind, i, KIND.RES)) totals.park++;
    if (kind[i] === KIND.ROAD && level[i] & ROADF.AVENUE) totals.avenue++;
  }
  for (const line of lines) if (line.mode === 'bus' && line.ok && new Set(line.stops).size >= 3) totals.bus++;
  return totals;
}

// Begin only when a player takes over, after starter-town generation or loading an older save.
// A zero target records a permanent reward, even if the city later shrinks.
export function updateWishes(world) {
  const totals = counts(world);
  world.targets ??= WISHES.map(({ id, goal }) => totals[id] + goal);
  const earned = [];
  const progress = WISHES.map((wish, i) => {
    const left = world.targets[i] - totals[wish.id];
    if (world.targets[i] && left <= 0) {
      world.money += wish.bonus;
      world.targets[i] = 0;
      earned.push(wish);
    }
    return wish.goal - Math.max(0, left);
  });
  return { progress, earned };
}
