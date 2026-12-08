import { list } from '../../src/index.js';
import { cloneRow, matches, mount, patchRow } from './queue.js';

export const mountQueue = (host, count) => mount(host, count, parent => {
  const render = list(parent, row => row.id, cloneRow, patchRow);
  return (rows, query) => render(rows, row => matches(row, query));
});
