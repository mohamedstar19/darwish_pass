import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({
  chosen: true,
  fail: false,
  calls: [] as { method: string; data: unknown }[],
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => ({
    choose: async (data: unknown) => {
      phone.calls.push({ method: 'choose', data });
      return { chosen: phone.chosen };
    },
    write: async (data: unknown) => {
      phone.calls.push({ method: 'write', data });
      if (phone.fail) throw new Error('write_failed');
    },
  }),
}));

const { saveFile } = await import('./save-file');
const { useUi } = await import('../state/ui');

const messages = () => useUi.getState().toasts.map((m) => m.tone);

describe('saving a file in the Android app', () => {
  beforeEach(() => {
    Object.assign(phone, { chosen: true, fail: false, calls: [] });
    useUi.setState({ toasts: [] });
  });

  it('asks for the place first, without handing over the content', async () => {
    expect(await saveFile('export.csv', 'name,password\nRouter,S3cret', 'text/csv')).toBe(true);
    expect(phone.calls).toEqual([
      { method: 'choose', data: { name: 'export.csv', type: 'text/csv' } },
      { method: 'write', data: { content: 'name,password\nRouter,S3cret' } },
    ]);
    expect(messages()).toEqual(['ok']);
  });

  it('writes nothing and says nothing when the user goes back', async () => {
    phone.chosen = false;
    expect(await saveFile('export.csv', 'S3cret', 'text/csv')).toBe(false);
    expect(phone.calls.map((c) => c.method)).toEqual(['choose']);
    expect(messages()).toEqual([]);
  });

  it('says so when the phone couldn’t write the file', async () => {
    phone.fail = true;
    expect(await saveFile('export.csv', 'S3cret', 'text/csv')).toBe(false);
    expect(messages()).toEqual(['error']);
  });
});
