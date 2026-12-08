import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromeVersion, measureChrome, withChrome } from './chrome.js';
import { serve } from './serve.js';
import { createStarter } from './agent-starter.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const build = JSON.parse(await readFile(join(root, 'dist/runtime.json'), 'utf8'));
const contract = JSON.parse(await readFile(join(root, 'dist/contract.json'), 'utf8'));
const scratch = await mkdtemp(join(tmpdir(), 'contour-verify-'));
const checks = [];
let performance;

async function check(id, name, run) {
  try {
    await run();
    checks.push({ id, name, status: 'pass' });
    console.log('Pass · ' + name);
  } catch (error) {
    checks.push({ id, name, status: 'fail', error: error.message });
    console.error('Fail · ' + name + ' · ' + error.message);
  }
}

async function requireInPage(predicate, message = 'The expected UI did not appear.') {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(message);
}

const server = await serve();
try {
  const browser = chromeVersion();
  await check('bundle', 'Exact runtime bundle and public contract', async () => {
    const path = join(root, 'dist/contour.js');
    const hash = createHash('sha256').update(await readFile(path)).digest('hex');
    assert.equal(hash, build.sha256);
    assert.deepEqual(Object.keys(await import('../dist/contour.js')),
      contract.capabilities.map(capability => capability.export).sort());
  });
  await check('agent-runtime-module', 'Agent runtime runs as one independent authored ES module and maps all 15 capabilities', async () => {
    const edition = contract.agentRuntime;
    const source = await readFile(join(root, 'dist', edition.entry.slice(1)));
    assert.equal(createHash('sha256').update(source).digest('hex'), build.agentRuntime.sha256);
    assert.equal(source.length, build.agentRuntime.raw);
    assert(source.length <= build.agentRuntime.coreSourceBytes * 0.28, 'Agent runtime exceeded 28% of the original source size');
    const isolated = await import('data:text/javascript;base64,' + source.toString('base64'));
    assert.deepEqual(Object.keys(isolated), [...edition.exports].sort());
    assert.deepEqual(Object.keys(await import(edition.packageExport)), Object.keys(isolated));
    const parity = JSON.parse(await readFile(join(root, 'records/parity.json'), 'utf8'));
    assert.deepEqual(edition.capabilities.map(row => row.name), parity.rows.map(([name]) => name));
    assert.equal(edition.capabilities.length, 15);
  });
  await withChrome(scratch, async ({ page, navigate, evaluate }) => {
    await navigate(server.url + '/');
    const browserCheck = (id, name, run) => check(id, name, () => evaluate(
      `(async () => (${run})(await import('/contour.js'), ${requireInPage}))()`));

    await browserCheck('view-state', 'Views dispose listeners and state subscriptions', async ({ mountView, createStore }) => {
      const host = document.createElement('div');
      const template = document.createElement('template');
      template.innerHTML = '<div><button>Increment</button><output></output></div>';
      const store = createStore(0);
      let notifications = 0;
      const view = mountView(host, template, ({ find, listen, cleanup }) => {
        cleanup(store.subscribe(value => {
          notifications++;
          find('output').textContent = value;
        }, { immediate: true }));
        listen(find('button'), 'click', () => store.set(value => value + 1));
      });
      const button = view.root.querySelector('button');
      button.click();
      if (store.get() !== 1) throw Error('A state write was not immediately readable.');
      await Promise.resolve();
      if (view.root.querySelector('output').textContent !== '1') throw Error('Mounted view missed its state update.');
      view.dispose();
      button.click();
      if (host.childElementCount || store.get() !== 1) throw Error('Detached view kept reacting.');
      store.set(2);
      await Promise.resolve();
      if (notifications !== 2) throw Error('Subscription survived disposal.');

      const batched = createStore(0);
      const deliveries = [];
      batched.subscribe((next, previous) => deliveries.push(previous + '>' + next));
      batched.set(1);
      batched.set(value => value + 1);
      await Promise.resolve();
      batched.set(5);
      batched.set(2);
      await Promise.resolve();
      if (deliveries.join() !== '0>2') throw Error('State must publish the latest write once per microtask: ' + deliveries.join());

      const shell = document.createElement('template');
      shell.innerHTML = '<section></section>';
      const released = [];
      let leafRoot;
      const outer = mountView(document.createElement('div'), shell, ({ root, cleanup }) => {
        cleanup(() => released.push('parent'));
        mountView(root, shell, inner => {
          inner.cleanup(() => released.push('child'));
          leafRoot = mountView(inner.root, shell, leaf => leaf.cleanup(() => released.push('grandchild'))).root;
        });
      });
      const sibling = mountView(outer.root, shell, ({ cleanup }) => cleanup(() => released.push('sibling')));
      sibling.dispose();
      if (released.join() !== 'sibling' || !outer.root.contains(leafRoot)) throw Error('A descendant disposal reached its owner.');
      outer.dispose();
      outer.dispose();
      if (released.join() !== 'sibling,grandchild,child,parent') throw Error('Descendant views must be disposed once, innermost first: ' + released.join());
    });

    await browserCheck('keyed-list', 'Keyed lists reuse, reorder, patch, and release DOM nodes', async (_, waitFor) => {
      const items = () => Array.from(document.querySelectorAll('#demo-items li'));
      const report = () => document.querySelector('#demo-report').textContent;
      const click = id => document.getElementById(`demo-${id}`).click();
      await waitFor(() => items().length === 3);
      const before = items();
      click('filter');
      if (items().length !== 1 || items()[0] !== before[0]) throw Error('Filter replaced a retained row.');
      click('filter');
      if (items().length !== before.length || items().some((row, i) => row !== before[i])) throw Error('Restore lost node identity.');
      click('reorder');
      if (items()[0] !== before[2]) throw Error('Reorder lost node identity.');
      click('toggle');
      if (!report().includes('0 nodes created, 1 row patched')) throw Error('Expected one patch without creating a node.');
      click('clear');
      if (items().length !== 3 || items().some(row => before.includes(row))) throw Error('Clear retained stale nodes.');
    });

    await browserCheck('form-compose', 'Native form validation, task creation, and remount persistence', async (_, waitFor) => {
      const host = document.querySelector('#component-demo');
      await waitFor(() => host.querySelector('form'));
      const form = host.querySelector('form');
      const input = form.elements.namedItem('title');
      const submit = () => form.querySelector('[type=submit]').click();
      submit();
      if (host.querySelectorAll('li').length !== 3) throw Error('Invalid form submitted.');
      input.value = 'Verify this build';
      submit();
      await waitFor(() => host.querySelectorAll('li').length === 4);
      const toggle = host.querySelector('button');
      toggle.click();
      if (host.querySelector('form')) throw Error('Unmount failed.');
      toggle.click();
      if (!Array.from(host.querySelectorAll('li')).some(row => row.textContent.includes('Verify this build'))) {
        throw Error('Remount lost stored state.');
      }
    });

    await browserCheck('resource', 'Latest resource wins, retained data survives failure, disposal cancels', async ({ createResource }) => {
      const pending = new Map();
      const resource = createResource((name, { signal }) => new Promise((resolve, reject) => {
        pending.set(name, { signal, resolve, reject });
      }));
      const first = resource.load('slow');
      const second = resource.load('fast');
      if (!pending.get('slow').signal.aborted || await first !== undefined) throw Error('Superseded request remained active.');
      pending.get('fast').resolve('current');
      await second;
      pending.get('slow').resolve('stale');
      if (resource.get().data !== 'current') throw Error('Late response replaced current data.');
      const failed = resource.load('failed');
      if (resource.get().status !== 'loading' || resource.get().data !== 'current') throw Error('Reload cleared known data.');
      pending.get('failed').reject(new Error('Expected failure'));
      if ((await failed).status !== 'error' || resource.get().data !== 'current') throw Error('Failure cleared known data.');
      const disposed = resource.load('dispose');
      resource.dispose();
      if (!pending.get('dispose').signal.aborted || await disposed !== undefined) throw Error('Disposal did not cancel work.');
    });

    await browserCheck('async-showcase', 'Async showcase displays race winner, error retention, and retry', async (_, waitFor) => {
      const host = document.querySelector('#async-demo');
      const get = key => host.querySelector(`[data-async-${key}]`);
      const text = key => get(key).textContent;
      await waitFor(() => text('status').includes('Showing Harbor'));
      get('race').click();
      await waitFor(() => text('history').includes('returned after it was superseded'));
      if (!text('status').includes('Showing Harbor')) throw Error('Late request changed visible record.');
      get('fail').click();
      await waitFor(() => !get('retry').hidden);
      if (!text('status').includes('Still showing Harbor')) throw Error('Failed request cleared present record.');
      get('retry').click();
      await waitFor(() => text('status').includes('Showing Atlas'));
    });

    await check('dialog', 'Native modal accepts Escape and returns focus to its trigger', async () => {
      await evaluate(`(async () => {
        const trigger = document.querySelector('[data-async-details]');
        await (${requireInPage})(() => trigger && !trigger.closest('[hidden]'));
        trigger.focus();
        trigger.click();
        if (!document.querySelector('#async-demo dialog')?.matches(':modal')) throw Error('Expected a native modal.');
      })()`);
      await page('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await page('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await evaluate(`(${requireInPage})(() => !document.querySelector('#async-demo dialog').open &&
        document.activeElement === document.querySelector('[data-async-details]'), 'Focus did not return after Escape.')`);
    });

    await browserCheck('matrix', 'Capability matrix and benchmark tables render', async (_, waitFor) => {
      const rows = id => document.querySelector(`#${id} tbody`)?.rows.length;
      await waitFor(() => rows('parity-table') >= 15 && rows('size') === 3);
      const guide = document.querySelector('#parity-table');
      for (const link of guide.querySelectorAll('a[href^="#"]')) {
        if (!document.querySelector(link.getAttribute('href'))) throw Error('A capability anchor is missing.');
      }
      const optimizations = document.querySelector('#optimizations');
      const exclusions = document.querySelector('#exclusions');
      if (!optimizations?.querySelector('dt') || optimizations.nextElementSibling !== exclusions ||
          !exclusions?.querySelector('dd')) throw Error('Optimization and exclusion records are missing or out of order.');
    });
    await browserCheck('agent-runtime-queue', 'Agent runtime queue exercises five verbs and a native modal', async (_, waitFor) => {
      const host = document.getElementById('agent-runtime-demo');
      await waitFor(() => host.querySelectorAll('li').length === 2);
      const form = host.querySelector('form');
      const input = form.elements.namedItem('task');
      form.requestSubmit();
      if (host.querySelectorAll('li').length !== 2) throw Error('Invalid native form submitted.');
      input.value = 'Verify the standalone queue';
      form.requestSubmit();
      await waitFor(() => host.querySelectorAll('li').length === 3);

      const archived = host.querySelector('[data-task="2"]');
      const filter = host.querySelector('[name=open]');
      filter.click();
      if (archived.isConnected) throw Error('Filter left a completed row visible.');
      filter.click();
      if (host.querySelector('[data-task="2"]') !== archived) throw Error('Filter replaced a keyed row.');

      const row = host.querySelector('[data-task="3"]');
      row.querySelector('[data-toggle]').click();
      await waitFor(() => row.querySelector('[data-toggle]').getAttribute('aria-pressed') === 'true');
      if (row.querySelector('[data-toggle]').getAttribute('aria-pressed') !== 'true' ||
          host.querySelector('output').textContent !== '1 open tasks') throw Error('State did not patch the saved row.');
      const open = row.querySelector('[data-details]');
      open.focus();
      open.click();
      await waitFor(() => host.querySelector('[data-task-detail]').textContent === 'Verify the standalone queue');
      const dialog = host.querySelector('dialog');
      if (!dialog.matches(':modal')) throw Error('Expected a native modal.');
      dialog.querySelector('form').requestSubmit();
      await waitFor(() => !dialog.open && document.activeElement === open, 'Dialog did not restore focus.');
    });
    await browserCheck('agent-row-update', 'The agent runtime patches one cached row by key', async () => {
      const { list } = await import('/src/index.js');
      const parent = document.createElement('ul');
      let lookups = 0;
      const patched = [];
      const render = list(parent, item => { lookups++; return item.id; },
        () => document.createElement('li'), (row, item) => {
          row.textContent = item.label;
          patched.push(item.id);
        });

      const first = { id: 1, label: 'First' };
      const second = { id: 2, label: 'Second' };
      render([first, second]);
      const [firstRow, secondRow] = parent.children;
      lookups = 0;
      patched.length = 0;
      const changed = { ...second, label: 'Changed' };
      render.update(changed);
      if (lookups !== 1 || patched.join(',') !== '2' || secondRow.textContent !== 'Changed' ||
          parent.firstElementChild !== firstRow || parent.lastElementChild !== secondRow) {
        throw Error('An update reconciled the list or changed row identity.');
      }

      render([first, changed], item => item === first);
      const edited = { ...changed, label: 'Edited while filtered' };
      render.update(edited);
      if (secondRow.parentNode || secondRow.textContent !== edited.label) throw Error('Cached update changed visibility.');
      render([edited, first]);
      if (parent.firstChild !== secondRow || parent.lastChild !== firstRow) throw Error('Reconciliation lost retained identity.');
      render([first]);
      patched.length = 0;
      render.update(edited);
      if (patched.length || parent.childElementCount !== 1) throw Error('A removed key remained cached.');
    });
    await browserCheck('agent-runtime-lifecycle', 'Agent runtime cancels stale work and tears down owned listeners', async (_, waitFor) => {
      const { form, load, state, view } = await import('/src/index.js');
      const updates = [];
      const cell = state(0);
      const lifetime = new AbortController();
      cell.watch(value => updates.push(value), lifetime.signal);
      cell.set(1);
      cell.set(2);
      if (cell.get() !== 2) throw Error('A state write was not immediately readable.');
      await Promise.resolve();
      if (updates.join(',') !== '0,2') throw Error('State did not batch writes per microtask.');
      lifetime.abort();
      cell.set(3);
      await Promise.resolve();
      if (updates.join(',') !== '0,2') throw Error('State watch survived its signal.');

      const host = document.createElement('div');
      const template = document.createElement('template');
      template.innerHTML = '<div><form aria-busy="false"><input name="title" value="Draft"></form><button>Run</button></div>';
      document.body.append(host);
      let clicks = 0;
      let cleanups = 0;
      let signal;
      let sends = 0;
      let finish;
      const handle = view(host, template, (root, scope) => {
        root.querySelector('button').addEventListener('click', () => clicks++, { signal: scope });
        form(root.querySelector('form'), (fields, request) => {
          if (fields.get('title') !== 'Draft') throw Error('Native form fields were lost.');
          sends++;
          signal = request;
          return new Promise(resolve => { finish = resolve; });
        }, scope);
        return () => { cleanups++; };
      });
      const editor = handle.root.querySelector('form');
      handle.root.querySelector('button').click();
      editor.requestSubmit();
      editor.requestSubmit();
      handle.stop();
      handle.stop();
      if (cleanups !== 1) throw Error('View cleanup must run exactly once.');
      handle.root.querySelector('button').click();
      finish('saved');
      host.remove();
      await Promise.resolve();
      if (clicks !== 1 || sends !== 1 || host.childElementCount || !signal?.aborted ||
          editor.getAttribute('aria-busy') !== 'false') {
        throw Error('A listener survived teardown or the form submitted twice.');
      }

      const shell = document.createElement('template');
      shell.innerHTML = '<section><div></div></section>';
      const leaf = document.createElement('template');
      leaf.innerHTML = '<p></p>';
      const ended = [];
      let ticks = 0;
      let child;
      let portal;
      const outer = document.createElement('div');
      document.body.append(outer);
      const parentView = view(outer, shell, (root, scope) => {
        child = view(root.querySelector('div'), shell, inner => {
          view(inner.querySelector('div'), leaf, (_, own) => {
            window.addEventListener('contour-tick', () => ticks++, { signal: own });
            return () => ended.push('grandchild');
          });
          return () => ended.push('child');
        });
        portal = view(document.body, leaf, () => () => ended.push('portal'), scope);
        return () => ended.push('parent');
      });
      const sibling = view(parentView.root, leaf, () => () => ended.push('sibling'));
      sibling.stop();
      window.dispatchEvent(new Event('contour-tick'));
      if (ended.join() !== 'sibling' || ticks !== 1) throw Error('Stopping a descendant reached its owner.');
      parentView.stop();
      window.dispatchEvent(new Event('contour-tick'));
      outer.remove();
      if (ticks !== 1 || portal.root.isConnected || ended.sort().join() !== 'child,grandchild,parent,portal,sibling') {
        throw Error('Descendant views must stop once with their owner: ' + ended.join());
      }
      const orphan = view(child.root.querySelector('div'), leaf, () => { throw Error('A view started inside a stopped view.'); });
      if (orphan.root.isConnected || orphan.root.parentNode) throw Error('A view mounted inside a stopped view.');

      let slowSignal;
      let late;
      const results = [];
      const owner = new AbortController();
      const run = load((command, signal) => {
        if (command === 'slow') {
          slowSignal = signal;
          return new Promise(resolve => { late = resolve; });
        }
        if (command === 'error') throw Error('Offline');
        return command;
      }, event => results.push(event), owner.signal);
      const stale = run('slow');
      await waitFor(() => !!late);
      await run('fresh');
      if ((await stale) !== undefined || !slowSignal.aborted) throw Error('Superseded load did not settle promptly.');
      late('too late');
      await run('error');
      const failed = results.at(-1);
      if (failed.status !== 'error' || failed.data !== 'fresh') throw Error('Failed load lost the last result.');
      if (results.some(result => result.data === 'too late')) throw Error('Superseded data was published.');
      owner.abort();
      const size = results.length;
      await run('closed');
      if (results.length !== size) throw Error('Disposed scope accepted a request.');
    });
    await browserCheck('contract-links', 'Public contract links each export to source, API, and demo', async () => {
      const response = await fetch('/contract.json');
      const manifest = await response.json();
      for (const capability of manifest.capabilities) {
        if (!document.querySelector(capability.reference) || !document.querySelector(capability.demo) ||
            !(await fetch(capability.source)).ok) throw Error('Incomplete contract for ' + capability.export);
      }
      const { agentRuntime } = manifest;
      if (!document.querySelector(agentRuntime.demo)) throw Error('Agent runtime demo is missing.');
      for (const key of ['entry', 'reference', 'example']) {
        if (!(await fetch(agentRuntime[key])).ok) throw Error('Missing agent runtime ' + key);
      }
    });
    await check('source-browser', 'Source hierarchy opens exact JavaScript with syntax tokens', async () => {
      await navigate(server.url + '/viewer/#file=legacy%2Fresource.js');
      await evaluate(`(async () => {
        const visible = document.querySelector('#source-code code');
        await (${requireInPage})(() => visible.querySelector('.token.keyword'));
        const manifest = await fetch('./manifest.json').then(response => response.json());
        const file = manifest.files.find(entry => entry.path === 'legacy/resource.js');
        const raw = await fetch(file.raw).then(response => response.text());
        const actual = visible.textContent.replace(/\\s+/g, ' ').trim();
        if (!actual.includes('export function createResource') || !raw.includes('export function createResource') ||
            !document.querySelector('#file-tree').textContent.includes('resource.js')) throw Error('The source explorer did not display the selected file.');
        if (manifest.files.some(entry => /(?:^|\\/)(?:node_modules|dist|\\.git|\\.env)(?:\\/|$)/.test(entry.path))) {
          throw Error('The source index included a generated or private path.');
        }
      })()`);
    });
    await check('agent-isolated-starter', 'Generated starter runs from a directory containing only the app, brief, and runtime', async () => {
      const directory = join(scratch, 'new-app');
      await createStarter(directory);
      assert.deepEqual((await readdir(directory)).sort(), ['AGENTS.md', 'app.js', 'index.html', 'runtime.js']);
      const files = new Map([['/', ['index.html', 'text/html']], ['/app.js', ['app.js', 'text/javascript']],
        ['/runtime.js', ['runtime.js', 'text/javascript']]]);
      const loaded = new Set();
      const http = createServer(async (request, response) => {
        const asset = files.get(request.url);
        if (!asset) { response.writeHead(404).end(); return; }
        loaded.add(request.url);
        response.writeHead(200, { 'Content-Type': asset[1] }).end(await readFile(join(directory, asset[0])));
      });
      await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
      try {
        await navigate(`http://127.0.0.1:${http.address().port}/`);
        await evaluate(`(async () => {
          const form = document.querySelector('main form');
          form.requestSubmit();
          if (document.querySelector('li')) throw Error('Empty form created a task.');
          form.elements.title.value = 'An agent can ship from here';
          form.requestSubmit();
          await (${requireInPage})(() => document.querySelector('li')?.textContent === 'An agent can ship from here');
          if (document.querySelector('output').textContent !== '1 task') throw Error('State failed to publish.');
        })()`);
        assert.deepEqual([...loaded].sort(), ['/', '/app.js', '/runtime.js']);
      } finally {
        await new Promise(resolve => http.close(resolve));
      }
    });
    await check('queue-rendering', 'Queue rendering comparison publishes its measurements and all three queues work', async () => {
      await navigate(server.url + '/#queue-rendering');
      const variants = await evaluate(`(async () => {
        const table = document.querySelector('#queue-rendering-table');
        await (${requireInPage})(() => table.querySelectorAll('tbody tr').length === 3);
        return [...table.querySelectorAll('tbody a')].map(link => link.href);
      })()`);
      assert.equal(variants.length, 3);
      for (const variant of variants) {
        await navigate(variant);
        await evaluate(`(async () => {
          const panel = await window.fixture;
          const filter = panel.root.querySelector('#filter');
          filter.value = 'Studio';
          filter.dispatchEvent(new Event('input', { bubbles: true }));
          await (${requireInPage})(() => panel.root.querySelectorAll('li:not([hidden])').length === 25);
          const form = panel.root.querySelector('form');
          form.elements.title.value = 'Studio review';
          form.requestSubmit();
          await (${requireInPage})(() => panel.root.querySelector('li[data-id="250"]:not([hidden]) span')?.textContent === 'Studio review');
          panel.stop();
          if (panel.root.isConnected) throw Error('Stopping the queue left its view connected.');
        })()`);
      }
    });
  });

  // The framework's intent: the same 250-task queue ships less JavaScript, becomes usable sooner and costs
  // less CPU than React and Svelte. Each run also fails if the queue loses a draft, focus, or row identity.
  await check('performance-intent', 'The 250-task queue stays smaller and faster in Contour than in React and Svelte', async () => {
    const coreBudget = 2560;
    assert(build.gzip <= coreBudget, `The core runtime is ${build.gzip} B gzip; the budget is ${coreBudget} B.`);
    const sizes = JSON.parse(await readFile(join(root, 'dist/sizes.json'), 'utf8'));
    const engines = ['contour', 'react', 'svelte'];
    const runs = Object.fromEntries(engines.map(engine => [engine, []]));
    for (let round = 0; round < 3; round++) {
      for (const engine of [...engines.slice(round), ...engines.slice(0, round)]) {
        runs[engine].push(await measureChrome(`${server.url}/fixtures/?engine=${engine}`, scratch));
      }
    }
    const median = values => values.sort((a, b) => a - b)[1];
    performance = Object.fromEntries(engines.map(engine => [engine, { gzipBytes: sizes[engine].gzip,
      readyMs: median(runs[engine].map(run => run.readyMs)),
      interactionCpuMs: median(runs[engine].map(run => run.interactionCpuMs)) }]));
    for (const metric of ['gzipBytes', 'readyMs', 'interactionCpuMs']) {
      for (const other of ['react', 'svelte']) {
        const ours = performance.contour[metric], theirs = performance[other][metric];
        assert(ours < theirs, `${metric}: Contour ${ours.toFixed(2)} is not below ${other} ${theirs.toFixed(2)}.`);
      }
    }
  });

  await check('contract-coverage', 'Every public primitive has a passing check', () => {
    for (const capability of contract.capabilities) {
      assert(checks.some(result => result.id === capability.check && result.status === 'pass'), capability.export);
    }
  });

  const receipt = { runtimeHash: build.sha256, agentRuntimeHash: build.agentRuntime.sha256,
    showcaseHash: build.showcaseHash, generatedAt: new Date().toISOString(), browser, checks, performance };
  const payload = JSON.stringify(receipt, null, 2) + '\n';
  for (const location of [join(root, 'records'), join(root, 'dist')]) {
    await mkdir(location, { recursive: true });
    const staging = join(location, `.verification-${process.pid}.json`);
    await writeFile(staging, payload);
    await rename(staging, join(location, 'verification.json'));
  }
  if (checks.some(result => result.status === 'fail')) process.exitCode = 1;
} finally {
  await server.close();
  await rm(scratch, { recursive: true, force: true });
}
