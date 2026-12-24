import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIZE, N, idx, KIND, TERRAIN, isZone, TOOL_BY_ID as T, ECON, FUNDING, LOAN, HISTORY, DISASTER, DAYS_PER_MONTH,
} from '../src/sim/constants.js';
import { createWorld, applyTool, nameCity, setTax } from '../src/sim/world.js';
import { addLine, load } from '../src/sim/transport.js';
import { budget, tick, setFunding, setPolicy, takeLoan, repayLoan, payoff } from '../src/sim/sim.js';
import { deserialize, serialize, isOlderSave, UPGRADE_GRANT } from '../src/sim/save.js';
import { createCity } from '../src/sim/starter.js';
import { beside } from '../src/sim/wishes.js';

const CORE = [0, 0]; // puts the always-open centre at (32, 32), whatever the map size

const cents = (n) => Math.round(n * 100) / 100;
const encode = (bytes) => btoa(String.fromCharCode(...bytes));

// Full light zones hold steady at 20 residents and 11 jobs, all filled.
function district() {
  const w = createWorld(7, CORE);
  for (let x = 27; x <= 36; x++) {
    assert.ok(applyTool(w, T.road, x, 32));
    if (x === 32 || x === 33) continue;
    assert.ok(applyTool(w, x < 32 ? T.resLow : x === 34 ? T.comLow : T.indLow, x, 31));
    w.level[idx(x, 31)] = 1;
  }
  for (const [x, tool] of [[29, T.school], [30, T.clinic], [31, T.police], [32, T.fire], [33, T.watertower], [34, T.wind]])
    assert.ok(applyTool(w, tool, x, 33));
  return w;
}

test('the itemized forecast matches the day charged to the treasury', () => {
  const w = district();
  setTax(w, 8, 'r');
  setTax(w, 10, 'c');
  setTax(w, 12, 'i');
  for (const [id, rate] of Object.entries({ police: 90, fire: 50, education: 120, health: 110, roads: 80 }))
    assert.ok(setFunding(w, id, rate).ok);
  assert.ok(addLine(w, 'bus', [idx(27, 32), idx(36, 32)]).ok);
  assert.ok(setPolicy(w, 'watch', true).ok);
  assert.ok(takeLoan(w).ok);
  const b = budget(w), cash = w.money;
  assert.ok(w.taxBase.r > w.population, 'valuable land raises the residential tax base');
  assert.deepEqual([b.taxR, b.taxC, b.taxI], [cents(w.taxBase.r * 0.08), 0.24, 0.77]);
  assert.equal(b.taxes, cents(b.taxR + b.taxC + b.taxI));
  assert.equal(b.general, 3); // a turbine and a water tower
  assert.deepEqual(b.departments, { police: 7.2, fire: 3.5, education: 4.8, health: 6.6, roads: 0.4 });
  assert.equal(b.upkeep, cents(Object.values(b.departments).reduce((sum, n) => sum + n, b.general)));
  assert.equal(b.policies, 0.12);
  assert.equal(b.loans, LOAN.daily);
  assert.equal(b.income, cents(b.taxes + b.fares));
  assert.equal(b.expenses, cents(b.upkeep + b.policies + b.loans + b.vehicles + b.wear));
  tick(w);
  assert.deepEqual([w.income, w.expenses, w.money], [b.income, b.expenses, cents(cash + b.net)]);
  assert.equal(b.net, cents(b.income - b.expenses));
});

