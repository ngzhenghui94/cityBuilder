import { TOOLS, TOOL_BY_ID, ECON, MILESTONES, DAYS_PER_MONTH, MONTHS_PER_YEAR, ZOMBIE, MODES, TRANSIT, SERVICE_COLORS, SERVICE_REACH } from '../sim/constants.js';

import { WISHES } from '../sim/wishes.js';
import { icon } from './icons.js';
import { createCityHall, cash, daily } from './council.js';
import { budget } from '../sim/sim.js';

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
const DRAG_HELP = { line: 'drag to draw a line', rect: 'drag to fill an area', single: 'click to place', route: 'click stops, Enter to open' };
const VIEW_BUTTONS = [
  ['city', 'Normal view'],
  ['traffic', 'Traffic', [['Free', '#4caf50'], ['Busy', '#e5c13b'], ['Slow', '#ee8a2f'], ['Jammed', '#d83c2f']]],
  ['transit', 'Transit', [['Walk to bus', '#e2a63b'], ['Walk to train', '#3f7fc0']]],
  ['land', 'Land value', [['Low', '#c23b2f'], ['Average', '#e8d25a'], ['High', '#2f8f4e']]],
  ['pollution', 'Pollution', [['Clean', '#e9e4d4'], ['Moderate', '#c9a86a'], ['Heavy', '#4a2f3a']]],
  ['services', 'Services', ['Neither', 'School only', 'Clinic only', 'Both'].map((label, i) => [label, SERVICE_COLORS[i]])],
];

const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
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
    <span class="row"><b data-k="rank"></b><span class="cap" data-k="rankNext"></span></span>
    <span class="bar" data-k="rankBar" role="progressbar" aria-label="Progress to the next rank" aria-valuemin="0" aria-valuemax="100"><i></i></span>
  </div>
  <div class="stat date"><span class="cap">Date</span><b data-k="date"></b></div>
  <div class="stat funds"><span class="cap">Funds <span class="net" data-k="net"></span></span><b data-k="money"></b></div>
  <div class="stat population"><span class="cap">Population</span><b data-k="pop"></b></div>
  <div class="stat"><span class="cap">Jobs</span><b data-k="jobs"></b></div>
  <div class="stat commute" data-k="commuteStat" title="Average commute, door to door">
    <span class="cap">Commute <span class="tag" data-k="jamTag" hidden>jams</span></span><b data-k="commute"></b>
  </div>
  <div class="stat" title="Commuters riding buses and trains each day"><span class="cap">Transit</span><b data-k="riders"></b></div>
  <div class="stat"><span class="cap">Happiness</span><b data-k="happy"></b></div>
  <div class="stat power" data-k="powerStat" title="Power needed / power supplied">
    <span class="cap">Power <span class="tag" data-k="powerTag" hidden>short</span></span><b data-k="power"></b>
  </div>
  <div class="stat zombies" data-k="zombieStat" hidden><span class="cap">Zombies</span><b data-k="zombies"></b></div>
  <div class="stat demand" data-k="demand" role="img" title="Demand for new zones: bar to the right = wanted, to the left = too many"></div>
</header>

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
    <span>City Hall <kbd>G</kbd></span>
    <span data-k="pledgeSummary">Choose a pledge</span>
  </button>
</aside>

<div class="toasts" data-k="toasts" role="status" aria-live="polite"></div>

<aside class="panel lines" data-k="linesPanel" aria-label="Transit lines" hidden>
  <div class="head"><h2>Transit lines</h2><button type="button" data-k="linesClose" aria-label="Close transit lines"></button></div>
  <p class="sum" data-k="linesSum"></p>
  <ol data-k="linesList"></ol>
  <p class="empty" data-k="linesEmpty">No lines yet. Pick <b>Bus line (5)</b> and click road tiles to place stops, or lay <b>Rail (3)</b> with <b>Stations (4)</b> and use <b>Train line (6)</b>.</p>
</aside>

