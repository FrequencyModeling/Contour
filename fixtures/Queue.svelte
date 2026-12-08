<script>
  import { addRow, makeRows, toggleRow, visibleRows } from './model.js';

  let rows = $state.raw(makeRows());
  let query = $state('');
  const visible = $derived(visibleRows(rows, query));

  function submit(event) {
    event.preventDefault();
    const draft = event.currentTarget.querySelector('#draft');
    const title = draft.value.trim();
    if (!title) return;
    rows = addRow(rows, title);
    draft.value = '';
  }
</script>

<section class="queue">
  <label>Filter <input id="filter" type="search" oninput={event => query = event.currentTarget.value}></label>
  <form id="editor" onsubmit={submit}>
    <label>New task <input id="draft" required></label>
    <button type="submit">Add</button>
  </form>
  <output id="count" aria-live="polite">{visible.length}</output>
  <ol id="items">
    {#each visible as row (row.id)}
      <li data-id={row.id}><span>{row.title}</span><button type="button" aria-pressed={row.done}
        onclick={() => rows = toggleRow(rows, row.id)}>{row.done ? 'Done' : 'Ready'}</button></li>
    {/each}
  </ol>
</section>
