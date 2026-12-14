import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export class HttpError extends Error {
  constructor(status, code, message = code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Decode a base64 string and check its byte length. */
export function b64Bytes(value, { min = 1, max = 64, field = 'value' } = {}) {
  if (typeof value !== 'string' || !B64.test(value)) throw new HttpError(400, 'invalid_' + field);
  const buf = Buffer.from(value, 'base64');
  if (buf.length < min || buf.length > max) throw new HttpError(400, 'invalid_' + field);
  return buf;
}

/** Hash a client-derived secret (authKey / recoveryAuthKey) for storage. */
export async function hashSecret(b64) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(b64Bytes(b64, { min: 32, max: 32, field: 'auth_key' }), salt, 32, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifySecret(b64, stored) {
  if (!stored || typeof b64 !== 'string') return false;
  const [alg, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt') return false;
  let input;
  try {
    input = b64Bytes(b64, { min: 32, max: 32, field: 'auth_key' });
  } catch {
    return false;
  }
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scryptAsync(input, Buffer.from(saltB64, 'base64'), expected.length, SCRYPT);
  return timingSafeEqual(expected, actual);
}

export function newToken() {
  return randomBytes(32).toString('base64url');
}

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

export function newId() {
  return randomBytes(16).toString('hex');
}

/** Argon2id parameters the server accepts. The client enforces its own minimums too. */
export const DEFAULT_KDF = { alg: 'argon2id', memory: 65536, iterations: 3, parallelism: 1 };

export function validateKdf(kdf) {
  if (!kdf || typeof kdf !== 'object') throw new HttpError(400, 'invalid_kdf');
  const { alg, salt, memory, iterations, parallelism } = kdf;
  const ok =
    alg === 'argon2id' &&
    Number.isInteger(memory) && memory >= 19456 && memory <= 1048576 &&
    Number.isInteger(iterations) && iterations >= 2 && iterations <= 20 &&
    Number.isInteger(parallelism) && parallelism >= 1 && parallelism <= 8;
  if (!ok) throw new HttpError(400, 'invalid_kdf');
  b64Bytes(salt, { min: 16, max: 64, field: 'kdf_salt' });
  return { alg, salt, memory, iterations, parallelism };
}

/** Deterministic, believable KDF parameters for an e-mail that has no account. */
export function fakeKdf(secret, email) {
  const salt = createHmac('sha256', secret).update('kdf-salt:' + email).digest().subarray(0, 16);
  return { ...DEFAULT_KDF, salt: salt.toString('base64') };
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
export function normalizeEmail(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_email');
  const email = value.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) throw new HttpError(400, 'invalid_email');
  return email;
}

export function cleanText(value, max = 100) {
  if (value == null) return '';
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_text');
  return value.trim().slice(0, max);
}

/** Small fixed-window rate limiter kept in memory. */
export class RateLimiter {
  constructor() {
    this.buckets = new Map();
    this.timer = setInterval(() => this.sweep(), 60_000);
    this.timer.unref?.();
  }
  /** Returns true if allowed. */
  hit(key, limit, windowMs) {
    const now = Date.now();
    let b = this.buckets.get(key);
    if (!b || b.reset <= now) {
      b = { count: 0, reset: now + windowMs };
      this.buckets.set(key, b);
    }
    b.count += 1;
    return b.count <= limit;
  }
  sweep() {
    const now = Date.now();
    for (const [k, b] of this.buckets) if (b.reset <= now) this.buckets.delete(k);
  }
  close() {
    clearInterval(this.timer);
  }
}
