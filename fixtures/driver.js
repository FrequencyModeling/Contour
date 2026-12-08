import { rowCount } from './model.js';

const root = document.querySelector('#app');
const elapsed = start => performance.now() - start;
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));

function waitFor(predicate) {
  if (predicate()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const observer = new MutationObserver(() => {
      if (!predicate()) return;
      clearTimeout(timeout);
      observer.disconnect();
      resolve();
    });
    const timeout = setTimeout(() => {
      observer.disconnect();
      reject(new Error('Queue did not reach the expected state.'));
    }, 3000);
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}

async function timed(action, expected) {
  const start = performance.now();
  action();
  await waitFor(expected);
  return elapsed(start);
}

export async function prepare(mount) {
  const mounted = performance.now();
  const dispose = mount(root);
  await waitFor(() => root.querySelectorAll('li[data-id]').length === rowCount);
  const mountMs = elapsed(mounted);
  const readyMs = elapsed(window.fixtureStart);
  await frame();
  await frame();
  const frameMs = elapsed(window.fixtureStart);

  return {
    startup: { mountMs, readyMs, frameMs },
    async measure() {
      const filter = root.querySelector('#filter');
      const draft = root.querySelector('#draft');
      const firstRow = root.querySelector('li[data-id="0"]');
      const status = firstRow.querySelector('button');
      const filtersMs = [];
      const updatesMs = [];

      draft.focus();
      draft.value = 'Campaign draft';
      for (let round = 0; round < 6; round++) {
        const narrowing = round % 2 === 0;
        filtersMs.push(await timed(() => {
          filter.value = narrowing ? 'Studio' : '';
          filter.dispatchEvent(new Event('input', { bubbles: true }));
        }, () => root.querySelector('#count').textContent === String(narrowing ? rowCount / 10 : rowCount)));
      }
      for (let round = 0; round < 30; round++) {
        updatesMs.push(await timed(() => status.click(),
          () => status.getAttribute('aria-pressed') === String(round % 2 === 0)));
      }

      if (document.activeElement !== draft || draft.value !== 'Campaign draft' ||
          root.querySelector('li[data-id="0"]') !== firstRow) {
        throw new Error('The queue lost editor state, focus, or row identity.');
      }
      const addMs = await timed(() => draft.form.requestSubmit(), () => {
        const item = root.querySelector(`li[data-id="${rowCount}"] span`);
        return item?.textContent === 'Campaign draft' && draft.value === '';
      });
      return { filtersMs, updatesMs, addMs };
    },
    async dispose() {
      return timed(dispose, () => root.childElementCount === 0);
    },
  };
}
