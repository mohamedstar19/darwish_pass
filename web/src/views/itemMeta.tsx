import { useSyncExternalStore, type CSSProperties } from 'react';
import { CreditCard, Globe, Router, Smartphone, StickyNote, Wifi } from 'lucide-react';
import type { ItemData, ItemType } from '../types';
import { appPackage, displayHost } from '../lib/url';
import { companyOf, type Company } from '../lib/companies';

export const TYPE_ICON: Record<ItemType, typeof Globe> = {
  login: Globe,
  device: Router,
  wifi: Wifi,
  phone: Smartphone,
  note: StickyNote,
  card: CreditCard,
};

export function TypeIcon({ type, size = 18 }: { type: ItemType; size?: number }) {
  const Icon = TYPE_ICON[type];
  return (
    <span className={`type-icon type-${type}`} aria-hidden>
      <Icon size={size} />
    </span>
  );
}

// The logos are a file of their own, so they don't hold up the sign-in screen. Letters until then.
let logos: Record<string, [color: string, path: string]> | null = null;
const waiting = new Set<() => void>();
void import('../lib/brand-icons').then(
  (m) => {
    logos = m.BRAND_ICONS;
    waiting.forEach((f) => f());
  },
  () => undefined,
);
const useLogos = () =>
  useSyncExternalStore(
    (f) => (waiting.add(f), () => waiting.delete(f)),
    () => logos,
  );

/** Black or white, whichever reads better on the company's color. */
function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.42 ? '#111' : '#fff';
}

const LETTER_COLORS = ['#2f6f7e', '#7a5a1e', '#5b4b8a', '#8a4b5b', '#3e7048', '#4a6078'];
const letterColor = (s: string) => LETTER_COLORS[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % LETTER_COLORS.length];

/** Logos people know by their several colors. */
const COLORED: Record<string, [color: string, path: string][]> = {
  google: [
    ['#4285f4', 'M23.52 12.273c0-.851-.076-1.67-.218-2.455H12v4.642h6.458a5.52 5.52 0 0 1-2.394 3.622v3.01h3.878c2.269-2.088 3.578-5.165 3.578-8.82z'],
    ['#34a853', 'M12 24c3.24 0 5.956-1.075 7.942-2.907l-3.878-3.011c-1.075.72-2.45 1.145-4.064 1.145-3.125 0-5.77-2.11-6.715-4.948H1.276v3.11A11.995 11.995 0 0 0 12 24z'],
    ['#fbbc05', 'M5.285 14.28A7.213 7.213 0 0 1 4.91 12c0-.79.136-1.56.376-2.28V6.61H1.276A11.995 11.995 0 0 0 0 12c0 1.936.464 3.77 1.276 5.39l4.01-3.11z'],
    ['#ea4335', 'M12 4.773c1.762 0 3.344.605 4.587 1.794l3.442-3.442C17.951 1.19 15.235 0 12 0 7.31 0 3.25 2.69 1.276 6.61l4.01 3.11C6.23 6.882 8.875 4.773 12 4.773z'],
  ],
  microsoft: [
    ['#f25022', 'M0 0h11.4v11.4H0z'],
    ['#7fba00', 'M12.6 0H24v11.4H12.6z'],
    ['#00a4ef', 'M0 12.6h11.4V24H0z'],
    ['#ffb900', 'M12.6 12.6H24V24H12.6z'],
  ],
};
const INSTAGRAM = 'radial-gradient(circle at 28% 108%, #fdd56a 0 8%, #f7743b 34%, #d62e7e 62%, #7b3fc4 100%)';

/** A company's logo, or the first letter of a site we have no logo for. */
export function CompanyIcon({ company, className = 'type-icon' }: { company: Company; className?: string }) {
  const all = useLogos();
  const id = company.brand?.id ?? '';
  const parts = COLORED[id] ?? (all?.[id] ? [['currentColor', all[id][1]] as [string, string]] : null);
  let style: CSSProperties;
  if (COLORED[id]) style = { background: '#fff' };
  else if (all?.[id]) style = { background: id === 'instagram' ? INSTAGRAM : all[id][0], color: inkOn(id === 'instagram' ? '#d62e7e' : all[id][0]) };
  else style = { background: letterColor(company.key), color: '#fff' };
  return (
    <span className={`${className} company-icon`} style={style} aria-hidden>
      {parts ? (
        <svg viewBox="0 0 24 24">
          {parts.map(([fill, d]) => (
            <path key={fill} fill={fill} d={d} />
          ))}
        </svg>
      ) : (
        <span className="company-letter">{(/[\p{L}\p{N}]/u.exec(company.key.startsWith('app:') ? (company.name.split('.').at(-1) ?? '') : company.name)?.[0] ?? '?').toUpperCase()}</span>
      )}
    </span>
  );
}

/** The company's logo for website accounts, the type's icon for everything else. */
export function ItemIcon({ d, size }: { d: ItemData; size?: number }) {
  const company = companyOf(d);
  return company ? <CompanyIcon company={company} /> : <TypeIcon type={d.type} size={size} />;
}

/** Where the credential is used: first URL host, device address or SSID. */
export function placeOf(d: ItemData): string {
  if (d.type === 'login') return appPackage(d.urls?.[0]) ?? displayHost(d.urls?.[0]);
  if (d.type === 'device') return d.host ? `${d.host}${d.port ? ':' + d.port : ''}` : '';
  if (d.type === 'wifi') return d.ssid ?? '';
  if (d.type === 'card') return d.cardNumber ? '•••• ' + d.cardNumber.replace(/\s/g, '').slice(-4) : '';
  return '';
}
