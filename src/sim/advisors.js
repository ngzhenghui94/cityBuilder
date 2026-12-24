import {
  TOOLS, TOOL_BY_ID as T, KIND, ROADF, MILESTONES, NEEDS, LOAN, ECON, WORK_RATIO, SERVICE,
  DEPARTMENTS, FUNDING, DAYS_PER_MONTH, MONTHS_PER_YEAR, TRANSIT,
} from './constants.js';
import { budget, payoff } from './sim.js';
import { isUnlocked, lineName } from './world.js';
import { load } from './transport.js';
import { POLICIES } from './policies.js';

const amount = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const nf = (n) => amount.format(Math.round(n));
const cash = (n) => `$${amount.format(Math.abs(n))}`;
const percent = (fraction) => `${nf(100 * fraction)}%`;
const urgency = { bad: 0, warn: 1, good: 2 };
const advisors = [
  ['finance', 'Finance', finance],
  ['utilities', 'Utilities', utilities],
  ['safety', 'Public safety', safety],
  ['wellbeing', 'Health and education', wellbeing],
  ['transport', 'Transport', transport],
  ['planning', 'City planning', planning],
  ['environment', 'Environment', environment],
];

export function advise(w) {
  const b = budget(w, false);
  b.reserve = Math.max(300, Math.ceil(b.expenses * DAYS_PER_MONTH));
  const entries = advisors.map(([id, name, report]) => {
    const [tone, title, text, tool, view] = report(w, b);
    const entry = { id, name, tone, title, text };
    if (tool && w.money >= T[tool].cost) entry.tool = tool;
    if (view) entry.view = view;
    return entry;
  });
  entries.sort((a, b) => urgency[a.tone] - urgency[b.tone]);
  if (b.net >= 0 && b.expenses && w.money > b.expenses * DAYS_PER_MONTH * MONTHS_PER_YEAR) {
    const project = entries.find((a) => a.tool);
    if (project) {
      const tool = T[project.tool];
      entries.find((a) => a.id === 'finance').text = `Over a year of expenses in reserve. Invest in ${tool.label.toLowerCase()} (${cash(tool.cost)}).`;
    }
  }
  return entries;
}

function savings(w, b) {
  let best = 0, action = '';
  for (const { id, name } of DEPARTMENTS) {
    const cut = b.departments[id] - w.upkeep[id] * FUNDING.min / FUNDING.normal;
    if (cut > best) {
      best = cut;
      action = `Lower the ${name} slider to ${FUNDING.min}%`;
    }
  }
  for (const p of POLICIES) if (w.council.policies.includes(p.id)) {
    const cost = p.cost(w);
    if (cost <= best) continue;
    best = cost;
    action = `End ${p.name}`;
  }
  for (const line of w.lines) if (line.upkeep - line.fares > best) {
    best = line.upkeep - line.fares;
    action = `Close ${lineName(line)}`;
  }
  if (w.loans.length && LOAN.daily > best && w.money >= payoff(w.loans[0]) + b.reserve) {
    best = LOAN.daily;
    action = `Repay the oldest loan for ${cash(payoff(w.loans[0]))}`;
  }
  if (action) return `${action} to save ${cash(best)} a day.`;
  if (!w.population) return 'Zone homes to start collecting tax.';
  return w.taxes.r < ECON.maxTax ? 'Raise the homes tax slider by 1 point.' : 'Remove unused buildings to cut upkeep.';
}

function finance(w, b) {
  if (w.money <= 0 || b.net < 0) {
    const days = w.money <= 0 ? 0 : Math.ceil(w.money / -b.net);
    const left = days ? `${nf(days)} days of cash left.` : w.money ? `${cash(w.money)} in debt.` : '$0 in reserve.';
    const loan = days < 30 && w.loans.length < LOAN.max ? ` A ${cash(LOAN.amount)} loan costs ${cash(LOAN.daily)} a day.` : '';
    return [days < 90 ? 'bad' : 'warn', days ? `Losing ${cash(b.net)} a day` : 'Treasury empty', `${left} ${b.net < 0 ? savings(w, b) : `Saving ${cash(b.net)} a day.`}${loan}`];
  }
  return ['good', b.net ? 'Budget surplus' : 'Balanced budget', `${cash(w.money)} in reserve. Saving ${cash(b.net)} a day.`];
}