<footer class="dock">
  <div class="readouts">
    <div class="panel route" data-k="route" role="group" aria-label="New line" hidden>
      <span><span data-k="routeText"></span><span data-k="routeKeys"> Enter opens the line, Backspace undoes a stop.</span></span>
      <button type="button" data-k="routeOk" class="danger">Open line</button>
      <button type="button" data-k="routeUndo">Undo stop</button>
      <button type="button" data-k="routeCancel">Cancel</button>
    </div>
    <div class="hover" data-k="hover" hidden></div>
    <div class="panel legend" data-k="legend" hidden>
      <div class="key" data-k="key"></div>
      <div data-k="served" hidden></div>
    </div>
  </div>
  <div class="panel menu" data-k="menu" role="group" aria-label="Game menu">
    <button type="button" data-a="new">New city</button>
    <button type="button" data-a="save">Save</button>
    <button type="button" data-a="load">Load</button>
    <button type="button" data-a="help" aria-label="Help: list of controls">Help</button>
    <button type="button" data-a="lines" aria-keyshortcuts="L">Lines</button>
    <button type="button" data-a="zombies" title="Zombie attack: unleash an outbreak">Zombies</button>
  </div>
  <div class="panel tools" data-k="tools" role="toolbar" aria-label="Build tools"></div>
  <div class="panel side">
    <div class="speed" data-k="speed" role="group" aria-label="Game speed"></div>
    <label class="tax">Tax <input type="range" data-k="tax" step="1" /><output data-k="taxOut"></output></label>
    <div class="views" data-k="views" role="group" aria-label="Map view (V)"></div>
  </div>
</footer>

<dialog class="panel" data-k="confirm" aria-labelledby="confirm-title">
  <form method="dialog">
    <h2 id="confirm-title">Start a new city?</h2>
    <p>A new map will replace this city. Anything you have not saved is lost.</p>
    <div class="actions">
      <button value="cancel">Keep playing</button>
      <button value="ok" class="danger">New city</button>
    </div>
  </form>
</dialog>

<dialog class="panel" data-k="zconfirm" aria-labelledby="zconfirm-title">
  <form method="dialog">
    <h2 id="zconfirm-title">Unleash a zombie outbreak?</h2>
    <p data-k="zombieText"></p>
    <div class="actions">
      <button value="cancel">Not today</button>
      <button value="ok" class="danger">Bring them on</button>
    </div>
  </form>
</dialog>

<dialog class="panel hall" data-k="council" aria-labelledby="hall-title">
  <header>
    <h2 id="hall-title">City Hall</h2>
    <span>Time paused</span>
    <button type="button" data-k="hallClose" aria-label="Close City Hall"></button>
  </header>
  <div class="hallNav" role="group" aria-label="City Hall pages">
    <button type="button" data-k="pledges" aria-controls="hall-body">Pledges</button>
    <button type="button" data-k="policies" aria-controls="hall-body">Policies &amp; budget</button>
    <strong data-k="hallFunds"></strong>
  </div>
  <div data-k="hallMessage" role="status"></div>
  <div id="hall-body" data-k="hallBody"></div>
</dialog>

<dialog class="panel help" data-k="help" aria-labelledby="help-title">
  <form method="dialog">
    <h2 id="help-title">Grow your town</h2>
    <ul>
      <li>Connect a road to the highway at the map edge to boost trade.</li>
      <li>Zone homes, shops and industry within two tiles of a road. Keep factories away from homes.</li>
      <li>Build wind turbines or coal plants beside roads. Growth stops when power runs out.</li>
      <li>Schools and clinics need power and a road within ${ECON.roadReach} tiles. They reach homes up to ${SERVICE_REACH} tiles away, counting across and down. Overlapping sites of the same type count each resident once.</li>
      <li>A <b>school</b> (${formatMoney(TOOL_BY_ID.school.cost)}, $${ECON.upkeep[TOOL_BY_ID.school.kind]}/day) adds 25 to local land value. A <b>clinic</b> (${formatMoney(TOOL_BY_ID.clinic.cost)}, $${ECON.upkeep[TOOL_BY_ID.clinic.kind]}/day) raises happiness by up to 12 points as more residents gain coverage.</li>
      <li>Choose the pin in Map views to see <b>Services</b>. Check the resident count before placing a building. Tap the same view again to return to town.</li>
      <li>Widen busy roads or run buses and trains from homes to jobs to reduce traffic and wear.</li>
      <li>Complete wishes in any order for cash and balloons. Try 4× speed to see new buildings grow.</li>
      <li>Open <b>City Hall (G)</b> any time to pledge a bond for a grant, set policies or check the daily budget. Time pauses while you decide. Keep pledges to unlock more policy slots.</li>
      <li>On touchscreens, drag with no tool to pan, or use two fingers to move and pinch to zoom. Tap a selected tool to put it away.</li>
    </ul>
    <div class="cols" data-k="helpBody"></div>
    <div class="actions"><button>Close</button></div>
  </form>
