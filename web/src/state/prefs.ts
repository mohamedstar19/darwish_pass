import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'system' | 'light' | 'dark';

export interface Prefs {
  lang: 'ar' | 'en';
  theme: Theme;
  lockMinutes: number;
  clipboardSeconds: number; // 0 = never
  /** Website logins with a device address that the user chose to keep as they are. */
  keepAsLogins: string[];
  set: (patch: Partial<Omit<Prefs, 'set'>>) => void;
}

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      lang: navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'ar',
      theme: 'system',
      lockMinutes: 15,
      clipboardSeconds: 30,
      keepAsLogins: [],
      set: (patch) => set(patch),
    }),
    { name: 'dpm.prefs' },
  ),
);
