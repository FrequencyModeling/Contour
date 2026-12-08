// Self-test for slice(): runs in any browser, resolves to a report.
// Driven by slice/run.js (headless Chrome); any browser can await `window.sliceTest()`.

import { slice } from './index.js'

const TOTAL = 100_000
const WINDOW = 150
const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const frames = async (n = 2) => {
  for (let i = 0; i < n; i++) await new Promise(resolve => requestAnimationFrame(() => resolve()))
}
async function until(test, ms = 3000) {
  const start = performance.now()
  while (performance.now() - start < ms) {
    if (test()) return true
    await new Promise(resolve => setTimeout(resolve, 16))
  }
  return false
}

/** A list of `total` rows with varied heights, served in windows like a server would. */
function fixture(total = TOTAL, { headerHeight = 120, numeric = false, equal, answer, height, estimateAs } = {}) {
  const scroller = document.createElement('div')
  scroller.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:500px;overflow-y:auto'
  const header = document.createElement('header')
  header.style.height = `${headerHeight}px`
  header.textContent = 'content above the rows'
  const column = document.createElement('div')
  scroller.append(header, column)
  document.body.append(scroller)
  const scope = new AbortController()
  const rows = Array.from({ length: total }, (_, i) => ({ id: `r${i}`, i, text: `Row ${i}`, tall: i % 7 === 0 }))
  const calls = { more: [], patch: 0, create: 0 }
  const view = slice(scroller, {
    into: column,
    key: row => (numeric ? row.i : row.id),
    equal,
    create: () => {
      calls.create++
      const p = document.createElement('p')
      p.tabIndex = -1
      return p
    },
    patch: (node, row) => {
      calls.patch++
      node.textContent = row.text
      node.style.margin = '0'
      node.style.height = `${row.height ?? (height ? height(row) : row.tall ? 64 : 24)}px`
    },
    estimate: row => (estimateAs ? estimateAs(row) : row.tall ? 64 : 24),
    more: (edge, at) => {
      calls.more.push([edge, at])
      if (answer) return answer(edge, at)
      const i = edge === 'at' ? at : rows.findIndex(r => String(numeric ? r.i : r.id) === at)
      const first = Math.max(0, Math.min(total - WINDOW, i - WINDOW / 2))
      // A plain show(), as the README says: the slice places an `at` row itself.
      tick().then(() => view.show(rows.slice(first, first + WINDOW), first, total))
    },
    signal: scope.signal,
  })
  return { scroller, column, rows, view, calls, scope, done: () => (scope.abort(), scroller.remove()) }
}

const offsetOf = (f, id) => f.view.node(id).getBoundingClientRect().top - f.scroller.getBoundingClientRect().top

