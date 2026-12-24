// A ready-made town, grown by the real simulation so it is balanced the same way a played city would be.
// Streets grow outward from two crossing avenues: they wander (jog a lane sideways now and then),
// branch into side streets and stop where they meet another street, like an old town rather than a grid.
// A railway runs straight through town towards the industrial quarter, beside one avenue; streets cross it
// at level crossings, and four stations along it make a train line. Buses run along both avenues and round
// a ring through the neighbourhoods. Everything within road reach is zoned; pockets the streets do not
// reach become parks or stay green.

import { SIZE, N, idx, inBounds, isZone, TERRAIN, KIND, ROADF, TOOL_BY_ID as T, ECON, DISASTER, DAYS_PER_MONTH } from './constants.js';
import { createWorld, applyTool, rand } from './world.js';
import { tick, refreshTransport } from './sim.js';
import { addLine, DX, DY } from './transport.js';
import { beside } from './wishes.js';

const MID = SIZE / 2, R = 16; // rough town radius in tiles
const GROW_DAYS = 1200; // long enough for most blocks to reach their top level
const PLANTS = 5; // coal plants
const TRAFFIC_DAYS = 200; // the last days of growth also run the commute, so the town settles round its traffic
const STOP_EVERY = 5; // tiles between bus stops on the avenues
const RAIL_OFF = 3; // tiles between the railway and the avenue it runs beside
const RAIL_LEN = R + 5; // the track runs this far either way from the town centre
const STATIONS = [-0.8, -0.3, 0.25, 0.75]; // where the stations go, as a share of RAIL_LEN along the track
const RING = 0.55; // the ring bus runs at this share of the town radius
const WATER = 900; // minimum connected water supply

