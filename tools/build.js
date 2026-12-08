import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { basename, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { compile } from 'svelte/compiler';
import { buildSourceBrowser } from './build-source.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'dist');
const fixtures = resolve(output, 'fixtures');
const engines = ['contour', 'react', 'svelte'];
await mkdir(fixtures, { recursive: true });

function category(id) {
  const svelte = '/node_modules/svelte/src/internal/client/';
  if (id.includes(svelte + 'reactivity/')) return 'Svelte reactivity';
  if (id.includes(svelte + 'dom/')) return 'Svelte DOM and events';
  if (id.includes('/node_modules/svelte/')) return 'Svelte other runtime';
  const dependency = id.match(/\/node_modules\/(react-dom|react|scheduler)\//)?.[1];
  if (dependency) return dependency;
  if (id.includes('/node_modules/')) return 'other dependencies';
  if (id.endsWith('/model.js')) return 'shared queue model';
  if (id.endsWith('/driver.js')) return 'shared benchmark driver';
  if (id.endsWith('/src/index.js')) return 'Contour runtime';
  return 'UI implementation and entry';
}

async function bundle(entry) {
  const product = await build({
    root,
    configFile: false,
    logLevel: 'warn',
    plugins: [{
      name: 'compile-fixture-svelte',
      transform(source, id) {
        if (!id.endsWith('.svelte')) return;
        const compiled = compile(source, { filename: relative(root, id), generate: 'client' });
        return { code: compiled.js.code, map: compiled.js.map };
      },
    }],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      write: false,
      minify: 'oxc',
      target: 'safari18',
      rolldownOptions: {
        input: resolve(root, entry),
        preserveEntrySignatures: 'strict',
        output: { comments: false },
      },
    },
  });
  const [bundle] = Array.isArray(product) ? product : [product];
  const [chunk] = bundle.output;
  if (bundle.output.length !== 1 || chunk.type !== 'chunk') {
    throw new Error(`Expected one complete JavaScript bundle for ${entry}`);
  }
  return chunk;
}

function measure(code) {
  return { sha256: createHash('sha256').update(code).digest('hex'), raw: code.length,
    gzip: gzipSync(code).length, brotli: brotliCompressSync(code).length };
}

const bytes = {};
for (const engine of engines) {
  const chunk = await bundle(`fixtures/entry-${engine}.js`);
  const moduleBytes = {};
  for (const [id, module] of Object.entries(chunk.modules)) {
    if (!module.renderedLength) continue;
    const key = category(id);
    moduleBytes[key] = (moduleBytes[key] ?? 0) + module.renderedLength;
  }
  const code = Buffer.from(chunk.code);
  bytes[engine] = { ...measure(code), moduleBytes };
  await writeFile(resolve(fixtures, engine + '.js'), code);
}
await cp(resolve(root, 'fixtures/index.html'), resolve(fixtures, 'index.html'));
const showcaseFiles = ['README.md', 'workbench/index.html', 'workbench/workspace.css', 'workbench/workspace.js', 'workbench/framework.js', 'workbench/guide.css', 'workbench/examples.js', 'workbench/async-demo.js', 'records/parity.json', 'records/contract.json'];
const showcaseHash = createHash('sha256');
const queueSource = resolve(root, 'experiments/queue-rendering');
const queueOutput = resolve(output, 'queue-rendering');
await mkdir(queueOutput, { recursive: true });
const queueSizes = {};
for (const name of ['contour', 'targeted', 'direct']) {
  const code = Buffer.from((await bundle(`experiments/queue-rendering/${name}.js`)).code);
  const { raw, gzip } = measure(code);
  queueSizes[name] = { raw, gzip };
  await writeFile(resolve(queueOutput, name + '.js'), code);
  showcaseHash.update(name).update(code);
}
await writeFile(resolve(queueOutput, 'sizes.json'), JSON.stringify(queueSizes, null, 2) + '\n');
for (const name of ['index.html', 'verify.js', 'measurements.json']) {
  const contents = await readFile(resolve(queueSource, name));
  await writeFile(resolve(queueOutput, name), contents);
  showcaseHash.update(name).update(contents);
}
for (const name of showcaseFiles) {
  showcaseHash.update(name).update('\0').update(await readFile(resolve(root, name)));
  await cp(resolve(root, name), resolve(output, basename(name)));
}
for (const receipt of ['records/verification.json', 'records/measurements.json']) {
  try {
    await cp(resolve(root, receipt), resolve(output, basename(receipt)));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
await cp(resolve(root, 'legacy'), resolve(output, 'legacy'), { recursive: true });
await cp(resolve(root, 'src'), resolve(output, 'src'), { recursive: true });
await cp(resolve(root, 'src/starter'), resolve(output, 'agent-starter'), { recursive: true });
await cp(resolve(root, 'src/index.js'), resolve(output, 'agent-starter/runtime.js'));
showcaseHash.update(JSON.stringify(await buildSourceBrowser(root, output)));
const framework = Buffer.from((await bundle('legacy/index.js')).code);
await writeFile(resolve(output, 'contour.js'), framework);
const coreSources = (await readdir(resolve(root, 'legacy'))).filter(name => name.endsWith('.js'));
const coreSourceBytes = (await Promise.all(coreSources.map(name => readFile(resolve(root, 'legacy', name)))))
  .reduce((bytes, file) => bytes + file.length, 0);
const agentRuntime = measure(await readFile(resolve(output, 'src/index.js')));
const release = { ...measure(framework), showcaseHash: showcaseHash.digest('hex'),
  agentRuntime: { ...agentRuntime, coreSourceBytes } };
await writeFile(resolve(output, 'runtime.json'), JSON.stringify(release, null, 2) + '\n');
await writeFile(resolve(output, 'sizes.json'), JSON.stringify(bytes, null, 2) + '\n');
console.log(JSON.stringify(bytes, null, 2));
