import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawRecord } from '../types';

// The server, held in memory. A sync can be paused to let a save land while it is on the way.
const server = vi.hoisted(() => ({
  records: new Map<string, RawRecord>(),
  hold: null as null | Promise<void>,
}));

vi.mock('../lib/idb', () => ({ idb: { get: async () => undefined, set: async () => undefined, del: async () => undefined } }));
vi.mock('../lib/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../lib/api')>();
  return {
    ...real,
    setToken: () => undefined,
    api: {
      async sync() {
        const snapshot = [...server.records.values()];
        if (server.hold) await server.hold;
        return {
          user: { id: 'u1', email: 'a@example.test', name: 'A', createdAt: 0 },
          protectedKey: 'pk',
          kdf: { name: 'argon2id', memory: 65536, iterations: 3, parallelism: 1, salt: 's' },
          records: snapshot,
          serverTime: Date.now(),
        };
      },
      async putRecord(kind: RawRecord['kind'], id: string, data: string, base: number) {
        const key = `${kind}:${id}`;
        const revision = (server.records.get(key)?.revision ?? 0) + 1;
        expect(base).toBe(revision - 1);
        server.records.set(key, { kind, id, data, revision, updatedAt: Date.now() });
        return { kind, id, revision, updatedAt: Date.now() };
      },
    },
  };
});

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const { useVault, saveItem, sync } = await import('./vault');

describe('sync', () => {
  beforeEach(async () => {
    server.records.clear();
    server.hold = null;
    const vaultKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    useVault.setState({
      phase: 'unlocked',
      vaultKey,
      items: [],
      account: {
        userId: 'u1',
        email: 'a@example.test',
        name: 'A',
        token: 't',
        protectedKey: 'pk',
        kdf: { name: 'argon2id', memory: 65536, iterations: 3, parallelism: 1, salt: 's' } as never,
      },
    });
  });

  it('keeps an entry saved while a sync was on the way', async () => {
    let release!: () => void;
    server.hold = new Promise((r) => (release = r));
    const running = sync(); // its answer is taken before the save below
    const saved = await saveItem(null, { type: 'login', title: 'Router', username: 'admin', password: 'x1', createdAt: 0, updatedAt: 0 });
    server.hold = null;
    release();
    await running;
    expect(useVault.getState().items.map((i) => i.id)).toEqual([saved.id]);
    // Editing it again updates the same entry instead of making a second one.
    await saveItem(saved.id, { ...saved.data, password: 'x2' });
    expect(server.records.size).toBe(1);
    expect(useVault.getState().items).toHaveLength(1);
  });

  it('the newest of two overlapping syncs decides what is shown', async () => {
    await saveItem(null, { type: 'login', title: 'A', username: 'admin', password: 'p', createdAt: 0, updatedAt: 0 });
    let release!: () => void;
    server.hold = new Promise((r) => (release = r));
    const older = sync();
    server.hold = null;
    await saveItem(null, { type: 'login', title: 'B', username: 'admin', password: 'q', createdAt: 0, updatedAt: 0 });
    await sync();
    release();
    await older;
    expect(useVault.getState().items.map((i) => i.data.title).sort()).toEqual(['A', 'B']);
    expect(useVault.getState().syncing).toBe(false);
  });
});