test('funding rounds, clamps and changes reach and road capacity while paused', () => {
  const w = district(), cash = w.money;
  budget(w);
  const rev = w.rev, road = idx(32, 32), busy = load(w, road);
  assert.equal(w.policeResidents, 20);
  assert.equal(setFunding(w, 'constructor', 100).ok, false);
  assert.equal(setFunding(w, 'fire', NaN).ok, false);
  assert.ok(setFunding(w, 'police', 0).ok);
  assert.equal(w.rev, rev + 1);
  assert.equal(w.funding.police, FUNDING.min);
  assert.equal(w.policeResidents, 16);
  assert.ok(setFunding(w, 'police', 200).ok);
  assert.equal(w.funding.police, FUNDING.max);
  assert.equal(w.policeResidents, 20);
  assert.ok(setFunding(w, 'roads', 76).ok);
  assert.equal(w.funding.roads, 80);
  assert.ok(load(w, road) > busy);
  assert.equal(w.transportRev, w.rev);
  assert.deepEqual([w.money, w.day], [cash, 0]);
});

test('a loan pays out once and charges through its last day, not the day after', () => {
  const w = createWorld(1, CORE), cash = w.money;
  w.disasters.random = false;
  assert.ok(takeLoan(w).ok);
  assert.equal(w.money, cash + LOAN.amount);
  for (let day = 1; day < LOAN.days; day++) tick(w);
  assert.deepEqual(w.loans, [1]);
  assert.equal(budget(w).loans, LOAN.daily);
  assert.ok(tick(w).some((e) => e.type === 'info' && /loan/i.test(e.text)));
  assert.deepEqual(w.loans, []);
  assert.equal(w.expenses, LOAN.daily);
  assert.equal(budget(w).loans, 0);
  tick(w);
  assert.equal(w.money, cash + LOAN.amount - LOAN.days * LOAN.daily);
});

test('borrowing has a limit and early payoff clears only the oldest remaining principal', () => {
  const w = createWorld(1, CORE);
  assert.equal(repayLoan(w).ok, false);
  assert.ok(takeLoan(w).ok);
  tick(w);
  for (let n = 1; n < LOAN.max; n++) assert.ok(takeLoan(w).ok);
  const cash = w.money;
  assert.equal(takeLoan(w).ok, false);
  assert.equal(w.money, cash);
  assert.equal(budget(w).loans, LOAN.max * LOAN.daily);
  const due = Math.ceil(LOAN.amount * (LOAN.days - 1) / LOAN.days);
  assert.equal(payoff(LOAN.days - 1), due);
  assert.equal(payoff(0), 0);
  w.money = due - 0.01;
  assert.equal(repayLoan(w).ok, false);
  assert.equal(w.money, due - 0.01);
  w.money = due;
  assert.ok(repayLoan(w).ok);
  assert.equal(w.money, 0);
  assert.deepEqual(w.loans, Array(LOAN.max - 1).fill(LOAN.days));
});

test('monthly history records the closing balance and last payment, dropping the oldest row at the limit', () => {
  const w = district();
  w.loans = [DAYS_PER_MONTH];
  for (let d = 1; d < DAYS_PER_MONTH; d++) tick(w);
  assert.deepEqual(w.history, []);
  const net = budget(w).net;
  tick(w);
  const row = [w.population, w.jobs, w.money, net, w.happiness, w.crimeRate, w.smog, w.transport.commute, w.land];
  assert.deepEqual(w.history, [row]);
  assert.equal(budget(w).net, cents(net + LOAN.daily));
  w.disasters.random = false;
  for (let month = 1; month <= HISTORY.months; month++) {
    w.day += DAYS_PER_MONTH - 1;
    tick(w);
  }
  assert.equal(w.history.length, HISTORY.months);
  assert.equal(w.history[0][2], cents(row[2] + budget(w).net));
  assert.equal(w.history.at(-1)[2], w.money);
});

