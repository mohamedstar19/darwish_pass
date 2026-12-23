import { describe, expect, it } from 'vitest';
import { createVaultKey, decryptJson, encryptJson, generateRecoveryCode, keysFromFamilyCode, keysFromRecoveryCode, openVaultKey, rewrapVaultKey } from '../crypto/vault-crypto';
import { codeFromHash, familyLink, readFamily, sealName, waitKey, WAIT_DAYS } from './family';
import { translate } from '../i18n';

describe('family cards', () => {
  it('open the same vault key, and only with the card’s own code', async () => {
    const owner = await keysFromRecoveryCode(generateRecoveryCode());
    const { vaultKey, wrapped } = await createVaultKey([owner.wrapKey]);
    const code = generateRecoveryCode();
    const card = await keysFromFamilyCode(code);
    const forCard = await rewrapVaultKey(owner.wrapKey, wrapped[0], card.wrapKey);
    const entry = await encryptJson(vaultKey, { title: 'Bank' }, 'item:1');
    // Typed by hand: small letters, spaces instead of dashes.
    const typed = await keysFromFamilyCode(code.toLowerCase().replaceAll('-', ' '));
    expect(typed.authKey).toBe(card.authKey);
    expect(await decryptJson(await openVaultKey(typed.wrapKey, forCard), entry, 'item:1')).toEqual({ title: 'Bank' });
    const other = await keysFromFamilyCode(generateRecoveryCode());
    await expect(openVaultKey(other.wrapKey, forCard)).rejects.toThrow();
  });

  it('never work as a recovery code, nor the other way round', async () => {
    const code = generateRecoveryCode();
    expect((await keysFromFamilyCode(code)).authKey).not.toBe((await keysFromRecoveryCode(code)).authKey);
    await expect(keysFromFamilyCode('ABCD-1')).rejects.toThrow();
  });

  it('recovery codes made before still give the same key', async () => {
    // A fixed code and its key from the released version: changing this locks people out.
    expect((await keysFromRecoveryCode('ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-2345-6789')).authKey).toBe('KxNwinj7mPj5ZskxY+g2AmZu5h4wQ2yw4mmOQOavo7I=');
  });

  it('carry the code in the part of the link that is not sent', () => {
    const code = generateRecoveryCode();
    const link = new URL(familyLink('https://pass.example', code));
    expect(link.pathname + link.search).toBe('/family/');
    expect(codeFromHash(link.hash)).toBe(code);
    for (const bad of ['', '#', '#abc', '#' + code + 'X']) expect(codeFromHash(bad)).toBe(null);
  });

  it('keep the person’s name readable only with the vault key', async () => {
    const { vaultKey } = await createVaultKey([]);
    const meta = await sealName(vaultKey, 'أحمد');
    expect(meta).not.toContain('أحمد');
    const row = { id: 'a', meta, waitDays: 7, requestedAt: null, opensAt: null, openedAt: null, refusedAt: null };
    expect((await readFamily(vaultKey, [row]))[0]).toMatchObject({ id: 'a', name: 'أحمد', waitDays: 7 });
    const stranger = (await createVaultKey([])).vaultKey;
    expect((await readFamily(stranger, [row]))[0].name).toBe('');
  });

  it('have a text for every waiting time, in both languages', () => {
    for (const lang of ['ar', 'en'] as const) for (const d of WAIT_DAYS) expect(translate(lang, waitKey(d))).not.toBe(waitKey(d));
  });
});
