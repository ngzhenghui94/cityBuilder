import test from 'node:test';
import assert from 'node:assert/strict';
import { SIZE, idx, TERRAIN, KIND, TOOL_BY_ID as T, ECON } from '../src/sim/constants.js';
import { createWorld, applyTool, recompute } from '../src/sim/world.js';
import { tileInfo } from '../src/sim/inspect.js';
import { tick } from '../src/sim/sim.js';
import { serialize, deserialize } from '../src/sim/save.js';

function meadow() {
  const w = createWorld(1);
  w.terrain.fill(TERRAIN.GRASS);
  return w;
}

function zone(w, x, y, level, kind = KIND.RES) {
  const i = idx(x, y);
  w.kind[i] = kind;
  w.level[i] = level;
  return i;
}

test('school reach includes the fifth Manhattan tile, clips at the map edge and never stacks', () => {
  const w = meadow();
  const edge = zone(w, 2, 3, 2), outside = zone(w, 3, 3, 1);
  applyTool(w, T.wind, 0, 1);
  applyTool(w, T.road, 0, 2);
  const base = w.landValue[edge];
  assert.ok(applyTool(w, T.school, 0, 0));
  assert.equal(w.services[edge], 1);
  assert.equal(w.services[outside], 0);
  assert.equal(w.services[idx(SIZE - 1, 0)], 0);
  assert.equal(w.schoolResidents, ECON.housing[2]);
  assert.equal(w.landValue[edge], base + 25);
  assert.ok(applyTool(w, T.school, 1, 1));
  assert.equal(w.landValue[edge], base + 25);
  assert.equal(w.schoolResidents, w.population);
  applyTool(w, T.bulldoze, 1, 1);
  assert.equal(w.schoolResidents, ECON.housing[2]);
});

test('clinic happiness follows the share of residents served, not lots or clinic count', () => {
  const w = meadow();
  zone(w, 30, 29, 1);
  zone(w, 40, 29, 1);
  applyTool(w, T.wind, 40, 30);
  applyTool(w, T.wind, 30, 30);
  applyTool(w, T.road, 30, 31);
  const base = w.happiness;
  applyTool(w, T.clinic, 29, 30);
  applyTool(w, T.clinic, 31, 30);
  assert.equal(w.clinicResidents, ECON.housing[1]);
  assert.equal(w.happiness, base + 6);
  w.level[idx(30, 29)] = 2;
  recompute(w);
  assert.equal(w.clinicResidents, ECON.housing[2]);
  const bonus = Math.round(12 * ECON.housing[2] / w.population);
  assert.equal(w.happiness, base + bonus - 6); // one of the two buildings needs mains water
  applyTool(w, T.bulldoze, 40, 29);
  const full = w.happiness;
  applyTool(w, T.bulldoze, 29, 30);
  applyTool(w, T.bulldoze, 31, 30);
  assert.equal(w.happiness, full - 12);
});

function neighbourhood() {
  const w = meadow();
  zone(w, 30, 29, 1);
  assert.ok(applyTool(w, T.school, 31, 30));
  assert.ok(applyTool(w, T.clinic, 29, 30));
  applyTool(w, T.wind, 30, 30);
  applyTool(w, T.road, 30, 31);
  return w;
}

test('both services require power and a road within two tiles; closed buildings still cost money', () => {
  const w = neighbourhood(), home = idx(30, 29);
  assert.equal(w.services[home], 3);
  assert.match(tileInfo(w, 30, 29), /school and clinic/);
  assert.equal(w.powerDemand, ECON.powerUse[1]);
  tick(w, { transport: false });
  assert.equal(w.expenses, ECON.upkeep[KIND.WIND] + ECON.upkeep[KIND.ROAD] + 10);
  applyTool(w, T.bulldoze, 30, 31);
  assert.equal(w.services[home], 0);
  assert.match(tileInfo(w, 31, 30), /closed.*road/);
  tick(w, { transport: false });
  assert.equal(w.expenses, ECON.upkeep[KIND.WIND] + 10);
  applyTool(w, T.road, 30, 31);
  assert.equal(w.services[home], 3);
  applyTool(w, T.bulldoze, 30, 30);
  assert.equal(w.services[home], 0);
  assert.equal(w.schoolResidents, 0);
  assert.equal(w.clinicResidents, 0);
  assert.match(tileInfo(w, 29, 30), /closed.*no power/);
  applyTool(w, T.bulldoze, 29, 30);
  tick(w, { transport: false });
  assert.equal(w.expenses, ECON.upkeep[KIND.ROAD] + 4);
});

test('save round trip rebuilds coverage and resident totals from service buildings', () => {
  const w = neighbourhood();
  const loaded = deserialize(serialize(w));
  assert.deepEqual(loaded.services, w.services);
  assert.equal(loaded.schoolResidents, ECON.housing[1]);
  assert.equal(loaded.clinicResidents, ECON.housing[1]);
  applyTool(loaded, T.bulldoze, 31, 30);
  assert.equal(loaded.services[idx(30, 29)], 2);
});

test('a full grid cannot borrow distant spare power until the grids connect', () => {
  const w = meadow();
  const lot = zone(w, 30, 29, 0);
  applyTool(w, T.wind, 30, 30);
  applyTool(w, T.wind, 28, 30);
  for (let x = 30; x <= 34; x++) {
    w.kind[idx(x, 31)] = KIND.ROAD;
    zone(w, x, 32, x === 34 ? 1 : 2, KIND.COM);
  }
  recompute(w);
  assert.equal(w.powered[lot], 1);
  assert.equal(w.powerDemand, ECON.power[KIND.WIND]);
  assert.ok(w.powerSupply > w.powerDemand);
  w.rng = 7; // the first roll grows a high-demand empty lot if power permits
  const events = tick(w, { transport: false });
  assert.equal(w.level[lot], 0);
  assert.ok(events.some((e) => e.type === 'warning' && /local grid/.test(e.text)));
  applyTool(w, T.road, 29, 30);
  w.rng = 7;
  tick(w, { transport: false });
  assert.equal(w.level[lot], 1);
  assert.equal(w.powered[idx(34, 32)], 1);
});