test('v1 and v2 towns inherit their tax, a quiet year and one upgrade grant', () => {
  const w = createWorld(9, CORE);
  w.day = 820;
  const old = JSON.parse(serialize(w));
  for (const key of ['density', 'name', 'taxes', 'funding', 'loans', 'history', 'fires', 'storm', 'disasters']) delete old[key];
  old.alerts = { power: 12, money: 109 };
  assert.equal(isOlderSave('bad JSON'), false);
  assert.equal(UPGRADE_GRANT, 6000);
  for (const v of [1, 2]) {
    const text = JSON.stringify({ ...old, v, taxRate: 13 });
    assert.equal(isOlderSave(text), true);
    const loaded = deserialize(text);
    assert.deepEqual(loaded.taxes, { r: 13, c: 13, i: 13 });
    assert.equal(loaded.money, w.money + UPGRADE_GRANT);
    assert.deepEqual(loaded.disasters, { random: true, safe: w.day + DISASTER.quietDays });
    for (const key of ['density', 'name', 'funding', 'loans', 'history', 'fires', 'storm']) assert.deepEqual(loaded[key], w[key]);
    const upgraded = serialize(loaded);
    assert.equal(isOlderSave(upgraded), false);
    assert.equal(deserialize(upgraded).money, loaded.money);
    for (const taxRate of [undefined, -1, 1.5, 21]) assert.throws(() => deserialize(JSON.stringify({ ...old, v, taxRate })), /tax/);
  }
});

const storm = { id: 'crab', x: 12, y: 11, tx: 31, ty: 32, left: 7, health: 8, lost: 2, prize: DISASTER.crabReward };

test('a named city resumes identically mid-fire and mid-storm with active debt and monthly records', () => {
  const w = district();
  nameCity(w, 'Lake View');
  setTax(w, 13, 'i');
  setFunding(w, 'fire', 60);
  takeLoan(w);
  for (let d = 0; d < DAYS_PER_MONTH; d++) tick(w);
  w.fires = [{ i: idx(27, 31), left: 3 }];
  w.storm = { ...storm };
  w.disasters = { random: false, safe: 600 };
  Object.assign(w.alerts, { water: 9, crime: 80, needs: 72 });
  const loaded = deserialize(serialize(w));
  assert.deepEqual(loaded, w);
  for (let d = 0; d < storm.left; d++) assert.deepEqual(tick(loaded), tick(w));
  assert.deepEqual(loaded, w);
});

test('damaged city finances, history, alerts and disaster state are rejected', () => {
  const w = district(), good = JSON.parse(serialize(w));
  const bad = (key, value) => assert.throws(() => deserialize(JSON.stringify({ ...good, [key]: value })), new RegExp(key));
  for (const key of ['name', 'density', 'taxes', 'funding', 'loans', 'history', 'fires', 'storm', 'disasters']) bad(key, undefined);
  bad('name', 123);
  bad('name', 'x'.repeat(25));
  for (const r of [-1, 1.5, '9', ECON.maxTax + 1, undefined]) bad('taxes', { ...good.taxes, r });
  for (const roads of [40, 95, 130, '100', undefined]) bad('funding', { ...good.funding, roads });
  for (const loans of [[0], [1.5], [LOAN.days + 1], Array(LOAN.max + 1).fill(1)]) bad('loans', loans);
  const row = Array(HISTORY.keys.length).fill(1);
  for (const history of [[row.slice(1)], [[...row.slice(1), null]], Array(HISTORY.months + 1).fill(row)]) bad('history', history);
  const fire = { i: 5, left: 1 };
  for (const fires of [[fire, fire], [{ i: N, left: 1 }], [{ i: 1, left: 0 }], [{ i: 1, left: DISASTER.burnDays + 1 }],
    Array.from({ length: DISASTER.maxFires + 1 }, (_, i) => ({ i, left: 1 }))]) bad('fires', fires);
  for (const patch of [{ id: 'quake' }, { x: SIZE }, { y: -1 }, { tx: 0.5 }, { ty: undefined }, { left: 0 }, { left: 41 },
    { health: 0 }, { health: DISASTER.crabHealth + 1 }, { lost: -1 }, { id: 'tornado' }, { prize: 1e9 }]) bad('storm', { ...storm, ...patch });
  bad('day', Number.MAX_SAFE_INTEGER);
  bad('money', 1e308);
  bad('disasters', { random: 0, safe: 1 });
  bad('disasters', { random: true, safe: -1 });
  for (const id of ['water', 'needs', 'crime']) bad('alerts', { ...good.alerts, [id]: -1 });
});

