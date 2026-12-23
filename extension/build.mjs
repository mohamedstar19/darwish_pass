// Bundles the extension into dist/ (load it in Chrome/Edge via "Load unpacked").
import { build } from 'esbuild';
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesIn, zip } from './zip.mjs';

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
for (const d of ['icons', '_locales']) cpSync(path.join(here, 'src', d), path.join(out, d), { recursive: true });

// The package for the Chrome Web Store. Same code, without webRequest: it only names the reason when the
// server can't be reached, and it is one of the permissions that make the store's review slower.
const manifest = JSON.parse(readFileSync(path.join(out, 'manifest.json'), 'utf8'));
const forStore = { ...manifest, permissions: manifest.permissions.filter((p) => p !== 'webRequest') };
const files = filesIn(out).map((f) => (f.name === 'manifest.json' ? { ...f, data: Buffer.from(JSON.stringify(forStore, null, 2)) } : f));
const storeDir = path.join(here, 'out');
mkdirSync(storeDir, { recursive: true });
for (const f of readdirSync(storeDir)) if (/^darwish-pass-chrome-web-store-.*\.zip$/.test(f)) rmSync(path.join(storeDir, f));
const storeZip = path.join(storeDir, `darwish-pass-chrome-web-store-${manifest.version}.zip`);
writeFileSync(storeZip, zip(files));
console.log('extension built in', out, 'for', server);
console.log('store package:', storeZip);
