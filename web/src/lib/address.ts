// Where the vault opens. The server can keep that address to itself (VAULT_PATH): the public site
// doesn't show it, and only a signed-in account is told it. The vault's own page carries it in a tag;
// the other pages that load this code (/join/, /s/, /r/, /family/) don't have it.
import { isNativeApp, NATIVE_SERVER } from '../native/autofill';

let path = document.querySelector<HTMLMetaElement>('meta[name="vault-path"]')?.content ?? null;

/** True on the vault's own page. Elsewhere there is no way to sign in, only to create an account. */
export const atVault = () => path !== null || isNativeApp() || import.meta.env.DEV;

export const vaultUrl = (p: string) => (isNativeApp() ? NATIVE_SERVER : location.origin) + p;

/** Keeps the page working offline. It covers the vault's address only. */
export function startWorker() {
  if (!path || isNativeApp() || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register(`${path}sw.js`, { scope: path }).catch(() => undefined);
}

/** A new account was made on /join/, or the address changed: carry on at the vault's address. */
export function settleAt(p: string) {
  if (isNativeApp() || import.meta.env.DEV || p === path) return;
  path = p;
  history.replaceState(history.state, '', p);
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]') ?? document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'manifest' }));
  link.href = `${p}manifest.webmanifest`;
  startWorker();
}
