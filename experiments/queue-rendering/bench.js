import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromeVersion, measureChrome } from '../../tools/chrome.js';
import { serve } from '../../tools/serve.js';

const exec = promisify(execFile);
const variants = ['contour', 'targeted', 'direct'];
const rounds = Number(process.argv[2] ?? 5);
const browsers = process.argv.length > 3 ? process.argv.slice(3) : ['WebKit', 'Chrome'];
if (!Number.isInteger(rounds) || rounds < 1 || browsers.some(browser => !['Chrome', 'WebKit'].includes(browser))) {
  throw new Error('Usage: node bench.js [positive round count] [WebKit] [Chrome]');
}

const sizes = JSON.parse(await readFile(new URL('../../dist/queue-rendering/sizes.json', import.meta.url)));
const scratch = await mkdtemp(join(tmpdir(), 'contour-queue-'));
const probe = join(scratch, 'webkit');
const server = await serve();
const read = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).trim();
const median = values => {
  const sorted = values.toSorted((a, b) => a - b);
  const index = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[index] : (sorted[index - 1] + sorted[index]) / 2;
};
const summaries = {}, samples = [], versions = {};

try {
  if (browsers.includes('WebKit')) {
    await exec('swiftc', ['-parse-as-library', '-O', fileURLToPath(new URL('../../tools/webkit.swift', import.meta.url)), '-o', probe]);
    versions.WebKit = read('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleVersion', '/System/Library/Frameworks/WebKit.framework/Resources/Info.plist']);
  }
  if (browsers.includes('Chrome')) versions.Chrome = chromeVersion();

  for (const browser of browsers) {
    for (const rows of [250, 5000]) {
      for (let round = 0; round < rounds; round++) {
        for (const variant of variants.map((_, index) => variants[(index + round) % variants.length])) {
          const url = `${server.url}/queue-rendering/?engine=${variant}&rows=${rows}&bench=1`;
          const run = browser === 'Chrome'
            ? await measureChrome(url, scratch)
            : JSON.parse((await exec(probe, [url], { timeout: 20000 })).stdout);
          samples.push({ browser, rows, variant, run });
          console.log(browser, rows, variant, 'mount', run.mountMs.toFixed(2), 'ms');
        }
      }
      const summary = Object.fromEntries(variants.map(variant => {
        const values = samples.filter(row => row.browser === browser && row.rows === rows && row.variant === variant)
          .map(row => row.run);
        const metrics = {};
        for (const field of ['mountMs', 'readyMs', 'frameMs', 'addMs', 'disposeMs', 'heapDelta', 'rendererRssDelta', 'interactionCpuMs']) {
          if (values.every(run => Number.isFinite(run[field]))) metrics[field] = median(values.map(run => run[field]));
        }
        metrics.filterMs = median(values.map(run => median(run.filtersMs)));
        metrics.toggleMs = median(values.map(run => median(run.updatesMs)));
        return [variant, metrics];
      }));
      summaries[`${browser} ${rows}`] = summary;
      console.table(summary);
    }
  }

  const receipt = {
    date: new Date().toISOString(), rounds, versions,
    machine: `${read('sysctl', ['-n', 'hw.model'])}, macOS ${read('sw_vers', ['-productVersion'])}`,
    sizes, summaries, samples,
  };
  await writeFile(new URL('measurements.json', import.meta.url), JSON.stringify(receipt, null, 2) + '\n');
} finally {
  await server.close();
  await rm(scratch, { recursive: true, force: true });
}
