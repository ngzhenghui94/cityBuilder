import test from 'node:test';
import assert from 'node:assert/strict';
import { idx, KIND, TERRAIN, DENSITY, SERVICE, ECON, ROADF, TOOL_BY_ID as T, reachOf } from '../src/sim/constants.js';
import { createWorld, applyTool, recompute, landNeed } from '../src/sim/world.js';
import { advise } from '../src/sim/advisors.js';
import { inspect, tileInfo } from '../src/sim/inspect.js';

const CORE = [0, 0]; // puts the always-open centre at (32, 32), whatever the map size

const ids = ['finance', 'utilities', 'safety', 'wellbeing', 'transport', 'planning', 'environment'];
const views = ['city', 'traffic', 'transit', 'land', 'pollution', 'services', 'power', 'water', 'crime', 'fire'];
const urgency = { bad: 0, warn: 1, good: 2 };

function reports(w) {
  const entries = advise(w);
  assert.deepEqual(advise(w), entries);
  assert.equal(entries.length, ids.length);
  assert.deepEqual(new Set(entries.map((a) => a.id)), new Set(ids));
  let last = -1;
  for (const a of entries) {
    assert.ok(a.name && a.title && a.text);
    const order = urgency[a.tone] * ids.length + ids.indexOf(a.id);
    assert.ok(order > last);
    last = order;
    if (a.tool) assert.ok(T[a.tool].cost <= w.money);
    assert.doesNotMatch(a.title + a.text, /!/);
    if (a.view) assert.ok(views.includes(a.view));
  }
  return Object.fromEntries(entries.map((a) => [a.id, a]));
}

function home(level = 1) {
  const w = createWorld(1, CORE), i = idx(32, 32);
  w.kind[i] = KIND.RES;
  w.level[i] = level;
  recompute(w);
  return w;
}

test('advisors prioritize outages and shortages, with actions on the affected grid', () => {
  reports(createWorld(1, CORE));
  const w = home(2);
  let a = reports(w);
  assert.equal(a.utilities.view, 'power');
  assert.match(a.utilities.title, /power/i);
  assert.equal(a.utilities.tool, 'wind');
  assert.ok(applyTool(w, T.wind, 31, 32));
  a = reports(w);
  assert.equal(a.utilities.view, 'water');
  assert.equal(a.utilities.tool, 'watertower');
  assert.equal(a.utilities.tone, 'bad');
  assert.ok(applyTool(w, T.watertower, 33, 32));
  assert.equal(reports(w).utilities.tone, 'good');
});

test('a broke, unsafe, polluted and jammed city gets specific advice in urgency order', () => {
  const w = home();
  w.money = -1234;
  w.transport.jam = 0.35;
  w.crimeRate = 100;
  w.smog = 80;
  const a = reports(w);
  assert.equal(a.finance.tone, 'bad');
  assert.match(a.finance.text, /1,234.*loan/i);
  assert.ok(Object.values(a).every((entry) => !entry.tool));
  assert.equal(a.safety.view, 'crime');
  assert.match(a.transport.text, /35%/);
  assert.equal(a.environment.view, 'pollution');
  w.fires.push({ i: idx(32, 32), left: 1 });
  const { safety } = reports(w);
  assert.equal(safety.tone, 'bad');
  assert.equal(safety.tool, undefined);
  assert.match(safety.text, /900/);
});

test('a young town gets streets, power and jobs before water or city services', () => {
  const w = createWorld(1, CORE);
  assert.equal(advise(w).find((a) => a.tool).tool, 'road');
  applyTool(w, T.road, 32, 32);
  assert.equal(advise(w).find((a) => a.tool).tool, 'wind');
  for (let x = 30; x <= 34; x++) {
    w.kind[idx(x, 33)] = KIND.RES;
    w.level[idx(x, 33)] = 1;
  }
  applyTool(w, T.wind, 31, 32);
  assert.equal(w.population, 20);
  const { planning, wellbeing, safety, utilities } = reports(w);
  assert.equal(planning.tool, 'indMid');
  assert.match(planning.text, /11 workers for 0 jobs/);
  assert.equal(wellbeing.tool, undefined);
  assert.equal(safety.tool, undefined);
  assert.equal(utilities.tool, undefined);
  w.money = 1000;
  assert.equal(reports(w).planning.tool, 'indLow');
});

function town() {
  const w = createWorld(1, CORE);
  applyTool(w, T.road, 32, 32);
  applyTool(w, T.coal, 31, 32);
  applyTool(w, T.watertower, 32, 33);
  w.population = 1000;
  w.jobs = 550;
  w.taxBase.r = 1000;
  w.money = 20000;
  return w;
}

