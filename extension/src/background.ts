/**
 * Background service worker: holds the unlocked vault, talks to the Darwish Pass server and
 * answers the popup and content scripts.
 *
 * The decrypted vault key lives only in memory and in chrome.storage.session (RAM only, cleared
 * when the browser closes, not readable by content scripts). Passwords are handed to a page only
 * when the user picks an entry, and only if that entry belongs to the page's address.
 */
import { ApiError, api, isOtpChallenge, setBaseUrl, setDeviceSuffix, setToken, type AuthResponse } from '../../web/src/lib/api';
import {
  assertSafeKdf,
  decryptJson,
  encryptJson,
  importVaultKey,
  keysFromPassword,
  unwrapVaultKeyBytes,
  type KdfParams,
} from '../../web/src/crypto/vault-crypto';
import { b64, unb64, uuid } from '../../web/src/lib/encoding';
import { isAppPlace, parseUrl, registrableDomain } from '../../web/src/lib/url';
import { itemPlaces, matchesSearch, normUser, withPasswordHistory } from '../../web/src/lib/vault-logic';
import { parseTotp, totp } from '../../web/src/lib/totp';
import { DEFAULT_PASSPHRASE, DEFAULT_PASSWORD, PRESETS, generatePassphrase, generatePassword } from '../../web/src/lib/generator';
import type { ItemData, RawRecord, VaultItem } from '../../web/src/types';
import type { Credentials, EntrySummary, Lang, Msg, OtpNeeded, PendingSave, Status, Suggestion } from './shared';

interface Persisted {
  /** Agreed, in the popup, to what the extension does with their data. */
  agreed?: boolean;
  serverUrl?: string;
  email?: string;
  token?: string;
  kdf?: KdfParams;
  protectedKey?: string;
  /** Where the vault opens on the server. Only a signed-in account is told. */
  vaultPath?: string;
  lang?: Lang;
  lockMinutes?: number;
  /** WhatsApp-code trust tokens, per server and account: `${serverUrl}|${email}`. */
  trust?: Record<string, string>;
  /** Sites (host[:port]) where the user chose "Don't ask again" on the save prompt. */
  neverSave?: string[];
}

declare const __DP_SERVER__: string | undefined;
/** The server this build signs in to (set at build time; absent in the tests' bundle). */
const BUILT_FOR = typeof __DP_SERVER__ === 'string' ? __DP_SERVER__ : '';

interface Pending {
  url: string;
  username: string;
  password: string;
  filledId?: string;
  at: number;
}

setDeviceSuffix(' (extension)');

let vaultKey: CryptoKey | null = null;
let items: VaultItem[] = [];
let authKey: string | null = null;

/**
 * A login typed on a page, waiting for the user to save it. It is kept in chrome.storage.session
 * (RAM only, not readable by content scripts), because Chrome stops an idle worker while the user
 * is still typing the master password. Kept for 5 minutes, and dropped when the vault locks again
 * or the tab closes.
 */
const PENDING_FOR = 5 * 60_000;
const pendingKey = (tabId: number) => `pending:${tabId}`;

async function getPending(tabId: number): Promise<Pending | null> {
  const key = pendingKey(tabId);
  const p = (await chrome.storage.session.get(key))[key] as Pending | undefined;
  if (!p) return null;
  if (Date.now() - p.at > PENDING_FOR) {
    await chrome.storage.session.remove(key);
    return null;
  }
  return p;
}

async function setPending(tabId: number, p: Pending | null) {
  if (p) await chrome.storage.session.set({ [pendingKey(tabId)]: p });
  else await chrome.storage.session.remove(pendingKey(tabId));
}

/** Ask the page to show (or close) its save bar. */
function tellTab(tabId: number) {
  chrome.tabs.sendMessage(tabId, { type: 'checkPending' }, { frameId: 0 }).catch(() => undefined);
}

/** Right after unlocking: every tab with a login waiting shows its save bar again. */
async function offerPendingSaves() {
  for (const key of Object.keys(await chrome.storage.session.get(null))) {
    if (key.startsWith('pending:')) tellTab(Number(key.slice('pending:'.length)));
  }
}

