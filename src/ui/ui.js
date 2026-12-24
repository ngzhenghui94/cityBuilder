import { CITY_NAMES, TOOLS, TOOL_BY_ID, ECON, MILESTONES, DAYS_PER_MONTH, MONTHS_PER_YEAR, ZOMBIE, MODES, TRANSIT } from '../sim/constants.js';
import { WISHES } from '../sim/wishes.js';
import { DISASTERS } from '../sim/disasters.js';
import { budget } from '../sim/sim.js';
import { icon } from './icons.js';
import { createCityHall, cash, daily, hallSummary } from './council.js';
import { createToolbar } from './toolbar.js';
import { createMapPanel } from './mapPanel.js';
import { createInspector } from './inspector.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SPEEDS = [
  [0, '', 'Pause'],
  [1, '1×', 'Normal speed'],
  [2, '2×', 'Double speed'],
  [4, '4×', 'Quadruple speed'],
];
const ZONES = [
  ['r', 'Homes'],
  ['c', 'Shops'],
  ['i', 'Industry'],
];
const TOAST_ICON = { milestone: '', warning: '!', info: 'i' };
const DRAG_HELP = { line: 'drag to draw a line', winding: 'drag to draw a curving street', rect: 'drag to fill an area', single: 'click to place', route: 'click stops, Enter to open' };

const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export const formatMoney = (n) => (n < 0 ? '-$' : '$') + nf.format(Math.abs(n));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function dateText(day) {
  const perYear = DAYS_PER_MONTH * MONTHS_PER_YEAR;
  const d = day % perYear;
  return `Y${Math.floor(day / perYear) + 1} · ${MONTHS[Math.floor(d / DAYS_PER_MONTH) % 12]} ${(d % DAYS_PER_MONTH) + 1}`;
}

function el(tag, props, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
}

