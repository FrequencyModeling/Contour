# slice

`import { slice } from 'contour/slice'`

For lists too long to keep in the DOM, such as a 600,000-block document or a long log. `list()` keeps a node for every row it has drawn. `slice()` keeps only the rows you give it, with spacers above and below so the scrollbar stands for the whole list.

```js
const rows = slice(scroller, {
  into: column,                                 // optional: rows under a header inside the scroller
  key: block => block.id,
  create: () => document.createElement('article'),
  patch: (node, block) => { node.textContent = block.text },
  estimate: block => 24 + block.bytes / 4,
  equal: (a, b) => a.text === b.text,           // optional: skip redrawing unchanged rows
  more: (edge, at) => fetchAround(edge, at),    // answer with rows.show(items, first, total)
  signal,
})
rows.show(items, first, total)
```

**Fetching.** `more(edge, at)` fires when the viewport comes within one screen of either end (`edge` is `before` or `after`), or after a scrollbar drag into a spacer (`at` is an estimated row index; the slice puts that row at the top). Each edge is asked once until it moves, so a non-moving answer cannot loop. After a failed or cancelled fetch, call `retry()`; the slice does not throttle.

**Reading position.** `show()` and `update()` keep the first visible row in place.
- While scrolling, rows entering or leaving above change the space above by exactly their height, so the scroll position is not rewritten (this keeps momentum scrolling intact).
- At rest, the space above is corrected once to match the average measured row height.
- The position is rewritten only when the space above runs out or exceeds the height limit, when rows are inserted above the view, and after a jump or a `keep: false` show.
- A jump overtaken by another navigation is dropped.
- Rows that change height (an image loads) keep the position too. Browser scroll anchoring is off on the slice's elements.
- Use `anchor()` and `restore()` around any other change.

**Rows.** Rows that stay in the slice are never moved, so selection and focus survive. `patch` runs only when the item object changed, or when `equal` says it draws differently.

**Limits.** Spacers come from the average row height and are scaled down above 8,000,000 px, so a million rows fit; the scrollbar is then proportional, not exact. The scroller must be the element that scrolls (`overflow: auto`, fixed height). `slice` appends three `div`s to it or to `into`, so rows are block elements, not table rows. `visible()` returns the keys on screen.

**Tests.** `npm run test:slice` runs `slice/test.html` in headless Chrome. Any browser that awaits `window.sliceTest()` can run it.

First user: Gloss, reading 1–100 MB documents and their outlines.
