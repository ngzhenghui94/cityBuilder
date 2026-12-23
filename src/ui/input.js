// Left-button building input. The camera owns right/middle buttons, the wheel and movement keys,
// so nothing here calls preventDefault.
import { ECON, KIND, SERVICE_REACH, SIZE, idx, isZone } from '../sim/constants.js';
import { step } from '../sim/transport.js';
import { beside } from '../sim/wishes.js';

/** L-shaped path from (x0,y0) to (x1,y1): the longer axis is walked first. No duplicate tiles. */
export function lineTiles(x0, y0, x1, y1) {
  const tiles = [];
  const sx = Math.sign(x1 - x0);
  const sy = Math.sign(y1 - y0);
  if (Math.abs(x1 - x0) >= Math.abs(y1 - y0)) {
    for (let x = x0; x !== x1; x += sx) tiles.push({ x, y: y0 });
    for (let y = y0; y !== y1; y += sy) tiles.push({ x: x1, y });
  } else {
    for (let y = y0; y !== y1; y += sy) tiles.push({ x: x0, y });
    for (let x = x0; x !== x1; x += sx) tiles.push({ x, y: y1 });
  }
  tiles.push({ x: x1, y: y1 });
  return tiles;
}

/** Every tile of the rectangle with the two given corners (any order). */
export function rectTiles(x0, y0, x1, y1) {
  const tiles = [];
  for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) tiles.push({ x, y });
  }
  return tiles;
}

/** Tiles painted by dragging from tile a to tile b with a tool whose drag mode is `mode`. */
export function dragTiles(mode, a, b) {
  if (mode === 'line') return lineTiles(a.x, a.y, b.x, b.y);
  if (mode === 'rect') return rectTiles(a.x, a.y, b.x, b.y);
  return [{ x: b.x, y: b.y }];
}

const cash = (n) => '$' + Math.round(n).toLocaleString('en-US');

export function serviceHint(world, kind, { x, y }) {
  const bit = kind === KIND.SCHOOL ? 1 : 2;
  let residents = 0, added = 0;
  for (let row = Math.max(0, y - SERVICE_REACH); row <= Math.min(SIZE - 1, y + SERVICE_REACH); row++) {
    const span = SERVICE_REACH - Math.abs(row - y);
    const end = idx(Math.min(SIZE - 1, x + span), row);
    for (let i = idx(Math.max(0, x - span), row); i <= end; i++) {
      if (world.kind[i] !== KIND.RES) continue;
      const people = ECON.housing[world.level[i]];
      residents += people;
      if (!(world.services[i] & bit)) added += people;
    }
  }
  const site = idx(x, y);
  const road = world.roadAccess[site];
  const reach = ` · ${residents} residents in reach · +${added}`;
  let connected = false;
  for (let d = 0; d < 4; d++) {
    const grid = world.powerGrid[step(site, d)];
    if (!grid) continue;
    connected = true;
    // Placement can change which buildings get power first on a full grid.
    if (!world.powerSpare[grid]) return `${reach} if grid load allows${road ? '' : ' (needs road)'}`;
  }
  if (road && connected) return `${reach} newly covered`;
  const needs = road ? 'power' : connected ? 'road' : 'road and power';
  return `${reach} once connected (needs ${needs})`;
}

/** Direction of a drag at tile k of `tiles`: true = north-south, false = east-west, undefined for a lone tile. */
export function dragAxis(tiles, k) {
  const o = tiles[k - 1] || tiles[k + 1];
  return o ? o.x === tiles[k].x : undefined;
}

