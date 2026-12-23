// Writes src/lib/brand-icons.ts: the icon of every company in src/lib/brands.ts.
//   node web/scripts/brand-icons.mjs <simple-icons folder> [older simple-icons folder…]
// Get a folder with `npm pack simple-icons@<version>` and unpack it. Icons missing from the first
// are taken from the next. The logos belong to their owners; they are used only to tell a person
// which company one of their own accounts is with.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/lib');
const { BRANDS } = await import(pathToFileURL(path.join(src, 'brands.ts')));
const sets = [];
for (const dir of process.argv.slice(2)) {
  const mod = await import(pathToFileURL(path.resolve(dir, 'index.mjs')));
  sets.push(new Map(Object.values(mod).filter((i) => i?.slug).map((i) => [i.slug, i])));
}
const missing = [];
const lines = BRANDS.flatMap(({ id }) => {
  const icon = sets.map((s) => s.get(id)).find(Boolean);
  if (!icon) return missing.push(id), [];
  return [`  ${JSON.stringify(id)}: ['#${icon.hex.toLowerCase()}', '${icon.path}'],`];
});
if (missing.length) throw new Error('No icon for: ' + missing.join(', '));
writeFileSync(
  path.join(src, 'brand-icons.ts'),
  `// Made by scripts/brand-icons.mjs from Simple Icons (https://simpleicons.org, CC0). Don't edit by hand.
// Company color and the path of its logo in a 24×24 box.
export const BRAND_ICONS: Record<string, [color: string, path: string]> = {
${lines.join('\n')}
};
`,
);
console.log(lines.length, 'icons');
