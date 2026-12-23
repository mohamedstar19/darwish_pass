// Prepares the landing site: copies fonts and icons, and packs the browser extension as a zip.
// Run after building the extension: node site/build.mjs
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesIn, zip } from '../extension/zip.mjs';

const site = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(site, '..');
const mod = (p) => path.join(root, 'node_modules', p);

mkdirSync(path.join(site, 'fonts'), { recursive: true });
for (const w of [400, 600, 700]) {
  for (const subset of ['arabic', 'latin']) {
    const f = `ibm-plex-sans-arabic-${subset}-${w}-normal.woff2`;
    copyFileSync(mod(`@fontsource/ibm-plex-sans-arabic/files/${f}`), path.join(site, 'fonts', f));
  }
}
copyFileSync(mod('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2'), path.join(site, 'fonts', 'jetbrains-mono-latin-500-normal.woff2'));

for (const f of ['favicon.ico', 'icon.svg', 'apple-touch-icon.png', 'icon-512.png']) {
  copyFileSync(path.join(root, 'web', 'public', f), path.join(site, f));
}

// ---- browser extension ----
const extDist = path.join(root, 'extension', 'dist');
if (existsSync(path.join(extDist, 'manifest.json'))) {
  const files = filesIn(extDist, 'darwish-pass-extension/');
  // Published as darwish-pass-extension-<version>.zip, with its version next to the download button
  // (extension.json, read by the server). The folder inside keeps one name: Chrome ties an unpacked
  // extension to its folder, so a new folder name would sign people out and lose its settings.
  const { version } = JSON.parse(readFileSync(path.join(extDist, 'manifest.json'), 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error(`extension manifest has no x.y.z version: ${version}`);
  const downloads = path.join(site, 'downloads');
  mkdirSync(downloads, { recursive: true });
  for (const f of readdirSync(downloads)) if (f.endsWith('.zip')) rmSync(path.join(downloads, f));
  const file = `darwish-pass-extension-${version}.zip`;
  writeFileSync(path.join(downloads, file), zip(files));
  writeFileSync(path.join(downloads, 'extension.json'), JSON.stringify({ version, file }) + '\n');
  console.log(`site ready (extension ${version}: downloads/${file}, ${files.length} files)`);
} else {
  console.log('site ready (no extension build found, zip skipped)');
}

// ---- Android app: the newest APK in mobile/out, if one was built ----
const apkDir = path.join(root, 'mobile', 'out');
const apks = existsSync(apkDir)
  ? readdirSync(apkDir)
      .filter((f) => f.endsWith('.apk'))
      .map((f) => path.join(apkDir, f))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  : [];
if (apks.length) {
  // Published as DarwishPass-<version>.apk, so the file on the phone says which version it is.
  // The landing page shows the same number next to its download button (android.json, read by the server).
  const version = /DarwishPass-(\d+\.\d+\.\d+)/.exec(path.basename(apks[0]))?.[1];
  if (!version) throw new Error(`can't read a version from ${path.basename(apks[0])} (expected DarwishPass-<x.y.z>…apk)`);
  const downloads = path.join(site, 'downloads');
  mkdirSync(downloads, { recursive: true });
  for (const f of readdirSync(downloads)) if (f.endsWith('.apk')) rmSync(path.join(downloads, f));
  const file = `DarwishPass-${version}.apk`;
  copyFileSync(apks[0], path.join(downloads, file));
  writeFileSync(path.join(downloads, 'android.json'), JSON.stringify({ version, file }) + '\n');
  console.log(`android app: ${path.basename(apks[0])} → downloads/${file}`);
} else {
  console.log('android app: none built (mobile/out is empty), download link will 404');
}