const plants = [T.nuclear, T.coal, T.solar, T.wind];
const waterworks = [T.pump, T.watertower];
function supply(w, b, power, urgent) {
  const view = power ? 'power' : 'water';
  const name = power ? 'Power' : 'Water';
  const used = power ? w.powerDemand : w.waterDemand, total = power ? w.powerSupply : w.waterSupply;
  const capacity = power ? ECON.power : ECON.water;
  const options = power ? plants : waterworks;
  // Allow for growth as well as today's shortfall. Bulk power costs less per unit.
  const need = used - total + Math.max(power ? 8 : 5, used * 0.4);
  const title = !total ? `No ${power ? 'power' : 'mains water'}` : urgent ? `${name} shortage` : `${name} nearly used up`;
  const status = !total && !power ? 'Taller buildings need mains water.' : `${name}: ${nf(used)} needed, ${nf(total)} supplied.`;
  const reserve = urgent ? 0 : 300;
  const smallest = options.at(-1);
  let target = smallest;
  for (const tool of options) {
    const size = capacity[tool.kind], cost = ECON.upkeep[tool.kind];
    if (!isUnlocked(w, tool) || (tool !== smallest && (size > need * 5 || b.net < cost))) continue;
    if (w.money < tool.cost + reserve) {
      if (!urgent && tool === T.coal && b.net * 90 >= tool.cost + reserve - w.money) {
        target = tool;
        break;
      }
      continue;
    }
    const site = tool.shore ? 'on a powered bank' : tool === T.coal ? 'away from homes' : 'beside a road';
    return [urgent ? 'bad' : 'warn', title, `${status} ${tool.label} ${site} adds ${nf(size)} for ${cash(tool.cost)}.`, tool.id, view];
  }
  const borrow = urgent && w.loans.length < LOAN.max && b.net >= LOAN.daily + ECON.upkeep[target.kind];
  const action = borrow ? `Borrow ${cash(LOAN.amount)} for ${cash(LOAN.daily)} a day.` : `Save ${cash(target.cost + reserve)} for ${target.label.toLowerCase()} and reserves.`;
  return [urgent ? 'bad' : 'warn', title, `${status} ${action}`, null, view];
}

function utilities(w, b) {
  if (w.brownout || w.powerDemand > w.powerSupply || (!w.powerSupply && (w.unpowered || w.upkeep.roads))) return supply(w, b, true, true);
  if (w.unpowered) return ['bad', 'Zones without power', `${nf(w.unpowered)} dark lots. Bridge the gap to the grid with roads.`, 'road', 'power'];
  if (w.dry && w.waterSupply > w.waterDemand) return ['bad', 'Water cut off', `Reconnect ${nf(w.dry)} dry lots to the mains by road.`, 'road', 'water'];
  if (w.dry || w.waterDemand > w.waterSupply) return supply(w, b, false, true);
  if (w.powerSupply && w.powerSupply - w.powerDemand < Math.max(w.waterSupply ? 15 : 5, w.powerSupply * 0.08)) return supply(w, b, true, false);
  if (w.waterSupply ? w.waterSupply - w.waterDemand < Math.max(6, w.waterSupply * 0.08) : w.population >= 100 && w.jobs >= w.population * WORK_RATIO * 0.8)
    return supply(w, b, false, false);
  return ['good', 'Utilities in balance', `Power ${nf(w.powerDemand)}/${nf(w.powerSupply)}. Water ${nf(w.waterDemand)}/${nf(w.waterSupply)}.`];
}

function service(w, b, tool, view, emergency = false) {
  const { id, kind, label, cost } = tool;
  const missing = w.population - w[`${id}Residents`];
  const upkeep = ECON.upkeep[kind] * w.funding[SERVICE[kind].dept] / FUNDING.normal;
  const need = Math.max(250, Math.ceil(w.population / 3));
  const status = emergency ? `${nf(w.fires.length)} tiles burning.` : `${nf(missing)} residents lack cover.`;
  const title = emergency ? 'Fire in town' : `${label} coverage`;
  let wait;
  if (!emergency && missing < need) wait = `Wait until ${nf(need)} need coverage.`;
  else if (w.money < cost + b.reserve) wait = `Save ${cash(cost)} plus ${cash(b.reserve)} in reserve first.`;
  else if (b.net < upkeep) wait = `Build up a ${cash(upkeep)} daily surplus first.`;
  else if (!w.powerSupply || w.brownout || w.unpowered) wait = 'Restore power first.';
  else if (!emergency && !w.waterSupply) wait = 'Connect mains water first.';
  if (wait) return [emergency ? 'bad' : missing < need ? 'good' : 'warn', title, `${status} ${wait}`, null, view];
  const urgent = emergency || (tool === T.police && w.crimeRate > 40);
  const building = tool === T.police ? 'police station' : label.toLowerCase();
  return [urgent ? 'bad' : 'warn', title, `${status} Build a ${building} nearby for ${cash(cost)} and ${cash(upkeep)} a day.`, id, view];
}

