// Time: one tick = one day. Growth and decay, budget, milestones and warnings.

import { N, SIZE, inBounds, ZONES, KIND, isZone, MAX_LEVEL, ECON, MILESTONES, DAYS_PER_MONTH, MONTHS_PER_YEAR } from './constants.js';
import { rand, recompute, landNeed, WORK_RATIO } from './world.js';

const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR;
const GROW = [0.04, 0.004, 0.0015]; // daily chance, at full demand, to go from level L to L + 1
const DECAY_UNSERVED = 0.03; // daily chance to lose a level without power or road
const DECAY_BLIGHT = 0.01; // ... when land value has dropped well below what the level needs
const DECAY_SLUMP = 0.02; // ... scaled by how negative demand is, once it is below SLUMP
const SLUMP = -0.4;
const SERVICES = { base: +(process.env.SVC0 ?? 0.02), growth: +(process.env.SVC1 ?? 0.03), fullAt: 5000 }; // per resident per day; bigger cities cost more per head
const UNHAPPY = 35, LEAVE = 0.001; // below this happiness, homes empty out: daily chance per point
const SUPPLY = Array.from({ length: 8 }, (_, k) => ECON.power[k] || 0);
const TAX_PER_RESIDENT = 1; // daily tax base per resident / per filled job; income = taxRate% of the total
const TAX_PER_JOB = 0.8;
const WARN_EVERY = 30; // days between repeats of the same warning
const UPKEEP = Array.from({ length: 8 }, (_, k) => ECON.upkeep[k] || 0);
const cents = (v) => Math.round(v * 100) / 100;

// --- proposed growth: newcomers arrive at a city-wide rate and take the most attractive free lot ---
export const ARRIVE = { base: +(process.env.BASE ?? 1.6), perPop: +(process.env.PERPOP ?? 0.0008), bank: 30, perTick: 6 }; // people (or jobs) per day at full demand
const STEP = [0, 25, 50]; // how much better the land must be before densifying beats a fresh lot
const SUPPORT = [0, 2, 3]; // neighbours (of 8) already at this level before a tile may rise above it
const CAPACITY = { [KIND.RES]: ECON.housing, [KIND.COM]: ECON.jobs[KIND.COM], [KIND.IND]: ECON.jobs[KIND.IND] };

function support(world, i, l) {
  const x = i % SIZE, y = (i / SIZE) | 0;
  let n = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || !inBounds(x + dx, y + dy)) continue;
      const j = i + dy * SIZE + dx, k = world.kind[j];
      if (k === KIND.PARK || (isZone(k) && world.level[j] >= l)) n++;
    }
  return n;
}

/** Why a zone tile is not growing right now ('' = it can). Shared by grow() and the UI. */
export function blocker(world, i, spare = world.powerSupply - world.powerDemand) {
  const k = world.kind[i], l = world.level[i];
  const d = k === KIND.RES ? world.demand.r : k === KIND.COM ? world.demand.c : world.demand.i;
  if (l >= MAX_LEVEL) return 'max';
  if (!world.roadAccess[i]) return 'road';
  if (l >= 1 && !world.powered[i]) return 'power';
  if (d <= 0) return 'demand';
  if (world.landValue[i] < landNeed(k, l + 1)) return world.pollution[i] > 20 ? 'pollution' : 'land';
  if (l >= 1 && support(world, i, l) < SUPPORT[l]) return 'neighbours';
  if (ECON.powerUse[l + 1] - ECON.powerUse[l] > spare) return 'grid';
  return '';
}

function grow(world) {
  const { kind, level, powered, roadAccess, landValue, variant } = world;
  const demand = { [KIND.RES]: world.demand.r, [KIND.COM]: world.demand.c, [KIND.IND]: world.demand.i };
  const pending = (world.pending ??= { [KIND.RES]: 0, [KIND.COM]: 0, [KIND.IND]: 0 });
  let spare = world.powerSupply - world.powerDemand;
  let changed = false, starved = false;
  for (let i = 0; i < N; i++) {
    const k = kind[i], l = level[i];
    if (!isZone(k) || !l) continue;
    const d = demand[k], served = roadAccess[i] && (l < 2 || powered[i]);
    const chance = !served ? DECAY_UNSERVED : landValue[i] < landNeed(k, l) - 15 ? DECAY_BLIGHT : d < SLUMP ? DECAY_SLUMP * -d : world.happiness < UNHAPPY && k === KIND.RES ? (UNHAPPY - world.happiness) * LEAVE : 0;
    if (chance && rand(world) < chance) {
      level[i]--;
      changed = true;
    }
  }
  const size = ARRIVE.base + ARRIVE.perPop * world.population;
  for (const k of ZONES) {
    if (demand[k] <= 0) continue;
    pending[k] = Math.min(ARRIVE.bank, pending[k] + demand[k] * size);
    for (let n = 0; n < ARRIVE.perTick; n++) {
      let best = -1, bestScore = -Infinity;
      for (let i = 0; i < N; i++) {
        if (kind[i] !== k) continue;
        const why = blocker(world, i, spare);
        if (why === 'grid') starved = true;
        if (why) continue;
        const score = landValue[i] - STEP[level[i]] + (variant[i] & 7);
        if (score > bestScore) (bestScore = score), (best = i);
      }
      if (best < 0) break;
      const l = level[best], cost = CAPACITY[k][l + 1] - CAPACITY[k][l];
      if (pending[k] < cost) break;
      pending[k] -= cost;
      spare -= ECON.powerUse[l + 1] - ECON.powerUse[l];
      level[best]++;
      changed = true;
    }
  }
  if (changed) {
    world.rev++;
    recompute(world);
  }
  return starved;
}

