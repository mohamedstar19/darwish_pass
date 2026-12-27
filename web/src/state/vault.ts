import { create } from 'zustand';
import { ApiError, api, isOtpChallenge, setToken, type AuthResponse, type OtpInfo, type ShareRow, type Subscription } from '../lib/api';
import { sealShare, shareLink, shareSnapshot } from '../lib/share';
import { NATIVE_SERVER, isNativeApp } from '../native/autofill';
import { usePrefs } from './prefs';
import {
  CryptoError,
  assertSafeKdf,
  createVaultKey,
  decryptJson,
  encryptJson,
  generateRecoveryCode,
  importVaultKey,
  keysFromPassword,
  keysFromRecoveryCode,
  newKdfParams,
  openVaultKey,
  rewrapVaultKey,
  unwrapVaultKeyBytes,
  type KdfParams,
} from '../crypto/vault-crypto';
import { idb } from '../lib/idb';
import { b64, unb64, uuid } from '../lib/encoding';
import { readFamily, type FamilyMember } from '../lib/family';
import { asDevice, fromStored, toStored, withPasswordHistory } from '../lib/vault-logic';
import type { ImportCandidate } from '../lib/csv';
import type {
  FolderData,
  GeneratedEntry,
  ItemData,
  RawRecord,
  VaultFolder,
  VaultItem,
  VaultSettings,
} from '../types';

export type Phase = 'boot' | 'auth' | 'locked' | 'unlocked';

export interface Account {
  userId: string;
  email: string;
  name: string;
  token: string;
  kdf: KdfParams;
  protectedKey: string;
  /** Only decides whether the dashboard is offered; the server checks every request itself. */
  admin?: boolean;
  /** Where the vault opens on the web. */
  vaultPath?: string;
}

export class AppError extends Error {
  constructor(
    public code: string,
    /** Extra text to show, e.g. the licence server's reason. */
    public detail: string | null = null,
  ) {
    super(code);
  }
}

/** A sign-in waiting for the WhatsApp code. */
export interface OtpPending {
  email: string;
  challenge: string;
  phoneHint: string;
}

const ACCOUNT_KEY = 'dpm.account';
const LAST_EMAIL_KEY = 'dpm.lastEmail';
const TRASH_DAYS = 30;
const defaultSettings = (): VaultSettings => ({ generatorHistory: [] });

interface VaultState {
  phase: Phase;
  account: Account | null;
  vaultKey: CryptoKey | null;
  items: VaultItem[];
  folders: VaultFolder[];
  settings: { revision: number; data: VaultSettings };
  syncing: boolean;
  offline: boolean;
  recoveryCode: string | null;
  authNotice: string | null;
  otpPending: OtpPending | null;
  otp: OtpInfo | null;
  subscription: Subscription | null;
  /** People with a card that opens this vault. */
  family: FamilyMember[];
  /** The user pressed Lock, so the app doesn't offer to open it again by itself. */
  lockedByHand: boolean;
}

export const useVault = create<VaultState>(() => ({
  phase: 'boot',
  account: null,
  vaultKey: null,
  items: [],
  folders: [],
  settings: { revision: 0, data: defaultSettings() },
  syncing: false,
  offline: false,
  recoveryCode: null,
  authNotice: null,
  otpPending: null,
  otp: null,
  subscription: null,
  family: [],
  lockedByHand: false,
}));

const get = useVault.getState;
const set = useVault.setState;

// Kept outside React state on purpose: needed only to silently renew an expired session.
let authKeyMem: string | null = null;
// Opens the account's protectedKey. Missing after a fingerprint unlock, which has the vault key itself.
let wrapKeyMem: CryptoKey | null = null;
let rawRecords: RawRecord[] = [];
// Keys derived for a sign-in that is waiting for its WhatsApp code.
let pendingKeys: { authKey: string; wrapKey: CryptoKey } | null = null;

// A device that passed the WhatsApp code keeps a token so it isn't asked again for a while.
const trustKey = (email: string) => `dpm.trust.${email}`;
const getTrust = (email: string) => localStorage.getItem(trustKey(email));
const saveTrust = (email: string, token?: string) => token && localStorage.setItem(trustKey(email), token);
const lang = () => usePrefs.getState().lang;

