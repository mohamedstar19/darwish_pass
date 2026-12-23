import type { ItemData, VaultItem } from '../types';
import { BRANDS, type Brand } from './brands';
import { matchesSearch } from './vault-logic';
import { deviceAddress, parseUrl, registrableDomain } from './url';

/** Who an account is with: a known company, or else the site or phone app it was saved for. */
export interface Company {
  /** "brand:facebook", "site:example.com" or "app:com.example". */
  key: string;
  brand?: Brand;
  name: string;
}

type Lang = 'ar' | 'en';

const APP = /^android(?:app)?:\/\/(?:[^@/]*@)?([\w.]+)/i;
/** What may follow "google." in a "google.*" row: com, net, a country, or com.eg / co.uk. */
const COUNTRY = /^(com|net|[a-z]{2}|com?\.[a-z]{2})$/;

/** Hosts where every subdomain is somebody else's site. */
const SHARED_HOSTS = new Set([
  'github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com', 'netlify.app', 'vercel.app',
  'herokuapp.com', 'onrender.com', 'blogspot.com', 'duckdns.org', 'ddns.net', 'synology.me', 'trycloudflare.com',
]);

/** Names that are also everyday words: they count only when they are the whole title. */
const EVERYDAY = new Set(['line', 'medium', 'signal', 'kick', 'wise', 'threads', 'سوق', 'لاين', 'كيك', 'كورا', 'ساب', 'فوري', 'وايز', 'ميديم', 'كلود']);

const byHost = new Map<string, Brand>();
const byLabel = new Map<string, Brand>();
const byId = new Map<string, Brand>();
const byApp: [prefix: string, brand: Brand][] = [];
for (const b of BRANDS) {
  byId.set(b.id, b);
  for (const h of b.hosts) h.endsWith('.*') ? byLabel.set(h.slice(0, -2), b) : byHost.set(h, b);
  for (const a of b.apps) byApp.push([a, b]);
}
byApp.sort((a, b) => b[0].length - a[0].length); // YouTube before the rest of com.google.

/** Same letters however they were typed: أ/إ/آ, ة/ه, ى/ي, vowel marks, capitals. */
export function plain(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

const names = new Map(BRANDS.map((b) => [b, [...new Set([b.name, b.id, ...b.ar].map(plain))]]));

function brandOfHost(host: string): Brand | undefined {
  const parts = host.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const rest = parts.slice(i + 1).join('.');
    const hit = byHost.get(`${parts[i]}.${rest}`) ?? (COUNTRY.test(rest) ? byLabel.get(parts[i]) : undefined);
    if (hit) return hit;
  }
}

const brandOfApp = (pkg: string) => byApp.find(([prefix]) => (prefix.endsWith('.') ? pkg.startsWith(prefix) : pkg === prefix || pkg.startsWith(prefix + '.')))?.[1];

/** For entries saved without an address: "Facebook", "فيسبوك - صفحة الشركة". */
function brandOfTitle(title: string): Brand | undefined {
  const text = plain(title);
  if (!text) return;
  for (const [b, list] of names) if (list.includes(text)) return b;
  for (const [b, list] of names) {
    if (list.some((n) => n.length >= 4 && !EVERYDAY.has(n) && text.startsWith(n) && !/[\p{L}\p{N}]/u.test(text[n.length]))) return b;
  }
}

const ofBrand = (brand: Brand): Company => ({ key: `brand:${brand.id}`, brand, name: brand.name });

