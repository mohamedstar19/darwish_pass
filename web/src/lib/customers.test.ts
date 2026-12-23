import { describe, expect, it } from 'vitest';
import type { AdminCustomer } from './api';
import { matchesCustomer, tally } from './customers';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const customer = (p: Partial<AdminCustomer>): AdminCustomer => ({
  id: 'x', email: 'a@example.test', name: 'Ahmed Ali', phone: '+201012345678', otp: true, createdAt: NOW - DAY, lastSeen: NOW, entries: 3, devices: 1,
  subscription: { state: 'trial', until: NOW + DAY, hasKey: false }, request: null, ...p,
});

describe('customers', () => {
  it('counts states, new customers and active ones', () => {
    const list = [
      customer({}),
      customer({ createdAt: NOW - 90 * DAY, lastSeen: NOW - 8 * DAY, subscription: { state: 'active', until: null, hasKey: true } }),
      customer({ createdAt: NOW - 90 * DAY, lastSeen: null, subscription: { state: 'expired', until: NOW - DAY, hasKey: false } }),
      customer({ subscription: { state: 'unknown', until: null, hasKey: false } }),
    ];
    expect(tally(list, NOW)).toEqual({ total: 4, newMonth: 2, activeWeek: 2, trial: 1, active: 1, expired: 1 });
  });

  it('finds a customer by name, e-mail or phone, however the number is typed', () => {
    for (const q of ['ahmed', 'EXAMPLE.test', '01012345678', '0101 234 5678', '+20 101', '345678', '']) expect(matchesCustomer(customer({}), 'all', q), q).toBe(true);
    expect(matchesCustomer(customer({}), 'all', 'mona')).toBe(false);
    expect(matchesCustomer(customer({ phone: null }), 'all', '0101')).toBe(false);
    expect(matchesCustomer(customer({}), 'active', '')).toBe(false);
  });
});
