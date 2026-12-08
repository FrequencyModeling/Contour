# Author a Contour Agent app

Use your task requirements, this brief, and the app's HTML and JavaScript as your source context. The browser loads `runtime.js` from the same folder.

For a local preview, run `python3 -m http.server 4173 --bind 127.0.0.1` from this folder and visit `http://127.0.0.1:4173/`.

- Import the needed verbs from `./runtime.js`. Use one element in each HTML template.
- `view(host, template, (root, signal) => { … })` returns `{ root, stop }`. Use `root.querySelector()` and pass `{ signal }` to DOM listeners. Setup may return a cleanup function for a timer or subscription. Contour calls it once when the view stops.
- `state(initial)` returns `get()`, `set(next)`, and `watch(render, signal)`. Reads are immediate. Watch renders now and after each batched change.
- `form(element, (fields, signal) => { … }, signal)` uses native validation and FormData. It allows one pending submission. Use text nodes or textContent for user input.
- `list(parent, key, create, patch)` returns `render(items, visible?)`. Pass stable unique keys and replace objects whose content changed.
- `load((input, signal) => value, render, scope)` returns `run(input)`. A new call cancels the old one. The render callback gets `{ status, data, error? }`.
- Use native HTML for links and dialogs. Test normal interactions, invalid forms, and any async cancellation your app relies on.
