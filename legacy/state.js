/**
 * Store a value. get() reads it immediately, and writes are published once per
 * microtask. Each listener receives the latest value and the value it last
 * received, and is skipped when the two are the same. Pass a replacement value
 * or a function of the current value to set(). A subscription returns an
 * idempotent unsubscribe function. With immediate, the listener is called at
 * once with the current value and undefined. A failing listener is reported
 * with reportError and does not stop the others.
 */
export function createStore(initial) {
  let value = initial;
  let scheduled = false;
  const subscriptions = new Set();

  function publish() {
    scheduled = false;
    // A write made by a listener schedules another pass for the listeners already called.
    for (const subscription of [...subscriptions]) {
      if (!subscriptions.has(subscription) || Object.is(subscription.seen, value)) continue;
      const previous = subscription.seen;
      subscription.seen = value;
      try {
        subscription.listener(value, previous);
      } catch (error) {
        reportError(error);
      }
    }
  }

  function set(replacement) {
    const next = typeof replacement === 'function' ? replacement(value) : replacement;
    if (Object.is(next, value)) return value;
    value = next;
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(publish);
    }
    return value;
  }

  function subscribe(listener, { immediate = false } = {}) {
    if (typeof listener !== 'function') throw new TypeError('A state subscriber must be a function.');
    const subscription = { listener, seen: value };
    subscriptions.add(subscription);
    try {
      if (immediate) listener(value, undefined);
    } catch (error) {
      subscriptions.delete(subscription);
      throw error;
    }
    return () => subscriptions.delete(subscription);
  }

  return { get: () => value, set, subscribe };
}