const cacheKey = (userId: string) => `vault:${userId}`;
// Inside the Android app the page runs at https://localhost: links must point at the real server.
export const shareOrigin = () => (isNativeApp() ? NATIVE_SERVER : location.origin);

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (e instanceof CryptoError) return new AppError(e.message === 'unsafe-kdf' ? 'unsafeKdf' : 'wrongPassword');
  if (e instanceof ApiError) {
    if (e.status === 0) return new AppError('offline');
    const known: Record<string, string> = {
      otp_wrong: 'otpWrong',
      otp_expired: 'otpExpired',
      otp_locked: 'otpLocked',
      otp_resend_limited: 'otpWait',
      otp_unavailable: 'otpUnavailable',
      invalid_phone: 'invalidPhone',
      subscription_expired: 'subscriptionExpired',
      license_invalid: 'licenseInvalid',
      licensor_unavailable: 'licensorUnavailable',
      messages_not_enabled: 'messagesNotEnabled',
      alert_test_failed: 'alertTestFailed',
      family_unknown: 'familyUnknown',
      family_refused: 'familyRefused',
      family_not_open: 'familyNotOpen',
      family_full: 'familyFull',
    };
    if (known[e.code]) return new AppError(known[e.code], e.detail);
    if (e.status === 429) return new AppError('tooMany');
    if (e.code === 'invalid_credentials') return new AppError('wrongPassword');
    if (e.code === 'email_taken') return new AppError('emailTaken');
    if (e.code === 'registration_closed') return new AppError('registrationClosed');
    if (e.code === 'invalid_recovery') return new AppError('invalidRecovery');
    if (e.code === 'conflict') return new AppError('conflict');
    if (e.status === 401) return new AppError('sessionExpired');
  }
  console.error(e);
  return new AppError('generic');
}

function persistAccount(acc: Account | null) {
  if (acc) {
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(acc));
    localStorage.setItem(LAST_EMAIL_KEY, acc.email);
  } else localStorage.removeItem(ACCOUNT_KEY);
  setToken(acc?.token ?? null);
  set({ account: acc });
}

function accountFromAuth(res: AuthResponse): Account {
  return {
    userId: res.user.id,
    email: res.user.email,
    name: res.user.name,
    token: res.token,
    kdf: res.kdf,
    protectedKey: res.protectedKey,
    admin: res.user.admin,
    vaultPath: res.user.vaultPath,
  };
}

export function lastEmail(): string {
  return localStorage.getItem(LAST_EMAIL_KEY) ?? '';
}

export async function decryptRecords(key: CryptoKey, records: RawRecord[]) {
  const items: VaultItem[] = [];
  const folders: VaultFolder[] = [];
  let settings = { revision: 0, data: defaultSettings() };
  await Promise.all(
    records.map(async (r) => {
      try {
        const aad = `${r.kind}:${r.id}`;
        if (r.kind === 'item') items.push({ id: r.id, revision: r.revision, data: fromStored(await decryptJson<ItemData>(key, r.data, aad)) });
        else if (r.kind === 'folder') folders.push({ id: r.id, revision: r.revision, data: await decryptJson<FolderData>(key, r.data, aad) });
        else if (r.kind === 'settings' && r.id === 'main')
          settings = { revision: r.revision, data: { ...defaultSettings(), ...(await decryptJson<VaultSettings>(key, r.data, aad)) } };
      } catch (e) {
        console.warn('Could not decrypt record', r.kind, r.id, e);
      }
    }),
  );
  return { items, folders, settings };
}

async function applyRecords(key: CryptoKey) {
  const decrypted = await decryptRecords(key, rawRecords);
  set(decrypted);
}

async function finishSignIn(acc: Account, vaultKey: CryptoKey, authKey: string, wrapKey: CryptoKey | null) {
  authKeyMem = authKey;
  wrapKeyMem = wrapKey;
  persistAccount(acc);
  rawRecords = (await idb.get<RawRecord[]>(cacheKey(acc.userId))) ?? [];
  await applyRecords(vaultKey);
  set({ phase: 'unlocked', vaultKey, authNotice: null });
  void sync();
}

// ---------- lifecycle ----------

export function boot() {
  let acc: Account | null = null;
  try {
    acc = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null');
  } catch {
    acc = null;
  }
  setToken(acc?.token ?? null);
  set({ account: acc, phase: acc ? 'locked' : 'auth' });
}

