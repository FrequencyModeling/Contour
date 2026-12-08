import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, extname, resolve, sep } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = resolve(root, 'dist');
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8', '.ts': 'text/plain; charset=utf-8', '.webp': 'image/webp', '.woff2': 'font/woff2' };

export async function serve(port = 0) {
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      let filename = decodeURIComponent(url.pathname);
      if (filename.endsWith('/')) filename += 'index.html';
      const file = resolve(dist, '.' + filename);
      if (!file.startsWith(dist + sep)) {
        response.writeHead(404).end();
        return;
      }
      const body = await readFile(file);
      response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store' });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 400).end();
    }
  });
  await new Promise((listening, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', listening);
  });
  return { url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done, reject) => server.close(error => error ? reject(error) : done())) };
}

if (import.meta.main) {
  const server = await serve(Number(process.argv[2] ?? 4317));
  console.log(server.url);
}
