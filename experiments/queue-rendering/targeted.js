import { list } from '../../src/index.js';
import { cloneRow, matches, mount, patchRow } from './queue.js';

export const mountQueue = (host, count) => mount(host, count, parent => {
  const render = list(parent, row => row.id, cloneRow, patchRow);
  return (rows, query, changed) => {
    if (changed === undefined) render(rows, row => matches(row, query));
    else render.update(rows[changed]);
  };
});
