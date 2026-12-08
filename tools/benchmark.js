import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { serve } from './serve.js';
import { chromeVersion, measureChrome } from './chrome.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const asyncExec = promisify(execFile);
const engines = ['contour', 'react', 'svelte'];
const rounds = Number(process.argv[2] ?? 6);
const names = process.argv.slice(3);
const browsers = names.length ? names : ['WebKit', 'Chrome'];
if (!Number.isInteger(rounds) || rounds < 1 || !browsers.every(name => ['WebKit', 'Chrome'].includes(name))) {
  throw new Error('Usage: npm run bench -- [positive rounds] [WebKit] [Chrome]');
}

function median(values) {
  const order = [...values].sort((a, b) => a - b);
  const middle = Math.floor(order.length / 2);
  return order.length % 2 ? order[middle] : (order[middle - 1] + order[middle]) / 2;
}

const scratch = await mkdtemp(join(tmpdir(), 'contour-bench-'));
const server = await serve();
try {
  const versions = {};
  const probe = join(scratch, 'webkit');
  const readPlatform = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).trim();
  const machine = `${readPlatform('sysctl', ['-n', 'hw.model'])}, macOS ${readPlatform('sw_vers', ['-productVersion'])}`;
  if (browsers.includes('WebKit')) {
    await asyncExec('swiftc', ['-parse-as-library', '-O', join(root, 'tools/webkit.swift'), '-o', probe]);
    versions.WebKit = readPlatform('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleVersion',
      '/System/Library/Frameworks/WebKit.framework/Resources/Info.plist']);
  }
  if (browsers.includes('Chrome')) versions.Chrome = chromeVersion();

  const samples = Object.fromEntries(browsers.map(browser => [browser, Object.fromEntries(engines.map(engine => [engine, []]))]));
  for (let round = 0; round < rounds; round++) {
    const order = engines.map((_, position) => engines[(round + position) % engines.length]);
    if (Math.floor(round / engines.length) % 2) order.reverse();
    for (const browser of browsers) {
      for (const engine of order) {
        const url = `${server.url}/fixtures/?engine=${engine}`;
        const sample = browser === 'Chrome'
          ? await measureChrome(url, scratch)
          : JSON.parse((await asyncExec(probe, [url], { timeout: 15000 })).stdout);
        samples[browser][engine].push(sample);
        console.log(`${browser} · ${round + 1}/${rounds} · ${engine} · ${sample.readyMs.toFixed(1)} ms to usable DOM`);
      }
    }
  }

  const summary = Object.fromEntries(browsers.map(browser => [browser, Object.fromEntries(engines.map(engine => {
    const runs = samples[browser][engine];
    const fields = ['mountMs', 'readyMs', 'frameMs', 'addMs', 'disposeMs', 'heapBytes', 'heapDelta', 'rendererRssDelta', 'interactionCpuMs'];
    const medians = Object.fromEntries(fields.filter(field => runs.every(run => Number.isFinite(run[field])))
      .map(field => [field, median(runs.map(run => run[field]))]));
    return [engine, { ...medians, filterMs: median(runs.map(run => median(run.filtersMs))),
      updateMs: median(runs.map(run => median(run.updatesMs))) }];
  }))]));
  const sizes = JSON.parse(await readFile(join(root, 'dist/sizes.json'), 'utf8'));
  const dependencies = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).devDependencies;
  const receipt = { date: new Date().toISOString(), machine, rounds, versions, dependencies, sizes, summary, samples };
  await writeFile(join(root, 'records/measurements.json'), JSON.stringify(receipt, null, 2) + '\n');
} finally {
  await server.close();
  await rm(scratch, { recursive: true, force: true });
}
