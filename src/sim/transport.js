// Getting around: road and rail networks, bus and train lines, and the daily commute.
// Pure logic, no three.js or DOM. Load restores tiles, lines and policies, then runs updateTransport()
// to reproduce the same commute.
//
// The commute, once a day:
//  1. every developed zone tile hangs off its nearest road tile (its "anchor")
//  2. a first car pass sends every worker to the nearest free jobs at free-flow speed, to see where it jams
//  3. each line takes the riders whose homes and jobs both lie within walking distance of its stops,
//     as many as find it quicker than driving (a logit on minutes) and as many as its vehicles can carry
//  4. a second car pass routes the rest around the jams of the first; traffic is the mean of the two passes
// Industry also sends trucks to the highway, and errands add a fixed share on top of the commute.

import { SIZE, N, KIND, ROADF, ECON, TRAFFIC, MODES, TRANSIT, WORK_RATIO, TOOL_BY_ID, FUNDING } from './constants.js';

const { ROAD, RAIL, STATION, RES, COM, IND, HIGHWAY } = KIND;
export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]; // N, E, S, W

/** Neighbour of tile i towards d (N, E, S, W), or -1 off the map. */
export function step(i, d) {
  const x = i % SIZE;
  if (d === 0) return i >= SIZE ? i - SIZE : -1;
  if (d === 1) return x < SIZE - 1 ? i + 1 : -1;
  if (d === 2) return i < N - SIZE ? i + SIZE : -1;
  return x > 0 ? i - 1 : -1;
}

// --- networks ------------------------------------------------------------------------------

export const isRoad = (w, i) => w.kind[i] === ROAD;
/** Does a track leave tile i towards d? Stations and level crossings only run along their axis. */
export function railOpen(w, i, d) {
  const k = w.kind[i];
  if (k === RAIL) return true;
  if (k === STATION || (k === ROAD && w.level[i] & ROADF.RAILX)) return ((w.level[i] & ROADF.NS) !== 0) === (d % 2 === 0);
  return false;
}
export function railLink(w, i, d) {
  const j = step(i, d);
  return j >= 0 && railOpen(w, i, d) && railOpen(w, j, (d + 2) & 3);
}
export function roadLink(w, i, d) {
  const j = step(i, d);
  return j >= 0 && w.kind[i] === ROAD && w.kind[j] === ROAD;
}
const LINK = { bus: roadLink, train: railLink };
export const canStop = (w, mode, i) => i >= 0 && i < N && (mode === 'bus' ? w.kind[i] === ROAD : w.kind[i] === STATION);

// --- scratch buffers (module level: the sim is single-threaded and never re-enters) -------------

const queue = new Int32Array(N);
const prev = new Int32Array(N);
const stamp = new Int32Array(N), done = new Int32Array(N); // per search: reached / settled when equal to stampNow
let stampNow = 0;
const dist = new Float64Array(N), acc = new Float64Array(N);
const order = new Int32Array(N), label = new Int32Array(N); // settle order; the source each tile was reached from
const heapNode = new Int32Array(N * 6), heapKey = new Float64Array(N * 6); // lazy deletion: a tile can sit in the heap once per neighbour
let heapN = 0;

function push(node, key) {
  let k = heapN++;
  while (k > 0) {
    const p = (k - 1) >> 1;
    if (heapKey[p] <= key) break;
    heapNode[k] = heapNode[p];
    heapKey[k] = heapKey[p];
    k = p;
  }
  heapNode[k] = node;
  heapKey[k] = key;
}
function pop() {
  const top = heapNode[0], node = heapNode[--heapN], key = heapKey[heapN];
  let k = 0;
  for (;;) {
    let c = 2 * k + 1;
    if (c >= heapN) break;
    if (c + 1 < heapN && heapKey[c + 1] < heapKey[c]) c++;
    if (heapKey[c] >= key) break;
    heapNode[k] = heapNode[c];
    heapKey[k] = heapKey[c];
    k = c;
  }
  heapNode[k] = node;
  heapKey[k] = key;
  return top;
}

