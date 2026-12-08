import { addRow, makeRows, toggleRow, visibleRows } from './model.js';
import { list, view } from '../src/index.js';

const template = document.createElement('template');
template.innerHTML = `<section class="queue">
    <label>Filter <input id="filter" type="search"></label>
    <form id="editor">
      <label>New task <input id="draft" required></label>
      <button type="submit">Add</button>
    </form>
    <output id="count" aria-live="polite"></output>
    <ol id="items"></ol>
  </section>`;
const rowTemplate = document.createElement('template');
rowTemplate.innerHTML = '<li><span></span><button type="button" aria-pressed="false">Ready</button></li>';

function patchRow(item, row) {
  const title = item.firstElementChild;
  if (title.textContent !== row.title) title.textContent = row.title;
  const button = item.lastElementChild;
  if (button.getAttribute('aria-pressed') !== String(row.done)) {
    button.setAttribute('aria-pressed', String(row.done));
    button.textContent = row.done ? 'Done' : 'Ready';
  }
}

export function mount(root) {
  let rows = makeRows();
  return view(root, template, (queue, signal) => {
    const filter = queue.querySelector('#filter');
    const draft = queue.querySelector('#draft');
    const count = queue.querySelector('#count');
    const items = queue.querySelector('#items');
    const render = list(items, row => row.id, row => {
      const item = rowTemplate.content.firstElementChild.cloneNode(true);
      item.dataset.id = row.id;
      return item;
    }, patchRow);

    function showRows() {
      const visible = visibleRows(rows, filter.value);
      const shown = visible === rows ? undefined : new Set(visible);
      render(rows, shown && (row => shown.has(row)));
      count.textContent = visible.length;
    }

    filter.addEventListener('input', showRows, { signal });
    items.addEventListener('click', event => {
      const item = event.target.closest('li[data-id]');
      if (!item || !event.target.closest('button')) return;
      const id = Number(item.dataset.id);
      rows = toggleRow(rows, id);
      render.update(rows[id]);
    }, { signal });
    queue.querySelector('#editor').addEventListener('submit', event => {
      event.preventDefault();
      const title = draft.value.trim();
      if (!title) return;
      rows = addRow(rows, title);
      draft.value = '';
      showRows();
    }, { signal });

    showRows();
  }).stop;
}
