import { SIZE, idx } from '../sim/constants.js';
import { VIEWS, VIEW_LEGENDS } from '../render/overlay.js';
import { icon } from './icons.js';

const labels = { city: 'City', traffic: 'Traffic', transit: 'Transit', land: 'Land value', pollution: 'Pollution', services: 'Services', power: 'Power', water: 'Water', crime: 'Crime', fire: 'Fire' };
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const clamp = (v) => Math.max(0, Math.min(SIZE - 1, Math.floor(v)));
const storageKey = 'citybuilder.maps';

function figure(world, view) {
  const n = number.format;
  if (view === 'services') return `Residents served out of ${n(world.population)}\nSchool ${n(world.schoolResidents)} · Clinic ${n(world.clinicResidents)}`;
  if (view === 'power' || view === 'water') return `${n(world[`${view}Demand`])} used / ${n(world[`${view}Supply`])} supplied`;
  if (view === 'crime') return `Average crime: ${n(world.crimeRate)} · ${n(world.policeResidents)} residents policed`;
  if (view === 'fire') return `${n(world.fireResidents)} residents protected`;
  if (view === 'traffic') return `${n(world.transport.jam * 100)}% of roads jammed`;
  if (view === 'transit') return `${n(world.transport.riders)} riders per day`;
  return '';
}

export function createMapPanel(panel, handlers, el) {
  const title = el('strong', {});
  const toggle = el('button', { type: 'button' }, icon('land'), 'Maps', title, el('kbd', { textContent: 'M' }), icon('next'));
  toggle.dataset.k = 'toggleMap';
  toggle.setAttribute('aria-keyshortcuts', 'M');
  toggle.setAttribute('aria-controls', 'mapBody');
  const map = el('canvas', { width: SIZE, height: SIZE, tabIndex: 0, title: 'Click, drag or use arrow keys to move the camera' });
  map.dataset.k = 'minimap';
  map.setAttribute('aria-label', 'Minimap. Arrow keys move the camera.');
  const outline = el('canvas', { width: SIZE * 4, height: SIZE * 4, ariaHidden: 'true' });
  const ctx = map.getContext('2d'), pen = outline.getContext('2d');
  pen.scale(4, 4);
  const views = el('div', { className: 'views', role: 'group' });
  views.setAttribute('aria-label', 'Map view (V)');
  const key = el('div', { className: 'key' }), live = el('div', { className: 'mapFigure' });
  const body = el('div', { id: 'mapBody' }, el('div', { className: 'mini' }, map, outline), views, key, live);
  panel.append(toggle, body);

  const compact = matchMedia('(width < 800px), (height < 650px)');
  let choice = null;
  try { choice = sessionStorage.getItem(storageKey); } catch { /* Storage is optional. */ }
  function expand(open) {
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', open);
  }
  function toggleMap() {
    expand(body.hidden);
    choice = body.hidden ? 'closed' : 'open';
    try { sessionStorage.setItem(storageKey, choice); } catch { /* Keep the choice in memory. */ }
  }
  expand(choice === null ? !compact.matches : choice === 'open');
  compact.onchange = () => { if (choice === null) expand(!compact.matches); };
  toggle.onclick = toggleMap;

  let view;
  for (const id of VIEWS) {
    // The fire tool owns the plain name.
    const button = el('button', { type: 'button', onclick: () => setView(view === id ? 'city' : id) }, icon(id === 'fire' ? 'view_fire' : id), labels[id]);
    button.dataset.view = id;
    views.append(button);
  }
  function setView(id) {
    if (view === id) return;
    view = id;
    title.textContent = labels[id];
    for (const b of views.children) b.setAttribute('aria-pressed', b.dataset.view === view);
    key.replaceChildren(...VIEW_LEGENDS[id].map(([label, color]) => {
      const swatch = el('i', { className: 'swatch' });
      swatch.style.background = color;
      return el('span', {}, swatch, label);
    }));
    handlers.onView(id);
  }
  setView('city');

  let x = SIZE / 2, y = SIZE / 2;
  function move(e) {
    const rect = map.getBoundingClientRect();
    x = clamp(SIZE * (e.clientX - rect.left) / rect.width);
    y = clamp(SIZE * (e.clientY - rect.top) / rect.height);
    handlers.onFocus(idx(x, y));
  }
  map.onpointerdown = (e) => {
    if (e.button !== 0) return;
    map.setPointerCapture(e.pointerId);
    map.blur();
    move(e);
  };
  map.onpointermove = (e) => { if (map.hasPointerCapture(e.pointerId)) move(e); };
  map.onkeydown = (e) => {
    if (!e.key.startsWith('Arrow')) return;
    e.preventDefault();
    e.stopPropagation();
    x = clamp(x + (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0));
    y = clamp(y + (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0));
    handlers.onFocus(idx(x, y));
  };

  let painted, rev, day, layer;
  const points = new Float64Array(8);
  function update(world) {
    if (panel.hidden || body.hidden) return;
    if (painted !== world || rev !== world.rev || day !== world.day || layer !== view) {
      handlers.mapImage(ctx);
      painted = world;
      rev = world.rev;
      day = world.day;
      layer = view;
      const text = figure(world, view);
      if (live.textContent !== text) live.textContent = text;
    }
    // The camera reuses its corner array. Ignore motion smaller than a fraction of a pixel.
    const corners = handlers.viewCorners();
    let moved = false;
    for (let i = 0; i < 8; i++) {
      const v = corners[i >> 1][i % 2];
      if (Math.abs(points[i] - v) < 0.02) continue;
      moved = true;
      points[i] = v;
    }
    if (!moved) return;
    pen.clearRect(0, 0, SIZE, SIZE);
    pen.beginPath();
    pen.moveTo(points[0], points[1]);
    for (let i = 2; i < 8; i += 2) pen.lineTo(points[i], points[i + 1]);
    pen.closePath();
    pen.strokeStyle = '#392b20';
    pen.lineWidth = 1.1;
    pen.stroke();
    pen.strokeStyle = '#fff8ec';
    pen.lineWidth = 0.6;
    pen.stroke();
  }

  return { update, setView, getView: () => view, next: () => setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]), toggleMap, expand };
}
