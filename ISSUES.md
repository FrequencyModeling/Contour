# Contour issues

From the framework review of 2026-12-06.

## Open

### Per-microtask delivery follow-ups

- [x] Document: focus or measure inside the listener.
- [ ] `tools/verify.js`: one page-level `error` and `unhandledrejection` listener; a check fails if either fires. Today a throwing listener passes qualification.

`flush()` was rejected: not vanilla, and a function for a single use case.

### Two runtimes, different rules

- [ ] Decide

Agents write code for one runtime using the other's rules, and every fix has to be made twice.

| | Core (`src/`) | Agent runtime |
| --- | --- | --- |
| `set` | value or updater | value only; an updater is stored as the value |
| Subscribe | `subscribe(listener, { immediate })` → unsubscribe | `watch(render, signal)`; signal required |
| Listener receives | latest value and the value it last received | latest value |
| List render | `render(visibleArray, collection?)` | `render(items, visiblePredicate?)` |
| New row | `create` draws it | `create`, then `patch` |
| Template | must have exactly one root | first element used, rest dropped silently |
| Teardown order | innermost first | outermost first |

### Lists

- [ ] **Agent `list` removes nodes it does not own.** It removes every other child of its container (an empty-state message, a header). Core `keyedList` keeps them but moves rows in front of them. Fix: remove only the list's own rows, or bound the list with marker comments.
- [ ] **Hidden rows are kept without limit.** Filtered-out rows keep their nodes for as long as they are in the collection. That is why filter restore is fast, but memory grows with the collection. Needs a bound: a cap, a delayed release, or `render.release(keys)`.
- [ ] **Duplicate keys fail silently.** Two items with one key share a row that shows the last item. A `Set` of seen keys in `render` would catch it.
- [ ] **One list API (to discuss).** Converge on `render(items, visible)`: one collection, so nothing can disagree with it. Also decide whether `create` alone draws a row, and whether retention is the default.

### Agent runtime

- [ ] `view` does not reject a template with several root elements.
- [ ] A `form` submission that never settles blocks every later submit until the view stops; `send` gets the view's signal, not one per submission.
- [ ] `load`'s `run(input)` always resolves to `undefined`, so a caller cannot await the value.
- [ ] `watch()` before a pending update renders the same value twice, and setting a value and back in one task still notifies. The core store skips both.

### Descendant views

- [ ] Ownership is fixed at mount; moving a root under another view does not change its owner.
- [ ] The ancestor walk does not cross shadow roots.
- [ ] The agent runtime's size guard in `tools/verify.js` went from 26% to 28% of the core source to fit this fix, then to 50% on 2026-12-08 after the list rewrite (the runtime is at 41%). The 50% is temporary: trim the runtime, then lower the guard again.
- [ ] The starter brief does not describe descendants or the `owner` argument.

### Portability

- [ ] The benchmarks cover one fixture on one Mac.

## Done

- Views stop with the view they are mounted inside, at any depth, in both runtimes (`9590466`).
- The core store publishes once per microtask, like the agent runtime (`ca328f3`).
- A throwing listener is reported and the others still run, in both runtimes.
- The Workbench needs only a static file server.
