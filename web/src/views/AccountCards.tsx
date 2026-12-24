import { useEffect, useState } from 'react';
import { MessageCircle, BadgeCheck, Send } from 'lucide-react';
import { formatDate, useT, type TKey } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useUi } from '../state/ui';
import { AppError, activateLicense, confirmPhone, disableOtp, refreshSubscription, sendTestAlert, setLoginAlerts, startPhoneSetup, useVault } from '../state/vault';
import { Banner, Button, Field, Modal, Toggle } from '../components/ui';
import { isNativeApp } from '../native/autofill';

const errKey = (e: unknown) => `err_${e instanceof AppError ? e.code : 'generic'}` as TKey;
const DAY = 86_400_000;
const isolate = (s: string) => `⁦${s}⁩`; // keep "+20•••678" left-to-right inside Arabic text

/** Settings card: turn the WhatsApp code at sign-in on or off. */
export function WhatsAppCard() {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const otp = useVault((s) => s.otp);
  const [phone, setPhone] = useState('');
  const [step, setStep] = useState<{ challenge: string; phoneHint: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [testing, setTesting] = useState(false);
  const lang = usePrefs((p) => p.lang);

  if (!otp?.available) return null;

  async function sendTest() {
    setTesting(true);
    setError(null);
    try {
      const hint = await sendTestAlert(lang);
      toast(t('alertsTestSent', { phone: isolate(hint) }));
    } catch (e) {
      setError(errKey(e));
    } finally {
      setTesting(false);
    }
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errKey(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-section">
      <h2>{t('otpSection')}</h2>
      <div className="settings-body">
        {otp.enabled ? (
          <>
            <p className="status-line">
              <MessageCircle size={18} aria-hidden />
              <span>{t('otpOnBody', { phone: isolate(otp.phoneHint ?? '') })}</span>
            </p>
            <div className="alert-toggle">
              <Toggle
                label={t('alertsToggle')}
                checked={otp.alerts !== false}
                onChange={(on) =>
                  void run(async () => {
                    await setLoginAlerts(on);
                    toast(t(on ? 'alertsOn' : 'alertsOff'));
                  })
                }
              />
              <p className="muted field-hint">{t('alertsHint')}</p>
              {otp.alerts !== false && (
                <div>
                  <Button icon={<Send size={16} />} busy={testing} disabled={busy} onClick={sendTest}>
                    {t('alertsTest')}
                  </Button>
                </div>
              )}
            </div>
            <div className="row-actions">
              <Button onClick={() => setDisabling(true)}>{t('otpTurnOff')}</Button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">{t('otpOffBody')}</p>
            {!step ? (
              <div className="inline-form">
                <Field
                  label={t('otpPhone')}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  dir="ltr"
                  placeholder="01012345678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <Button
                  tone="primary"
                  busy={busy}
                  disabled={phone.replace(/\D/g, '').length < 8}
                  onClick={() =>
                    run(async () => {
                      const s = await startPhoneSetup(phone);
                      setStep({ challenge: s.challenge, phoneHint: s.phoneHint });
                      setCode('');
                    })
                  }
                >
                  {t('otpSendCode')}
                </Button>
              </div>
            ) : (
              <>
                <p className="muted">{t('otpCodeSent', { phone: isolate(step.phoneHint) })}</p>
                <div className="inline-form">
                  <Field
                    label={t('otpCode')}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    mono
                    dir="ltr"
                    maxLength={8}
                    className="otp-input"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  />
                  <Button
                    tone="primary"
                    busy={busy}
                    disabled={code.length < 4}
                    onClick={() =>
                      run(async () => {
                        await confirmPhone(step.challenge, code);
                        setStep(null);
                        setPhone('');
                        toast(t('otpTurnedOn'));
                      })
                    }
                  >
                    {t('otpTurnOn')}
                  </Button>
                </div>
                <button type="button" className="link" onClick={() => setStep(null)}>
                  {t('cancel')}
                </button>
              </>
            )}
          </>
        )}
        {error && <Banner tone="danger">{t(error)}</Banner>}
      </div>
      {disabling && <DisableOtpModal onClose={() => setDisabling(false)} />}
    </section>
  );
}

function DisableOtpModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);
  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await disableOtp(pw);
      toast(t('otpTurnedOff'));
      onClose();
    } catch (e) {
      setError(errKey(e));
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t('otpSection')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button tone="danger" busy={busy} disabled={!pw} onClick={submit}>
            {t('otpTurnOff')}
          </Button>
        </>
      }
    >
      <p>{t('otpDisableBody')}</p>
      <Field label={t('masterPassword')} type="password" autoComplete="current-password" autoFocus dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} />
      {error && <Banner tone="danger">{t(error)}</Banner>}
    </Modal>
  );
}

export function daysLeft(until: number | null | undefined) {
  return until ? Math.max(0, Math.ceil((until - Date.now()) / DAY)) : 0;
}

/** Settings card: trial / active / ended, and the licence key box. */
export function SubscriptionCard() {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const toast = useUi((s) => s.toast);
  const sub = useVault((s) => s.subscription);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key: TKey; detail: string | null } | null>(null);

  useEffect(() => {
    void refreshSubscription();
  }, []);

  if (!sub || sub.state === 'off') return null;

  const status =
    sub.state === 'trial'
      ? t('subTrial', { n: daysLeft(sub.until) })
      : sub.state === 'active'
        ? sub.until
          ? t('subActive', { date: formatDate(lang, sub.until) })
          : t('subActiveOpen')
        : sub.state === 'expired'
          ? t('subExpired')
          : t('subUnknown');

  async function activate() {
    setBusy(true);
    setError(null);
    try {
      await activateLicense(key);
      setKey('');
      toast(t('subActivated'));
    } catch (e) {
      setError({ key: errKey(e), detail: e instanceof AppError ? e.detail : null });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-section">
      <h2>{t('subSection')}</h2>
      <div className="settings-body">
        {sub.state === 'expired' ? (
          <Banner tone="danger">{status}</Banner>
        ) : (
          <p className="status-line">
            {sub.state === 'active' && <BadgeCheck size={18} aria-hidden />}
            <span>{status}</span>
          </p>
        )}
        {sub.state !== 'active' && sub.request?.state === 'pending' && (
          <p className="muted">{t('subRequestPending', { id: sub.request.id })}</p>
        )}
        {sub.state !== 'active' && sub.request?.state === 'rejected' && (
          <p className="muted">{t('subRequestRejected', { id: sub.request.id })}</p>
        )}
        {sub.state !== 'active' && (
          <div className="inline-form">
            <Field
              label={t('subKey')}
              mono
              dir="ltr"
              autoComplete="off"
              placeholder="XXXX-XXXX-XXXX-XXXX"
              value={key}
              onChange={(e) => setKey(e.target.value.toUpperCase())}
            />
            <Button tone="primary" busy={busy} disabled={key.trim().length < 6} onClick={activate}>
              {t('subActivate')}
            </Button>
          </div>
        )}
        {error && (
          <Banner tone="danger">
            {t(error.key)}
            {error.detail ? ` (${error.detail})` : ''}
          </Banner>
        )}
        {/* Google Play allows no link to a way of paying outside it. */}
        {sub.subscribeUrl && sub.state !== 'active' && !isNativeApp() && (
          <a className="link" href={sub.subscribeUrl} target="_blank" rel="noopener noreferrer">
            {t('subGet')}
          </a>
        )}
      </div>
    </section>
  );
}
