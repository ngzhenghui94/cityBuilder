import { TOOLS, TOOL_BY_ID, ECON, MILESTONES, MODES, MAX_LEVEL, isZone } from '../sim/constants.js';
import { isUnlocked } from '../sim/world.js';
import { icon } from './icons.js';

const prices = new Intl.NumberFormat('en-US');
const short = { mayor: 'Mayor’s home', wheel: 'Wheel', nuclear: 'Nuclear', watertower: 'Water tower', pump: 'Pump' };

function tip(tool) {
  const upkeep = tool.mode ? MODES[tool.mode].upkeep : (ECON.upkeep[tool.kind] || 0) + (tool.grade ? ECON.avenueUpkeep : 0);
  const per = tool.mode ? ` per ${tool.mode}` : '';
  return upkeep ? `${tool.tip} Upkeep $${Math.round(upkeep * 100) / 100}/day${per}.` : tool.tip;
}

export function createToolbar({ tools, tray }, el, onTool, hover) {
  const groups = new Map(), cards = new Map(), zones = new Map();
  let active = null, opened = null;

  function showGroup(name) {
    if (opened === name) return;
    opened = name;
    tray.hidden = !name;
    for (const [id, { button, row }] of groups) {
      button.setAttribute('aria-expanded', id === name);
      row.hidden = id !== name;
    }
    tray.scrollLeft = 0;
  }

  function setTool(id) {
    const next = TOOL_BY_ID[id] || null;
    const button = cards.get(next)?.button;
    if (button?.disabled) return;
    if (next) showGroup(groups.has(next.group) ? next.group : null);
    if (active === next) return;
    if (active) cards.get(active).button.setAttribute('aria-pressed', 'false');
    active = next;
    onTool(active);
    if (button) {
      button.setAttribute('aria-pressed', 'true');
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    hover(button?.dataset.tip, true);
  }

  for (const tool of TOOLS) {
    const { id, group, key, label } = tool;
    let parent = tools;
    if (group !== 'Bulldoze') {
      if (!groups.has(group)) {
        const button = el('button', { type: 'button' }, icon(group), group);
        const row = el('div', { id: `tray-${group}`, className: 'toolRow', hidden: true, role: 'group' });
        row.setAttribute('aria-label', group);
        button.dataset.group = group;
        button.setAttribute('aria-controls', row.id);
        button.setAttribute('aria-expanded', 'false');
        button.onclick = (e) => {
          setTool(null);
          showGroup(opened === group ? null : group);
          if (!e.detail && !row.hidden) row.querySelector('button:enabled')?.focus();
        };
        tools.append(button);
        tray.append(row);
        groups.set(group, { button, row });
      }
      parent = groups.get(group).row;
    }
    let name = short[id] || label;
    const price = el('span', { className: 'cost' });
    const button = el('button', { type: 'button', className: 'tool', onclick: () => setTool(active === tool ? null : id) }, icon(id));
    button.dataset.tool = id;
    button.setAttribute('aria-pressed', 'false');
    if (key) {
      button.append(el('kbd', { ariaHidden: 'true', textContent: key }));
      button.setAttribute('aria-keyshortcuts', key);
    }
    if (isZone(tool.kind)) {
      const [density, land] = label.split(' ');
      name = density;
      if (!zones.has(tool.kind)) {
        const zone = el('div', { className: `zoneGroup ${land}` }, el('b', { textContent: land }));
        zones.set(tool.kind, zone);
        parent.append(zone);
      }
      parent = zones.get(tool.kind);
      const bars = el('span', { className: 'density', ariaHidden: 'true' });
      for (let n = 0; n < (tool.density || MAX_LEVEL); n++) bars.append(el('i', {}));
      button.append(bars);
    }
    button.append(el('span', { className: 'lbl', textContent: name }), price);
    button.onpointerenter = button.onfocus = () => hover(button.dataset.tip, true);
    button.onpointerleave = button.onblur = () => hover(null);
    parent.append(button);
    const cost = tool.cost ? `$${prices.format(tool.cost)}` : 'Free';
    cards.set(tool, { button, price, cost, tip: tip(tool) });
  }

  function update(world) {
    for (const [tool, card] of cards) {
      const { button, price } = card;
      const locked = !isUnlocked(world, tool), built = tool.once && world.kind.includes(tool.kind);
      const rank = MILESTONES[tool.rank - 1];
      const text = built ? 'Built' : locked ? rank.name : card.cost;
      if (price.textContent === text) continue;
      const reason = built ? 'Your city already has one. ' : locked ? `Unlocks at ${rank.name} (${prices.format(rank.pop)} residents). ` : '';
      price.textContent = text;
      button.disabled = locked || !!built;
      button.dataset.tip = reason + card.tip;
      button.setAttribute('aria-label', `${tool.label}, ${text}${tool.key ? `, key ${tool.key}` : ''}. ${button.dataset.tip}`);
      if (active === tool && button.disabled) setTool(null);
    }
  }

  function escape() {
    if (active) setTool(null);
    else if (opened) {
      if (tray.contains(document.activeElement)) groups.get(opened).button.focus();
      showGroup(null);
    }
  }
  return { getTool: () => active, setTool, update, escape };
}