test('a clinic needs both a cash reserve and a surplus covering funded upkeep', () => {
  const w = town();
  assert.equal(reports(w).wellbeing.tool, 'clinic');
  w.money = T.clinic.cost;
  let a = reports(w).wellbeing;
  assert.equal(a.tool, undefined);
  assert.match(a.text, /1,200.*reserve/);
  w.money = 20000;
  w.taxBase.r = 180;
  a = reports(w).wellbeing;
  assert.equal(a.tool, undefined);
  assert.match(a.text, /\$6 daily surplus/);
  w.funding.health = 50;
  assert.equal(reports(w).wellbeing.tool, 'clinic');
});

test('utilities give advance warning, scale the plant, and stop at the treasury limit', () => {
  const w = town();
  w.powerDemand = w.powerSupply - 18;
  const warning = reports(w).utilities;
  assert.equal(warning.tone, 'warn');
  assert.equal(warning.tool, 'coal');
  w.powerDemand = w.powerSupply + 1;
  w.money = T.solar.cost;
  assert.equal(reports(w).utilities.tool, 'solar');
  w.money = T.wind.cost;
  assert.equal(reports(w).utilities.tool, 'wind');
  w.money--;
  const shortage = reports(w).utilities;
  assert.equal(shortage.tool, undefined);
  assert.match(shortage.text, /Borrow/);
  w.loans = [1, 1, 1, 1];
  assert.match(reports(w).utilities.text, /Save.*500/);
  w.money = 20000;
  w.milestone = 4;
  w.powerDemand = 1500;
  assert.equal(reports(w).utilities.tool, 'coal'); // loan payments leave less than nuclear upkeep
  w.loans.length = 0;
  assert.equal(reports(w).utilities.tool, 'nuclear');
  w.powerDemand = 100;
  w.waterDemand = 300;
  assert.equal(reports(w).utilities.tool, 'pump');
  w.money = T.watertower.cost;
  assert.equal(reports(w).utilities.tool, 'watertower');
});

test('emergencies stay urgent but never offer unaffordable defenses', () => {
  const w = town();
  w.fires.push({ i: idx(32, 32), left: 2 });
  assert.equal(reports(w).safety.tool, 'fire');
  w.fires.length = 0;
  w.horde = { wave: 1 };
  assert.equal(reports(w).safety.tool, 'tower');
  w.money = 0;
  assert.equal(reports(w).safety.tool, undefined);
  w.horde = null;
  w.storm = { id: 'crab', health: 20 };
  const { safety } = reports(w);
  assert.equal(safety.tone, 'bad');
  assert.equal(safety.tool, undefined);
});

test('a cut line names the right repair and an alternative when broke', () => {
  const w = town();
  w.lines.push({ mode: 'train', id: 2, ok: false });
  assert.equal(reports(w).transport.tool, 'rail');
  w.money = 0;
  const { transport } = reports(w);
  assert.equal(transport.tool, undefined);
  assert.match(transport.text, /delete the line/);
});

test('finance chooses an adjustable cost, not a bigger department already at minimum', () => {
  const w = town();
  w.upkeep.police = 200;
  w.upkeep.health = 60;
  w.funding.police = 50;
  assert.match(reports(w).finance.text, /Health slider.*50%.*\$30/);
});

test('idle reserves fund a concrete need and surplus jobs call for homes', () => {
  const w = town();
  w.jobs = 1000;
  const { planning, finance } = reports(w);
  assert.equal(planning.tool, 'res');
  assert.match(planning.title, /more jobs than workers/i);
  assert.match(finance.text, /fire station/i);
});

test('a jam on an avenue does not prompt another avenue upgrade', () => {
  const w = town(), i = idx(32, 32);
  w.traffic[i] = 2000;
  w.transport.jam = 1;
  assert.equal(reports(w).transport.tool, 'avenue');
  w.level[i] = ROADF.AVENUE;
  const a = reports(w).transport;
  assert.notEqual(a.tool, 'avenue');
  assert.match(a.text, /bus/);
});

test('planning names the next unlocks, follows demand and gives landmark caps priority', () => {
  const w = town();
  w.milestone = 2;
  w.demand = { r: 0.2, c: 0.8, i: 0.3 };
  const { planning } = reports(w);
  assert.equal(planning.tool, 'com');
  assert.match(planning.text, /Town.*1,000.*University/);
  w.milestone = 4;
  for (const [z, tool] of [['r', 'stadium'], ['c', 'airport'], ['i', 'seaport']]) {
    w.capped[z] = true;
    assert.equal(reports(w).planning.tool, tool);
    w.capped[z] = false;
  }
});

