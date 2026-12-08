#!/usr/bin/env node
import { copyFile, mkdir, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const source = new URL('../src/', import.meta.url);
export async function createStarter(destination) {
  await mkdir(destination);
  for (const name of ['index.html', 'app.js', 'AGENTS.md']) {
    await copyFile(new URL(`starter/${name}`, source), join(destination, name));
  }
  await copyFile(new URL('index.js', source), join(destination, 'runtime.js'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(process.argv[1])).href) {
  if (process.argv.length !== 3) throw new Error('Usage: contour-agent-starter NEW_DIRECTORY');
  const destination = resolve(process.argv[2]);
  await createStarter(destination);
  console.log(destination);
}
