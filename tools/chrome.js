import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const chrome = process.env.CONTOUR_CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export function chromeVersion() {
  return execFileSync(chrome, ['--version'], { encoding: 'utf8' }).trim();
}

function protocol(input, output) {
  let buffer = '';
  let next = 0;
  const pending = new Map();

  output.setEncoding('utf8');
  output.on('data', chunk => {
    buffer += chunk;
    let separator;
    while ((separator = buffer.indexOf('\0')) >= 0) {
      const message = JSON.parse(buffer.slice(0, separator));
      buffer = buffer.slice(separator + 1);
      const call = pending.get(message.id);
      if (call) {
        pending.delete(message.id);
        clearTimeout(call.timeout);
        if (message.error) call.reject(new Error(message.error.message));
        else call.resolve(message.result);
      }
    }
  });
  const terminate = () => {
    for (const { reject, timeout } of pending.values()) {
      clearTimeout(timeout);
      reject(new Error('Chrome DevTools pipe closed.'));
    }
    pending.clear();
  };
  output.once('end', terminate);
  input.once('error', terminate);

  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++next;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Chrome DevTools timed out at ${method}.`));
    }, 8000);
    pending.set(id, { resolve, reject, timeout });
    input.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
}

export async function withChrome(directory, run) {
  const profile = await mkdtemp(join(directory, 'chrome-'));
  const browser = spawn(chrome, ['--headless', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-extensions', '--remote-debugging-pipe',
    '--window-size=1200,800', '--user-data-dir=' + profile, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const exited = once(browser, 'exit');
  const send = protocol(browser.stdio[3], browser.stdio[4]);
  try {
    const { targetInfos } = await send('Target.getTargets');
    const target = targetInfos.find(item => item.type === 'page');
    const targetId = target?.targetId ?? (await send('Target.createTarget', { url: 'about:blank' })).targetId;
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => send(method, params, sessionId);
    async function evaluate(expression) {
      const { result, exceptionDetails } = await page('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true,
      });
      if (exceptionDetails) throw new Error(result.description ?? exceptionDetails.text);
      return result.value;
    }
    async function navigate(address) {
      const navigation = await page('Page.navigate', { url: address });
      if (navigation.errorText) throw new Error(navigation.errorText);
      for (let attempt = 0; attempt < 100; attempt++) {
        try {
          if (await evaluate(`document.URL === ${JSON.stringify(address)} && document.readyState === 'complete'`)) return;
        } catch (error) {
          if (!/context|navigat/i.test(error.message)) throw error;
        }
        await delay(20);
      }
      throw new Error(`Timed out loading ${address}.`);
    }

    await page('Page.enable');
    return await run({ page, send, navigate, evaluate });
  } finally {
    browser.kill('SIGTERM');
    const finished = await Promise.race([exited.then(() => true), delay(2000, false, { ref: false })]);
    if (!finished) {
      browser.kill('SIGKILL');
      await exited;
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 80 });
  }
}

export function measureChrome(url, directory) {
  return withChrome(directory, async ({ page, send, navigate, evaluate }) => {
    async function metrics() {
      const { metrics } = await page('Performance.getMetrics');
      return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
    }
    async function rendererRss() {
      const { processInfo } = await send('SystemInfo.getProcessInfo');
      const ids = processInfo.filter(entry => entry.type === 'renderer').map(entry => entry.id).sort();
      if (!ids.length) throw new Error('Chrome reported no renderers.');
      const rows = execFileSync('ps', ['-o', 'rss=', '-p', ids.join(',')], { encoding: 'utf8' });
      const bytes = rows.trim().split(/\s+/).reduce((sum, size) => sum + Number(size) * 1024, 0);
      return { ids: ids.join(','), bytes };
    }

    await page('Performance.enable');
    const blank = new URL(url);
    blank.searchParams.set('engine', 'blank');
    await navigate(blank.href);
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    await page('HeapProfiler.collectGarbage');
    const blankMetrics = await metrics();
    const blankRss = await rendererRss();
    await navigate(url);
    const startup = await evaluate('window.fixture.then(harness => harness.startup)');

    await page('HeapProfiler.collectGarbage');
    const mounted = await metrics();
    const mountedRss = await rendererRss();
    const before = await metrics();
    const interactions = await evaluate('window.fixture.then(harness => harness.measure())');
    const after = await metrics();
    const disposeMs = await evaluate('window.fixture.then(harness => harness.dispose())');
    const rendererRssDelta = mountedRss.ids === blankRss.ids ? mountedRss.bytes - blankRss.bytes : undefined;
    return { ...startup, ...interactions, disposeMs, heapBytes: mounted.JSHeapUsedSize,
      heapDelta: mounted.JSHeapUsedSize - blankMetrics.JSHeapUsedSize, rendererRssDelta,
      interactionCpuMs: (after.TaskDuration - before.TaskDuration) * 1000 };
  });
}
