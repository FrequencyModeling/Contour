<div align="center">

<pre>
   ______            __
  / ____/___  ____  / /_____  __  _______
 / /   / __ \/ __ \/ __/ __ \/ / / / ___/
/ /___/ /_/ / / / / /_/ /_/ / /_/ / /
\____/\____/_/ /_/\__/\____/\__,_/_/
  ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~
</pre>

**Five verbs. One file. 1.8 KB.**
The DOM you already know, with one lifetime per view.

</div>

# Contour

A browser-native UI runtime in one file, [src/index.js](src/index.js): five verbs, no dependencies, no build step,
1.8 KB gzip. Views are written against the DOM you already know (templates, `querySelector`, native forms and
dialogs). Each view has one `AbortSignal`. Pass it to every listener, form, watch and request, and all of them end
with the view.

```js
import { view, state, form, list, load } from 'contour';

const count = state(0);
view(host, template, (root, signal) => {
  const output = root.querySelector('output');
  count.watch(value => { output.textContent = value; }, signal);
  root.querySelector('button').addEventListener('click', () => count.set(count.get() + 1), { signal });
});
```

On the same 250-task queue in Chrome, Contour puts **64× less framework code in the bundle than React**. The whole
bundle, app included, is **20× smaller**. The queue mounts **4.3× faster**, is usable **3.4× sooner** and filters
**6.2× faster**. [The benchmark](#benchmarks) shows the numbers, the method and how to reproduce them.

<p align="center"><img src="media/benchmarks.svg" width="760" alt="JavaScript shipped, gzip: Contour 2,266 B, Svelte 13,878 B, React 46,347 B. Usable DOM in Chrome: Contour 2.75 ms, Svelte 5.10 ms, React 9.35 ms."></p>

## Why

- **One lifetime per view.** A view owns an `AbortSignal`. Listeners, watches, form submissions, requests and
  child views all hang off it, and stopping the view ends all of them. Nothing outlives the view by accident.
- **The DOM is the model of the page.** There is no virtual DOM and no compiler. State changes render once per
  microtask, into the nodes you point at.
- **Lists keep identity.** A keyed list moves only the rows that are out of order. A row that stays in place keeps
  its focus and its draft text.
- **Native first.** Forms use native validation, dialogs use `showModal()`, and async work uses `AbortSignal`.

## Install

Contour is one ES module. Copy [src/index.js](src/index.js) into your app, or add the repository as a dependency:

```sh
npm install github:FrequencyModeling/Contour
```

Then `import { view, state, form, list, load } from 'contour'`. Node 22.12 or later is needed for the tools in
this repository. The runtime itself needs only a current browser.

## API

| Verb | Contract |
| --- | --- |
| `view(host, template, setup, owner)` | Clones the template's first element into `host` and calls `setup(root, signal)`. Setup may return a cleanup function, called once at stop. The view stops with the view around `host`, at any depth, or with `owner` for a view mounted elsewhere (a dialog on `body`). Mounted inside a stopped view, it never starts. Returns `{ root, stop }`. |
| `state(value)` | `get()` is current immediately. `set(next)` takes a value, not an updater. `watch(render, signal)` renders now, then once per microtask with the latest value. Focus or measure inside `render`. Keep snapshots immutable. |
| `form(element, send, signal)` | Native validation runs first. `send(FormData, signal)` runs one at a time. The app owns pending UI and error messages. |
| `list(parent, key, create, patch)` | Returns `render(items, visible)`, where `visible` is a predicate. A new row gets `create(item, signal)`, then `patch`; its signal aborts when its key leaves the items. Give the list its own container: the first render places every row and removes other children. After that the list moves only what is out of order, from its own record of the rows, without reading the page; a row that stays in place keeps its focus. Hidden rows keep their nodes. `render.update(item)` patches one cached row. |
| `load(fetchValue, render, signal)` | Returns `run(input)`, which calls `fetchValue(input, requestSignal)`; `render` receives `{ status, data, error }` with `status` `loading`, `error` or `success`. The newest request wins. Loading and error states carry the last data. A superseded or stopped request is aborted and its `run` returns. |

For dialogs, use `showModal()` and a `method="dialog"` form. Focus the trigger first, so the browser restores focus
to it.

Some mistakes are valid input and fail silently: a function passed to `set` is stored as the value, and focus moved
right after `set` runs before the render.

### Extensions

- [slice/](slice/README.md) (`contour/slice`) renders lists too long to keep in the DOM, keeping only the rows in
  view.
- [legacy/](legacy/) (`contour/core`) is the earlier, larger core: `mountView`, `createStore`, `bindForm`,
  `keyedList`, `createResource` and `bindDialog`. It is kept for existing code, and new code should use the runtime.

## Benchmarks

Every implementation renders the same queue: 250 tasks with a filter, a status toggle on each row, and a native form
that adds a task. Layout, CSS, data, the form and the test driver are shared, and only the UI code differs
([fixtures/](fixtures/)). Each run also fails if an implementation loses the draft text, the editor's focus or a
row's identity, so a faster result cannot come from skipping work.

Measured on 2026-12-08:
- **Machine:** an Apple M4 MacBook Pro (Mac16,1), macOS 15.7.5.
- **Browsers:** Chrome 158.0.8127.108 driven over the DevTools Protocol, and Safari's WebKit 20621.3.11.11.3 through a
  `WKWebView` probe ([tools/webkit.swift](tools/webkit.swift)).
- **Compared with:** React 18.3.1 with React DOM, and Svelte 5.57.2, built by Vite 8.3.4.
- **Runs:** 12 fresh browser runs for each implementation and browser. The order rotates and reverses each round.
  Every figure is the median.

The full receipt, including every sample, is [records/measurements.json](records/measurements.json).

### What ships

The first row is the framework alone: the framework code that ends up in the bundle after tree-shaking, before
minification. The other rows are the whole fixture bundle: the framework, the UI code and entry, the shared model
and the shared driver. Multipliers are against Contour.

| | Contour | React | Svelte |
| --- | ---: | ---: | ---: |
| Framework code in the bundle | **3,128 B** | 200,408 B (64×) | 119,748 B (38×) |
| Whole bundle, raw | **4,966 B** | 143,377 B (29×) | 35,354 B (7.1×) |
| Whole bundle, gzip | **2,266 B** | 46,347 B (20×) | 13,878 B (6.1×) |
| Whole bundle, brotli | **1,965 B** | 40,398 B (21×) | 12,582 B (6.4×) |

The whole-bundle multipliers understate the difference between the frameworks. Every bundle carries the same
queue app, model and driver, about 5.5 kB of source, and that is most of Contour's bundle.

### Contour itself

The agent runtime is the package root, `contour`: everything the five verbs need is in one file. Every row is measured
the same way. "Source" is the files as written. "Minified" is a production build with the same settings for
every row (Vite, `minify: 'oxc'`, target Safari 18).

| | Source | Source, gzip | Minified | Minified, gzip | Minified, brotli |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Agent runtime** (`contour`, [src/index.js](src/index.js)) | **5,295 B** | **1,845 B** | **2,533 B** | **1,246 B** | **1,118 B** |
| Earlier core (`contour/core`, [legacy/](legacy/)) | 13,001 B | 3,981 B | 5,198 B | 2,233 B | 1,984 B |
| Long-list extension (`contour/slice`, [slice/index.js](slice/index.js)) | 11,609 B | 3,669 B | 4,807 B | 1,949 B | 1,750 B |

The runtime is 41% of the earlier core's source and half its minified size. It ships as written, without a minifier:
`npm run build` records its size and hash in `dist/runtime.json`, and `npm run qualify` checks the shipped file byte for
byte against that record.

### Chrome

| Median | Contour | React | Svelte |
| --- | ---: | ---: | ---: |
| Usable DOM, from page start | **2.75 ms** | 9.35 ms (3.4×) | 5.10 ms (1.9×) |
| Mount (250 rows in the DOM) | **1.10 ms** | 4.70 ms (4.3×) | 2.90 ms (2.6×) |
| Second painted frame, from page start | **13.05 ms** | 28.75 ms (2.2×) | 15.05 ms (1.2×) |
| Filter 250 rows → 25 and back | **0.15 ms** | 0.92 ms (6.2×) | 0.77 ms (5.2×) |
| Toggle one row's status | **0.00 ms** | 0.10 ms | 0.00 ms |
| Add a task through the form | **1.80 ms** | 1.95 ms (1.1×) | 1.80 ms (1.0×) |
| Unmount | **0.30 ms** | 0.60 ms (2.0×) | 0.40 ms (1.3×) |
| Main-thread CPU for all interactions | **4.58 ms** | 11.77 ms (2.6×) | 9.16 ms (2.0×) |
| JS heap added over a blank page | **457 KB** | 1,117 KB (2.4×) | 834 KB (1.8×) |

The multipliers are largest where the framework does the work (mount, filter) and near 1× where the browser does
it: adding a task is mostly layout and paint, which cost the same in all three. Main-thread CPU counts that shared
browser work and the test driver too, so it understates the framework's share. A single toggle is below Chrome's
0.1 ms timer resolution.

### WebKit

WebKit gives page scripts a clock rounded to whole milliseconds, so small differences there disappear.

| Median | Contour | React | Svelte |
| --- | ---: | ---: | ---: |
| Usable DOM, from page start | **6.5 ms** | 14.0 ms | 10.0 ms |
| Mount (250 rows in the DOM) | **1.0 ms** | 6.0 ms | 4.0 ms |
| Second painted frame, from page start | **28.0 ms** | 30.5 ms | 29.0 ms |
| Filter 250 rows → 25 and back | **0.0 ms** | 1.0 ms | 1.0 ms |
| Add a task through the form | **3.0 ms** | 3.5 ms | 3.0 ms |
| Unmount | 1.0 ms | 1.0 ms | **0.0 ms** |

### Reproduce

```sh
npm ci --ignore-scripts
npm run build
npm run bench -- 12            # WebKit and Chrome; writes records/measurements.json
npm run bench -- 12 Chrome     # one browser
npm run bench:queue -- 5       # the queue rendering experiment (experiments/queue-rendering)
```

The WebKit probe needs macOS with `swiftc`. Chrome must be installed.

## This repository

| | |
| --- | --- |
| `npm run qualify` | Builds, then checks every primitive in headless Chrome. It also checks that the runtime stays smaller and faster than React and Svelte on the queue. Writes `records/verification.json`. |
| `npm start` | Serves the Workbench at http://127.0.0.1:4317: live examples, the API, the capability comparison and the benchmark tables. The source viewer is at `/viewer/`. |
| `npm run agent:starter -- ../your-app` | Writes a starter app (a brief, `index.html`, `app.js` and `runtime.js`) that any static server can serve. |
| `npm run test:slice` | Runs the slice extension's checks in Chrome. |

- [src/](src/): the runtime and the starter.
- [slice/](slice/): the long-list extension.
- [legacy/](legacy/): the earlier core.
- [fixtures/](fixtures/): the benchmark queue in Contour, React and Svelte.
- [experiments/queue-rendering/](experiments/queue-rendering/): three ways to render the same queue with Contour.
- [workbench/](workbench/) and [viewer/](viewer/): the documentation site and the source viewer.
- [tools/](tools/): build, checks, benchmarks and the browser drivers.
- [records/](records/): generated receipts. The numbers live here, not in the code.

Open problems are listed in [ISSUES.md](ISSUES.md).

## License

MIT. See [LICENSE](LICENSE).