export async function register(email: string, name: string, password: string) {
  try {
    const kdf = newKdfParams();
    const master = await keysFromPassword(password, kdf);
    const recoveryCode = generateRecoveryCode();
    const recovery = await keysFromRecoveryCode(recoveryCode);
    const { vaultKey, wrapped } = await createVaultKey([master.wrapKey, recovery.wrapKey]);
    const res = await api.register({
      email,
      name,
      kdf,
      authKey: master.authKey,
      protectedKey: wrapped[0],
      recoveryAuthKey: recovery.authKey,
      recoveryKey: wrapped[1],
    });
    set({ recoveryCode });
    await finishSignIn(accountFromAuth(res), vaultKey, master.authKey, master.wrapKey);
  } catch (e) {
    throw toAppError(e);
  }
}

export async function login(email: string, password: string) {
  try {
    const { kdf } = await api.prelogin(email);
    assertSafeKdf(kdf);
    const keys = await keysFromPassword(password, kdf);
    const res = await api.login(email, keys.authKey, getTrust(email), lang());
    if (isOtpChallenge(res)) {
      // Master password was right; the account also wants a WhatsApp code on this device.
      pendingKeys = keys;
      set({ otpPending: { email, challenge: res.challenge, phoneHint: res.phoneHint } });
      return;
    }
    await completeLogin(res, keys);
  } catch (e) {
    throw toAppError(e);
  }
}

async function completeLogin(res: AuthResponse, keys: { authKey: string; wrapKey: CryptoKey }) {
  const vaultKey = await openVaultKey(keys.wrapKey, res.protectedKey);
  const previous = get().account;
  if (previous && previous.userId !== res.user.id) await idb.del(cacheKey(previous.userId));
  saveTrust(res.user.email, res.trustToken);
  await finishSignIn(accountFromAuth(res), vaultKey, keys.authKey, keys.wrapKey);
}

export async function submitOtp(code: string, trust: boolean) {
  const p = get().otpPending;
  if (!p || !pendingKeys) throw new AppError('otpExpired');
  try {
    const res = await api.loginOtp(p.challenge, code, trust);
    const keys = pendingKeys;
    pendingKeys = null;
    set({ otpPending: null });
    await completeLogin(res, keys);
  } catch (e) {
    const err = toAppError(e);
    // The code can't be used any more: start over from the password.
    if (err.code === 'otpExpired' || err.code === 'otpLocked') cancelOtp(err.code);
    throw err;
  }
}

const recoveryKeys = (code: string) =>
  keysFromRecoveryCode(code).catch(() => {
    throw new AppError('invalidRecovery');
  });

/** The recovery code instead of the WhatsApp code: the phone that gets it is locked or lost. */
export async function submitRecoveryInstead(code: string) {
  const p = get().otpPending;
  if (!p || !pendingKeys) throw new AppError('signInTimedOut');
  try {
    const { authKey } = await recoveryKeys(code);
    const res = await api.loginRecovery(p.challenge, authKey);
    const keys = pendingKeys;
    pendingKeys = null;
    set({ otpPending: null });
    await completeLogin(res, keys);
  } catch (e) {
    const err = toAppError(e);
    if (err.code !== 'otpExpired') throw err;
    // Finding the paper with the code took longer than the sign-in waits.
    cancelOtp('signInTimedOut');
  }
}

/** Where the vault opens, for someone who has the recovery code but not the link. */
export async function findVault(email: string, code: string): Promise<string> {
  try {
    const { authKey } = await recoveryKeys(code);
    return (await api.findVault(email, authKey)).vaultPath;
  } catch (e) {
    throw toAppError(e);
  }
}

export async function resendOtp() {
  const p = get().otpPending;
  if (!p) return;
  try {
    await api.resendOtp(p.challenge, lang());
  } catch (e) {
    throw toAppError(e);
  }
}

/** `notice`: an error for the sign-in screen that comes next. */
export function cancelOtp(notice: string | null = null) {
  pendingKeys = null;
  set({ otpPending: null, authNotice: notice });
}

