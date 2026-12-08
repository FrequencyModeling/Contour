const engines = ['contour', 'react', 'svelte'];
const pretty = { contour: 'Contour', react: 'React', svelte: 'Svelte' };
const kib = value => value === undefined ? '—' : `${(value / 1024).toFixed(1)} KiB`;
const ms = value => value === undefined ? '—' : `${value.toFixed(2)} ms`;
const mib = value => value === undefined ? '—' : `${(value / 1048576).toFixed(1)} MiB`;

function table(id, headers, records) {
  const target = document.getElementById(id);
  const head = document.createElement('thead');
  const body = document.createElement('tbody');
  function row(values, parent) {
    const tr = parent.insertRow();
    values.forEach((value, index) => {
      const heading = parent === head || index === 0;
      const cell = document.createElement(heading ? 'th' : 'td');
      if (heading) cell.scope = parent === head ? 'col' : 'row';
      if (Array.isArray(value) && value[1]) {
        const link = document.createElement('a');
        link.textContent = value[0];
        link.href = value[1];
        cell.append(link);
      } else {
        cell.textContent = Array.isArray(value) ? value[0] : value;
      }
      tr.append(cell);
    });
  }
  row(headers, head);
  records.forEach(values => row(values, body));
  target.replaceChildren(head, body);
}

async function json(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

const description = document.getElementById('run');
const runtime = document.getElementById('runtime-size');
const runtimeData = json('./runtime.json');
runtimeData.then(size => {
  runtime.textContent = `${kib(size.gzip)} gzip for the full runtime`;
}).catch(() => { runtime.textContent = 'Runtime size unavailable'; });
const agentSize = document.getElementById('agent-runtime-size');
runtimeData.then(({ agentRuntime }) => {
  const share = (100 * agentRuntime.raw / agentRuntime.coreSourceBytes).toFixed(2);
  agentSize.textContent = `${kib(agentRuntime.raw)} authored JavaScript · ${share}% of the original source size`;
}).catch(() => { agentSize.textContent = 'Runtime size unavailable'; });

const queueStatus = document.getElementById('queue-rendering-status');
json('./queue-rendering/measurements.json').then(({ sizes, summaries, rounds }) => {
  const variants = [['contour', 'Reconcile'], ['targeted', 'Targeted update'], ['direct', 'Direct']];
  const webkit = summaries['WebKit 5000'];
  const chrome = summaries['Chrome 5000'];
  table('queue-rendering-table', ['Implementation', 'JS gzip', 'WebKit mount', 'Chrome interaction CPU', 'Chrome JS heap above blank'],
    variants.map(([key, label]) => {
      const heap = chrome?.[key]?.heapDelta;
      return [
        [label, `./queue-rendering/?engine=${key}`],
        `${sizes[key].gzip.toLocaleString()} B`,
        ms(webkit?.[key]?.mountMs),
        ms(chrome?.[key]?.interactionCpuMs),
        heap === undefined ? '—' : `${(heap / 1048576).toFixed(2)} MiB`,
      ];
    }));
  queueStatus.textContent = `Medians from ${rounds} fresh runs per implementation and engine with 5,000 tasks.`;
}).catch(() => { queueStatus.textContent = 'Queue rendering unavailable.'; });

const parityStatus = document.getElementById('parity-status');
Promise.all([json('./parity.json'), json('./contract.json')]).then(([parity, { agentRuntime }]) => {
  const edition = new Map(agentRuntime.capabilities.map(row => [row.name, row.approach]));
  table('parity-table', ['Capability', 'Contour', 'Agent runtime', 'React', 'Svelte'],
    parity.rows.map(([name, core, ...other]) => [name, core, edition.get(name), ...other]));
  parityStatus.textContent = parity.scope;
}).catch(() => { parityStatus.textContent = 'Capability comparison unavailable.'; });

const verification = document.getElementById('verification-summary');
const checks = document.getElementById('verification-checks');
Promise.all([runtimeData, json('./verification.json')]).then(([size, receipt]) => {
  if (receipt.runtimeHash !== size.sha256 || receipt.showcaseHash !== size.showcaseHash) {
    verification.textContent = 'This runtime or workbench differs from the last verified build. Run npm run verify to qualify it.';
    return;
  }
  const passed = receipt.checks.filter(check => check.status === 'pass').length;
  verification.textContent = `${passed} of ${receipt.checks.length} checks passed in ${receipt.browser}. Runtime ${size.sha256.slice(0, 12)}. ${new Date(receipt.generatedAt).toLocaleString()}.`;
  for (const check of receipt.checks) {
    const item = document.createElement('li');
    item.textContent = `${check.status === 'pass' ? 'Pass' : 'Fail'} · ${check.name}${check.error ? ` · ${check.error}` : ''}`;
    item.dataset.status = check.status;
    checks.append(item);
  }
}).catch(() => { verification.textContent = 'No build verification receipt is available yet.'; });


try {
  const sizes = await json('./sizes.json');
  table('size', ['Implementation', 'Minified', 'Gzip', 'Brotli'], engines.map(engine => {
    const data = sizes[engine];
    return [pretty[engine], kib(data.raw), kib(data.gzip), kib(data.brotli)];
  }));
  const parts = [...new Set(engines.flatMap(engine => Object.keys(sizes[engine].moduleBytes)))];
  table('parts', ['Component', ...engines.map(engine => pretty[engine])],
    parts.map(part => [part, ...engines.map(engine => kib(sizes[engine].moduleBytes[part]))]));
  const receipt = await json('./measurements.json');
  const select = document.getElementById('browser');
  for (const name of Object.keys(receipt.summary)) {
    select.append(new Option(name, name));
  }
  const metrics = [
    ['Initial mount', 'mountMs', ms], ['First usable DOM', 'readyMs', ms],
    ['First settled frame proxy', 'frameMs', ms],
    ['Filter and restore', 'filterMs', ms], ['Single row update', 'updateMs', ms],
    ['Add task', 'addMs', ms], ['Unmount', 'disposeMs', ms],
    ['Mounted JavaScript heap', 'heapBytes', mib], ['JavaScript heap above blank', 'heapDelta', mib],
    ['Mounted renderer RSS above blank', 'rendererRssDelta', mib],
    ['Interaction CPU time', 'interactionCpuMs', ms],
  ];
  function show() {
    const result = receipt.summary[select.value];
    table('time', ['Median', ...engines.map(engine => pretty[engine])],
      metrics.filter(([, key]) => engines.some(engine => result[engine]?.[key] !== undefined))
        .map(([label, key, format]) => [label, ...engines.map(engine => format(result[engine]?.[key]))]));
  }
  show();
  select.addEventListener('change', show);
  description.textContent = `${receipt.machine}. ${receipt.rounds} runs per implementation and browser. Each run checked focus, draft text, row identity, and task creation.`;
  document.getElementById('memory').textContent = 'Memory figures are process or engine measurements on the mounted fixture. Interaction timings end when the expected DOM change is observable.';
} catch (error) {
  description.textContent = `Run data unavailable (${error.message}). Open a fixture to try the interface.`;
}
