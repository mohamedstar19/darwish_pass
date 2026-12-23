import { describe, expect, it, vi } from 'vitest';
import {
  createVaultKey,
  decryptBackup,
  decryptJson,
  encryptBackup,
  encryptJson,
  generateRecoveryCode,
  keysFromPassword,
  keysFromRecoveryCode,
  newKdfParams,
  openVaultKey,
  rewrapVaultKey,
  assertSafeKdf,
} from '../crypto/vault-crypto';
import { DEFAULT_PASSWORD, PRESETS, generatePassphrase, generatePassword, generatePin } from './generator';
import { hotp, parseTotp, totp } from './totp';
import { utf8 } from './encoding';
import { buildImport, exportCsv, parseCsv } from './csv';
import { findSameAccount, securityReport, withPasswordHistory } from './vault-logic';
import { estimateStrength } from './strength';
import { displayHost, isAppAddress, placeKey } from './url';
import type { ItemData, VaultItem } from '../types';

const fastKdf = () => ({ ...newKdfParams(), memory: 19456, iterations: 2 });

describe('vault crypto', () => {
  it('derives the same keys for the same password and different keys otherwise', async () => {
    const kdf = fastKdf();
    const a = await keysFromPassword('correct horse', kdf);
    const b = await keysFromPassword('correct horse', kdf);
    const c = await keysFromPassword('correct horsf', kdf);
    expect(a.authKey).toBe(b.authKey);
    expect(a.authKey).not.toBe(c.authKey);
  });

  it('wraps the vault key with master and recovery keys; wrong key fails', async () => {
    const kdf = fastKdf();
    const master = await keysFromPassword('master pw', kdf);
    const code = generateRecoveryCode();
    expect(code).toMatch(/^([A-Z2-9]{4}-){7}[A-Z2-9]{4}$/);
    const rec = await keysFromRecoveryCode(code.toLowerCase().replace(/-/g, ' '));
    const { vaultKey, wrapped } = await createVaultKey([master.wrapKey, rec.wrapKey]);

    const item = await encryptJson(vaultKey, { title: 'Router', password: 'p@ss' }, 'item:1');
    const viaMaster = await openVaultKey(master.wrapKey, wrapped[0]);
    const viaRecovery = await openVaultKey(rec.wrapKey, wrapped[1]);
    expect(await decryptJson(viaMaster, item, 'item:1')).toEqual({ title: 'Router', password: 'p@ss' });
    expect(await decryptJson(viaRecovery, item, 'item:1')).toEqual({ title: 'Router', password: 'p@ss' });

    // AAD binds ciphertext to its record id: it cannot be swapped onto another record.
    await expect(decryptJson(viaMaster, item, 'item:2')).rejects.toThrow();
    const wrong = await keysFromPassword('master pX', kdf);
    await expect(openVaultKey(wrong.wrapKey, wrapped[0])).rejects.toThrow();

    const kdf2 = fastKdf();
    const next = await keysFromPassword('new master', kdf2);
    const rewrapped = await rewrapVaultKey(master.wrapKey, wrapped[0], next.wrapKey);
    const again = await openVaultKey(next.wrapKey, rewrapped);
    expect(await decryptJson(again, item, 'item:1')).toEqual({ title: 'Router', password: 'p@ss' });
  });

  it('refuses weak KDF parameters from a server', () => {
    expect(() => assertSafeKdf({ ...newKdfParams(), memory: 1024 })).toThrow();
    expect(() => assertSafeKdf({ ...newKdfParams(), iterations: 1 })).toThrow();
  });

  it('encrypted backup round-trips', async () => {
    const file = await encryptBackup('backup pw', { items: [1, 2] });
    expect(file.data).not.toContain('items');
    expect(await decryptBackup('backup pw', file)).toEqual({ items: [1, 2] });
    await expect(decryptBackup('nope', file)).rejects.toThrow();
  });
});