</dialog>`;

export function createUI(root, handlers) {
  root.innerHTML = MARKUP;
  const $ = Object.fromEntries([...root.querySelectorAll('[data-k]')].map((n) => [n.dataset.k, n]));

  const shortScreen = matchMedia('(max-height: 650px)');
  let active = null;
  let speedNow = 1;
  let lastSpeed = 1;
  const seen = {};
  const changed = (key, value) => seen[key] !== value && ((seen[key] = value), true);

  // --- tools, in groups
  const groups = {};
  const toolButtons = TOOLS.map((tool) => {
    if (!groups[tool.group]) {
      groups[tool.group] = el('div', { className: 'group' });
      groups[tool.group].setAttribute('role', 'group');
      groups[tool.group].setAttribute('aria-label', tool.group);
      $.tools.append(groups[tool.group]);
    }
    const b = el(
      'button',
      { type: 'button', className: 'tool', onclick: () => setTool(active === tool ? null : tool.id) },
      el('kbd', { ariaHidden: 'true', textContent: tool.key }),
      icon(tool.id),
      el('span', { className: 'lbl', textContent: tool.label }),
      el('span', { className: 'cost', textContent: formatMoney(tool.cost) }),
    );
    if (tool.label.includes(' ') || tool.id === 'tower') {
      b.append(el('span', { className: 'short', textContent: tool.id === 'tower' ? 'Tower' : tool.label.split(' ')[0] }));
    }
    // the running cost is what sinks a young town, so it is shown next to the price
    const upkeep = tool.mode ? MODES[tool.mode].upkeep : (ECON.upkeep[tool.kind] || 0) + (tool.grade ? ECON.avenueUpkeep : 0);
    const per = tool.mode ? (tool.mode === 'bus' ? ' per bus' : ' per train') : '';
    b.dataset.tip = upkeep ? `${tool.tip} Upkeep $${Math.round(upkeep * 100) / 100}/day${per}.` : tool.tip;
    b.setAttribute('aria-label', `${tool.label}, ${formatMoney(tool.cost)}, key ${tool.key}. ${b.dataset.tip}`);
    b.onpointerenter = b.onfocus = () => setHoverInfo(b.dataset.tip, true);
    b.onpointerleave = b.onblur = () => setHoverInfo(null);
    groups[tool.group].append(b);
    return b;
  });
  function setTool(id) {
    const before = active;
    active = TOOLS.find((t) => t.id === id) || null;
    toolButtons.forEach((b, i) => b.setAttribute('aria-pressed', TOOLS[i] === active));
    if (active !== before) {
      if (active) {
        foldShortWishes();
        const button = toolButtons[TOOLS.indexOf(active)];
        button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        setHoverInfo(button.dataset.tip, true);
      } else setHoverInfo(null);
      handlers.onTool?.(active);
    }
  }
  setTool(null);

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
  $.tax.oninput = () => {
    handlers.onTax(Number($.tax.value));
    seen.tax = undefined;
  };

  // --- map views
  let view;
  const viewButtons = VIEW_BUTTONS.map(([id, label]) => {
    const b = el('button', { type: 'button', title: label, onclick: () => setView(view === id ? 'city' : id) }, icon(id));
    b.setAttribute('aria-label', label);
    $.views.append(b);
    return b;
  });
  function setView(id) {
    if (id === view) return;
    view = id;
    viewButtons.forEach((b, i) => b.setAttribute('aria-pressed', VIEW_BUTTONS[i][0] === id));
    $.legend.hidden = id === 'city';
    $.served.hidden = id !== 'services';
    if (!$.legend.hidden) {
      const [, title, entries] = VIEW_BUTTONS.find(([name]) => name === id);
      $.key.replaceChildren(el('strong', { textContent: title }), ...entries.map(([label, color]) => {
        const swatch = el('i', { className: 'swatch' });
        swatch.style.background = color;
        return el('span', {}, swatch, label);
      }));
    }
    handlers.onView?.(id);
  }
  setView('city');

  // --- transit lines panel. Rows are rebuilt when the figures change (once a day at most).
  let highlight = null;
  const openLines = (open = $.linesPanel.hidden) => {
    $.linesPanel.hidden = !open;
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
      $.confirm.returnValue = ''; // otherwise Escape would reuse the answer from last time
      $.confirm.showModal();
    },
    save: () => handlers.onSave(),
    load: () => handlers.onLoad(),
    help: openHelp,
    lines: () => openLines(),
    zombies() {
      $.zconfirm.returnValue = '';
      $.zconfirm.showModal();
    },
  };
  $.zombieText.textContent =
    `${ZOMBIE.waves.length} waves walk in from the map edges, ${ZOMBIE.waveGap} days apart, and eat your buildings. ` +
    `Ring the town with Watchtowers (key T). Survive every wave for a $${nf.format(ZOMBIE.reward)} bonus.`;
  $.menu.onclick = (e) => menu[e.target.dataset.a]?.();
  $.confirm.onclose = () => $.confirm.returnValue === 'ok' && handlers.onNew();
  $.zconfirm.onclose = () => $.zconfirm.returnValue === 'ok' && handlers.onZombies();

  const keys = (...names) => names.flatMap((name, i) => (i ? [' ', el('kbd', { textContent: name })] : [el('kbd', { textContent: name })]));
  const section = (title, rows) =>
    el('section', {}, el('h3', { textContent: title }), el('dl', {}, ...rows.flatMap(([k, text]) => [el('dt', {}, ...k), el('dd', { textContent: text })])));
  $.helpBody.append(
    section('Build', [
      ...TOOLS.map((t) => [keys(t.key), `${t.label} - ${DRAG_HELP[t.drag]}`]),
      [keys('Left click'), 'Build with the selected tool'],
      [keys('Right click'), 'Cancel a drag in progress'],
      [keys('Enter'), 'Open the line being drawn'],
      [keys('Backspace'), 'Undo the last stop'],
      [keys('Esc'), 'Cancel a line, or put the tool away'],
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
        [keys('V'), 'Next map view (traffic, transit, land value, pollution, services)'],
        [keys('L'), 'Transit lines'],
        [keys('G'), 'City Hall: pledges, policies and budget'],
        [keys('?'), 'Show this list'],
      ]),
    ),
  );

  const hall = createCityHall($, handlers, el, ({ tool, view }) => {
    if (!$.linesPanel.hidden) openLines(false);
    setView(view);
    setTool(tool);
  });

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
  for (const panel of [root.querySelector('.dock'), $.linesPanel, $.toggleWishes.parentElement]) panel.addEventListener('click', (e) => e.detail && e.target.closest('button')?.blur(), true);
  $.tax.addEventListener('pointerup', () => $.tax.blur());

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || root.querySelector('dialog[open]')) return;
    if (e.key === 'Enter' && e.target.closest?.('button')) return;
    if (draft && e.key === 'Escape' && draft.stops) handlers.onRouteCancel();
    else if (draft && e.key === 'Enter') handlers.onRouteFinish();
    else if (draft && e.key === 'Backspace') {
      e.preventDefault();
      handlers.onRouteUndo();
    } else if (e.key === 'Escape') setTool(null);
    else if (e.key === '?') openHelp();
    else if (e.key === 'g' || e.key === 'G') {
      if (!e.repeat) hall.open();
    } else if (e.key === 'v' || e.key === 'V') {
      if (!e.repeat) setView(VIEW_BUTTONS[(VIEW_BUTTONS.findIndex(([id]) => id === view) + 1) % VIEW_BUTTONS.length][0]);
    } else if (e.key === 'l' || e.key === 'L') openLines();
    else if (e.key === ' ') {
      if (e.repeat || e.target.closest?.('button, input')) return; // Space belongs to the focused control
      e.preventDefault();
      togglePause();
    } else {
      const tool = TOOLS.find((t) => t.key.toLowerCase() === e.key.toLowerCase());
      if (tool) setTool(tool.id);
    }
  });

  function update(world, speed) {
    if (changed('speed', speed)) {
      speedNow = speed;
      if (speed) lastSpeed = speed;
      speedButtons.forEach((b, i) => b.setAttribute('aria-pressed', SPEEDS[i][0] === speed));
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

    if (seen.world !== world || seen.rev !== world.rev || seen.day !== world.day || seen.tax !== world.taxRate ||
        seen.pledge !== world.council.active || seen.transport !== world.transport || world.transportRev !== world.rev) {
      const b = budget(world);
      seen.world = world;
      seen.rev = world.rev;
      seen.pledge = world.council.active;
      seen.transport = world.transport;
      hall.update(world);
      if (changed('net', b.net)) {
        $.net.textContent = daily(b.net);
        $.net.classList.toggle('bad', b.net < 0);
      }
      $.money.parentElement.title = `Projected per day: taxes ${cash(b.taxes)}, fares ${cash(b.fares)} · upkeep ${cash(b.upkeep)}, vehicles ${cash(b.vehicles)}, road wear ${cash(b.wear)}, policies ${cash(b.policies)}. City Hall (G) for details.`;
    }
    if (changed('day', world.day)) $.date.textContent = dateText(world.day);

    const funds = Math.floor(world.money);
    if (changed('money', funds)) {
      $.money.textContent = formatMoney(funds);
      $.money.classList.toggle('bad', funds < 0);
    }

    const popChanged = changed('pop', world.population);
    if (popChanged) $.pop.textContent = nf.format(world.population);
    const schoolChanged = changed('school', world.schoolResidents);
    const clinicChanged = changed('clinic', world.clinicResidents);
    if (schoolChanged || clinicChanged || popChanged) {
      $.served.textContent = `Residents served: School ${nf.format(world.schoolResidents)}/${$.pop.textContent} · Clinic ${nf.format(world.clinicResidents)}/${$.pop.textContent}`;
    }
    if (changed('jobs', world.jobs)) $.jobs.textContent = nf.format(world.jobs);
    const happy = Math.round(world.happiness);
    if (changed('happy', happy)) $.happy.textContent = `${happy}%`;

    const need = Math.round(world.powerDemand);
    const supply = Math.round(world.powerSupply);
    const needChanged = changed('need', need);
    if (changed('supply', supply) || needChanged) {
      $.power.textContent = `${nf.format(need)} / ${nf.format(supply)}`;
      const full = need > 0 && need >= supply;
      $.powerStat.classList.toggle('short', full);
      $.powerTag.hidden = !full;
      $.powerTag.textContent = need > supply ? 'short' : 'at limit';
    }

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

    if (changed('tax', world.taxRate)) {
      $.tax.value = world.taxRate;
      $.taxOut.textContent = `${world.taxRate}%`;
    }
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

  function toast(text, type) {
    const kind = Object.hasOwn(TOAST_ICON, type) ? type : 'info';
    const node = el('div', { className: `toast ${kind}` }, el('span', { className: 'ti', ariaHidden: 'true', textContent: TOAST_ICON[kind] }), el('span', { textContent: text }));
    if (kind === 'milestone') node.firstChild.append(icon(kind));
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

  return { update, toast, receipt, setWishes, getTool: () => active, setTool, setHoverInfo, setDraft, setView, openLines, getView: () => view, cityHallOpen: () => $.council.open };
}