// At most one warning per topic every WARN_EVERY days, so a flickering problem cannot spam the player.
function warn(world, events, topic, text) {
  if (world.day < world.alerts[topic]) return;
  world.alerts[topic] = world.day + WARN_EVERY;
  events.push({ type: 'warning', text });
}

export function tick(world) {
  const events = [];
  const starved = grow(world);

  let roads = 0, parks = 0, plants = 0, windSupply = 0, coalSupply = 0, unpowered = 0;
  for (let i = 0; i < N; i++) {
    const k = world.kind[i];
    if (k === KIND.ROAD) roads += UPKEEP[k];
    else if (k === KIND.PARK) parks += UPKEEP[k];
    else if (SUPPLY[k]) {
      plants += UPKEEP[k];
      if (k === KIND.COAL) coalSupply += SUPPLY[k];
      else windSupply += SUPPLY[k];
    }
    if (isZone(k) && world.level[i] >= 1 && !world.powered[i]) unpowered++;
  }
  // wind is used first; coal only burns fuel for what is left
  const fuel = ECON.fuel * Math.max(0, Math.min(coalSupply, world.powerDemand - windSupply));
  const filledJobs = Math.min(world.jobs, world.population * WORK_RATIO);
  const rate = world.taxRate / 100;
  const services = world.population * (SERVICES.base + SERVICES.growth * Math.min(1, world.population / SERVICES.fullAt));
  world.budget = { residents: cents(rate * world.population * TAX_PER_RESIDENT), jobs: cents(rate * filledJobs * TAX_PER_JOB), roads: cents(roads), parks: cents(parks), power: cents(plants + fuel), services: cents(services) };
  world.income = cents(world.budget.residents + world.budget.jobs);
  world.expenses = cents(roads + parks + plants + fuel + services);
  world.money = Math.max(ECON.debtFloor, cents(world.money + world.income - world.expenses));

  while (world.milestone < MILESTONES.length && world.population >= MILESTONES[world.milestone].pop) {
    const m = MILESTONES[world.milestone++];
    world.money += m.bonus;
    events.push({ type: 'milestone', text: `Your settlement is now a ${m.name}! Population ${world.population} · bonus $${m.bonus}` });
  }

  if (unpowered && !world.powerSupply) warn(world, events, 'power', 'Your zones have no power: build a wind turbine or coal plant touching a road.');
  else if (starved || (unpowered && world.powerSupply <= world.powerDemand))
    warn(world, events, 'power', 'Power is running out: build another power plant to keep the city growing.');
  else if (unpowered) warn(world, events, 'power', `${unpowered} zone tiles are not connected to power: link them to a plant with roads or buildings.`);
  const loss = world.expenses - world.income;
  if (world.money < 0) warn(world, events, 'money', 'The treasury is empty: building is blocked until the budget recovers.');
  else if (loss > 0 && world.money < loss * 90)
    warn(world, events, 'money', `Running a deficit: funds run out in about ${Math.ceil(world.money / loss)} days.`);

  world.day++;
  if (world.day % DAYS_PER_YEAR === 0)
    events.push({ type: 'info', text: `Year ${dateOf(world).year} begins. Population ${world.population}.` });
  return events;
}

export function dateOf(world) {
  const dayOfYear = world.day % DAYS_PER_YEAR;
  return {
    year: Math.floor(world.day / DAYS_PER_YEAR) + 1,
    month: Math.floor(dayOfYear / DAYS_PER_MONTH) + 1,
    day: (dayOfYear % DAYS_PER_MONTH) + 1,
  };
}
