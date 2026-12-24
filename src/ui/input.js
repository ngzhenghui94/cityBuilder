// Left-button building input. The camera owns right/middle buttons, the wheel and movement keys,
// so nothing here calls preventDefault.
import { ECON, KIND, TERRAIN, SERVICE, SIZE, idx, isZone, reachOf, sizeOf, footprint, anchorOf } from '../sim/constants.js';
import { step, DX, DY } from '../sim/transport.js';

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

/**
 * A gently wandering street from (x0,y0) to (x1,y1): the cheapest way along a wave between the two. Every tile
 * costs something, so the way never touches itself and each turn draws as a clean curve.
 */
export function windingTiles(world, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  const halves = Math.max(1, Math.round(len / 7)); // half waves: the street swings to the other side every 7 tiles or so
  const swing = Math.min(2, len / 6) * ((x0 + y0) & 1 ? 1 : -1); // set by the start, so it does not flip mid-drag
  const isRoad = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && world.kind[idx(x, y)] === KIND.ROAD;
  const price = (x, y) => {
    const along = ((x - x0) * dx + (y - y0) * dy) / len, t = Math.max(0, Math.min(1, along / len));
    const side = ((y - y0) * dx - (x - x0) * dy) / len - swing * Math.sin(Math.PI * halves * t);
    const off = Math.hypot(side, along - t * len);
    if (off > 4) return Infinity;
    const i = idx(x, y), kind = world.kind[i];
    let cost = 1 + 3 * off * off;
    if (kind === KIND.ROAD) return cost;
    if (kind === KIND.RAIL) cost += 10;
    else if (kind !== KIND.NONE) cost += 60;
    else if (world.terrain[i] === TERRAIN.WATER) cost += 10;
    // running beside another street would merge the two into a slab of asphalt
    for (let d = 0; d < 4; d++) {
      const e = (d + 1) & 3;
      if (!isRoad(x + DX[d], y + DY[d])) continue;
      cost += 20;
      if (isRoad(x + DX[e], y + DY[e]) && isRoad(x + DX[d] + DX[e], y + DY[d] + DY[e])) cost += 100;
    }
    return cost;
  };
  const start = idx(x0, y0), queue = [start], best = new Map([[start, 0]]), from = new Map(), prices = new Map();
  for (const i of queue) {
    const x = i % SIZE, y = (i / SIZE) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d], ny = y + DY[d], j = idx(nx, ny);
      if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) continue;
      if (!prices.has(j)) prices.set(j, price(nx, ny));
      const cost = best.get(i) + prices.get(j);
      if (cost >= (best.get(j) ?? Infinity)) continue;
      best.set(j, cost);
      from.set(j, i);
      queue.push(j);
    }
  }
  const tiles = [];
  for (let i = idx(x1, y1); i !== undefined; i = from.get(i)) tiles.push({ x: i % SIZE, y: (i / SIZE) | 0 });
  return tiles.reverse();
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
export function dragTiles(mode, a, b, world) {
  if (mode === 'line') return lineTiles(a.x, a.y, b.x, b.y);
  if (mode === 'rect') return rectTiles(a.x, a.y, b.x, b.y);
  if (mode === 'winding') return windingTiles(world, a.x, a.y, b.x, b.y);
  return [{ x: b.x, y: b.y }];
}

const cash = (n) => '$' + Math.round(n).toLocaleString('en-US');

