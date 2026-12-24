import { KIND, SIZE } from '../sim/constants.js';
import { inspect } from '../sim/inspect.js';
import { buildingTiles } from './input.js';
import { icon } from './icons.js';

export function createInspector(panel, handlers, el) {
  const title = el('h2', { id: 'query-title' });
  const close = el('button', { type: 'button', onclick: () => show(null) }, icon('close'));
  close.setAttribute('aria-label', 'Close inspection');
  const note = el('p', {}), rows = el('dl', {}), advice = el('ul', {});
  panel.append(el('div', { className: 'head' }, title, close), note, rows, advice);
  panel.setAttribute('aria-labelledby', title.id);
  let selected, kind;

  function show(info) {
    if (!info) {
      if (panel.hidden) return;
      panel.hidden = true;
      selected = null;
      handlers.onPreview(null);
      return;
    }
    const world = handlers.getWorld();
    if (selected !== info.i || kind !== world.kind[info.i]) {
      selected = info.i;
      kind = world.kind[selected];
      handlers.onPreview(buildingTiles(world, selected));
      panel.scrollTop = 0;
    }
    panel.hidden = false;
    title.textContent = info.title;
    note.textContent = info.note;
    rows.replaceChildren(...info.rows.flatMap(([label, value, tone]) => [el('dt', { textContent: label }), el('dd', { textContent: value, className: tone })]));
    advice.replaceChildren(...info.advice.map((text) => el('li', { textContent: text })));
  }

  function update(world) {
    if (panel.hidden) return;
    if (kind !== KIND.NONE && world.kind[selected] === KIND.NONE) return show(null);
    show(inspect(world, selected % SIZE, Math.floor(selected / SIZE)));
  }
  return { show, update };
}
