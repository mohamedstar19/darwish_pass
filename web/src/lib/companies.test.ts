import { describe, expect, it } from 'vitest';
import type { ItemData, VaultItem } from '../types';
import { BRANDS } from './brands';
import { BRAND_ICONS } from './brand-icons';
import { byCompany, companyFromKey, companyName, companyOf, matchesQuery, rowTitle, topCompanies } from './companies';

let n = 0;
const item = (title: string, url?: string, extra: Partial<ItemData> = {}): VaultItem => ({
  id: `i${++n}`,
  revision: 1,
  data: { type: 'login', title, urls: url ? [url] : [], createdAt: 0, updatedAt: 0, ...extra },
});
const key = (title: string, url?: string, extra?: Partial<ItemData>) => companyOf(item(title, url, extra).data)?.key ?? null;

describe('company list', () => {
  it('has an icon for every company, and no host, app or name twice', () => {
    for (const b of BRANDS) expect(BRAND_ICONS[b.id], b.id).toBeTruthy();
    const all = (f: (b: (typeof BRANDS)[number]) => string[]) => BRANDS.flatMap(f);
    for (const list of [all((b) => b.hosts), all((b) => b.apps), BRANDS.map((b) => b.id), BRANDS.map((b) => b.ar[0])]) {
      expect(list.filter((x, i) => list.indexOf(x) !== i)).toEqual([]);
    }
  });
});

describe('companyOf', () => {
  it('knows a company by any of its addresses', () => {
    for (const u of ['https://www.facebook.com/login', 'm.facebook.com', 'https://business.facebook.com', 'https://fb.com', 'https://messenger.com']) expect(key('x', u)).toBe('brand:facebook');
    for (const u of ['https://accounts.google.com/signin', 'https://google.com.eg', 'https://mail.google.com', 'google.co.uk', 'google.fr']) expect(key('x', u)).toBe('brand:google');
    expect(key('x', 'https://amazon.eg')).toBe('brand:amazon');
    expect(key('x', 'https://signin.aws.amazon.com')).toBe('brand:amazonwebservices');
    expect(key('x', 'https://login.microsoftonline.com')).toBe('brand:microsoft');
  });

  it('keeps YouTube apart from Google, also when it was saved at the Google sign-in page', () => {
    expect(key('x', 'https://www.youtube.com')).toBe('brand:youtube');
    expect(key('YouTube channel', 'https://accounts.google.com')).toBe('brand:youtube');
    expect(key('قناة يوتيوب', 'https://accounts.google.com')).toBe('brand:youtube');
    expect(key('x', 'androidapp://com.google.android.youtube')).toBe('brand:youtube');
    expect(key('x', 'androidapp://com.google.android.gm')).toBe('brand:google');
  });

  it('never shows a lookalike address as the company', () => {
    for (const u of ['https://facebook.com.login-check.net', 'https://notfacebook.com', 'https://google.com.evil.net', 'https://google.evil.com', 'https://my-paypal.com']) expect(key('x', u)).toMatch(/^site:/);
  });

  it('knows phone apps, in both forms they are saved', () => {
    expect(key('x', 'androidapp://com.facebook.katana')).toBe('brand:facebook');
    expect(key('x', 'android://aBc-_dE==@com.instagram.android/')).toBe('brand:instagram');
    expect(key('x', 'androidapp://com.whatsapp.w4b')).toBe('brand:whatsapp');
    expect(key('x', 'androidapp://com.bank.app')).toBe('app:com.bank.app');
  });

  it('groups other sites by domain, but not strangers on a shared host', () => {
    expect(key('x', 'https://quran.darwish-tech.com')).toBe('site:darwish-tech.com');
    expect(key('x', 'https://pass.darwish-tech.com')).toBe('site:darwish-tech.com');
    expect(key('x', 'https://a.github.io')).toBe('site:a.github.io');
  });

  it('leaves out routers and entries that are not website accounts', () => {
    expect(key('Router', 'http://192.168.1.1')).toBeNull();
    expect(key('Router', 'http://tplinkwifi.net')).toBeNull();
    expect(key('Facebook', 'https://facebook.com', { type: 'note' })).toBeNull();
  });

  it('uses the title only when there is no address', () => {
    expect(key('Facebook')).toBe('brand:facebook');
    expect(key('فيسبوك - صفحة الشركة')).toBe('brand:facebook');
    expect(key('انستجرام')).toBe('brand:instagram');
    expect(key('Facebookish')).toBeNull();
    expect(key('Line 2 phone')).toBeNull();
    expect(key('سوق الجملة')).toBeNull();
    expect(key('Facebook', 'https://example.com')).toBe('site:example.com');
  });
});

