import { bindForm, createStore, keyedList, mountView } from './legacy/index.js';

const host = document.querySelector('#component-demo');
if (host) workbench(host);

function workbench(host) {
  const template = document.createElement('template');
  template.innerHTML = `
    <div class="queue">
      <form aria-label="Add a task">
        <label>Task name <input name="title" required maxlength="80" autocomplete="off"></label>
        <button type="submit">Add task</button>
      </form>
      <output data-form-status role="status"></output>
      <label>Show tasks
        <select data-filter>
          <option value="all">All</option>
          <option value="active">Active</option>
          <option value="complete">Completed</option>
        </select>
      </label>
      <ol aria-label="Workbench tasks"></ol>
      <output data-task-count role="status"></output>
    </div>`;

  const rowTemplate = document.createElement('template');
  rowTemplate.innerHTML = '<li><span></span><label><input type="checkbox"> Complete</label></li>';

  const store = createStore({ filter: 'all', tasks: [
    { id: '1', title: 'Draft the component guide', complete: true },
    { id: '2', title: 'Review the interaction', complete: false },
    { id: '3', title: 'Share the workbench', complete: false },
  ] });
  let nextId = 4;

  const toggle = document.createElement('button');
  toggle.type = 'button';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const content = document.createElement('div');
  host.append(toggle, status, content);

  function open() {
    const view = mountView(content, template, ({ find, listen, cleanup }) => {
      const form = find('form');
      const field = find('input[name="title"]');
      const feedback = find('[data-form-status]');
      const filter = find('[data-filter]');
      const list = find('ol');
      const count = find('[data-task-count]');

      function patch(row, task) {
        const title = row.querySelector('span');
        if (title.textContent !== task.title) title.textContent = task.title;
        const check = row.querySelector('input');
        check.checked = task.complete;
        check.setAttribute('aria-label', `Mark ${task.title} ${task.complete ? 'active' : 'complete'}`);
      }

      const rows = keyedList(list, {
        key: task => task.id,
        create(task) {
          const row = rowTemplate.content.firstElementChild.cloneNode(true);
          row.querySelector('input').dataset.taskId = task.id;
          patch(row, task);
          return row;
        },
        patch,
      });

      cleanup(() => rows.clear());
      cleanup(store.subscribe(({ filter: currentFilter, tasks }) => {
        filter.value = currentFilter;
        const visible = currentFilter === 'all' ? tasks :
          tasks.filter(task => task.complete === (currentFilter === 'complete'));
        rows.render(visible, tasks);
        count.textContent = `${visible.length} of ${tasks.length} tasks shown`;
      }, { immediate: true }));

      listen(filter, 'change', () => {
        store.set(current => ({ ...current, filter: filter.value }));
      });
      listen(list, 'change', event => {
        const { taskId } = event.target.dataset;
        if (!taskId) return;
        store.set(current => ({ ...current, tasks: current.tasks.map(task => task.id === taskId
          ? { ...task, complete: event.target.checked } : task) }));
      });

      const binding = bindForm(form, {
        read(data) {
          const title = data.get('title').trim();
          if (!title) throw new Error('Enter a task name.');
          return title;
        },
        submit(title) {
          const task = { id: String(nextId++), title, complete: false };
          store.set(current => ({
            filter: current.filter === 'complete' ? 'all' : current.filter,
            tasks: [...current.tasks, task],
          }));
          return title;
        },
        report(result) {
          if (result.status === 'success') {
            if (field.value.trim() === result.value) field.value = '';
            feedback.textContent = `Added ${result.value}.`;
          } else if (result.status === 'error') {
            feedback.textContent = result.error.message;
          } else {
            feedback.textContent = 'Adding task…';
          }
        },
      });
      cleanup(() => binding.dispose());
    });
    toggle.textContent = 'Unmount example';
    status.textContent = 'View mounted. Task data is kept in the store.';
    return view;
  }

  let view = open();
  toggle.addEventListener('click', () => {
    if (view) {
      view.dispose();
      view = undefined;
      toggle.textContent = 'Remount example';
      status.textContent = 'View unmounted. Its listeners and row cache were released.';
    } else {
      view = open();
    }
  });
}
