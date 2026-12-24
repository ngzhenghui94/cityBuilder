// End-to-end smoke test: serves the built game, opens it in headless Chrome, builds a town and plays it.
// Run `npm run build` first (or point SMOKE_DIST at another build folder). Exits non-zero on any failure.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOTS = process.env.SMOKE_SHOTS || join(tmpdir(), 'citybuilder-smoke');
const GPU_ARGS = [
  ['--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'],
  ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'], // no GPU: software WebGL
];
const ROOT = new URL('..', import.meta.url).pathname;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

async function startPreview() {
  const port = await freePort();
  const dist = process.env.SMOKE_DIST ? ['--outDir', process.env.SMOKE_DIST] : [];
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', ...dist, '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const url = `http://127.0.0.1:${port}/`;
  for (let tries = 0; tries < 100; tries++) {
    if (child.exitCode !== null) break;
    if (await fetch(url).then((r) => r.ok, () => false)) return { child, url };
    await sleep(100);
  }
  child.kill();
  throw new Error(`vite preview did not start (did you run "npm run build"?)\n${log}`);
}

// ---- code that runs inside the page -------------------------------------------------------

// A snapshot that must survive a save / reload unchanged.
function pageState() {
  const w = window.__game.world;
  let tiles = 0;
  for (let i = 0; i < w.kind.length; i++) tiles = (tiles * 31 + w.kind[i] * 64 + w.level[i] * 4 + w.density[i]) >>> 0;
  const { name, taxes, funding, loans, history, fires, storm, disasters } = w;
  return { day: w.day, population: w.population, money: w.money, seed: w.seed, tiles, council: w.council, name, taxes, funding, loans, history, fires, storm, disasters, lines: JSON.stringify(w.lines.map((l) => [l.id, l.mode, l.stops, l.vehicles])) };
}

// The test town is laid out round (32, 32), which stands for the centre of a map of any size.
// Screen position of the centre of tile (x, y), for clicking it with the mouse.
function pageTileScreen([x, y]) {
  const { renderer } = window.__game, cam = renderer.camera;
  const v = new cam.position.constructor(x + 0.5 - 32, 0, y + 0.5 - 32).project(cam);
  return [Math.round(((v.x + 1) * innerWidth) / 2), Math.round(((1 - v.y) * innerHeight) / 2)];
}

// Railway south of the test town: track, two stations, a train line with two trains.
function pageBuildRail() {
  const g = window.__game, w = g.world, size = Math.sqrt(w.kind.length);
  const tool = Object.fromEntries(g.TOOLS.map((t) => [t.id, t]));
  w.money += 20000;
  const failed = [], o = size / 2 - 32, at = (x, y) => (y + o) * size + x + o;
  for (let x = 27; x <= 36; x++) g.applyTool(w, tool.rail, x + o, 37 + o, false) || failed.push(`rail@${x}`);
  for (const x of [28, 35]) g.applyTool(w, tool.station, x + o, 37 + o) || failed.push(`station@${x}`);
  const r = g.addLine(w, 'train', [at(28, 37), at(35, 37)]);
  if (!r.ok) failed.push(`line: ${r.reason}`);
  else g.setVehicles(w, r.line.id, 2);
  return { failed, lines: w.lines.map((l) => [l.mode, l.ok, l.vehicles]) };
}

const pageRoads = () => {
  const w = window.__game.world, size = Math.sqrt(w.kind.length), out = [];
  for (let i = 0; i < w.kind.length; i++) if (w.kind[i] === 1) out.push([i % size, Math.floor(i / size)]);
  return out;
};