const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;
const isLocalHost = (host: string) => IPV4.test(host) || !host.includes('.') || host.endsWith('.local') || host.endsWith('.lan');

async function prefs(): Promise<Persisted> {
  return (await chrome.storage.local.get(null)) as Persisted;
}

/** Signed in before the question existed: these people set the extension up themselves, so it isn't asked again. */
const hasAgreed = (p: Persisted) => !!(p.agreed || p.protectedKey);

async function configureApi() {
  const p = await prefs();
  setBaseUrl(p.serverUrl ?? '');
  setToken(p.token ?? null);
  return p;
}

async function decryptAll(records: RawRecord[]) {
  if (!vaultKey) return;
  const out: VaultItem[] = [];
  for (const r of records) {
    if (r.kind !== 'item') continue;
    try {
      out.push({ id: r.id, revision: r.revision, data: await decryptJson<ItemData>(vaultKey, r.data, `item:${r.id}`) });
    } catch {
      /* skip records this key cannot open */
    }
  }
  items = out;
}

/** Re-open the vault after the service worker was restarted. */
async function ensureUnlocked(): Promise<boolean> {
  if (vaultKey) return true;
  const s = await chrome.storage.session.get(['vaultKey', 'authKey', 'records']);
  if (!s.vaultKey) return false;
  vaultKey = await importVaultKey(unb64(s.vaultKey as string));
  authKey = (s.authKey as string) ?? null;
  await decryptAll((s.records as RawRecord[]) ?? []);
  return true;
}

async function touch() {
  await chrome.storage.session.set({ lastActive: Date.now() });
}

async function startSession(raw: Uint8Array<ArrayBuffer>, key: string) {
  vaultKey = await importVaultKey(raw);
  authKey = key;
  await chrome.storage.session.set({ vaultKey: b64(raw), authKey: key, lastActive: Date.now() });
  raw.fill(0);
  await syncRecords();
  await offerPendingSaves();
}

async function authed<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const p = await prefs();
    if (!(e instanceof ApiError) || e.status !== 401 || !authKey || !p.email) throw e;
    const res = await api.login(p.email, authKey, p.trust?.[`${p.serverUrl}|${p.email}`], p.lang);
    if (isOtpChallenge(res)) {
      // A WhatsApp code can't be asked for in the background: the user signs in again from the popup.
      await lock();
      await chrome.storage.local.remove(['token', 'protectedKey']);
      throw new Error('signin_needed');
    }
    await chrome.storage.local.set({ token: res.token, kdf: res.kdf, protectedKey: res.protectedKey });
    setToken(res.token);
    return fn();
  }
}

async function syncRecords() {
  await configureApi();
  const res = await authed(() => withRetry(() => api.sync()));
  await chrome.storage.session.set({ records: res.records });
  await chrome.storage.local.set({ kdf: res.kdf, protectedKey: res.protectedKey, vaultPath: res.user.vaultPath ?? '/app/' });
  await decryptAll(res.records);
}

/** Waits before trying again when a connection drops. */
const RETRY_AFTER = [500, 1500];

/** No answer at all, or an error page from in front of the server (its own errors always carry a code). */
const noAnswer = (e: unknown) => e instanceof ApiError && (e.status === 0 || (e.status >= 500 && e.code === 'error'));

/**
 * Rides out a short drop: a tunnel reconnecting, a laptop just back on Wi-Fi. Only for calls that
 * change nothing on the server. A slow failure is not repeated, or the popup would seem stuck.
 */
async function withRetry<T>(call: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    const started = Date.now();
    try {
      return await call();
    } catch (e) {
      if (!noAnswer(e) || i >= RETRY_AFTER.length || Date.now() - started > 5000) throw e;
      await new Promise((r) => setTimeout(r, RETRY_AFTER[i]));
    }
  }
}

/**
 * Why Chrome stopped our last request. fetch() only ever says "Failed to fetch"; webRequest has the
 * real name (ERR_NAME_NOT_RESOLVED…), or the status of an answer the browser kept from us. It looks
 * only at this extension's own calls to the Darwish Pass server, and nothing is stored or sent.
 */
