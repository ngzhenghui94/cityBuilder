import test from 'node:test';
import assert from 'node:assert/strict';
import { SIZE, idx, TERRAIN, KIND, DENSITY, ECON, MAX_LEVEL, SERVICE, TRAFFIC, TOOL_BY_ID as T } from '../src/sim/constants.js';
import { createWorld, nameCity, applyTool, canPlace, wreck, recompute, maxLevel, setTax } from '../src/sim/world.js';
import { addLine, load } from '../src/sim/transport.js';
import { setFunding } from '../src/sim/sim.js';

function meadow() {
  const w = createWorld(1);
  w.terrain.fill(TERRAIN.GRASS);
  w.kind.fill(KIND.NONE);
  w.money = 1e6;
  recompute(w);
  return w;
}

function block(w, kind, x, y, width, height) {
  for (let row = y; row < y + height; row++) {
    w.kind.fill(kind, idx(x, row), idx(x + width, row));
    w.level.fill(MAX_LEVEL, idx(x, row), idx(x + width, row));
  }
}

test('city names collapse whitespace, stop at 24 characters and ignore blank edits', () => {
  const w = meadow();
  nameCity(w, '  The   City\n of Long Street and Gardens  ');
  nameCity(w, ' \t ');
  assert.equal(w.name, 'The City of Long Street');
});

test('rezoning changes the growth limit and land value, not the existing building', () => {
  const w = meadow(), i = idx(10, 10);
  assert.ok(applyTool(w, T.res, 10, 10));
  assert.equal(maxLevel(w, i), MAX_LEVEL);
  w.level[i] = 2;
  assert.ok(applyTool(w, T.resMid, 10, 10));
  assert.equal(maxLevel(w, i), 2);
  const money = w.money, land = w.landValue[i];
  assert.ok(applyTool(w, T.resLow, 10, 10));
  assert.equal(w.money, money - T.resLow.cost);
  assert.equal(w.landValue[i], land + 15);
  assert.equal(maxLevel(w, i), 1);
  assert.equal(w.level[i], 2);
  assert.equal(canPlace(w, T.resLow, 10, 10).reason, 'already zoned like this');
  assert.equal(canPlace(w, T.comLow, 10, 10).reason, 'occupied');
  assert.ok(wreck(w, i));
  assert.equal(w.level[i], 0);
  assert.equal(w.kind[i], KIND.RES);
  assert.equal(w.density[i], DENSITY.LIGHT);
  assert.equal(wreck(w, i), false);
  assert.ok(applyTool(w, T.bulldoze, 10, 10));
  assert.equal(w.density[i], 0);
});

test('a solar farm fits exactly at the map edge and can be wrecked or demolished from any part', () => {
  const w = meadow(), edge = SIZE - 2;
  const parts = [idx(edge, edge), idx(edge + 1, edge), idx(edge, edge + 1), idx(edge + 1, edge + 1)];
  assert.equal(canPlace(w, T.solar, edge + 1, edge).reason, 'needs 2 × 2 free tiles');
  assert.ok(applyTool(w, T.trees, edge, edge));
  assert.equal(w.terrain[parts[0]], TERRAIN.FOREST);
  assert.equal(canPlace(w, T.trees, edge, edge).reason, 'trees need bare grass');
  assert.equal(canPlace(w, T.solar, edge, edge).cost, T.solar.cost + ECON.forestClearCost);
  for (const i of parts) {
    assert.ok(applyTool(w, T.solar, edge, edge));
    assert.deepEqual(parts.map((j) => w.level[j]), [0, 1, 2, 3]);
    assert.equal(w.powerSupply, ECON.power[KIND.SOLAR]);
    assert.equal(w.upkeep.general, ECON.upkeep[KIND.SOLAR]);
    const rev = w.rev;
    assert.ok(wreck(w, i));
    assert.equal(w.rev, rev);
    assert.ok(parts.every((j) => w.kind[j] === KIND.RUBBLE && !w.level[j]));
    assert.equal(wreck(w, i), false);
    assert.equal(canPlace(w, T.solar, edge, edge).cost, T.solar.cost + parts.length * T.bulldoze.cost);
    assert.ok(applyTool(w, T.solar, edge, edge));
    w.money = -1;
    assert.ok(applyTool(w, T.bulldoze, i % SIZE, Math.floor(i / SIZE)));
    assert.equal(w.money, -1 - parts.length * T.bulldoze.cost);
    assert.ok(parts.every((j) => w.kind[j] === KIND.NONE && !w.level[j]));
    w.money = 1e6;
  }
});

