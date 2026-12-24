import { DAYS_PER_MONTH, MONTHS_PER_YEAR, HISTORY } from '../sim/constants.js';

const metrics = {
  population: ['Population', ' residents'], jobs: ['Jobs', ' jobs'],
  money: ['Funds', ''], net: ['Balance', '/day'], happiness: ['Happiness', '%'],
  crime: ['Crime', '/255'], pollution: ['Pollution', '/255'], commute: ['Commute', ' min'], land: ['Land value', '/255'],
};
const spans = [['1 year', MONTHS_PER_YEAR], ['5 years', 5 * MONTHS_PER_YEAR], ['All', HISTORY.months]];

export function createGraphs(w, { el, text, action, date, cash, number }) {
  const rows = w.history, last = rows.length - 1;
  const end = Math.floor(w.day / DAYS_PER_MONTH) * DAYS_PER_MONTH;
  // An elapsed day of 30 is the start of February, so label the month that just closed.
  const month = (i) => date(end - (last - i) * DAYS_PER_MONTH - 1, true);
  let metric = 0, count = MONTHS_PER_YEAR;
  const choices = el('div', { className: 'metrics', role: 'group', ariaLabel: 'Graph metric' });
  for (const [i, key] of HISTORY.keys.entries()) {
    const button = action(metrics[key][0], () => { metric = i; draw(); });
    button.dataset.metric = key;
    choices.append(button);
  }
  const title = el('h3'), change = el('p');
  const graph = el('div', { className: 'historyGraph' }, title, change);
  const sheet = el('div', { className: 'graphs' }, choices, graph);
  if (last < 1) {
    const days = end + (1 - last) * DAYS_PER_MONTH - w.day;
    change.textContent = `The city records each month’s final figures. The first graph appears after two months, in ${days} day${days === 1 ? '' : 's'}.`;
    draw();
    return sheet;
  }
  const periods = el('div', { className: 'periods', role: 'group', ariaLabel: 'Time span' });
  for (const [name, months] of spans) periods.append(action(name, () => { count = months; draw(); }));
  const plot = el('div', { className: 'plot' });
  plot.innerHTML = `
    <svg role="img" viewBox="0 0 1000 200" preserveAspectRatio="none">
      <line x2="1000" class="zero" vector-effect="non-scaling-stroke" />
      <polyline vector-effect="non-scaling-stroke" />
    </svg>
    <div role="slider" aria-label="Month" tabindex="0"><i></i></div>`;
  const svg = plot.querySelector('svg'), zero = plot.querySelector('line'), marker = plot.querySelector('i');
  const slider = plot.querySelector('[role="slider"]');
  const high = el('span'), low = el('span'), firstDate = el('span'), lastDate = el('span');
  const reading = el('strong');
  graph.append(periods,
    el('div', { className: 'axes' }, high, low, plot, el('div', {}, firstDate, lastDate)),
    reading, text('p', 'Point at the line or use the arrow keys to read a month.', 'terms'));

  function draw() {
    const key = HISTORY.keys[metric], [name, unit] = metrics[key];
    for (const button of choices.children) button.setAttribute('aria-pressed', button.dataset.metric === key);
    if (last < 1) {
      title.textContent = name;
      return;
    }
    spans.forEach(([, months], i) => periods.children[i].setAttribute('aria-pressed', months === count));
    const money = key === 'money' || key === 'net';
    const format = (value) => {
      const suffix = value === 1 && unit.endsWith('s') ? unit.slice(0, -1) : unit;
      return `${money ? cash(value) : number(value)}${suffix}`;
    };
    const first = Math.max(0, rows.length - count);
    const value = (i) => rows[i][metric];
    let min = value(first), max = min;
    for (let i = first + 1; i <= last; i++) {
      min = Math.min(min, value(i));
      max = Math.max(max, value(i));
    }
    if (max < 0) max = 0;
    if (min === max) {
      if (money || min > 0) min--;
      max++;
    }
    const x = (i) => (i - first) / (last - first);
    const y = (v) => (max - v) / (max - min);
    let points = '';
    for (let i = first; i <= last; i++) points += `${1000 * x(i)},${200 * y(value(i))} `;
    svg.querySelector('polyline').setAttribute('points', points);
    zero.style.display = min <= 0 ? '' : 'none';
    zero.setAttribute('y1', 200 * y(0));
    zero.setAttribute('y2', 200 * y(0));
    high.textContent = money ? cash(max) : number(max);
    low.textContent = money ? cash(min) : number(min);
    firstDate.textContent = month(first);
    lastDate.textContent = month(last);
    const delta = Math.round((value(last) - value(first)) * 100) / 100;
    const size = Math.abs(delta);
    const amount = unit === '%' || unit === '/255' ? `${number(size)} point${size === 1 ? '' : 's'}` : format(size);
    const trend = delta === 0 ? 'No change' : `${delta > 0 ? 'Up' : 'Down'} by ${amount}`;
    title.textContent = `${name}: ${format(value(last))}`;
    change.textContent = `${trend} since ${month(first)}.`;
    svg.setAttribute('aria-label', `${title.textContent} at the end of ${month(last)}. ${change.textContent}`);
    slider.setAttribute('aria-valuemin', first);
    slider.setAttribute('aria-valuemax', last);

    let cursor;
    function show(i) {
      i = Math.min(last, Math.max(first, i));
      if (cursor === i) return;
      cursor = i;
      marker.style.left = `${100 * x(i)}%`;
      marker.style.setProperty('--point', `${100 * y(value(i))}%`);
      reading.textContent = `${month(i)}: ${format(value(i))}`;
      slider.setAttribute('aria-valuenow', i);
      slider.setAttribute('aria-valuetext', reading.textContent);
    }
    show(last);
    slider.onpointerdown = slider.onpointermove = (e) => {
      const box = plot.getBoundingClientRect();
      show(first + Math.round((e.clientX - box.left) / box.width * (last - first)));
    };
    slider.onkeydown = (e) => {
      if (e.key === 'Home') show(first);
      else if (e.key === 'End') show(last);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') show(cursor - 1);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') show(cursor + 1);
      else return;
      e.preventDefault();
    };
  }
  draw();
  return sheet;
}
