import type { ItemData, VaultItem } from '../types';
import { deviceAddress, isPrivateHost, parseUrl, placeKey } from './url';
import { estimateStrength } from './strength';

/** The places (host[:port], phone app or wi-fi SSID) an item's credentials belong to. */
export function itemPlaces(d: ItemData): string[] {
  const keys = new Set<string>();
  if (d.type === 'login') {
    for (const u of d.urls ?? []) {
      const k = placeKey(u);
      if (k) keys.add(k);
    }
  }
  if (d.type === 'device' && d.host?.trim()) {
    const k = placeKey(d.port?.trim() ? `${d.host.trim()}:${d.port.trim()}` : d.host.trim());
    if (k) keys.add(k);
  }
  if (d.type === 'wifi' && d.ssid?.trim()) keys.add('wifi:' + d.ssid.trim().toLowerCase());
  return [...keys];
}

export const normUser = (u: string | undefined) => (u ?? '').trim().toLowerCase();

/**
 * Other entries with the same username at the same address.
 *
 * This only informs the user: such entries are ALWAYS stored separately, each with its own
 * password. Nothing is ever merged or overwritten because a username matches.
 */
export function findSameAccount(items: VaultItem[], draft: ItemData, selfId?: string): VaultItem[] {
  const places = itemPlaces(draft);
  if (!places.length) return [];
  const user = normUser(draft.username);
  return items.filter((it) => {
    if (it.id === selfId || it.data.trashedAt) return false;
    if (draft.type !== 'wifi' && normUser(it.data.username) !== user) return false;
    const other = itemPlaces(it.data);
    return other.some((p) => places.includes(p));
  });
}

/**
 * The secret the security report judges. A phone's lock is left out: a PIN is short by nature,
 * and it only opens the phone in your hand.
 */
export function secretOf(d: ItemData): string {
  if (d.type === 'phone') return '';
  if (d.type === 'card') return d.pin ?? '';
  return d.password ?? '';
}

export interface SecurityReport {
  weak: VaultItem[];
  reused: VaultItem[][];
  old: VaultItem[];
  unlabeled: VaultItem[][];
  /** Passwords devices ship with (admin, 1234…), or the username / network name again. */
  defaults: VaultItem[];
  /** Logins whose address is plain http:// on the internet. */
  insecure: VaultItem[];
  /** Past the "remind me to change it" date the user set. */
  due: VaultItem[];
  /** Cards that have expired or end within 60 days. */
  cards: { item: VaultItem; endsAt: number }[];
  /** Entries with at least one password problem. */
  problems: number;
  total: number;
  score: number; // 0..100
}

const DAY = 24 * 60 * 60 * 1000;
const YEAR = 365 * DAY;

/**
 * Passwords that routers, cameras, NAS boxes and other devices ship with, and the first ones
 * anybody tries on a login page. Compared ignoring case.
 */
const FACTORY_DEFAULTS = new Set([
  'admin', 'administrator', 'password', 'passw0rd', 'pass', 'root', 'toor', 'user', 'guest', 'support',
  'default', 'changeme', 'secret', 'letmein', 'qwerty', 'abc123', 'admin1', 'admin12', 'admin123', 'admin1234', 'admin12345',
  'admin@123', 'admin@1234', 'password1', 'password123', '1234admin', 'adminadmin',
  '0000', '1111', '1234', '4321', '12345', '54321', '123456', '1234567', '12345678', '123456789', '1234567890',
  '000000', '00000000', '111111', '11111111', '666666', '888888', '987654321',
  'ubnt', 'cisco', 'huawei', 'admin@huawei', 'admin@huawei.com', 'adminhw', 'huaweiuser', 'zte', 'zte521',
  'epicrouter', 'motorola', 'smcadmin', 'raspberry', 'private', 'public', 'system', 'service', 'tech',
  'super', 'superuser', 'supervisor', 'manager', 'operator', 'telecomadmin', 'admintelecom', 'meinsm', 'hikvision',
]);

export function isFactoryDefault(d: ItemData): boolean {
  if (d.type === 'card' || d.type === 'note') return false;
  const pw = (d.password ?? '').trim().toLowerCase();
  if (!pw) return false;
  if (FACTORY_DEFAULTS.has(pw)) return true;
  if (d.username?.trim() && pw === d.username.trim().toLowerCase()) return true;
  return d.type === 'wifi' && !!d.ssid?.trim() && pw === d.ssid.trim().toLowerCase();
}