// Static markup only. Everything dynamic is filled in through textContent below.
const MARKUP = `
<header class="panel topbar" aria-label="City status">
  <div class="stat rank">
    <b data-k="cityName"></b>
    <span class="row"><strong data-k="rank"></strong><span data-k="rankNext"></span></span>
    <span class="bar" data-k="rankBar" role="progressbar" aria-label="Progress to the next rank" aria-valuemin="0" aria-valuemax="100"><i></i></span>
  </div>
  <div class="stat date"><span class="cap">Date</span><b data-k="date"></b></div>
  <div class="stat funds"><span class="cap">Funds <span class="net" data-k="net"></span></span><b data-k="money"></b></div>
  <div class="stat population"><span class="cap">Population</span><b data-k="pop"></b></div>
  <div class="stat jobs"><span class="cap">Jobs</span><b data-k="jobs"></b></div>
  <div class="stat commute" data-k="commuteStat" title="Average commute, door to door">
    <span class="cap">Commute <span class="tag" data-k="jamTag" hidden>jams</span></span><b data-k="commute"></b>
  </div>
  <div class="stat riders" title="Commuters riding buses and trains each day"><span class="cap">Transit</span><b data-k="riders"></b></div>
  <div class="stat happiness"><span class="cap">Happiness</span><b data-k="happy"></b></div>
  <div class="stat power" data-k="powerStat" title="Power needed / power supplied">
    <span class="cap">Power <span class="tag" data-k="powerTag" hidden>short</span></span><b data-k="power"></b>
  </div>
  <div class="stat water" data-k="waterStat" title="Water needed / water supplied">
    <span class="cap">Water <span class="tag" data-k="waterTag" hidden>short</span></span><b data-k="water"></b>
  </div>
  <div class="stat zombies" data-k="zombieStat" hidden><span class="cap">Zombies</span><b data-k="zombies"></b></div>
  <div class="stat demand" data-k="demand" role="img" title="Demand for new zones: bar to the right = wanted, to the left = too many"></div>
</header>

<div class="workspace">
<aside class="panel wishes" aria-label="Town wishes and City Hall">
  <button type="button" data-k="toggleWishes" aria-expanded="true" aria-controls="wish">
    Town wishes <b data-k="balloons"></b>
  </button>
  <div id="wish" data-k="wish">
    <div class="wishTitle"><strong data-k="wishName"></strong><b data-k="bonus"></b></div>
    <p data-k="wishTip"></p>
    <div class="wishActions" data-k="wishActions">
      <button type="button" data-k="wishTool"></button>
      <span data-k="progress"></span>
      <button type="button" data-k="nextWish" aria-label="Next town wish" title="Next town wish">Next</button>
    </div>
  </div>
  <button type="button" class="hallLink" data-k="cityHall" aria-haspopup="dialog" aria-keyshortcuts="G">
    <span>City Hall <kbd>G</kbd> <b data-k="urgent" hidden></b></span>
    <span data-k="pledgeSummary">Choose a pledge</span>
  </button>
</aside>

<aside class="panel inspector" data-k="inspector" hidden></aside>
<aside class="panel mapPanel" data-k="mapPanel" aria-label="Maps"></aside>

<aside class="panel lines" data-k="linesPanel" aria-label="Transit lines" hidden>
  <div class="head"><h2>Transit lines</h2><button type="button" data-k="linesClose" aria-label="Close transit lines"></button></div>
  <p class="sum" data-k="linesSum"></p>
  <ol data-k="linesList"></ol>
  <p class="empty" data-k="linesEmpty">No lines yet. Pick <b>Bus line (5)</b> and click road tiles to place stops, or lay <b>Rail (3)</b> with <b>Stations (4)</b> and use <b>Train line (6)</b>.</p>
</aside>

</div>
<div class="toasts" data-k="toasts" role="status" aria-live="polite"></div>

<footer class="dock">
  <div class="readouts">
    <div class="panel route" data-k="route" role="group" aria-label="New line" hidden>
      <span><span data-k="routeText"></span><span data-k="routeKeys"> Enter opens the line, Backspace undoes a stop.</span></span>
      <button type="button" data-k="routeOk" class="danger">Open line</button>
      <button type="button" data-k="routeUndo">Undo stop</button>
      <button type="button" data-k="routeCancel">Cancel</button>
    </div>
    <div class="hover" data-k="hover" hidden></div>
  </div>
  <div class="panel tray" data-k="tray" hidden></div>
  <div class="panel menu" data-k="menu" role="group" aria-label="Game menu">
    <button type="button" data-a="new">New city</button>
    <button type="button" data-a="save">Save</button>
    <button type="button" data-a="load">Load</button>
    <button type="button" data-a="help" aria-label="Help: list of controls">Help</button>
    <button type="button" data-a="lines" aria-keyshortcuts="L">Lines</button>
    <button type="button" data-a="disasters" aria-haspopup="dialog">Disasters</button>
  </div>
  <div class="panel tools" data-k="tools" role="toolbar" aria-label="Build tools"></div>
  <div class="panel side">
    <div class="speed" data-k="speed" role="group" aria-label="Game speed"></div>
    <label class="tax" title="Sets all three taxes. Set individual rates in City Hall.">Tax <input type="range" data-k="tax" aria-label="Tax for all zones" step="1" /><output data-k="taxOut"></output></label>
  </div>
</footer>

<dialog class="panel newCity" data-k="confirm" aria-labelledby="confirm-title">
  <form method="dialog">
    <h2 id="confirm-title">New city</h2>
    <label>City name <input name="name" maxlength="24" required pattern=".*\\S.*" autocomplete="off" autofocus /></label>
    <fieldset>
      <legend>Start with</legend>
      <label><input type="radio" name="start" value="town" checked /><span>Ready-made town<small>Take over a growing city with roads, jobs and transit.</small></span></label>
      <label><input type="radio" name="start" value="blank" /><span>Empty land<small>Build from scratch beside the state highway.</small></span></label>
    </fieldset>
    <label>Starting funds
      <select name="funds">
        <option value="20000">Easy · $20,000</option>
        <option value="${ECON.startMoney}" selected>Normal · ${formatMoney(ECON.startMoney)}</option>
        <option value="3000">Hard · $3,000</option>
      </select>
    </label>
    <p>Starting a new city replaces this one. Unsaved work will be lost.</p>
    <div class="actions">
      <button value="cancel" formnovalidate>Keep playing</button>
      <button value="ok" class="danger">New city</button>
    </div>
  </form>
</dialog>

<dialog class="panel disasters" data-k="disasters" aria-labelledby="disasters-title">
  <form method="dialog">
    <h2 id="disasters-title">Disasters</h2>
    <div data-k="disasterList"></div>
    <div class="actions">
      <label><input type="checkbox" data-k="randomDisasters" /> Random disasters</label>
      <button>Close</button>
    </div>
  </form>
</dialog>

<dialog class="panel help" data-k="help" aria-labelledby="help-title">
  <form method="dialog">
    <h2 id="help-title">Grow your town</h2>
    <ul>
      <li>Connect a road to the highway at the map edge to boost trade.</li>
      <li>Zone homes, shops and industry within ${ECON.roadReach} tiles of a road. Light lots stay small. Medium and dense lots grow taller. Rezone to change the limit.</li>
      <li>Connect power plants with roads or buildings. Taller buildings also need a water tower or a powered pump on the shore.</li>
      <li>Schools improve land value. Clinics raise happiness. Police cut crime and fire stations protect nearby buildings. All four need power and a road.</li>
      <li>Grow your town to unlock landmarks. A stadium, airport and seaport let homes, shops and industry keep growing.</li>
      <li>Widen busy roads or run buses and trains from homes to jobs to reduce traffic and wear.</li>
      <li>Open <b>Maps (M)</b> to see traffic, land value or service coverage. Drag on the minimap to move. Tap the current view to return to town.</li>
      <li>Tap a selected tool to put it away. Tap any tile to inspect it and see what it needs. Drag to pan or pinch to zoom.</li>
      <li>Complete wishes for cash and balloons. Open <b>City Hall (G)</b> for pledges, policies, advisors and graphs. The budget sets taxes and service funding, which changes how far services reach.</li>
      <li>Use <b>Disasters</b> to start a disaster or turn off random ones. Watchtowers fight zombies and giant crabs.</li>
    </ul>
    <div class="cols" data-k="helpBody"></div>
    <div class="actions"><button>Close</button></div>
  </form>
</dialog>`;