function safety(w, b) {
  if (w.fires.length) {
    if (w.fires.every((f) => w.services[f.i] & SERVICE[KIND.FIRE].bit))
      return ['bad', 'Fire in town', `Crews cover all ${nf(w.fires.length)} burning tiles. Watch for spread.`, null, 'fire'];
    return service(w, b, T.fire, 'fire', true);
  }
  if (w.storm?.id === 'crab' || w.horde) {
    const crab = w.storm?.id === 'crab';
    const status = crab ? `${nf(w.storm.health)} health left.` : `${nf(w.zombies.length)} zombies in town.`;
    const action = w.money < T.tower.cost ? `Watchtowers cost ${cash(T.tower.cost)} each.` : crab ? 'Place watchtowers in its path.' : 'Guard homes with watchtowers.';
    return ['bad', crab ? 'Giant crab' : 'Zombie outbreak', `${status} ${action}`, 'tower', crab ? 'pollution' : 'city'];
  }
  if (w.storm) return ['bad', 'Tornado', `Up to ${nf(w.storm.left)} days left. Wait to rebuild in its path.`, null, 'city'];
  if (w.policeResidents < w.population && (w.crimeRate > 40 || w.policeResidents < w.fireResidents)) return service(w, b, T.police, 'crime');
  if (w.fireResidents < w.population) return service(w, b, T.fire, 'fire');
  return ['good', 'Homes protected', `${nf(w.population)} residents covered by police and fire crews.`];
}

function wellbeing(w, b) {
  if (w.clinicResidents < w.population && w.clinicResidents <= w.schoolResidents) return service(w, b, T.clinic, 'services');
  if (w.schoolResidents < w.population) return service(w, b, T.school, 'services');
  return ['good', 'Services in reach', `Schools and clinics cover all ${nf(w.population)} residents.`];
}

function transport(w, b) {
  const t = w.transport, cut = w.lines.find((l) => !l.ok);
  if (cut) {
    const bus = cut.mode === 'bus';
    return ['bad', `${lineName(cut)} is cut off`, `Restore the missing ${bus ? 'road' : 'track'} between stops or delete the line.`, bus ? 'road' : 'rail', 'transit'];
  }
  if (t.stranded > 0) return ['bad', 'Jobs out of reach', `${nf(t.stranded)} workers are stranded. Link their streets to workplaces by road.`, 'road', 'traffic'];
  if (t.jam > 0) {
    const widen = w.kind.some((k, i) => k === KIND.ROAD && !(w.level[i] & ROADF.AVENUE) && load(w, i) > 1);
    const action = widen ? 'Upgrade the busiest two-lane road to an avenue.' : 'Run buses along crowded avenues or add vehicles to existing lines.';
    return [t.jam > 0.12 ? 'bad' : 'warn', 'Traffic jams', `${percent(t.jam)} of roads over capacity. ${action}`, widen ? 'avenue' : null, 'traffic'];
  }
  if (t.commute > 26) {
    const bus = w.lines.length < TRANSIT.maxLines && !w.lines.some((l) => l.mode === 'bus') && w.money >= T.bus.cost + b.reserve;
    return ['warn', 'Long commute', `${nf(t.commute)} minutes on average. ${bus ? 'Run a bus from homes to jobs.' : 'Zone jobs closer to homes.'}`, bus ? 'bus' : null, 'transit'];
  }
  return ['good', 'Traffic flowing', `Average commute: ${nf(t.commute)} minutes.`];
}