// Builds a small town on the always-grass centre of the map, plus a bridge if the map has a short crossing.
function pageBuildTown(roadsToClear) {
  const g = window.__game, w = g.world, size = Math.sqrt(w.kind.length);
  const tool = Object.fromEntries(g.TOOLS.map((t) => [t.id, t]));
  const failed = [];
  const o = size / 2 - 32;
  const put = (id, x, y) => g.applyTool(w, tool[id], x + o, y + o) || failed.push(`${id}@${x},${y}`);
  const area = (id, x0, y0, x1, y1) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(id, x, y);
  };
  g.setSpeed(0);
  for (const [x, y] of roadsToClear) put('bulldoze', x - o, y - o); // the roads the mouse test drew
  w.money += 3000; // the starting funds do not cover water, police and fire as well

  for (let k = 27; k <= 36; k++) put('road', k, 31);
  for (let k = 27; k <= 36; k++) if (k !== 31) put('road', 31, k);
  for (let k = 27; k <= 36; k++) if (k !== 31) put('road', k, 35);
  area('res', 27, 29, 30, 30);
  area('res', 32, 29, 36, 30);
  area('com', 27, 32, 30, 33);
  area('ind', 32, 32, 36, 33);
  put('wind', 33, 34);
  put('coal', 36, 34);
  put('park', 27, 28);
  put('watertower', 34, 34);
  put('police', 29, 34);
  put('fire', 32, 34);

  // Bridge: the first west-east run of 1..5 water tiles with land on both ends.
  let bridge = 0;
  const water = (x, y) => w.terrain[y * size + x] === 1;
  search: for (let y = 0; y < size; y++)
    for (let x = 1; x < size - 1; x++) {
      if (water(x - 1, y) || !water(x, y)) continue;
      let end = x;
      while (end < size && water(end, y)) end++;
      if (end - x > 5 || end >= size || w.kind[y * size + x - 1] || w.kind[y * size + end]) continue;
      for (let k = x - 1; k <= end; k++) put('road', k - o, y - o);
      for (let k = x; k < end; k++) if (w.kind[y * size + k] === 1) bridge++;
      break search;
    }
  return { failed, bridge, hasWater: w.terrain.includes(1) };
}

function pageRun(days) {
  const g = window.__game, w = g.world, seen = {};
  for (let d = 0; d < days; d++) for (const e of g.tick(w)) seen[e.type] = (seen[e.type] || 0) + 1;
  let lit = 0;
  for (let i = 0; i < w.kind.length; i++) if (w.level[i] && w.powered[i]) lit++;
  return { population: w.population, money: w.money, jobs: w.jobs, day: w.day, lit, seen };
}