export function createCity(seed) {
  const w = createWorld(seed);
  w.money = 1e9; // building and growing are free; the player starts with the normal budget afterwards
  const pick = (n) => (rand(w) * n) | 0;
  const road = new Uint8Array(N);
  const isRoad = (x, y) => inBounds(x, y) && road[idx(x, y)];
  const edge = R + 3 * rand(w); // ragged town limit, re-rolled per street
  const inTown = (x, y, slack) => Math.hypot(x + 0.5 - MID, y + 0.5 - MID) < edge + slack && inBounds(x, y) && w.kind[idx(x, y)] === KIND.NONE;

  // Industry gathers on one side of town (`side` = the direction it lies in), and the railway runs that way.
  const side = pick(4), ux = [1, 0, -1, 0][side], uy = [0, 1, 0, -1][side];
  const out = (x, y) => (x - MID) * ux + (y - MID) * uy;
  const across = ux ? 1 : 0; // the track runs east-west when across = 1 (moving that way is d = 1 or 3)
  const off = rand(w) < 0.5 ? RAIL_OFF : -RAIL_OFF;
  const rail = new Uint8Array(N), track = []; // track: tile indices from one end to the other
  for (let t = -RAIL_LEN; t <= RAIL_LEN; t++) {
    const x = across ? MID + t : MID + off, y = across ? MID + off : MID + t;
    if (x < 1 || y < 1 || x > SIZE - 2 || y > SIZE - 2 || w.kind[idx(x, y)] !== KIND.NONE) {
      if (t < 0) track.length = 0; // blocked before the centre: start again after it
      else break;
      continue;
    }
    track.push(idx(x, y));
  }
  for (const i of track) rail[i] = 1;
  const along = (d) => d % 2 === across; // moving along the track, not across it

  const streets = [];
  const arms = [[], [], [], []]; // the two avenues, as four arms walked outwards from the centre
  road[idx(MID, MID)] = 1;
  for (let d = 0; d < 4; d++) streets.push({ x: MID + DX[d], y: MID + DY[d], d, len: 40, main: true }); // two crossing avenues
  for (let s = 0; s < streets.length; s++) {
    let { x, y, d, len, main } = streets[s];
    const sx = DX[(d + 1) & 3], sy = DY[(d + 1) & 3]; // sideways
    let sinceJog = 0, sinceBranch = 2, drift = 0, run = 0;
    // a street within 2 tiles to side k (1 or -1): blocks narrower than 2 lots look like gaps, not blocks
    const beside = (bx, by, k) => isRoad(bx + sx * k, by + sy * k) || isRoad(bx + 2 * sx * k, by + 2 * sy * k);
    for (let step = 0; step < len && inBounds(x, y); step++) {
      const i = idx(x, y);
      // the railway: streets only cross it straight over, on land, and never turn or branch on the track
      const onTrack = rail[i] === 1;
      if (onTrack && (along(d) || w.terrain[i] === TERRAIN.WATER)) break;
      if (road[i]) {
        if (rand(w) < 0.5 || !main) break; // met another street: side streets end here, avenues usually cross
      } else {
        // avenues may bridge water so a lake by the centre cannot stunt the town; side streets stop at the shore
        if (!inTown(x, y, main ? 2 : 0) || (!main && w.terrain[i] === TERRAIN.WATER)) break;
        if (beside(x, y, 1) || beside(x, y, -1)) break; // would run alongside another street
        // cul-de-sac: half the side streets stop one lot short of the street ahead instead of closing the block
        if (!main && step > 1 && isRoad(x + DX[d], y + DY[d]) && rand(w) < 0.5) break;
        road[i] = 1;
      }
      if (main) arms[d].push(i);
      // Wander: shift a lane sideways now and then; a few shifts in a row make a curving diagonal stretch.
      // Corner tiles draw as quarter circles, so these read as bends, not zigzags.
      if (!onTrack && (run > 0 || (++sinceJog > 1 && rand(w) < (main ? 0.2 : 0.3)))) {
        if (run <= 0) (drift = rand(w) < 0.5 ? 1 : -1), (run = 1 + pick(3));
        run--;
        const k = drift, jx = x + sx * k, jy = y + sy * k;
        if (inTown(jx, jy, 0) && !road[idx(jx, jy)] && !rail[idx(jx, jy)] && !isRoad(jx + DX[d], jy + DY[d]) && !isRoad(jx - DX[d], jy - DY[d]) && !beside(jx, jy, k)) {
          road[idx(jx, jy)] = 1;
          if (main) arms[d].push(idx(jx, jy));
          x = jx;
          y = jy;
          sinceJog = 0;
        } else run = 0;
      }
      // side streets about every 4 tiles, on either side
      if (!onTrack && ++sinceBranch >= 4 + pick(2)) {
        sinceBranch = 0;
        for (const k of [1, -1]) if (rand(w) < 0.9) streets.push({ x: x + sx * k, y: y + sy * k, d: (d + 2 - k) & 3, len: 5 + pick(10), main: false });
      }
      x += DX[d];
      y += DY[d];
    }
  }
  // a street that stops on the track would leave a crossing to nowhere: end it one lot short instead
  const crossing = (i) => {
    const a = across ? [i - SIZE, i + SIZE] : [i - 1, i + 1];
    return a.every((j) => road[j]);
  };
  for (const i of track) if (road[i] && !crossing(i)) road[i] = 0;
  for (let i = 0; i < N; i++) if (road[i]) applyTool(w, T.road, i % SIZE, (i / SIZE) | 0);
  for (const i of track) applyTool(w, T.rail, i % SIZE, (i / SIZE) | 0, !across); // over a road: a level crossing

  // the avenues carry the town's through traffic, and a bus runs along each
  const centre = idx(MID, MID);
  for (const i of [centre, ...arms.flat()]) applyTool(w, T.avenue, i % SIZE, (i / SIZE) | 0);
  const plain = (i) => w.kind[i] === KIND.ROAD && !(w.level[i] & ROADF.RAILX); // a road tile a bus can stop on
  for (const [a, b] of [[3, 1], [0, 2]]) {
    const stops = (arm) => arm.filter((i, k) => k % STOP_EVERY === STOP_EVERY - 1 && plain(i));
    addLine(w, 'bus', [...stops(arms[a]).reverse(), centre, ...stops(arms[b])]);
  }
  // the ring bus: the road nearest each of eight points round the town, in turn
  const ring = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI, px = MID + RING * R * Math.cos(a), py = MID + RING * R * Math.sin(a);
    let best = -1, bd = Infinity;
    for (let i = 0; i < N; i++) {
      const dd = Math.hypot((i % SIZE) + 0.5 - px, ((i / SIZE) | 0) + 0.5 - py);
      if (plain(i) && dd < bd) (bd = dd), (best = i);
    }
    if (best >= 0 && !ring.includes(best)) ring.push(best);
  }
  addLine(w, 'bus', ring);
  // stations at set points along the track, each on the nearest stretch of plain track, in order
  const stations = [];
  for (const f of STATIONS) {
    const want = Math.round(((f + 1) / 2) * (track.length - 1));
    for (let k = 0; k < track.length; k++) {
      const i = track[Math.min(track.length - 1, want + (k % 2 ? -1 : 1) * ((k + 1) >> 1))];
      if (i !== undefined && w.kind[i] === KIND.RAIL && w.terrain[i] !== TERRAIN.WATER && !stations.includes(i) && applyTool(w, T.station, i % SIZE, (i / SIZE) | 0)) {
        stations.push(i);
        break;
      }
    }
  }
  stations.sort((a, b) => track.indexOf(a) - track.indexOf(b));
  addLine(w, 'train', stations);

  // Zones on every lot within road reach: shops downtown (a little off the centre), industry towards one side.
  const du = MID + pick(7) - 3, dv = MID + pick(7) - 3;
  const lots = [];
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const i = idx(x, y);
      if (!inTown(x, y, 1) || w.terrain[i] === TERRAIN.WATER) continue;
      if (!w.roadAccess[i]) {
        if (rand(w) < 0.12) applyTool(w, T.park, x, y); // a green pocket the streets do not reach
        continue;
      }
      const jitter = 2 * rand(w);
      const tool = out(x, y) + jitter > R * 0.55 ? T.ind : Math.hypot(x - du, y - dv) < 5 + jitter ? T.com : rand(w) < 0.04 ? T.park : rand(w) < 0.05 ? T.com : T.res;
      if (applyTool(w, tool, x, y) && isZone(tool.kind)) lots.push(i);
    }
  // coal plants on the outermost industry lots, spaced apart, each right beside a road: a lot that only
  // reaches its road diagonally could leave the plant cut off from the grid with its power wasted
  const build = (i, tool) => {
    const x = i % SIZE, y = (i / SIZE) | 0;
    if (isZone(w.kind[i])) applyTool(w, T.bulldoze, x, y);
    applyTool(w, tool, x, y);
  };
  // When water cuts the industrial quarter short, use the next lots inland.
  const priority = (i) => (w.kind[i] === KIND.IND ? SIZE : 0) + out(i % SIZE, (i / SIZE) | 0);
  lots.sort((a, b) => priority(b) - priority(a));
  const plants = [];
  for (const i of lots) {
    if (plants.length >= PLANTS) break;
    const x = i % SIZE, y = (i / SIZE) | 0;
    if (plants.some(([px, py]) => Math.abs(px - x) + Math.abs(py - y) < 5) || !beside(w.kind, i, KIND.ROAD)) continue;
    build(i, T.coal);
    plants.push([x, y]);
  }

  const radius = (i) => (i % SIZE - MID) ** 2 + (((i / SIZE) | 0) - MID) ** 2;
  lots.sort((a, b) => radius(a) - radius(b));
  const connected = (i) => isZone(w.kind[i]) && w.powered[i];
  for (const tool of [T.police, T.fire]) build(lots.find((i) => connected(i) && beside(w.kind, i, KIND.ROAD)), tool);

  // Prefer zoned shoreline, then unused banks next to the grid. Inland towns get towers on the outskirts.
  for (const i of lots) {
    if (w.waterSupply >= WATER) break;
    if (connected(i) && beside(w.terrain, i, TERRAIN.WATER)) build(i, T.pump);
  }
  for (let i = 0; i < N && w.waterSupply < WATER; i++) {
    if (w.kind[i] === KIND.NONE && w.terrain[i] !== TERRAIN.WATER && beside(w.terrain, i, TERRAIN.WATER) && beside(w.powered, i, 1)) build(i, T.pump);
  }
  for (let j = lots.length - 1; j >= 0 && w.waterSupply < WATER; j--) if (connected(lots[j])) build(lots[j], T.watertower);

  w.disasters.random = false;
  for (let d = 0; d < GROW_DAYS; d++) tick(w, { transport: d >= GROW_DAYS - TRAFFIC_DAYS });
  // a bus every 12 to 15 minutes, a train every 5 or so
  for (const line of w.lines) line.vehicles = line.mode === 'train' ? 2 : Math.min(3, Math.max(2, Math.round(line.loop / 30)));
  // At exactly full capacity even a zero-load pump at the far end can go dark.
  const grid = w.powerGrid[centre];
  if (!w.powerSpare[grid]) {
    const site = w.kind.findIndex((k, i) => k === KIND.NONE && w.terrain[i] !== TERRAIN.WATER && beside(w.powerGrid, i, grid));
    build(site, T.wind);
  }
  // a lot that reaches a road only diagonally may touch nothing that carries power: clear it rather than show an outage
  for (let i = 0; i < N; i++) if (isZone(w.kind[i]) && !w.powered[i]) applyTool(w, T.bulldoze, i % SIZE, (i / SIZE) | 0);
  w.day = 0;
  w.money = ECON.startMoney;
  w.history.length = w.loans.length = w.fires.length = 0;
  w.storm = null;
  w.disasters = { random: true, safe: DISASTER.quietDays };
  for (const topic in w.alerts) w.alerts[topic] = DAYS_PER_MONTH; // a month to look around before the first warning
  refreshTransport(w);
  return w;
}