test('only complete buildings and levels within the tile’s own limit survive a save', () => {
  const w = district();
  w.terrain.fill(TERRAIN.GRASS);
  w.money = 20000;
  w.milestone = 4;
  assert.ok(applyTool(w, T.airport, 25, 21));
  assert.equal(w.level[idx(27, 23)], 15);
  assert.ok(applyTool(w, T.res, 27, 31));
  w.level[idx(27, 31)] = 2;
  assert.ok(applyTool(w, T.resLow, 27, 31));
  assert.equal(w.level[idx(27, 31)], 2, 'existing homes can stand above their new density limit');
  assert.deepEqual(deserialize(serialize(w)).level, w.level);
  const good = JSON.parse(serialize(w));
  const reject = (key, i, value) => {
    const bytes = w[key].slice();
    bytes[i] = value;
    assert.throws(() => deserialize(JSON.stringify({ ...good, [key]: encode(bytes) })), /damaged/);
  };
  reject('kind', idx(26, 21), KIND.NONE);
  reject('level', idx(27, 23), 14);
  reject('level', idx(24, 20), 1);
  reject('density', idx(27, 31), 3);
  reject('density', idx(27, 32), 1);
  reject('level', idx(27, 31), 4);
  reject('level', idx(27, 32), 8);
  reject('level', idx(31, 33), 1);
  w.terrain[idx(30, 30)] = TERRAIN.WATER;
  w.kind[idx(30, 30)] = KIND.RUBBLE;
  assert.throws(() => deserialize(serialize(w)), /terrain/);
});

test('a new game starts as a grown, solvent town with connected water and emergency services', () => {
  for (const seed of [1, 3, 9, 958199]) { // 958199 once put a coal plant where it could not reach the grid
    const w = createCity(seed);
    assert.ok(w.population > 1000, `seed ${seed}: population ${w.population}`);
    assert.ok(w.income > w.expenses && budget(w).net > 0, `seed ${seed}: runs at a loss`);
    assert.ok(w.happiness >= 62, `seed ${seed}: happiness ${w.happiness} leaves no room above the 55% City Hall soon asks for`);
    assert.ok(w.powerSupply >= w.powerDemand, `seed ${seed}: brownout`);
    assert.ok(w.waterSupply >= 900 && w.waterSupply >= w.waterDemand, `seed ${seed}: short of water`);
    assert.equal(w.dry, 0);
    for (const kind of [KIND.POLICE, KIND.FIRE]) {
      const i = w.kind.indexOf(kind);
      assert.equal(w.operating[kind], 1);
      assert.equal(i, w.kind.lastIndexOf(kind));
      assert.ok(beside(w.kind, i, KIND.ROAD));
      assert.ok(Math.hypot(i % SIZE - SIZE / 2, Math.floor(i / SIZE) - SIZE / 2) <= 5);
    }
    for (let i = 0; i < N; i++) {
      const k = w.kind[i];
      if (isZone(k) || k === KIND.PUMP || k === KIND.WATERTOWER || k === KIND.POLICE || k === KIND.FIRE)
        assert.equal(w.powered[i], 1, `seed ${seed}: no power at ${i}`);
      if (k === KIND.PUMP || k === KIND.WATERTOWER) assert.equal(w.waterGrid[i], w.waterGrid[idx(SIZE / 2, SIZE / 2)]);
    }
    assert.deepEqual([w.day, w.money], [0, ECON.startMoney]);
    assert.deepEqual([w.history, w.loans, w.fires, w.storm], [[], [], [], null]);
    assert.deepEqual(w.disasters, { random: true, safe: DISASTER.quietDays });
    for (const topic of ['water', 'needs', 'crime']) assert.equal(w.alerts[topic], DAYS_PER_MONTH);
    assert.deepEqual(deserialize(serialize(w)).level, w.level);
  }
});
