import { ITEM_TYPES, type ItemData, type VaultFolder, type VaultItem } from '../types';
import { patternFromText, patternText } from './pattern';
import { deviceAddress, deviceFields, displayHost, placeKey } from './url';
import { itemPlaces, normUser } from './vault-logic';

/** RFC 4180 CSV parser (quotes, escaped quotes, newlines inside quotes, BOM). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

function cell(v: string): string {
  return /[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map((v) => cell(v ?? '')).join(',')).join('\r\n') + '\r\n';
}

export type ImportFormat = 'google' | 'bitwarden' | 'lastpass' | 'firefox' | 'darwish' | 'generic';

export interface ImportCandidate {
  data: ItemData;
  folder?: string;
}

export interface ImportPreview {
  format: ImportFormat;
  candidates: ImportCandidate[];
  /** Exactly identical (place + username + password) to an existing or earlier row: skipped. */
  skippedExact: number;
  /** Same place + username but a different password: kept as SEPARATE entries. */
  sameUserDifferentPassword: number;
  /** Rows with a device address (192.168.1.1, router.local…): saved under Devices & routers. */
  devices: number;
  folders: string[];
}

function detect(headers: string[]): ImportFormat {
  const h = new Set(headers);
  if (h.has('darwish_type')) return 'darwish';
  if (h.has('login_uri') || h.has('login_username')) return 'bitwarden';
  if (h.has('grouping') && h.has('extra')) return 'lastpass';
  if (h.has('httprealm') || h.has('formactionorigin')) return 'firefox';
  if (h.has('name') && h.has('url') && h.has('username') && h.has('password')) return 'google';
  return 'generic';
}

function findCol(headers: string[], patterns: RegExp[]): number {
  for (const p of patterns) {
    const i = headers.findIndex((h) => p.test(h));
    if (i >= 0) return i;
  }
  return -1;
}

/** An address placeKey can't read still counts as itself: no two of them are one place. */
const importPlace = (url: string) => placeKey(url) ?? url.trim().toLowerCase();

export function buildImport(text: string, existing: VaultItem[], now = Date.now()): ImportPreview {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('empty-csv');
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const format = detect(headers);
  const col = (patterns: RegExp[]) => findCol(headers, patterns);

  const idx = {
    title: col([/^name$/, /^title$/, /^account$/, /name|title/]),
    url: col([/^login_uri$/, /^url$/, /^website$/, /url|website|site|address|host|ip/]),
    user: col([/^login_username$/, /^username$/, /^user$/, /^login$/, /^email$/, /user|login|email/]),
    pass: col([/^login_password$/, /^password$/, /pass/]),
    note: col([/^notes?$/, /^extra$/, /note|comment|extra/]),
    totp: col([/^login_totp$/, /^totp$/, /otp|totp/]),
    folder: col([/^folder$/, /^grouping$/, /folder|group|category/]),
    label: col([/^darwish_label$/, /^label$/, /location|client|site_label/]),
    type: col([/^darwish_type$/]),
    fav: col([/^favorite$/, /^fav$/]),
    bwType: format === 'bitwarden' ? col([/^type$/]) : -1,
  };

  const seen = new Set<string>();
  const userAtPlace = new Map<string, Set<string>>();
  for (const i of existing) {
    if (i.data.trashedAt) continue;
    for (const p of new Set([...itemPlaces(i.data), ...(i.data.urls ?? []).map(importPlace)])) {
      const k = `${p}|${normUser(i.data.username)}`;
      seen.add(`${k}|${i.data.password ?? ''}`);
      userAtPlace.set(k, new Set([...(userAtPlace.get(k) ?? []), i.data.password ?? '']));
    }
  }

  const candidates: ImportCandidate[] = [];
  const folders = new Set<string>();
  let skippedExact = 0;
  let sameUserDifferentPassword = 0;
  let devices = 0;

  for (const r of rows.slice(1)) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
    if (idx.bwType >= 0 && get(idx.bwType) && get(idx.bwType) !== 'login') {
      if (get(idx.bwType) !== 'note') continue;
    }
    const url = get(idx.url);
    const username = get(idx.user);
    const password = r[idx.pass] ?? '';
    const notes = get(idx.note);
    if (!url && !username && !password && !notes) continue;

    const key = `${importPlace(url)}|${normUser(username)}|${password}`;
    if (url && seen.has(key)) {
      skippedExact++;
      continue;
    }
    seen.add(key);
    const placeUser = `${importPlace(url)}|${normUser(username)}`;
    const known = userAtPlace.get(placeUser);
    if (url && known && !known.has(password)) sameUserDifferentPassword++;
    userAtPlace.set(placeUser, new Set([...(known ?? []), password]));

    const t = get(idx.type) as ItemData['type'];
    const isNote = (idx.bwType >= 0 && get(idx.bwType) === 'note') || (!url && !username && !password && !!notes);
    const host = displayHost(url);
    const explicit = ITEM_TYPES.includes(t);
    // Other managers keep routers as website logins; an IP or local address means a device.
    const device = !explicit && !isNote ? deviceAddress(url) : null;
    const type: ItemData['type'] = explicit ? t : isNote ? 'note' : device ? 'device' : 'login';
    const data: ItemData = {
      type,
      title: get(idx.title) || host || username || 'Imported',
      label: get(idx.label) || undefined,
      username: username || undefined,
      password: password || undefined,
      notes: notes || undefined,
      totp: get(idx.totp) || undefined,
      favorite: ['1', 'true', 'yes'].includes(get(idx.fav).toLowerCase()) || undefined,
      createdAt: now,
      updatedAt: now,
      passwordChangedAt: password ? now : undefined,
    };
    if (type === 'phone') {
      const p = patternFromText(notes);
      Object.assign(data, { pattern: p.pattern, notes: p.notes || undefined });
    }
    if (type === 'device') {
      const a = device ?? deviceFields(url);
      if (a) Object.assign(data, a);
      if (!explicit) devices++;
    } else if (url) {
      data.urls = [url];
    }
    const folder = get(idx.folder);
    if (folder) folders.add(folder);
    candidates.push({ data, folder: folder || undefined });
  }

  return { format, candidates, skippedExact, sameUserDifferentPassword, devices, folders: [...folders] };
}

export function exportCsv(items: VaultItem[], folders: VaultFolder[]): string {
  const folderName = new Map(folders.map((f) => [f.id, f.data.name]));
  const rows = [['name', 'url', 'username', 'password', 'note', 'totp', 'folder', 'darwish_label', 'darwish_type']];
  for (const { data: d } of items) {
    if (d.trashedAt) continue;
    const url = d.type === 'device' ? (d.host ? `${d.protocol || 'http'}://${d.host}${d.port ? ':' + d.port : ''}` : '') : (d.urls ?? [])[0] ?? '';
    const pw = d.type === 'card' ? d.pin ?? '' : d.password ?? '';
    const extra =
      d.type === 'wifi'
        ? `SSID: ${d.ssid ?? ''}${d.security ? ` (${d.security})` : ''}`
        : d.type === 'card'
          ? `Card: ${d.cardholder ?? ''} ${d.cardNumber ?? ''} exp ${d.expiry ?? ''} cvv ${d.cvv ?? ''}`
          : d.type === 'phone' && d.pattern
            ? patternText(d.pattern)
            : '';
    const notes = [d.notes ?? '', extra, ...(d.urls ?? []).slice(1)].filter(Boolean).join('\n');
    rows.push([d.title, url, d.username ?? '', pw, notes, d.totp ?? '', folderName.get(d.folderId ?? '') ?? '', d.label ?? '', d.type]);
  }
  return toCsv(rows);
}
