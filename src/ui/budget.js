import { DAYS_PER_MONTH, MONTHS_PER_YEAR, DEPARTMENTS, ECON, FUNDING, KIND, LOAN, TRAFFIC, reachOf } from '../sim/constants.js';
import { payoff } from '../sim/sim.js';
import { roadScale } from '../sim/transport.js';

const year = DAYS_PER_MONTH * MONTHS_PER_YEAR;
const zones = [['r', 'Homes', 'taxR'], ['c', 'Shops', 'taxC'], ['i', 'Industry', 'taxI']];
const services = {
  police: [KIND.POLICE, 'policeResidents'], fire: [KIND.FIRE, 'fireResidents'],
  health: [KIND.CLINIC, 'clinicResidents'], education: [KIND.SCHOOL, 'schoolResidents'],
};

function taxEffect(w, id) {
  const demand = Math.round(w.demand[id] * 100), rate = w.taxes[id];
  const effect = rate === ECON.defaultTax ? 'Standard rate' : rate < ECON.defaultTax ? 'Helps demand and mood' : 'Hurts demand and mood';
  return `Demand ${demand > 0 ? '+' : ''}${demand}% · ${effect}`;
}

function coverage(w, id, number) {
  if (id === 'roads') {
    const capacity = (grade) => number(Math.round(TRAFFIC.cap[grade] * roadScale(w)));
    return `Trips/day: ${capacity(0)} per road · ${capacity(1)} per avenue`;
  }
  const [kind, field] = services[id];
  return `${reachOf(w, kind)} tiles · ${number(w[field])} of ${number(w.population)} residents covered`;
}

// Keep today's rates, but stop each loan payment when its term ends.
function projected(w, b, days) {
  let funds = w.money + days * (b.net + b.loans);
  for (const left of w.loans) funds -= Math.min(left, days) * LOAN.daily;
  return Math.round(funds * 100) / 100;
}

export function createBudget(w, b, handlers, { el, text, action, cash, number, balance, report }, update) {
  const mood = el('span');
  const form = el('div', { className: 'allocations' }, el('h3', {}, 'Taxes', mood),
    text('p', `Effects compared with a ${ECON.defaultTax}% tax rate.`, 'terms'));
  const sliders = [];
  function slider(type, id, name, cost) {
    const tax = type === 'tax';
    const range = tax ? { min: ECON.minTax, max: ECON.maxTax, step: 1 } : FUNDING;
    const input = el('input', { type: 'range', min: range.min, max: range.max, step: range.step, ariaLabel: `${name} ${type}` });
    input.dataset[type] = id;
    const rate = el('strong'), amount = el('b'), effect = el('span', { id: `${type}-${id}`, className: 'terms' });
    input.setAttribute('aria-describedby', effect.id);
    input.oninput = () => {
      if (tax) handlers.onTax(input.valueAsNumber, id);
      else report(handlers.onFunding(id, input.valueAsNumber));
      refresh(update(w));
    };
    form.append(el('label', { className: 'allocation' }, text('b', name), rate, input, amount, effect));
    sliders.push(() => {
      const value = (tax ? w.taxes : w.funding)[id], dollars = cash(cost());
      if (input.valueAsNumber !== value) input.value = value;
      rate.textContent = `${value}%`;
      amount.textContent = `${dollars}/day`;
      input.setAttribute('aria-valuetext', `${value}%, ${dollars} per day`);
      effect.textContent = tax ? taxEffect(w, id) : coverage(w, id, number);
    });
  }
  for (const [id, name, key] of zones) slider('tax', id, name, () => b[key]);
  form.append(text('h3', 'Departments'));
  for (const { id, name } of DEPARTMENTS) slider('funding', id, name, () => b.departments[id]);

  const heading = el('h3', { textContent: 'Loans', tabIndex: -1 });
  const loans = el('ol'), reason = el('p', { className: 'terms', id: 'loan-reason' });
  function loanButton(id, label, handler) {
    const button = action(label, () => {
      if (!report(handler())) return;
      refresh(update(w));
      showLoans();
      if (button.disabled) heading.focus();
    });
    button.dataset.loan = id;
    button.setAttribute('aria-describedby', reason.id);
    return button;
  }
  const take = loanButton('take', `Borrow ${cash(LOAN.amount)}`, handlers.onTakeLoan);
  const repay = loanButton('repay', '', handlers.onRepayLoan);
  function showLoans() {
    loans.replaceChildren(...w.loans.map((days) => {
      const months = Math.ceil(days / DAYS_PER_MONTH);
      return text('li', `${months} month${months === 1 ? '' : 's'} left · ${cash(payoff(days))} principal`);
    }));
    loans.hidden = !w.loans.length;
    const owed = w.loans.length ? payoff(w.loans[0]) : 0;
    take.disabled = w.loans.length >= LOAN.max;
    repay.disabled = !owed || w.money < owed;
    repay.textContent = owed ? `Pay oldest · ${cash(owed)}` : 'Pay oldest';
    const limit = take.disabled ? `Limit: ${LOAN.max} loans. Pay one off to borrow again. ` : '';
    reason.textContent = limit + (!owed ? 'No loans to repay.' : repay.disabled ? `Short by ${cash(owed - w.money)} to pay off the oldest.` : 'Pay early to save the remaining interest.');
  }
  form.append(heading, text('p', `${cash(LOAN.daily)}/day for ${LOAN.days / year} years. Total repaid: ${cash(LOAN.daily * LOAN.days)}.`),
    loans, el('div', { className: 'loanActions' }, take, repay), reason);
  showLoans();

  const ledger = el('dl'), entries = [];
  function row(name, amount, style = '') {
    const label = text('dt', name, style), value = el('dd', { className: style });
    ledger.append(label, value);
    entries.push(() => {
      const dollars = amount();
      value.textContent = cash(dollars);
      if (style === 'forecast') value.className = dollars < 0 ? 'bad' : '';
      if (style === 'total balance') value.className = `${style} ${balance(dollars)}`;
    });
  }
  for (const [, name, key] of zones) row(`${name} tax`, () => b[key]);
  row(w.council.policies.includes('freeTransit') ? 'Fares waived' : 'Transit fares', () => b.fares);
  row('Income', () => b.income, 'total');
  for (const { id, name } of DEPARTMENTS) row(name, () => b.departments[id]);
  row('Utilities & landmarks', () => b.general);
  row('Vehicles', () => b.vehicles);
  row('Road wear', () => b.wear);
  row('Policies', () => b.policies);
  row('Loans', () => b.loans);
  row('Expenses', () => b.expenses, 'total');
  row('Daily balance', () => b.net, 'total balance');
  row('Funds in a month', () => projected(w, b, DAYS_PER_MONTH), 'forecast');
  row('Funds in a year', () => projected(w, b, year), 'forecast');

  // The clock is stopped. Only the figures change while a slider is in use.
  function refresh(current) {
    b = current;
    mood.textContent = `Happiness ${w.happiness}%`;
    for (const render of sliders) render();
    for (const render of entries) render();
  }
  refresh(b);
  return el('div', { className: 'accounts' }, form,
    el('section', { className: 'ledger' }, text('h3', 'Daily budget'), ledger, text('p', 'Forecast at today’s rates, allowing for loans ending.', 'terms')));
}