describe('generator', () => {
  it('honours length, classes and minimums', () => {
    for (let i = 0; i < 200; i++) {
      const pw = generatePassword({ ...DEFAULT_PASSWORD, length: 16, minDigits: 3, minSymbols: 2 });
      expect(pw).toHaveLength(16);
      expect(pw.replace(/\D/g, '').length).toBeGreaterThanOrEqual(3);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).not.toMatch(/[Il1O0o]/);
    }
  });

  it('device preset starts with a letter and uses only safe symbols', () => {
    for (let i = 0; i < 200; i++) {
      const pw = generatePassword({ ...DEFAULT_PASSWORD, ...PRESETS.device });
      expect(pw[0]).toMatch(/[A-Za-z]/);
      expect(pw).toMatch(/^[A-Za-z0-9!@#%*\-_+=]+$/);
    }
  });

  it('passphrase and pin', () => {
    const p = generatePassphrase({ words: 5, separator: '-', capitalize: true, includeNumber: true });
    expect(p.split('-')).toHaveLength(5);
    expect(p).toMatch(/\d/);
    expect(generatePin(6)).toMatch(/^\d{6}$/);
  });
});

describe('totp (RFC 6238 vectors)', () => {
  const sha1 = utf8('12345678901234567890');
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
  ])('SHA-1 at %i', async (t, code) => {
    expect(await hotp(sha1, Math.floor(t / 30), 8, 'SHA-1')).toBe(code);
  });
  it('SHA-256 and SHA-512', async () => {
    expect(await hotp(utf8('12345678901234567890123456789012'), 1, 8, 'SHA-256')).toBe('46119246');
    expect(await hotp(utf8('1234567890123456789012345678901234567890123456789012345678901234'), 1, 8, 'SHA-512')).toBe('90693936');
  });
  it('parses otpauth URIs and base32 secrets', async () => {
    const cfg = parseTotp('otpauth://totp/ACME:me@x.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=ACME&digits=8');
    expect(cfg?.issuer).toBe('ACME');
    expect((await totp(cfg!, 59_000)).code).toBe('94287082');
    expect(parseTotp('gezd gnbv gy3t qojq gezd gnbv gy3t qojq')).not.toBeNull();
    expect(parseTotp('not a secret!')).toBeNull();
  });
});

const item = (id: string, d: Partial<ItemData>): VaultItem => ({
  id,
  revision: 1,
  data: { type: 'login', title: id, createdAt: 0, updatedAt: 0, ...d },
});

describe('same username, different places and passwords', () => {
  const vault = [
    item('clinic', { type: 'device', host: '192.168.1.1', username: 'admin', password: 'Clinic#1', label: 'Clinic' }),
    item('home', { type: 'device', host: '192.168.1.1', username: 'admin', password: 'Home#2', label: 'Home' }),
    item('office', { type: 'login', urls: ['http://10.0.0.1'], username: 'admin', password: 'Office#3' }),
  ];

  it('finds others with the same username at the same address without merging them', () => {
    const draft: ItemData = { type: 'login', title: 'x', urls: ['http://192.168.1.1/'], username: 'Admin', createdAt: 0, updatedAt: 0 };
    expect(findSameAccount(vault, draft).map((i) => i.id).sort()).toEqual(['clinic', 'home']);
    expect(findSameAccount(vault, { ...draft, username: 'root' })).toEqual([]);
    expect(findSameAccount(vault, { ...draft, urls: ['192.168.1.1:8080'] })).toEqual([]);
  });

  it('import keeps same-username rows with different passwords as separate entries', () => {
    const csv = [
      'name,url,username,password,note',
      'Router A,http://192.168.1.1,admin,AAA111,',
      'Router B,http://192.168.1.1,admin,BBB222,',
      'Router B dup,http://192.168.1.1/,admin,BBB222,',
      'Clinic again,http://192.168.1.1,admin,Clinic#1,',
      'Gmail,https://accounts.google.com,me@gmail.com,"pa,ss""x",multi',
    ].join('\n');
    const preview = buildImport(csv, vault);
    expect(preview.format).toBe('google');
    expect(preview.candidates.map((c) => c.data.password)).toEqual(['AAA111', 'BBB222', 'pa,ss"x']);
    expect(preview.skippedExact).toBe(2);
    expect(preview.sameUserDifferentPassword).toBe(2);
  });

  it('export → parse round trip keeps every entry', () => {
    const csv = exportCsv(vault, []);
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(4);
    expect(rows.slice(1).map((r) => r[3])).toEqual(['Clinic#1', 'Home#2', 'Office#3']);
  });

  it('security report flags reuse and unlabeled look-alikes', () => {
    const v = [
      ...vault,
      item('a', { urls: ['https://x.com'], username: 'u', password: 'Same-Pass-123!' }),
      item('b', { urls: ['https://y.com'], username: 'u', password: 'Same-Pass-123!' }),
      item('c', { urls: ['https://z.com'], username: 'admin', password: 'p1' }),
      item('d', { urls: ['https://z.com'], username: 'admin', password: 'p2' }),
    ];
    const r = securityReport(v);
    expect(r.reused).toHaveLength(1);
    expect(r.unlabeled).toHaveLength(1);
    expect(r.weak.map((i) => i.id)).toEqual(expect.arrayContaining(['c', 'd']));
  });

  it('keeps password history when a password changes', () => {
    const prev = vault[0].data;
    const next = withPasswordHistory(prev, { ...prev, password: 'New#9' }, 1000);
    expect(next.passwordHistory?.[0].password).toBe('Clinic#1');
    expect(next.passwordChangedAt).toBe(1000);
  });
});

