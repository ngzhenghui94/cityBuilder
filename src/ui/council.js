import { advise } from '../sim/advisors.js';
import { activePledge, offers } from '../sim/council.js';
import { TOOL_BY_ID } from '../sim/constants.js';
import { POLICIES, policySlots } from '../sim/policies.js';
import { budget, dateOf } from '../sim/sim.js';
import { createAdvisors } from './advisors.js';
import { createBudget } from './budget.js';
import { createGraphs } from './graphs.js';
import { icon } from './icons.js';

export const cash = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', trailingZeroDisplay: 'stripIfInteger' }).format;
export const daily = (value) => `${value > 0 ? '+' : ''}${cash(value)}/day`;
const number = new Intl.NumberFormat('en-US').format;
const progress = (p) => `${number(p.current)}/${number(p.goal)}`;
const target = (p) => `${progress(p)} ${p.unit}`;
const streakTerms = (p) => `${p.hold} days in a row${p.minHappy ? ` with happiness ≥ ${p.minHappy}%` : ''}`;
const left = (p) => `${p.remaining} day${p.remaining === 1 ? '' : 's'} left`;

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function date(day, monthOnly = false) {
  const d = dateOf({ day });
  return `Y${d.year} · ${months[d.month - 1]}${monthOnly ? '' : ` ${d.day}`}`;
}

export function hallSummary(w) {
  const p = activePledge(w);
  let text = 'Choose a pledge', title = 'City Hall: pledges, budget, policies, advisors and graphs';
  if (p) {
    const onTarget = p.current >= p.goal;
    const funds = onTarget && w.money < 0 ? ' · Low funds' : '';
    const happiness = onTarget && w.happiness < p.minHappy ? ' · Low happiness' : '';
    const streak = `${p.streak}/${p.hold}`;
    text = `${p.name}${happiness || funds || ` ${progress(p)}`}\n${streak} days · ${p.remaining} left${happiness && funds}`;
    title = `City Hall: ${p.name}, ${target(p)}${funds}${happiness}. Streak: ${streak} days, ${left(p)}.`;
  }
  let urgent = 0;
  for (const entry of advise(w)) if (entry.tone === 'bad') urgent++;
  return { text, title, urgent };
}

