// Serves the content-script test page: node test/harness-server.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const files = {
  '/': [path.join(here, 'harness/index.html'), 'text/html'],
  '/mock.js': [path.join(here, 'harness/mock.js'), 'text/javascript'],
  '/content.js': [path.join(here, '../dist/content.js'), 'text/javascript'],
  '/popup': [path.join(here, 'harness/popup.html'), 'text/html'],
  '/popup.js': [path.join(here, '../dist/popup.js'), 'text/javascript'],
  '/popup.css': [path.join(here, '../dist/popup.css'), 'text/css'],
};
const port = Number(process.argv[2] ?? process.env.PORT ?? 3061);
createServer(async (req, res) => {
  const f = files[new URL(req.url, 'http://x').pathname];
  if (!f) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': f[1], 'cache-control': 'no-store' }).end(await readFile(f[0]));
}).listen(port, '127.0.0.1', () => console.log(`harness on http://127.0.0.1:${port}`));