describe('url + strength', () => {
  it('normalises places', () => {
    expect(placeKey('192.168.1.1')).toBe('192.168.1.1');
    expect(placeKey('http://192.168.1.1:80/login')).toBe('192.168.1.1');
    expect(placeKey('192.168.1.1:8080')).toBe('192.168.1.1:8080');
    expect(placeKey('HTTPS://WWW.Example.com/a')).toBe('www.example.com');
    expect(displayHost('https://www.example.com/a')).toBe('example.com');
  });
  it('keeps an app apart from the site that has the same name', () => {
    const site = placeKey('https://com.realbank.app');
    for (const app of ['androidapp://com.realbank.app', 'android://AbC-_1==@com.realbank.app/', 'iosapp://com.realbank.app']) {
      expect(isAppAddress(app)).toBe(true);
      expect(placeKey(app)).not.toBe(site);
    }
    expect(isAppAddress('https://android.com')).toBe(false);
    expect(isAppAddress('android.com')).toBe(false);
    // The phone's way and Google's way of writing it are one app, whatever the case.
    expect(placeKey('androidapp://com.Slack')).toBe(placeKey('android://AbC-_1==@com.slack/'));
    // A device called "app" is still a device.
    expect(placeKey('app:8080')).toBe('app:8080');
  });
  it('an app imported twice is skipped; a site with its name is not', () => {
    const now = 1;
    const saved: VaultItem = { id: 'a', revision: 1, data: { type: 'login', title: 'Bank', urls: ['androidapp://com.realbank.app'], username: 'sara', password: 'App#5', createdAt: now, updatedAt: now } };
    const csv = ['name,url,username,password', 'Bank,android://AbC-_1==@com.realbank.app/,sara,App#5', 'Site,https://com.realbank.app/,sara,App#5'].join('\n');
    const r = buildImport(csv, [saved]);
    expect(r.skippedExact).toBe(1);
    expect(r.candidates.map((c) => c.data.title)).toEqual(['Site']);
    expect(findSameAccount([saved], { ...saved.data, urls: ['https://com.realbank.app'] })).toEqual([]);
  });
  it('imports every app account, also where the browser cannot read android:// (Chrome)', () => {
    // Chrome gives such an address no host at all; Node does, so the browser's answer is copied here.
    const Real = URL;
    vi.stubGlobal('URL', class extends Real {
      get hostname() {
        return /^(android|androidapp|iosapp):$/.test(this.protocol) ? '' : super.hostname;
      }
    });
    try {
      const csv = [
        'name,url,username,password',
        'One,android://AbC-_1==@com.app.one/,sara,Same#1',
        'Two,android://XyZ-_2==@com.app.two/,sara,Same#1',
        'Two again,android://XyZ-_2==@com.app.two/,sara,Same#1',
        'Two other,android://XyZ-_2==@com.app.two/,sara,Other#2',
        'File A,file:///a.html,sara,Same#1',
        'File B,file:///b.html,sara,Same#1',
      ].join('\n');
      const r = buildImport(csv, []);
      expect(r.candidates.map((c) => c.data.title)).toEqual(['One', 'Two', 'Two other', 'File A', 'File B']);
      expect([r.skippedExact, r.sameUserDifferentPassword]).toEqual([1, 1]);
      // The same file again adds nothing.
      const saved = r.candidates.map((c, i): VaultItem => ({ id: String(i), revision: 1, data: c.data }));
      expect(buildImport(csv, saved).candidates).toEqual([]);
      expect(findSameAccount(saved, saved[1].data).map((i) => i.data.title)).toEqual(['Two', 'Two other']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('scores obvious passwords low and random ones high', () => {
    expect(estimateStrength('admin123').score).toBe(0);
    expect(estimateStrength('P@ssw0rd2024').score).toBeLessThanOrEqual(1);
    expect(estimateStrength('qwerty12345').score).toBeLessThanOrEqual(1);
    expect(estimateStrength('xK7#mQ2$vL9@pR4!').score).toBe(4);
    expect(estimateStrength('Tiger-Maple-Ocean7-Violin-Comet').score).toBeGreaterThanOrEqual(3);
  });
});