function find(d: ItemData): Company | null {
  if (d.type !== 'login') return null;
  const urls = [...(d.urls ?? []), ...(d.autofillLinks ?? [])].filter((u) => u.trim());
  if (!urls.length) {
    const b = brandOfTitle(d.title);
    return b ? ofBrand(b) : null;
  }
  let other: Company | null = null;
  for (const u of urls) {
    const pkg = APP.exec(u.trim())?.[1].toLowerCase();
    if (pkg) {
      const b = brandOfApp(pkg);
      if (b) return ofBrand(b);
      other ??= { key: `app:${pkg}`, name: pkg };
      continue;
    }
    const host = parseUrl(u)?.host;
    if (!host || deviceAddress(u)) continue; // a router or NAS isn't a company
    const b = brandOfHost(host);
    // YouTube signs in at accounts.google.com, so only the title says which one this is.
    if (b?.id === 'google' && /youtube|يوتيوب/.test(plain(d.title))) return ofBrand(byId.get('youtube')!);
    if (b) return ofBrand(b);
    const domain = registrableDomain(host);
    const site = SHARED_HOSTS.has(domain) ? host.replace(/^www\./, '') : domain;
    if (!other || other.key.startsWith('app:')) other = { key: `site:${site}`, name: site };
  }
  return other;
}

const cache = new WeakMap<ItemData, Company | null>();

export function companyOf(d: ItemData): Company | null {
  let c = cache.get(d);
  if (c === undefined) cache.set(d, (c = find(d)));
  return c;
}

export function companyFromKey(key: string): Company {
  const id = key.slice(key.indexOf(':') + 1);
  const brand = key.startsWith('brand:') ? byId.get(id) : undefined;
  return brand ? ofBrand(brand) : { key, name: id };
}

export const companyName = (c: Company, lang: Lang) => (lang === 'ar' && c.brand ? c.brand.ar[0] : c.name);

/** The package of a phone app's address, as Android autofill or Google's export writes it. */
export const appOf = (url: string | undefined) => APP.exec((url ?? '').trim())?.[1];

/**
 * Imported entries are often named after their address ("login.live.com"). Next to a company's
 * logo that says nothing, so lists show the company, or the username inside a company's section.
 * Only what is displayed changes; the entry keeps its name.
 */
export function rowTitle(d: ItemData, lang: Lang, inSection = false): string {
  const c = companyOf(d);
  const title = d.title.trim();
  if (!c?.brand || !/^(https?:\/\/)?[\w-]+(\.[\w-]+)+\/?$/i.test(title) || brandOfHost(parseUrl(title)?.host ?? '')?.id === undefined) return d.title;
  return inSection ? d.username?.trim() || d.title : companyName(c, lang);
}

/** The usual search, plus the company's name in both languages: "فيسبوك" finds facebook.com. */
export function matchesQuery(d: ItemData, q: string): boolean {
  const brand = companyOf(d)?.brand;
  const words = brand ? names.get(brand)!.join(' ') : '';
  return q
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => matchesSearch(d, term) || words.includes(plain(term)));
}

export type ListEntry = { company: null; item: VaultItem } | { company: Company; items: VaultItem[] };

/**
 * The list with every company that has two or more accounts gathered in one section. Accounts stay
 * separate entries inside it, in the order given; nothing is merged. Everything else stays a row.
 */
export function byCompany(items: VaultItem[], lang: Lang): ListEntry[] {
  const groups = new Map<string, { company: Company; items: VaultItem[] }>();
  const out: ListEntry[] = [];
  for (const item of items) {
    const company = companyOf(item.data);
    if (!company) {
      out.push({ company: null, item });
      continue;
    }
    const g = groups.get(company.key);
    if (g) g.items.push(item);
    else groups.set(company.key, { company, items: [item] });
  }
  for (const g of groups.values()) out.push(g.items.length > 1 ? g : { company: null, item: g.items[0] });
  const name = (e: ListEntry) => (e.company ? companyName(e.company, lang) : rowTitle(e.item.data, lang));
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  return out
    .map((e) => ({ e, n: name(e) }))
    .sort((a, b) => collator.compare(a.n, b.n))
    .map((x) => x.e);
}

/** Companies with two or more accounts, the most accounts first. */
export function topCompanies(items: VaultItem[], lang: Lang, max: number): { company: Company; count: number }[] {
  return byCompany(items.filter((i) => !i.data.trashedAt), lang)
    .flatMap((e) => (e.company ? [{ company: e.company, count: e.items.length }] : []))
    .sort((a, b) => b.count - a.count)
    .slice(0, max);
}
