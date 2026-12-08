/**
 * Bind a native form to one asynchronous submission at a time. The callbacks
 * own application state and feedback. The binding leaves form values intact.
 */
export function bindForm(form, { read = data => data, submit, report = () => {} }) {
  let active;
  let previousBusy;

  function release() {
    active = undefined;
    if (previousBusy === null) form.removeAttribute('aria-busy');
    else form.setAttribute('aria-busy', previousBusy);
  }

  async function onSubmit(event) {
    if (event.target !== form || event.defaultPrevented) return;
    event.preventDefault();
    const submitter = event.submitter ?? null;
    if (active || (!form.noValidate && !submitter?.formNoValidate && !form.reportValidity())) return;

    const controller = new AbortController();
    const { signal } = controller;
    active = controller;
    previousBusy = form.getAttribute('aria-busy');
    form.setAttribute('aria-busy', 'true');

    let result;
    try {
      const fields = new FormData(form, submitter);
      const input = read(fields, submitter);
      if (signal.aborted) return;
      report({ status: 'pending' });
      if (signal.aborted) return;
      result = { status: 'success', value: await submit(input, { signal, submitter }) };
    } catch (error) {
      result = { status: 'error', error };
    } finally {
      if (active === controller) release();
    }
    if (!signal.aborted) report(result);
  }

  form.addEventListener('submit', onSubmit);
  return {
    get pending() { return active !== undefined; },
    dispose() {
      form.removeEventListener('submit', onSubmit);
      if (!active) return;
      const controller = active;
      release();
      controller.abort();
    },
  };
}
