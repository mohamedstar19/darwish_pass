// Renders the PWA PNG icons from the same shapes as public/icon.svg (no dependencies).
// Usage: node scripts/make-icons.mjs            (web icons)
//        node scripts/make-icons.mjs --android  (also the Android app's launcher icons)
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const INK = hex('#0E2830');
const BRASS = hex('#D9A441');
const RING = hex('#F3D58E');
const TAG = [[150, 120], [362, 120], [418, 176], [418, 392], [94, 392], [94, 176]];
const LINES = [[176, 300, 336, 300], [296, 300, 296, 344], [336, 300, 336, 330]];

function inConvex(x, y, poly) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    const c = (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
    if (c !== 0) {
      if (sign === 0) sign = Math.sign(c);
      else if (Math.sign(c) !== sign) return false;
    }
  }
  return true;
}
function segDist(x, y, [x1, y1, x2, y2]) {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}
function inRoundRect(x, y, s, r) {
  const cx = Math.min(Math.max(x, r), s - r), cy = Math.min(Math.max(y, r), s - r);
  return Math.hypot(x - cx, y - cy) <= r;
}

/** Colour at a point in the 512 design space, or null for transparent. */
function sample(x, y, { rounded, circle }) {
  if (circle && Math.hypot(x - 256, y - 256) > 256) return null;
  if (rounded ? !inRoundRect(x, y, 512, 112) : x < 0 || y < 0 || x > 512 || y > 512) return null;
  let c = INK;
  if (inConvex(x, y, TAG)) c = BRASS;
  const d = Math.hypot(x - 256, y - 176);
  if (d <= 34) c = INK;
  if (d >= 29 && d <= 39) c = RING;
  if (LINES.some((l) => segDist(x, y, l) <= 13)) c = INK;
  return c;
}

function render(size, { rounded, circle = false, scale = 1 }) {
  const SS = 4;
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          // map pixel to design space; maskable icons shrink the artwork into the safe zone
          const u = ((i + (sx + 0.5) / SS) / size) * 512;
          const v = ((j + (sy + 0.5) / SS) / size) * 512;
          const x = 256 + (u - 256) / scale, y = 256 + (v - 256) / scale;
          const inCircle = !circle || Math.hypot(u - 256, v - 256) <= 256;
          const bg = !rounded && inCircle ? INK : null;
          const c = (inCircle ? sample(x, y, { rounded }) : null) ?? bg;
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            a += 1;
          }
        }
      }
      const k = (j * size + i) * 4;
      const n = SS * SS;
      if (a) {
        px[k] = Math.round(r / a);
        px[k + 1] = Math.round(g / a);
        px[k + 2] = Math.round(b / a);
      }
      px[k + 3] = Math.round((a / n) * 255);
    }
  }
  return png(size, px);
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** favicon.ico holding PNG images (supported by every current browser). */
function ico(sizes) {
  const pngs = sizes.map((n) => render(n, { rounded: true }));
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach((p, i) => {
    const e = 6 + 16 * i;
    head[e] = sizes[i] % 256;
    head[e + 1] = sizes[i] % 256;
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(p.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += p.length;
  });
  return Buffer.concat([head, ...pngs]);
}

const files = {
  'icon-192.png': render(192, { rounded: true }),
  'icon-512.png': render(512, { rounded: true }),
  // Android adaptive icons crop to a circle/squircle: keep the artwork inside the safe zone.
  'icon-maskable-192.png': render(192, { rounded: false, scale: 0.8 }),
  'icon-maskable-512.png': render(512, { rounded: false, scale: 0.8 }),
  // iOS rounds the corners itself and turns transparency black, so this one is square and opaque.
  'apple-touch-icon.png': render(180, { rounded: false, scale: 0.88 }),
  'favicon.ico': ico([16, 32, 48]),
};
for (const [name, data] of Object.entries(files)) writeFileSync(path.join(out, name), data);
console.log('icons written to', out);

if (process.argv.includes('--android')) {
  const res = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'mobile', 'android', 'app', 'src', 'main', 'res');
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    const dir = path.join(res, `mipmap-${d}`);
    writeFileSync(path.join(dir, 'ic_launcher.png'), render(Math.round(48 * k), { rounded: true }));
    writeFileSync(path.join(dir, 'ic_launcher_round.png'), render(Math.round(48 * k), { rounded: false, circle: true, scale: 0.82 }));
    // Adaptive icon layer: 108dp, artwork inside the 66dp safe zone.
    writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), render(Math.round(108 * k), { rounded: false, scale: 0.6 }));
  }
  writeFileSync(
    path.join(res, 'values', 'ic_launcher_background.xml'),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0E2830</color>\n</resources>\n',
  );
  console.log('android launcher icons written to', res);
}
