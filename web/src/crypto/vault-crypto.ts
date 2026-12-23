/**
 * Zero-knowledge key handling.
 *
 *   master password ──Argon2id(salt)──▶ masterKey (32 bytes, never leaves the device)
 *        masterKey ──HKDF "auth"──▶ authKey   (sent to the server, which stores scrypt(authKey))
 *        masterKey ──HKDF "enc" ──▶ wrapKey   (AES-256-GCM, encrypts the vault key)
 *   vaultKey (random 256-bit) encrypts every item, folder and setting with AES-256-GCM.
 *   recovery code (160 random bits) ──HKDF──▶ its own authKey + wrapKey (a second wrap of vaultKey).
 *
 * The server only ever stores ciphertext plus the public KDF parameters.
 */
import { argon2id } from 'hash-wasm';
import { b64, randomBytes, unb64, utf8, fromUtf8, type Bytes } from '../lib/encoding';

export interface KdfParams {
  alg: 'argon2id';
  salt: string;
  memory: number; // KiB
  iterations: number;
  parallelism: number;
}

export const DEFAULT_KDF: Omit<KdfParams, 'salt'> = {
  alg: 'argon2id',
  memory: 65536,
  iterations: 3,
  parallelism: 1,
};

export interface DerivedKeys {
  authKey: string;
  wrapKey: CryptoKey;
}

export class CryptoError extends Error {}

export function newKdfParams(): KdfParams {
  return { ...DEFAULT_KDF, salt: b64(randomBytes(16)) };
}

/** Refuse parameters a malicious or broken server might send to weaken the KDF. */
export function assertSafeKdf(kdf: KdfParams): void {
  const ok =
    kdf &&
    kdf.alg === 'argon2id' &&
    kdf.memory >= 19456 &&
    kdf.memory <= 1048576 &&
    kdf.iterations >= 2 &&
    kdf.iterations <= 20 &&
    kdf.parallelism >= 1 &&
    kdf.parallelism <= 8 &&
    typeof kdf.salt === 'string' &&
    unb64(kdf.salt).length >= 16;
  if (!ok) throw new CryptoError('unsafe-kdf');
}

export async function deriveMasterKey(password: string, kdf: KdfParams): Promise<Bytes> {
  assertSafeKdf(kdf);
  const out = await argon2id({
    password: password.normalize('NFC'),
    salt: unb64(kdf.salt),
    parallelism: kdf.parallelism,
    iterations: kdf.iterations,
    memorySize: kdf.memory,
    hashLength: 32,
    outputType: 'binary',
  });
  return new Uint8Array(out);
}

async function hkdf(ikm: Bytes, info: string): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: utf8(info) },
    key,
    256,
  );
  return new Uint8Array(bits);
}

function importAes(raw: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Import a vault key from raw bytes (used by the browser extension's in-memory session). */
export function importVaultKey(raw: Bytes): Promise<CryptoKey> {
  return importAes(raw);
}

export async function deriveKeys(master: Bytes): Promise<DerivedKeys> {
  const auth = await hkdf(master, 'darwish-pass/v1/auth');
  const enc = await hkdf(master, 'darwish-pass/v1/enc');
  const wrapKey = await importAes(enc);
  enc.fill(0);
  return { authKey: b64(auth), wrapKey };
}

export async function keysFromPassword(password: string, kdf: KdfParams): Promise<DerivedKeys> {
  const master = await deriveMasterKey(password, kdf);
  try {
    return await deriveKeys(master);
  } finally {
    master.fill(0);
  }
}

// ---------- AES-256-GCM envelope: "v1.<iv>.<ciphertext+tag>" ----------

export async function encryptBytes(key: CryptoKey, data: Bytes, aad: string): Promise<string> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(aad) }, key, data);
  return `v1.${b64(iv)}.${b64(new Uint8Array(ct))}`;
}

export async function decryptBytes(key: CryptoKey, envelope: string, aad: string): Promise<Bytes> {
  const parts = envelope.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') throw new CryptoError('bad-envelope');
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(parts[1]), additionalData: utf8(aad) },
      key,
      unb64(parts[2]),
    );
    return new Uint8Array(pt);
  } catch {
    throw new CryptoError('decrypt-failed');
  }
}

