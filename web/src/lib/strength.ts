export type StrengthScore = 0 | 1 | 2 | 3 | 4;

export interface Strength {
  score: StrengthScore;
  bits: number;
  warnings: StrengthWarning[];
}

export type StrengthWarning = 'common' | 'sequence' | 'repeat' | 'short' | 'onlyDigits' | 'personal' | 'year' | 'keyboard';

const COMMON = [
  'password', 'passw0rd', 'admin', 'administrator', 'welcome', 'letmein', 'iloveyou', 'qwerty', 'dragon', 'monkey',
  'football', 'baseball', 'master', 'superman', 'batman', 'sunshine', 'princess', 'shadow', 'trustno1', 'abc123',
  'root', 'toor', 'user', 'guest', 'test', 'default', 'cisco', 'router', 'changeme', 'secret', 'login', 'pass',
  'mohamed', 'mohammed', 'ahmed', 'mahmoud', 'egypt', 'cairo', 'allah', 'love', 'hello', 'freedom', 'whatever',
  'starwars', 'pokemon', 'computer', 'internet', 'samsung', 'iphone', 'google', 'facebook', 'linkedin', 'zxcvbn',
];
const TOP_EXACT = new Set([
  '123456', '123456789', '12345678', '12345', '1234567', '1234567890', '111111', '000000', '123123', '654321',
  '666666', '888888', '121212', '112233', '1q2w3e4r', '1qaz2wsx', 'qwerty123', 'admin123', 'password1', 'admin@123',
  'p@ssw0rd', 'p@ssword', 'aa123456', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'abcd1234', 'a123456', '987654321',
]);
const KEYBOARD_RUNS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1qaz2wsx3edc', 'qazwsx', '1234567890', '0987654321'];

function deLeet(s: string): string {
  return s
    .replace(/@/g, 'a')
    .replace(/4/g, 'a')
    .replace(/3/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/0/g, 'o')
    .replace(/\$/g, 's')
    .replace(/5/g, 's')
    .replace(/7/g, 't');
}

function charsetSize(pw: string): number {
  let size = 0;
  if (/[a-z]/.test(pw)) size += 26;
  if (/[A-Z]/.test(pw)) size += 26;
  if (/[0-9]/.test(pw)) size += 10;
  if (/[^a-zA-Z0-9\u0080-￿]/.test(pw)) size += 33;
  if (/[\u0080-￿]/.test(pw)) size += 60;
  return Math.max(size, 1);
}

/** Lightweight offline estimator. Never sends the password anywhere. */
export function estimateStrength(pw: string, personal: string[] = []): Strength {
  const warnings = new Set<StrengthWarning>();
  if (!pw) return { score: 0, bits: 0, warnings: [] };
  const lower = pw.toLowerCase();
  const leet = deLeet(lower);

  // Repeats and sequences count much less than fresh characters.
  let effective = 0;
  let prevDelta = NaN;
  for (let i = 0; i < pw.length; i++) {
    if (i === 0) {
      effective += 1;
      continue;
    }
    const delta = pw.charCodeAt(i) - pw.charCodeAt(i - 1);
    if (delta === 0) {
      effective += 0.2;
      warnings.add('repeat');
    } else if (Math.abs(delta) === 1 && delta === prevDelta) {
      effective += 0.2;
      warnings.add('sequence');
    } else {
      effective += 1;
    }
    prevDelta = delta;
  }

  for (const run of KEYBOARD_RUNS) {
    for (let len = Math.min(run.length, lower.length); len >= 4; len--) {
      let hit = false;
      for (let s = 0; s + len <= run.length; s++) {
        if (lower.includes(run.slice(s, s + len))) {
          effective -= len * 0.7;
          warnings.add('keyboard');
          hit = true;
          break;
        }
      }
      if (hit) break;
    }
  }

  for (const word of COMMON) {
    if (leet.includes(word)) {
      effective -= word.length * 0.75;
      warnings.add('common');
    }
  }
  for (const raw of personal) {
    const word = raw.trim().toLowerCase();
    if (word.length >= 3 && (lower.includes(word) || leet.includes(deLeet(word)))) {
      effective -= word.length * 0.8;
      warnings.add('personal');
    }
  }
  if (/(19|20)\d\d/.test(pw)) {
    effective -= 2;
    warnings.add('year');
  }
  if (/^\d+$/.test(pw)) warnings.add('onlyDigits');
  if (pw.length < 10) warnings.add('short');

  effective = Math.max(effective, 1);
  let bits = Math.round(effective * Math.log2(charsetSize(pw)));
  if (TOP_EXACT.has(lower) || COMMON.includes(leet)) {
    bits = Math.min(bits, 8);
    warnings.add('common');
  }

  const score: StrengthScore = bits < 28 ? 0 : bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  return { score, bits, warnings: [...warnings] };
}
