// Moving disasters and fires. Only the actors in the save survive from one day to the next.
import { SIZE, N, idx, inBounds, TERRAIN, KIND, isZone, SERVICE, DISASTER, ZOMBIE } from './constants.js';
import { rand, wreck, recompute } from './world.js';
import { step } from './transport.js';

export const DISASTERS = [
  { id: 'fire', name: 'Fire', text: 'Start a fire in a building. Fire stations can stop the spread.' },
  { id: 'tornado', name: 'Tornado', text: 'Send a tornado through town for up to 26 days.' },
  { id: 'quake', name: 'Earthquake', text: 'Shake buildings, roads and rails within 9 tiles. Fires may follow.' },
  { id: 'crab', name: 'Giant crab', text: 'A giant crab hunts pollution for 40 days. Watchtowers drive it back.' },
];

const { NONE, ROAD, HIGHWAY, RAIL, RUBBLE, PUMP, WATERTOWER, COM, IND, COAL, NUCLEAR, TOWER } = KIND;
const fireBit = SERVICE[KIND.FIRE].bit;
const sites = new Uint16Array(N); // scratch for picking a random built tile
const track = (k) => k === ROAD || k === RAIL;
const burning = (w, i) => w.fires.some((f) => f.i === i);
const losses = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'building' : 'buildings'} lost.`;

function built(w, i) {
  const k = w.kind[i];
  return k !== NONE && k !== HIGHWAY && k !== RUBBLE && (!isZone(k) || w.level[i] > 0);
}

function flammable(w, i) {
  const k = w.kind[i];
  if (k === NONE) return w.terrain[i] === TERRAIN.FOREST;
  return !track(k) && k !== PUMP && k !== WATERTOWER && built(w, i);
}

function ignite(w, i) {
  if (w.fires.length < DISASTER.maxFires && flammable(w, i) && !burning(w, i)) w.fires.push({ i, left: DISASTER.burnDays });
}

function startFire(w, i, events) {
  ignite(w, i);
  events.push({ type: 'warning', at: i, text: 'Fire has broken out. Check fire station coverage.' });
}

// A single uniform roll covers both the daily chance and each building's share of it.
function accident(w, events) {
  if (w.fires.length >= DISASTER.maxFires) return;
  let roll = rand(w) * (w.council.policies.includes('alarms') ? 400000 : 200000);
  if (roll >= N * 4) return; // even a map full of coal plants cannot reach this roll
  for (let i = 0; i < N; i++) {
    const k = w.kind[i];
    if (k === NONE || !flammable(w, i)) continue;
    const weight = k === COAL ? 4 : k === IND ? 2.5 : k === COM ? 1.2 : 1;
    roll -= weight * (w.services[i] & fireBit ? 0.3 : 1);
    if (roll < 0) {
      // Crews deal with fires in their area on their own; the mayor hears about the others.
      if (w.services[i] & fireBit) ignite(w, i);
      else if (!burning(w, i)) startFire(w, i, events);
      return;
    }
  }
}

function nearby(at, radius, visit) {
  const x = at % SIZE, y = (at / SIZE) | 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 <= radius * radius && inBounds(x + dx, y + dy)) visit(idx(x + dx, y + dy), d2);
    }
  }
}

// Count a whole building once, even when several of its tiles are hit.
function damage(w, i, events, storm) {
  const k = w.kind[i];
  if (!wreck(w, i)) return false;
  if (storm && !track(k)) storm.lost++;
  if (k === NUCLEAR) {
    nearby(i, 5, (j) => ignite(w, j));
    events.push({ type: 'warning', at: i, text: 'Nuclear meltdown. Check for fires within 5 tiles.' });
  }
  return true;
}

function burn(w, events) {
  let changed = false;
  // Walk backwards so new fires keep their full first day.
  for (let n = w.fires.length - 1; n >= 0; n--) {
    const f = w.fires[n], i = f.i;
    if (!flammable(w, i) || rand(w) < (w.services[i] & fireBit ? 0.3 : 0.02)) {
      w.fires.splice(n, 1);
      continue;
    }
    if (--f.left === 0) {
      w.fires.splice(n, 1);
      if (w.kind[i] === NONE) w.terrain[i] = TERRAIN.GRASS;
      else damage(w, i, events);
      changed = true;
    }
    for (let d = 0; d < 4 && w.fires.length < DISASTER.maxFires; d++) {
      const j = step(i, d);
      // Low enough that an unattended fire takes a handful of buildings, not the whole block.
      if (j >= 0 && flammable(w, j) && rand(w) < 0.016 * (w.services[j] & fireBit ? 0.25 : 1)) ignite(w, j);
    }
  }
  return changed;
}

function quake(w, at, events) {
  const hits = { lost: 0 }, sparks = [];
  let changed = false;
  nearby(at, 9, (i, d2) => {
    const chance = 0.25 * (1 - Math.sqrt(d2) / 9);
    if (built(w, i) && rand(w) < (track(w.kind[i]) ? chance / 3 : chance)) changed = damage(w, i, events, hits) || changed;
    if (flammable(w, i) && !burning(w, i)) sparks.push(i);
  });
  for (let n = 0; n < 3 && sparks.length; n++) {
    const [i] = sparks.splice(Math.floor(rand(w) * sparks.length), 1);
    ignite(w, i);
  }
  events.push({ type: 'warning', at, shake: true, text: `Earthquake. ${losses(hits.lost)}` });
  return changed;
}

function tornado(w, s, events) {
  const dx = s.tx - s.x, dy = s.ty - s.y;
  if (!dx && !dy) {
    s.left = 0;
    return false;
  }
  const horizontal = Math.abs(dx) > Math.abs(dy);
  const wobble = Math.max(Math.abs(dx), Math.abs(dy)) > 2 && rand(w) < 0.25 ? (rand(w) < 0.5 ? 1 : -1) : 0;
  const x = s.x + (dx ? Math.sign(dx) : wobble);
  const y = s.y + (dy ? Math.sign(dy) : wobble);
  if (!inBounds(x, y)) {
    s.left = 0;
    return false;
  }
  s.x = x;
  s.y = y;
  if (x === s.tx && y === s.ty) {
    if (horizontal) s.tx = dx > 0 ? SIZE - 1 : 0;
    else s.ty = dy > 0 ? SIZE - 1 : 0;
  }
  let changed = false;
  for (let ty = y - 1; ty <= y + 1; ty++) {
    for (let tx = x - 1; tx <= x + 1; tx++) {
      if (inBounds(tx, ty) && rand(w) < (x === tx && y === ty ? 0.8 : 0.2)) changed = damage(w, idx(tx, ty), events, s) || changed;
    }
  }
  if (x === s.tx && y === s.ty) s.left = 0;
  return changed;
}

function crab(w, s, events) {
  const dx = s.tx - s.x, dy = s.ty - s.y;
  if (Math.abs(dx) > Math.abs(dy)) s.x += Math.sign(dx);
  else s.y += Math.sign(dy);
  const at = idx(s.x, s.y);
  nearby(at, ZOMBIE.range, (i) => {
    if (w.kind[i] === TOWER && s.health) s.health--;
  });
  if (!s.health) return false;
  const changed = rand(w) < 0.5 && damage(w, at, events, s);
  if (s.x === s.tx && s.y === s.ty) {
    let worst = -1, nearest = Infinity;
    nearby(at, 10, (i, d2) => {
      if (i === at || !built(w, i)) return;
      const smog = w.pollution[i];
      if (smog > worst || (smog === worst && d2 < nearest)) {
        worst = smog;
        nearest = d2;
        s.tx = i % SIZE;
        s.ty = (i / SIZE) | 0;
      }
    });
  }
  return changed;
}

function advance(w, events) {
  const s = w.storm, giant = s.id === 'crab';
  const changed = giant ? crab(w, s, events) : tornado(w, s, events);
  const beaten = giant && !s.health;
  if (--s.left <= 0 || beaten) {
    let text = giant ? 'The giant crab has left.' : 'The tornado has passed.';
    if (beaten) {
      w.money += s.prize;
      text = `Watchtowers drove the crab away.${s.prize ? ` Reward $${s.prize.toLocaleString('en-US')}.` : ''}`;
    }
    events.push({ type: beaten ? 'milestone' : 'info', at: idx(s.x, s.y), text: `${text} ${losses(s.lost)}` });
    w.storm = null;
  }
  return changed;
}

// Only chance pays a prize: calling crabs from the menu onto a ring of towers must not earn money.
function begin(w, id, events, prize) {
  if (w.storm) return { reason: 'Wait for the current disaster to end.' };
  if (!DISASTERS.some((d) => d.id === id)) return { reason: 'Unknown disaster.' };
  if (id === 'fire' && w.fires.length >= DISASTER.maxFires) return { reason: 'Too many fires are already burning.' };
  let at = -1, count = 0;
  for (let i = 0; i < N; i++) {
    if (!built(w, i)) continue;
    if (id === 'crab') {
      if (at < 0 || w.pollution[i] > w.pollution[at]) at = i;
    } else if (id !== 'fire' || (flammable(w, i) && !burning(w, i))) sites[count++] = i;
  }
  if (count) at = sites[Math.floor(rand(w) * count)];
  if (at < 0) return { reason: id === 'fire' ? 'No buildings can catch fire.' : 'Build something first.' };
  if (id === 'fire') {
    startFire(w, at, events);
    return {};
  }
  const tx = at % SIZE, ty = (at / SIZE) | 0;
  if (id === 'crab') {
    let water = -1, best = Infinity;
    for (let i = 0; i < N; i++) {
      if (w.terrain[i] !== TERRAIN.WATER) continue;
      const d2 = (i % SIZE - tx) ** 2 + (((i / SIZE) | 0) - ty) ** 2;
      if (d2 < best) (best = d2), (water = i);
    }
    if (water < 0) return { reason: 'The giant crab needs water to climb out of.' };
    w.storm = { id, x: water % SIZE, y: (water / SIZE) | 0, left: 40, tx, ty, health: DISASTER.crabHealth, lost: 0, prize };
    events.push({ type: 'warning', at: water, text: 'A giant crab is heading for pollution. Build watchtowers in its path.' });
  } else if (id === 'tornado') {
    const horizontal = rand(w) < 0.5, offset = rand(w) < 0.5 ? 14 : -14;
    const start = (t) => t + offset < 0 || t + offset >= SIZE ? t - offset : t + offset;
    const x = horizontal ? start(tx) : tx, y = horizontal ? ty : start(ty);
    w.storm = { id, x, y, left: 26, tx, ty, health: 0, lost: 0, prize: 0 };
    events.push({ type: 'warning', at: idx(x, y), text: 'A tornado is heading into town.' });
  }
  w.disasters.safe = w.day + DISASTER.quietDays;
  return { changed: id === 'quake' && quake(w, at, events) };
}

function settle(w) {
  // A strike on one part of a building also puts out fires on its other parts.
  for (let n = w.fires.length - 1; n >= 0; n--) if (!flammable(w, w.fires[n].i)) w.fires.splice(n, 1);
  w.rev++;
  recompute(w);
}

export function startDisaster(w, id) {
  const events = [];
  const { reason = '' } = begin(w, id, events, 0);
  if (!reason) settle(w); // even a lone fire must reach a paused map
  return { ok: !reason, reason, events };
}

export function disasterTick(w, events) {
  let changed = burn(w, events);
  if (w.storm) changed = advance(w, events) || changed;
  if (w.disasters.random && w.day >= w.disasters.safe) {
    accident(w, events);
    if (!w.storm && w.population >= DISASTER.population && rand(w) < 1 / 1080) {
      const id = DISASTERS[1 + Math.floor(rand(w) * 3)].id;
      if (begin(w, id, events, DISASTER.crabReward).changed) changed = true;
    }
  }
  if (changed) settle(w);
}
