import { describe, expect, it } from 'vitest';
import { cardEndsAt, changeDueAt, hasInsecureUrl, isFactoryDefault, securityReport } from './vault-logic';
import { openSealed, parseShareHash, sealShare, shareLink, shareSnapshot, wifiQrText } from './share';
import type { ItemData, VaultItem } from '../types';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 14).getTime();
const base = (d: Partial<ItemData>): ItemData => ({ type: 'login', title: 't', createdAt: NOW, updatedAt: NOW, passwordChangedAt: NOW, ...d });
const item = (id: string, d: Partial<ItemData>): VaultItem => ({ id, revision: 1, data: base(d) });

describe('factory-default passwords', () => {
  it('catches the passwords devices ship with, ignoring case', () => {
    expect(isFactoryDefault(base({ type: 'device', username: 'admin', password: 'admin' }))).toBe(true);
    expect(isFactoryDefault(base({ type: 'device', username: 'root', password: 'Admin@Huawei' }))).toBe(true);
    expect(isFactoryDefault(base({ type: 'device', password: '12345' }))).toBe(true);
  });
  it('catches a password equal to the username or the network name', () => {
    expect(isFactoryDefault(base({ username: 'clinic', password: 'Clinic' }))).toBe(true);
    expect(isFactoryDefault(base({ type: 'wifi', ssid: 'Nile-Pharmacy', password: 'nile-pharmacy' }))).toBe(true);
  });
  it('leaves real passwords, cards and notes alone', () => {
    expect(isFactoryDefault(base({ type: 'device', username: 'admin', password: 'Tq7#vR2!mK9p' }))).toBe(false);
    expect(isFactoryDefault(base({ type: 'card', pin: '1234' }))).toBe(false);
    expect(isFactoryDefault(base({ type: 'login', password: '' }))).toBe(false);
  });
});

describe('sites without HTTPS', () => {
  it('flags plain http on the internet only', () => {
    expect(hasInsecureUrl(base({ urls: ['http://shop.example.com/login'] }))).toBe(true);
    expect(hasInsecureUrl(base({ urls: ['https://shop.example.com'] }))).toBe(false);
    expect(hasInsecureUrl(base({ urls: ['shop.example.com'] }))).toBe(false); // typed without a scheme: opened as https
    for (const local of ['http://192.168.1.1', 'http://10.0.0.5:8080', 'http://172.20.1.1', 'http://nas.local', 'http://router']) {
      expect(hasInsecureUrl(base({ urls: [local] })), local).toBe(false);
    }
  });
});

describe('card expiry', () => {
  it('reads the usual ways a card date is written', () => {
    expect(cardEndsAt('12/26')).toBe(new Date(2027, 0, 1).getTime());
    expect(cardEndsAt('1/2027')).toBe(new Date(2027, 1, 1).getTime());
    expect(cardEndsAt('0327')).toBe(new Date(2027, 3, 1).getTime());
    expect(cardEndsAt('13/26')).toBeNull();
    expect(cardEndsAt('')).toBeNull();
  });
});

describe('security report', () => {
  it('counts every kind of password problem once per entry', () => {
    const items = [
      item('def', { type: 'device', host: '192.168.1.1', username: 'admin', password: 'admin', label: 'Clinic' }),
      item('http', { urls: ['http://portal.example.com'], username: 'me', password: 'Zx9!kq#Lp2v@Tr' }),
      item('due', { username: 'me', password: 'Vb7$wq!Mz3n#Hk', changeEvery: 30, passwordChangedAt: NOW - 31 * DAY }),
      item('fine', { username: 'me', password: 'Pd4%ty!Qw8m&Ls', changeEvery: 90, passwordChangedAt: NOW - 400 * DAY + 330 * DAY }),
      item('card', { type: 'card', expiry: '12/26', pin: '4821' }),
      item('trash', { username: 'admin', password: 'admin', trashedAt: NOW }),
    ];
    const r = securityReport(items, NOW);
    expect(r.defaults.map((i) => i.id)).toEqual(['def']);
    expect(r.insecure.map((i) => i.id)).toEqual(['http']);
    expect(r.due.map((i) => i.id)).toEqual(['due']);
    expect(r.cards.map((c) => c.item.id)).toEqual(['card']);
    expect(r.old).toEqual([]); // entries with their own reminder skip the one-year rule
    expect(r.problems).toBe(3);
  });
  it('knows when a reminder falls due', () => {
    expect(changeDueAt(base({ password: 'x', changeEvery: 90, passwordChangedAt: NOW }))).toBe(NOW + 90 * DAY);
    expect(changeDueAt(base({ password: 'x' }))).toBeNull();
    expect(changeDueAt(base({ password: '', changeEvery: 30 }))).toBeNull();
  });
});

describe('secure share links', () => {
  const d = base({
    type: 'device',
    title: 'Main router',
    label: 'Clinic',
    username: 'admin',
    password: 'S3cret!',
    host: '192.168.1.1',
    totp: 'JBSWY3DPEHPK3PXP',
    notes: 'behind the reception desk',
    passwordHistory: [{ password: 'old', changedAt: 1 }],
  });

  it('shares the entry without its history or 2FA key, and notes only when asked', () => {
    const plain = shareSnapshot(d, { notes: false });
    expect(plain).toMatchObject({ title: 'Main router', label: 'Clinic', username: 'admin', password: 'S3cret!', host: '192.168.1.1' });
    expect(plain).not.toHaveProperty('totp');
    expect(plain).not.toHaveProperty('passwordHistory');
    expect(plain).not.toHaveProperty('notes');
    expect(shareSnapshot(d, { notes: true }).notes).toBe('behind the reception desk');
  });

  it('only the key in the link opens it', async () => {
    const entry = shareSnapshot(d, { notes: false });
    const { data, key } = await sealShare(entry);
    expect(data).not.toContain('S3cret');
    expect(await openSealed(data, key)).toEqual(entry);
    const other = await sealShare(entry);
    await expect(openSealed(data, other.key)).rejects.toThrow();

    const id = 'a'.repeat(32);
    const link = shareLink('https://pass.darwish-tech.com/', id, key);
    expect(link).toBe(`https://pass.darwish-tech.com/s/#${id}.${key}`);
    expect(parseShareHash(new URL(link).hash)).toEqual({ id, key });
    expect(parseShareHash('#short.key')).toBeNull();
  });
});

describe('Wi-Fi QR text', () => {
  it('escapes special characters and handles open networks', () => {
    expect(wifiQrText('Clinic;2F', 'p:a"ss\\1', 'WPA2')).toBe('WIFI:T:WPA;S:Clinic\\;2F;P:p\\:a\\"ss\\\\1;;');
    expect(wifiQrText('Guest', '', 'Open')).toBe('WIFI:T:nopass;S:Guest;;');
    expect(wifiQrText('Old', 'abcde', 'WEP')).toBe('WIFI:T:WEP;S:Old;P:abcde;;');
  });
});
