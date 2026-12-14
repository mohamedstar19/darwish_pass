import { CreditCard, Globe, Router, StickyNote, Wifi } from 'lucide-react';
import type { ItemData, ItemType } from '../types';
import { displayHost } from '../lib/url';

export const TYPE_ICON: Record<ItemType, typeof Globe> = {
  login: Globe,
  device: Router,
  wifi: Wifi,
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

/** Where the credential is used: first URL host, device address or SSID. */
export function placeOf(d: ItemData): string {
  if (d.type === 'login') return displayHost(d.urls?.[0]);
  if (d.type === 'device') return d.host ? `${d.host}${d.port ? ':' + d.port : ''}` : '';
  if (d.type === 'wifi') return d.ssid ?? '';
  if (d.type === 'card') return d.cardNumber ? '•••• ' + d.cardNumber.replace(/\s/g, '').slice(-4) : '';
  return '';
}
