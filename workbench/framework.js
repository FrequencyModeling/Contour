import { keyedList } from './legacy/keyed-list.js';

const template = document.querySelector('#demo-row');
const filter = document.querySelector('#demo-filter');
const report = document.querySelector('#demo-report');
let items = [
  { id: 'brief', title: 'Review the campaign brief', done: false },
  { id: 'offer', title: 'Update the offer', done: false },
  { id: 'handoff', title: 'Send the team handoff', done: false },
];
let filtered = false;
let serial = 0;
let patched = 0;

function setStatus(row, item) {
  row.querySelector('.demo-state').textContent = item.done ? 'Done' : 'Ready';
}

const list = keyedList(document.querySelector('#demo-items'), {
  key: item => item.id,
  create(item) {
    const row = template.content.firstElementChild.cloneNode(true);
    row.querySelector('strong').textContent = item.title;
    row.querySelector('.demo-node').textContent = `Node ${++serial}`;
    setStatus(row, item);
    return row;
  },
  patch(row, item) {
    setStatus(row, item);
    patched++;
  },
});

const visible = () => filtered ? items.slice(0, 1) : items;
function show(action) {
  const before = serial;
  const displayed = visible();
  patched = 0;
  list.render(displayed, items);
  report.textContent = `${action}. ${displayed.length} visible, ${serial - before} nodes created, ${patched} rows patched.`;
}

filter.addEventListener('click', () => {
  filtered = !filtered;
  filter.setAttribute('aria-pressed', String(filtered));
  filter.textContent = filtered ? 'Restore all tasks' : 'Filter to first task';
  show(filtered ? 'Filtered' : 'Restored');
});
document.querySelector('#demo-reorder').addEventListener('click', () => {
  items = [...items].reverse();
  show('Reordered');
});
document.querySelector('#demo-toggle').addEventListener('click', () => {
  const changed = { ...items[0], done: !items[0].done };
  items = [changed, ...items.slice(1)];
  patched = 0;
  list.update(changed);
  report.textContent = `${changed.done ? 'Marked done' : 'Marked ready'}. 0 nodes created, ${patched} row patched.`;
});
document.querySelector('#demo-clear').addEventListener('click', () => {
  list.clear();
  show('Remounted');
});
show('Mounted');
