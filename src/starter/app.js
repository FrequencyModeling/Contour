import { form, list, state, view } from './runtime.js';

const tasks = state([]);
view(document.querySelector('#app'), document.querySelector('#intake'), (root, signal) => {
  const find = selector => root.querySelector(selector);
  const render = list(find('ul'), task => task.id, () => document.createElement('li'),
    (row, task) => { row.textContent = task.title; });

  tasks.watch(items => {
    render(items);
    find('output').textContent = `${items.length} ${items.length === 1 ? 'task' : 'tasks'}`;
  }, signal);

  form(find('form'), fields => {
    const title = String(fields.get('title')).trim();
    if (title) tasks.set([...tasks.get(), { id: tasks.get().length, title }]);
  }, signal);
});
