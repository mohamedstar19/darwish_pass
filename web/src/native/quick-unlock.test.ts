import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KdfParams } from '../crypto/vault-crypto';

// The phone: what the plugin sealed, and how the next prompt ends.
const phone = vi.hoisted(() => ({
  sealed: null as null | { user: string; secret: string },
  answer: 'ok' as 'ok' | 'cancelled' | 'locked' | 'changed' | 'failed',
  prompts: 0,
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => ({
    status: async () => ({ available: 'yes' }),
    save: async (o: { user: string; secret: string }) => void (phone.sealed = { ...o }),
    clear: async () => void (phone.sealed = null),
    open: async (o: { user: string }) => {
      phone.prompts++;
      if (phone.answer !== 'ok') throw Object.assign(new Error('prompt'), { code: phone.answer });
      if (phone.sealed?.user !== o.user) throw Object.assign(new Error('nothing saved'), { code: 'changed' });
      return { secret: phone.sealed.secret };
    },
  }),
}));

const server = vi.hoisted(() => ({ kdf: null as unknown, protectedKey: '' }));
vi.mock('../lib/idb', () => ({ idb: { get: async () => undefined, set: async () => undefined, del: async () => undefined } }));
vi.mock('../lib/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../lib/api')>();
  return {
    ...real,
    setToken: () => undefined,
    api: {
      sync: async () => ({
        user: { id: 'u1', email: 'a@example.test', name: 'A', createdAt: 0 },
        protectedKey: server.protectedKey,
        kdf: server.kdf,
        records: [],
        serverTime: Date.now(),
      }),
      changePassword: async (o: { kdf: unknown; protectedKey: string }) => {
        server.kdf = o.kdf;
        server.protectedKey = o.protectedKey;
      },
      logout: async () => undefined,
    },
  };
});

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const { b64, randomBytes } = await import('../lib/encoding');
const { createVaultKey, encryptJson, decryptJson, keysFromPassword } = await import('../crypto/vault-crypto');
const { changeMasterPassword, lock, lockByHand, logout, sessionKeys, unlock, useVault } = await import('../state/vault');
const q = await import('./quick-unlock');

const MASTER = 'correct horse battery';
const TEXT = { title: 'Open Darwish Pass', cancel: 'Use master password' };
const kdf: KdfParams = { alg: 'argon2id', salt: b64(randomBytes(16)), memory: 19456, iterations: 2, parallelism: 1 };
const { wrapKey, authKey } = await keysFromPassword(MASTER, kdf);
const { vaultKey, wrapped } = await createVaultKey([wrapKey]);
const sample = await encryptJson(vaultKey, 'S3cret', 'item:1');

const phase = () => useVault.getState().phase;
const readsVault = () => decryptJson(useVault.getState().vaultKey!, sample, 'item:1');

q.watchQuickUnlock();

describe('opening the vault with a fingerprint or face', () => {
  beforeEach(async () => {
    lock();
    useVault.setState({ account: null });
    store.clear();
    Object.assign(phone, { sealed: null, answer: 'ok', prompts: 0 });
    Object.assign(server, { kdf, protectedKey: wrapped[0] });
    useVault.setState({
      phase: 'locked',
      account: { userId: 'u1', email: 'a@example.test', name: 'A', token: 't', kdf, protectedKey: wrapped[0] },
    });
    await unlock(MASTER);
  });

  it('opens the same vault, and the phone never gets the master password', async () => {
    expect(await q.turnOnQuickUnlock(TEXT)).toBe(true);
    expect(phone.sealed!.secret).not.toContain(MASTER);
    expect(phone.sealed!.secret.endsWith(`.${authKey}`)).toBe(true);
    expect(phone.sealed!.secret.length).toBeLessThanOrEqual(190); // the limit of the phone's RSA key
    lock();
    expect(useVault.getState().vaultKey).toBeNull();
    expect(await q.quickUnlock(TEXT)).toBe(true);
    expect(phase()).toBe('unlocked');
    expect(await readsVault()).toBe('S3cret');
  });

  it('stays off when the first check is cancelled', async () => {
    phone.answer = 'cancelled';
    expect(await q.turnOnQuickUnlock(TEXT)).toBe(false);
    expect(q.quickUnlockOn()).toBe(false);
    expect(phone.sealed).toBeNull();
  });

  it('a cancelled prompt leaves the vault locked and the feature on', async () => {
    await q.turnOnQuickUnlock(TEXT);
    lock();
    phone.answer = 'cancelled';
    expect(await q.quickUnlock(TEXT)).toBe(false);
    expect(phase()).toBe('locked');
    expect(q.quickUnlockOn()).toBe(true);
  });

  it('turns itself off when the phone’s fingerprints change', async () => {
    await q.turnOnQuickUnlock(TEXT);
    lock();
    phone.answer = 'changed';
    await expect(q.quickUnlock(TEXT)).rejects.toMatchObject({ code: 'bioChanged' });
    expect(phase()).toBe('locked');
    expect(q.quickUnlockOn()).toBe(false);
    expect(phone.sealed).toBeNull();
  });

  it('too many tries: the master password still opens it', async () => {
    await q.turnOnQuickUnlock(TEXT);
    lock();
    phone.answer = 'locked';
    await expect(q.quickUnlock(TEXT)).rejects.toMatchObject({ code: 'bioLocked' });
    expect(q.quickUnlockOn()).toBe(true);
    await unlock(MASTER);
    expect(phase()).toBe('unlocked');
  });

  it('after a fingerprint unlock, turning it on again needs the right master password', async () => {
    await q.turnOnQuickUnlock(TEXT);
    lock();
    await q.quickUnlock(TEXT);
    await q.turnOffQuickUnlock();
    expect(await sessionKeys()).toBeNull();
    await expect(q.turnOnQuickUnlock(TEXT, 'wrong')).rejects.toMatchObject({ code: 'wrongPassword' });
    expect(phone.sealed).toBeNull();
    expect(await q.turnOnQuickUnlock(TEXT, MASTER)).toBe(true);
  });

  it('a new master password replaces what the phone keeps, without a prompt', async () => {
    await q.turnOnQuickUnlock(TEXT);
    lock();
    await q.quickUnlock(TEXT);
    const before = phone.sealed!.secret;
    const prompts = phone.prompts;
    await changeMasterPassword(MASTER, 'another long password 9');
    await vi.waitFor(() => expect(phone.sealed!.secret).not.toBe(before));
    expect(phone.sealed!.secret.split('.')[0]).toBe(before.split('.')[0]); // same vault, new sign-in key
    expect(phone.prompts).toBe(prompts);
    lock();
    await q.quickUnlock(TEXT);
    expect(await readsVault()).toBe('S3cret');
  });

  it('signing out deletes it from the phone', async () => {
    await q.turnOnQuickUnlock(TEXT);
    await logout();
    await vi.waitFor(() => expect(phone.sealed).toBeNull());
    expect(q.quickUnlockOn('u1')).toBe(false);
  });

  it('knows a lock by the user from a lock by the timer', () => {
    lockByHand();
    expect(useVault.getState().lockedByHand).toBe(true);
    lock();
    expect(useVault.getState().lockedByHand).toBe(false);
  });

  it('“Not now” is remembered for this account', () => {
    expect(q.quickUnlockDeclined()).toBe(false);
    q.declineQuickUnlock();
    expect(q.quickUnlockDeclined()).toBe(true);
  });
});
