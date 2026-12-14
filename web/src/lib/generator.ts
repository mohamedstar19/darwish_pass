import { randomInt, shuffle } from './encoding';
import { WORDS } from './wordlist';

export const LOWER = 'abcdefghijklmnopqrstuvwxyz';
export const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const DIGITS = '0123456789';
export const DEFAULT_SYMBOLS = '!@#$%^&*-_=+?';
export const SAFE_SYMBOLS = '!@#%*-_+=';
const AMBIGUOUS = new Set('Il1O0o|`\'"');

export interface PasswordOptions {
  length: number;
  lower: boolean;
  upper: boolean;
  digits: boolean;
  symbols: boolean;
  symbolSet: string;
  avoidAmbiguous: boolean;
  minDigits: number;
  minSymbols: number;
  startWithLetter: boolean;
}

export interface PassphraseOptions {
  words: number;
  separator: string;
  capitalize: boolean;
  includeNumber: boolean;
}

export const DEFAULT_PASSWORD: PasswordOptions = {
  length: 20,
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
  symbolSet: DEFAULT_SYMBOLS,
  avoidAmbiguous: true,
  minDigits: 2,
  minSymbols: 2,
  startWithLetter: false,
};

export const DEFAULT_PASSPHRASE: PassphraseOptions = {
  words: 5,
  separator: '-',
  capitalize: true,
  includeNumber: true,
};

/** Ready-made settings for common situations. */
export const PRESETS: Record<string, Partial<PasswordOptions>> = {
  strong: { length: 20, lower: true, upper: true, digits: true, symbols: true, symbolSet: DEFAULT_SYMBOLS, avoidAmbiguous: true, minDigits: 2, minSymbols: 2, startWithLetter: false },
  // Routers, Wi-Fi, CCTV/DVR and older devices often reject some symbols or a leading symbol.
  device: { length: 16, lower: true, upper: true, digits: true, symbols: true, symbolSet: SAFE_SYMBOLS, avoidAmbiguous: true, minDigits: 2, minSymbols: 1, startWithLetter: true },
  wifi: { length: 14, lower: true, upper: true, digits: true, symbols: false, avoidAmbiguous: true, minDigits: 3, minSymbols: 0, startWithLetter: true },
  max: { length: 40, lower: true, upper: true, digits: true, symbols: true, symbolSet: '!@#$%^&*()-_=+[]{};:,.<>/?~', avoidAmbiguous: false, minDigits: 3, minSymbols: 3, startWithLetter: false },
};

function pool(chars: string, avoidAmbiguous: boolean): string {
  const unique = Array.from(new Set(chars));
  return (avoidAmbiguous ? unique.filter((c) => !AMBIGUOUS.has(c)) : unique).join('');
}

function pick(chars: string): string {
  return chars[randomInt(chars.length)];
}

export function passwordPools(o: PasswordOptions) {
  return {
    lower: o.lower ? pool(LOWER, o.avoidAmbiguous) : '',
    upper: o.upper ? pool(UPPER, o.avoidAmbiguous) : '',
    digits: o.digits ? pool(DIGITS, o.avoidAmbiguous) : '',
    symbols: o.symbols ? pool(o.symbolSet || DEFAULT_SYMBOLS, o.avoidAmbiguous) : '',
  };
}

export function generatePassword(o: PasswordOptions): string {
  const p = passwordPools(o);
  const all = p.lower + p.upper + p.digits + p.symbols;
  if (!all) throw new Error('no-charset');
  const length = Math.min(128, Math.max(4, Math.floor(o.length)));

  const required: string[] = [];
  if (p.lower) required.push(pick(p.lower));
  if (p.upper) required.push(pick(p.upper));
  for (let i = 0; i < Math.max(p.digits ? 1 : 0, p.digits ? o.minDigits : 0); i++) required.push(pick(p.digits));
  for (let i = 0; i < Math.max(p.symbols ? 1 : 0, p.symbols ? o.minSymbols : 0); i++) required.push(pick(p.symbols));
  const req = required.slice(0, length);

  const chars = [...req];
  while (chars.length < length) chars.push(pick(all));
  shuffle(chars);

  const letters = p.lower + p.upper;
  if (o.startWithLetter && letters && !letters.includes(chars[0])) {
    const idx = chars.findIndex((c) => letters.includes(c));
    if (idx > 0) [chars[0], chars[idx]] = [chars[idx], chars[0]];
    else chars[0] = pick(letters);
  }
  return chars.join('');
}

export function passwordEntropy(o: PasswordOptions): number {
  const p = passwordPools(o);
  const size = (p.lower + p.upper + p.digits + p.symbols).length;
  return size ? Math.floor(o.length * Math.log2(size)) : 0;
}

export function generatePassphrase(o: PassphraseOptions): string {
  const count = Math.min(12, Math.max(3, Math.floor(o.words)));
  const words = Array.from({ length: count }, () => {
    const w = WORDS[randomInt(WORDS.length)];
    return o.capitalize ? w[0].toUpperCase() + w.slice(1) : w;
  });
  if (o.includeNumber) {
    const i = randomInt(words.length);
    words[i] = words[i] + randomInt(10);
  }
  return words.join(o.separator);
}

export function passphraseEntropy(o: PassphraseOptions): number {
  const bits = o.words * Math.log2(WORDS.length) + (o.includeNumber ? Math.log2(10 * o.words) : 0);
  return Math.floor(bits);
}

export function generatePin(length: number): string {
  const n = Math.min(32, Math.max(4, Math.floor(length)));
  return Array.from({ length: n }, () => DIGITS[randomInt(10)]).join('');
}