// Renders one frame and reads it straight back (the drawing buffer is only valid until the browser composites).
function pageSample() {
  const { renderer } = window.__game, gl = renderer.webgl.getContext();
  renderer.render(0, 0);
  const px = new Uint8Array(4), colours = new Set();
  let sum = 0;
  for (let gy = 1; gy < 16; gy++)
    for (let gx = 1; gx < 16; gx++) {
      gl.readPixels(Math.floor((gl.drawingBufferWidth * gx) / 16), Math.floor((gl.drawingBufferHeight * gy) / 16), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      colours.add((px[0] >> 3) | ((px[1] >> 3) << 5) | ((px[2] >> 3) << 10));
      sum += px[0] + px[1] + px[2];
    }
  return { colours: colours.size, mean: sum / (225 * 3) };
}

// ---- the test -----------------------------------------------------------------------------

async function play(browser, url) {
  const problems = [];
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text()}`);
    else if (m.type() === 'warn') console.log(`  (page warning) ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => r.status() >= 400 && problems.push(`HTTP ${r.status()}: ${r.url()}`));
  const ready = () => page.waitForFunction(() => window.__game?.world, { timeout: 15000 });

  // puppeteer starts every run on a fresh profile, so localStorage is empty; clear anyway in case that changes
  await page.goto(`${url}?blank`); // the smoke test builds its own town on empty land
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await ready().catch(() => {
    throw new Error(`the game did not start\n${problems.join('\n')}`);
  });

  // 1) Real UI: pick the Road tool with the mouse and drag across the middle of the map.
  const before = await page.evaluate(pageState);
  assert.equal(before.population, 0, 'a cleared browser must start a new city');
  await page.click('[data-group="Transport"]');
  await page.click('[data-tool="road"]');
  assert.equal(await page.evaluate(() => window.__game.ui.getTool()?.id), 'road', 'clicking the Road button selects the road tool');
  await page.mouse.move(640, 400);
  await page.mouse.down();
  await page.mouse.move(790, 400, { steps: 12 });
  await page.mouse.up();
  const drawn = await page.evaluate(pageRoads);
  const after = await page.evaluate(pageState), mid = (await page.evaluate(() => Math.sqrt(window.__game.world.kind.length))) / 2;
  assert.ok(drawn.length >= 3, `dragging the Road tool should add road tiles, got ${drawn.length}`);
  assert.ok(drawn.every(([x, y]) => Math.abs(x - mid) < 14 && Math.abs(y - mid) < 14), `roads should land under the pointer, near the map centre: ${JSON.stringify(drawn)}`);
  assert.ok(after.money < before.money, 'building roads costs money');

  // A drag the player cannot pay for in full previews red and must build nothing (not the part they can afford).
  await page.evaluate(() => (window.__game.world.money = 40));
  await page.mouse.move(640, 460);
  await page.mouse.down();
  await page.mouse.move(790, 460, { steps: 12 });
  await page.mouse.up();
  assert.equal((await page.evaluate(pageRoads)).length, drawn.length, 'an unaffordable drag builds nothing');
  await page.evaluate((money) => (window.__game.world.money = money), after.money);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.__game.ui.getTool()), null, 'Escape puts the tool away');
  console.log(`  mouse drag built ${drawn.length} road tiles for $${before.money - after.money}`);

  // 2) Build a town through the sim and play 400 days.
  const town = await page.evaluate(pageBuildTown, drawn);
  assert.deepEqual(town.failed, [], 'every placement of the test town should succeed');
  if (town.hasWater) assert.ok(town.bridge > 0, 'a road across water should become a bridge');
  const run = await page.evaluate(pageRun, 400);
  assert.ok(run.population > 0, `people should move in, population is ${run.population}`);
  assert.ok(Number.isFinite(run.money), `money must stay a finite number, got ${run.money}`);
  assert.ok(run.lit > 0, 'some buildings should have power');
  console.log(`  day ${run.day}: population ${run.population}, jobs ${run.jobs}, money $${Math.round(run.money)}, bridge tiles ${town.bridge}, events ${JSON.stringify(run.seen)}`);

  // 2b) Transport through the real UI: pick the Bus line tool by key, click two stops, Enter opens the line.
  await page.evaluate(() => {
    window.__game.setSpeed(0);
    window.__game.world.money = 20000; // a hamlet with police and fire stations runs at a loss
  });
  await page.keyboard.press('5');
  assert.equal(await page.evaluate(() => window.__game.ui.getTool()?.id), 'bus', 'key 5 picks the bus line tool');
  for (const tile of [[27, 31], [36, 31]]) {
    const [x, y] = await page.evaluate(pageTileScreen, tile);
    await page.mouse.click(x, y);
  }
  assert.equal(await page.evaluate(() => document.querySelector('[data-k="routeOk"]').disabled), false, 'two stops on one road make a line');
  await page.keyboard.press('Enter');
  const bus = await page.evaluate(() => window.__game.world.lines.map((l) => [l.mode, l.ok, l.stops.length]));
  assert.deepEqual(bus, [['bus', true, 2]], 'Enter opens the bus line');
  assert.equal(await page.evaluate(() => !document.querySelector('[data-k="linesPanel"]').hidden), true, 'the lines panel opens with it');
  await page.keyboard.press('Escape');
  const rail = await page.evaluate(pageBuildRail);
  assert.deepEqual(rail.failed, [], 'track, stations and a train line build');
  const transit = await page.evaluate(() => {
    const g = window.__game;
    for (let d = 0; d < 30; d++) g.tick(g.world);
    return { t: g.world.transport, ok: g.world.lines.every((l) => l.ok) };
  });
  assert.ok(transit.ok, 'every line can reach its stops');
  assert.ok(transit.t.cars > 0 && transit.t.commute > 0, `commuters drive: ${JSON.stringify(transit.t)}`);
  console.log(`  transport: ${JSON.stringify(transit.t)}`);
  await page.keyboard.press('l'); // the lines panel gives its place back to the map panel
  for (const view of ['power', 'water', 'crime', 'fire', 'traffic', 'transit']) {
    await page.click(`[data-view="${view}"]`);
    assert.equal(await page.evaluate(() => window.__game.renderer.view), view, `the ${view} view button switches the map view`);
  }
  mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => window.__game.setSpeed(1));
  await sleep(1200);
  await page.screenshot({ path: `${SHOTS}/smoke-transit.png` });
  await page.click('[data-view="city"]');

  // 3) Pictures: day, then night.
  await page.evaluate(() => {
    window.__game.renderer.sky.state.phase = 0.2; // late morning
    window.__game.setSpeed(1);
  });
  await sleep(1500); // cars spread out, smoke rises
  const day = await page.evaluate(pageSample);
  await page.screenshot({ path: `${SHOTS}/smoke-day.png` });
  await page.evaluate(() => (window.__game.renderer.sky.state.phase = 0.75)); // midnight
  await sleep(600);
  const night = await page.evaluate(pageSample);
  await page.screenshot({ path: `${SHOTS}/smoke-night.png` });
  assert.ok(day.colours >= 12, `the canvas looks blank by day (${day.colours} distinct colours sampled)`);
  assert.ok(night.colours >= 6, `the canvas looks blank by night (${night.colours} distinct colours sampled)`);
  assert.ok(night.mean < day.mean, `night (${night.mean.toFixed(1)}) should be darker than day (${day.mean.toFixed(1)})`);
  assert.ok(await page.evaluate(() => window.__game.renderer.sky.state.night > 0.9), 'the day/night clock should reach night');
  console.log(`  canvas: ${day.colours} colours by day (mean ${day.mean.toFixed(0)}), ${night.colours} by night (mean ${night.mean.toFixed(0)})`);

  // 4) Space pauses, the Save button saves, and a reload brings the same city back.
  await page.keyboard.press('Space');
  await sleep(150); // the HUD catches up on the next frame
  assert.equal(await page.evaluate(() => document.querySelector('.speed button').getAttribute('aria-pressed')), 'true', 'Space should pause the game');

  // Clicking a building without a tool explains it.
  await page.keyboard.press('Escape');
  await page.mouse.click(...(await page.evaluate(pageTileScreen, [29, 34])));
  await page.waitForSelector('[data-k="inspector"]:not([hidden])', { timeout: 3000 });
  assert.match(await page.$eval('[data-k="inspector"]', (n) => n.textContent), /Police/, 'a click with no tool opens the inspector for that building');
  await page.keyboard.press('Escape');

  // Budget, loans, advisors and graphs, all while time stands still.
  await page.keyboard.press('g');
  await page.click('[data-page="budget"]');
  const before2 = await page.evaluate(pageState);
  await page.focus('[data-tax="c"]');
  await page.keyboard.press('ArrowRight');
  await page.focus('[data-funding="police"]');
  await page.keyboard.press('ArrowRight');
  await page.click('[data-loan="take"]');
  const budgeted = await page.evaluate(pageState);
  assert.deepEqual([budgeted.taxes.c, budgeted.taxes.r], [before2.taxes.c + 1, before2.taxes.r], 'a shop tax slider moves only the shop tax');
  assert.equal(budgeted.funding.police, before2.funding.police + 10, 'a department slider changes its funding');
  assert.ok(budgeted.loans.length === 1 && budgeted.money > before2.money, 'a loan pays out at once');
  assert.equal(budgeted.day, before2.day, 'City Hall stops the clock');
  await page.click('[data-page="advisors"]');
  assert.equal(await page.$$eval('.advisor', (all) => all.length), 7, 'seven advisors report');
  await page.click('[data-page="graphs"]');
  await page.click('[data-metric="money"]');
  assert.ok(await page.$eval('.plot polyline', (line) => line.getAttribute('points').trim().split(' ').length > 5), 'a year of play draws a graph');
  await page.click('[data-k="hallClose"]');

  // City Hall stays available when wishes are folded. Both decisions must survive both save paths.
  await page.click('[data-k="toggleWishes"]');
  await page.click('[data-k="cityHall"]');
  const funds = await page.evaluate(() => window.__game.world.money);
  await page.click('[data-pledge]:enabled');
  const signed = await page.evaluate(pageState);
  assert.ok(signed.council.active && signed.money < funds, 'accepting a pledge should put the bond in escrow');
  await page.click('.usePlan');
  assert.ok(await page.evaluate(() => window.__game.ui.getTool()), 'a pledge should take you to its build tool');
  await page.keyboard.press('g');
  await page.click('[data-page="policies"]');
  await page.click('[data-policy="housing"]');
  assert.equal(await page.$eval('[data-policy="enterprise"]', (button) => button.disabled), true, 'the first policy fills the only slot');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-k="council"]', { hidden: true });
  const saved = await page.evaluate(pageState);
  assert.deepEqual(saved.council.policies, ['housing']);
  assert.equal(saved.day, signed.day, 'returning from City Hall should preserve pause');
  await page.click('[data-a="save"]');
  assert.ok(await page.evaluate(() => localStorage.getItem('citybuilder.save.v1')), 'the Save button should write the save slot');
  await page.reload();
  await ready();
  assert.equal(await page.evaluate(() => !!localStorage.getItem('citybuilder.save.v1.auto')), true, 'leaving the page should autosave');
  assert.deepEqual(await page.evaluate(pageState), saved, 'the city should be the same after a reload');
  await page.evaluate(() => window.__game.setSpeed(0));

  // 5) New city (through its confirm dialog) gives fresh land; Load brings the saved city back.
  await page.click('[data-a="new"]');
  await page.click('[name="start"][value="blank"]');
  await page.$eval('[name="name"]', (field) => (field.value = ''));
  await page.type('[name="name"]', 'Smoke Harbor');
  await page.click('[data-k="confirm"] [value="ok"]');
  // the dialog reports its answer in a later task, so wait for the swap instead of reading straight away
  await page.waitForFunction((seed) => window.__game.world.seed !== seed, { timeout: 3000 }, saved.seed).catch(() => {});
  const fresh = await page.evaluate(pageState);
  assert.ok(fresh.day === 0 && fresh.population === 0 && fresh.seed !== saved.seed, `New city should start over on a new map: ${JSON.stringify(fresh)}`);
  assert.ok(!fresh.council.active && !fresh.council.policies.length, 'a new city starts without council commitments');
  assert.equal(fresh.name, 'Smoke Harbor', 'the new city carries the chosen name');
  await sleep(300); // draw the empty map
  await page.click('[data-a="load"]');
  assert.deepEqual(await page.evaluate(pageState), saved, 'Load should bring back the saved city');
  await sleep(300); // draw the loaded city, so late errors are caught below
  await page.click('[data-k="cityHall"]');
  await page.click('[data-withdraw="ask"]');
  assert.deepEqual(await page.evaluate(pageState), saved, 'asking to withdraw does not yet lose the pledge');
  await page.click('[data-withdraw="confirm"]');
  const withdrawn = await page.evaluate(pageState);
  assert.ok(!withdrawn.council.active && withdrawn.money === saved.money, 'withdrawing forfeits the bond without charging twice');
  await page.click('[data-page="policies"]');
  await page.click('[data-policy="housing"]');
  assert.deepEqual((await page.evaluate(pageState)).council.policies, [], 'repealing the saved policy frees the slot');
  await page.click('[data-k="hallClose"]');

  // 6) A disaster from the menu strikes, plays out and ends, and the page keeps drawing.
  await page.click('[data-a="disasters"]');
  await page.click('[data-disaster="tornado"]');
  assert.equal(await page.evaluate(() => window.__game.world.storm?.id), 'tornado', 'the disasters menu starts a tornado');
  await page.evaluate(() => window.__game.setSpeed(4));
  await sleep(1500);
  await page.screenshot({ path: `${SHOTS}/smoke-tornado.png` });
  const passed = await page.evaluate(() => {
    const g = window.__game;
    g.setSpeed(0);
    for (let d = 0; d < 60; d++) g.tick(g.world);
    return { storm: g.world.storm, money: g.world.money };
  });
  assert.ok(passed.storm === null && Number.isFinite(passed.money), 'the tornado ends and the city goes on');
  await sleep(200);

  assert.deepEqual(problems, [], 'the page must not log errors or fail requests');
}

let preview, failed = false;
try {
  preview = await startPreview();
  for (const [i, args] of GPU_ARGS.entries()) {
    const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args });
    try {
      await play(browser, preview.url);
      break;
    } catch (err) {
      // only a missing GPU is worth a second try in software
      if (i === GPU_ARGS.length - 1 || !/WebGL/i.test(String(err.message))) throw err;
      console.log('  no hardware WebGL, retrying with SwiftShader');
    } finally {
      await browser.close();
    }
  }
  console.log(`smoke test passed. Screenshots: ${SHOTS}/smoke-day.png, ${SHOTS}/smoke-night.png, ${SHOTS}/smoke-transit.png`);
} catch (err) {
  failed = true;
  console.error(`smoke test FAILED: ${err.message}`);
} finally {
  preview?.child.kill();
}
process.exit(failed ? 1 : 0);
