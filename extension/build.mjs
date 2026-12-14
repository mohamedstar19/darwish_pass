// Bundles the extension into dist/ (load it in Chrome/Edge via "Load unpacked").
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'dist');
rmSync(out, { recursive: true, force: true });
mkdirSync(out);

// The server the extension signs in to. Users never type it: DP_SERVER=https://… npm run build for another one.
const server = new URL(process.env.DP_SERVER ?? 'https://pass.darwish-tech.com').origin;
const common = {
  bundle: true,
  target: 'chrome116',
  logLevel: 'warning',
  legalComments: 'none',
  define: { __DP_SERVER__: JSON.stringify(server) },
};
await build({ ...common, entryPoints: { background: 'src/background.ts', popup: 'src/popup.ts' }, outdir: out, format: 'esm' });
// Content scripts cannot be ES modules.
await build({ ...common, entryPoints: { content: 'src/content.ts' }, outdir: out, format: 'iife' });

for (const f of ['manifest.json', 'popup.html', 'popup.css']) copyFileSync(path.join(here, 'src', f), path.join(out, f));
copyFileSync(path.join(here, '..', 'web', 'public', 'icon-192.png'), path.join(out, 'icon-48.png'));
copyFileSync(path.join(here, '..', 'web', 'public', 'icon-512.png'), path.join(out, 'icon-128.png'));
console.log('extension built in', out, 'for', server);
