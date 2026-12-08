import { form, list, load, state, view } from './index.js';

export function mountQueue(host, template) {
  const queue = state([
    { id: 1, title: 'Review the cover proof', done: false },
    { id: 2, title: 'Archive the old brief', done: true },
  ]);
  let nextId = 3;

  return view(host, template, (root, signal) => {
    const find = selector => root.querySelector(selector);
    const onlyOpen = find('[name=open]');
    const editor = find('form');
    const items = find('ul');
    const output = find('output');
    const modal = find('dialog');
    const title = find('[data-task-detail]');
    const details = load(async id => queue.get().find(task => task.id === id), result => {
      if (result.status === 'loading') title.textContent = 'Loading…';
      if (result.status === 'success') title.textContent = result.data?.title ?? 'Task unavailable';
    }, signal);

    const rows = list(items, task => task.id, task => {
      const row = find('template').content.firstElementChild.cloneNode(true);
      row.dataset.task = task.id;
      return row;
    }, (row, task) => {
      const toggle = row.querySelector('[data-toggle]');
      toggle.textContent = task.title;
      toggle.setAttribute('aria-pressed', String(task.done));
    });

    function render() {
      rows(queue.get(), task => !onlyOpen.checked || !task.done);
    }

    queue.watch(tasks => {
      output.textContent = `${tasks.filter(task => !task.done).length} open tasks`;
    }, signal);
    render();
    onlyOpen.addEventListener('change', render, { signal });
    items.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      const id = Number(button.closest('li').dataset.task);
      if (button.matches('[data-details]')) {
        button.focus({ preventScroll: true });
        modal.showModal();
        void details(id);
        return;
      }
      const tasks = queue.get();
      const task = tasks.find(item => item.id === id);
      const changed = { ...task, done: !task.done };
      queue.set(tasks.map(item => item === task ? changed : item));
      if (onlyOpen.checked) render();
      else rows.update(changed);
    }, { signal });

    form(editor, fields => {
      const title = fields.get('task').trim();
      if (!title) return;
      queue.set([...queue.get(), { id: nextId++, title, done: false }]);
      render();
      editor.reset();
    }, signal);
  });
}

mountQueue(document.getElementById('agent-runtime-demo'), document.getElementById('agent-runtime-queue'));