test('inspect follows local road, power and water constraints and clears when a lot can grow', () => {
  const w = home(), i = idx(32, 32);
  const advice = () => inspect(w, 32, 32).advice;
  assert.equal(inspect(w, -1, 32), null);
  assert.equal(tileInfo(w, -1, 32), '');
  assert.match(advice()[0], /road/i);
  assert.match(advice()[1], /power/i);
  applyTool(w, T.road, 31, 32);
  assert.match(advice()[0], /power/i);
  applyTool(w, T.wind, 30, 32);
  assert.match(advice()[0], /water/i);
  applyTool(w, T.watertower, 31, 33);
  w.demand.r = 1;
  w.landValue[i] = landNeed(KIND.RES, 2);
  assert.deepEqual(advice(), []);
  w.powerSpare[w.powerGrid[i]] = ECON.powerUse[2] - ECON.powerUse[1] - 1;
  w.waterSpare[w.waterGrid[i]] = ECON.waterUse[2] - 1;
  w.landValue[i] = 12;
  w.capped.r = true;
  w.demand.r = -0.1;
  const blocked = advice();
  assert.match(blocked[0], /power grid full/i);
  assert.match(blocked[1], /water grid full/i);
  assert.match(blocked[2], new RegExp(`12.*${landNeed(KIND.RES, 2)}`));
  assert.match(blocked[3], /stadium/i);
  assert.match(blocked[4], /demand/i);
  w.density[i] = DENSITY.LIGHT;
  assert.match(advice()[0], /density/i);
  assert.match(tileInfo(w, 32, 32), /Homes.*light/);
});

test('inspect distinguishes wells from dry homes and identifies all four services', () => {
  const w = home(2), i = idx(32, 32);
  w.services[i] = Object.values(SERVICE).reduce((bits, s) => bits | s.bit, 0);
  w.crime[i] = 80;
  assert.match(tileInfo(w, 32, 32), /no water.*school and clinic.*high crime/);
  const { rows } = inspect(w, 32, 32);
  assert.match(rows.find(([key]) => key === 'Services')[1], /School.*Clinic.*Police.*Fire/);
  assert.deepEqual(rows.find(([key]) => key === 'Water'), ['Water', 'No', 'bad']);
  w.level[i] = 1;
  assert.doesNotMatch(tileInfo(w, 32, 32), /no water/);
});

test('identical homes on better land raise more tax', () => {
  const w = home();
  w.terrain.fill(TERRAIN.GRASS); // no lake or woodland to lift either home
  w.kind[idx(42, 32)] = KIND.RES;
  w.level[idx(42, 32)] = 1;
  assert.ok(applyTool(w, T.park, 31, 32));
  const tax = (x) => parseFloat(Object.fromEntries(inspect(w, x, 32).rows).Tax.slice(1));
  assert.ok(tax(32) > tax(42));
});

test('funded reach, building-specific coverage and upkeep agree with the service on the map', () => {
  const w = home();
  w.funding.fire = 50;
  applyTool(w, T.road, 31, 32);
  applyTool(w, T.wind, 30, 32);
  applyTool(w, T.fire, 31, 33);
  const rows = Object.fromEntries(inspect(w, 31, 33).rows);
  assert.equal(rows.Status, 'Open');
  assert.equal(rows.Reach, `${reachOf(w, KIND.FIRE)} tiles`);
  assert.equal(rows['Residents served'], String(w.population));
  assert.equal(rows.Upkeep, `$${(ECON.upkeep[KIND.FIRE] / 2).toFixed(2)}/day`);
});

test('every part of a landmark inspects the same building, including fire and road access', () => {
  const w = createWorld(1, CORE);
  w.terrain.fill(TERRAIN.GRASS);
  w.milestone = 3;
  assert.ok(applyTool(w, T.stadium, 32, 32));
  assert.ok(applyTool(w, T.road, 34, 33));
  assert.ok(applyTool(w, T.wind, 35, 33));
  w.fires.push({ i: idx(32, 33), left: 4 });
  const anchor = inspect(w, 31, 31);
  assert.equal(anchor.i, idx(31, 31));
  assert.deepEqual(inspect(w, 33, 33), anchor);
  assert.match(tileInfo(w, 31, 31), /Stadium.*open.*burning/);
});