export function encryptJson(key: CryptoKey, value: unknown, aad: string): Promise<string> {
  return encryptBytes(key, utf8(JSON.stringify(value)), aad);
}

export async function decryptJson<T>(key: CryptoKey, envelope: string, aad: string): Promise<T> {
  return JSON.parse(fromUtf8(await decryptBytes(key, envelope, aad))) as T;
}

// ---------- vault key ----------

const VAULT_KEY_AAD = 'darwish-pass/vault-key';

/** Create a new vault key and wrap it with every given wrapping key. */
export async function createVaultKey(wrapKeys: CryptoKey[]): Promise<{ vaultKey: CryptoKey; wrapped: string[] }> {
  const raw = randomBytes(32);
  try {
    const wrapped = await Promise.all(wrapKeys.map((k) => encryptBytes(k, raw, VAULT_KEY_AAD)));
    return { vaultKey: await importAes(raw), wrapped };
  } finally {
    raw.fill(0);
  }
}

export async function openVaultKey(wrapKey: CryptoKey, protectedKey: string): Promise<CryptoKey> {
  const raw = await decryptBytes(wrapKey, protectedKey, VAULT_KEY_AAD);
  try {
    return await importAes(raw);
  } finally {
    raw.fill(0);
  }
}

/** Raw vault key bytes. Only the extension needs this, to survive service-worker restarts. */
export function unwrapVaultKeyBytes(wrapKey: CryptoKey, protectedKey: string): Promise<Bytes> {
  return decryptBytes(wrapKey, protectedKey, VAULT_KEY_AAD);
}

export async function rewrapVaultKey(oldWrap: CryptoKey, protectedKey: string, newWrap: CryptoKey): Promise<string> {
  const raw = await decryptBytes(oldWrap, protectedKey, VAULT_KEY_AAD);
  try {
    return await encryptBytes(newWrap, raw, VAULT_KEY_AAD);
  } finally {
    raw.fill(0);
  }
}

// ---------- recovery code ----------

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1

/** 32 symbols from a 32-letter alphabet = 160 random bits, shown as 8 groups of 4. */
export function generateRecoveryCode(): string {
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += RECOVERY_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{4}/g)!.join('-');
}

export function normalizeRecoveryCode(code: string): string | null {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length !== 32) return null;
  for (const ch of clean) if (!RECOVERY_ALPHABET.includes(ch)) return null;
  return clean;
}

export const keysFromRecoveryCode = (code: string) => keysFromCode(code, 'recovery');
/** The code on a trusted person's card. Kept apart from recovery codes: one never works as the other. */
export const keysFromFamilyCode = (code: string) => keysFromCode(code, 'family');

async function keysFromCode(code: string, use: 'recovery' | 'family'): Promise<DerivedKeys> {
  const clean = normalizeRecoveryCode(code);
  if (!clean) throw new CryptoError('bad-recovery-code');
  const master = await hkdf(utf8(`darwish-pass-${use}:${clean}`), `darwish-pass/v1/${use}`);
  try {
    return await deriveKeys(master);
  } finally {
    master.fill(0);
  }
}

// ---------- password-protected backup files ----------

export interface BackupFile {
  format: 'darwish-pass-backup';
  version: 1;
  createdAt: string;
  kdf: KdfParams;
  data: string;
}

export async function encryptBackup(password: string, payload: unknown): Promise<BackupFile> {
  const kdf = newKdfParams();
  const { wrapKey } = await keysFromPassword(password, kdf);
  return {
    format: 'darwish-pass-backup',
    version: 1,
    createdAt: new Date().toISOString(),
    kdf,
    data: await encryptJson(wrapKey, payload, 'darwish-pass/backup'),
  };
}

export async function decryptBackup<T>(password: string, file: BackupFile): Promise<T> {
  if (file?.format !== 'darwish-pass-backup') throw new CryptoError('bad-backup');
  const { wrapKey } = await keysFromPassword(password, file.kdf);
  return decryptJson<T>(wrapKey, file.data, 'darwish-pass/backup');
}