export async function unlock(password: string) {
  const acc = get().account;
  if (!acc) throw new AppError('generic');
  let keys;
  let vaultKey: CryptoKey;
  try {
    keys = await keysFromPassword(password, acc.kdf);
    vaultKey = await openVaultKey(keys.wrapKey, acc.protectedKey);
  } catch {
    // The master password may have been changed on another device: try the server.
    try {
      await login(acc.email, password);
      return;
    } catch (e) {
      throw e instanceof AppError && ['tooMany', 'unsafeKdf'].includes(e.code) ? e : new AppError('wrongMaster');
    }
  }
  setToken(acc.token);
  await finishSignIn(acc, vaultKey, keys.authKey, keys.wrapKey);
}

/**
 * What opens this vault without the master password, for the phone to keep behind a fingerprint or
 * face. Without the password it works only in a vault that was opened with it, and is null otherwise.
 */
export async function sessionKeys(password?: string): Promise<string | null> {
  const { account } = get();
  const typed = password === undefined ? null : (await verifyMaster(password)).keys;
  const authKey = typed?.authKey ?? authKeyMem;
  const wrapKey = typed?.wrapKey ?? wrapKeyMem;
  if (!account || !authKey || !wrapKey) return null;
  const raw = await unwrapVaultKeyBytes(wrapKey, account.protectedKey);
  try {
    return `${b64(raw)}.${authKey}`;
  } finally {
    raw.fill(0);
  }
}

/** Opens the vault with what sessionKeys() returned earlier for this same account. */
export async function unlockWithKeys(saved: string) {
  const acc = get().account;
  if (!acc) throw new AppError('generic');
  const [key, authKey] = saved.split('.');
  const raw = unb64(key);
  const vaultKey = await importVaultKey(raw);
  raw.fill(0);
  setToken(acc.token);
  await finishSignIn(acc, vaultKey, authKey, null);
}

export async function recover(email: string, code: string, newPassword: string) {
  try {
    const recovery = await recoveryKeys(code);
    const { recoveryKey } = await api.recoverStart(email, recovery.authKey);
    const kdf = newKdfParams();
    const keys = await keysFromPassword(newPassword, kdf);
    const protectedKey = await rewrapVaultKey(recovery.wrapKey, recoveryKey, keys.wrapKey);
    const res = await api.recoverFinish({ email, recoveryAuthKey: recovery.authKey, kdf, authKey: keys.authKey, protectedKey });
    const vaultKey = await openVaultKey(keys.wrapKey, res.protectedKey);
    await finishSignIn(accountFromAuth(res), vaultKey, keys.authKey, keys.wrapKey);
  } catch (e) {
    throw toAppError(e);
  }
}

export function lock() {
  authKeyMem = null;
  wrapKeyMem = null;
  rawRecords = [];
  set({
    phase: get().account ? 'locked' : 'auth',
    vaultKey: null,
    items: [],
    folders: [],
    settings: { revision: 0, data: defaultSettings() },
    recoveryCode: null,
    family: [],
    lockedByHand: false,
  });
}

/** The Lock button. */
export function lockByHand() {
  lock();
  set({ lockedByHand: true });
}

async function clearLocal(notice: string | null) {
  const acc = get().account;
  if (acc) await idb.del(cacheKey(acc.userId));
  persistAccount(null);
  lock();
  set({ phase: 'auth', authNotice: notice });
}

export async function logout() {
  try {
    await api.logout();
  } catch {
    /* offline or already gone: sign out locally anyway */
  }
  await clearLocal(null);
}

export function dismissRecoveryCode() {
  set({ recoveryCode: null });
}

/** Run an API call; if the session token expired, sign in again silently and retry once. */
export async function authed<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const acc = get().account;
    if (!(e instanceof ApiError) || e.status !== 401 || !authKeyMem || !acc) throw e;
    try {
      const res = await api.login(acc.email, authKeyMem, getTrust(acc.email), lang());
      // A WhatsApp code can't be asked for silently: sign in again from the start.
      if (isOtpChallenge(res)) throw new Error('otp');
      persistAccount({ ...acc, token: res.token, kdf: res.kdf, protectedKey: res.protectedKey });
    } catch {
      await clearLocal('sessionExpired');
      throw new AppError('sessionExpired');
    }
    return fn();
  }
}

// Counts saves and deletes, and syncs. A sync's answer can be older than a save that finished
// while it was on the way: that answer would hide the new entry, so it is thrown away.
let writeSeq = 0;
export const noteWrite = () => void writeSeq++;
let syncSeq = 0;