let stopped = { reason: '', path: '', at: 0 };
let answer = 0; // status of the last answer from the server's address
if (BUILT_FOR && chrome.webRequest) {
  const filter = { urls: [`${BUILT_FOR}/*`] };
  const own = (d: { initiator?: string; tabId: number }) => d.tabId === -1 && d.initiator === location.origin;
  chrome.webRequest.onHeadersReceived.addListener((d) => {
    if (own(d)) answer = d.statusCode;
    return undefined;
  }, filter);
  chrome.webRequest.onErrorOccurred.addListener((d) => {
    if (!own(d)) return;
    stopped = { reason: d.error.replace(/^net::/, ''), path: new URL(d.url).pathname, at: Date.now() };
  }, filter);
}

/** The code the popup turns into a message. `started`: when the request that failed began. */
async function errorCode(err: unknown, started: number): Promise<string> {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : 'error';
  if (err.status >= 500 && err.code === 'error') return 'server_down';
  if (err.status > 0) return err.code === 'error' ? `http_${err.status}` : err.code;
  if (navigator.onLine === false) return 'offline_device';
  await new Promise((r) => setTimeout(r, 100)); // Chrome reports the reason just after fetch gives up
  if (Date.now() - stopped.at > 2000) {
    // No reason known (the Chrome Web Store build goes without webRequest). Only an address that never
    // answers takes this long to fail.
    return Date.now() - started > 15_000 ? 'offline|TIMED_OUT|' : 'offline';
  }
  let { reason } = stopped;
  if (reason === 'ERR_FAILED') {
    // An answer came, but not one from our server that we may read: an antivirus or a firewall
    // replying in its place. A no-cors request can't read it either, but its status is visible.
    answer = 0;
    await fetch(`${BUILT_FOR}/api/health`, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(5000) }).catch(() => {});
    if (answer) reason = `HTTP_${answer}`;
  }
  return `offline|${reason}|${stopped.path}`;
}

async function deriveForLogin(serverUrl: string, email: string, password: string) {
  const url = new URL(serverUrl).origin;
  setBaseUrl(url);
  setToken(null);
  const mail = email.trim().toLowerCase();
  const { kdf } = await withRetry(() => api.prelogin(mail));
  assertSafeKdf(kdf);
  const keys = await keysFromPassword(password, kdf);
  return { url, mail, keys, trustId: `${url}|${mail}` };
}

async function finishLogin(url: string, mail: string, authKeyValue: string, wrapKey: CryptoKey, res: AuthResponse) {
  const raw = await unwrapVaultKeyBytes(wrapKey, res.protectedKey);
  await chrome.storage.local.set({ serverUrl: url, email: mail, token: res.token, kdf: res.kdf, protectedKey: res.protectedKey, vaultPath: res.user.vaultPath ?? '/app/' });
  if (res.trustToken) {
    const { trust = {} } = await prefs();
    await chrome.storage.local.set({ trust: { ...trust, [`${url}|${mail}`]: res.trustToken } });
  }
  setToken(res.token);
  await startSession(raw, authKeyValue);
}

/** Returns true when signed in, or what the popup needs to ask for the WhatsApp code. */
async function login(serverUrl: string, email: string, password: string): Promise<true | OtpNeeded> {
  const { url, mail, keys, trustId } = await deriveForLogin(serverUrl, email, password);
  const p = await prefs();
  const res = await api.login(mail, keys.authKey, p.trust?.[trustId], p.lang);
  if (isOtpChallenge(res)) return { otpRequired: true, challenge: res.challenge, phoneHint: res.phoneHint };
  await finishLogin(url, mail, keys.authKey, keys.wrapKey, res);
  return true;
}

/**
 * Second step. The popup sends the master password again rather than the worker keeping keys
 * between the two steps: Chrome may stop an idle service worker while the user reads WhatsApp.
 */
