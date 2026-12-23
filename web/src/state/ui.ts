import { create } from 'zustand';
import type { ItemType } from '../types';

export type View = 'vault' | 'generator' | 'security' | 'settings' | 'admin';
export type Filter =
  | { kind: 'all' }
  | { kind: 'favorites' }
  | { kind: 'trash' }
  | { kind: 'type'; type: ItemType }
  | { kind: 'company'; key: string }
  | { kind: 'folder'; folderId: string | null };

export interface Editor {
  id: string | null; // null = new
  type: ItemType;
}

interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

interface UiState {
  view: View;
  filter: Filter;
  query: string;
  selectedId: string | null;
  /** Company sections that are open in the list. */
  openCompanies: string[];
  editor: Editor | null;
  toasts: Toast[];
  setView: (v: View) => void;
  setFilter: (f: Filter) => void;
  setQuery: (q: string) => void;
  select: (id: string | null) => void;
  setCompanyOpen: (key: string, open: boolean) => void;
  openEditor: (e: Editor | null) => void;
  toast: (text: string, tone?: Toast['tone']) => void;
  dismiss: (id: number) => void;
}

let toastId = 0;

export const useUi = create<UiState>((set) => ({
  view: 'vault',
  filter: { kind: 'all' },
  query: '',
  selectedId: null,
  openCompanies: [],
  editor: null,
  toasts: [],
  setView: (view) => set({ view, editor: null }),
  setFilter: (filter) => set({ filter, view: 'vault', selectedId: null }),
  setQuery: (query) => set({ query }),
  select: (selectedId) => set({ selectedId, editor: null }),
  setCompanyOpen: (key, open) => set((s) => ({ openCompanies: open ? [...new Set([...s.openCompanies, key])] : s.openCompanies.filter((k) => k !== key) })),
  openEditor: (editor) => set({ editor }),
  toast: (text, tone = 'ok') => {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), tone === 'error' ? 6000 : 3200);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
