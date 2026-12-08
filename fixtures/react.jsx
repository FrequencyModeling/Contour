import React, { memo, useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { addRow, makeRows, toggleRow, visibleRows } from './model.js';

const QueueRow = memo(function QueueRow({ row, toggle }) {
  return <li data-id={row.id}><span>{row.title}</span><button type="button" aria-pressed={row.done}
    onClick={() => toggle(row.id)}>{row.done ? 'Done' : 'Ready'}</button></li>;
});

function Queue() {
  const [rows, setRows] = useState(makeRows);
  const [query, setQuery] = useState('');
  const visible = visibleRows(rows, query);
  const toggle = useCallback(id => setRows(current => toggleRow(current, id)), []);

  function submit(event) {
    event.preventDefault();
    const draft = event.currentTarget.querySelector('#draft');
    const title = draft.value.trim();
    if (!title) return;
    setRows(current => addRow(current, title));
    draft.value = '';
  }

  return <section className="queue">
    <label>Filter <input id="filter" type="search" onInput={event => setQuery(event.currentTarget.value)} /></label>
    <form id="editor" onSubmit={submit}>
      <label>New task <input id="draft" required /></label>
      <button type="submit">Add</button>
    </form>
    <output id="count" aria-live="polite">{visible.length}</output>
    <ol id="items">{visible.map(row => <QueueRow key={row.id} row={row} toggle={toggle} />)}</ol>
  </section>;
}

export function mount(element) {
  const root = createRoot(element);
  root.render(<Queue />);
  return () => root.unmount();
}
