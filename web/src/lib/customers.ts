import type { AdminCustomer } from './api';

export type CustomerFilter = 'all' | 'trial' | 'active' | 'expired';

const DAY = 86_400_000;

export function tally(list: AdminCustomer[], now: number) {
  const by = (state: string) => list.filter((c) => c.subscription.state === state).length;
  return {
    total: list.length,
    newMonth: list.filter((c) => now - c.createdAt < 30 * DAY).length,
    activeWeek: list.filter((c) => c.lastSeen && now - c.lastSeen < 7 * DAY).length,
    trial: by('trial'),
    active: by('active'),
    expired: by('expired'),
  };
}

/** Name, e-mail, or a phone number however it is typed: 0101 234 5678 finds +201012345678. */
export function matchesCustomer(c: AdminCustomer, filter: CustomerFilter, query: string): boolean {
  if (filter !== 'all' && c.subscription.state !== filter) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (`${c.name} ${c.email}`.toLowerCase().includes(q)) return true;
  const digits = q.replace(/[\s\-+().]/g, '').replace(/^0+/, '');
  return /^\d{3,}$/.test(digits) && (c.phone ?? '').includes(digits);
}
