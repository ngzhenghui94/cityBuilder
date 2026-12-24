// Time: one tick = one day. Growth and decay, budget, milestones and warnings.

import { N, KIND, isZone, ECON, DEPARTMENTS, FUNDING, LOAN, HISTORY, MILESTONES, DAYS_PER_MONTH, MONTHS_PER_YEAR } from './constants.js';
import { rand, recompute, landNeed, maxLevel, lineName } from './world.js';
import { updateTransport } from './transport.js';
import { zombieTick } from './zombies.js';
import { disasterTick } from './disasters.js';
import { advanceCouncil } from './council.js';
import { POLICIES, policySlots } from './policies.js';

const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR;
const GROW = [0.04, 0.004, 0.0015]; // daily chance, at full demand, to go from level L to L + 1
const DECAY_UNSERVED = 0.03; // daily chance to lose a level without power or road
const DECAY_BLIGHT = 0.01; // ... when land value has dropped well below what the level needs
const DECAY_SLUMP = 0.02; // ... scaled by how negative demand is, once it is below SLUMP
const SLUMP = -0.4;
const WARN_EVERY = 30; // days between repeats of the same warning
const REMIND_EVERY = 180; // ... of one the city can live with
const cents = (v) => Math.round(v * 100) / 100;

function grow(world) {
  const { kind, level, powered, roadAccess, landValue, powerGrid, powerSpare, watered, waterGrid, waterSpare } = world;
  const demand = { [KIND.RES]: world.demand.r, [KIND.COM]: world.demand.c, [KIND.IND]: world.demand.i };
  const housing = world.council.policies.includes('housing') ? 2 : 1;
  const enterprise = world.council.policies.includes('enterprise') ? 2 : 1;
  // Reserve both utilities as lots grow, so today's buildings never take supply from yesterday's.
  let changed = false, powerStarved = false, waterStarved = false;
  for (let i = 0; i < N; i++) {
    const k = kind[i];
    if (!isZone(k)) continue;
    const l = level[i], d = demand[k], served = powered[i] && roadAccess[i];
    if (served && d > 0 && l < maxLevel(world, i) && landValue[i] >= landNeed(k, l + 1)) {
      const power = ECON.powerUse[l + 1] - ECON.powerUse[l], water = ECON.waterUse[l + 1] - ECON.waterUse[l];
      const shortPower = power > powerSpare[powerGrid[i]];
      const shortWater = water > 0 && (!watered[i] || water > waterSpare[waterGrid[i]]);
      if (shortPower) powerStarved = true;
      if (shortWater) waterStarved = true;
      if (shortPower || shortWater) continue;
      if (rand(world) < GROW[l] * d * (k === KIND.RES ? housing : enterprise)) {
        level[i]++;
        powerSpare[powerGrid[i]] -= power;
        if (water) waterSpare[waterGrid[i]] -= water;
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
  return { powerStarved, waterStarved };
}

// At most one warning per topic in that many days, so a flickering problem cannot spam the player.
function warn(world, events, topic, text, every = WARN_EVERY) {
  if (world.day < world.alerts[topic]) return;
  world.alerts[topic] = world.day + every;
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

  return repaint(world, id === 'freeTransit');
}

export function setFunding(world, dept, percent) {
  if (!DEPARTMENTS.some(({ id }) => id === dept) || !Number.isFinite(percent)) return { ok: false, reason: 'Invalid funding choice.' };
  const rate = Math.max(FUNDING.min, Math.min(FUNDING.max, Math.round(percent / FUNDING.step) * FUNDING.step));
  if (world.funding[dept] === rate) return { ok: true, reason: '' };
  world.funding[dept] = rate;
  return repaint(world, dept === 'roads');
}

// Repaint even when paused. Only a fare, road capacity or pending build change needs a new commute.
function repaint(world, reroute) {
  reroute ||= world.transportRev !== world.rev;
  world.rev++;
  if (reroute) updateTransport(world);
  else world.transportRev = world.rev;
  recompute(world);
  return { ok: true, reason: '' };
}

export function takeLoan(world) {
  if (world.loans.length >= LOAN.max) return { ok: false, reason: 'Pay off a loan before taking another.' };
  world.loans.push(LOAN.days);
  world.money = cents(world.money + LOAN.amount);
  return { ok: true, reason: '' };
}

export const payoff = (daysLeft) => Math.ceil(LOAN.amount * daysLeft / LOAN.days);

export function repayLoan(world) {
  if (!world.loans.length) return { ok: false, reason: 'There is no loan to repay.' };
  const amount = payoff(world.loans[0]);
  if (world.money < amount) return { ok: false, reason: `You need $${amount.toLocaleString('en-US')} to repay the oldest loan.` };
  world.money = cents(world.money - amount);
  world.loans.shift();
  return { ok: true, reason: '' };
}

// Today's recurring cash flow at current development, excluding one-time purchases, bonds and rewards.
export function budget(world, transport = true) {
  if (transport && world.transportRev !== world.rev) refreshTransport(world);
  const { fares, upkeep: vehicles, wear } = world.transport;
  const general = cents(world.upkeep.general), departments = {};
  let upkeep = general;
  for (const { id } of DEPARTMENTS) {
    departments[id] = cents(world.upkeep[id] * world.funding[id] / FUNDING.normal);
    upkeep += departments[id];
  }
  upkeep = cents(upkeep);
  let policies = 0;
  for (const p of POLICIES) if (world.council.policies.includes(p.id)) policies += p.cost(world);
  policies = cents(policies);
  const { taxBase, taxes: rates } = world;
  const taxR = cents(taxBase.r * rates.r / 100), taxC = cents(taxBase.c * rates.c / 100), taxI = cents(taxBase.i * rates.i / 100);
  const taxes = cents(taxR + taxC + taxI), loans = world.loans.length * LOAN.daily;
  const income = cents(taxes + fares);
  const expenses = cents(upkeep + vehicles + wear + policies + loans);
  return { taxR, taxC, taxI, taxes, fares, general, departments, upkeep, vehicles, wear, policies, loans, income, expenses, net: cents(income - expenses) };
}

// transport: false skips the commute (the starter town grows most of its years without it, to start fast).
export function tick(world, { transport = true } = {}) {
  const events = [];
  if (transport && world.transportRev !== world.rev) refreshTransport(world); // the player built something since yesterday
  const { powerStarved, waterStarved } = grow(world);
  zombieTick(world, events);
  disasterTick(world, events);
  const { income, expenses, net } = budget(world, transport);
  world.income = income;
  world.expenses = expenses;
  world.money = cents(world.money + income - expenses);
  for (let i = world.loans.length - 1; i >= 0; i--) {
    if (--world.loans[i]) continue;
    world.loans.splice(i, 1);
    events.push({ type: 'info', text: 'A city loan is paid off.' });
  }

  while (world.milestone < MILESTONES.length && world.population >= MILESTONES[world.milestone].pop) {
    const m = MILESTONES[world.milestone++];
    world.money += m.bonus;
    events.push({ type: 'milestone', text: `Your settlement is now a ${m.name}! Population ${world.population} · bonus $${m.bonus}` });
  }

  const { unpowered, brownout, transport: t } = world;
  if (unpowered && !world.powerSupply) warn(world, events, 'power', 'Your zones have no power: build a wind turbine or coal plant touching a road.');
  else if (powerStarved || brownout)
    warn(world, events, 'power', 'Power is running out on a local grid: add a plant there or connect it to another grid.');
  else if (unpowered) warn(world, events, 'power', `${unpowered} zone tiles are not connected to power: link them to a plant with roads or buildings.`);
  if ((waterStarved || world.dry) && world.population > 100)
    warn(world, events, 'water', 'Buildings need water to grow taller: add a water pump by the river (N) or a water tower.', REMIND_EVERY);
  if (world.capped.r) warn(world, events, 'needs', 'Homes have stopped growing. Build a stadium with power and a road.', REMIND_EVERY);
  else if (world.capped.c) warn(world, events, 'needs', 'Shops have stopped growing. Build an airport with power and a road.', REMIND_EVERY);
  else if (world.capped.i) warn(world, events, 'needs', 'Industry has stopped growing. Build a seaport by water with power and a road.', REMIND_EVERY);
  if (world.crimeRate > 45 && world.population > 800)
    warn(world, events, 'crime', 'Crime is high. Build police stations (O) near homes.', REMIND_EVERY);
  const broken = world.lines.find((l) => !l.ok);
  if (broken) warn(world, events, 'lines', `${lineName(broken)} is cut off: a stop can no longer be reached. Rebuild the missing ${broken.mode === 'bus' ? 'road' : 'track'} or delete the line.`);
  if (t.jam > 0.12 && world.population > 300)
    warn(world, events, 'traffic', `Traffic is jamming on ${Math.round(t.jam * 100)}% of roads, and jammed roads wear out ($${Math.round(t.wear)}/day). Upgrade busy roads to avenues (2), or run buses (5) and trains (6).`);
  else if (t.stranded > 20) warn(world, events, 'traffic', `${t.stranded} workers cannot reach any job by road: connect their streets to the rest of town.`);
  const loss = world.expenses - world.income;
  if (world.money < 0) warn(world, events, 'money', 'The treasury is empty: building is blocked until the budget recovers. City Hall (G) can lend you money.');
  else if (loss > 0 && world.money < loss * 90)
    warn(world, events, 'money', `Running a deficit: funds run out in about ${Math.ceil(world.money / loss)} days.`);

  world.day++;
  advanceCouncil(world, events);
  if (world.day % DAYS_PER_MONTH === 0) {
    const { history, population, jobs, money, happiness, crimeRate, smog, land } = world;
    history.push([population, jobs, money, net, happiness, crimeRate, smog, t.commute, land]);
    if (history.length > HISTORY.months) history.shift();
  }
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
