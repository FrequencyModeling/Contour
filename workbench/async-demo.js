import { bindDialog, createResource, mountView } from './legacy/index.js';

const records = {
  atlas: { title: 'Atlas', delay: 500, detail: 'A field guide to the studio’s project archive.' },
  harbor: { title: 'Harbor', delay: 140, detail: 'A shared collection of references for the coastal studies.' },
};
let instanceId = 0;

export function mountAsyncDemo(host) {
  const template = document.createElement('template');
  template.innerHTML = `
    <div class="async-lab">
      <p>Example data. Atlas takes 500 ms and Harbor takes 140 ms. In the race, Atlas can finish after Harbor without replacing it.</p>
      <div class="async-actions">
        <button type="button" data-async-race>Run request race</button>
        <button type="button" data-async-atlas>Load Atlas</button>
        <button type="button" data-async-harbor>Load Harbor</button>
        <button type="button" data-async-fail>Simulate a failed load</button>
        <button type="button" data-async-retry hidden>Retry load</button>
      </div>
      <p data-async-status role="status" tabindex="-1"></p>
      <div class="async-record" data-async-record hidden>
        <strong data-async-title></strong>
        <button type="button" data-async-details>View details</button>
      </div>
      <details class="async-trace" open>
        <summary>Request history</summary>
        <ol data-async-history></ol>
      </details>
      <dialog>
        <h3 data-async-dialog-title></h3>
        <p data-async-dialog-text></p>
        <form method="dialog">
          <button type="submit" data-async-close autofocus>Close details</button>
        </form>
      </dialog>
    </div>`;

  return mountView(host, template, ({ find, listen, cleanup }) => {
    const status = find('[data-async-status]');
    const card = find('[data-async-record]');
    const title = find('[data-async-title]');
    const details = find('[data-async-details]');
    const retry = find('[data-async-retry]');
    const history = find('[data-async-history]');
    const dialog = find('dialog');
    const dialogTitle = find('[data-async-dialog-title]');
    const cancelTimers = new Set();
    let requestedKey = 'harbor';
    let raceTimer;

    dialogTitle.id = `contour-async-title-${++instanceId}`;
    dialog.setAttribute('aria-labelledby', dialogTitle.id);
    const modal = bindDialog(dialog);

    function trace(message) {
      const entry = document.createElement('li');
      entry.textContent = message;
      history.append(entry);
      while (history.childElementCount > 6) history.firstElementChild.remove();
    }

    const resource = createResource(({ key, fail, linger }, { signal }) => new Promise((resolve, reject) => {
      const record = records[key];
      trace(`${record.title} requested.`);

      function release() {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        cancelTimers.delete(cancel);
      }

      function cancel() {
        release();
        reject(new DOMException(`${record.title} cancelled`, 'AbortError'));
      }

      function onAbort() {
        trace(`${record.title} cancelled.`);
        cancel();
      }

      const timer = setTimeout(() => {
        release();
        if (fail) {
          trace(`${record.title} failed.`);
          reject(new Error(`${record.title} could not be loaded.`));
        } else {
          trace(signal.aborted ? `${record.title} returned after it was superseded.` : `${record.title} returned.`);
          resolve(record);
        }
      }, record.delay);
      cancelTimers.add(cancel);
      // The slow request in the race models a transport that ignores cancellation.
      if (!linger) {
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }
    }));

    cleanup(() => {
      clearTimeout(raceTimer);
      for (const cancel of cancelTimers) cancel();
    });
    cleanup(() => resource.dispose());
    cleanup(() => modal.dispose());

    cleanup(resource.subscribe(({ status: phase, data, error }) => {
      card.hidden = !data;
      title.textContent = data?.title ?? '';
      retry.hidden = phase !== 'error';
      const retained = data ? ` Still showing ${data.title}.` : '';
      if (phase === 'loading') status.textContent = `Loading ${records[requestedKey].title}.${retained}`;
      else if (phase === 'error') status.textContent = `${error.message}${retained}`;
      else if (phase === 'success') status.textContent = `Showing ${data.title}.`;
      else status.textContent = 'Choose a record to load.';
    }, { immediate: true }));

    function request(key, { fail = false, linger = false } = {}) {
      clearTimeout(raceTimer);
      requestedKey = key;
      // The resource publishes load failures to the subscription above.
      void resource.load({ key, fail, linger }).catch(() => {});
    }

    listen(find('[data-async-race]'), 'click', () => {
      request('atlas', { linger: true });
      raceTimer = setTimeout(() => request('harbor'), 40);
    });
    listen(find('[data-async-atlas]'), 'click', () => request('atlas'));
    listen(find('[data-async-harbor]'), 'click', () => request('harbor'));
    listen(find('[data-async-fail]'), 'click', () => request('atlas', { fail: true }));
    listen(retry, 'click', () => {
      request(requestedKey);
      status.focus();
    });
    listen(details, 'click', () => {
      const record = resource.get().data;
      if (!record) return;
      dialogTitle.textContent = record.title;
      find('[data-async-dialog-text]').textContent = record.detail;
      modal.open(details);
    });

    request('harbor');
  });
}

const host = document.querySelector('#async-demo');
if (host) mountAsyncDemo(host);
