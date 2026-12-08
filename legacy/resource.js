import { createStore } from './state.js';

/**
 * Load values with latest-request-wins semantics. Keep the last successful
 * value through refreshes and errors. A superseded or disposed load resolves
 * to undefined, even if its loader does not stop when its signal is aborted.
 */
export function createResource(loader) {
  if (typeof loader !== 'function') throw new TypeError('A resource loader must be a function.');
  const store = createStore({ status: 'idle' });
  const subscriptions = new Set();
  let active;
  let disposed = false;
  let lastSuccess;

  function subscribe(listener, options) {
    if (disposed) return () => {};
    const unsubscribe = store.subscribe(listener, options);
    // An immediate subscriber can dispose the resource before subscribe returns.
    if (disposed) {
      unsubscribe();
    } else {
      subscriptions.add(unsubscribe);
    }
    return () => {
      if (subscriptions.delete(unsubscribe)) unsubscribe();
    };
  }

  async function settle(input, signal) {
    try {
      return { status: 'success', data: await loader(input, { signal }) };
    } catch (error) {
      return { status: 'error', error };
    }
  }

  async function load(input) {
    if (disposed) return;
    const controller = new AbortController();
    let release;
    const cancelled = new Promise(resolve => { release = resolve; });
    const request = {
      cancel() {
        release();
        controller.abort();
      },
    };

    const previous = active;
    active = request;
    try {
      previous?.cancel();
      if (active !== request) return;
      store.set({ status: 'loading', ...lastSuccess });
      if (active !== request) return;

      const outcome = await Promise.race([settle(input, controller.signal), cancelled]);
      if (active !== request) return;
      active = undefined;
      if (outcome.status === 'success') lastSuccess = { data: outcome.data };
      const snapshot = { ...lastSuccess, ...outcome };
      store.set(snapshot);
      return snapshot;
    } finally {
      if (active === request) {
        active = undefined;
        request.cancel();
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const unsubscribe of subscriptions) unsubscribe();
    subscriptions.clear();
    const request = active;
    active = undefined;
    request?.cancel();
  }

  return { get: store.get, subscribe, load, dispose };
}
