import { SIZE, idx, inBounds, TERRAIN, KIND, isZone, anchorOf, sizeOf, MAX_LEVEL, ECON, NEEDS, ROADF, TOOLS, SERVICE, CIVIC, reachOf, ZOMBIE } from './constants.js';
import { deptOf, homeTaxBase, landNeed, lineName, maxLevel } from './world.js';
import { load, wear } from './transport.js';

const { NONE, ROAD, RES, COM, IND, HIGHWAY, RAIL, RUBBLE, STATION, PUMP, TOWER } = KIND;
const { WATER } = TERRAIN;
const ZONE = { [RES]: 'r', [COM]: 'c', [IND]: 'i' };
const LABEL = { [RES]: 'Homes', [COM]: 'Shops', [IND]: 'Industry', [HIGHWAY]: 'Highway', [RUBBLE]: 'Rubble', [STATION]: 'Train station' };
for (const t of TOOLS) if (t.kind !== null) LABEL[t.kind] ??= t.label;
const DENSITY_NAME = ['dense', 'light', 'medium'];
const services = Object.keys(SERVICE);
const nf = (n) => Math.round(n).toLocaleString('en-US');
const money = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/day`;
const count = (k, l) => k === RES ? ECON.housing[l] : ECON.jobs[k][l];
const needsRoad = (k) => CIVIC.has(k);

// Road access and power need not touch the same part of a landmark.
function connected(w, i, field) {
  const size = sizeOf(w.kind[i]);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) if (field[i + y * SIZE + x]) return true;
  return false;
}
const open = (w, i) => connected(w, i, w.powered) && (w.kind[i] === PUMP || connected(w, i, w.roadAccess));

function describe(w, i) {
  const k = w.kind[i], l = w.level[i], terrain = w.terrain[i], value = w.landValue[i];
  const land = value < 60 ? 'poor land' : value < 100 ? 'fair land' : value < 140 ? 'good land' : 'prime land';
  const parts = [];
  if (k === NONE) {
    parts.push(['Grass', 'Water', 'Forest'][terrain]);
    if (terrain !== WATER) parts.push(land);
  } else if (k === ROAD) {
    parts.push(`${l & ROADF.AVENUE ? 'Avenue' : 'Road'}${terrain === WATER ? ' bridge' : ''}${l & ROADF.RAILX ? ' with a level crossing' : ''}`);
    const r = load(w, i), v = w.traffic[i], cost = wear(w, i);
    parts.push(v ? `${nf(v)} trips a day · ${r < 0.5 ? 'quiet' : r < 0.85 ? 'busy' : r < 1.2 ? 'congested' : 'jammed'}` : 'no traffic');
    if (cost >= 0.05) parts.push(`wear ${money(cost)}`);
    const stops = w.lines.filter((ln) => ln.stops.includes(i));
    if (stops.length) parts.push(`bus stop: ${stops.map(lineName).join(', ')}`);
  } else if (k === RAIL) parts.push(terrain === WATER ? 'Railway bridge' : 'Railway');
  else if (k === STATION) {
    const lines = w.lines.filter((ln) => ln.stops.includes(i));
    parts.push(LABEL[k], lines.length ? lines.map(lineName).join(', ') : 'no train line stops here yet: use the Train line tool');
  } else if (k === HIGHWAY) parts.push('Highway', w.linked ? 'trade flowing into your city' : 'connect a road to it to bring in trade');
  else if (isZone(k)) {
    parts.push(LABEL[k]);
    if (w.density[i]) parts.push(DENSITY_NAME[w.density[i]]);
    parts.push(l ? `level ${l}` : 'empty lot');
    if (l) parts.push(`${count(k, l)} ${k === RES ? 'residents' : 'jobs'}`);
    if (!w.roadAccess[i]) parts.push('no road');
    if (!w.powered[i]) parts.push('no power');
    if (l > 1 && !w.watered[i]) parts.push('no water');
    if (w.roadAccess[i] && w.powered[i]) {
      if (l && l < maxLevel(w, i) && value < landNeed(k, l + 1)) parts.push('needs nicer surroundings to grow');
      else if (k !== IND) parts.push(land);
    }
    if (k === RES) parts.push(['no school or clinic', 'school nearby', 'clinic nearby', 'school and clinic nearby'][w.services[i] & 3]);
  } else if (needsRoad(k) || k === PUMP) {
    parts.push(LABEL[k]);
    if (open(w, i)) {
      parts.push('open');
      if (SERVICE[k]) parts.push(`serves homes within ${reachOf(w, k)} tiles`);
      if (k === PUMP) parts.push(`${nf(ECON.water[k])} water`);
    } else {
      parts.push('closed');
      if (!connected(w, i, w.powered)) parts.push('no power');
      if (needsRoad(k) && !connected(w, i, w.roadAccess)) parts.push(`needs a road within ${ECON.roadReach} tiles`);
    }
  } else {
    parts.push(LABEL[k]);
    if (ECON.power[k]) parts.push(`${nf(ECON.power[k])} power`);
    if (ECON.water[k]) parts.push(`${nf(ECON.water[k])} water`);
    if (k === RUBBLE) parts.push('bulldoze to clear');
  }
  if (w.fires.some((f) => anchorOf(w, f.i) === i)) parts.push('burning');
  if (terrain !== WATER && w.pollution[i] > 40) parts.push('polluted');
  if (w.crime[i] > 40) parts.push('high crime');
  if (w.cover[i] && k !== STATION && k !== ROAD) parts.push(w.cover[i] === 2 ? 'near a train station' : 'near a bus stop');
  return parts;
}

export function tileInfo(w, x, y) {
  return inBounds(x, y) ? describe(w, anchorOf(w, idx(x, y))).join(' · ') : '';
}

function blockers(w, i, advice) {
  const k = w.kind[i], z = ZONE[k], l = w.level[i], limit = maxLevel(w, i);
  if (!w.roadAccess[i]) advice.push(`Add a road within ${ECON.roadReach} tiles.`);
  if (!w.powered[i]) advice.push(w.powerGrid[i] ? 'No power. This power grid is full.' : 'No power. Connect a plant with roads or buildings.');
  if (!w.watered[i] && (l > 1 || (l === 1 && limit > 1))) advice.push(w.waterGrid[i] ? 'No water. This water grid is full.' : 'Connect a water tower or pump.');
  if (l >= limit) {
    if (limit < MAX_LEVEL) advice.push('At the density limit. Rezone at a higher density.');
    return;
  }
  if (w.powered[i] && ECON.powerUse[l + 1] - ECON.powerUse[l] > w.powerSpare[w.powerGrid[i]]) advice.push('Power grid full. Add a plant to this grid.');
  if (l && w.watered[i] && ECON.waterUse[l + 1] - ECON.waterUse[l] > w.waterSpare[w.waterGrid[i]]) advice.push('Water grid full. Add a water tower to this grid.');
  const need = landNeed(k, l + 1);
  if (w.landValue[i] < need) advice.push(`Land value is ${w.landValue[i]}. Level ${l + 1} needs ${need}. Add a park.`);
  if (w.capped[z]) advice.push(`Open the ${LABEL[NEEDS[z].kind]} to lift the growth cap.`);
  if (w.demand[z] < 0 || (!w.capped[z] && !w.demand[z])) advice.push(`Weak demand for ${LABEL[k].toLowerCase()}.`);
}

function served(w, i, reach) {
  const x = i % SIZE, y = (i / SIZE) | 0;
  let residents = 0;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = Math.abs(dy) - reach; dx <= reach - Math.abs(dy); dx++) {
      if (!inBounds(x + dx, y + dy)) continue;
      const j = idx(x + dx, y + dy);
      if (w.kind[j] === RES) residents += ECON.housing[w.level[j]];
    }
  }
  return residents;
}

export function inspect(w, x, y) {
  if (!inBounds(x, y)) return null;
  const i = anchorOf(w, idx(x, y)), k = w.kind[i], l = w.level[i];
  const [title, ...notes] = describe(w, i), rows = [], advice = [];
  const row = (label, value, tone = '') => rows.push([label, String(value), tone]);
  const connection = (label, connected) => row(label, connected ? 'Yes' : 'No', connected ? 'good' : 'bad');
  if (isZone(k)) {
    const z = ZONE[k], occupants = count(k, l);
    row(k === RES ? 'Residents' : 'Jobs', occupants);
    row('Density', ['Dense', 'Light', 'Medium'][w.density[i]]);
    row('Level', `${l} / ${maxLevel(w, i)}`);
    row('Land value', w.landValue[i]);
    row('Crime', w.crime[i], w.crime[i] > 40 ? 'bad' : '');
    row('Pollution', w.pollution[i], w.pollution[i] > 40 ? 'bad' : '');
    connection('Power', w.powered[i]);
    if (!w.watered[i] && l < 2) row('Water', 'Well');
    else connection('Water', w.watered[i]);
    connection('Road', w.roadAccess[i]);
    row('Services', services.filter((s) => w.services[i] & SERVICE[s].bit).map((s) => LABEL[s]).join(', ') || 'None');
    row('Transit', ['None', 'Bus stop nearby', 'Train nearby'][w.cover[i]]);
    const jobs = k === COM ? w.comJobs : w.industryJobs;
    const base = k === RES ? homeTaxBase(occupants, w.landValue[i]) : jobs ? w.taxBase[z] * occupants / jobs : 0;
    row('Tax', money(base * w.taxes[z] / 100));
    blockers(w, i, advice);
  } else if (k === ROAD) {
    const ratio = load(w, i);
    row('Traffic', `${nf(w.traffic[i])} trips/day`);
    row('Load', `${nf(ratio * 100)}%`, ratio >= 1 ? 'bad' : 'good');
    row('Wear', money(wear(w, i)));
  } else if (needsRoad(k) || ECON.power[k] || ECON.water[k] || k === TOWER) {
    const active = needsRoad(k) || k === PUMP ? open(w, i) : true;
    row('Status', active ? 'Open' : 'Closed', active ? 'good' : 'bad');
    if (SERVICE[k]) {
      const reach = reachOf(w, k);
      row('Reach', `${reach} tiles`);
      row('Residents served', nf(active ? served(w, i, reach) : 0));
    }
    if (k === TOWER) row('Reach', `${ZOMBIE.range} tiles`);
    if (ECON.power[k]) row('Power supply', nf(ECON.power[k]));
    if (ECON.water[k]) row('Water supply', nf(active ? ECON.water[k] : 0));
  } else if (k === NONE && w.terrain[i] !== WATER) {
    row('Land value', w.landValue[i]);
    row('Pollution', w.pollution[i]);
  }
  if (ECON.upkeep[k]) {
    const dept = deptOf(k);
    const base = ECON.upkeep[k] + (k === ROAD && l & ROADF.AVENUE ? ECON.avenueUpkeep : 0);
    row('Upkeep', money(base * (dept ? w.funding[dept] / 100 : 1)));
  }
  // The rows and advice already say the rest.
  const note = notes.filter((n) => (isZone(k) ? n === 'empty lot' || n === 'burning' : n !== 'open' && n !== 'closed'));
  return { i, title, note: note.join(' · '), rows, advice };
}
