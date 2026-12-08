import { createHash } from 'node:crypto';
import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import Prism from 'prismjs';
import loadLanguages from 'prismjs/components/index.js';

const languages = {
  '.js': 'javascript', '.mjs': 'javascript', '.jsx': 'jsx', '.ts': 'typescript',
  '.css': 'css', '.html': 'markup', '.svelte': 'markup', '.json': 'json',
  '.md': 'markdown', '.swift': 'swift', '.lt': 'plain',
};
loadLanguages([...new Set(Object.values(languages))].filter(language => language !== 'plain'));
const folders = ['src', 'legacy', 'slice', 'workbench', 'tools', 'records', 'fixtures', 'experiments/queue-rendering', 'viewer'];
const rootFiles = ['README.md', 'ISSUES.md', 'package.json', 'package-lock.json'];

async function list(root, relative) {
  const entries = await readdir(join(root, relative), { withFileTypes: true });
  const branches = await Promise.all(entries.filter(entry => !entry.name.startsWith('.') && entry.name !== 'node_modules').map(entry => {
    const path = `${relative}/${entry.name}`;
    if (entry.isDirectory()) return list(root, path);
    return entry.isFile() && languages[extname(path)] ? [path] : [];
  }));
  return branches.flat();
}

export async function buildSourceBrowser(root, output) {
  const source = join(output, 'viewer');
  const code = join(source, 'files');
  await mkdir(code, { recursive: true });
  for (const file of ['index.html', 'viewer.css', 'viewer.js']) {
    await writeFile(join(source, file), await readFile(join(root, 'viewer', file)));
  }
  const paths = [...rootFiles, ...(await Promise.all(folders.map(folder => list(root, folder)))).flat()].sort();
  const files = [];
  for (const path of paths) {
    const text = await readFile(join(root, path), 'utf8');
    const sha256 = createHash('sha256').update(text).digest('hex');
    const language = languages[extname(path)];
    const raw = `files/${sha256}.txt`;
    const highlighted = `files/${sha256}-${language}.html`;
    await Promise.all([
      writeFile(join(source, raw), text),
      writeFile(join(source, highlighted), Prism.highlight(text, Prism.languages[language], language)),
    ]);
    files.push({ path, language, lines: text ? text.replace(/\n$/, '').split('\n').length : 0,
      bytes: Buffer.byteLength(text), highlighted, raw, sha256 });
  }
  const manifest = { schemaVersion: 1, files };
  await writeFile(join(source, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}
