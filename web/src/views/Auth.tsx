import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, Fingerprint, Printer } from 'lucide-react';
import { useT, type TKey } from '../i18n';
import { usePrefs } from '../state/prefs';
import {
  AppError,
  cancelOtp,
  dismissRecoveryCode,
  findVault,
  lastEmail,
  login,
  logout,
  recover,
  register,
  resendOtp,
  submitOtp,
  submitRecoveryInstead,
  unlock,
  useVault,
} from '../state/vault';
import { useUi } from '../state/ui';
import { estimateStrength } from '../lib/strength';
import { Banner, Button, CodeBlock, Field, Modal, Segmented } from '../components/ui';
import { InstallButton } from '../components/InstallButton';
import { PrivacyLink } from '../components/PrivacyLink';
import { CopyButton, StrengthMeter } from '../components/secret';
import { atVault, vaultUrl } from '../lib/address';
import { isNativeApp } from '../native/autofill';
import { quickUnlock, quickUnlockOn } from '../native/quick-unlock';
import { saveFile } from '../native/save-file';

type Mode = 'login' | 'register' | 'recover' | 'find';

function errorKey(e: unknown): TKey {
  const code = e instanceof AppError ? e.code : 'generic';
  return `err_${code}` as TKey;
}

export function LangSwitch() {
  const lang = usePrefs((p) => p.lang);
  const set = usePrefs((p) => p.set);
  return (
    <Segmented
      label="Language"
      value={lang}
      onChange={(l) => set({ lang: l })}
      options={[
        { value: 'ar', label: 'عربي' },
        { value: 'en', label: 'English' },
      ]}
    />
  );
}

export function Brand() {
  const t = useT();
  return (
    <div className="brand">
      <svg className="brand-mark" viewBox="0 0 40 40" aria-hidden>
        <rect x="3" y="7" width="34" height="26" rx="7" className="bm-tag" />
        <circle cx="11" cy="20" r="3.4" className="bm-hole" />
        <path d="M19 20h13M27 20v4.5M31 20v3" className="bm-key" />
      </svg>
      <div>
        <div className="brand-name">{t('appName')}</div>
        <div className="brand-tagline">{t('tagline')}</div>
      </div>
    </div>
  );
}

function RecoveryCodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <Field
      label={t('recoveryCode')}
      mono
      dir="ltr"
      autoComplete="off"
      placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
      value={value}
      onChange={(e) => onChange(e.target.value.toUpperCase())}
    />
  );
}