/** Shortest path (in tiles) from a to b over the mode's network, both ends included; null if there is none. */
export function route(w, mode, a, b) {
  if (a === b) return [a];
  const link = LINK[mode];
  stampNow++;
  let head = 0, tail = 0;
  queue[tail++] = a;
  stamp[a] = stampNow;
  while (head < tail) {
    const i = queue[head++];
    for (let d = 0; d < 4; d++) {
      if (!link(w, i, d)) continue;
      const j = step(i, d);
      if (stamp[j] === stampNow) continue;
      stamp[j] = stampNow;
      prev[j] = i;
      if (j === b) {
        const path = [b];
        for (let k = i; k !== a; k = prev[k]) path.push(k);
        path.push(a);
        return path.reverse();
      }
      queue[tail++] = j;
    }
  }
  return null;
}

/** The whole loop a line drives: stop 0 to stop 1 ... back to stop 0. path[0] is stop 0; the loop wraps. */
export function loopPath(w, mode, stops) {
  const path = [], at = [];
  for (let s = 0; s < stops.length; s++) {
    const seg = route(w, mode, stops[s], stops[(s + 1) % stops.length]);
    if (!seg) return null;
    at.push(path.length);
    for (let k = 0; k < seg.length - 1; k++) path.push(seg[k]);
  }
  return { path, at };
}

// --- lines -----------------------------------------------------------------------------------

const fail = (reason) => ({ ok: false, reason });

/** Drops repeated neighbours (and a last stop equal to the first: the loop closes on its own). */
export function cleanStops(stops) {
  const out = [];
  for (const s of stops) if (s !== out[out.length - 1]) out.push(s);
  while (out.length > 1 && out[out.length - 1] === out[0]) out.pop();
  return out;
}

/** Could these stops make a line? { ok, reason, path } without building anything. */
export function checkLine(w, mode, stops) {
  stops = cleanStops(stops);
  if (!MODES[mode]) return fail('unknown kind of line');
  if (stops.some((i) => !canStop(w, mode, i))) return fail(mode === 'bus' ? 'bus stops go on roads' : 'trains stop at stations');
  if (stops.length < 2) return fail('a line needs at least two stops');
  if (stops.length > TRANSIT.maxStops) return fail(`a line can have at most ${TRANSIT.maxStops} stops`);
  const loop = loopPath(w, mode, stops);
  if (!loop) return fail(mode === 'bus' ? 'no road joins those stops' : 'no track joins those stations');
  return { ok: true, reason: '', path: loop.path };
}

export const openCost = (mode) => TOOL_BY_ID[mode].cost;

export function addLine(w, mode, stops) {
  const check = checkLine(w, mode, stops);
  if (!check.ok) return check;
  if (w.lines.length >= TRANSIT.maxLines) return fail(`the city can run at most ${TRANSIT.maxLines} lines`);
  if (w.money < openCost(mode)) return fail('not enough money');
  const used = new Set(w.lines.map((l) => l.color));
  let color = 0;
  while (used.has(color) && color < TRANSIT.colors.length - 1) color++;
  if (used.has(color)) color = w.nextLine % TRANSIT.colors.length;
  const line = { id: w.nextLine++, mode, stops: cleanStops(stops), vehicles: 1, color };
  w.lines.push(line);
  w.money -= openCost(mode);
  w.rev++;
  refreshLine(w, line);
  return { ok: true, reason: '', line };
}

export function removeLine(w, id) {
  const n = w.lines.length;
  w.lines = w.lines.filter((l) => l.id !== id);
  if (w.lines.length === n) return false;
  w.rev++;
  return true;
}

/** Buy or retire vehicles. Buying costs MODES[mode].price each; retiring refunds nothing. */
export function setVehicles(w, id, count) {
  const line = w.lines.find((l) => l.id === id);
  if (!line || !Number.isInteger(count)) return fail('no such line');
  const m = MODES[line.mode];
  if (count < 1 || count > m.maxVehicles) return fail(`a line runs 1 to ${m.maxVehicles} vehicles`);
  const cost = Math.max(0, count - line.vehicles) * m.price;
  if (cost > w.money) return fail('not enough money');
  w.money -= cost;
  line.vehicles = count;
  w.rev++;
  refreshLine(w, line);
  return { ok: true, reason: '' };
}