async function loginOtp(msg: Extract<Msg, { type: 'loginOtp' }>) {
  const { url, mail, keys } = await deriveForLogin(msg.serverUrl, msg.email, msg.password);
  const res = await api.loginOtp(msg.challenge, msg.code, msg.trust);
  await finishLogin(url, mail, keys.authKey, keys.wrapKey, res);
  return true;
}

async function unlock(password: string): Promise<true | OtpNeeded> {
  const p = await configureApi();
  if (!p.kdf || !p.protectedKey || !p.email || !p.serverUrl) throw new Error('not-configured');
  try {
    const keys = await keysFromPassword(password, p.kdf);
    const raw = await unwrapVaultKeyBytes(keys.wrapKey, p.protectedKey);
    await startSession(raw, keys.authKey);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    // The master password may have changed on another device.
    return login(p.serverUrl, p.email, password);
  }
  return true;
}

async function lock() {
  vaultKey = null;
  items = [];
  authKey = null;
  await chrome.storage.session.clear(); // also drops logins waiting to be saved
}

// ---------- matching ----------

function summary(i: VaultItem, exact: boolean): EntrySummary {
  const d = i.data;
  const place = d.type === 'device' ? `${d.host ?? ''}${d.port ? ':' + d.port : ''}` : (d.urls ?? [])[0] ?? '';
  return { id: i.id, title: d.title, label: d.label, username: d.username, type: d.type, place, exact, protected: d.reprompt || undefined };
}

/** Entries whose address belongs to this page. Local/IP addresses need an exact host[:port] match; phone apps never match. */
function matchesFor(pageUrl: string): { item: VaultItem; exact: boolean }[] {
  const p = parseUrl(pageUrl);
  if (!p || !['http', 'https'].includes(p.scheme)) return [];
  const exactKey = p.port ? `${p.host}:${p.port}` : p.host;
  const local = isLocalHost(p.host);
  const domain = registrableDomain(p.host);
  const out: { item: VaultItem; exact: boolean }[] = [];
  for (const item of items) {
    const d = item.data;
    if (d.trashedAt || (d.type !== 'login' && d.type !== 'device')) continue;
    let hit: boolean | null = null;
    for (const place of itemPlaces(d)) {
      if (isAppPlace(place)) continue;
      if (place === exactKey) hit = true;
      else if (!local && hit === null) {
        const host = place.replace(/:\d+$/, '');
        if (!isLocalHost(host) && registrableDomain(host) === domain) hit = false;
      }
    }
    if (hit !== null) out.push({ item, exact: hit });
  }
  return out.sort(
    (a, b) =>
      Number(b.exact) - Number(a.exact) ||
      a.item.data.title.localeCompare(b.item.data.title) ||
      (a.item.data.label ?? '').localeCompare(b.item.data.label ?? ''),
  );
}

/** A protected entry's secrets go out only with the right master password (checked here, not in the popup). */
async function assertMaster(item: VaultItem, master: string | undefined) {
  if (!item.data.reprompt) return;
  const p = await configureApi();
  if (!master || !p.kdf || !authKey) throw new Error('master_required');
  const keys = await keysFromPassword(master, p.kdf);
  if (keys.authKey !== authKey) throw new Error('master_wrong');
}

async function credentials(item: VaultItem): Promise<Credentials> {
  const d = item.data;
  const cfg = parseTotp(d.totp);
  return { username: d.username ?? '', password: d.password ?? '', totp: cfg ? (await totp(cfg)).code : undefined };
}

// ---------- saving ----------

/** A page's site as the save prompt shows it: host, or host:port. Null for non-web pages. */
function siteOf(url: string): string | null {
  const p = parseUrl(url);
  if (!p || !['http', 'https'].includes(p.scheme)) return null;
  return p.port ? `${p.host}:${p.port}` : p.host;
}

const originOf = (url: string | undefined) => {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
};

/** Darwish Pass's own pages: a password typed there is the master password, never an entry. */
async function isOwnServer(url: string): Promise<boolean> {
  const origin = originOf(url);
  if (!origin) return false;
  return [(await prefs()).serverUrl, BUILT_FOR].some((s) => originOf(s) === origin);
}

