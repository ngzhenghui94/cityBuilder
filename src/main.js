// Wires the simulation, the renderer and the HUD together and runs the game loop.
import { SAVE_KEY, CITY_NAMES, TOOLS, TOOL_BY_ID, SERVICE, SIZE, ZOMBIE, idx, isZone } from './sim/constants.js';
import { createWorld, canPlace, applyTool, setTax, nameCity, lineName } from './sim/world.js';
import { tick, setPolicy, setFunding, takeLoan, repayLoan } from './sim/sim.js';
import { inspect, tileInfo } from './sim/inspect.js';
import { startDisaster } from './sim/disasters.js';
import { acceptPledge, abandonPledge } from './sim/council.js';
import { updateWishes } from './sim/wishes.js';
import { addLine, removeLine, setVehicles, checkLine, canStop } from './sim/transport.js';
import { createCity } from './sim/starter.js';
import { startOutbreak } from './sim/zombies.js';
import { serialize, deserialize, isOlderSave, isSmallSave, UPGRADE_GRANT } from './sim/save.js';
import { createRenderer } from './render/renderer.js';
import { createUI } from './ui/ui.js';
import { attachInput } from './ui/input.js';

const TICK_SECONDS = 0.6; // one game day at speed 1
const MAX_TICKS_PER_FRAME = 5;
const AUTOSAVE_DAYS = 30;
// Autosaves get their own slot. Sharing one with the Save button would let an autosave of a brand-new
// city silently replace the city the player saved by hand a minute earlier.
const AUTO_KEY = `${SAVE_KEY}.auto`;

// localStorage can throw (private mode, quota, blocked): a failed read is "no save", a failed write is false.
function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key) {
  try {
    localStorage.setItem(key, serialize(world));
    return true;
  } catch {
    return false;
  }
}
const newSeed = () => (Math.random() * 2 ** 32) >>> 0;
// A new game starts with a grown town; `?blank` in the URL gives empty land instead.
const BLANK = new URLSearchParams(location.search).has('blank');
function newWorld(blank = BLANK) {
  const next = (blank ? createWorld : createCity)(newSeed());
  nameCity(next, CITY_NAMES[next.seed % CITY_NAMES.length]);
  return next;
}
const news = [];

let world, renderer;
let wishRev;
let linked = false; // last known highway link, to announce the moment a road connects it
let linesOpen = false, linesHighlight = null;
const draft = { stops: [] }; // the line being drawn with a line tool: stop tiles in order
let speed = 1;
let pending = 0; // game seconds not yet turned into ticks

const canvas = document.getElementById('game');
const root = document.getElementById('ui');
const ui = createUI(root, {
  onSpeed: setSpeed,
  onTax: (percent, zone) => setTax(world, percent, zone),
  onFunding: (dept, percent) => setFunding(world, dept, percent),
  onTakeLoan: () => takeLoan(world),
  onRepayLoan: () => repayLoan(world),
  onRename: (text) => nameCity(world, text),
  getWorld: () => world,
  getNews: () => news,
  onFocus: (tile) => renderer.focus(tile),
  onPreview: (tiles) => renderer.setPreview(tiles, true),
  mapImage: (ctx) => renderer.mapImage(ctx),
  viewCorners: () => renderer.viewCorners(),
  onAcceptPledge(id) {
    const result = acceptPledge(world, id);
    if (result.ok && draft.stops.length) showDraft();
    return result;
  },
  onAbandonPledge: () => abandonPledge(world),
  onPolicy: (id, enabled) => setPolicy(world, id, enabled),
  onNew({ name, blank, funds }) {
    const next = newWorld(blank);
    nameCity(next, name);
    next.money = funds;
    show(next);
  },
  onRandomDisasters: (on) => { world.disasters.random = on; },
  onDisaster(id) {
    if (id === 'zombies') {
      if (!startOutbreak(world)) return ui.toast('The city is already under attack.', 'warning');
      return announce([{ type: 'warning', text: `Outbreak! The first wave arrives in ${ZOMBIE.firstWave} days. Build Watchtowers (T).` }]);
    }
    const result = startDisaster(world, id);
    if (!result.ok) return ui.toast(result.reason, 'warning');
    announce(result.events);
    const site = result.events.findLast((event) => event.at != null);
    if (site) renderer.focus(site.at);
    refreshWishes();
  },
  onTool(tool) {
    draft.stops = [];
    showDraft();
    // drawing a line shows the others, so new stops can share theirs
    renderer?.suggestSites(tool);
    renderer?.setView(ui.getView(), !!tool?.mode || linesOpen, linesHighlight);
  },
  onView: (view) => renderer?.setView(view),
  onLines(open, highlight) {
    linesOpen = open;
    linesHighlight = highlight;
    renderer?.setView(ui.getView(), open || !!ui.getTool()?.mode, highlight);
  },
  onLineVehicles(id, step) {
    const line = world.lines.find((l) => l.id === id);
    if (!line) return;
    const r = setVehicles(world, id, line.vehicles + step);
    if (!r.ok) ui.toast(r.reason[0].toUpperCase() + r.reason.slice(1), 'warning');
  },
  onLineDelete(id) {
    const line = world.lines.find((l) => l.id === id);
    if (line && removeLine(world, id)) {
      refreshWishes();
      ui.toast(`${lineName(line)} closed.`, 'info');
    }
  },
  onRouteFinish: () => finishDraft(),
  onRouteUndo() {
    draft.stops.pop();
    showDraft();
  },
  onRouteCancel() {
    draft.stops = [];
    showDraft();
  },
  onSave: () => (write(SAVE_KEY) ? ui.toast('City saved.', 'info') : ui.toast('Could not save: browser storage is unavailable.', 'warning')),
  onLoad() {
    const text = read(SAVE_KEY);
    if (!text) return ui.toast('No saved city yet. Use Save first.', 'warning');
    try {
      show(deserialize(text));
      if (!upgradeNotice(text)) ui.toast('City loaded.', 'info');
    } catch (err) {
      ui.toast(err.message, 'warning');
    }
  },
});