export async function sync() {
  const { vaultKey, account } = get();
  if (!vaultKey || !account) return;
  const mine = ++syncSeq;
  set({ syncing: true });
  try {
    let res: Awaited<ReturnType<typeof api.sync>> | null = null;
    for (let attempt = 0; attempt < 3 && !res; attempt++) {
      const writesBefore = writeSeq;
      const answer = await authed(() => api.sync());
      if (mine !== syncSeq) return; // a newer sync is running and will apply its own answer
      if (writesBefore === writeSeq || attempt === 2) res = answer;
    }
    if (!res) return;
    const acc = get().account;
    if (acc && (acc.protectedKey !== res.protectedKey || JSON.stringify(acc.kdf) !== JSON.stringify(res.kdf) || acc.name !== res.user.name || acc.admin !== res.user.admin || acc.vaultPath !== res.user.vaultPath)) {
      persistAccount({ ...acc, protectedKey: res.protectedKey, kdf: res.kdf, name: res.user.name, admin: res.user.admin, vaultPath: res.user.vaultPath });
    }
    rawRecords = res.records;
    const family = await readFamily(vaultKey, res.family ?? []);
    // The vault may have been locked while the answer was on the way.
    set({ otp: res.otp ?? null, subscription: res.subscription ?? null, family: get().vaultKey ? family : [] });
    await idb.set(cacheKey(account.userId), rawRecords);
    if (get().vaultKey) await applyRecords(vaultKey);
    set({ offline: false });
    void purgeOldTrash();
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) set({ offline: true });
    else if (!(e instanceof AppError)) console.error(e);
  } finally {
    if (mine === syncSeq) set({ syncing: false });
  }
}

// ---------- records ----------

async function putRecord(kind: RawRecord['kind'], id: string, value: unknown, baseRevision: number): Promise<number> {
  const { vaultKey, account } = get();
  if (!vaultKey || !account) throw new AppError('generic');
  const data = await encryptJson(vaultKey, value, `${kind}:${id}`);
  try {
    const res = await authed(() => api.putRecord(kind, id, data, baseRevision));
    writeSeq++;
    rawRecords =[...rawRecords.filter((r) => !(r.kind === kind && r.id === id)), { kind, id, data, revision: res.revision, updatedAt: res.updatedAt }];
    void idb.set(cacheKey(account.userId), rawRecords);
    return res.revision;
  } catch (e) {
    const err = toAppError(e);
    if (err.code === 'conflict') await sync();
    throw err;
  }
}

async function removeRecord(kind: RawRecord['kind'], id: string) {
  const account = get().account;
  try {
    await authed(() => api.deleteRecord(kind, id));
  } catch (e) {
    throw toAppError(e);
  }
  writeSeq++;
  rawRecords = rawRecords.filter((r) => !(r.kind === kind && r.id === id));
  if (account) void idb.set(cacheKey(account.userId), rawRecords);
}

/**
 * Save an entry. A new entry always gets its own fresh id — entries are never matched,
 * merged or overwritten by username, so "admin" on ten routers stays ten entries.
 */
export async function saveItem(id: string | null, data: ItemData, opts: { touch?: boolean } = {}): Promise<VaultItem> {
  const existing = id ? get().items.find((i) => i.id === id) : undefined;
  const now = Date.now();
  const base: ItemData = {
    ...data,
    createdAt: existing?.data.createdAt ?? data.createdAt ?? now,
    updatedAt: opts.touch === false && existing ? existing.data.updatedAt : now,
  };
  const next = withPasswordHistory(existing?.data, base, now);
  const itemId = existing?.id ?? uuid();
  const revision = await putRecord('item', itemId, toStored(next), existing?.revision ?? 0);
  const item: VaultItem = { id: itemId, revision, data: next };
  set((s) => ({ items: existing ? s.items.map((i) => (i.id === itemId ? item : i)) : [...s.items, item] }));
  return item;
}

export async function patchItem(id: string, patch: Partial<ItemData>) {
  const existing = get().items.find((i) => i.id === id);
  if (!existing) return;
  await saveItem(id, { ...existing.data, ...patch }, { touch: false });
}

export async function deleteItemForever(id: string) {
  await removeRecord('item', id);
  set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
}

async function purgeOldTrash() {
  const cutoff = Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000;
  for (const item of get().items) {
    if (item.data.trashedAt && item.data.trashedAt < cutoff) {
      await deleteItemForever(item.id).catch(() => undefined);
    }
  }
}

