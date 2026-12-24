import test from 'node:test';
import assert from 'node:assert/strict';
import { N, idx, TERRAIN, KIND, ROADF, TOOL_BY_ID as T, MODES, ECON } from '../src/sim/constants.js';
import { createWorld, canPlace, applyTool, recompute } from '../src/sim/world.js';
import { tick } from '../src/sim/sim.js';
import { serialize, deserialize } from '../src/sim/save.js';
import { updateTransport, addLine, removeLine, setVehicles, railLink, load, route, wear } from '../src/sim/transport.js';

// Grass everywhere, plenty of money, a street along y = 32 from homes in the west to industry in the east.
function corridor({ homes = [10, 16], rows = [30, 31, 33, 34] } = {}) {
  const w = createWorld(1);
  w.terrain.fill(TERRAIN.GRASS);
  w.money = 1e7;
  recompute(w);
  for (let x = 8; x <= 48; x++) applyTool(w, T.road, x, 32);
  for (const y of rows) {
    for (let x = homes[0]; x <= homes[1]; x++) applyTool(w, T.res, x, y);
    for (let x = 40; x <= 46; x++) applyTool(w, T.ind, x, y);
  }
  for (let i = 0; i < N; i++) if (w.kind[i] === KIND.RES || w.kind[i] === KIND.IND) w.level[i] = 3;
  recompute(w);
  updateTransport(w);
  return w;
}
const at = (x, y) => idx(x, y);

test('commuters drive from homes to jobs and load the roads in between', () => {
  const w = corridor();
  assert.ok(w.traffic[at(28, 32)] > 0, 'the street between homes and jobs carries traffic');
  assert.equal(w.traffic[at(8, 32)], 0, 'nobody drives out past the last homes');
  assert.ok(w.transport.cars > 100 && w.transport.commute > 10, JSON.stringify(w.transport));
  assert.equal(w.transport.stranded, 0);
});

test('an avenue carries more than a road, and upgrading pays only the difference', () => {
  const w = corridor({ homes: [10, 22] });
  const mid = at(30, 32), busy = load(w, mid), worn = w.transport.wear;
  assert.ok(busy > 1, `the single street should be over capacity, load ${busy}`);
  assert.ok(wear(w, mid) > 2 * wear(w, at(12, 32)), 'a jammed road wears out faster than a quiet one');
  const before = w.money;
  assert.deepEqual(canPlace(w, T.avenue, 30, 32), { ok: true, cost: T.avenue.cost - T.road.cost, reason: '' });
  for (let x = 8; x <= 48; x++) applyTool(w, T.avenue, x, 32);
  assert.equal(w.money, before - 41 * (T.avenue.cost - T.road.cost));
  assert.equal(canPlace(w, T.avenue, 30, 32).reason, 'already an avenue');
  updateTransport(w);
  assert.ok(load(w, mid) < busy / 2, `an avenue triples capacity: ${load(w, mid)} vs ${busy}`);
  assert.ok(w.transport.wear < worn / 2, `and cuts road wear: $${w.transport.wear} vs $${worn} a day`);
  tick(w);
  let tiles = 0;
  for (let i = 0; i < N; i++) tiles += (ECON.upkeep[w.kind[i]] || 0) + (w.kind[i] === KIND.ROAD && w.level[i] & ROADF.AVENUE ? ECON.avenueUpkeep : 0);
  assert.ok(w.transport.wear > 0 && Math.abs(w.expenses - (tiles + w.transport.wear)) < 0.01, `wear is charged in the daily budget: ${w.expenses} vs ${tiles} + ${w.transport.wear}`);
});