export function createUI(root, handlers) {
  root.innerHTML = MARKUP;
  const $ = Object.fromEntries([...root.querySelectorAll('[data-k]')].map((n) => [n.dataset.k, n]));

  const shortScreen = matchMedia('(max-height: 650px)');
  const narrow = matchMedia('(max-width: 599px)');
  let speedNow = 1;
  let lastSpeed = 1;
  const seen = {};
  const changed = (key, value) => seen[key] !== value && ((seen[key] = value), true);

  const inspector = createInspector($.inspector, handlers, el);
  const map = createMapPanel($.mapPanel, handlers, el);
  const { setView, getView } = map;
  const toolbar = createToolbar($, el, (tool) => {
    if (tool) {
      foldShortWishes();
      inspector.show(null);
    }
    handlers.onTool(tool);
  }, setHoverInfo);
  const { setTool, getTool } = toolbar;

  function showInspector(info) {
    if (info && narrow.matches) {
      if (!$.linesPanel.hidden) openLines(false);
      map.expand(false);
      setWishesOpen(false);
    }
    inspector.show(info);
  }

  // --- speed
  function setSpeed(speed) {
    if (speed) lastSpeed = speed;
    speedNow = speed;
    handlers.onSpeed(speed);
  }
  const togglePause = () => setSpeed(speedNow ? 0 : lastSpeed);
  const speedButtons = SPEEDS.map(([speed, text, label]) => {
    const b = el('button', { type: 'button', textContent: text, title: label, onclick: () => (speed ? setSpeed(speed) : togglePause()) });
    b.setAttribute('aria-label', label);
    if (!speed) b.append(icon('pause'));
    $.speed.append(b);
    return b;
  });

  // --- tax. The slider and its label are re-read from the world on the next update(), so they show the clamped value.
  Object.assign($.tax, { min: ECON.minTax, max: ECON.maxTax });
  $.tax.oninput = () => handlers.onTax(Number($.tax.value));

  // --- transit lines panel. Rows are rebuilt when the figures change (once a day at most).
  let highlight = null;
  const openLines = (open = $.linesPanel.hidden) => {
    $.linesPanel.hidden = !open;
    $.mapPanel.hidden = open;
    if (!open) highlight = null;
    handlers.onLines?.(open, highlight);
    seen.lines = undefined;
  };
  $.linesClose.append(icon('close'));
  $.linesClose.onclick = () => openLines(false);
  let armed = null; // line id whose Delete button asks for a second click
  $.linesList.onclick = (e) => {
    const row = e.target.closest('[data-line]');
    if (!row) return;
    const id = Number(row.dataset.line), act = e.target.closest('[data-do]')?.dataset.do;
    if (act === 'del') {
      if (armed !== id) {
        armed = id;
        seen.lines = undefined;
        return;
      }
      armed = null;
      handlers.onLineDelete(id);
    } else if (act === 'more' || act === 'less') handlers.onLineVehicles(id, act === 'more' ? 1 : -1);
    else {
      highlight = highlight === id ? null : id;
      handlers.onLines?.(true, highlight);
    }
    seen.lines = undefined;
  };

  // --- route builder bar (line tools)
  $.routeOk.onclick = () => handlers.onRouteFinish();
  $.routeUndo.onclick = () => handlers.onRouteUndo();
  $.routeCancel.onclick = () => handlers.onRouteCancel();
  let draft = null;
  function setDraft(info) {
    draft = info;
    $.route.hidden = !info;
    if (!info) return;
    const tool = TOOL_BY_ID[info.mode], noun = info.mode === 'bus' ? 'stop' : 'station';
    $.routeText.textContent = info.stops
      ? `${tool.label}: ${info.stops} ${noun}${info.stops > 1 ? 's' : ''}${info.tiles ? ` · ${info.tiles} tiles · ${formatMoney(tool.cost)}` : ''}${!info.ok && info.stops > 1 ? ` · ${info.reason}` : ''}`
      : `${tool.label}: select ${info.mode === 'bus' ? 'road tiles' : 'stations'} in order.`;
    $.routeKeys.hidden = !!info.stops;
    $.routeOk.disabled = !info.ok;
    $.routeUndo.disabled = !info.stops;
  }

  // --- demand bars
  const demandFills = ZONES.map(([key, label]) => {
    const fill = el('i', { className: key });
    $.demand.append(el('span', { textContent: label }), el('span', { className: 'track' }, fill));
    return fill;
  });

  // --- menu and dialogs
  const openHelp = () => $.help.open || $.help.showModal();
  const menu = {
    new() {
      $.confirm.returnValue = ''; // Escape must never reuse a previous confirmation.
      const form = $.confirm.querySelector('form');
      form.reset();
      form.elements.name.value = CITY_NAMES[Math.floor(Math.random() * CITY_NAMES.length)];
      $.confirm.showModal();
      form.elements.name.select();
    },
    save: () => handlers.onSave(),
    load: () => handlers.onLoad(),
    help: openHelp,
    lines: () => openLines(),
    disasters() {
      $.randomDisasters.checked = handlers.getWorld().disasters.random;
      $.disasters.showModal();
    },
  };
  const zombies = {
    id: 'zombies', name: 'Zombie outbreak',
    text: `Survive ${ZOMBIE.waves.length} waves, ${ZOMBIE.waveGap} days apart, for ${formatMoney(ZOMBIE.reward)}. Build watchtowers (T) to guard the town.`,
  };
  for (const { id, name, text } of [...DISASTERS, zombies]) {
    const start = el('button', { type: 'button', textContent: 'Start', onclick() {
      $.disasters.close();
      handlers.onDisaster(id);
    } });
    start.setAttribute('aria-label', `Start ${name}`);
    start.dataset.disaster = id;
    $.disasterList.append(el('div', {}, icon(id), el('div', {}, el('strong', { textContent: name }), el('p', { textContent: text })), start));
  }
  $.randomDisasters.onchange = () => handlers.onRandomDisasters($.randomDisasters.checked);
  $.menu.onclick = (e) => menu[e.target.dataset.a]?.();
  $.confirm.onclose = () => {
    if ($.confirm.returnValue !== 'ok') return;
    const fields = $.confirm.querySelector('form').elements;
    handlers.onNew({ name: fields.name.value, blank: fields.start.value === 'blank', funds: Number(fields.funds.value) });
  };

  const keys = (...names) => names.flatMap((name, i) => (i ? [' ', el('kbd', { textContent: name })] : [el('kbd', { textContent: name })]));
  const section = (title, rows) =>
    el('section', {}, el('h3', { textContent: title }), el('dl', {}, ...rows.flatMap(([k, text]) => [el('dt', {}, ...k), el('dd', { textContent: text })])));
  $.helpBody.append(
    section('Build', [
      ...TOOLS.filter((t) => t.key).map((t) => [keys(t.key), `${t.label} - ${DRAG_HELP[t.drag]}`]),
      [keys('Left click'), 'Build, or inspect with no tool'],
      [keys('Right click'), 'Cancel a drag in progress'],
      [keys('Enter'), 'Open the line, or inspect the center tile with no tool'],
      [keys('Backspace'), 'Undo the last stop'],
      [keys('Esc'), 'Cancel a line, put a tool away or close the tray or inspection'],
    ]),
    el(
      'div',
      {},
      section('Camera', [
        [keys('Right-drag'), 'Pan'],
        [keys('Wheel'), 'Zoom'],
        [keys('Middle-drag'), 'Rotate'],
        [keys('W', 'A', 'S', 'D'), 'Move (arrow keys too)'],
        [keys('Q', 'E'), 'Rotate'],
        [keys('R', 'F'), 'Tilt'],
      ]),
      section('Game', [
        [keys('Space'), 'Pause / resume'],
        [keys('M'), 'Open or fold Maps'],
        [keys('V'), 'Next map view'],
        [keys('L'), 'Transit lines'],
        [keys('G'), 'City Hall: pledges, policies and budget'],
        [keys('?'), 'Show this list'],
      ]),
    ),
  );

  const hall = createCityHall(root, handlers, el, ({ tool, view }) => {
    if (!$.linesPanel.hidden) openLines(false);
    setView(view || 'city');
    setTool(tool);
  });
  $.cityHall.append(icon('next'));
  $.cityHall.onclick = () => hall.open();

  let current = 0, progress = [];
  $.toggleWishes.prepend(icon('balloon'));
  $.toggleWishes.append(icon('next'));
  $.nextWish.append(icon('next'));
  function setWishesOpen(open) {
    $.wish.hidden = !open;
    $.toggleWishes.setAttribute('aria-expanded', open);
  }
  function foldShortWishes() {
    if (shortScreen.matches) setWishesOpen(false);
  }
  $.toggleWishes.onclick = () => setWishesOpen($.wish.hidden);
  shortScreen.onchange = foldShortWishes;
  foldShortWishes();
  $.wishTool.onclick = () => setTool(WISHES[current].id);
  $.nextWish.onclick = () => {
    current = (current + 1) % WISHES.length;
    setWishes(progress);
  };

  function setWishes(values, reset = false) {
    progress = values;
    if (reset) current = 0;
    const complete = (i) => progress[i] === WISHES[i].goal;
    const done = WISHES.reduce((n, _, i) => n + Number(complete(i)), 0);
    const finished = done === WISHES.length;
    if (!finished) while (complete(current)) current = (current + 1) % WISHES.length;
    const wish = WISHES[current];
    const amount = progress[current];
    if (!changed('wish', `${current}:${amount}:${done}`)) return;
    $.balloons.textContent = `${done}/${WISHES.length}`;
    $.wishActions.hidden = finished;
    $.nextWish.hidden = done >= WISHES.length - 1;
    $.wishName.textContent = finished ? 'Balloon festival!' : wish.name;
    $.wishTip.textContent = finished ? 'All six balloons are flying! Visit City Hall for your next challenge.' : wish.tip;
    $.bonus.textContent = finished ? '' : `+${formatMoney(wish.bonus)}`;
    $.progress.textContent = amount < 0 ? `${wish.goal - amount} to go` : `${amount}/${wish.goal}`;
    $.wishTool.replaceChildren(icon(wish.id), `Use ${TOOL_BY_ID[wish.id].label}`);
  }

  function receipt(count, spent, x, y, tool) {
    const note = el('div', { className: 'receipt', textContent: `${tool.label}${count > 1 ? ` × ${count}` : ''}  −${formatMoney(spent)}` });
    note.style.left = `clamp(6rem, ${x}px, 100% - 6rem)`;
    note.style.top = `max(10rem, ${y}px)`;
    root.append(note);
    setTimeout(() => note.remove(), 1050);
  }

  // A mouse click leaves focus on the control, which would steal Space (pause) and the camera's arrow keys.
  // Keyboard activation (detail === 0) keeps focus where it is. Capture phase: the blur must happen before a
  // dialog opens, or the dialog hands focus back to its opener when it closes.
  root.addEventListener('click', (e) => {
    if (e.detail && !e.target.closest('dialog')) e.target.closest('button')?.blur();
  }, true);
  $.tax.addEventListener('pointerup', () => $.tax.blur());

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || root.querySelector('dialog[open]')) return;
    if (e.key === 'Enter' && e.target.closest?.('button')) return;
    if (draft && e.key === 'Escape' && draft.stops) handlers.onRouteCancel();
    else if (draft && e.key === 'Enter') handlers.onRouteFinish();
    else if (draft && e.key === 'Backspace') {
      e.preventDefault();
      handlers.onRouteUndo();
    } else if (e.key === 'Escape') {
      if (!$.inspector.hidden) inspector.show(null);
      else toolbar.escape();
    } else if (e.key === '?') openHelp();
    else if (e.key === 'g' || e.key === 'G') {
      if (!e.repeat) hall.open();
    } else if (e.key === 'v' || e.key === 'V') {
      if (!e.repeat) map.next();
    } else if (e.key === 'm' || e.key === 'M') {
      if (e.repeat) return;
      if (!$.linesPanel.hidden) {
        openLines(false);
        map.expand(true);
      } else map.toggleMap();
    } else if (e.key === 'l' || e.key === 'L') openLines();
    else if (e.key === ' ') {
      if (e.repeat || e.target.closest?.('button, input')) return; // Space belongs to the focused control
      e.preventDefault();
      togglePause();
    } else {
      const tool = TOOLS.find((t) => t.key === e.key.toUpperCase());
      if (tool) setTool(tool.id);
    }
  });

  function utility(key, need, supply) {
    const stat = $[`${key}Stat`], tag = $[`${key}Tag`];
    const full = need > 0 && need >= supply;
    const fmt = Math.max(need, supply) >= 10000 ? compact : nf;
    $[key].textContent = `${fmt.format(need)} / ${fmt.format(supply)}`;
    stat.title = `${nf.format(need)} needed / ${nf.format(supply)} supplied`;
    stat.classList.toggle('short', full);
    tag.hidden = !full;
    tag.textContent = need > supply ? 'short' : 'at limit';
  }

  function update(world, speed) {
    if (changed('speed', speed)) {
      speedNow = speed;
      if (speed) lastSpeed = speed;
      speedButtons.forEach((b, i) => b.setAttribute('aria-pressed', SPEEDS[i][0] === speed));
    }

    const { r, c, i } = world.taxes;
    const cityChanged = seen.world !== world || seen.rev !== world.rev;
    const taxesChanged = seen.r !== r || seen.c !== c || seen.i !== i;
    if (!cityChanged && !taxesChanged && seen.day === world.day && seen.balance === world.money &&
        seen.pledge === world.council.active && seen.transport === world.transport && world.transportRev === world.rev &&
        seen.name === world.name && seen.hordeState === world.horde && seen.milestone === world.milestone) {
      map.update(world);
      if (!$.linesPanel.hidden && !seen.lines) updateLines(world);
      return;
    }

    if (cityChanged || seen.milestone !== world.milestone) toolbar.update(world);
    const b = budget(world);
    seen.world = world;
    seen.rev = world.rev;
    seen.pledge = world.council.active;
    seen.transport = world.transport;
    seen.balance = world.money;
    seen.hordeState = world.horde;
    seen.milestone = world.milestone;
    map.update(world);
    inspector.update(world);
    hall.update(world);
    const summary = hallSummary(world);
    if (changed('hallTitle', summary.title)) $.cityHall.title = summary.title;
    if (changed('summary', summary.text)) $.pledgeSummary.textContent = summary.text;
    if (changed('urgent', summary.urgent)) {
      $.urgent.hidden = !summary.urgent;
      $.urgent.textContent = summary.urgent;
      $.urgent.setAttribute('aria-label', `${summary.urgent} urgent advisors`);
    }
    if (changed('name', world.name)) $.cityName.textContent = $.cityName.title = world.name || 'Tiny Metropolis';
    if (taxesChanged) {
      Object.assign(seen, { r, c, i });
      const mixed = r !== c || r !== i;
      $.tax.value = mixed ? Math.round((r + c + i) / 3) : r;
      $.taxOut.textContent = mixed ? 'Mixed' : `${r}%`;
      $.tax.setAttribute('aria-valuetext', mixed ? `Mixed. Homes ${r}%, shops ${c}%, industry ${i}%` : `${r}%`);
    }

    const reached = world.milestone;
    const next = MILESTONES[reached];
    const floor = reached ? MILESTONES[reached - 1].pop : 0;
    if (changed('rank', reached)) {
      $.rank.textContent = reached ? MILESTONES[reached - 1].name : 'Settlement';
      $.rankNext.textContent = next ? `${next.name} at ${nf.format(next.pop)}` : 'Top rank';
    }
    const pct = next ? Math.round(clamp((world.population - floor) / (next.pop - floor), 0, 1) * 100) : 100;
    if (changed('rankPct', pct)) {
      $.rankBar.firstElementChild.style.width = `${pct}%`;
      $.rankBar.setAttribute('aria-valuenow', pct);
    }

    if (changed('net', b.net)) {
      $.net.textContent = daily(b.net);
      $.net.classList.toggle('bad', b.net < 0);
    }
    $.money.parentElement.title = `Projected per day: taxes ${cash(b.taxes)}, fares ${cash(b.fares)} · upkeep ${cash(b.upkeep)}, vehicles ${cash(b.vehicles)}, road wear ${cash(b.wear)}, policies ${cash(b.policies)}, loans ${cash(b.loans)}. City Hall (G) for details.`;
    if (changed('day', world.day)) $.date.textContent = dateText(world.day);

    const funds = Math.floor(world.money);
    if (changed('money', funds)) {
      $.money.textContent = formatMoney(funds);
      $.money.classList.toggle('bad', funds < 0);
    }

    if (changed('pop', world.population)) $.pop.textContent = nf.format(world.population);
    if (changed('jobs', world.jobs)) $.jobs.textContent = nf.format(world.jobs);
    const happy = Math.round(world.happiness);
    if (changed('happy', happy)) $.happy.textContent = `${happy}%`;

    utility('power', world.powerDemand, world.powerSupply);
    utility('water', world.waterDemand, world.waterSupply);

    let demandChanged = false;
    ZONES.forEach(([key], i) => {
      const half = Math.round(clamp(world.demand[key], -1, 1) * 50); // percent of the track, from its centre
      if (!changed(`demand.${key}`, half)) return;
      demandChanged = true;
      demandFills[i].style.left = `${half < 0 ? 50 + half : 50}%`;
      demandFills[i].style.width = `${Math.abs(half)}%`;
    });
    if (demandChanged) {
      const parts = ZONES.map(([key, label]) => `${label} ${seen[`demand.${key}`] > 0 ? '+' : ''}${seen[`demand.${key}`] * 2}%`);
      $.demand.setAttribute('aria-label', `Demand: ${parts.join(', ')}`);
    }

    const h = world.horde;
    const horde = h ? `${world.zombies.length} · wave ${h.wave}/${ZOMBIE.waves.length}` : '';
    if (changed('horde', horde)) {
      $.zombieStat.hidden = !h;
      $.zombies.textContent = horde;
      $.zombieStat.title = h && h.wave < ZOMBIE.waves.length ? `Next wave on ${dateText(h.next)}` : 'Last wave: clear the streets';
    }

    const t = world.transport;
    const commute = t.commute ? `${Math.round(t.commute)} min` : '—';
    if (changed('commute', commute)) $.commute.textContent = commute;
    const jam = Math.round(t.jam * 100);
    if (changed('jam', jam)) {
      $.jamTag.hidden = jam < 8;
      $.commuteStat.classList.toggle('short', jam >= 8);
      $.commuteStat.title = `Average commute, door to door. ${nf.format(t.cars)} drive, ${nf.format(t.riders)} ride transit, ${jam}% of roads over capacity.`;
    }
    if (changed('riders', t.riders)) $.riders.textContent = nf.format(t.riders);
    if (!$.linesPanel.hidden) updateLines(world);
  }

  function updateLines(world) {
    const t = world.transport;
    const key = JSON.stringify([world.lines.map((l) => [l.id, l.vehicles, l.riders, l.capacity, l.ok, l.wait, l.stops.length, l.fares]), armed, highlight, Math.floor(world.money / 100), t.riders, t.commute]);
    if (!changed('lines', key)) return;
    $.linesSum.textContent = `${nf.format(t.riders)} ride transit, ${nf.format(t.cars)} drive · average commute ${Math.round(t.commute)} min · ${Math.round(t.jam * 100)}% of roads jammed`;
    $.linesEmpty.hidden = world.lines.length > 0;
    $.linesList.replaceChildren(
      ...world.lines.map((l) => {
        const m = MODES[l.mode], name = `${l.mode === 'bus' ? 'Bus' : 'Train'} ${l.id}`;
        const full = l.ok && l.demand > l.capacity, rare = l.ok && !full && l.wait > 10, net = l.fares - l.upkeep;
        const row = el('li', { className: `line${highlight === l.id ? ' on' : ''}${l.ok ? '' : ' broken'}` });
        row.dataset.line = l.id;
        const swatch = el('i', { className: 'swatch' });
        swatch.style.background = TRANSIT.colors[l.color];
        const status = !l.ok
          ? 'Cut off: a stop cannot be reached'
          : `${nf.format(l.riders)} riders/day${full ? ' · full: add vehicles' : ''} · every ${Math.max(1, Math.round(l.wait * 2))} min${rare ? ': add vehicles to cut the wait' : ''} · trip ${Math.round(l.trip)} min`;
        const less = el('button', { type: 'button', textContent: '−', disabled: l.vehicles <= 1 });
        less.dataset.do = 'less';
        less.setAttribute('aria-label', `One ${l.mode} fewer on ${name}`);
        const more = el('button', { type: 'button', textContent: '+', disabled: l.vehicles >= m.maxVehicles || world.money < m.price, title: `Buy one for ${formatMoney(m.price)}` });
        more.dataset.do = 'more';
        more.setAttribute('aria-label', `Buy one more ${l.mode} for ${name}, ${formatMoney(m.price)}`);
        const del = el('button', { type: 'button', className: armed === l.id ? 'danger' : '', textContent: armed === l.id ? 'Really delete?' : 'Delete' });
        del.dataset.do = 'del';
        row.append(
          el('div', { className: 'name' }, swatch, el('b', { textContent: name }), el('span', { textContent: `${l.stops.length} stops · ${l.length} tiles` })),
          el('div', { className: `status${full || rare || !l.ok ? ' warn' : ''}`, textContent: status }),
          el(
            'div',
            { className: 'controls' },
            el('span', { className: 'fleet' }, less, el('b', { textContent: `${l.vehicles} ${l.mode === 'bus' ? (l.vehicles > 1 ? 'buses' : 'bus') : l.vehicles > 1 ? 'trains' : 'train'}` }), more),
            el('span', { className: `net${net < 0 ? ' bad' : ''}`, textContent: `${net < 0 ? '−' : '+'}${formatMoney(Math.abs(net))}/day`, title: `Fares ${formatMoney(l.fares)} − upkeep ${formatMoney(l.upkeep)}` }),
            del,
          ),
        );
        return row;
      }),
    );
  }

  function toast(text, type, at) {
    const kind = Object.hasOwn(TOAST_ICON, type) ? type : 'info';
    const node = el(at == null ? 'div' : 'button', { className: `toast ${kind}` }, el('span', { className: 'ti', ariaHidden: 'true', textContent: TOAST_ICON[kind] }), el('span', { textContent: text }));
    if (kind === 'milestone') node.firstChild.append(icon(kind));
    if (at != null) {
      node.title = 'Go to this location';
      node.onclick = () => handlers.onFocus(at);
      node.append(icon('next'));
    }
    $.toasts.append(node);
    while ($.toasts.childElementCount > 4) $.toasts.firstElementChild.remove();
    setTimeout(
      () => {
        node.classList.add('out');
        setTimeout(() => node.remove(), 300);
      },
      kind === 'milestone' ? 7000 : 4500,
    );
  }

  function setHoverInfo(text, toolTip = false) {
    if (!changed('hover', text || null)) return;
    $.hover.classList.toggle('toolTip', toolTip);
    $.hover.hidden = !text;
    $.hover.textContent = text || '';
  }

  const timePaused = () => hall.isOpen() || $.confirm.open || $.disasters.open;
  return { update, toast, receipt, setWishes, getTool, setTool, setHoverInfo, setDraft, setView, openLines, getView, showInspector, timePaused };
}
