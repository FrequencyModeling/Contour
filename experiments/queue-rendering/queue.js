import { form, view } from '../../src/index.js';

export const matches = (row, query) => row.title.toLowerCase().includes(query);
export const label = row => row.done ? 'Done' : 'Ready';

export function cloneRow(row) {
  const node = document.querySelector('#row').content.firstElementChild.cloneNode(true);
  node.dataset.id = row.id;
  return node;
}

export function patchRow(node, row) {
  if (node.firstElementChild.textContent !== row.title) node.firstElementChild.textContent = row.title;
  const button = node.lastElementChild;
  if (button.getAttribute('aria-pressed') !== String(row.done)) {
    button.setAttribute('aria-pressed', String(row.done));
    button.textContent = label(row);
  }
}

export function mount(host, count, makeRenderer) {
  const rows = Array.from({ length: count }, (_, id) => ({
    id, title: `${id % 10 === 0 ? 'Studio' : 'Partner'} handoff ${id + 1}`, done: false,
  }));
  const template = document.querySelector('#queue');
  return view(host, template, (root, signal) => {
    const filter = root.querySelector('#filter');
    const editor = root.querySelector('form');
    const output = root.querySelector('output');
    const items = root.querySelector('ol');
    const render = makeRenderer(items, signal);
    let query = '';

    function paint() {
      render(rows, query);
      output.textContent = String(rows.filter(row => matches(row, query)).length);
    }

    filter.addEventListener('input', () => {
      query = filter.value.trim().toLowerCase();
      paint();
    }, { signal });

    items.addEventListener('click', event => {
      const button = event.target.closest('li button');
      if (!button) return;
      const id = Number(button.closest('li').dataset.id);
      rows[id] = { ...rows[id], done: !rows[id].done };
      render(rows, query, id);
    }, { signal });

    form(editor, fields => {
      const title = String(fields.get('title')).trim();
      if (!title) return;
      rows.push({ id: rows.length, title, done: false });
      editor.reset();
      paint();
    }, signal);

    paint();
  });
}
