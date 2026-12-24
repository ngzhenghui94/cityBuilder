import { advise } from '../sim/advisors.js';
import { icon } from './icons.js';

const toneNames = { bad: 'Urgent', warn: 'Watch', good: 'Good' };

export function createAdvisors(w, handlers, { el, text, action, planButton, close, date }) {
  const sheet = el('div', { className: 'briefing' });
  for (const entry of advise(w)) {
    const { id, name, tone, title, text: advice } = entry;
    const row = el('section', { className: 'advisor' }, icon(id),
      el('div', {}, el('h3', {}, name, text('span', toneNames[tone], tone)), text('strong', title), text('p', advice)));
    if (entry.tool || entry.view) row.append(planButton(entry));
    sheet.append(row);
  }

  const news = handlers.getNews();
  sheet.append(text('h3', 'Recent news'));
  if (!news.length) sheet.append(text('p', 'City milestones and warnings will appear here. Choose Show on map to visit a reported location.', 'terms'));
  for (const { day, text: message, at } of news) {
    const row = el('div', { className: 'newsItem' }, text('strong', date(day)), text('p', message));
    if (at != null) row.append(action('Show on map', () => {
      close();
      handlers.onFocus(at);
    }));
    sheet.append(row);
  }
  return sheet;
}
