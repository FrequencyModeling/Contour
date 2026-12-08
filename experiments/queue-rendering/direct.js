import { cloneRow, matches, mount, patchRow } from './queue.js';

export const mountQueue = (host, count) => mount(host, count, parent => {
  const nodes = [];
  return (rows, query, changed) => {
    if (changed !== undefined) {
      patchRow(nodes[changed], rows[changed]);
      return;
    }

    for (const row of rows) {
      let node = nodes[row.id];
      if (!node) {
        node = cloneRow(row);
        nodes[row.id] = node;
        patchRow(node, row);
        parent.append(node);
      }
      const hidden = !matches(row, query);
      if (node.hidden !== hidden) node.hidden = hidden;
    }
  };
});
