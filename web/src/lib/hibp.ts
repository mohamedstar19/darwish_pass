import { hex, utf8 } from './encoding';

/**
 * Have I Been Pwned "range" lookup with k-anonymity: only the first 5 hex characters of the
 * SHA-1 hash leave the device, never the password or its full hash. Padding hides the
 * response size. Returns how many times the password appears in known breaches.
 */
export async function pwnedCount(password: string, fetchImpl: typeof fetch = fetch): Promise<number> {
  const digest = hex(new Uint8Array(await crypto.subtle.digest('SHA-1', utf8(password)))).toUpperCase();
  const prefix = digest.slice(0, 5);
  const suffix = digest.slice(5);
  const res = await fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
    headers: { 'Add-Padding': 'true' },
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
  });
  if (!res.ok) throw new Error('hibp-' + res.status);
  const body = await res.text();
  for (const line of body.split('\n')) {
    const [s, count] = line.trim().split(':');
    if (s === suffix) return Number(count) || 0;
  }
  return 0;
}
