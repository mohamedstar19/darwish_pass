// Trusted family: cards that open the vault, to read, if its owner dies. The parts shared by the
// owner's settings and the page the card opens.
import { decryptJson, encryptJson, normalizeRecoveryCode } from '../crypto/vault-crypto';
import type { FamilyRow } from './api';

/** How long the owner has to refuse, in days. The server accepts exactly these. */
export const WAIT_DAYS = [1, 3, 7, 14, 30] as const;
export type WaitDays = (typeof WAIT_DAYS)[number];
/** The text for one of them. */
export const waitKey = (days: number) => `wait_${days as WaitDays}` as const;

export interface FamilyMember extends Omit<FamilyRow, 'meta'> {
  name: string;
}

const META_AAD = 'darwish-pass/family-meta';
export const sealName = (vaultKey: CryptoKey, name: string) => encryptJson(vaultKey, { name }, META_AAD);

export function readFamily(vaultKey: CryptoKey, rows: FamilyRow[]): Promise<FamilyMember[]> {
  return Promise.all(
    rows.map(async ({ meta, ...row }) => {
      const m = await decryptJson<{ name: string }>(vaultKey, meta, META_AAD).catch(() => null);
      return { ...row, name: m?.name ?? '' };
    }),
  );
}

/** The card's link. The code is after the #, so it is never sent to the server. */
export const familyLink = (origin: string, code: string) => `${origin}/family/#${code}`;

/** The code from a card's link, or null. */
export const codeFromHash = (hash: string) => {
  const code = hash.replace(/^#/, '');
  return normalizeRecoveryCode(code) ? code : null;
};
