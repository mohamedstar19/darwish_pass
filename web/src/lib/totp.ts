import { base32Decode, type Bytes } from './encoding';

export type TotpAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-512';

export interface TotpConfig {
  secret: Bytes;
  algorithm: TotpAlgorithm;
  digits: number;
  period: number;
  issuer?: string;
  account?: string;
}

/** Accepts an otpauth:// URI or a bare base32 secret. Returns null if it cannot be used. */
export function parseTotp(input: string | undefined): TotpConfig | null {
  const text = (input ?? '').trim();
  if (!text) return null;
  if (/^otpauth:\/\//i.test(text)) {
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      return null;
    }
    if (url.hostname.toLowerCase() !== 'totp') return null;
    const secret = base32Decode(url.searchParams.get('secret') ?? '');
    if (!secret || secret.length === 0) return null;
    const algo = (url.searchParams.get('algorithm') ?? 'SHA1').toUpperCase().replace('SHA', 'SHA-');
    const algorithm = (['SHA-1', 'SHA-256', 'SHA-512'].includes(algo) ? algo : 'SHA-1') as TotpAlgorithm;
    const digits = Number(url.searchParams.get('digits') ?? 6);
    const period = Number(url.searchParams.get('period') ?? 30);
    const label = decodeURIComponent(url.pathname.replace(/^\//, ''));
    const [issuerFromLabel, account] = label.includes(':') ? label.split(':', 2) : [undefined, label];
    return {
      secret,
      algorithm,
      digits: digits >= 6 && digits <= 10 ? digits : 6,
      period: period >= 10 && period <= 300 ? period : 30,
      issuer: url.searchParams.get('issuer') ?? issuerFromLabel,
      account,
    };
  }
  const secret = base32Decode(text);
  if (!secret || secret.length < 5) return null;
  return { secret, algorithm: 'SHA-1', digits: 6, period: 30 };
}

export async function hotp(secret: Bytes, counter: number, digits = 6, algorithm: TotpAlgorithm = 'SHA-1'): Promise<string> {
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) {
    msg[i] = c & 0xff;
    c = Math.floor(c / 256);
  }
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: algorithm }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const offset = mac[mac.length - 1] & 0x0f;
  const bin =
    ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}

export async function totp(cfg: TotpConfig, now = Date.now()): Promise<{ code: string; remaining: number }> {
  const seconds = Math.floor(now / 1000);
  const counter = Math.floor(seconds / cfg.period);
  const code = await hotp(cfg.secret, counter, cfg.digits, cfg.algorithm);
  return { code, remaining: cfg.period - (seconds % cfg.period) };
}
