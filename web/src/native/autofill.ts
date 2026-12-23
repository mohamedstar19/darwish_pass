/**
 * Bridge to the Android app's autofill service (android/…/autofill). Only used inside the
 * native app; in a browser every call is skipped.
 *
 * When the user turns autofill on, the app hands the service a copy of the login entries. The
 * service keeps it encrypted on the phone with a key that only opens after the fingerprint or
 * screen lock, so other apps get a password only when the user unlocks and picks an entry.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { create } from 'zustand';
import { appPackage, isAppAddress, parseUrl, registrableDomain } from '../lib/url';
import type { VaultItem } from '../types';

export const isNativeApp = () => Capacitor.isNativePlatform();

/** The server the app talks to. The web vault uses its own origin instead. */
export const NATIVE_SERVER = (import.meta.env.VITE_API_BASE as string | undefined) || 'https://pass.darwish-tech.com';

export interface AutofillEntry {
  id: string;
  title: string;
  label: string;
  username: string;
  password: string;
  /** Registrable domains of web addresses, or the exact host of a device / IP address. */
  domains: string[];
  /** Android package names, from androidapp://… and Google's android://…@… addresses. */
  apps: string[];
}

export interface AutofillStatus {
  /** Android 9 or newer. */
  supported: boolean;
  /** Darwish Pass is the phone's autofill service. */
  enabled: boolean;
  /** The phone has a copy of the entries. */
  ready: boolean;
  /** The phone has a screen lock (needed to protect the copy). */
  secure: boolean;
  /** Chrome's "Autofill using another service" switch; "none" when Chrome isn't installed. */
  chrome?: 'on' | 'off' | 'unknown' | 'none';
}

/** A password typed into another app or a browser, which Android asked us to save. */
export interface SaveRequest {
  username: string;
  password: string;
  domain?: string;
  app?: string;
  appName?: string;
  /** The entry that was filled there, if the user filled one before changing the password. */
  filledId?: string;
}

interface AutofillPlugin {
  status(): Promise<AutofillStatus>;
  openSettings(): Promise<void>;
  /** Chrome's autofill settings page (rejects when Chrome can't open it). */
  openChromeSettings(): Promise<void>;
  setIndex(o: { entries: AutofillEntry[] }): Promise<void>;
  clearIndex(): Promise<void>;
  /** Addresses the user linked to an entry while filling ("remember for this app"). */
  takeLinks(): Promise<{ links: { id: string; uri: string }[] }>;
  addListener(event: 'saveRequest', fn: (r: SaveRequest) => void): Promise<PluginListenerHandle>;
}

export const Autofill = registerPlugin<AutofillPlugin>('DarwishAutofill');

const PREF = 'dpm.autofill';
export const autofillWanted = () => localStorage.getItem(PREF) === 'on';
export const setAutofillWanted = (on: boolean) => (on ? localStorage.setItem(PREF, 'on') : localStorage.removeItem(PREF));

export const appUri = (pkg: string) => `androidapp://${pkg}`;

export function toAutofillEntry(it: VaultItem): AutofillEntry | null {
  const d = it.data;
  if (d.trashedAt || (d.type !== 'login' && d.type !== 'device')) return null;
  if (!d.password) return null;
  if (d.reprompt) return null; // protected: open it in the app with the master password
  const domains = new Set<string>();
  const apps = new Set<string>();
  // A website login's addresses, plus places remembered from the phone (any entry type).
  const places = [...(d.type === 'login' ? (d.urls ?? []) : []), ...(d.autofillLinks ?? [])];
  for (const raw of places) {
    const app = appPackage(raw);
    if (app) {
      apps.add(app.toLowerCase());
      continue;
    }
    const p = parseUrl(raw);
    // An app is never a website: "com.mybank.app" must not fill on mybank.app.
    if (p && !isAppAddress(raw)) domains.add(registrableDomain(p.host));
  }
  // A router or device: its exact address.
  if (d.type === 'device' && d.host?.trim()) {
    const p = parseUrl(d.host.trim());
    if (p) domains.add(p.host);
  }
  return {
    id: it.id,
    title: d.title || '',
    label: d.label ?? '',
    username: d.username ?? '',
    password: d.password,
    domains: [...domains],
    apps: [...apps],
  };
}

/**
 * Does this entry belong to the app or site asking? The Android service uses the same rule
 * (AutofillIndex.java): a site matches its registrable domain and subdomains; an app matches by
 * package name. Ports are ignored: Android doesn't report them.
 */
export function entryMatches(e: AutofillEntry, at: { domain?: string; app?: string }): boolean {
  const dom = at.domain?.toLowerCase().replace(/\.$/, '');
  if (dom) return e.domains.some((d) => dom === d || dom.endsWith('.' + d));
  return !!at.app && e.apps.includes(at.app.toLowerCase());
}

/** Save requests waiting for the vault to be open. */
export const useSaveRequests = create<{ queue: SaveRequest[] }>(() => ({ queue: [] }));
export const dropSaveRequest = () => useSaveRequests.setState((s) => ({ queue: s.queue.slice(1) }));
