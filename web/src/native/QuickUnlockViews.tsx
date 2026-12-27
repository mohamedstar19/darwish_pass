import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { useT, type TKey } from '../i18n';
import { useUi } from '../state/ui';
import { AppError, sessionKeys, useVault } from '../state/vault';
import { Banner, Button, Modal } from '../components/ui';
import { PasswordPrompt } from '../components/PasswordPrompt';
import { useSaveRequests } from './autofill';
import { declineQuickUnlock, quickUnlockDeclined, quickUnlockOn, quickUnlockStatus, turnOffQuickUnlock, turnOnQuickUnlock } from './quick-unlock';

/** Settings card (Android app only): open the vault with a fingerprint or face. */
export function QuickUnlockCard() {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const [available, setAvailable] = useState<'yes' | 'none' | 'no' | null>(null);
  const [on, setOn] = useState(quickUnlockOn);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    // Checked again when the user comes back from adding a fingerprint in Android's settings.
    const refresh = () => document.visibilityState === 'visible' && void quickUnlockStatus().then(setAvailable);
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  async function turnOn(password: string) {
    const done = await turnOnQuickUnlock({ title: t('bioPrompt'), cancel: t('cancel') }, password);
    setAsking(false);
    setOn(done);
    if (done) toast(t('bioTurnedOn'));
  }

  async function turnOff() {
    await turnOffQuickUnlock();
    declineQuickUnlock(); // turned off on purpose, so it isn't offered at the next unlock
    setOn(false);
    toast(t('bioTurnedOff'));
  }

  if (!available) return null;
  return (
    <section className="settings-section">
      <h2>{t('bioSection')}</h2>
      <div className="settings-body">
        <p className="muted">{t(available === 'yes' || on ? 'bioBody' : available === 'none' ? 'bioNone' : 'bioNo')}</p>
        {on ? (
          <>
            <p className="status-line">
              <Fingerprint size={18} aria-hidden />
              <span>{t('bioOn')}</span>
            </p>
            <p className="muted">{t('bioKeepMaster')}</p>
            <div className="row-actions">
              <Button onClick={turnOff}>{t('afTurnOff')}</Button>
            </div>
          </>
        ) : (
          available === 'yes' && (
            <div className="row-actions">
              <Button tone="primary" icon={<Fingerprint size={16} />} onClick={() => setAsking(true)}>
                {t('bioTurnOn')}
              </Button>
            </div>
          )
        )}
      </div>
      {asking && <PasswordPrompt title={t('bioSection')} body={t('bioAskMaster')} action={t('bioTurnOn')} onClose={() => setAsking(false)} onSubmit={turnOn} />}
    </section>
  );
}

/** Offered once, right after the master password was typed. */
export function QuickUnlockOffer() {
  const t = useT();
  const toast = useUi((s) => s.toast);
  // The recovery code and a password waiting to be saved come first.
  const waiting = useVault((s) => Boolean(s.recoveryCode));
  const saving = useSaveRequests((s) => s.queue.length > 0);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);

  useEffect(() => {
    if (quickUnlockOn() || quickUnlockDeclined()) return;
    void Promise.all([quickUnlockStatus(), sessionKeys()]).then(([available, keys]) => setShow(available === 'yes' && keys !== null), () => undefined);
  }, []);

  if (!show || waiting || saving) return null;

  async function turnOn() {
    setBusy(true);
    setError(null);
    try {
      if (await turnOnQuickUnlock({ title: t('bioPrompt'), cancel: t('cancel') })) {
        toast(t('bioTurnedOn'));
        setShow(false);
      }
    } catch (e) {
      setError(`err_${e instanceof AppError ? e.code : 'generic'}` as TKey);
    } finally {
      setBusy(false);
    }
  }

  function notNow() {
    declineQuickUnlock();
    setShow(false);
  }

  return (
    <Modal
      title={t('bioOfferTitle')}
      onClose={notNow}
      footer={
        <>
          <Button onClick={notNow}>{t('notNow')}</Button>
          <Button tone="primary" icon={<Fingerprint size={16} />} busy={busy} onClick={turnOn}>
            {t('bioTurnOn')}
          </Button>
        </>
      }
    >
      <p>{t('bioBody')}</p>
      <p className="muted">{t('bioKeepMaster')}</p>
      {error && <Banner tone="danger">{t(error)}</Banner>}
    </Modal>
  );
}
