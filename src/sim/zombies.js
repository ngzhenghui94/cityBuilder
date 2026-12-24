// Zombie outbreak scenario. Each wave walks in from one map edge, heads for the nearest developed
// zone and knocks buildings down a level at a time; bitten homes can add to the horde. Watchtowers
// shoot zombies in range. Clearing the last wave pays a reward. Pure logic, deterministic via rand().

import { SIZE, N, idx, TERRAIN, KIND, isZone, ZOMBIE } from './constants.js';
import { rand, recompute } from './world.js';

const SIDES = ['north', 'east', 'south', 'west'];
const dist = new Int32Array(N); // walking distance to the nearest developed zone, -1 = no way there
const queue = new Int32Array(N);

/** Sound the alarm. False if an outbreak is already running. */
export function startOutbreak(world) {
  if (world.horde) return false;
  world.horde = { wave: 0, next: world.day + ZOMBIE.firstWave, id: 1 };
  return true;
}

// zombies cannot swim, but they do use bridges
const walkable = (world, i) => world.terrain[i] !== TERRAIN.WATER || world.kind[i] === KIND.ROAD || world.kind[i] === KIND.RAIL;
// tile next to i in direction d (east, west, south, north), or -1 off the map
function next(i, d) {
  const x = i % SIZE;
  if (d === 0) return x < SIZE - 1 ? i + 1 : -1;
  if (d === 1) return x > 0 ? i - 1 : -1;
  if (d === 2) return i < N - SIZE ? i + SIZE : -1;
  return i >= SIZE ? i - SIZE : -1;
}

// Breadth-first flood from every developed zone tile; returns how many there are.
function flood(world) {
  const { kind, level } = world;
  let head = 0, tail = 0;
  dist.fill(-1);
  for (let i = 0; i < N; i++) if (isZone(kind[i]) && level[i]) (dist[i] = 0), (queue[tail++] = i);
  const sources = tail;
  while (head < tail) {
    const i = queue[head++];
    for (let d = 0; d < 4; d++) {
      const j = next(i, d);
      if (j >= 0 && dist[j] < 0 && walkable(world, j)) (dist[j] = dist[i] + 1), (queue[tail++] = j);
    }
  }
  return sources;
}

function spawnWave(world, events, sources) {
  const h = world.horde, e = SIZE - 1;
  const want = Math.min(ZOMBIE.max - world.zombies.length, ZOMBIE.waves[h.wave] + Math.floor(world.population / ZOMBIE.perPop));
  const at = (side, t) => idx(...[[t, 0], [e, t], [t, e], [0, t]][side]);
  const ok = (i) => (sources ? dist[i] >= 0 : walkable(world, i)); // only where there is a way into town
  // a random edge with at least one way in (the river can cut one or two off)
  const first = Math.floor(rand(world) * 4);
  let side = first;
  for (let k = 0; k < 4; k++, side = (first + k) & 3) {
    let open = false;
    for (let t = 0; t < SIZE && !open; t++) open = ok(at(side, t));
    if (open) break;
  }
  let n = 0;
  for (let tries = 0; n < want && tries < want * 40; tries++) {
    let i = at(side, Math.floor(rand(world) * SIZE));
    if (!ok(i)) continue;
    // Sources sit at distance zero, so there is always a neighbour one step closer.
    while (dist[i] > ZOMBIE.walk) for (let d = 0; d < 4; d++) {
      const j = next(i, d);
      if (j >= 0 && dist[j] === dist[i] - 1) { i = j; break; }
    }
    world.zombies.push({ id: h.id++, x: i % SIZE, y: (i / SIZE) | 0 });
    n++;
  }
  h.wave++;
  h.next = world.day + ZOMBIE.waveGap;
  events.push({ type: 'warning', text: `Wave ${h.wave} of ${ZOMBIE.waves.length}: ${n} zombies shamble in from the ${SIDES[side]}! Build Watchtowers.` });
}

function shoot(world) {
  const r2 = ZOMBIE.range ** 2;
  for (let i = 0; i < N && world.zombies.length; i++) {
    if (world.kind[i] !== KIND.TOWER) continue;
    const tx = i % SIZE, ty = (i / SIZE) | 0;
    let shots = ZOMBIE.shots;
    world.zombies = world.zombies.filter((z) => !(shots > 0 && (z.x - tx) ** 2 + (z.y - ty) ** 2 <= r2 && shots--));
  }
}

// Each zombie bites the building it stands in, or takes one step down the distance field.
// One cut off from town (a bridge bulldozed behind it) wanders off, so an outbreak can always end.
function walkAndBite(world, sources) {
  const { kind, level } = world;
  let changed = false;
  const born = [];
  world.zombies = world.zombies.filter((z) => {
    const here = idx(z.x, z.y);
    if (dist[here] === 0 && level[here]) {
      if (rand(world) < ZOMBIE.bite) {
        level[here]--;
        changed = true;
        if (kind[here] === KIND.RES && rand(world) < ZOMBIE.turn) born.push({ x: z.x, y: z.y });
      }
      return true;
    }
    if (dist[here] < 0) return !sources; // nothing left to eat: loiter until something regrows
    let best = here;
    for (let k = 0, d0 = Math.floor(rand(world) * 4); k < 4; k++) {
      const j = next(here, (d0 + k) & 3);
      if (j >= 0 && dist[j] >= 0 && dist[j] < dist[best]) best = j;
    }
    z.x = best % SIZE;
    z.y = (best / SIZE) | 0;
    return true;
  });
  for (const b of born) if (world.zombies.length < ZOMBIE.max) world.zombies.push({ id: world.horde.id++, ...b });
  if (changed) {
    world.rev++;
    recompute(world);
  }
}

export function zombieTick(world, events) {
  const h = world.horde;
  if (!h) return;
  const sources = flood(world);
  if (h.wave < ZOMBIE.waves.length && world.day >= h.next) spawnWave(world, events, sources);
  shoot(world);
  walkAndBite(world, sources);
  if (h.wave >= ZOMBIE.waves.length && !world.zombies.length) {
    world.horde = null;
    world.money += ZOMBIE.reward;
    events.push({ type: 'milestone', text: `The outbreak is over and the city survived! Bonus $${ZOMBIE.reward}` });
  }
}