const zones = { r: 'res', c: 'com', i: 'ind' };
const names = { r: 'homes', c: 'shops', i: 'industry' };
const ranks = MILESTONES.map(({ name, pop, bonus }, i) => {
  const unlocks = TOOLS.filter((t) => t.rank === i + 1).map((t) => t.label);
  return ` ${name} at ${nf(pop)}: ${unlocks.join(', ') || cash(bonus)}.`;
});
function planning(w, b) {
  if (!w.upkeep.roads) return ['warn', 'Start with a road', 'Lay a short street. Put power and homes beside it.', 'road', 'city'];
  for (const z in zones) if (w.capped[z]) {
    const { over, unit, kind } = NEEDS[z], tool = TOOLS.find((t) => t.kind === kind);
    let action, id;
    if (w.kind.includes(kind)) action = `Connect the ${tool.label} to power and a road.`;
    else if (!isUnlocked(w, tool)) action = `Reach ${MILESTONES[tool.rank - 1].name} to unlock the ${tool.label}.`;
    else if (w.money < tool.cost + b.reserve || b.net < ECON.upkeep[kind]) action = `Save ${cash(tool.cost)} plus ${cash(ECON.upkeep[kind])} a day for the ${tool.label}.`;
    else { action = `Open the ${tool.label}.`; id = tool.id; }
    return ['bad', 'Growth capped', `Growth stops at ${nf(over)} ${unit}. ${action}`, id, 'city'];
  }
  const rank = ranks[w.milestone] || '';
  const workers = Math.round(w.population * WORK_RATIO);
  const short = workers - w.jobs, gap = Math.max(5, workers * 0.15);
  const title = short > gap ? 'More workers than jobs' : short < -gap ? 'More jobs than workers' : '';
  const balance = title ? `${nf(workers)} workers for ${nf(w.jobs)} jobs. ` : '';
  // Count lots already waiting to grow before paying for another block.
  const vacant = { [KIND.RES]: 0, [KIND.COM]: 0, [KIND.IND]: 0 };
  for (let i = 0; i < w.kind.length; i++) if (!w.level[i] && vacant[w.kind[i]] !== undefined) vacant[w.kind[i]]++;
  let best, demand = 0;
  for (const z in zones) {
    if (w.demand[z] <= demand || vacant[T[zones[z]].kind] >= (z === 'r' ? 16 : 8)) continue;
    if (short > gap && z === 'r' || short < -gap && z !== 'r') continue;
    best = z;
    demand = w.demand[z];
  }
  if (!best) {
    if (Math.max(w.demand.r, w.demand.c, w.demand.i) <= 0)
      return ['warn', 'Weak demand', `Happiness is ${nf(w.happiness)}%. Check taxes before zoning more.${rank}`, null, 'city'];
    return [title ? 'warn' : 'good', title || 'Give lots time to grow', `${balance}Let vacant lots fill before zoning more.${rank}`, null, 'city'];
  }
  const tool = T[zones[best] + (w.waterSupply ? '' : w.money > 5000 ? 'Mid' : 'Low')];
  const room = w.money >= b.reserve + 8 * (tool.cost + T.road.cost);
  if (!room || w.powerDemand >= w.powerSupply) return ['warn', title || 'Plan the next block', `${balance}${room ? 'Add power' : `Keep ${cash(b.reserve)} in reserve`} before zoning ${names[best]}.${rank}`, null, 'city'];
  return [title ? 'warn' : 'good', title || `Demand for ${names[best]}: ${percent(demand)}`, `${balance}Zone ${tool.label.toLowerCase()} near roads.${rank}`, tool.id, 'city'];
}

function environment(w, b) {
  if (w.smog > 20) {
    const action = w.coalPlants ? 'Move coal plants away from homes.' : 'Keep industry away from homes.';
    return [w.smog > 40 ? 'bad' : 'warn', 'Air pollution', `Pollution at homes averages ${nf(w.smog)}. ${action}`, null, 'pollution'];
  }
  if (w.population && w.land < 70) {
    const park = w.money >= T.park.cost + b.reserve && b.net >= ECON.upkeep[KIND.PARK];
    return ['warn', 'Low land value', `Land value averages ${nf(w.land)}. Add parks near homes.`, park ? 'park' : null, 'land'];
  }
  return ['good', 'Clean air', `Average pollution at homes: ${nf(w.smog)}.`];
}
