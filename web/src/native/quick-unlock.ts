/**
 * Open the vault with a fingerprint or face (Android app only; android/…/unlock/UnlockPlugin.java).
 *
 * The vault's keys stay on the phone, sealed with a key that Android releases for one use after a
 * strong fingerprint or face. The master password itself is never saved. It is still needed on a
 * new device, and again here when the fingerprints on the phone change.
 */
import { registerPlugin } from '@capacitor/core';
import { AppError, sessionKeys, unlockWithKeys, useVault } from '../state/vault';

interface UnlockPlugin {
  /** none: the phone could do it, but no fingerprint or strong face is set up on it. */
  status(): Promise<{ available: 'yes' | 'none' | 'no' }>;
  /** Seals the keys. Never asks the user for anything. */
  save(o: { user: string; secret: string }): Promise<void>;
  /** Shows Android's prompt. Rejects with the code cancelled, locked, changed or failed. */
  open(o: { user: string; title: string; subtitle: string; cancel: string }): Promise<{ secret: string }>;
  clear(): Promise<void>;
}

const Unlock = registerPlugin<UnlockPlugin>('DarwishUnlock');

export interface PromptText {
  title: string;
  cancel: string;
}

// Which account it is on for, so the lock screen can draw its button at once.
const ON = 'dpm.quickUnlock';
const DECLINED = 'dpm.quickUnlock.declined';

export const quickUnlockStatus = () => Unlock.status().then((s) => s.available, () => 'no' as const);
export const quickUnlockOn = (userId = useVault.getState().account?.userId) => !!userId && localStorage.getItem(ON) === userId;
export const quickUnlockDeclined = () => localStorage.getItem(DECLINED) === useVault.getState().account?.userId;

/** "Not now": it isn't offered again on this phone, and stays in Settings. */
export function declineQuickUnlock() {
  const id = useVault.getState().account?.userId;
  if (id) localStorage.setItem(DECLINED, id);
}

export async function turnOffQuickUnlock() {
  localStorage.removeItem(ON);
  await Unlock.clear().catch(() => undefined);
}

/** The user touched "use password" or went back: nothing to show. */
const wasCancelled = (e: unknown) => (e as { code?: string })?.code === 'cancelled';

async function ask(text: PromptText): Promise<string> {
  const acc = useVault.getState().account;
  if (!acc) throw new AppError('generic');
  try {
    return (await Unlock.open({ user: acc.userId, subtitle: acc.email, ...text })).secret;
  } catch (e) {
    if (wasCancelled(e)) throw e;
    const code = (e as { code?: string })?.code;
    if (code === 'changed') await turnOffQuickUnlock();
    throw new AppError(code === 'changed' ? 'bioChanged' : code === 'locked' ? 'bioLocked' : 'bioFailed');
  }
}

/**
 * Seals the open vault's keys and asks once for the finger or face, so it is only on if it works.
 * `password`: the master password, when it was asked for again. False: cancelled.
 */
export async function turnOnQuickUnlock(text: PromptText, password?: string): Promise<boolean> {
  const user = useVault.getState().account?.userId;
  const secret = await sessionKeys(password);
  if (!user || !secret) throw new AppError('generic');
  try {
    await Unlock.clear();
    await Unlock.save({ user, secret });
    await ask(text);
  } catch (e) {
    await turnOffQuickUnlock();
    if (wasCancelled(e)) return false;
    throw e instanceof AppError ? e : new AppError('bioFailed');
  }
  localStorage.setItem(ON, user);
  localStorage.removeItem(DECLINED);
  return true;
}

/** From the lock screen. False: cancelled, so the user will type the master password. */
export async function quickUnlock(text: PromptText): Promise<boolean> {
  let secret: string;
  try {
    secret = await ask(text);
  } catch (e) {
    if (wasCancelled(e)) return false;
    throw e;
  }
  await unlockWithKeys(secret);
  return true;
}

/** Keeps the saved keys right: replaced with a new master password, deleted when the account leaves the phone. */
export function watchQuickUnlock() {
  useVault.subscribe((s, prev) => {
    if (prev.account && prev.account.userId !== s.account?.userId) return void turnOffQuickUnlock();
    if (s.phase !== 'unlocked' || !s.account || !quickUnlockOn(s.account.userId)) return;
    const user = s.account.userId;
    if (prev.phase === 'unlocked' && prev.account?.protectedKey === s.account.protectedKey) return;
    void sessionKeys()
      .then((secret) => (secret ? Unlock.save({ user, secret }) : undefined))
      .catch(() => turnOffQuickUnlock());
  });
}
