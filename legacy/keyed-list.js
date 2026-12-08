/**
 * Owns the children of a list element. Keys are unique and stable. Supply a
 * new item object when its rendered fields change.
 */
export function keyedList(parent, { key, create, patch }) {
  const entries = new Map();

  function update(item, entry) {
    if (entry.item !== item) {
      patch(entry.element, item);
      entry.item = item;
    }
  }

  return {
    // Keep the detached nodes whose keys are still in the backing collection.
    render(visible, collection = visible) {
      const keys = visible.map(key);
      const shown = new Set(keys);
      const retained = visible === collection ? shown : new Set(collection.map(key));

      for (const [id, entry] of entries) {
        if (shown.has(id)) continue;
        if (entry.element.parentNode === parent) entry.element.remove();
        if (!retained.has(id)) entries.delete(id);
      }

      let position = parent.firstElementChild;
      visible.forEach((item, index) => {
        const id = keys[index];
        let entry = entries.get(id);
        if (entry) {
          update(item, entry);
        } else {
          entry = { element: create(item), item };
          entries.set(id, entry);
        }

        if (entry.element === position) position = position.nextElementSibling;
        else parent.insertBefore(entry.element, position);
      });
    },

    update(item) {
      const entry = entries.get(key(item));
      if (entry) update(item, entry);
    },

    clear() {
      entries.clear();
      parent.replaceChildren();
    },
  };
}