/** Tile i stopped being a stop for some lines (bulldozed, or no longer a road / station): drop it from them. */
export function dropStops(w, i) {
  let changed = false;
  for (const line of w.lines) {
    if (!line.stops.includes(i) || canStop(w, line.mode, i)) continue;
    line.stops = cleanStops(line.stops.filter((s) => s !== i));
    changed = true;
  }
  if (changed) w.lines = w.lines.filter((l) => l.stops.length >= 2);
  return changed;
}

// Timetable figures for one line, given the traffic it drives through. Buses feel jams too, but less than
// cars do: they pull past queues at their stops.
function refreshLine(w, line) {
  const m = MODES[line.mode], loop = loopPath(w, line.mode, line.stops);
  line.ok = !!loop;
  line.path = loop ? loop.path : [];
  line.stopAt = loop ? loop.at : [];
  let minutes = line.stops.length * m.dwell;
  for (const i of line.path) minutes += m.perTile * (line.mode === 'bus' ? Math.sqrt(delay(w, i)) : 1);
  line.length = line.path.length;
  line.loop = round1(minutes);
  line.wait = round1(minutes / line.vehicles / 2);
  line.capacity = loop ? Math.round(line.vehicles * (TRANSIT.peak / minutes) * m.cap) : 0;
  line.demand = line.riders = line.fares = line.trip = 0;
  line.upkeep = line.vehicles * m.upkeep;
}

const round1 = (v) => Math.round(v * 10) / 10;
/** Share of their normal traffic that roads carry at today's funding. */
export const roadScale = (w) => 0.7 + 0.3 * (w.funding?.roads ?? FUNDING.normal) / FUNDING.normal;
const capOf = (w, i) => TRAFFIC.cap[w.level[i] & ROADF.AVENUE ? 1 : 0] * roadScale(w);
/** Travel-time multiplier on road tile i at today's traffic. */
export function delay(w, i) {
  const r = w.traffic[i] / capOf(w, i);
  return Math.min(TRAFFIC.maxDelay, 1 + TRAFFIC.jam * r * r * r);
}
export const load = (w, i) => w.traffic[i] / capOf(w, i);
/** $/day road tile i costs in wear at today's traffic. */
export const wear = (w, i) => ECON.wear * w.traffic[i] * Math.min(ECON.wearLoadCap, load(w, i));

// --- the commute -------------------------------------------------------------------------------

// Tiles within road reach, nearest first, so every zone tile picks the same anchor every time.
const REACH = [];
for (let dy = -ECON.roadReach; dy <= ECON.roadReach; dy++)
  for (let dx = -ECON.roadReach; dx <= ECON.roadReach; dx++) if (Math.abs(dx) + Math.abs(dy) <= ECON.roadReach) REACH.push([dx, dy]);
REACH.sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - Math.abs(b[0]) - Math.abs(b[1]));

const anchor = new Int32Array(N);
const workers = new Float64Array(N), jobs = new Float64Array(N); // per zone tile, what is still unassigned
const need = new Float64Array(N), open = new Float64Array(N); // per road tile: commuters leaving / jobs left
const weight = new Float64Array(N); // minutes to drive onto a road tile
const volA = new Float64Array(N), volB = new Float64Array(N), volT = new Float64Array(N);
const lineMark = new Int32Array(N);
let lineStamp = 0;
const nbr = new Int32Array(N * 4), comp = new Int32Array(N), compOpen = new Float64Array(N);

function findAnchors(w) {
  const { kind, roadAccess } = w;
  anchor.fill(-1);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x, k = kind[i];
      if ((k !== RES && k !== COM && k !== IND) || !roadAccess[i]) continue;
      for (const [dx, dy] of REACH) {
        const ax = x + dx, ay = y + dy;
        if (ax >= 0 && ay >= 0 && ax < SIZE && ay < SIZE && kind[ay * SIZE + ax] === ROAD) {
          anchor[i] = ay * SIZE + ax;
          break;
        }
      }
    }
}