test('rails: bridges, level crossings between junctions only, stations on straight track', () => {
  const w = corridor();
  for (let y = 28; y <= 40; y++) applyTool(w, T.road, 30, y); // a north-south road crossing the main street at y = 32
  for (let x = 12; x <= 44; x++) applyTool(w, T.rail, x, 37, false);
  const cross = at(30, 37);
  assert.equal(w.kind[cross], KIND.ROAD, 'the road stays a road');
  assert.equal(w.level[cross] & (ROADF.RAILX | ROADF.NS), ROADF.RAILX, 'with an east-west level crossing');
  assert.ok(railLink(w, at(29, 37), 1) && railLink(w, cross, 1), 'trains run through the crossing');
  assert.ok(!railLink(w, cross, 0), 'but not along the road');
  assert.ok(route(w, 'train', at(12, 37), at(44, 37)), 'the track joins end to end');

  assert.equal(canPlace(w, T.rail, 30, 32).ok, false, 'no level crossing on a junction');
  assert.equal(canPlace(w, T.rail, 30, 39, true).ok, false, 'no track running along a road');
  assert.equal(canPlace(w, T.road, 30, 38).reason, 'occupied');

  w.terrain[at(20, 50)] = TERRAIN.WATER;
  assert.equal(canPlace(w, T.rail, 20, 50).cost, T.rail.cost * 5, 'a railway bridge costs five times as much');
  assert.equal(canPlace(w, T.station, 20, 50).ok, false, 'no station on water');
  const bridge = at(20, 50);
  assert.ok(applyTool(w, T.rail, 20, 50));
  assert.equal(canPlace(w, T.station, 20, 50).reason, 'a station cannot stand on a bridge');
  w.kind[bridge] = KIND.STATION; // earlier versions allowed it, then refused to open the save
  assert.equal(deserialize(serialize(w)).kind[bridge], KIND.STATION);
  w.kind[bridge] = KIND.RAIL;

  assert.equal(applyTool(w, T.station, 13, 37), true, 'a station on straight track');
  assert.equal(w.kind[at(13, 37)], KIND.STATION);
  assert.equal(w.level[at(13, 37)], 0, 'it runs east-west like its track');
  applyTool(w, T.rail, 12, 38);
  assert.equal(canPlace(w, T.station, 12, 37).reason, 'a station needs a straight track');

  // a north-south station keeps its direction in `level`: the budget must not read it as a building level
  for (let y = 41; y <= 47; y++) applyTool(w, T.rail, 50, y, true);
  assert.equal(applyTool(w, T.station, 50, 44), true);
  assert.equal(w.level[at(50, 44)], ROADF.NS, 'it runs north-south like its track');
  tick(w);
  assert.ok(Number.isFinite(w.money) && Number.isFinite(w.jobs) && Number.isFinite(w.demand.r), 'the budget and demand stay numbers');
});

test('a bus line takes commuters out of their cars, earns fares and costs upkeep', () => {
  const w = corridor({ homes: [10, 22] });
  const cars = w.transport.cars, jammed = w.traffic[at(30, 32)];
  assert.equal(addLine(w, 'bus', [at(5, 5)]).ok, false, 'stops must be on roads');
  assert.equal(addLine(w, 'bus', [at(14, 32)]).reason, 'a line needs at least two stops');
  const money = w.money;
  const { ok, line } = addLine(w, 'bus', [at(12, 32), at(18, 32), at(43, 32)]);
  assert.ok(ok);
  assert.equal(w.money, money - T.bus.cost);
  assert.deepEqual([line.path[0], line.path.length], [at(12, 32), 2 * (43 - 12)], 'the bus drives there and back');
  assert.equal(setVehicles(w, line.id, 5).ok, true);
  assert.equal(w.money, money - T.bus.cost - 4 * MODES.bus.price);
  updateTransport(w);
  assert.ok(line.riders > 0, `riders ${line.riders}`);
  assert.ok(w.transport.cars < cars && w.traffic[at(30, 32)] < jammed, 'fewer cars on the road');
  assert.ok(w.cover[at(14, 30)] === 1 && w.cover[at(30, 20)] === 0, 'homes near a stop are covered');
  const income = w.income;
  tick(w);
  assert.ok(w.income > 0 && w.expenses >= 5 * MODES.bus.upkeep, 'upkeep is paid every day');
  assert.ok(Number.isFinite(income));

  applyTool(w, T.bulldoze, 18, 32); // a stop goes: the line keeps the others but loses its road
  assert.deepEqual(line.stops, [at(12, 32), at(43, 32)]);
  const events = [];
  for (let d = 0; d < 2; d++) events.push(...tick(w));
  assert.equal(line.ok, false, 'its road is cut');
  assert.equal(line.riders, 0);
  assert.ok(events.some((e) => /Bus 1 is cut off/.test(e.text)), JSON.stringify(events));
  applyTool(w, T.bulldoze, 43, 32);
  assert.equal(w.lines.length, 0, 'a line left with one stop closes');
});