test('wrecked roads drop stops but keep the mains until bulldozed; bridges leave open water', () => {
  const w = meadow(), road = idx(12, 10), home = idx(13, 10);
  applyTool(w, T.wind, 10, 10);
  applyTool(w, T.watertower, 10, 11);
  applyTool(w, T.road, 11, 10);
  applyTool(w, T.road, 12, 10);
  applyTool(w, T.res, 13, 10);
  assert.ok(addLine(w, 'bus', [road - 1, road]).ok);
  assert.ok(w.powered[home] && w.watered[home]);
  assert.ok(wreck(w, road));
  recompute(w);
  assert.equal(w.lines.length, 0);
  assert.ok(w.powered[home] && w.watered[home], 'mains run on under the rubble');
  const money = w.money;
  assert.ok(applyTool(w, T.road, 12, 10));
  assert.equal(w.money, money - T.road.cost - T.bulldoze.cost);
  assert.ok(applyTool(w, T.bulldoze, 12, 10));
  assert.deepEqual([w.powerGrid[home], w.waterGrid[home]], [0, 0]);
  assert.ok(applyTool(w, T.road, 12, 10));
  assert.ok(w.powered[home] && w.watered[home]);
  w.terrain[road] = TERRAIN.WATER;
  assert.ok(wreck(w, road));
  assert.equal(w.kind[road], KIND.NONE);
});

test('gifts are locked by rank and limited to one standing building', () => {
  const w = meadow();
  assert.equal(canPlace(w, T.mayor, 10, 10).reason, 'unlocks at Town (1,000 residents)');
  w.milestone = T.mayor.rank;
  const base = w.happiness;
  assert.ok(applyTool(w, T.mayor, 10, 10));
  assert.equal(w.happiness, base + 2);
  assert.equal(canPlace(w, T.mayor, 15, 15).reason, 'the city already has one');
  assert.ok(applyTool(w, T.bulldoze, 11, 11));
  assert.ok(applyTool(w, T.mayor, 15, 15));
});

test('a port needs three clear rows of land and a shore along an edge, not a corner', () => {
  const w = meadow();
  w.milestone = T.seaport.rank;
  assert.equal(canPlace(w, T.seaport, 0, 0).reason, 'needs 3 × 3 free tiles');
  w.terrain[idx(8, 8)] = TERRAIN.WATER;
  assert.equal(canPlace(w, T.seaport, 10, 10).reason, 'must touch a river or lake');
  w.terrain[idx(8, 9)] = TERRAIN.WATER;
  assert.equal(canPlace(w, T.seaport, 9, 10).reason, 'needs 3 × 3 free tiles');
  assert.ok(applyTool(w, T.seaport, 10, 10));
  assert.equal(w.kind[idx(11, 11)], KIND.SEAPORT);
  assert.equal(w.level[idx(11, 11)], 8);
  assert.ok(w.pollution[idx(10, 10)] > 0);
});