// Road tiles joined to each road tile (-1 where none), and which connected street network each one is in.
function roadGraph(w) {
  comp.fill(-1);
  let c = 0;
  for (let i = 0; i < N; i++)
    for (let d = 0; d < 4; d++) {
      const j = w.kind[i] === ROAD ? step(i, d) : -1;
      nbr[i * 4 + d] = j >= 0 && w.kind[j] === ROAD ? j : -1;
    }
  for (let s = 0; s < N; s++) {
    if (w.kind[s] !== ROAD || comp[s] >= 0) continue;
    let head = 0, tail = 0;
    queue[tail++] = s;
    comp[s] = c;
    while (head < tail)
      for (let i = queue[head++], d = 0; d < 4; d++) {
        const j = nbr[i * 4 + d];
        if (j >= 0 && comp[j] < 0) (comp[j] = c), (queue[tail++] = j);
      }
    c++;
  }
  return c;
}

const POOL_ABOVE = 900; // street tiles with commuters; about 12,000 residents

// Every origin road tile in turn sends its commuters to the nearest open jobs (Dijkstra on minutes),
// adding them to `vol` along the way. Returns the commuter-minutes spent, commuters placed and those with no job.
// Once a street network has no open jobs left, its remaining commuters are stranded without a search.
function assignCars(vol, networks) {
  let minutes = 0, placed = 0, stranded = 0;
  compOpen.fill(0, 0, networks);
  let origins = 0;
  for (let i = 0; i < N; i++) {
    if (open[i] > 0) compOpen[comp[i]] += open[i];
    if (need[i] > 0) origins++;
  }
  // One search per street tile takes far too long in a big city, so there neighbours set off together.
  const reach = origins > POOL_ABOVE ? 3 : 0;
  for (let o = 0; o < N; o++) {
    let left = need[o];
    if (left <= 0) continue;
    const c = comp[o];
    if (compOpen[c] <= 1e-9) {
      stranded += left;
      continue;
    }
    for (let d = 0; d < 4 && reach; d++)
      for (let k = 0, j = nbr[o * 4 + d], drive = weight[o]; k < reach && j >= 0; k++, drive += weight[j], j = nbr[j * 4 + d]) {
        if (need[j] <= 0) continue;
        left += need[j];
        minutes += need[j] * drive;
        vol[j] += need[j];
        need[j] = 0;
      }
    stampNow++;
    heapN = 0;
    dist[o] = 0;
    stamp[o] = stampNow;
    prev[o] = -1;
    push(o, 0);
    while (heapN && left > 1e-9 && compOpen[c] > 1e-9) {
      const i = pop();
      if (done[i] === stampNow) continue; // stale entry
      done[i] = stampNow;
      const key = dist[i];
      if (open[i] > 0) {
        const t = Math.min(left, open[i]);
        open[i] -= t;
        compOpen[c] -= t;
        left -= t;
        placed += t;
        minutes += t * (key + 2 * TRAFFIC.park);
        for (let j = i; j >= 0; j = prev[j]) vol[j] += t;
      }
      for (let d = 0; d < 4; d++) {
        const j = nbr[i * 4 + d];
        if (j < 0 || done[j] === stampNow) continue;
        const nd = key + weight[j];
        if (stamp[j] === stampNow && nd >= dist[j]) continue;
        stamp[j] = stampNow;
        dist[j] = nd;
        prev[j] = i;
        push(j, nd);
      }
    }
    stranded += left;
  }
  return { minutes, placed, stranded };
}

// Runs the queued Dijkstra over road tiles to the end, recording the settle order; returns how many settled.
function settle() {
  let n = 0;
  while (heapN) {
    const i = pop();
    if (done[i] === stampNow) continue;
    done[i] = stampNow;
    order[n++] = i;
    for (let d = 0; d < 4; d++) {
      const j = nbr[i * 4 + d];
      if (j < 0 || done[j] === stampNow) continue;
      const nd = dist[i] + weight[j];
      if (stamp[j] === stampNow && nd >= dist[j]) continue;
      stamp[j] = stampNow;
      dist[j] = nd;
      prev[j] = i;
      label[j] = label[i];
      push(j, nd);
    }
  }
  return n;
}

