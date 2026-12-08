// Runs the slice self-test (slice/test.js) in headless Chrome.
// Usage: node slice/run.js   (exit code 1 when a check fails)

import { createServer } from 'node:http'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { join, extname, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { withChrome } from '../tools/chrome.js'

const here = dirname(fileURLToPath(import.meta.url))
const types = { '.html': 'text/html', '.js': 'text/javascript' }
const server = createServer(async (request, response) => {
  const name = new URL(request.url, 'http://x').pathname.slice(1) || 'test.html'
  if (!/^[a-z.]+$/.test(name)) return response.writeHead(404).end()
  try {
    const body = await readFile(join(here, name))
    response.writeHead(200, { 'content-type': types[extname(name)] ?? 'application/octet-stream' }).end(body)
  } catch {
    response.writeHead(404).end()
  }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const url = `http://127.0.0.1:${server.address().port}/test.html`
const scratch = await mkdtemp(join(tmpdir(), 'contour-slice-'))
let result
try {
  result = await withChrome(scratch, async ({ navigate, evaluate }) => {
    await navigate(url)
    for (let i = 0; i < 100 && !(await evaluate('typeof window.startSliceTest === "function"')); i++) await new Promise(r => setTimeout(r, 20))
    await evaluate('window.startSliceTest()')
    for (let i = 0; i < 600; i++) {
      const done = await evaluate('window.sliceTestResult')
      if (done) return done
      await new Promise(r => setTimeout(r, 200))
    }
    throw new Error('The slice self-test did not finish within two minutes.')
  })
} finally {
  server.close()
  await rm(scratch, { recursive: true, force: true })
}
for (const [name, r] of Object.entries(result.report)) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${name}${r.ok ? '' : `  ${JSON.stringify(r.detail)}`}`)
console.log(`${result.passed} passed, ${result.failed} failed (${result.engine.match(/Chrome\/[\d.]+/)?.[0] ?? result.engine})`)
process.exit(result.failed ? 1 : 0)