export async function saveFolder(id: string | null, name: string): Promise<VaultFolder> {
  const existing = id ? get().folders.find((f) => f.id === id) : undefined;
  const data: FolderData = { ...(existing?.data ?? { createdAt: Date.now() }), name: name.trim() };
  const folderId = existing?.id ?? uuid();
  const revision = await putRecord('folder', folderId, data, existing?.revision ?? 0);
  const folder = { id: folderId, revision, data };
  set((s) => ({ folders: existing ? s.folders.map((f) => (f.id === folderId ? folder : f)) : [...s.folders, folder] }));
  return folder;
}

export async function deleteFolder(id: string) {
  for (const item of get().items.filter((i) => i.data.folderId === id)) {
    await patchItem(item.id, { folderId: null });
  }
  await removeRecord('folder', id);
  set((s) => ({ folders: s.folders.filter((f) => f.id !== id) }));
}

async function saveSettings(data: VaultSettings) {
  const revision = await putRecord('settings', 'main', data, get().settings.revision);
  set({ settings: { revision, data } });
}

export async function rememberGenerated(entry: GeneratedEntry) {
  const current = get().settings.data;
  if (current.generatorHistory[0]?.value === entry.value) return;
  await saveSettings({ ...current, generatorHistory: [entry, ...current.generatorHistory].slice(0, 50) });
}

export async function clearGenerated() {
  await saveSettings({ ...get().settings.data, generatorHistory: [] });
}

/** Turn website logins with a device address into devices (see loginsThatAreDevices). */
export async function moveToDevices(ids: string[], onProgress: (done: number) => void): Promise<number> {
  let done = 0;
  for (const id of ids) {
    const item = get().items.find((i) => i.id === id);
    if (!item || item.data.type !== 'login') continue;
    await saveItem(id, asDevice(item.data), { touch: false });
    onProgress(++done);
  }
  return done;
}

export async function importItems(candidates: ImportCandidate[], onProgress: (done: number) => void): Promise<number> {
  const folderIds = new Map(get().folders.map((f) => [f.data.name.trim().toLowerCase(), f.id]));
  let done = 0;
  for (const c of candidates) {
    let folderId: string | null = null;
    if (c.folder) {
      const key = c.folder.trim().toLowerCase();
      folderId = folderIds.get(key) ?? null;
      if (!folderId) {
        folderId = (await saveFolder(null, c.folder)).id;
        folderIds.set(key, folderId);
      }
    }
    await saveItem(null, { ...c.data, folderId });
    onProgress(++done);
  }
  return done;
}

// ---------- account ----------

export async function verifyMaster(password: string) {
  const acc = get().account;
  if (!acc) throw new AppError('generic');
  try {
    const keys = await keysFromPassword(password, acc.kdf);
    await openVaultKey(keys.wrapKey, acc.protectedKey);
    return { acc, keys };
  } catch {
    throw new AppError('wrongPassword');
  }
}

/** For entries that ask for the master password again before showing their secrets. */
export async function verifyMasterPassword(password: string): Promise<void> {
  await verifyMaster(password);
}

// ---------- secure share links ----------

export interface ShareInfo extends ShareRow {
  /** The entry it was made from, and its name then (both only readable with the vault key). */
  itemId: string | null;
  title: string;
}

const SHARE_META_AAD = 'darwish-pass/share-meta';

export async function createShare(item: VaultItem, opts: { expiresIn: number; maxViews: number; notes: boolean }): Promise<{ link: string; share: ShareInfo }> {
  const vaultKey = get().vaultKey;
  if (!vaultKey) throw new AppError('generic');
  try {
    const sealed = await sealShare(shareSnapshot(item.data, { notes: opts.notes }));
    const meta = await encryptJson(vaultKey, { itemId: item.id, title: item.data.title }, SHARE_META_AAD);
    const row = await authed(() => api.createShare({ data: sealed.data, meta, expiresIn: opts.expiresIn, maxViews: opts.maxViews }));
    const share: ShareInfo = { id: row.id, createdAt: row.createdAt, expiresAt: row.expiresAt, viewsLeft: row.viewsLeft, itemId: item.id, title: item.data.title };
    return { link: shareLink(shareOrigin(), row.id, sealed.key), share };
  } catch (e) {
    throw toAppError(e);
  }
}