try {
  renderer = createRenderer(canvas);
} catch (err) {
  // nothing can be drawn or played: swap the HUD for a message that stays
  root.innerHTML = '<p class="panel hint">This game needs WebGL, which this browser could not start.</p>';
  throw err;
}

function setSpeed(next) {
  speed = next;
}

function announce(events) {
  for (const { text, type, at, shake } of events) {
    news.unshift({ day: world.day, text, type, at });
    if (news.length > 30) news.pop();
    ui.toast(text, type, at);
    if (shake) renderer.shake();
  }
}

function upgradeNotice(text) {
  const older = isOlderSave(text), small = isSmallSave(text);
  if (older) ui.toast(`Your city now has water, police and fire services. A $${UPGRADE_GRANT.toLocaleString('en-US')} grant will help you set them up.`, 'info');
  if (small) ui.toast('The map is bigger now. There is new land around your city.', 'info');
  return older || small;
}

// The middle of what is built, or of the map. A city from the old map lies off centre.
function lookAtCity() {
  let x = 0, y = 0, n = 0;
  for (let i = 0; i < world.kind.length; i++) if (isZone(world.kind[i])) (x += i % SIZE), (y += Math.floor(i / SIZE)), n++;
  renderer.rig.setView({ target: n ? [x / n + 0.5 - SIZE / 2, y / n + 0.5 - SIZE / 2] : [0, 0] });
}

function show(next) {
  news.length = 0;
  ui.showInspector(null);
  ui.setTool(null);
  world = next;
  linked = next.linked;
  pending = 0;
  draft.stops = [];
  refreshWishes(true);
  renderer.setWorld(world);
  lookAtCity();
  showDraft();
}

function refreshWishes(reset = false) {
  if (!reset && wishRev === world.rev) return;
  wishRev = world.rev;
  const { progress, earned } = updateWishes(world);
  ui.setWishes(progress, reset);
  for (const wish of earned) ui.toast(`${wish.name}! +$${wish.bonus} and a new balloon`, 'milestone');
}

// --- drawing a new line: click stops in order, Enter (or a click on the first stop) opens it
const draftMode = () => ui.getTool()?.mode ?? null;
function showDraft() {
  const mode = draftMode();
  if (!mode) {
    renderer?.setDraft(null);
    return ui.setDraft(null);
  }
  draft.stops = draft.stops.filter((i) => canStop(world, mode, i)); // a stop may have been bulldozed meanwhile
  const check = draft.stops.length > 1 ? checkLine(world, mode, draft.stops) : { ok: false, reason: '' };
  renderer?.setDraft(check.ok ? check.path : null, draft.stops);
  const broke = world.money < TOOL_BY_ID[mode].cost;
  ui.setDraft({ mode, stops: draft.stops.length, ok: check.ok && !broke, reason: check.ok ? 'not enough money' : check.reason, tiles: check.ok ? check.path.length : 0 });
}
function finishDraft() {
  const mode = draftMode();
  if (!mode || draft.stops.length < 2) return;
  const r = addLine(world, mode, draft.stops);
  if (!r.ok) return ui.toast(r.reason[0].toUpperCase() + r.reason.slice(1), 'warning');
  ui.toast(`${lineName(r.line)} opens with ${r.line.stops.length} stops. Add ${mode === 'bus' ? 'buses' : 'trains'} in Lines (L) as riders come.`, 'milestone');
  draft.stops = [];
  refreshWishes();
  showDraft();
  if (!linesOpen) ui.openLines(true);
}
const route = {
  // what a click on `tile` would do with the line tool, for the hover line and preview colour
  check({ x, y }) {
    const mode = draftMode(), i = idx(x, y), n = draft.stops.length;
    if (!canStop(world, mode, i)) return { ok: false, text: mode === 'bus' ? 'Bus stops go on roads' : 'Trains stop at stations: build one on a track first' };
    if (n >= 2 && i === draft.stops[0]) return { ok: true, text: 'Click to close the loop and open the line' };
    if (i === draft.stops[n - 1]) return { ok: false, text: 'Already the last stop' };
    if (n >= 1) {
      const c = checkLine(world, mode, [...draft.stops, i]);
      if (!c.ok && /joins/.test(c.reason)) return { ok: false, text: c.reason[0].toUpperCase() + c.reason.slice(1) };
    }
    return { ok: true, text: `Click to add ${mode === 'bus' ? 'stop' : 'station'} ${n + 1}` };
  },
  click(tile) {
    const c = route.check(tile), i = idx(tile.x, tile.y);
    if (!c.ok) return ui.toast(c.text, 'warning');
    if (draft.stops.length >= 2 && i === draft.stops[0]) return finishDraft();
    draft.stops.push(i);
    showDraft();
  },
};

