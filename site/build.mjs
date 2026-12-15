// Prepares the landing site: copies fonts and icons, and packs the browser extension as a zip.
// Run after building the extension: node site/build.mjs
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

// ---- extension zip (stored + deflate, no dependencies) ----
const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};

function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name);
    const packed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const extDist = path.join(root, 'extension', 'dist');
if (existsSync(path.join(extDist, 'manifest.json'))) {
  const files = [];
  const walk = (dir, prefix = '') => {
    for (const f of readdirSync(dir).sort()) {
      const full = path.join(dir, f);
      if (statSync(full).isDirectory()) walk(full, `${prefix}${f}/`);
      else files.push({ name: `darwish-pass-extension/${prefix}${f}`, data: readFileSync(full) });
    }
  };
  walk(extDist);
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
