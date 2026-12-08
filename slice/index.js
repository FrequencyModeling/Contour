// contour/slice: an optional extension for very long sequences.
// Only a slice of the rows exists in the DOM. Spacers stand for the rows
// before and after it, so the scrollbar still covers the whole sequence.
// The reading position is kept explicitly; the browser's own scroll
// anchoring is switched off on the slice's elements so the two never fight.
// While scrolling, the space above changes by exactly the height of the rows
// entering or leaving it, so an ordinary scroll does not rewrite the scroll
// position; once scrolling rests, the space is brought back in proportion.
// The agent runtime's five verbs are untouched.

// Spacer heights stay well under the engines' element-height ceiling (about
// 33.5M px); past it, rows outside the slice are drawn proportionally shorter.
const LIMIT = 8_000_000

const inert = {
  show() {}, update() {}, anchor: () => null, restore() {}, scrollTo: () => false,
  visible: () => [], retry() {}, node: () => undefined, range: () => ({ first: 0, count: 0, total: 0 }),
}

export function slice(scroller, { key: keyOf, create, patch, estimate, more, signal, into = scroller, equal }) {
  if (signal.aborted) return inert
  const key = item => String(keyOf(item))

  const before = spacer('before')
  const body = document.createElement('div')
  const after = spacer('after')
  body.dataset.slice = 'rows'
  body.style.overflowAnchor = 'none'
  into.append(before, body, after)

  const rows = new Map()
  let items = []
  let first = 0
  let total = 0
  /** Every row measured so far, across all shows: the document-wide average height. */
  let measuredPx = 0
  let measuredRows = 0
  let beforeHeight = 0
  /** The key each edge was last asked about: kept until that edge moves. */
  const asked = { before: null, after: null }
  /** A row asked for after a scrollbar drag into a spacer: placed at the top when it arrives. */
  let jump = null
  let held = null
  let frame = 0
  let resting = 0
  let pressed = false

  const resized = new ResizeObserver(() => {
    if (signal.aborted) return
    layoutAfter()
    restore(held)
    held = anchor()
  })

  function rowHeight() {
    if (scaled()) return LIMIT / total
    return measuredHeight()
  }

  function measuredHeight() {
    if (measuredRows) return measuredPx / measuredRows
    if (!items.length) return 24
    let sum = 0
    for (const item of items) sum += estimate(item)
    return sum / items.length
  }

  function scaled() {
    return total * measuredHeight() > LIMIT
  }

  /** Adds the rows now shown to the document-wide average (once per show). */
  function measure() {
    if (!items.length) return
    const h = body.offsetHeight
    if (h <= 0) return
    measuredPx += h
    measuredRows += items.length
  }

  function setBefore(px) {
    beforeHeight = Math.max(0, px)
    before.style.height = `${Math.round(beforeHeight)}px`
  }

  function layoutAfter() {
    after.style.height = `${Math.round(Math.max(0, total - first - items.length) * rowHeight())}px`
  }

  const topOf = node => node.getBoundingClientRect().top

  /** The first row on screen and its distance from the top; null when no row is on screen. */
  function anchor() {
    if (signal.aborted) return null
    const view = scroller.getBoundingClientRect()
    for (const node of body.children) {
      const r = node.getBoundingClientRect()
      if (r.bottom > view.top) return r.top < view.bottom ? { key: node.dataset.sliceKey, offset: r.top - view.top } : null
    }
    return null
  }

  function restore(a) {
    if (signal.aborted) return
    const row = a && rows.get(a.key)
    if (!row) return
    const now = topOf(row.node) - scroller.getBoundingClientRect().top
    if (Math.abs(now - a.offset) >= 0.5) scroller.scrollTop += now - a.offset
  }

  function show(next, nextFirst, nextTotal, { keep = true } = {}) {
    if (signal.aborted) return
    const a = keep ? anchor() : null
    const was = { first, items }
    // Rows leaving at the top: the distance from the old first row to the new first row.
    let leftAbove = null
    if (keep && nextFirst > first && nextFirst < first + items.length) {
      const stay = rows.get(key(items[nextFirst - first]))
      const old = rows.get(key(items[0]))
      if (stay && old) leftAbove = topOf(stay.node) - topOf(old.node)
    }
    items = next
    first = nextFirst
    total = nextTotal

    // Remove the rows that left first, so kept rows are never moved (a
    // selection or focus inside them survives), then place the rest in order.
    const present = new Set()
    for (const item of items) present.add(key(item))
    for (const [id, row] of rows) {
      if (present.has(id)) continue
      resized.unobserve(row.node)
      row.node.remove()
      rows.delete(id)
    }
    let cursor = body.firstChild
    for (const item of items) {
      const id = key(item)
      let row = rows.get(id)
      if (!row) {
        row = { node: create(item), item: undefined }
        row.node.dataset.sliceKey = id
        rows.set(id, row)
        resized.observe(row.node)
      }
      if (row.item !== item) {
        if (row.item === undefined || !equal?.(row.item, item)) patch(row.node, item)
        row.item = item
      }
      if (row.node === cursor) cursor = cursor.nextSibling
      else body.insertBefore(row.node, cursor)
    }
    measure()

    // The space above changes by exactly what entered or left there, so the
    // text on screen does not move and the scroll position is not rewritten.
    // It is brought back in proportion when scrolling rests (settle()).
    let exact = null
    if (first === 0) exact = 0
    else if (!keep) exact = null
    else if (leftAbove !== null) exact = beforeHeight + leftAbove
    else if (first < was.first && was.first < first + items.length && was.items.length) {
      const formerFirst = rows.get(key(was.items[0]))
      if (formerFirst) exact = beforeHeight - (topOf(formerFirst.node) - topOf(body.firstChild))
    } else if (first === was.first) exact = beforeHeight
    // Out of range (too little room above, or past the height limit): re-proportion now.
    if (exact === null || (first > 0 && exact <= 0) || exact > LIMIT) setBefore(first * rowHeight())
    else setBefore(exact)
    layoutAfter()

    if (jump && jump.index >= first && jump.index < first + items.length) {
      scrollTo(key(items[jump.index - first]), 0)
      jump = null
    } else {
      restore(a)
    }
    // An edge is asked again only once it has moved.
    if (asked.before !== (items.length ? key(items[0]) : null)) asked.before = null
    if (asked.after !== (items.length ? key(items[items.length - 1]) : null)) asked.after = null
    held = anchor()
    frame ||= requestAnimationFrame(check)
  }

  function askEdge(edge, id) {
    if (asked[edge] === id) return
    asked[edge] = id
    more(edge, id)
  }

  function askAt(index) {
    if (jump?.index === index) return
    jump = { index }
    more('at', index)
  }

  function check() {
    frame = 0
    if (signal.aborted || !total) return
    held = anchor()
    const view = scroller.getBoundingClientRect()
    const above = before.getBoundingClientRect()
    const below = after.getBoundingClientRect()
    const overlaps = box => box.height > 0 && box.bottom > view.top && box.top < view.bottom
    if (!items.length) {
      // Nothing shown yet: ask only when a spacer is really on screen.
      if (!overlaps(above) && !overlaps(below)) return
      const h = rowHeight()
      askAt(Math.min(total - 1, Math.max(0, Math.floor((view.top - above.top) / h))))
      return
    }
    const rowsBox = body.getBoundingClientRect()
    // Rows on screen again: an unanswered jump is stale.
    if (rowsBox.bottom > view.top && rowsBox.top < view.bottom) jump = null
    // Only a view that is really inside a spacer, with no rows on screen, is a jump.
    if (rowsBox.top >= view.bottom && overlaps(above)) {
      const per = beforeHeight / first
      askAt(Math.min(first - 1, Math.max(0, Math.floor((view.top - above.top) / per))))
      return
    }
    if (rowsBox.bottom <= view.top && overlaps(below)) {
      const rest = total - first - items.length
      const per = below.height / rest
      askAt(Math.min(total - 1, first + items.length + Math.max(0, Math.floor((view.top - below.top) / per))))
      return
    }
    const margin = view.height
    if (first > 0 && rowsBox.top > view.top - margin) askEdge('before', key(items[0]))
    if (first + items.length < total && rowsBox.bottom < view.bottom + margin) askEdge('after', key(items[items.length - 1]))
  }

  function update(item) {
    if (signal.aborted) return
    const row = rows.get(key(item))
    if (!row || row.item === item) return
    if (equal?.(row.item, item)) {
      row.item = item
      return
    }
    const a = anchor()
    patch(row.node, item)
    row.item = item
    restore(a)
  }

  function scrollTo(id, offset = 0) {
    if (signal.aborted) return false
    const row = rows.get(String(id))
    if (!row) return false
    const now = topOf(row.node) - scroller.getBoundingClientRect().top
    scroller.scrollTop += now - offset
    held = anchor()
    return true
  }

  function visible() {
    if (signal.aborted) return []
    const view = scroller.getBoundingClientRect()
    const out = []
    for (const node of body.children) {
      const r = node.getBoundingClientRect()
      if (r.bottom > view.top && r.top < view.bottom) out.push(node.dataset.sliceKey)
      else if (r.top >= view.bottom) break
    }
    return out
  }

  /**
   * Once scrolling rests, brings the space above back in proportion to the rows
   * it stands for (it follows exact heights while scrolling, and drifts). This is
   * the only time the scroll position is rewritten for it.
   */
  function settle() {
    resting = 0
    if (signal.aborted || first === 0 || !items.length) return
    // Not while a pointer is down (a paused scrollbar drag), and only with a row to keep in place.
    if (pressed) {
      resting = setTimeout(settle, 400)
      return
    }
    const a = anchor()
    if (!a) return
    const target = first * rowHeight()
    const view = scroller.getBoundingClientRect().height
    if (Math.abs(beforeHeight - target) <= Math.max(view, target * 0.02)) return
    setBefore(target)
    restore(a)
    held = anchor()
  }

  /** Forgets earlier requests (after a fetch failed or was cancelled) and checks the edges again. */
  function retry() {
    if (signal.aborted) return
    asked.before = asked.after = null
    jump = null
    frame ||= requestAnimationFrame(check)
  }

  scroller.addEventListener('scroll', () => {
    frame ||= requestAnimationFrame(check)
    clearTimeout(resting)
    resting = setTimeout(settle, 400)
  }, { passive: true, signal })
  scroller.addEventListener('pointerdown', () => (pressed = true), { passive: true, signal })
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => (pressed = false), { passive: true, signal })
  signal.addEventListener('abort', () => {
    cancelAnimationFrame(frame)
    clearTimeout(resting)
    resized.disconnect()
    before.remove()
    body.remove()
    after.remove()
    rows.clear()
  }, { once: true })

  return {
    show,
    update,
    anchor,
    restore,
    scrollTo,
    visible,
    retry,
    node: id => rows.get(String(id))?.node,
    range: () => ({ first, count: items.length, total }),
  }
}

function spacer(edge) {
  const node = document.createElement('div')
  node.dataset.sliceSpacer = edge
  node.setAttribute('aria-hidden', 'true')
  node.style.overflowAnchor = 'none'
  return node
}