// Where the player left off (autosave), else their manual save, else a new town.
// Skip old bare-land autosaves, but keep decisions made before the first build.
function firstWorld() {
  let damaged = false;
  for (const key of [AUTO_KEY, SAVE_KEY]) {
    const text = read(key);
    if (!text) continue;
    try {
      const saved = deserialize(text);
      const { active, round, policies } = saved.council;
      if (active || round || policies.length || saved.kind.some((k) => k)) {
        upgradeNotice(text);
        return saved;
      }
    } catch {
      damaged = true;
    }
  }
  if (damaged) ui.toast('Your saved city could not be read, so here is a new town.', 'warning');
  return newWorld();
}
show(firstWorld());

let lastFail = '', lastFailAt = 0;
let lineList = []; // lines before the last build, to tell the player when bulldozing closed one
canvas.addEventListener('pointerdown', () => (lineList = [...world.lines]), true);
const input = attachInput(canvas, {
  renderer,
  route,
  getWorld: () => world,
  getTool: ui.getTool,
  canPlace,
  applyTool,
  tileInfo,
  onHover: ui.setHoverInfo,
  onInspect: (tile) => ui.showInspector(tile && inspect(world, tile.x, tile.y)),
  onBuilt(count, spent, x, y, tool) {
    ui.receipt(count, spent, x, y, tool);
    refreshWishes();
    if (world.linked && !linked) ui.toast('Connected to the highway! Trade brings more demand for homes, shops and industry.', 'milestone');
    linked = world.linked;
    for (const line of lineList) if (!world.lines.some((l) => l.id === line.id)) ui.toast(`${lineName(line)} closed: it lost its ${line.mode === 'bus' ? 'stops' : 'stations'}.`, 'warning');
    lineList = [...world.lines];
  },
  onFail(reason) {
    const now = performance.now();
    if (reason === lastFail && now - lastFailAt < 1500) return; // repeated clicks on the same problem: one toast
    lastFail = reason;
    lastFailAt = now;
    ui.toast(reason[0].toUpperCase() + reason.slice(1), 'warning');
  },
});

const autosave = () => write(AUTO_KEY);
document.addEventListener('visibilitychange', () => document.hidden && autosave());
window.addEventListener('pagehide', autosave);

let last = performance.now(), lastWorld, lastRev, lastDay;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.25); // a tab coming back from the background is one short step
  last = now;
  // Decisions suspend the clock without overriding the player's chosen speed.
  const rate = ui.timePaused() ? 0 : speed;
  pending += dt * rate;
  for (let n = 0; rate && n < MAX_TICKS_PER_FRAME && pending >= TICK_SECONDS; n++) {
    pending -= TICK_SECONDS;
    const calm = !world.storm, events = tick(world);
    announce(events);
    // A storm or an earthquake is worth watching: drop out of fast forward when one strikes.
    if ((calm && world.storm) || events.some((e) => e.shake)) speed = Math.min(speed, 1);
    refreshWishes();
    if (world.day % AUTOSAVE_DAYS === 0) autosave();
  }
  pending = Math.min(pending, TICK_SECONDS); // drop any backlog instead of fast-forwarding later
  // A new town, growth or demolition can change coverage under a stationary pointer.
  if (world !== lastWorld || world.rev !== lastRev || world.day !== lastDay) {
    lastWorld = world;
    lastRev = world.rev;
    lastDay = world.day;
    if (draft.stops.length) showDraft();
    const tool = ui.getTool();
    if (SERVICE[tool?.kind]) input.refresh();
  }
  ui.update(world, rate); // the budget refreshes transport before we draw the overlays
  renderer.render(dt, rate);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For the smoke test and for poking at the game from the console.
window.__game = {
  get world() {
    return world;
  },
  renderer,
  ui,
  tick,
  disasters: startDisaster,
  applyTool,
  TOOLS,
  setSpeed,
  addLine,
  setVehicles,
};
