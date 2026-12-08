export const rowCount = 250;
export const makeRows = () => Array.from({ length: rowCount }, (_, id) => ({
  id,
  title: `${id % 10 === 0 ? 'Studio' : 'Partner'} handoff ${id + 1}`,
  done: false,
}));

export function visibleRows(rows, query) {
  const normalized = query.trim().toLowerCase();
  return normalized ? rows.filter(row => row.title.toLowerCase().includes(normalized)) : rows;
}

export function toggleRow(rows, id) {
  return rows.map(row => row.id === id ? { ...row, done: !row.done } : row);
}

export function addRow(rows, title) {
  return [...rows, { id: rows.length, title, done: false }];
}