export function attachInput(canvas, deps) {
  const { renderer, getWorld, getTool, canPlace, applyTool, tileInfo, onHover, onBuilt, onFail, route } = deps;
  let drag = null; // { tool, start, end, tiles } while the left button paints
  let pointer = null; // last client position over the canvas
  let shown = ''; // what the preview currently shows, to skip redundant work on pointermove

  function clear() {
    shown = '';
    renderer.setPreview(null, false);
    onHover(null);
  }

  function refresh(force) {
    if (!pointer) return;
    const tile = renderer.pick(pointer.x, pointer.y);
    if (drag && tile) drag.end = tile;
    const at = drag ? drag.end : tile;
    if (!at) return clear();
    const tool = drag ? drag.tool : getTool();
    const key = `${at.x},${at.y},${tool ? tool.id : ''},${drag ? 1 : 0}`;
    if (key === shown && !force) return;
    shown = key;

    const world = getWorld();
    if (!tool) {
      renderer.setPreview(null, false);
      return onHover(tileInfo(world, at.x, at.y));
    }
    if (tool.drag === 'route') {
      // line tools place stops one click at a time; the route builder (main.js) knows the stops so far
      const r = route.check(at);
      renderer.setPreview([at], r.ok);
      return onHover(r.text);
    }
    const tiles = drag ? (drag.tiles = dragTiles(tool.drag, drag.start, at)) : [at];
    let count = 0;
    let cost = 0;
    let reason;
    let missingRoad = false;
    const service = tool.kind === KIND.SCHOOL || tool.kind === KIND.CLINIC;
    for (const [k, t] of tiles.entries()) {
      const r = canPlace(world, tool, t.x, t.y, dragAxis(tiles, k));
      if (r.ok) {
        count++;
        cost += r.cost;
        const i = idx(t.x, t.y);
        if (isZone(tool.kind) && !world.roadAccess[i]) missingRoad = true;
        if (tool.kind === KIND.WIND || tool.kind === KIND.COAL) {
          missingRoad = !beside(world.kind, i, KIND.ROAD);
        }
      } else {
        reason ??= r.reason;
        // A valid but unaffordable site still has a price and can be compared with other sites.
        if (service) cost = r.cost;
      }
    }
    // demolition is allowed while broke (see canPlace), so it must not preview as unaffordable
    const afford = cost <= world.money || tool.kind === KIND.NONE;
    if (drag) drag.afford = afford;
    renderer.setPreview(tiles, count > 0 && afford);
    const what = tiles.length > 1 ? `${tool.label} × ${count}` : tool.label;
    if (!count && !cost) return onHover(`${tool.label} · ${reason || "can't build here"}`);
    let hint = '';
    if (service) hint = serviceHint(world, tool.kind, at);
    else if (missingRoad && afford) hint = isZone(tool.kind) ? ' · lots out of road reach' : ' · place beside a road to share power';
    onHover(`${what} · ${cash(cost)}${afford ? '' : ' · not enough funds'}${hint}`);
  }

  function cancel() {
    if (!drag) return;
    drag = pointer = null;
    clear();
  }

  // Two fingers always navigate, never finish a build or drop a route stop.
  const touches = new Map();
  let navigating = false;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return cancel();
    const tool = getTool();
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, e);
      canvas.setPointerCapture(e.pointerId);
      if (!tool || touches.size > 1) {
        navigating = true;
        drag = pointer = null;
        return clear();
      }
      if (tool.drag === 'route') return;
    }
    const tile = renderer.pick(e.clientX, e.clientY);
    if (!tool || !tile) return;
    if (tool.drag === 'route') {
      route.click(tile);
      return refresh(true);
    }
    canvas.setPointerCapture(e.pointerId);
    pointer = { x: e.clientX, y: e.clientY };
    drag = { tool, start: tile, end: tile, tiles: [tile] };
    refresh(true);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) {
      const last = touches.get(e.pointerId);
      touches.set(e.pointerId, e);
      if (navigating) {
        const other = [...touches.values()].find((p) => p !== e);
        const span = (p) => Math.max(1, Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY));
        renderer.rig.move((e.clientX - last.clientX) / touches.size, (e.clientY - last.clientY) / touches.size, other ? span(last) / span(e) : 1);
        return;
      }
    }
    // A right-press while the left button is held arrives as pointermove, not pointerdown.
    if (e.buttons & 2) return cancel();
    pointer = { x: e.clientX, y: e.clientY };
    refresh();
  });

  canvas.addEventListener('pointerup', (e) => {
    if (touches.delete(e.pointerId)) {
      if (navigating) {
        navigating = touches.size > 0;
        return;
      }
      if (getTool()?.drag === 'route') {
        const tile = renderer.pick(e.clientX, e.clientY);
        if (tile) route.click(tile);
        return;
      }
    }
    if (e.button !== 0 || !drag) return;
    pointer = { x: e.clientX, y: e.clientY };
    refresh(true); // forced: funds may have changed under a still pointer
    const { tool, tiles, afford } = drag;
    drag = null;
    const world = getWorld();
    let count = 0;
    let spent = 0;
    let reason;
    // A drag the preview showed red for cost builds nothing, rather than a random part of it.
    for (const [k, t] of (afford ? tiles : []).entries()) {
      const before = world.money, ns = dragAxis(tiles, k);
      if (applyTool(world, tool, t.x, t.y, ns)) {
        count++;
        spent += before - world.money;
      } else reason ??= canPlace(world, tool, t.x, t.y, ns).reason;
    }
    if (count) onBuilt(count, spent, e.clientX, e.clientY, tool);
    else onFail(reason || 'Not enough funds');
    refresh(true);
  });

  function interrupted(e) {
    touches.delete(e.pointerId);
    if (!touches.size) navigating = false;
    cancel();
  }
  canvas.addEventListener('pointercancel', interrupted);
  canvas.addEventListener('lostpointercapture', interrupted);
  canvas.addEventListener('pointerleave', () => {
    if (drag) return;
    pointer = null;
    clear();
  });

  // Capture phase + stopPropagation: Escape cancels only the drag and never reaches the UI's "deselect tool" handler.
  window.addEventListener(
    'keydown',
    (e) => {
      if (!drag || e.key !== 'Escape') return;
      cancel();
      e.stopPropagation();
    },
    true,
  );
  // A hotkey may have switched tools, or a camera key moved the map under a still pointer.
  window.addEventListener('keyup', () => refresh(true));
  return { refresh: () => refresh(true) };
}
