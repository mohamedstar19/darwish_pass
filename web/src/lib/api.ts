import type { KdfParams } from '../crypto/vault-crypto';
import type { RawRecord } from '../types';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    /** Extra text from the server, e.g. why a licence key was refused. */
    public detail: string | null = null,
  ) {
    super(code);
  }
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  createdAt: number;
  /** Where the vault opens on the web, e.g. /app/. */
  vaultPath?: string;
  /** The owner's account: sees the dashboard. */
  admin?: boolean;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
  kdf: KdfParams;
  protectedKey: string;
  /** Returned after a WhatsApp code when the device asked to be remembered. */
  trustToken?: string;
}

/** Sign-in needs a WhatsApp code first. */
export interface OtpChallenge {
  otpRequired: true;
  challenge: string;
  phoneHint: string;
  expiresIn: number;
}

export interface OtpInfo {
  available: boolean;
  enabled: boolean;
  phoneHint: string | null;
  /** A WhatsApp message at every sign-in (to the same number). */
  alerts?: boolean;
}

/** What a WhatsApp alert's "not you?" link shows. */
export interface AlertInfo {
  kind: 'login' | 'code' | 'recovery' | 'password';
  at: number;
  device: { ar: string; en: string };
  place: { ar: string; en: string };
  signedOut: boolean;
  /** Where the vault opens, once the device is signed out. */
  vaultPath?: string;
}

export interface Subscription {
  state: 'off' | 'unknown' | 'trial' | 'active' | 'expired';
  until?: number | null;
  reason?: string | null;
  hasKey?: boolean;
  /** This account's activation request in licensor: approving it there activates the account. */
  request?: { id: number; state: 'pending' | 'approved' | 'rejected' | 'gone' } | null;
  subscribeUrl?: string | null;
}

/** A trusted person's card. meta is their name, encrypted with the vault key. */
export interface FamilyRow {
  id: string;
  meta: string;
  waitDays: number;
  requestedAt: number | null;
  opensAt: number | null;
  openedAt: number | null;
  refusedAt: number | null;
}

/** What somebody holding a family card is told. */
export interface FamilyView {
  state: 'closed' | 'waiting' | 'open';
  owner: string;
  waitDays: number;
  opensAt: number | null;
  refusedAt: number | null;
  askAgainAt: number | null;
}

export interface SyncResponse {
  user: PublicUser;
  kdf: KdfParams;
  protectedKey: string;
  otp?: OtpInfo;
  subscription?: Subscription;
  family?: FamilyRow[];
  records: RawRecord[];
  serverTime: number;
}

export interface SessionInfo {
  id: string;
  device: string;
  ip: string;
  createdAt: number;
  lastSeen: number;
}

/** A customer as the owner's dashboard shows them. Nothing here comes from inside the vault. */
export interface AdminCustomer {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  otp: boolean;
  createdAt: number;
  lastSeen: number | null;
  entries: number;
  devices: number;
  subscription: { state: Subscription['state']; until: number | null; hasKey: boolean };
  request: Subscription['request'];
}

export interface AdminDevice {
  device: { ar: string; en: string };
  createdAt: number;
  lastSeen: number;
}

export interface AdminOverview {
  now: number;
  customers: AdminCustomer[];
  downloads: {
    /** First day with a counted download, YYYY-MM-DD. */
    since: string | null;
    apps: { name: 'android' | 'extension'; current: string | null; today: number; week: number; month: number; total: number; versions: { version: string; n: number }[] }[];
  };
}

export interface ShareRow {
  id: string;
  createdAt: number;
  expiresAt: number;
  viewsLeft: number;
}

let token: string | null = null;
let baseUrl = '';
export function setToken(t: string | null) {
  token = t;
}
/** '' for the web app (same origin); the extension sets the server URL. */
export function setBaseUrl(url: string) {
  baseUrl = url.replace(/\/+$/, '');
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(baseUrl + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'offline');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'error', typeof data?.reason === 'string' ? data.reason : null);
  return data as T;
}