test('a train line between stations carries far more than a bus', () => {
  const w = corridor({ homes: [10, 22] });
  for (let x = 12; x <= 44; x++) applyTool(w, T.rail, x, 36, false);
  for (const x of [14, 20, 42]) applyTool(w, T.station, x, 36);
  assert.equal(addLine(w, 'train', [at(14, 32), at(42, 36)]).reason, 'trains stop at stations');
  const { line } = addLine(w, 'train', [at(14, 36), at(20, 36), at(42, 36)]);
  setVehicles(w, line.id, 2);
  updateTransport(w);
  assert.ok(line.ok && line.riders > 100, `riders ${line.riders}`);
  assert.ok(line.capacity > 400, `capacity ${line.capacity}`);
  assert.ok(w.cover[at(16, 33)] === 2, 'homes near a station get the station bonus');
  assert.equal(removeLine(w, line.id), true);
  assert.equal(w.lines.length, 0);
});

test('lines survive save and load, the city carries on the same, and bad line data is rejected', () => {
  const w = corridor({ homes: [10, 22] });
  for (let x = 12; x <= 44; x++) applyTool(w, T.rail, x, 36, false);
  for (const x of [14, 42]) applyTool(w, T.station, x, 36);
  addLine(w, 'train', [at(14, 36), at(42, 36)]);
  addLine(w, 'bus', [at(12, 32), at(43, 32)]);
  for (let d = 0; d < 20; d++) tick(w);
  const text = serialize(w);
  const loaded = deserialize(text);
  assert.deepEqual(loaded, w);
  for (let d = 0; d < 40; d++) tick(w), tick(loaded);
  assert.deepEqual(loaded, w);

  const good = JSON.parse(text);
  const bad = {
    'not an array': { lines: 'x' },
    'bad mode': { lines: [{ ...good.lines[0], mode: 'zeppelin' }] },
    'inherited mode': { lines: [{ ...good.lines[0], mode: 'constructor' }] },
    'stop off the map': { lines: [{ ...good.lines[0], stops: [0, N + 5] }] },
    'train stop not a station': { lines: [{ ...good.lines[0], stops: [at(14, 36), at(20, 36)] }] },
    'one stop': { lines: [{ ...good.lines[0], stops: [at(14, 36)] }] },
    'too many vehicles': { lines: [{ ...good.lines[0], vehicles: 999 }] },
    'duplicate ids': { lines: [good.lines[0], good.lines[0]] },
    'id beyond nextLine': { nextLine: 1 },
    'bad colour': { lines: [{ ...good.lines[0], color: -1 }] },
  };
  for (const [name, patch] of Object.entries(bad)) assert.throws(() => deserialize(JSON.stringify({ ...good, ...patch })), Error, name);

  // a version 1 save (before transit) still loads, with no lines
  const v1 = { ...good, v: 1, taxRate: ECON.defaultTax, lines: undefined, nextLine: undefined, level: btoa(String.fromCharCode(...new Uint8Array(N))), kind: btoa(String.fromCharCode(...w.kind.map((k) => (k > KIND.HIGHWAY ? 0 : k)))) };
  const old = deserialize(JSON.stringify(v1));
  assert.deepEqual([old.lines, old.nextLine], [[], 1]);
});
