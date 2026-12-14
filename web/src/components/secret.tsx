import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, Copy, ExternalLink, Eye, EyeOff } from 'lucide-react';
import { useT } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useUi } from '../state/ui';
import { IconButton } from './ui';
import { estimateStrength } from '../lib/strength';
import { parseTotp, totp, type TotpConfig } from '../lib/totp';

let clearTimer: ReturnType<typeof setTimeout> | undefined;

export function useCopy() {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const seconds = usePrefs((p) => p.clipboardSeconds);
  return async (value: string, secret = false) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      toast(t('err_generic'), 'error');
      return false;
    }
    if (secret && seconds > 0) {
      clearTimeout(clearTimer);
      clearTimer = setTimeout(() => navigator.clipboard.writeText('').catch(() => undefined), seconds * 1000);
      toast(t('copiedClears', { s: seconds }));
    } else toast(t('copied'));
    return true;
  };
}

/** Password rendered character by character: digits and symbols coloured so they read unambiguously. */
export function PasswordText({ value, className = '' }: { value: string; className?: string }) {
  return (
    <span className={`pw ${className}`} dir="ltr">
      {Array.from(value).map((ch, i) => (
        <span key={i} className={/[0-9]/.test(ch) ? 'pw-d' : /[a-zA-Z]/.test(ch) ? undefined : 'pw-s'}>
          {ch}
        </span>
      ))}
    </span>
  );
}

export function CopyButton({ value, secret, onCopied }: { value: string; secret?: boolean; onCopied?: () => void }) {
  const t = useT();
  const copy = useCopy();
  const [done, setDone] = useState(false);
  return (
    <IconButton
      label={t('copy')}
      onClick={async () => {
        if (await copy(value, secret)) {
          setDone(true);
          onCopied?.();
          setTimeout(() => setDone(false), 1500);
        }
      }}
    >
      {done ? <Check size={17} /> : <Copy size={17} />}
    </IconButton>
  );
}

/** One read-only line in the entry details. */
export function DetailRow({
  label,
  value,
  secret,
  mono,
  href,
  children,
  onCopied,
  locked,
}: {
  label: string;
  value: string;
  /** Protected entry not opened yet: secrets stay masked, with no show or copy. */
  locked?: boolean;
  secret?: boolean;
  mono?: boolean;
  href?: string | null;
  children?: ReactNode;
  onCopied?: () => void;
}) {
  const t = useT();
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(false), [value]);
  if (!value) return null;
  return (
    <div className="detail-row">
      <div className="detail-main">
        <span className="detail-label">{label}</span>
        <span className={`detail-value ${mono || secret ? 'mono' : ''}`} dir={mono || secret ? 'ltr' : 'auto'}>
          {secret ? shown && !locked ? <PasswordText value={value} /> : <span className="masked">{'•'.repeat(Math.min(value.length, 16))}</span> : value}
        </span>
        {children}
      </div>
      <div className="detail-actions">
        {href && (
          <a className="icon-btn" href={href} target="_blank" rel="noopener noreferrer" aria-label={t('open')} title={t('open')}>
            <ExternalLink size={17} />
          </a>
        )}
        {secret && !locked && (
          <IconButton label={shown ? t('hide') : t('show')} onClick={() => setShown(!shown)}>
            {shown ? <EyeOff size={17} /> : <Eye size={17} />}
          </IconButton>
        )}
        {!(secret && locked) && <CopyButton value={value} secret={secret} onCopied={onCopied} />}
      </div>
    </div>
  );
}

export function StrengthMeter({ password, personal = [], showWarnings = true }: { password: string; personal?: string[]; showWarnings?: boolean }) {
  const t = useT();
  const s = useMemo(() => estimateStrength(password, personal), [password, personal]);
  if (!password) return null;
  return (
    <div className={`strength s${s.score}`}>
      <div className="strength-bar" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={i < Math.max(1, s.score) ? 'on' : ''} />
        ))}
      </div>
      <span className="strength-label">{t(`strength_${s.score}` as const)}</span>
      <span className="strength-bits">{t('bits', { n: s.bits })}</span>
      {showWarnings && s.warnings.length > 0 && s.score < 3 && (
        <ul className="strength-warn">
          {s.warnings.slice(0, 3).map((w) => (
            <li key={w}>{t(`w_${w}` as const)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function TotpCode({ secret }: { secret: string }) {
  const t = useT();
  const cfg = useMemo<TotpConfig | null>(() => parseTotp(secret), [secret]);
  const [state, setState] = useState<{ code: string; remaining: number } | null>(null);
  useEffect(() => {
    if (!cfg) return;
    let alive = true;
    const tick = () => totp(cfg).then((r) => alive && setState(r));
    tick();
    const timer = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [cfg]);
  if (!cfg || !state) return null;
  const pct = state.remaining / cfg.period;
  const half = Math.ceil(state.code.length / 2);
  return (
    <div className="detail-row totp-row">
      <div className="detail-main">
        <span className="detail-label">{t('totp')}</span>
        <span className="totp-code mono" dir="ltr">
          {state.code.slice(0, half)} {state.code.slice(half)}
        </span>
      </div>
      <div className="detail-actions">
        <svg className={`totp-ring ${state.remaining <= 5 ? 'ending' : ''}`} viewBox="0 0 36 36" aria-label={`${state.remaining}s`}>
          <circle cx="18" cy="18" r="15" className="ring-bg" />
          <circle cx="18" cy="18" r="15" className="ring-fg" strokeDasharray={`${pct * 94.25} 94.25`} />
          <text x="18" y="22" textAnchor="middle">
            {state.remaining}
          </text>
        </svg>
        <CopyButton value={state.code} />
      </div>
    </div>
  );
}