let deviceSuffix = '';
export function setDeviceSuffix(s: string) {
  deviceSuffix = s;
}
let fixedDeviceName = '';
/** The native app names itself instead of guessing from the user agent. */
export function setDeviceName(name: string) {
  fixedDeviceName = name;
}

export function deviceName(): string {
  if (fixedDeviceName) return fixedDeviceName;
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const standalone =
    typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches ? ' (app)' : '';
  return `${browser} · ${os}${standalone}${deviceSuffix}`;
}

export const api = {
  health: () =>
    call<{ ok: boolean; registration: string; features?: { otp: boolean; subscriptions: boolean } }>('GET', '/api/health'),
  prelogin: (email: string) => call<{ kdf: KdfParams }>('POST', '/api/auth/prelogin', { email }),
  register: (body: {
    email: string;
    name: string;
    kdf: KdfParams;
    authKey: string;
    protectedKey: string;
    recoveryAuthKey: string;
    recoveryKey: string;
  }) => call<AuthResponse>('POST', '/api/auth/register', { ...body, device: deviceName() }),
  login: (email: string, authKey: string, trustToken?: string | null, lang?: string) =>
    call<AuthResponse | OtpChallenge>('POST', '/api/auth/login', { email, authKey, trustToken: trustToken || undefined, lang, device: deviceName() }),
  loginOtp: (challenge: string, code: string, trust: boolean) =>
    call<AuthResponse>('POST', '/api/auth/login/otp', { challenge, code, trust, device: deviceName() }),
  /** The recovery code in place of the WhatsApp code, when that phone is locked or lost. */
  loginRecovery: (challenge: string, recoveryAuthKey: string) =>
    call<AuthResponse>('POST', '/api/auth/login/recovery', { challenge, recoveryAuthKey, device: deviceName() }),
  findVault: (email: string, recoveryAuthKey: string) => call<{ vaultPath: string }>('POST', '/api/auth/recover/address', { email, recoveryAuthKey }),
  resendOtp: (challenge: string, lang?: string) => call<{ expiresIn: number }>('POST', '/api/auth/otp/resend', { challenge, lang }),
  addPhone: (phone: string, lang?: string) =>
    call<{ challenge: string; phoneHint: string; expiresIn: number }>('POST', '/api/account/phone', { phone, lang }),
  verifyPhone: (challenge: string, code: string) =>
    call<{ otp: OtpInfo; trustToken: string }>('POST', '/api/account/phone/verify', { challenge, code, device: deviceName() }),
  disableOtp: (authKey: string) => call<{ otp: OtpInfo }>('POST', '/api/account/otp/disable', { authKey }),
  subscription: () => call<{ subscription: Subscription }>('GET', '/api/account/subscription'),
  activateLicense: (licenseKey: string) => call<{ subscription: Subscription }>('POST', '/api/account/subscription', { licenseKey }),
  logout: () => call<{ ok: boolean }>('POST', '/api/auth/logout'),
  recoverStart: (email: string, recoveryAuthKey: string) =>
    call<{ recoveryKey: string }>('POST', '/api/auth/recover/start', { email, recoveryAuthKey }),
  recoverFinish: (body: { email: string; recoveryAuthKey: string; kdf: KdfParams; authKey: string; protectedKey: string }) =>
    call<AuthResponse>('POST', '/api/auth/recover/finish', { ...body, device: deviceName() }),
  sync: () => call<SyncResponse>('GET', '/api/sync'),
  putRecord: (kind: RawRecord['kind'], id: string, data: string, baseRevision: number) =>
    call<{ revision: number; updatedAt: number }>('PUT', `/api/records/${kind}/${encodeURIComponent(id)}`, { data, baseRevision }),
  deleteRecord: (kind: RawRecord['kind'], id: string) =>
    call<{ ok: boolean }>('DELETE', `/api/records/${kind}/${encodeURIComponent(id)}`),
  changePassword: (body: { authKey: string; newAuthKey: string; kdf: KdfParams; protectedKey: string }) =>
    call<{ ok: boolean; kdf: KdfParams; protectedKey: string }>('POST', '/api/account/password', body),
  rotateRecovery: (body: { authKey: string; recoveryAuthKey: string; recoveryKey: string }) =>
    call<{ ok: boolean }>('POST', '/api/account/recovery', body),
  updateProfile: (name: string) => call<{ user: PublicUser }>('PATCH', '/api/account', { name }),
  deleteAccount: (authKey: string) => call<{ ok: boolean }>('POST', '/api/account/delete', { authKey }),
  createShare: (body: { data: string; meta: string; expiresIn: number; maxViews: number }) =>
    call<ShareRow & { meta?: undefined }>('POST', '/api/shares', body),
  shares: () => call<{ shares: (ShareRow & { meta: string })[] }>('GET', '/api/shares'),
  revokeShare: (id: string) => call<{ ok: boolean }>('DELETE', `/api/shares/${encodeURIComponent(id)}`),
  setLoginAlerts: (on: boolean) => call<{ otp: OtpInfo }>('POST', '/api/account/alerts', { on }),
  testAlert: (lang: string) => call<{ ok: true; phoneHint: string | null }>('POST', '/api/account/alerts/test', { lang }),
  alertInfo: (token: string) => call<AlertInfo>('GET', `/api/alerts/${encodeURIComponent(token)}`),
  alertSignOut: (token: string) => call<{ ok: true; vaultPath: string }>('POST', `/api/alerts/${encodeURIComponent(token)}/signout`),
  peekShare: (id: string) => call<{ expiresAt: number; viewsLeft: number }>('GET', `/api/shares/${encodeURIComponent(id)}`),
  openShare: (id: string) => call<{ data: string; expiresAt: number; viewsLeft: number }>('POST', `/api/shares/${encodeURIComponent(id)}/open`),
  addFamily: (body: { authKey: string; codeKey: string; protectedKey: string; meta: string; waitDays: number }) =>
    call<{ family: FamilyRow[] }>('POST', '/api/family', body),
  refuseFamily: (id: string) => call<{ family: FamilyRow[] }>('POST', `/api/family/${encodeURIComponent(id)}/refuse`),
  removeFamily: (id: string) => call<{ family: FamilyRow[] }>('DELETE', `/api/family/${encodeURIComponent(id)}`),
  familyLook: (codeKey: string) => call<FamilyView>('POST', '/api/family/look', { codeKey }),
  familyAsk: (codeKey: string) => call<FamilyView>('POST', '/api/family/ask', { codeKey }),
  familyOpen: (codeKey: string) => call<FamilyView & { protectedKey: string; records: RawRecord[] }>('POST', '/api/family/open', { codeKey }),
  familyStopInfo: (token: string) => call<{ askedAt: number; opensAt: number; openedAt: number | null }>('GET', `/api/family/stop/${encodeURIComponent(token)}`),
  familyStop: (token: string) => call<{ ok: true; vaultPath: string }>('POST', `/api/family/stop/${encodeURIComponent(token)}`),
  sessions: () => call<{ current: string; sessions: SessionInfo[] }>('GET', '/api/sessions'),
  adminOverview: () => call<AdminOverview>('GET', '/api/admin/overview'),
  adminDevices: (id: string) => call<{ devices: AdminDevice[] }>('GET', `/api/admin/customers/${encodeURIComponent(id)}/devices`),
  revokeSession: (id: string) => call<{ ok: boolean }>('DELETE', `/api/sessions/${encodeURIComponent(id)}`),
};

export const isOtpChallenge = (r: AuthResponse | OtpChallenge): r is OtpChallenge => 'otpRequired' in r && r.otpRequired === true;
