import { api, type FamilyView } from '../lib/api';
import { familyLink, readFamily, sealName, type WaitDays } from '../lib/family';
import { generateRecoveryCode, keysFromFamilyCode, openVaultKey, rewrapVaultKey } from '../crypto/vault-crypto';
import { AppError, authed, decryptRecords, noteWrite, shareOrigin, toAppError, useVault, verifyMaster } from './vault';

// ---------- the owner ----------

export interface FamilyCard {
  name: string;
  waitDays: WaitDays;
  code: string;
  link: string;
}

async function change(call: () => Promise<Awaited<ReturnType<typeof api.refuseFamily>>>) {
  try {
    const res = await authed(call);
    noteWrite();
    const { vaultKey } = useVault.getState();
    if (vaultKey) useVault.setState({ family: await readFamily(vaultKey, res.family) });
  } catch (e) {
    throw toAppError(e);
  }
}

/** Make a card for somebody. Its code exists only in what this returns: the server gets a hash. */
export async function addFamily(name: string, waitDays: WaitDays, password: string): Promise<FamilyCard> {
  const { vaultKey } = useVault.getState();
  if (!vaultKey) throw new AppError('generic');
  const { acc, keys } = await verifyMaster(password).catch(() => {
    throw new AppError('wrongMaster');
  });
  const code = generateRecoveryCode();
  const card = await keysFromFamilyCode(code);
  const protectedKey = await rewrapVaultKey(keys.wrapKey, acc.protectedKey, card.wrapKey);
  const meta = await sealName(vaultKey, name);
  await change(() => api.addFamily({ authKey: keys.authKey, codeKey: card.authKey, protectedKey, meta, waitDays }));
  return { name, waitDays, code, link: familyLink(shareOrigin(), code) };
}

export const refuseFamily = (id: string) => change(() => api.refuseFamily(id));
export const removeFamily = (id: string) => change(() => api.removeFamily(id));

// ---------- the person with the card (no account) ----------

const cardKeys = (code: string) =>
  keysFromFamilyCode(code).catch(() => {
    throw new AppError('familyUnknown');
  });

async function withCard(code: string, call: (codeKey: string) => Promise<FamilyView>): Promise<FamilyView> {
  try {
    return await call((await cardKeys(code)).authKey);
  } catch (e) {
    throw toAppError(e);
  }
}
export const lookWithCard = (code: string) => withCard(code, api.familyLook);
export const askWithCard = (code: string) => withCard(code, api.familyAsk);

/** Everything in the vault, decrypted here. Nothing is kept: closing the page forgets it. */
export async function openWithCard(code: string) {
  try {
    const keys = await cardKeys(code);
    const res = await api.familyOpen(keys.authKey);
    const { items, folders } = await decryptRecords(await openVaultKey(keys.wrapKey, res.protectedKey), res.records);
    return { items: items.filter((i) => !i.data.trashedAt), folders };
  } catch (e) {
    throw toAppError(e);
  }
}