export async function sliceTest() {
  const report = {}
  const check = (name, ok, detail) => (report[name] = { ok: Boolean(ok), detail })

  // 1. Scrolling 100,000 rows end to end keeps the DOM flat.
  {
    const f = fixture()
    f.view.show(f.rows.slice(0, WINDOW), 0, TOTAL)
    await frames()
    const start = f.column.querySelectorAll('*').length
    let most = start
    let steps = 0
    let blank = 0
    const onScreen = () => f.view.visible().length > 0
    for (; steps < 600; steps++) {
      const before = f.scroller.scrollTop
      f.scroller.scrollTop += 450
      await frames(1)
      await tick()
      // Rows must actually be there: a flat DOM over blank spacer would be a failure.
      if (!(await until(onScreen, 1000))) blank++
      most = Math.max(most, f.column.querySelectorAll('*').length)
      if (f.scroller.scrollTop === before) break
    }
    const last = f.view.visible().at(-1)
    const spacers = [...f.column.querySelectorAll('[data-slice-spacer]')].map(n => n.offsetHeight)
    check('a long scroll keeps the DOM flat', most <= start * 2 && steps > 100, { startNodes: start, mostNodes: most, steps })
    check('a long scroll always has rows on screen', blank === 0 && Number(last?.slice(1)) > 5000, { blankSteps: blank, lastRowOnScreen: last })
    check('spacers stay under the height limit', spacers.every(h => h <= 8_000_000), { spacers })
    f.done()
  }

  // 2. Dragging the scrollbar into a spacer asks for those rows, and they fill the screen.
  {
    const f = fixture()
    f.view.show(f.rows.slice(0, WINDOW), 0, TOTAL)
    await frames()
    f.scroller.scrollTop = f.scroller.scrollHeight / 2
    const filled = await until(() => {
      const box = f.scroller.getBoundingClientRect()
      return [...f.column.querySelectorAll('p')].some(p => {
        const r = p.getBoundingClientRect()
        return r.bottom > box.top && r.top < box.bottom
      })
    })
    await frames(3)
    const asked = f.calls.more.filter(([edge]) => edge === 'at')
    const landed = asked.length ? f.view.node(`r${asked[asked.length - 1][1]}`) : null
    const offset = landed ? landed.getBoundingClientRect().top - f.scroller.getBoundingClientRect().top : null
    check('a scrollbar jump asks for the rows there and fills the screen', filled && asked.length && Math.abs(asked[0][1] - TOTAL / 2) < TOTAL * 0.1,
      { asked: asked.map(a => a[1]), visible: f.view.visible().slice(0, 2) })
    check('a scrollbar jump lands the asked row at the top, in one request', asked.length === 1 && offset !== null && Math.abs(offset) < 2, { requests: asked.length, offset })
    f.done()
  }

  // 3. Rows inserted above the reading position do not move it.
  {
    const f = fixture(2000)
    f.view.show(f.rows.slice(0, WINDOW), 0, 2000)
    await frames()
    f.view.scrollTo('r60', 40)
    await frames()
    const before = offsetOf(f, 'r60')
    const inserted = Array.from({ length: 12 }, (_, i) => ({ id: `new${i}`, text: `New ${i}`, tall: true }))
    const next = [...f.rows.slice(0, 50), ...inserted, ...f.rows.slice(50, WINDOW)]
    f.view.show(next, 0, 2012)
    await frames()
    const after = offsetOf(f, 'r60')
    check('rows inserted above keep the reading position', Math.abs(after - before) < 1, { before, after })
    f.done()
  }

  // 4. A row above the viewport growing (an image arriving) does not move the reading position.
  {
    const f = fixture(2000)
    f.view.show(f.rows.slice(0, WINDOW), 0, 2000)
    await frames()
    f.view.scrollTo('r80', 10)
    await frames()
    const before = offsetOf(f, 'r80')
    f.view.node('r20').style.height = '400px'
    await until(() => Math.abs(offsetOf(f, 'r80') - before) < 1, 1000)
    await frames()
    const after = offsetOf(f, 'r80')
    check('a row growing above the viewport keeps the reading position', Math.abs(after - before) < 1, { before, after })
    f.done()
  }

  // 5. update() patches only the changed row and keeps the position; an unchanged item is not patched.
  {
    const f = fixture(2000)
    f.view.show(f.rows.slice(0, WINDOW), 0, 2000)
    await frames()
    f.view.scrollTo('r70', 0)
    await frames()
    const patches = f.calls.patch
    const before = offsetOf(f, 'r70')
    f.view.update({ ...f.rows[30], text: 'Row 30, edited', height: 200 })
    await frames()
    const once = f.calls.patch - patches
    f.view.show(f.view.range().count ? f.rows.slice(0, WINDOW) : [], 0, 2000)
    await frames()
    const reshow = f.calls.patch - patches - once
    check('update() patches one row and keeps the position', once === 1 && Math.abs(offsetOf(f, 'r70') - before) < 1, { once, before, after: offsetOf(f, 'r70') })
    check('show() patches only rows whose item changed', reshow === 1, { patchedOnReshow: reshow })
    f.done()
  }

  // 6. Showing nothing, and a shrinking total, leave a consistent list.
  {
    const f = fixture(500)
    f.view.show(f.rows.slice(100, 250), 100, 500)
    await frames()
    f.view.show([], 0, 0)
    await frames()
    const empty = f.column.querySelectorAll('p').length === 0 && [...f.column.querySelectorAll('[data-slice-spacer]')].every(n => n.offsetHeight === 0)
    f.view.show(f.rows.slice(0, 20), 0, 20)
    await frames()
    check('an empty slice and a shrinking total stay consistent', empty && f.column.querySelectorAll('p').length === 20 && f.view.anchor()?.key === 'r0',
      { anchor: f.view.anchor() })
    f.done()
  }

  // 7. Stopping removes every node and listener: scrolling afterwards asks for nothing.
  {
    const f = fixture()
    f.view.show(f.rows.slice(0, WINDOW), 0, TOTAL)
    await frames()
    const asked = f.calls.more.length
    f.scope.abort()
    const left = f.column.children.length
    f.scroller.scrollTop = 50_000
    await frames(3)
    check('stopping cleans up', left === 0 && f.calls.more.length === asked, { childrenLeft: left, askedAfter: f.calls.more.length - asked })
    f.scroller.remove()
  }

  // 8. Sliding forward never moves the rows that stay: focus survives, and the
  //    scroll position is not rewritten (the space above changes by exactly
  //    the height of the rows that left).
  {
    const f = fixture(5000)
    f.view.show(f.rows.slice(0, WINDOW), 0, 5000)
    await frames()
    f.view.scrollTo('r100', 30)
    await frames()
    const kept = f.view.node('r100')
    kept.focus()
    const top = f.scroller.scrollTop
    const before = offsetOf(f, 'r100')
    f.view.show(f.rows.slice(60, 60 + WINDOW), 60, 5000)
    await frames()
    check('sliding forward keeps rows in place: focus survives, no scroll rewrite',
      document.activeElement === kept && f.view.node('r100') === kept && Math.abs(offsetOf(f, 'r100') - before) < 1 && Math.abs(f.scroller.scrollTop - top) < 1,
      { focused: document.activeElement === kept, scrollTopChange: f.scroller.scrollTop - top, offsetChange: offsetOf(f, 'r100') - before })
    f.done()
  }

  // 9. An answer that does not move an edge is not asked for again.
  {
    let view
    const f = fixture(5000, { answer: () => tick().then(() => view.show(f.rows.slice(0, WINDOW), 0, 5000)) })
    view = f.view
    f.view.show(f.rows.slice(0, WINDOW), 0, 5000)
    await frames()
    f.view.scrollTo('r140', 0)
    for (let i = 0; i < 20; i++) {
      f.scroller.scrollTop += 1
      await frames(1)
      await tick()
    }
    const afters = f.calls.more.filter(([edge]) => edge === 'after').length
    f.view.retry()
    await frames(2)
    const again = f.calls.more.filter(([edge]) => edge === 'after').length
    check('an edge that does not move is asked once; retry() asks again', afters === 1 && again === 2, { afters, afterRetry: again })
    f.done()
  }

  // 10. A header taller than the viewport stays reachable: no jump at the top.
  {
    const f = fixture(5000, { headerHeight: 1500 })
    f.view.show(f.rows.slice(0, WINDOW), 0, 5000)
    await frames(3)
    f.scroller.scrollTop = 200
    await frames(3)
    const jumps = f.calls.more.filter(([edge]) => edge === 'at').length
    check('a tall header above the rows is not taken for a spacer', jumps === 0 && f.scroller.scrollTop === 200, { jumps, scrollTop: f.scroller.scrollTop })
    f.done()
  }

  // 11. After stopping, a late answer does nothing.
  {
    const f = fixture(5000)
    f.view.show(f.rows.slice(0, WINDOW), 0, 5000)
    await frames()
    f.scope.abort()
    const asked = f.calls.more.length
    f.view.show(f.rows.slice(100, 250), 100, 5000)
    await frames(3)
    check('a late show() after stopping does nothing', f.column.children.length === 0 && f.calls.more.length === asked && f.view.anchor() === null,
      { children: f.column.children.length, asked: f.calls.more.length - asked })
    f.scroller.remove()
  }

  // 12. Numeric keys work like strings.
  {
    const f = fixture(2000, { numeric: true })
    f.view.show(f.rows.slice(0, WINDOW), 0, 2000)
    await frames()
    const moved = f.view.scrollTo(60, 20)
    await frames()
    const a = f.view.anchor()
    f.view.node(10).style.height = '300px'
    await until(() => Math.abs(f.view.node(60).getBoundingClientRect().top - f.scroller.getBoundingClientRect().top - 20) < 1, 1000)
    const offset = f.view.node(60).getBoundingClientRect().top - f.scroller.getBoundingClientRect().top
    check('numeric keys keep the position like string keys', moved && typeof a?.key === 'string' && Math.abs(offset - 20) < 1, { anchor: a, offset })
    f.done()
  }

  // 13. equal() skips re-drawing a freshly fetched item that draws the same.
  {
    const f = fixture(2000, { equal: (a, b) => a.text === b.text && a.height === b.height })
    f.view.show(f.rows.slice(0, WINDOW), 0, 2000)
    await frames()
    const patches = f.calls.patch
    const fresh = f.rows.slice(0, WINDOW).map(r => ({ ...r }))
    fresh[5] = { ...fresh[5], text: 'Row 5, edited' }
    f.view.show(fresh, 0, 2000)
    await frames()
    check('equal() redraws only the row that changed', f.calls.patch - patches === 1, { patched: f.calls.patch - patches })
    f.done()
  }

  // 14. Rows above growing and below shrinking by the same amount still keep the position.
  {
    const f = fixture(2000)
    f.view.show(f.rows.slice(0, WINDOW), 0, 2000)
    await frames()
    f.view.scrollTo('r60', 0)
    await frames()
    f.view.node('r20').style.height = '124px'
    f.view.node('r90').style.height = '0px'
    await until(() => Math.abs(offsetOf(f, 'r60')) < 1, 1000)
    await frames()
    check('a row growing above while one shrinks below keeps the position', Math.abs(offsetOf(f, 'r60')) < 1, { offset: offsetOf(f, 'r60') })
    f.done()
  }

  // 15. A million rows: spacers are scaled under the height limit, and a
  //     continuous scroll is never interrupted by a rewritten scroll position.
  {
    const f = fixture(1_000_000)
    f.view.show(f.rows.slice(0, WINDOW), 0, 1_000_000)
    await frames()
    const spacers = () => [...f.column.querySelectorAll('[data-slice-spacer]')].map(n => n.offsetHeight)
    const limitOk = spacers().every(h => h <= 8_000_000)
    let rewrites = 0
    let blank = 0
    for (let i = 0; i < 120; i++) {
      const expected = f.scroller.scrollTop + 450
      f.scroller.scrollTop = expected
      await frames(1)
      await tick()
      if (!(await until(() => f.view.visible().length > 0, 1000))) blank++
      if (Math.abs(f.scroller.scrollTop - expected) > 1) rewrites++
    }
    const a = f.view.anchor()
    await new Promise(resolve => setTimeout(resolve, 700))
    await frames(2)
    const kept = a && f.view.node(a.key) ? Math.abs(offsetOf(f, a.key) - a.offset) : null
    check('a million rows: scaled spacers, no rewrite mid-scroll, position kept when it settles',
      limitOk && spacers().every(h => h <= 8_000_000) && rewrites === 0 && blank === 0 && kept !== null && kept < 1,
      { spacers: spacers(), rewrites, blank, settledOffsetChange: kept })
    f.done()
  }

  // 16. Scrolling backward through rows taller than estimated keeps rows on
  //     screen, and the space above never runs out while rows remain above.
  {
    const f = fixture(20_000, { height: row => (row.i < 10_000 ? 64 : 24), estimateAs: () => 24 })
    f.view.show(f.rows.slice(11_000, 11_000 + WINDOW), 11_000, 20_000, { keep: false })
    await frames()
    f.view.scrollTo('r11050', 0)
    await frames(2)
    let blank = 0
    let starved = 0
    // Far enough to use up the space above built from the low estimate (24 px a row against 64 px real).
    for (let i = 0; i < 700; i++) {
      f.scroller.scrollTop -= 450
      await frames(1)
      await tick()
      if (!(await until(() => f.view.visible().length > 0, 1000))) blank++
      const { first } = f.view.range()
      if (first > 0 && f.column.querySelector('[data-slice-spacer=before]').offsetHeight === 0 && f.scroller.scrollTop === 0) starved++
    }
    const reached = Number(f.view.visible()[0]?.slice(1))
    check('scrolling backward through taller rows keeps rows on screen and room above', blank === 0 && starved === 0 && reached < 6_500,
      { blank, starved, reached })
    f.done()
  }

  // 17. A jump overtaken by another navigation does not switch off position keeping.
  {
    const pending = []
    const f = fixture(5000, { answer: (edge, at) => pending.push([edge, at]) })
    f.view.show(f.rows.slice(0, WINDOW), 0, 5000)
    await frames()
    f.scroller.scrollTop = f.scroller.scrollHeight / 2
    await until(() => pending.some(([edge]) => edge === 'at'), 2000)
    // An outline click elsewhere, before the jump's answer arrives.
    f.view.show(f.rows.slice(3900, 4050), 3900, 5000, { keep: false })
    f.view.scrollTo('r3950', 30)
    await frames(3)
    const before = offsetOf(f, 'r3950')
    const inserted = Array.from({ length: 8 }, (_, i) => ({ id: `ins${i}`, text: 'inserted', tall: true }))
    f.view.show([...f.rows.slice(3900, 3920), ...inserted, ...f.rows.slice(3920, 4050)], 3900, 5008)
    await frames()
    check('a stale jump does not switch off position keeping', Math.abs(offsetOf(f, 'r3950') - before) < 1, { before, after: offsetOf(f, 'r3950') })
    f.done()
  }

  // 18. Both edges near at once: each is asked, once.
  {
    const f = fixture(1000, { answer: () => {} })
    f.view.show(f.rows.slice(100, 105), 100, 1000)
    f.view.scrollTo('r102', 100)
    f.calls.more.length = 0
    await frames(3)
    f.scroller.scrollTop += 1
    await frames(3)
    const edges = f.calls.more.map(([edge]) => edge).sort().join(',')
    check('both edges near at once are each asked once', edges === 'after,before', { asked: f.calls.more })
    f.done()
  }

  // 19. The browser's own scroll anchoring is off on the slice's elements.
  {
    const f = fixture(1000)
    f.view.show(f.rows.slice(0, 20), 0, 1000)
    const values = [...f.column.children].map(n => getComputedStyle(n).overflowAnchor)
    const supported = values.some(v => v !== undefined && v !== '')
    check('scroll anchoring is switched off on spacers and rows', !supported || values.every(v => v === 'none'), { values, supported })
    f.done()
  }

  // 20. Nothing shown under a tall header: no jump is asked for.
  {
    const f = fixture(1000, { headerHeight: 1500 })
    f.view.show([], 0, 1000)
    await frames(3)
    check('an empty slice under a tall header asks for nothing', f.calls.more.length === 0, { asked: f.calls.more })
    f.done()
  }

  const failed = Object.values(report).filter(r => !r.ok).length
  return { engine: navigator.userAgent, passed: Object.keys(report).length - failed, failed, report }
}

window.sliceTest = sliceTest
// For drivers with a short call timeout: start, then poll window.sliceTestResult.
window.startSliceTest = () => {
  window.sliceTestResult = null
  sliceTest().then(r => (window.sliceTestResult = r), e => (window.sliceTestResult = { failed: 1, passed: 0, engine: navigator.userAgent, report: { 'test ran': { ok: false, detail: String(e) } } }))
  return true
}
