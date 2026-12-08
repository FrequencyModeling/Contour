const views = new WeakMap();

/**
 * Clone an element, or the single root of an HTML template, into a container.
 * The optional setup function runs after attachment. Only the cloned root and
 * resources registered through its setup context are released on disposal.
 * A view mounted inside another view's root is disposed with it, at any depth.
 */
export function mountView(parent, template, setup) {
  const isTemplate = template.localName === 'template' && template.content;
  const source = isTemplate ? template.content.firstElementChild : template;
  if (source?.nodeType !== 1 || (isTemplate && (
    template.content.childElementCount !== 1 ||
    [...template.content.childNodes].some(node => node.nodeType === 3 && node.textContent.trim())
  ))) {
    throw new TypeError('A Contour view needs one root element.');
  }

  const root = source.cloneNode(true);
  const resources = new Set();
  let disposed = false;
  let release;
  let owner;
  for (let node = parent; !owner && node; node = node.parentNode) owner = views.get(node);

  function cleanup(callback) {
    if (typeof callback !== 'function') throw new TypeError('A view cleanup must be a function.');
    if (disposed) {
      callback();
      return () => {};
    }
    const resource = () => callback();
    resources.add(resource);
    return () => resources.delete(resource);
  }

  function listen(target, type, handler, options) {
    if (typeof handler !== 'function' && typeof handler?.handleEvent !== 'function') {
      throw new TypeError('A view listener must be a function or event listener object.');
    }
    const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
    const scoped = typeof handler === 'function'
      ? function (event) { return handler.call(this, event); }
      : event => handler.handleEvent(event);
    target.addEventListener(type, scoped, options);
    const remove = () => target.removeEventListener(type, scoped, capture);
    const unregister = cleanup(remove);
    return () => {
      if (unregister()) remove();
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    release?.();
    const failures = [];
    for (const resource of [...resources].reverse()) {
      if (!resources.delete(resource)) continue;
      try {
        resource();
      } catch (error) {
        failures.push(error);
      }
    }
    root.remove();
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) throw new AggregateError(failures, 'Contour view cleanup failed.');
  }

  views.set(root, cleanup);
  parent.append(root);
  try {
    setup?.({ root, find: selector => root.querySelector(selector), listen, cleanup });
  } catch (error) {
    try {
      dispose();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Contour view setup and cleanup failed.');
    }
    throw error;
  }
  release = owner?.(dispose);
  return { root, dispose };
}
