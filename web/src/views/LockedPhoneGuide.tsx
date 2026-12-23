import { useState } from 'react';
import { useT } from '../i18n';
import { useVault } from '../state/vault';
import { vaultUrl } from '../lib/address';
import { CopyButton } from '../components/secret';
import { NewRecoveryCode } from './SettingsView';

/**
 * On a saved phone lock: how to reach it once that phone is locked. The app, the vault's link and
 * the WhatsApp code can all be on that phone, so each step says what to use instead.
 */
export function LockedPhoneGuide() {
  const t = useT();
  const path = useVault((s) => s.account?.vaultPath);
  const code = useVault((s) => !!s.otp?.enabled);
  const [making, setMaking] = useState(false);
  const link = path ? vaultUrl(path) : null;
  return (
    <section className="locked-guide">
      <h3>{t('lgTitle')}</h3>
      <ol>
        <li>
          {t('lgOpen')}
          {link && (
            <span className="vault-link-row">
              <bdi className="mono vault-link" dir="ltr">
                {link}
              </bdi>
              <CopyButton value={link} />
            </span>
          )}
        </li>
        <li>{t('lgSignIn')}</li>
        {code && <li>{t('lgCode')}</li>}
        <li>{t('lgShow')}</li>
      </ol>
      <p className="locked-guide-keep">{t(code ? 'lgKeepCode' : 'lgKeep')}</p>
      <button type="button" className="link" onClick={() => setMaking(true)}>
        {t('lgNoCode')}
      </button>
      {making && <NewRecoveryCode onClose={() => setMaking(false)} />}
    </section>
  );
}