async function neverSaveOn(site: string | null): Promise<boolean> {
  return !!site && ((await prefs()).neverSave ?? []).includes(site);
}

/** This exact username and password is already saved for the address: nothing to ask. */
function alreadySaved(url: string, username: string, password: string) {
  return matchesFor(url).some((m) => normUser(m.item.data.username) === normUser(username) && m.item.data.password === password);
}

function pendingInfo(p: Pending, lockedState: 'open' | 'locked' | 'signedOut'): PendingSave {
  const parsed = parseUrl(p.url)!;
  const host = parsed.port ? `${parsed.host}:${parsed.port}` : parsed.host;
  const base = { host, username: p.username, suggestedTitle: host.replace(/^www\./, '') };
  if (lockedState !== 'open') return { ...base, same: [], defaultUpdateId: null, locked: true, signedOut: lockedState === 'signedOut' || undefined };
  const same = matchesFor(p.url)
    .filter((m) => normUser(m.item.data.username) === normUser(p.username))
    .map((m) => summary(m.item, m.exact));
  const defaultUpdateId = p.filledId && same.some((s) => s.id === p.filledId) ? p.filledId : null;
  return { ...base, same, defaultUpdateId };
}

async function putItem(id: string | null, data: ItemData) {
  await configureApi();
  const existing = id ? items.find((i) => i.id === id) : undefined;
  const now = Date.now();
  const next = withPasswordHistory(existing?.data, { ...data, createdAt: existing?.data.createdAt ?? now, updatedAt: now }, now);
  const itemId = existing?.id ?? uuid();
  const enc = await encryptJson(vaultKey!, next, `item:${itemId}`);
  try {
    await authed(() => api.putRecord('item', itemId, enc, existing?.revision ?? 0));
  } finally {
    await syncRecords().catch(() => undefined);
  }
}

async function commitSave(tabId: number, msg: Extract<Msg, { type: 'commitSave' }>) {
  const p = await getPending(tabId);
  if (!p || !vaultKey) throw new Error('nothing-pending');
  if (msg.mode === 'update') {
    const target = items.find((i) => i.id === msg.id);
    // Only an entry the user picked, and only one at this address, can be updated.
    if (!target || !matchesFor(p.url).some((m) => m.item.id === target.id)) throw new Error('bad-target');
    await putItem(target.id, { ...target.data, username: p.username || target.data.username, password: p.password });
  } else {
    await putItem(null, newEntry(p.url, p.username, p.password, msg.title, msg.label));
  }
  await setPending(tabId, null);
}

/** A new entry for a page: a website login, or a device (router, camera…) for a local address. */
function newEntry(url: string, username: string, password: string, title?: string, label?: string): ItemData {
  const parsed = parseUrl(url);
  if (!parsed || !['http', 'https'].includes(parsed.scheme)) throw new Error('bad-address');
  const now = Date.now();
  const base: ItemData = {
    type: 'login',
    title: title?.trim() || parsed.host,
    label: label?.trim() || undefined,
    username: username.trim() || undefined,
    password,
    createdAt: now,
    updatedAt: now,
  };
  if (isLocalHost(parsed.host)) {
    Object.assign(base, { type: 'device', host: parsed.host, port: parsed.port || undefined, protocol: parsed.scheme });
  } else {
    base.urls = [new URL(url).origin];
  }
  return base;
}

// ---------- message router ----------

function fromExtensionPage(sender: chrome.runtime.MessageSender) {
  return sender.id === chrome.runtime.id && !sender.tab && (sender.url ?? '').startsWith(chrome.runtime.getURL(''));
}

