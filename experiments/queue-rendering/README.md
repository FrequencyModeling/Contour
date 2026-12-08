# Contour queue rendering

The fixture shares its layout, CSS, data, native form, action listeners,
and view lifetime across three renderers.

- **Reconcile** uses the agent runtime's keyed list for every action.
  It detaches filtered rows and caches them by key.
- **Targeted update** uses the same list for filter and collection changes.
  It calls `render.update(item)` for a status change that preserves row
  membership and order. This measures a single-row update with the same
  filter policy as Reconcile.
- **Direct** keeps filtered rows mounted with `hidden` and patches the
  affected button directly. It assumes an append-only queue with stable
  order and contiguous IDs.

Each run checks validation, filtering, toggling, task creation, draft and
focus retention, row identity, and form listener cleanup on unmount.

## Reproduce

From the repository root, run:

```sh
npm ci --ignore-scripts
npm run build
npm run bench:queue -- 5 WebKit Chrome
npm run qualify
```

The benchmark uses Contour's macOS WebKit probe and Chrome DevTools
Protocol driver. Browser runs are fresh and their order rotates. Shipped
JavaScript excludes the shared HTML, CSS, and test driver. Mount and
interaction timings end after the relevant DOM updates. Chrome's heap
delta uses a blank fixture as the baseline and forces collection before
both reads. It describes JavaScript heap memory. WebKit process memory,
GPU memory, visual fidelity, and sustained scrolling are outside the
scope of these runs.

To inspect the fixture, run `npm start` and open the
[queue rendering comparison](http://127.0.0.1:4317/#queue-rendering).
The Workbench reads the latest [benchmark receipt](measurements.json)
published by the build.

## Results

Run of 2026-12-02 ([receipt](measurements.json)). All 60 workflow runs
passed. Medians for the 5,000-task queue:

| Metric | Reconcile | Targeted update | Direct |
|---|---:|---:|---:|
| Shipped JavaScript, gzip | 1052 B | 1074 B | 919 B |
| WebKit mount | 15 ms | 13 ms | 13 ms |
| Chrome interaction CPU | 108.4 ms | 97.0 ms | 25.0 ms |
| Chrome JS heap above blank | 1.06 MiB | 1.06 MiB | 0.75 MiB |

The targeted update isolates the single-row patch with the same filter
policy as Reconcile. Direct also changes how filtered rows are kept. Its
workflow improvement includes both changes.