export function hasInsecureUrl(d: ItemData): boolean {
  if (d.type !== 'login') return false;
  return (d.urls ?? []).some((u) => {
    if (!/^http:\/\//i.test(u.trim())) return false;
    const p = parseUrl(u);
    return !!p && !isPrivateHost(p.host);
  });
}

/** When the password should be changed by, from the entry's own reminder; null without one. */
export function changeDueAt(d: ItemData): number | null {
  if (!d.changeEvery || !secretOf(d) || d.type === 'card') return null;
  return (d.passwordChangedAt ?? d.createdAt) + d.changeEvery * DAY;
}

/** The first moment a card is no longer valid ("MM/YY", "MM/YYYY", "MMYY"), or null. */
export function cardEndsAt(expiry: string | undefined): number | null {
  const m = /^\s*(\d{1,2})\s*[/\-. ]?\s*(\d{2}|\d{4})\s*$/.exec(expiry ?? '');
  if (!m) return null;
  const month = Number(m[1]);
  if (month < 1 || month > 12) return null;
  const year = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
  return new Date(year, month, 1).getTime(); // the 1st of the month after the printed one
}

export function securityReport(items: VaultItem[], now = Date.now()): SecurityReport {
  const live = items.filter((i) => !i.data.trashedAt && secretOf(i.data));
  const weak = live.filter((i) => {
    const d = i.data;
    if (d.type === 'card') return false;
    return estimateStrength(secretOf(d), [d.username ?? '', d.title ?? '']).score <= 1;
  });

  const byPassword = new Map<string, VaultItem[]>();
  for (const i of live) {
    if (i.data.type === 'card') continue;
    const pw = secretOf(i.data);
    byPassword.set(pw, [...(byPassword.get(pw) ?? []), i]);
  }
  const reused = [...byPassword.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length);

  // An entry with its own reminder is judged by that reminder instead of the one-year rule.
  const old = live.filter((i) => !i.data.changeEvery && now - (i.data.passwordChangedAt ?? i.data.createdAt) > YEAR);
  const defaults = live.filter((i) => isFactoryDefault(i.data));
  const insecure = live.filter((i) => hasInsecureUrl(i.data));
  const due = live.filter((i) => {
    const at = changeDueAt(i.data);
    return at !== null && at <= now;
  });
  const cards = items
    .filter((i) => !i.data.trashedAt && i.data.type === 'card')
    .map((item) => ({ item, endsAt: cardEndsAt(item.data.expiry) }))
    .filter((c): c is { item: VaultItem; endsAt: number } => c.endsAt !== null && c.endsAt - now < 60 * DAY)
    .sort((a, b) => a.endsAt - b.endsAt);

  // Entries that cannot be told apart: same place + username and no label.
  const groups = new Map<string, VaultItem[]>();
  for (const i of live) {
    for (const p of itemPlaces(i.data)) {
      const k = `${p}|${normUser(i.data.username)}`;
      groups.set(k, [...(groups.get(k) ?? []), i]);
    }
  }
  const unlabeled = [...groups.values()]
    .map((g) => {
      const labelCount = new Map<string, number>();
      for (const i of g) {
        const l = (i.data.label ?? '').trim().toLowerCase();
        labelCount.set(l, (labelCount.get(l) ?? 0) + 1);
      }
      return g.filter((i) => labelCount.get((i.data.label ?? '').trim().toLowerCase())! > 1);
    })
    .filter((g) => g.length > 1);

  const problems = new Set([...weak, ...reused.flat(), ...old, ...defaults, ...insecure, ...due].map((i) => i.id));
  const score = live.length ? Math.round(((live.length - problems.size) / live.length) * 100) : 100;
  return { weak, reused, old, unlabeled, defaults, insecure, due, cards, problems: problems.size, total: live.length, score };
}

/** Keep the previous password (or phone pattern) when it changes (newest first, max 15). */
export function withPasswordHistory(prev: ItemData | undefined, next: ItemData, now = Date.now()): ItemData {
  if (!prev) return { ...next, passwordChangedAt: next.password || next.pattern ? now : undefined };
  const password = prev.password ?? '';
  const pattern = prev.pattern ?? '';
  if (password === (next.password ?? '') && pattern === (next.pattern ?? '')) {
    return { ...next, passwordHistory: prev.passwordHistory, passwordChangedAt: prev.passwordChangedAt };
  }
  const history =
    password || pattern
      ? [{ password, ...(pattern ? { pattern } : {}), changedAt: prev.passwordChangedAt ?? prev.updatedAt ?? now }, ...(prev.passwordHistory ?? [])]
      : (prev.passwordHistory ?? []);
  return { ...next, passwordHistory: history.slice(0, 15), passwordChangedAt: now };
}

/**
 * How an entry is written into its encrypted record. App versions from before phone locks (Android
 * 0.2.9 and older) stop working on a type they don't know, so a phone lock is written as a note that
 * says what it is. They show it as a note and keep all of it.
 */
export function toStored(d: ItemData): ItemData & { lock?: 'phone' } {
  return d.type === 'phone' ? { ...d, type: 'note', lock: 'phone' } : d;
}
export function fromStored(stored: ItemData & { lock?: 'phone' }): ItemData {
  const { lock, ...d } = stored;
  return lock === 'phone' ? { ...d, type: 'phone' } : d;
}

export function matchesSearch(d: ItemData, q: string): boolean {
  if (!q) return true;
  const hay = [d.title, d.label, d.username, d.host, d.ssid, d.model, d.notes, d.cardholder, ...(d.urls ?? []), ...(d.fields ?? []).filter((f) => !f.hidden).map((f) => `${f.name} ${f.value}`)]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => hay.includes(term));
}

/**
 * Website logins whose one address is a device's (an IP, a local name, a router's setup address).
 * Imports from other managers made these before devices were recognized.
 */
export function loginsThatAreDevices(items: VaultItem[]): VaultItem[] {
  return items.filter((i) => {
    const d = i.data;
    if (d.trashedAt || d.type !== 'login') return false;
    const urls = (d.urls ?? []).filter((u) => u.trim());
    return urls.length === 1 && deviceAddress(urls[0]) !== null;
  });
}

/** The same entry as a device: its address becomes host, port and protocol. Nothing else changes. */
export function asDevice(d: ItemData): ItemData {
  const a = deviceAddress((d.urls ?? []).find((u) => u.trim()));
  if (d.type !== 'login' || !a) return d;
  const { urls: _urls, ...rest } = d;
  return { ...rest, type: 'device', ...a };
}