test('water runs short at the far end even with spare water on another grid', () => {
  const w = meadow();
  const supply = ECON.water[KIND.WATERTOWER], use = ECON.waterUse[MAX_LEVEL];
  const served = Math.floor(supply / use), far = 12 + served;
  block(w, KIND.RES, 12, 10, served + 1, 1);
  applyTool(w, T.road, 11, 10);
  applyTool(w, T.watertower, 10, 10);
  applyTool(w, T.watertower, far + 2, 10);
  assert.equal(w.waterSupply, 2 * supply);
  assert.equal(w.waterDemand, (served + 1) * use);
  assert.equal(w.watered[idx(far - 1, 10)], 1);
  assert.equal(w.watered[idx(far, 10)], 0);
  assert.equal(w.dry, 1);
  assert.equal(w.waterSpare[w.waterGrid[idx(far, 10)]], 0);
  assert.ok(applyTool(w, T.road, far + 1, 10));
  assert.equal(w.dry, 0);
  assert.equal(w.waterSpare[w.waterGrid[idx(far, 10)]], w.waterSupply - w.waterDemand);
});

test('pumps need shore and power, but not a road', () => {
  const w = meadow();
  assert.equal(canPlace(w, T.pump, 10, 10).reason, 'must touch a river or lake');
  w.terrain[idx(9, 10)] = TERRAIN.WATER;
  assert.ok(applyTool(w, T.pump, 10, 10));
  assert.equal(w.waterSupply, 0);
  assert.ok(applyTool(w, T.wind, 10, 11));
  assert.equal(w.waterSupply, ECON.water[KIND.PUMP]);
  assert.ok(applyTool(w, T.bulldoze, 10, 11));
  assert.equal(w.waterSupply, 0);
  assert.equal(w.watered[idx(10, 10)], 0);
});

test('police reduce crime and restore land value only inside their funded reach', () => {
  const w = meadow(), home = idx(29, 20);
  block(w, KIND.RES, 27, 18, 5, 4);
  applyTool(w, T.wind, 20, 21);
  applyTool(w, T.road, 20, 22);
  const crime = w.crime[home], land = w.landValue[home];
  assert.ok(applyTool(w, T.police, 20, 20));
  assert.ok(w.services[home] & SERVICE[KIND.POLICE].bit);
  assert.ok(w.policeResidents > 0);
  assert.ok(w.crime[home] < crime && w.landValue[home] > land);
  assert.ok(setFunding(w, 'police', 50).ok);
  assert.equal(w.policeResidents, 0);
  assert.equal(w.crime[home], crime);
  assert.equal(w.landValue[home], land);
});

test('funding scales road capacity while bare renderer worlds retain normal capacity', () => {
  const w = meadow(), i = idx(30, 30);
  applyTool(w, T.road, 30, 30);
  w.traffic[i] = TRAFFIC.cap[0];
  assert.equal(load(w, i), 1);
  assert.equal(load({ traffic: w.traffic, level: w.level }, i), 1);
  w.funding.roads = 50;
  assert.ok(load(w, i) > 1);
  w.funding.roads = 120;
  assert.ok(load(w, i) < 1);
});

test('shop growth resumes when an airport has power and road access on opposite edges', () => {
  const w = meadow();
  w.milestone = T.airport.rank;
  block(w, KIND.RES, 5, 5, 16, 11);
  block(w, KIND.COM, 5, 16, 9, 5);
  assert.ok(applyTool(w, T.airport, 42, 42));
  assert.ok(applyTool(w, T.wind, 41, 40));
  assert.ok(w.capped.c);
  assert.equal(w.demand.c, 0);
  assert.ok(applyTool(w, T.road, 45, 44));
  assert.equal(w.roadAccess[idx(41, 41)], 0);
  assert.equal(w.operating[KIND.AIRPORT], 1);
  assert.equal(w.capped.c, false);
  assert.ok(w.demand.c > 0);
  assert.ok(applyTool(w, T.bulldoze, 41, 40));
  assert.ok(w.capped.c);
});

test('changing one tax affects only its own demand', () => {
  const w = meadow(), before = { ...w.demand };
  for (const zone of ['r', 'c', 'i']) {
    setTax(w, ECON.maxTax, zone);
    assert.ok(w.demand[zone] < before[zone]);
    for (const other of ['r', 'c', 'i']) if (other !== zone) assert.equal(w.demand[other], before[other]);
    setTax(w, ECON.defaultTax);
  }
});