describe('byCompany', () => {
  const a = item('facebook.com', 'https://facebook.com', { username: 'a@x.com' });
  const b = item('facebook.com', 'https://facebook.com', { username: 'a@x.com', label: 'Client' });
  const c = item('Netflix', 'https://netflix.com');
  const d = item('Router', undefined, { type: 'device', host: '192.168.1.1' });
  const e = item('Zoho', 'https://zoho.com', { trashedAt: 5 });

  it('gathers a company with several accounts and keeps every account separate', () => {
    const list = byCompany([d, b, c, a], 'en');
    expect(list.map((x) => (x.company ? x.company.key : x.item.data.title))).toEqual(['brand:facebook', 'Netflix', 'Router']);
    const fb = list[0];
    expect(fb.company && fb.items.map((i) => i.id)).toEqual([b.id, a.id]);
    const total = list.reduce((s, x) => s + (x.company ? x.items.length : 1), 0);
    expect(total).toBe(4);
  });

  it('counts companies for the side menu, without the trash', () => {
    expect(topCompanies([a, b, c, d, e, { ...e, id: 'e2' }], 'en', 8).map((x) => [x.company.key, x.count])).toEqual([['brand:facebook', 2]]);
  });

  it('names a company in the current language, from its key alone', () => {
    expect(companyName(companyFromKey('brand:facebook'), 'ar')).toBe('فيسبوك');
    expect(companyName(companyFromKey('brand:facebook'), 'en')).toBe('Facebook');
    expect(companyName(companyFromKey('site:example.com'), 'ar')).toBe('example.com');
  });
});

describe('rowTitle', () => {
  const t = (title: string, url: string, inSection = false) => rowTitle(item(title, url, { username: 'me@x.com' }).data, 'en', inSection);
  it('names an entry after its company when it was only named after its address', () => {
    expect(t('login.live.com', 'https://login.live.com')).toBe('Microsoft');
    expect(t('www.facebook.com', 'https://www.facebook.com', true)).toBe('me@x.com');
  });
  it('leaves names people chose, and sites without a logo, alone', () => {
    expect(t('Client page', 'https://facebook.com')).toBe('Client page');
    expect(t('Client page', 'https://facebook.com', true)).toBe('Client page');
    expect(t('quran.example.org', 'https://quran.example.org', true)).toBe('quran.example.org');
  });
});

describe('matchesQuery', () => {
  const fb = item('facebook.com', 'https://facebook.com', { username: 'ahmed@x.com' }).data;
  it('finds a company by its Arabic name, however it is typed', () => {
    for (const q of ['فيسبوك', 'فيس', 'فيسبوك ahmed', 'FaceBook', 'ahmed']) expect(matchesQuery(fb, q), q).toBe(true);
    expect(matchesQuery(item('x', 'https://instagram.com').data, 'انستجرام')).toBe(true);
    expect(matchesQuery(item('x', 'https://instagram.com').data, 'إنستجرام')).toBe(true);
    expect(matchesQuery(fb, 'يوتيوب')).toBe(false);
    expect(matchesQuery(fb, '')).toBe(true);
  });
});
