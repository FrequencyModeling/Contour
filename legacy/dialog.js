const boundDialogs = new WeakSet();

/** Own one native modal dialog and restore focus after its close event. */
export function bindDialog(dialog, { onClose } = {}) {
  if (boundDialogs.has(dialog)) throw new Error('This dialog already has a binding.');
  boundDialogs.add(dialog);
  let session;
  let disposed = false;

  function currentFocus() {
    let element = dialog.ownerDocument.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    return element;
  }

  function focus(target) {
    if (!target?.isConnected || target.ownerDocument !== dialog.ownerDocument) return false;
    const root = target.getRootNode();
    if (root.activeElement !== target) target.focus?.({ preventScroll: true });
    return root.activeElement === target;
  }

  function restore({ trigger, previous }) {
    if (!focus(trigger) && previous !== trigger) focus(previous);
  }

  function closed() {
    if (!session || dialog.open) return;
    const current = session;
    const value = dialog.returnValue;
    session = undefined;
    restore(current);
    if (!disposed) onClose?.(value);
  }

  dialog.addEventListener('close', closed);
  return {
    get opened() { return Boolean(session && dialog.open); },

    open(trigger) {
      // The native close event is queued. Settle it before starting a new session.
      if (disposed || session || dialog.open) return false;
      session = { trigger, previous: currentFocus() };
      dialog.returnValue = '';
      try {
        dialog.showModal();
      } catch (error) {
        session = undefined;
        throw error;
      }
      return true;
    },

    close(value) {
      if (!session || !dialog.open) return false;
      if (value === undefined) dialog.close();
      else dialog.close(value);
      return true;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      dialog.removeEventListener('close', closed);
      boundDialogs.delete(dialog);
      if (!session) return;
      const current = session;
      session = undefined;
      if (dialog.open) dialog.close();
      restore(current);
    },
  };
}
