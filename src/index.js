const owners = new WeakMap();

export function view(host, template, setup, owner) {
  const root = template.content.firstElementChild.cloneNode(true);
  const scope = new AbortController();
  for (let node = host; !owner && node; node = node.parentNode) owner = owners.get(node);
  const signal = owner ? AbortSignal.any([owner, scope.signal]) : scope.signal;
  function stop() {
    scope.abort();
    root.remove();
  }
  if (signal.aborted) return { root, stop };
  owners.set(root, signal);
  host.append(root);
  try {
    const cleanup = setup(root, signal);
    if (typeof cleanup === 'function') signal.addEventListener('abort', cleanup);
  } catch (error) {
    stop();
    throw error;
  }
  signal.addEventListener('abort', () => root.remove());
  return { root, stop };
}

export function state(value) {
  const events = new EventTarget();
  let pending = false;
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      if (pending) return;
      pending = true;
      queueMicrotask(() => {
        pending = false;
        events.dispatchEvent(new CustomEvent('change', { detail: value }));
      });
    },
    watch(render, signal) {
      if (signal.aborted) return;
      events.addEventListener('change', event => render(event.detail), { signal });
      render(value);
    },
  };
}

export function form(element, send, signal) {
  let pending = false;
  element.addEventListener('submit', async event => {
    if (event.target !== element || event.defaultPrevented) return;
    event.preventDefault();
    if (pending) return;
    pending = true;
    try {
      await send(new FormData(element, event.submitter), signal);
    } catch (error) {
      if (!signal.aborted) reportError(error);
    } finally {
      pending = false;
    }
  }, { signal });
}

export function list(parent, key, create, patch) {
  const rows = new Map();
  let standing;

  function patchItem(row, item) {
    if (!row || row.item === item) return;
    patch(row.node, item);
    row.item = item;
  }

  function render(items, visible) {
    const known = new Set();
    const next = [];
    for (const item of items) {
      const id = key(item);
      known.add(id);
      if (visible && !visible(item)) continue;
      let row = rows.get(id);
      if (!row) {
        const scope = new AbortController();
        let owner;
        for (let node = parent; !owner && node; node = node.parentNode) owner = owners.get(node);
        row = { scope, node: create(item, owner ? AbortSignal.any([owner, scope.signal]) : scope.signal) };
        rows.set(id, row);
      }
      patchItem(row, item);
      next.push(row);
    }
    // The first render places the whole manifest: the list owns its container.
    if (!standing) {
      parent.replaceChildren(...next.map(row => row.node));
      standing = next;
      return;
    }
    // Rows that stand at the same place from either end cannot move: the schedule is the stretch between them.
    let start = 0;
    let end = next.length;
    let was = standing.length;
    while (start < end && start < was && next[start] === standing[start]) start++;
    while (end > start && was > start && next[end - 1] === standing[was - 1]) end--, was--;
    const before = standing.slice(start, was);
    const after = next.slice(start, end);
    const place = new Map(before.map((row, i) => [row, i]));
    const stays = longest(after.map(row => place.get(row) ?? -1));
    const shown = new Set(after);
    for (const row of before) if (!shown.has(row)) row.node.remove();
    for (const [id, row] of rows) if (!known.has(id)) {
      row.scope.abort();
      rows.delete(id);
    }
    for (let i = after.length - 1, anchor = next[end]?.node ?? null; i >= 0; anchor = after[i--].node) {
      if (!stays.has(i)) parent.insertBefore(after[i].node, anchor);
    }
    standing = next;
  }

  render.update = item => patchItem(rows.get(key(item)), item);
  return render;
}

function longest(order) {
  const tails = [];
  const back = [];
  order.forEach((at, i) => {
    if (at < 0) return;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (order[tails[middle]] < at) low = middle + 1;
      else high = middle;
    }
    back[i] = low ? tails[low - 1] : -1;
    tails[low] = i;
  });
  const stays = new Set();
  for (let i = tails.at(-1) ?? -1; i >= 0; i = back[i]) stays.add(i);
  return stays;
}

export function load(fetchValue, render, scope) {
  let current;
  let data;
  scope.addEventListener('abort', () => current?.abort(), { once: true });
  return async input => {
    if (scope.aborted) return;
    const previous = current;
    const { signal } = current = new AbortController();
    previous?.abort();
    if (signal.aborted) return;
    render({ status: 'loading', data });
    if (signal.aborted) return;
    const cancelled = new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    let value;
    try {
      value = await Promise.race([cancelled, fetchValue(input, signal)]);
    } catch (error) {
      if (!signal.aborted) render({ status: 'error', error, data });
      return;
    }
    if (!signal.aborted) render({ status: 'success', data: data = value });
  };
}
