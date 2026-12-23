const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;
const DEFAULT_PORTS: Record<string, string> = { 'http:': '80', 'https:': '443', 'ftp:': '21', 'ssh:': '22' };

/** Second-level public suffixes we care about (enough for matching, not a full PSL). */
const MULTI_TLDS = new Set([
  'com.eg', 'gov.eg', 'edu.eg', 'org.eg', 'net.eg', 'sci.eg',
  'com.sa', 'gov.sa', 'edu.sa', 'org.sa', 'net.sa',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk',
  'com.au', 'net.au', 'org.au', 'co.jp', 'co.in', 'com.tr', 'com.br', 'co.za', 'com.kw', 'com.qa', 'co.ae',
]);

export interface ParsedUrl {
  href: string;
  host: string;
  port: string; // only when not the scheme default
  scheme: string;
}

function looksLocal(host: string): boolean {
  return IPV4.test(host) || host === 'localhost' || host.endsWith('.local') || host.endsWith('.lan') || !host.includes('.');
}

/** A host on the local network or this machine (routers, NAS, printers…), where plain http is normal. */
export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.home') || !h.includes('.')) return true;
  if (!IPV4.test(h)) return false;
  const [a, b] = h.split('.').map(Number);
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
}

/** Parse what a user typed ("192.168.1.1:8080", "gmail.com", "https://x.y/z"). */
export function parseUrl(raw: string | undefined): ParsedUrl | null {
  let text = (raw ?? '').trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const hostPart = text.split(/[/:?#]/)[0].toLowerCase();
    text = (looksLocal(hostPart) ? 'http://' : 'https://') + text;
  }
  try {
    const u = new URL(text);
    if (!u.hostname) return null;
    const port = u.port && u.port !== DEFAULT_PORTS[u.protocol] ? u.port : '';
    return { href: u.href, host: u.hostname.toLowerCase().replace(/^\[|\]$/g, ''), port, scheme: u.protocol.replace(':', '') };
  } catch {
    return null;
  }
}

/** Setup addresses that router and extender makers print on the box. */
const ROUTER_HOSTS = new Set([
  'routerlogin.net', 'routerlogin.com', 'orbilogin.com', 'orbilogin.net', 'mywifiext.net', 'mywifiext.com',
  'tplinkwifi.net', 'tplinklogin.net', 'tplinkmodem.net', 'tplinkrepeater.net', 'tplinkap.net', 'tplinkeap.net',
  'router.asus.com', 'repeater.asus.com', 'fritz.box', 'speedport.ip', 'miwifi.com', 'router.miwifi.com',
  'tendawifi.com', 'huaweimobilewifi.com', 'linksyssmartwifi.com',
]);

export interface DeviceAddress {
  host: string;
  port?: string;
  protocol: string;
}

/** The host as a device entry stores it: IPv6 in brackets, so it parses back as an address. */
function deviceHost(host: string): string {
  return host.includes(':') ? `[${host}]` : host;
}

/**
 * Where a router, NAS, camera or other device is managed: an IP address, a name on the local
 * network (router, nas.local…) or a maker's setup address (tplinkwifi.net…). Null for websites.
 */
export function deviceAddress(raw: string | undefined): DeviceAddress | null {
  const p = parseUrl(raw);
  if (!p || (p.scheme !== 'http' && p.scheme !== 'https')) return null;
  const h = p.host.replace(/^www\./, '');
  const ip = IPV4.test(h) || h.includes(':');
  if (!ip && !isPrivateHost(h) && !ROUTER_HOSTS.has(h)) return null;
  return { host: deviceHost(h), port: p.port || undefined, protocol: p.scheme };
}

/** Any address as device fields (keeps ssh, telnet…), for entries that are already devices. */
export function deviceFields(raw: string | undefined): DeviceAddress | null {
  const p = parseUrl(raw);
  return p ? { host: deviceHost(p.host), port: p.port || undefined, protocol: p.scheme } : null;
}

/**
 * A phone app's address: "androidapp://…", Google's "android://…", or "iosapp://…" from other
 * managers. An app's name reads like a website's (com.bank.app, bank.app), but that site may belong
 * to anybody, so an app is never matched with a site.
 */
export function isAppAddress(raw: string | undefined): boolean {
  return /^(?:android\w*|iosapp):\/\//i.test((raw ?? '').trim());
}

/** What placeKey puts before an app's name. No site or device key can start with it. */
const APP_PLACE = 'app://';

/** "host" or "host:port" — the place a credential belongs to (web schemes ignored on purpose). */
export function placeKey(raw: string | undefined): string | null {
  if (isAppAddress(raw)) {
    // Read here, not by parseUrl: Chrome gives "android://…" no host, so every app would look the same.
    const app = /:\/\/(?:[^@/]*@)?([^/?#]+)/.exec(raw!)?.[1];
    return app ? APP_PLACE + app.trim().toLowerCase() : null;
  }
  const p = parseUrl(raw);
  if (!p) return null;
  return p.port ? `${p.host}:${p.port}` : p.host;
}

/** Whether a placeKey is an app's. */
export const isAppPlace = (key: string) => key.startsWith(APP_PLACE);

export function registrableDomain(host: string): string {
  if (IPV4.test(host) || !host.includes('.')) return host;
  const parts = host.split('.');
  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_TLDS.has(lastTwo) && parts.length >= 3) return parts.slice(-3).join('.');
  return lastTwo;
}

export function displayHost(raw: string | undefined): string {
  const p = parseUrl(raw);
  if (!p) return (raw ?? '').trim();
  return p.port ? `${p.host}:${p.port}` : p.host.replace(/^www\./, '');
}

/** URL that can be opened in a new tab, or null for non-web schemes. */
export function launchUrl(raw: string | undefined): string | null {
  const p = parseUrl(raw);
  if (!p || !['http', 'https'].includes(p.scheme)) return null;
  return p.href;
}

export function deviceUrl(host: string | undefined, port: string | undefined, protocol: string | undefined): string | null {
  const h = (host ?? '').trim();
  if (!h) return null;
  const proto = (protocol || 'http').toLowerCase();
  if (proto !== 'http' && proto !== 'https') return null;
  return launchUrl(`${proto}://${h}${port ? ':' + port.trim() : ''}`);
}

/**
 * The package of a phone app's address: "androidapp://com.app", or as Google's export writes it,
 * "android://<hash of the app's certificate>@com.app/". Undefined for anything else.
 */
export function appPackage(uri: string | undefined): string | undefined {
  return /^android(?:app)?:\/\/(?:[^@/]*@)?([\w.]+)(?:[/?#]|$)/i.exec((uri ?? '').trim())?.[1];
}

/** A place remembered for phone autofill, as people read it: the app's package or the site. */
export function placeName(uri: string): string {
  return appPackage(uri) ?? displayHost(uri);
}
