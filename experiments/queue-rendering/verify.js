const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
const app = document.querySelector('#app');
const count = Number(new URLSearchParams(location.search).get('rows') ?? 250);

function assert(condition, description) {
  if (!condition) throw new Error(description);
}

async function timed(action, drain) {
  const start = performance.now();
  action();
  await drain();
  return performance.now() - start;
}

export async function prepare(mountQueue, drain = () => Promise.resolve()) {
  assert([250, 5000].includes(count), 'Use 250 or 5000 rows.');
  let panel;
  const mountMs = await timed(() => { panel = mountQueue(app, count); }, drain);
  const readyMs = performance.now() - window.fixtureStart;
  await frame();
  await frame();

  const row = id => app.querySelector(`li[data-id="${id}"]`);
  const visible = () => app.querySelectorAll('li:not([hidden])').length;
  assert(visible() === count, 'The queue mounted with the wrong count.');
  const startup = { mountMs, readyMs, frameMs: performance.now() - window.fixtureStart };

  return {
    startup,
    async measure() {
      const draft = app.querySelector('#draft');
      const filter = app.querySelector('#filter');
      const first = row(0);
      const filteredRow = row(1);
      const status = first.querySelector('button');
      const filtersMs = [];
      const updatesMs = [];

      draft.focus();
      draft.form.requestSubmit();
      await drain();
      assert(!row(count), 'Empty form bypassed native validation.');
      draft.value = 'Campaign draft';
      for (let round = 0; round < 6; round++) {
        const narrowing = round % 2 === 0;
        filtersMs.push(await timed(() => {
          filter.value = narrowing ? 'Studio' : '';
          filter.dispatchEvent(new Event('input', { bubbles: true }));
        }, drain));
        const expected = narrowing ? count / 10 : count;
        assert(visible() === expected && app.querySelector('output').value === String(expected), 'Wrong filtered rows or count.');
        assert(narrowing ? !row(1) || row(1).hidden : row(1) === filteredRow, 'Filtering lost row identity.');
      }

      for (let round = 0; round < 30; round++) {
        const done = round % 2 === 0;
        updatesMs.push(await timed(() => status.click(), drain));
        assert(status.getAttribute('aria-pressed') === String(done), 'Toggle did not update accessible state.');
        assert(status.textContent === (done ? 'Done' : 'Ready'), 'Toggle did not update visible state.');
      }

      assert(document.activeElement === draft && draft.value === 'Campaign draft' && row(0) === first, 'Draft, focus, or visible row identity changed.');
      const addMs = await timed(() => draft.form.requestSubmit(), drain);
      assert(row(count)?.querySelector('span').textContent === 'Campaign draft' && draft.value === '', 'Submitting did not add the draft.');
      assert(visible() === count + 1, 'Submitting changed the wrong number of rows.');
      return { filtersMs, updatesMs, addMs };
    },
    async dispose() {
      const disposeMs = await timed(panel.stop, drain);
      assert(!app.firstChild && !panel.root.querySelector('li:not([hidden])')?.isConnected, 'The view remained connected after disposal.');
      const form = panel.root.querySelector('form');
      const event = new Event('submit', { bubbles: true, cancelable: true });
      assert(form.dispatchEvent(event), 'The disposed view still intercepted submits.');
      panel = null;
      return disposeMs;
    },
  };
}
