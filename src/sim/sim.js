// Time: one tick = one day. Growth and decay, budget, milestones and warnings.

import { N, KIND, isZone, MAX_LEVEL, ECON, MILESTONES, DAYS_PER_MONTH, MONTHS_PER_YEAR } from './constants.js';
import { rand, recompute, landNeed, WORK_RATIO, lineName } from './world.js';
import { updateTransport } from './transport.js';
import { zombieTick } from './zombies.js';
import { advanceCouncil } from './council.js';
import { POLICIES, policySlots } from './policies.js';

const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR;
const GROW = [0.04, 0.004, 0.0015]; // daily chance, at full demand, to go from level L to L + 1
const DECAY_UNSERVED = 0.03; // daily chance to lose a level without power or road
const DECAY_BLIGHT = 0.01; // ... when land value has dropped well below what the level needs
const DECAY_SLUMP = 0.02; // ... scaled by how negative demand is, once it is below SLUMP
const SLUMP = -0.4;
const TAX_PER_RESIDENT = 1; // daily tax base per resident / per filled job; income = taxRate% of the total
const TAX_PER_JOB = 0.8;
const WARN_EVERY = 30; // days between repeats of the same warning
const cents = (v) => Math.round(v * 100) / 100;

function grow(world) {
  const { kind, level, powered, roadAccess, landValue, powerGrid, powerSpare } = world;
  const demand = { [KIND.RES]: world.demand.r, [KIND.COM]: world.demand.c, [KIND.IND]: world.demand.i };
  const housing = world.council.policies.includes('housing') ? 2 : 1;
  const enterprise = world.council.policies.includes('enterprise') ? 2 : 1;
  // Buildings only grow into spare power, so growth stalls at capacity instead of causing brownouts
  // that would shrink the city and its tax income while the player cannot afford a new plant.
  let changed = false, starved = false;
  for (let i = 0; i < N; i++) {
    const k = kind[i];
    if (!isZone(k)) continue;
    const l = level[i], d = demand[k], served = powered[i] && roadAccess[i];
    if (served && d > 0 && l < MAX_LEVEL && landValue[i] >= landNeed(k, l + 1)) {
      const extra = ECON.powerUse[l + 1] - ECON.powerUse[l];
      const grid = powerGrid[i];
      if (extra > powerSpare[grid]) starved = true;
      else if (rand(world) < GROW[l] * d * (k === KIND.RES ? housing : enterprise)) {
        level[i]++;
        powerSpare[grid] -= extra;
        changed = true;
      }
    } else if (l > 0) {
      const chance = !served ? DECAY_UNSERVED : landValue[i] < landNeed(k, l) - 15 ? DECAY_BLIGHT : d < SLUMP ? DECAY_SLUMP * -d : 0;
      if (chance && rand(world) < chance) {
        level[i]--;
        changed = true;
      }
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

// Traffic, transit and the land value and happiness that hang on them, for the city as it stands now.
export function refreshTransport(world) {
  updateTransport(world);
  recompute(world);
}

export function setPolicy(world, id, enabled) {
  if (!POLICIES.some((p) => p.id === id) || typeof enabled !== 'boolean') return { ok: false, reason: 'Invalid policy choice.' };
  const { policies } = world.council;
  const index = policies.indexOf(id);
  if (enabled === (index >= 0)) return { ok: true, reason: '' };
  if (enabled) {
    if (policies.length >= policySlots(world)) return { ok: false, reason: 'Turn off a policy to free a slot.' };
    policies.push(id);
  } else policies.splice(index, 1);

  // Repaint affected views even when paused. Only a fare change or a pending build needs a new commute.
  const reroute = id === 'freeTransit' || world.transportRev !== world.rev;
  world.rev++;
  if (reroute) updateTransport(world);
  else world.transportRev = world.rev;
  recompute(world);
  return { ok: true, reason: '' };
}

// Today's recurring cash flow at current development, excluding one-time purchases, bonds and rewards.
export function budget(world, transport = true) {
  if (transport && world.transportRev !== world.rev) refreshTransport(world);
  const { fares, upkeep: vehicles, wear } = world.transport;
  const upkeep = world.tileUpkeep;
  let policies = 0;
  for (const p of POLICIES) if (world.council.policies.includes(p.id)) policies += p.cost(world);
  policies = cents(policies);
  const filledJobs = Math.min(world.jobs, world.population * WORK_RATIO);
  const taxes = cents((world.taxRate / 100) * (world.population * TAX_PER_RESIDENT + filledJobs * TAX_PER_JOB));
  const income = cents(taxes + fares);
  const expenses = cents(upkeep + vehicles + wear + policies);
  return { taxes, fares, upkeep, vehicles, wear, policies, income, expenses, net: cents(income - expenses) };
}

// transport: false skips the commute (the starter town grows most of its years without it, to start fast).
export function tick(world, { transport = true } = {}) {
  const events = [];
  if (transport && world.transportRev !== world.rev) refreshTransport(world); // the player built something since yesterday
  const starved = grow(world);
  zombieTick(world, events);
  const { income, expenses } = budget(world, transport);
  world.income = income;
  world.expenses = expenses;
  world.money = cents(world.money + income - expenses);

  while (world.milestone < MILESTONES.length && world.population >= MILESTONES[world.milestone].pop) {
    const m = MILESTONES[world.milestone++];
    world.money += m.bonus;
    events.push({ type: 'milestone', text: `Your settlement is now a ${m.name}! Population ${world.population} · bonus $${m.bonus}` });
  }

  const { unpowered, brownout, transport: t } = world;
  if (unpowered && !world.powerSupply) warn(world, events, 'power', 'Your zones have no power: build a wind turbine or coal plant touching a road.');
  else if (starved || brownout)
    warn(world, events, 'power', 'Power is running out on a local grid: add a plant there or connect it to another grid.');
  else if (unpowered) warn(world, events, 'power', `${unpowered} zone tiles are not connected to power: link them to a plant with roads or buildings.`);
  const broken = world.lines.find((l) => !l.ok);
  if (broken) warn(world, events, 'lines', `${lineName(broken)} is cut off: a stop can no longer be reached. Rebuild the missing ${broken.mode === 'bus' ? 'road' : 'track'} or delete the line.`);
  if (t.jam > 0.12 && world.population > 300)
    warn(world, events, 'traffic', `Traffic is jamming on ${Math.round(t.jam * 100)}% of roads, and jammed roads wear out ($${Math.round(t.wear)}/day). Upgrade busy roads to avenues (2), or run buses (5) and trains (6).`);
  else if (t.stranded > 20) warn(world, events, 'traffic', `${t.stranded} workers cannot reach any job by road: connect their streets to the rest of town.`);
  const loss = world.expenses - world.income;
  if (world.money < 0) warn(world, events, 'money', 'The treasury is empty: building is blocked until the budget recovers.');
  else if (loss > 0 && world.money < loss * 90)
    warn(world, events, 'money', `Running a deficit: funds run out in about ${Math.ceil(world.money / loss)} days.`);

  world.day++;
  advanceCouncil(world, events);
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