// Trucks from every industry anchor to the nearest road that meets the highway (one multi-source Dijkstra).
function assignTrucks(w, vol) {
  let trucks = 0;
  stampNow++;
  heapN = 0;
  for (let i = 0; i < N; i++) {
    if (w.kind[i] !== ROAD) continue;
    let gate = false;
    for (let d = 0; d < 4 && !gate; d++) gate = step(i, d) >= 0 && w.kind[step(i, d)] === HIGHWAY;
    if (!gate) continue;
    stamp[i] = stampNow;
    dist[i] = 0;
    prev[i] = -1;
    label[i] = i;
    push(i, 0);
  }
  const settled = settle();
  acc.fill(0);
  for (let i = 0; i < N; i++) {
    const a = anchor[i];
    if (w.kind[i] !== IND || a < 0 || done[a] !== stampNow) continue;
    const n = TRAFFIC.trucks[w.level[i]];
    trucks += n;
    acc[a] += n;
  }
  for (let k = settled - 1; k >= 0; k--) {
    const i = order[k];
    vol[i] += acc[i];
    if (prev[i] >= 0) acc[prev[i]] += acc[i];
  }
  return trucks;
}

function loadZones(w) {
  const { kind, level } = w;
  for (let i = 0; i < N; i++) {
    const k = kind[i], l = level[i];
    workers[i] = k === RES && l && anchor[i] >= 0 ? ECON.housing[l] * WORK_RATIO : 0;
    jobs[i] = (k === COM || k === IND) && l && anchor[i] >= 0 ? ECON.jobs[k][l] : 0;
  }
}

function gather() {
  need.fill(0);
  open.fill(0);
  for (let i = 0; i < N; i++) {
    if (anchor[i] < 0) continue;
    need[anchor[i]] += workers[i];
    open[anchor[i]] += jobs[i];
  }
}

const logistic = (x) => 1 / (1 + Math.exp(x));
const RIDE = 1 / 6; // share of the loop an average rider spends on board

// Tiles within walking distance of any stop of the line get lineStamp; calls visit(i) once for each.
function catchment(line, visit) {
  const r = MODES[line.mode].walk, r2 = r * r + r;
  lineStamp++;
  for (const s of line.stops) {
    const sx = s % SIZE, sy = (s / SIZE) | 0;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const x = sx + dx, y = sy + dy;
        if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || dx * dx + dy * dy > r2) continue;
        const i = y * SIZE + x;
        if (lineMark[i] === lineStamp) continue;
        lineMark[i] = lineStamp;
        visit(i);
      }
  }
}

// One line's riders: commuters whose homes and jobs both lie in its catchment and who find it quicker than
// the car, up to what its vehicles carry in the rush hour. Takes them off the car commute.
function ride(w, line, cityDelay) {
  const m = MODES[line.mode];
  let homes = 0, work = 0;
  catchment(line, (i) => {
    homes += workers[i];
    work += jobs[i];
    if (w.cover[i] < (line.mode === 'train' ? 2 : 1)) w.cover[i] = line.mode === 'train' ? 2 : 1;
  });
  // Lines run out and back, so the average rider rides a third of the way out: a sixth of the loop.
  // The same trip by car covers as many tiles, through today's jams, plus parking at both ends.
  const walk = 2 * 0.6 * m.walk * TRANSIT.walkMin;
  const transit = walk + line.wait + line.loop * RIDE;
  const car = line.length * RIDE * TRAFFIC.carMin * cityDelay + 2 * TRAFFIC.park;
  // some people have no car and ride whenever a vehicle comes often enough
  const share = Math.max(line.wait < 20 ? TRANSIT.carFree : 0, 0.85 * logistic((transit - car) / TRANSIT.pull));
  const free = w.council.policies.includes('freeTransit');
  const demand = (free ? Math.min(1, share * 1.5) : share) * Math.min(homes, work);
  const riders = Math.min(demand, line.capacity);
  line.demand = Math.round(demand);
  line.riders = Math.round(riders);
  line.trip = round1(transit);
  line.fares = free ? 0 : round2(line.riders * m.fare);
  if (riders > 0) {
    const fh = 1 - riders / homes, fj = 1 - riders / work;
    catchment(line, (i) => {
      workers[i] *= fh;
      jobs[i] *= fj;
    });
  }
  return { riders, minutes: riders * transit };
}
const round2 = (v) => Math.round(v * 100) / 100;

