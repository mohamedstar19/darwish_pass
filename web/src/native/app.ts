/** Start-up for the Android app: server address, fingerprint unlock, autofill copy, save requests from other apps. */
import { setBaseUrl, setDeviceName } from '../lib/api';
import { patchItem, useVault } from '../state/vault';
import { watchQuickUnlock } from './quick-unlock';
import { Autofill, NATIVE_SERVER, autofillWanted, toAutofillEntry, useSaveRequests, type AutofillEntry } from './autofill';

let lastSent = '';
let timer: ReturnType<typeof setTimeout> | undefined;

/** Give the autofill service the current entries (only when the user turned autofill on). */
export async function pushAutofillIndex(force = false) {
  const { phase, items } = useVault.getState();
  if (phase !== 'unlocked' || !autofillWanted()) return;
  const entries = items.map(toAutofillEntry).filter((e): e is AutofillEntry => e !== null);
  const json = JSON.stringify(entries);
  if (!force && json === lastSent) return;
  await Autofill.setIndex({ entries });
  lastSent = json;
}

export async function clearAutofillIndex() {
  lastSent = '';
  await Autofill.clearIndex().catch(() => undefined);
}

/**
 * "Remember for this app" choices made while filling: add those places to the entries.
 * Website logins get them as another address; routers and other entries keep them in autofillLinks.
 */
export async function applyLinks() {
  if (useVault.getState().phase !== 'unlocked') return;
  const { links } = await Autofill.takeLinks().catch(() => ({ links: [] as { id: string; uri: string }[] }));
  for (const { id, uri } of links) {
    const item = useVault.getState().items.find((i) => i.id === id);
    if (!item || item.data.trashedAt) continue;
    const d = item.data;
    const known = [...(d.urls ?? []), ...(d.autofillLinks ?? [])];
    if (known.some((u) => u.trim().toLowerCase() === uri.toLowerCase())) continue;
    const change = d.type === 'login' ? { urls: [...(d.urls ?? []), uri] } : { autofillLinks: [...(d.autofillLinks ?? []), uri] };
    await patchItem(id, change).catch(() => undefined);
  }
}

export function initNativeApp() {
  setBaseUrl(NATIVE_SERVER);
  setDeviceName('Darwish Pass · Android');
  watchQuickUnlock();

  void Autofill.addListener('saveRequest', async (r) => {
    if (!r?.password) return;
    // A link remembered a moment ago decides which entries the save dialog offers to update.
    await applyLinks();
    useSaveRequests.setState((s) => ({ queue: [...s.queue, r] }));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void applyLinks();
  });

  useVault.subscribe((s, prev) => {
    // Signed out (or the account was deleted): remove the phone's copy.
    if (prev.account && !s.account) void clearAutofillIndex();
    if (s.phase !== 'unlocked') return;
    if (prev.phase !== 'unlocked') void applyLinks();
    if (s.items !== prev.items || prev.phase !== 'unlocked') {
      clearTimeout(timer);
      timer = setTimeout(() => void pushAutofillIndex().catch(() => undefined), 400);
    }
  });
}