async function handle(msg: Msg, sender: chrome.runtime.MessageSender): Promise<unknown> {
  const page = fromExtensionPage(sender);
  const tabId = sender.tab?.id ?? -1;
  const frameUrl = sender.url ?? sender.tab?.url ?? '';
  const unlocked = await ensureUnlocked();
  if (unlocked && msg.type !== 'status') await touch();

  switch (msg.type) {
    case 'status': {
      const p = await prefs();
      const lang: Lang = p.lang ?? (navigator.language?.startsWith('ar') ? 'ar' : 'en');
      return { agreed: hasAgreed(p), configured: !!p.protectedKey, unlocked, serverUrl: p.serverUrl ?? '', vaultUrl: `${p.serverUrl ?? ''}${p.vaultPath ?? '/app/'}`, email: p.email ?? '', lang } satisfies Status;
    }
    case 'pendingSave': {
      // A page asks only for its own tab, from its top frame; the popup names the active tab.
      if (!page && sender.frameId !== 0) return null;
      const id = page ? (msg.tabId ?? -1) : tabId;
      const p = await getPending(id);
      if (!p) return null;
      if (!unlocked) return pendingInfo(p, (await prefs()).protectedKey ? 'locked' : 'signedOut');
      if (alreadySaved(p.url, p.username, p.password)) {
        await setPending(id, null);
        return null;
      }
      return pendingInfo(p, 'open');
    }
    case 'capture': {
      if (!msg.password || tabId < 0 || !hasAgreed(await prefs())) return null;
      // Never the master password, and never where the user said "Don't ask again" — except a
      // password made here: nobody has seen it, so not keeping it would lose the account.
      if ((await isOwnServer(msg.url)) || (!msg.generated && (await neverSaveOn(siteOf(msg.url))))) return null;
      // Locked or signed out: keep the login anyway and offer it once the vault is open.
      if (unlocked && alreadySaved(msg.url, msg.username, msg.password)) {
        await setPending(tabId, null);
        return null;
      }
      await setPending(tabId, { url: msg.url, username: msg.username, password: msg.password, filledId: msg.filledId, at: Date.now() });
      return true;
    }
    case 'commitSave': {
      if (!page && sender.frameId !== 0) return null;
      const id = page ? (msg.tabId ?? -1) : tabId;
      await commitSave(id, msg);
      if (page) tellTab(id); // saved from the popup: the page's bar can go
      return true;
    }
    case 'dismissSave': {
      const id = page ? (msg.tabId ?? -1) : tabId;
      await setPending(id, null);
      if (page) tellTab(id);
      return true;
    }
    case 'neverSave': {
      // "Don't ask again": this site's logins are no longer offered for saving.
      const id = page ? (msg.tabId ?? -1) : tabId;
      const p = await getPending(id);
      const site = p ? siteOf(p.url) : null;
      if (!site) return null;
      const list = (await prefs()).neverSave ?? [];
      if (!list.includes(site)) await chrome.storage.local.set({ neverSave: [...list, site].slice(-500) });
      await setPending(id, null);
      if (page) tellTab(id);
      return site;
    }
    case 'saveOffers': {
      // The popup asks about the open tab's site, to offer "Ask again".
      if (!page) return null;
      const site = siteOf(msg.url);
      return site ? { site, off: await neverSaveOn(site) } : null;
    }
    case 'askAgain': {
      if (!page) return null;
      const list = (await prefs()).neverSave ?? [];
      await chrome.storage.local.set({ neverSave: list.filter((s) => s !== msg.site) });
      return true;
    }
    case 'checkTop':
      // A login form inside a frame went away: the page's top frame shows the save bar.
      if (tabId >= 0) tellTab(tabId);
      return true;
    case 'openPopup': {
      // "Unlock to save" on the page opens the toolbar popup (Chrome and Edge 127 or newer).
      if (page || sender.frameId !== 0) return false;
      try {
        await chrome.action.openPopup({ windowId: sender.tab?.windowId });
        return true;
      } catch {
        return false;
      }
    }
    case 'matches': {
      if (!unlocked) return null;
      const url = page ? msg.url ?? '' : frameUrl;
      return matchesFor(url).map((m) => summary(m.item, m.exact));
    }
    case 'fill': {
      // From a content script: the entry must belong to the frame's own address.
      // A protected entry is filled only from the popup, after the master password.
      const m = matchesFor(frameUrl).find((x) => x.item.id === msg.id);
      if (!unlocked || !m || m.item.data.reprompt) return null;
      return credentials(m.item);
    }
    case 'suggest': {
      // Only while the vault is open, so that the new password can be saved.
      if (!unlocked) return null;
      // A master password has to be remembered: words instead of random characters.
      if (await isOwnServer(frameUrl)) return { password: generatePassphrase(DEFAULT_PASSPHRASE), master: true } satisfies Suggestion;
      const length = Math.min(64, Math.max(4, Math.floor(Number(msg.length)) || DEFAULT_PASSWORD.length));
      const plain = msg.symbols === false ? { symbols: false, minSymbols: 0 } : {};
      return { password: generatePassword({ ...DEFAULT_PASSWORD, ...PRESETS.strong, ...plain, length }), master: false } satisfies Suggestion;
    }
  }

  if (!page) return null; // everything below is for the extension's own pages only

  switch (msg.type) {
    case 'agree':
      await chrome.storage.local.set({ agreed: true });
      // Pages already open start offering to save from now on.
      for (const tab of await chrome.tabs.query({})) if (tab.id != null) chrome.tabs.sendMessage(tab.id, { type: 'agreed' }).catch(() => undefined);
      return true;
    case 'login':
      if (!hasAgreed(await prefs())) throw new Error('agree_first');
      return login(msg.serverUrl, msg.email, msg.password);
    case 'loginOtp':
      return loginOtp(msg);
    case 'resendOtp': {
      const p = await prefs();
      setBaseUrl(new URL(msg.serverUrl).origin);
      await api.resendOtp(msg.challenge, p.lang);
      return true;
    }
    case 'unlock':
      return unlock(msg.password);
    case 'lock':
      await lock();
      return true;
    case 'logout': {
      await configureApi();
      await api.logout().catch(() => undefined);
      await lock();
      await chrome.storage.local.remove(['token', 'kdf', 'protectedKey']);
      return true;
    }
    case 'setLang':
      await chrome.storage.local.set({ lang: msg.lang });
      return true;
    case 'sync':
      if (unlocked) await syncRecords();
      return true;
    case 'search':
      if (!unlocked) return null;
      return items
        .filter((i) => !i.data.trashedAt && i.data.type !== 'note' && matchesSearch(i.data, msg.q))
        .slice(0, 50)
        .map((i) => summary(i, false));
    case 'secret': {
      const item = items.find((i) => i.id === msg.id);
      if (!unlocked || !item) return null;
      await assertMaster(item, msg.master);
      return credentials(item);
    }
    case 'fillTab': {
      const item = items.find((i) => i.id === msg.id);
      const tab = await chrome.tabs.get(msg.tabId);
      if (!unlocked || !item || !tab.url || !matchesFor(tab.url).some((m) => m.item.id === item.id)) return false;
      await assertMaster(item, msg.master);
      await chrome.tabs.sendMessage(msg.tabId, { type: 'doFill', id: item.id, creds: await credentials(item) }, { frameId: 0 });
      return true;
    }
    case 'addEntry': {
      // "Add a login for this site" in the popup: the address comes from the tab itself.
      if (!unlocked || !msg.password) return null;
      const tab = await chrome.tabs.get(msg.tabId);
      await putItem(null, newEntry(tab.url ?? '', msg.username, msg.password, msg.title, msg.label));
      return true;
    }
    case 'generate':
      return generatePassword({ ...DEFAULT_PASSWORD, ...PRESETS.strong });
  }
  return null;
}

chrome.runtime.onMessage.addListener((msg: Msg, sender, sendResponse) => {
  const started = Date.now();
  handle(msg, sender).then(
    (result) => sendResponse({ ok: true, result }),
    async (err: unknown) => sendResponse({ ok: false, error: await errorCode(err, started) }),
  );
  return true;
});

// ---------- auto-lock ----------

chrome.alarms.create('autolock', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== 'autolock') return;
  const { lastActive } = await chrome.storage.session.get('lastActive');
  const { lockMinutes = 30 } = (await chrome.storage.local.get('lockMinutes')) as Persisted;
  if (lastActive && Date.now() - (lastActive as number) > lockMinutes * 60_000) await lock();
});

chrome.tabs.onRemoved.addListener((tabId) => void setPending(tabId, null));