export function serviceHint(world, kind, { x, y }) {
  const { bit } = SERVICE[kind], radius = reachOf(world, kind);
  let residents = 0, added = 0;
  for (let row = Math.max(0, y - radius); row <= Math.min(SIZE - 1, y + radius); row++) {
    const span = radius - Math.abs(row - y);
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
  const reach = ` · ${residents.toLocaleString('en-US')} residents in reach · +${added.toLocaleString('en-US')}`;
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

// footprint takes the pointer position, not the north-west corner.
export function buildingTiles(world, anchor) {
  const kind = world.kind[anchor], offset = (sizeOf(kind) - 1) >> 1;
  return footprint(kind, anchor % SIZE + offset, Math.floor(anchor / SIZE) + offset);
}

// Apply and charge once per target, even if the preview covers many more tiles.
export function previewTiles(world, tool, tiles) {
  if (sizeOf(tool.kind) > 1) return { targets: tiles, outline: footprint(tool.kind, tiles[0].x, tiles[0].y) };
  if (tool.kind !== KIND.NONE) return { targets: tiles, outline: tiles };
  let seen, targets, outline;
  for (let k = 0; k < tiles.length; k++) {
    const t = tiles[k], i = idx(t.x, t.y);
    if (sizeOf(world.kind[i]) === 1) {
      if (seen) {
        targets.push(t);
        outline.push(t);
      }
      continue;
    }
    if (!seen) {
      seen = new Set();
      targets = tiles.slice(0, k);
      outline = tiles.slice(0, k);
    }
    const anchor = anchorOf(world, i);
    if (seen.has(anchor)) continue;
    seen.add(anchor);
    targets.push(t);
    outline.push(...buildingTiles(world, anchor));
  }
  return { targets: targets || tiles, outline: outline || tiles };
}

function connectionHint(world, kind, tiles) {
  let linked = false, grid = false, road = false;
  for (const { x, y } of tiles) {
    const i = idx(x, y);
    if (world.roadAccess[i]) road = true;
    for (let d = 0; d < 4; d++) {
      const j = step(i, d), k = world.kind[j];
      if (k && k !== KIND.HIGHWAY) linked = true;
      if (world.powerGrid[j]) grid = true;
    }
  }
  if (ECON.power[kind]) return linked ? '' : ' · place beside a road or building to share power';
  if (ECON.water[kind]) {
    if (kind === KIND.PUMP && !grid) return ' · needs power from a connected plant';
    return linked ? '' : ' · place beside a road or building to share water';
  }
  if (kind === KIND.UNIVERSITY || kind === KIND.STADIUM || kind === KIND.SEAPORT || kind === KIND.AIRPORT) {
    if (!grid || !road) return ` · needs ${road ? 'power' : grid ? 'a road' : 'a road and power'}`;
  }
  return linked ? '' : ' · not connected to the grid';
}

/** Direction of a drag at tile k of `tiles`: true = north-south, false = east-west, undefined for a lone tile. */
export function dragAxis(tiles, k) {
  const o = tiles[k - 1] || tiles[k + 1];
  return o ? o.x === tiles[k].x : undefined;
}

export function attachInput(canvas, deps) {
  const { renderer, getWorld, getTool, canPlace, applyTool, tileInfo, onHover, onBuilt, onFail, onInspect, route } = deps;
  let tap = null;
  let drag = null; // { tool, start, end, tiles } while the left button paints
  let pointer = null; // last client position over the canvas
  let shown = ''; // what the preview currently shows, to skip redundant work on pointermove

  function clear() {
    shown = '';
    if (getTool()) renderer.setPreview(null, false);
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
    if (!tool) return onHover(tileInfo(world, at.x, at.y));
    if (tool.drag === 'route') {
      // line tools place stops one click at a time; the route builder (main.js) knows the stops so far
      const r = route.check(at);
      renderer.setPreview([at], r.ok);
      return onHover(r.text);
    }
    const { targets, outline } = previewTiles(world, tool, drag ? dragTiles(tool.drag, drag.start, at, world) : [at]);
    let count = 0, cost = 0, reason, missingRoad = false, rezoning = false;
    for (const [k, t] of targets.entries()) {
      const r = canPlace(world, tool, t.x, t.y, dragAxis(targets, k));
      // A valid but unaffordable site still has a price and can be compared with other sites.
      if (!r.ok && !r.cost) {
        reason ??= r.reason;
        continue;
      }
      count++;
      cost += r.cost;
      if (isZone(tool.kind)) {
        const i = idx(t.x, t.y);
        if (!world.roadAccess[i]) missingRoad = true;
        if (world.kind[i] === tool.kind) rezoning = true;
      }
    }
    // Demolition stays possible while broke.
    const afford = cost <= world.money || tool.kind === KIND.NONE;
    if (drag) {
      drag.tiles = targets;
      drag.afford = afford;
    }
    renderer.setPreview(outline, count > 0 && afford);
    if (!count) return onHover(`${tool.label} · ${reason}`);
    const what = targets.length > 1 ? `${tool.label} × ${count}` : tool.label;
    let hint = rezoning ? ' · rezoning' : '';
    if (missingRoad) hint += ' · lots out of road reach';
    if (SERVICE[tool.kind]) hint = serviceHint(world, tool.kind, at);
    else if (tool.group === 'Utilities' || tool.kind === KIND.UNIVERSITY || (tool.group === 'Landmarks' && !tool.plant)) {
      hint = connectionHint(world, tool.kind, outline);
    }
    onHover(`${what} · ${cash(cost)}${afford ? '' : ' · not enough funds'}${hint}`);
  }

  function cancel() {
    tap = null;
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
    tap = !tool && !touches.size ? e : null;
    if (tap && e.pointerType !== 'touch') canvas.setPointerCapture(e.pointerId);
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
    if (!tool) return;
    const tile = renderer.pick(e.clientX, e.clientY);
    if (!tile) return;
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
    if (tap && (e.buttons & 2 || Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) > 6)) tap = null;
    if (touches.has(e.pointerId)) {
      const last = touches.get(e.pointerId);
      touches.set(e.pointerId, e);
      if (navigating) {
        if (tap) return;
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
    if (tap?.pointerId === e.pointerId && !getTool()) {
      tap = null;
      onInspect(renderer.pick(e.clientX, e.clientY));
    }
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
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.repeat || e.target !== document.body || getTool()) return;
    const tile = renderer.pick(canvas.clientWidth / 2, canvas.clientHeight / 2);
    if (tile) onInspect(tile);
  });
  // A hotkey may have switched tools, or a camera key moved the map under a still pointer.
  window.addEventListener('keyup', () => refresh(true));
  return { refresh: () => refresh(true) };
}