/** On /join/: the vault's link was on the locked phone. The recovery code proves whose vault it is. */
function FindVault({ onBack }: { onBack: () => void }) {
  const t = useT();
  const [email, setEmail] = useState(lastEmail());
  const [code, setCode] = useState('');
  const [path, setPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setPath(await findVault(email.trim().toLowerCase(), code));
    } catch (err) {
      setError(errorKey(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-top">
        <LangSwitch />
      </div>
      <form className="tag-card" onSubmit={submit} noValidate>
        <span className="tag-card-hole" aria-hidden />
        <Brand />
        <h1 className="auth-title">{t(path ? 'findDone' : 'findTitle')}</h1>
        {path ? (
          <>
            <div className="vault-link-row">
              <bdi className="mono vault-link" dir="ltr">
                {vaultUrl(path)}
              </bdi>
              <CopyButton value={vaultUrl(path)} />
            </div>
            <p className="muted">{t('findKeep')}</p>
            <a className="btn btn-primary btn-block" href={path}>
              {t('raOpenVault')}
            </a>
          </>
        ) : (
          <>
            <p className="muted">{t('findBody')}</p>
            <Field label={t('email')} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required dir="ltr" />
            <RecoveryCodeField value={code} onChange={setCode} />
            {error && <Banner tone="danger">{t(error)}</Banner>}
            <Button tone="primary" type="submit" busy={busy} className="btn-block" disabled={!email.trim() || !code.trim()}>
              {t('findAction')}
            </Button>
            <div className="auth-links">
              <button type="button" className="link" onClick={onBack}>
                {t('createAccount')}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}

export function AuthScreen() {
  const t = useT();
  const notice = useVault((s) => s.authNotice);
  const [mode, setMode] = useState<Mode>(!atVault() && location.hash === '#find' ? 'find' : lastEmail() && atVault() ? 'login' : 'register');
  const [email, setEmail] = useState(lastEmail());
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(notice ? (`err_${notice}` as TKey) : null);

  const needsNewPassword = mode !== 'login';
  // On /join/ people only create accounts; signing in is at the vault's own address.
  const [joining] = useState(() => !atVault());

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const mail = email.trim().toLowerCase();
    if (needsNewPassword) {
      if (password !== confirm) return setError('err_mismatch');
      if (password.length < 10 || estimateStrength(password, [mail.split('@')[0], name]).score < 3) return setError('err_masterWeak');
    }
    setBusy(true);
    try {
      if (mode === 'login') await login(mail, password);
      else if (mode === 'register') await register(mail, name.trim(), password);
      else await recover(mail, code, password);
    } catch (err) {
      setError(errorKey(err));
    } finally {
      setBusy(false);
    }
  }

  const switchTo = (m: Mode) => {
    setMode(m);
    setError(null);
    setPassword('');
    setConfirm('');
  };

  if (mode === 'find') return <FindVault onBack={() => switchTo('register')} />;

  return (
    <div className="auth-page">
      <div className="auth-top">
        {!joining && <InstallButton compact />}
        <LangSwitch />
      </div>
      <form className="tag-card" onSubmit={submit} noValidate>
        <span className="tag-card-hole" aria-hidden />
        <Brand />
        <h1 className="auth-title">{mode === 'login' ? t('signIn') : mode === 'register' ? t('createAccount') : t('recoverTitle')}</h1>
        {mode === 'recover' && <p className="muted">{t('recoverBody')}</p>}

        <Field label={t('email')} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required dir="ltr" />
        {mode === 'register' && <Field label={t('name')} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
        {mode === 'recover' && (
          <RecoveryCodeField value={code} onChange={setCode} />
        )}
        <Field
          label={mode === 'recover' ? t('newMasterPassword') : t('masterPassword')}
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          dir="ltr"
          hint={mode === 'register' ? t('masterHint') : undefined}
        />
        {needsNewPassword && <StrengthMeter password={password} personal={[email.split('@')[0], name]} />}
        {needsNewPassword && (
          <Field label={t('confirmMasterPassword')} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} dir="ltr" />
        )}

        {error && <Banner tone="danger">{t(error)}</Banner>}
        {busy && <p className="muted working">{t('working')}</p>}

        <Button tone="primary" type="submit" busy={busy} className="btn-block">
          {mode === 'login' ? t('signIn') : mode === 'register' ? t('createAccount') : t('recoverAction')}
        </Button>

        <div className="auth-links">
          {mode === 'login' && (
            <>
              <button type="button" className="link" onClick={() => switchTo('register')}>
                {t('noAccount')}
              </button>
              <button type="button" className="link" onClick={() => switchTo('recover')}>
                {t('forgot')}
              </button>
            </>
          )}
          {joining && (
            <p className="muted">
              {t('joinHaveAccount')}{' '}
              <button type="button" className="link" onClick={() => switchTo('find')}>
                {t('findLink')}
              </button>
            </p>
          )}
          {!joining && mode !== 'login' && (
            <button type="button" className="link" onClick={() => switchTo('login')}>
              {mode === 'register' ? t('haveAccount') : t('backToSignIn')}
            </button>
          )}
        </div>
      </form>
      <p className="auth-foot muted">
        {t('about')} <PrivacyLink />
      </p>
    </div>
  );
}

/** Second step without the phone: the recovery code. */
function WithoutPhone({ onBack }: { onBack: () => void }) {
  const t = useT();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await submitRecoveryInstead(code);
    } catch (err) {
      setError(errorKey(err));
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-top">
        <LangSwitch />
      </div>
      <form className="tag-card" onSubmit={submit}>
        <span className="tag-card-hole" aria-hidden />
        <Brand />
        <h1 className="auth-title">{t('npTitle')}</h1>
        <p className="muted">{t('npBody')}</p>
        <RecoveryCodeField value={code} onChange={setCode} />
        <p className="muted">{t('npComputer')}</p>
        {error && <Banner tone="danger">{t(error)}</Banner>}
        <Button tone="primary" type="submit" busy={busy} className="btn-block" disabled={!code.trim()}>
          {t('signIn')}
        </Button>
        <div className="auth-links">
          <button type="button" className="link" onClick={onBack}>
            {t('npBack')}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Second step of signing in: the code sent on WhatsApp. */
export function OtpScreen() {
  const t = useT();
  const pending = useVault((s) => s.otpPending);
  const toast = useUi((s) => s.toast);
  const [code, setCode] = useState('');
  const [trust, setTrust] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);
  const [wait, setWait] = useState(30);
  const [noPhone, setNoPhone] = useState(false);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await submitOtp(code, trust);
    } catch (err) {
      setError(errorKey(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    try {
      await resendOtp();
      setWait(30);
      toast(t('otpResent'));
    } catch (err) {
      setError(errorKey(err));
    }
  }

  if (noPhone) return <WithoutPhone onBack={() => setNoPhone(false)} />;

  return (
    <div className="auth-page">
      <div className="auth-top">
        <LangSwitch />
      </div>
      <form className="tag-card" onSubmit={submit}>
        <span className="tag-card-hole" aria-hidden />
        <Brand />
        <h1 className="auth-title">{t('otpTitle')}</h1>
        <p className="muted">{t('otpBody', { phone: '\u2066' + (pending?.phoneHint ?? '') + '\u2069' })}</p>
        <Field
          label={t('otpCode')}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          mono
          dir="ltr"
          maxLength={8}
          className="otp-input"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
        <label className="check-line">
          <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
          <span>{t('otpTrust')}</span>
        </label>
        {error && <Banner tone="danger">{t(error)}</Banner>}
        <Button tone="primary" type="submit" busy={busy} className="btn-block" disabled={code.length < 4}>
          {t('otpVerify')}
        </Button>
        <div className="auth-links">
          <button type="button" className="link" disabled={wait > 0} onClick={() => void resend()}>
            {wait > 0 ? t('otpResendIn', { n: wait }) : t('otpResend')}
          </button>
          <button type="button" className="link" onClick={() => setNoPhone(true)}>
            {t('npLink')}
          </button>
          <button type="button" className="link" onClick={() => cancelOtp()}>
            {t('backToSignIn')}
          </button>
        </div>
      </form>
    </div>
  );
}

export function UnlockScreen() {
  const t = useT();
  const account = useVault((s) => s.account);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);
  const [bio, setBio] = useState(() => isNativeApp() && quickUnlockOn());
  const asking = useRef(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await unlock(password);
    } catch (err) {
      setError(errorKey(err));
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  async function openWithBio() {
    if (asking.current) return;
    asking.current = true;
    setError(null);
    try {
      await quickUnlock({ title: t('bioPrompt'), cancel: t('bioUsePassword') });
    } catch (err) {
      setError(errorKey(err));
      setBio(quickUnlockOn());
    } finally {
      asking.current = false;
    }
  }

  // Asks by itself when the app opens or comes back, but not right after the Lock button.
  useEffect(() => {
    if (!bio) return;
    const ask = () => document.visibilityState === 'visible' && void openWithBio();
    if (!useVault.getState().lockedByHand) ask();
    document.addEventListener('visibilitychange', ask);
    return () => document.removeEventListener('visibilitychange', ask);
  }, [bio]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="auth-page">
      <div className="auth-top">
        <InstallButton compact />
        <LangSwitch />
      </div>
      <form className="tag-card" onSubmit={submit}>
        <span className="tag-card-hole" aria-hidden />
        <Brand />
        <h1 className="auth-title">{t('unlockTitle')}</h1>
        <div className="unlock-who">
          {account?.name && <strong>{account.name}</strong>}
          <span dir="ltr">{account?.email}</span>
        </div>
        {bio && (
          <Button tone="primary" icon={<Fingerprint size={20} />} className="btn-block" disabled={busy} onClick={() => void openWithBio()}>
            {t('bioOpen')}
          </Button>
        )}
        <input type="email" autoComplete="username" value={account?.email ?? ''} readOnly hidden />
        <Field
          label={t(bio ? 'bioOr' : 'masterPassword')}
          type="password"
          autoComplete="current-password"
          autoFocus={!bio}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          dir="ltr"
        />
        {error && <Banner tone="danger">{t(error)}</Banner>}
        {busy && <p className="muted working">{t('working')}</p>}
        <Button tone={bio ? 'plain' : 'primary'} type="submit" busy={busy} className="btn-block" disabled={!password}>
          {t('unlock')}
        </Button>
        <div className="auth-links">
          <button type="button" className="link" onClick={() => void logout()}>
            {t('notYou')}
          </button>
        </div>
      </form>
    </div>
  );
}

export function RecoveryKit({ code, onDone }: { code: string; onDone?: () => void }) {
  const t = useT();
  const email = useVault((s) => s.account?.email ?? '');
  const path = useVault((s) => s.account?.vaultPath);
  const link = path ? vaultUrl(path) : null;
  const text = `${t('recoveryKitFile')}\n${email}\n\n${code}\n\n${t('recoveryKitBody')}\n${link ? `\n${t('vaultLink')}\n${link}\n` : ''}`;
  const finish = onDone ?? dismissRecoveryCode;

  return (
    <Modal title={t('recoveryKitTitle')} onClose={finish}>
      <p>{t('recoveryKitBody')}</p>
      <CodeBlock code={code} />
      {link && (
        <p>
          {t('vaultLinkKeep')}{' '}
          <bdi className="mono vault-link" dir="ltr">
            {link}
          </bdi>
        </p>
      )}
      <div className="row-actions">
        <CopyButton value={code} />
        <Button icon={<Download size={17} />} onClick={() => void saveFile('darwish-pass-recovery-code.txt', text, 'text/plain')}>
          {t('download')}
        </Button>
        {/* Android's in-app browser can't print. */}
        {!isNativeApp() && (
          <Button icon={<Printer size={17} />} onClick={() => window.print()}>
            {t('print')}
          </Button>
        )}
      </div>
      <Button tone="primary" className="btn-block" onClick={finish}>
        {t('savedIt')}
      </Button>
    </Modal>
  );
}