export async function listShares(): Promise<ShareInfo[]> {
  const vaultKey = get().vaultKey;
  if (!vaultKey) return [];
  const res = await authed(() => api.shares());
  return Promise.all(
    res.shares.map(async ({ meta, ...row }) => {
      const m = await decryptJson<{ itemId: string; title: string }>(vaultKey, meta, SHARE_META_AAD).catch(() => null);
      return { ...row, itemId: m?.itemId ?? null, title: m?.title ?? '' };
    }),
  );
}

export async function revokeShare(id: string): Promise<void> {
  try {
    await authed(() => api.revokeShare(id));
  } catch (e) {
    throw toAppError(e);
  }
}

export async function changeMasterPassword(current: string, next: string) {
  const { acc, keys } = await verifyMaster(current);
  try {
    const kdf = newKdfParams();
    const nextKeys = await keysFromPassword(next, kdf);
    const protectedKey = await rewrapVaultKey(keys.wrapKey, acc.protectedKey, nextKeys.wrapKey);
    await authed(() => api.changePassword({ authKey: keys.authKey, newAuthKey: nextKeys.authKey, kdf, protectedKey }));
    authKeyMem = nextKeys.authKey;
    wrapKeyMem = nextKeys.wrapKey;
    persistAccount({ ...get().account!, kdf, protectedKey });
  } catch (e) {
    throw toAppError(e);
  }
}

export async function rotateRecoveryCode(password: string): Promise<string> {
  const { acc, keys } = await verifyMaster(password);
  try {
    const code = generateRecoveryCode();
    const recovery = await keysFromRecoveryCode(code);
    const recoveryKey = await rewrapVaultKey(keys.wrapKey, acc.protectedKey, recovery.wrapKey);
    await authed(() => api.rotateRecovery({ authKey: keys.authKey, recoveryAuthKey: recovery.authKey, recoveryKey }));
    return code;
  } catch (e) {
    throw toAppError(e);
  }
}

export async function deleteAccount(password: string) {
  const { keys } = await verifyMaster(password);
  try {
    await authed(() => api.deleteAccount(keys.authKey));
  } catch (e) {
    throw toAppError(e);
  }
  await clearLocal(null);
}

export async function updateName(name: string) {
  const res = await authed(() => api.updateProfile(name));
  const acc = get().account;
  if (acc) persistAccount({ ...acc, name: res.user.name });
}

// ---------- WhatsApp sign-in confirmation ----------

export async function startPhoneSetup(phone: string) {
  try {
    return await authed(() => api.addPhone(phone, lang()));
  } catch (e) {
    throw toAppError(e);
  }
}

export async function confirmPhone(challenge: string, code: string) {
  try {
    const res = await authed(() => api.verifyPhone(challenge, code));
    const acc = get().account;
    if (acc) saveTrust(acc.email, res.trustToken);
    set({ otp: res.otp });
  } catch (e) {
    throw toAppError(e);
  }
}

export async function setLoginAlerts(on: boolean) {
  try {
    const res = await authed(() => api.setLoginAlerts(on));
    set({ otp: res.otp });
  } catch (e) {
    throw toAppError(e);
  }
}

/** A WhatsApp test message to the alerts number. Returns the number's hint for the "sent" note. */
export async function sendTestAlert(lang: string): Promise<string> {
  try {
    const res = await authed(() => api.testAlert(lang));
    return res.phoneHint ?? '';
  } catch (e) {
    throw toAppError(e);
  }
}

export async function disableOtp(password: string) {
  const acc = get().account;
  if (!acc) throw new AppError('generic');
  try {
    const keys = await keysFromPassword(password, acc.kdf);
    const res = await authed(() => api.disableOtp(keys.authKey));
    set({ otp: res.otp });
  } catch (e) {
    throw e instanceof ApiError && e.code === 'invalid_credentials' ? new AppError('wrongMaster') : toAppError(e);
  }
}

// ---------- subscription ----------

export async function refreshSubscription() {
  try {
    const res = await authed(() => api.subscription());
    set({ subscription: res.subscription });
  } catch {
    /* keep what we have */
  }
}

export async function activateLicense(key: string) {
  try {
    const res = await authed(() => api.activateLicense(key));
    set({ subscription: res.subscription });
  } catch (e) {
    throw toAppError(e);
  }
}
