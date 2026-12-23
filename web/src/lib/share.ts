import { decryptJson, encryptJson, importVaultKey } from '../crypto/vault-crypto';
import { b64, randomBytes, unb64 } from './encoding';
import type { CustomField, ItemData, ItemType } from '../types';

/** How long a share link works, in ms. The server accepts exactly these. */
export const SHARE_EXPIRY = { hour: 60 * 60 * 1000, day: 24 * 60 * 60 * 1000, week: 7 * 24 * 60 * 60 * 1000, month: 30 * 24 * 60 * 60 * 1000 } as const;
export type ShareExpiry = keyof typeof SHARE_EXPIRY;

/** What the person who opens a share link sees: the entry without its history or 2FA key. */
export interface SharedEntry {
  type: ItemType;
  title: string;
  label?: string;
  username?: string;
  password?: string;
  urls?: string[];
  host?: string;
  port?: string;
  protocol?: string;
  ssid?: string;
  security?: string;
  pattern?: string;
  model?: string;
  cardholder?: string;
  cardNumber?: string;
  expiry?: string;
  cvv?: string;
  pin?: string;
  notes?: string;
  fields?: CustomField[];
}

export function shareSnapshot(d: ItemData, opts: { notes: boolean }): SharedEntry {
  const keep: SharedEntry = {
    type: d.type,
    title: d.title,
    label: d.label,
    username: d.username,
    password: d.password,
    urls: d.type === 'login' ? (d.urls ?? []).filter(Boolean) : undefined,
    host: d.host,
    port: d.port,
    protocol: d.protocol,
    ssid: d.ssid,
    security: d.security,
    pattern: d.pattern,
    model: d.model,
    cardholder: d.cardholder,
    cardNumber: d.cardNumber,
    expiry: d.expiry,
    cvv: d.cvv,
    pin: d.pin,
    notes: opts.notes ? d.notes : undefined,
    fields: d.fields?.length ? d.fields : undefined,
  };
  return Object.fromEntries(Object.entries(keep).filter(([, v]) => v !== undefined && v !== '')) as unknown as SharedEntry;
}

const AAD = 'darwish-pass/share';
const toUrlSafe = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromUrlSafe = (s: string) => s.replace(/-/g, '+').replace(/_/g, '/');

/** Encrypt an entry with a fresh key. The key goes only into the link. */
export async function sealShare(entry: SharedEntry): Promise<{ data: string; key: string }> {
  const raw = randomBytes(32);
  const key = await importVaultKey(raw);
  return { data: await encryptJson(key, entry, AAD), key: toUrlSafe(b64(raw)) };
}

export async function openSealed(data: string, keyText: string): Promise<SharedEntry> {
  const raw = unb64(fromUrlSafe(keyText));
  if (raw.length !== 32) throw new Error('bad-key');
  return decryptJson<SharedEntry>(await importVaultKey(raw), data, AAD);
}

/** The key sits after the #, which browsers never send to the server. */
export const shareLink = (origin: string, id: string, key: string) => `${origin.replace(/\/+$/, '')}/s/#${id}.${key}`;

export function parseShareHash(hash: string): { id: string; key: string } | null {
  const m = /^#?([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(hash.trim());
  return m ? { id: m[1], key: m[2] } : null;
}

/** Opens WhatsApp (app or web) with the message ready to send to anyone the user picks. */
export const whatsappLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/** The text phones read from a Wi-Fi QR code to join the network. */
export function wifiQrText(ssid: string, password: string | undefined, security: string | undefined): string {
  const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
  const sec = (security ?? 'WPA2').toUpperCase();
  const type = sec === 'OPEN' || !password ? 'nopass' : sec === 'WEP' ? 'WEP' : 'WPA';
  return `WIFI:T:${type};S:${esc(ssid)};${type === 'nopass' ? '' : `P:${esc(password ?? '')};`};`;
}