export function createCityHall(root, handlers, el, usePlan) {
  const dialog = el('dialog', { className: 'panel hall', ariaLabel: 'City Hall' });
  dialog.dataset.k = 'council';
  dialog.innerHTML = `
    <header>
      <input type="text" data-k="hallName" maxlength="24" aria-label="City name" placeholder="Name your city" autocomplete="off" enterkeyhint="done">
      <span>Time paused</span>
      <strong data-k="hallFunds"></strong>
      <button type="button" data-k="hallClose" aria-label="Close City Hall"></button>
    </header>
    <div class="hallNav" data-k="hallNav" role="tablist" aria-label="City Hall pages"></div>
    <div data-k="hallMessage" role="status"></div>
    <div id="hall-body" data-k="hallBody" role="tabpanel" tabindex="0"></div>`;
  root.append(dialog);
  const $ = Object.fromEntries([...dialog.querySelectorAll('[data-k]')].map((n) => [n.dataset.k, n]));
  const body = $.hallBody;
  const text = (tag, textContent, className = '') => el(tag, { textContent, className });
  const action = (textContent, onclick, className = '') => el('button', { type: 'button', textContent, onclick, className });
  const balance = (amount) => amount < 0 ? 'bad' : 'net';
  const close = () => dialog.close();
  const ui = { el, text, action, cash, number, date, balance, close, planButton, report };
  const tabs = ['Pledges', 'Budget', 'Policies', 'Advisors', 'Graphs'].map((label) => {
    const page = label.toLowerCase();
    const tab = action(label, () => show(page));
    tab.dataset.k = tab.dataset.page = page;
    tab.id = `hall-${page}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', 'hall-body');
    return tab;
  });
  $.hallNav.append(...tabs);
  let selected;

  function update(w) {
    if (document.activeElement !== $.hallName) $.hallName.value = w.name;
    const b = budget(w);
    $.hallFunds.replaceChildren(`Funds ${cash(w.money)} · `, text('span', daily(b.net), balance(b.net)));
    return b;
  }

  function planButton({ tool, view }, className = '') {
    const label = tool ? `Use ${TOOL_BY_ID[tool].label} · ` : 'Show ';
    return action(`${label}${view === 'city' ? 'normal' : view} view`, () => {
      close();
      usePlan({ tool, view });
    }, `usePlan ${className}`);
  }

  function report(result) {
    if (!result.ok) {
      $.hallMessage.className = 'bad';
      $.hallMessage.textContent = result.reason;
    }
    return result.ok;
  }

  function proposal(w, p, shared) {
    const short = w.money < p.bond;
    const choose = action(`Pledge ${cash(p.bond)}`, () => {
      if (!report(handlers.onAcceptPledge(p.id))) return;
      show('pledges', `${cash(p.bond)} bond held for ${p.name}.`);
      body.querySelector('.planHeading h3').focus();
    }, short ? '' : 'danger');
    choose.dataset.pledge = p.id;
    choose.disabled = short;
    choose.setAttribute('aria-label', `${choose.textContent} for ${p.name}`);
    const goal = `${number(p.goal)} ${p.unit}`;
    const work = p.goal > p.current ? `${goal} (+${number(p.goal - p.current)} from ${number(p.current)})`
      : `Keep at least ${goal} (now ${number(p.current)})`;
    const info = el('div', {}, text('h3', p.name), text('strong', work), text('p', p.hint));
    if (!shared) info.append(text('div', streakTerms(p), 'terms'));
    return el('section', { className: 'proposal' }, icon(p.tool), info,
      el('div', { className: 'bid' }, text('strong', `${cash(p.reward)} grant`, 'net'), choose,
        short ? text('span', `Short by ${cash(p.bond - w.money)}`, 'bad') : text('span', `${cash(w.money - p.bond)} left`)));
  }

  function proposals(w, record) {
    const list = offers(w), first = list[0];
    const shared = list.every((p) => p.hold === first.hold && p.minHappy === first.minHappy);
    const hold = shared ? ` for ${streakTerms(first)}` : ' for the days shown in each pledge';
    const happiness = list.some((p) => p.minHappy) ? ` Happiness now: ${Math.floor(w.happiness)}%.` : '';
    body.replaceChildren(record,
      text('p', `Within ${first.days} days, meet the target and keep funds ≥ $0${hold}.${happiness} Pay the bond now. Finish to get it back plus the grant. Withdraw or miss the deadline and lose the bond.`),
      ...list.map((p) => proposal(w, p, shared)));
  }

  function commitment(w, p) {
    const use = planButton(p, 'danger');
    const actions = el('div', { className: 'planActions' });
    const withdraw = action('Withdraw…', () => {
      const keep = action('Keep pledge', () => {
        actions.replaceChildren(use, withdraw);
        withdraw.focus();
      });
      const lose = action(`Withdraw and lose ${cash(p.bond)}`, () => {
        if (!report(handlers.onAbandonPledge())) return;
        show('pledges', `You withdrew from ${p.name} and lost the ${cash(p.bond)} bond.`);
        selected.focus();
      }, 'danger');
      lose.dataset.withdraw = 'confirm';
      actions.replaceChildren(lose, keep);
      keep.focus();
    });
    withdraw.dataset.withdraw = 'ask';
    actions.append(use, withdraw);

    const ready = p.current >= p.goal && w.money >= 0 && w.happiness >= p.minHappy;
    const conditions = el('ul', {},
      text('li', target(p), p.current >= p.goal ? 'met' : 'bad'),
      text('li', `Funds: ${cash(w.money)} (need $0 or more)`, w.money >= 0 ? 'met' : 'bad'));
    if (p.minHappy) conditions.append(text('li', `Happiness: ${Math.floor(w.happiness)}% (need ${p.minHappy}%)`, w.happiness >= p.minHappy ? 'met' : 'bad'));
    const status = p.remaining + p.streak < p.hold ? 'Not enough days left to finish this streak.'
      : ready ? 'On target. Keep these conditions until the streak is complete.' : 'Meet each requirement at day’s end to build your streak.';
    return el('section', { className: 'commitment' },
      el('div', { className: 'planHeading' }, icon(p.tool), el('h3', { textContent: p.name, tabIndex: -1 }), text('strong', left(p))),
      text('p', p.hint), conditions,
      text('strong', `Streak: ${p.streak}/${p.hold} consecutive days`), text('p', status),
      text('p', `Finish within ${p.days} days of signing to get your ${cash(p.bond)} bond back plus a ${cash(p.reward)} grant. Miss the deadline or withdraw and you lose the bond.`, 'terms'), actions);
  }

  function policy(w, b, full, item) {
    const { id, name, description } = item;
    const on = w.council.policies.includes(id);
    const button = action(on ? 'Repeal' : 'Enact', () => {
      if (!report(handlers.onPolicy(id, !on))) return;
      show('policies', `${name} ${on ? 'repealed' : 'enacted'}.`, id);
    });
    button.dataset.policy = id;
    button.setAttribute('aria-label', `${button.textContent} ${name}`);
    button.disabled = !on && full;
    const fares = id === 'freeTransit';
    const cost = fares ? b.fares : item.cost(w);
    const rate = fares ? on ? 'All fares waived' : `Give up all fares (now ${cash(cost)}/day)` : `${cash(cost)}/day`;
    const info = el('div', {}, text('h3', on ? `${name} · Active` : name, on ? 'met' : ''), text('p', description), text('strong', rate));
    if (fares) info.append(text('span', ' · Road wear changes with ridership.'));
    else if (on || !full) {
      const net = b.net + (on ? cost : -cost);
      info.append(text('span', ` · Net if ${on ? 'repealed' : 'enacted'}: ${daily(net)} at current usage`, balance(net)));
    }
    return el('section', { className: 'policy' }, info, button);
  }

  function decisions(w, b, page) {
    const { won, policies } = w.council, slots = policySlots(w);
    const next = slots === 3 ? 'All slots unlocked' : `Next slot at ${slots === 1 ? 2 : 5} wins`;
    const record = text('p', `${won} pledge${won === 1 ? '' : 's'} kept · Policy slots ${policies.length}/${slots} · ${next}`, 'record');
    if (page === 'pledges') {
      const p = activePledge(w);
      if (p) body.replaceChildren(record, commitment(w, p));
      else proposals(w, record);
    } else {
      const full = policies.length >= slots;
      body.replaceChildren(record,
        text('p', full ? 'All slots in use. Repeal a policy to make room.' : 'Policies take effect now. Costs change as the city grows.'),
        ...POLICIES.map((item) => policy(w, b, full, item)));
    }
  }

  function show(page, message = '', focusPolicy) {
    const w = handlers.getWorld(), b = update(w);
    for (const tab of tabs) {
      const active = tab.dataset.page === page;
      tab.setAttribute('aria-selected', active);
      tab.tabIndex = active ? 0 : -1;
      tab.autofocus = active;
      if (active) selected = tab;
    }
    body.setAttribute('aria-labelledby', selected.id);
    $.hallMessage.className = '';
    $.hallMessage.textContent = message;
    if (page === 'budget') body.replaceChildren(createBudget(w, b, handlers, ui, update));
    else if (page === 'advisors') body.replaceChildren(createAdvisors(w, handlers, ui));
    else if (page === 'graphs') body.replaceChildren(createGraphs(w, ui));
    else decisions(w, b, page);
    if (focusPolicy) body.querySelector(`[data-policy="${focusPolicy}"]`).focus();
    else body.scrollTop = 0;
  }

  function open(page = 'pledges') {
    show(page);
    dialog.showModal();
    selected.focus();
  }
  $.hallClose.append(icon('close'));
  $.hallClose.onclick = close;
  $.hallNav.onkeydown = (e) => {
    const i = tabs.indexOf(selected);
    const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    show(tabs[(next + tabs.length) % tabs.length].dataset.page);
    selected.focus();
  };
  $.hallName.onblur = () => {
    const w = handlers.getWorld(), name = $.hallName.value.trim();
    if (name && name !== w.name) handlers.onRename(name);
    $.hallName.value = w.name;
  };
  $.hallName.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      selected.focus();
    }
  };
  dialog.onkeydown = dialog.onkeyup = (e) => e.stopPropagation();
  return { open, update: (w) => { if (dialog.open) update(w); }, isOpen: () => dialog.open };
}
