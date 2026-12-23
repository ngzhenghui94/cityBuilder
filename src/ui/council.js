import { activePledge, offers } from '../sim/council.js';
import { TOOL_BY_ID } from '../sim/constants.js';
import { POLICIES, policySlots } from '../sim/policies.js';
import { budget } from '../sim/sim.js';
import { icon } from './icons.js';

export const cash = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 }).format;
export const daily = (value) => `${value > 0 ? '+' : ''}${cash(value)}/day`;
const number = new Intl.NumberFormat('en-US').format;
const progress = (p) => `${number(p.current)}/${number(p.goal)}`;
const target = (p) => `${progress(p)} ${p.unit}`;
const streakTerms = (p) => `${p.hold} days in a row${p.minHappy ? ` with happiness ≥ ${p.minHappy}%` : ''}`;
const left = (p) => `${p.remaining} day${p.remaining === 1 ? '' : 's'} left`;

export function createCityHall($, handlers, el, usePlan) {
  const dialog = $.council, body = $.hallBody;
  const text = (tag, textContent, className = '') => el(tag, { textContent, className });
  const action = (textContent, onclick, className = '') => el('button', { type: 'button', textContent, onclick, className });
  const balance = (amount) => amount < 0 ? 'bad' : 'net';

  function update(w) {
    const p = activePledge(w);
    let summary = 'Choose a pledge', title = 'City Hall: pledges, policies and budget';
    if (p) {
      const onTarget = p.current >= p.goal;
      const funds = onTarget && w.money < 0 ? ' · Low funds' : '';
      const happiness = onTarget && w.happiness < p.minHappy ? ' · Low happiness' : '';
      const streak = `${p.streak}/${p.hold}`;
      summary = `${p.name}${happiness || funds || ` ${progress(p)}`}\n${streak} days · ${p.remaining} left${happiness && funds}`;
      title = `City Hall: ${p.name}, ${target(p)}${funds}${happiness}. Streak: ${streak} days, ${left(p)}.`;
    }
    if ($.pledgeSummary.textContent !== summary) $.pledgeSummary.textContent = summary;
    if ($.cityHall.title !== title) {
      $.cityHall.title = title;
      $.cityHall.setAttribute('aria-label', p ? title : 'City Hall: Choose a pledge');
    }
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
      show($.pledges, `${cash(p.bond)} bond held for ${p.name}.`);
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
    const tool = TOOL_BY_ID[p.tool];
    const use = action(`Use ${tool.label} · ${p.view === 'city' ? 'normal' : p.view} view`, () => {
      dialog.close();
      usePlan(p);
    }, 'danger usePlan');
    const actions = el('div', { className: 'planActions' });
    const withdraw = action('Withdraw…', () => {
      const keep = action('Keep pledge', () => {
        actions.replaceChildren(use, withdraw);
        withdraw.focus();
      });
      const lose = action(`Withdraw and lose ${cash(p.bond)}`, () => {
        if (!report(handlers.onAbandonPledge())) return;
        show($.pledges, `You withdrew from ${p.name} and lost the ${cash(p.bond)} bond.`);
        $.pledges.focus();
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

  function ledger(w, b) {
    const rows = [
      [`Taxes at ${w.taxRate}%`, b.taxes], [w.council.policies.includes('freeTransit') ? 'Fares waived' : 'Transit fares', b.fares],
      ['Income', b.income, 'total'], ['City upkeep', b.upkeep], ['Vehicles', b.vehicles], ['Road wear', b.wear],
      ['Policies', b.policies], ['Expenses', b.expenses, 'total'], [b.net < 0 ? 'Daily deficit' : 'Daily balance', b.net, balance(b.net)],
    ];
    const tomorrow = w.money + b.net;
    return el('section', { className: 'ledger' }, text('h3', 'Daily budget'),
      el('dl', {}, ...rows.flatMap(([label, value, style]) => [text('dt', label, style), text('dd', cash(value), style)])),
      text('p', `At this rate, you’ll have ${cash(tomorrow)} tomorrow.`, tomorrow < 0 ? 'bad' : ''));
  }

  function policy(w, b, full, item) {
    const { id, name, description } = item;
    const on = w.council.policies.includes(id);
    const button = action(on ? 'Repeal' : 'Enact', () => {
      if (!report(handlers.onPolicy(id, !on))) return;
      show($.policies, `${name} ${on ? 'repealed' : 'enacted'}.`, id);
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

  // The clock is stopped. Rebuild the sheet only on navigation or a successful decision.
  function show(page, message = '', focusPolicy) {
    const w = handlers.getWorld(), b = budget(w);
    const { won, policies } = w.council, slots = policySlots(w);
    const planning = page === $.pledges;
    $.pledges.setAttribute('aria-pressed', planning);
    $.policies.setAttribute('aria-pressed', !planning);
    $.hallFunds.replaceChildren(`Funds ${cash(w.money)} · `, text('span', daily(b.net), balance(b.net)));
    $.hallMessage.className = '';
    $.hallMessage.textContent = message;
    const next = slots === 3 ? 'All slots unlocked' : `Next slot at ${slots === 1 ? 2 : 5} wins`;
    const record = text('p', `${won} pledge${won === 1 ? '' : 's'} kept · Policy slots ${policies.length}/${slots} · ${next}`, 'record');
    if (planning) {
      const p = activePledge(w);
      if (p) body.replaceChildren(record, commitment(w, p));
      else proposals(w, record);
    } else {
      const full = policies.length >= slots;
      const list = el('div', {}, text('p', full ? 'All slots in use. Repeal a policy to make room.' : 'Policies take effect now. Costs change as the city grows.'),
        ...POLICIES.map((item) => policy(w, b, full, item)));
      body.replaceChildren(record, el('div', { className: 'accounts' }, list, ledger(w, b)));
    }
    if (focusPolicy) body.querySelector(`[data-policy="${focusPolicy}"]`).focus();
    else body.scrollTop = 0;
  }

  function open() {
    show($.pledges);
    dialog.showModal();
    body.scrollTop = 0;
  }
  $.cityHall.append(icon('next'));
  $.cityHall.onclick = open;
  $.hallClose.append(icon('close'));
  $.hallClose.onclick = () => dialog.close();
  $.pledges.onclick = () => show($.pledges);
  $.policies.onclick = () => show($.policies);
  dialog.onkeydown = (e) => e.stopPropagation();
  return { open, update };
}
