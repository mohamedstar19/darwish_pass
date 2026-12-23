// Android's unlock pattern: dots 1-9 counted from the top left, row by row, in the order the
// finger visits them ("14789"). The same rules as the phone's own lock screen.

export const MIN_DOTS = 4;

/** Column and row (0-2) of a dot. */
export const dotAt = (n: string | number) => ({ col: (Number(n) - 1) % 3, row: Math.floor((Number(n) - 1) / 3) });

/** Each dot at most once, at least four of them, nothing else. */
export const isPattern = (p: string | undefined): p is string => /^[1-9]{4,9}$/.test(p ?? '') && new Set(p).size === p!.length;

/**
 * The pattern after the finger reaches one more dot. A dot already used changes nothing, and an
 * unused dot lying exactly on the way is taken first, as Android does (1 then 3 gives 1, 2, 3).
 */
export function addDot(pattern: string, dot: number): string {
  if (dot < 1 || dot > 9 || pattern.includes(String(dot))) return pattern;
  const last = pattern.at(-1);
  if (last) {
    const a = dotAt(last);
    const b = dotAt(dot);
    const col = (a.col + b.col) / 2;
    const row = (a.row + b.row) / 2;
    const between = Number.isInteger(col) && Number.isInteger(row) ? String(row * 3 + col + 1) : '';
    if (between && !pattern.includes(between)) pattern += between;
  }
  return pattern + dot;
}

const TEXT = /^Pattern \(dots 1-9 from the top left\): ([1-9](?:-[1-9])*)$/m;

/** A line people can read in an exported file, and that an import reads back. */
export const patternText = (p: string) => `Pattern (dots 1-9 from the top left): ${[...p].join('-')}`;

/** Takes the pattern out of notes written with patternText. */
export function patternFromText(notes: string): { pattern?: string; notes: string } {
  const m = TEXT.exec(notes);
  const pattern = m?.[1].replaceAll('-', '');
  if (!m || !isPattern(pattern)) return { notes };
  return { pattern, notes: notes.replace(m[0], '').trim() };
}