/** The daily commute: refreshes w.traffic, w.cover, w.transport and every line's figures. */
export function updateTransport(w) {
  findAnchors(w);
  loadZones(w);
  let totalWorkers = 0, totalJobs = 0;
  for (let i = 0; i < N; i++) (totalWorkers += workers[i]), (totalJobs += jobs[i]);

  // pass A: everyone drives at free-flow speed; trucks too (they are routed once, here)
  const networks = roadGraph(w);
  for (let i = 0; i < N; i++) weight[i] = TRAFFIC.carMin;
  volA.fill(0);
  volT.fill(0);
  gather();
  assignCars(volA, networks);
  const trucks = w.linked ? assignTrucks(w, volT) : 0;
  let sumV = 0, sumVD = 0;
  for (let i = 0; i < N; i++) {
    if (w.kind[i] !== ROAD) continue;
    w.traffic[i] = Math.min(65535, Math.round(volA[i] * TRAFFIC.errands + volT[i]));
    sumV += w.traffic[i];
    sumVD += w.traffic[i] * delay(w, i);
  }
  const cityDelay = sumV ? sumVD / sumV : 1;

  // transit: trains first (they carry the most), then buses, each in the order they opened
  w.cover.fill(0);
  let riders = 0, transitMinutes = 0, fares = 0, upkeep = 0;
  const order = [...w.lines].sort((a, b) => (a.mode === b.mode ? a.id - b.id : a.mode === 'train' ? -1 : 1));
  for (const line of order) {
    refreshLine(w, line);
    upkeep += line.upkeep;
    if (!line.ok) continue;
    const r = ride(w, line, cityDelay);
    riders += r.riders;
    transitMinutes += r.minutes;
    fares += line.fares;
  }

  // pass B: the rest drive, steering round pass A's jams (less the riders who left their cars)
  const left = totalWorkers ? Math.max(0, 1 - riders / totalWorkers) : 1;
  for (let i = 0; i < N; i++) {
    if (w.kind[i] !== ROAD) continue;
    w.traffic[i] = Math.min(65535, Math.round(volA[i] * left * TRAFFIC.errands + volT[i]));
    weight[i] = TRAFFIC.carMin * delay(w, i);
  }
  volB.fill(0);
  gather();
  const cars = assignCars(volB, networks);
  let jammed = 0, roads = 0, worn = 0;
  for (let i = 0; i < N; i++) {
    if (w.kind[i] !== ROAD) {
      w.traffic[i] = 0;
      continue;
    }
    w.traffic[i] = Math.min(65535, Math.round(((volA[i] * left + volB[i]) / 2) * TRAFFIC.errands + volT[i]));
    roads++;
    if (load(w, i) > 1) jammed++;
    worn += wear(w, i);
  }

  // commuters who found no job although there are enough jobs in town: cut off by the road network
  const unemployed = Math.max(0, totalWorkers - totalJobs);
  const commuters = cars.placed + riders;
  w.transport = {
    commute: commuters ? round1((cars.minutes + transitMinutes) / commuters) : 0,
    cars: Math.round(cars.placed),
    riders: Math.round(riders),
    stranded: Math.round(Math.max(0, cars.stranded - unemployed)),
    trucks,
    jam: roads ? round2(jammed / roads) : 0,
    fares: round2(fares),
    upkeep: round2(upkeep),
    wear: round2(worn),
  };
  w.transportRev = w.rev;
}

/** Fresh, empty derived transport state for a new world. */
export const emptyTransport = () => ({ commute: 0, cars: 0, riders: 0, stranded: 0, trucks: 0, jam: 0, fares: 0, upkeep: 0, wear: 0 });
