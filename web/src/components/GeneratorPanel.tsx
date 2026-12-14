import { useCallback, useEffect, useState } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { RefreshCw } from 'lucide-react';
import { useT } from '../i18n';
import {
  DEFAULT_PASSPHRASE,
  DEFAULT_PASSWORD,
  PRESETS,
  generatePassphrase,
  generatePassword,
  generatePin,
  type PassphraseOptions,
  type PasswordOptions,
} from '../lib/generator';
import { rememberGenerated } from '../state/vault';
import { Button, Segmented, Toggle } from './ui';
import { CopyButton, PasswordText, StrengthMeter } from './secret';

type Mode = 'password' | 'passphrase' | 'pin';

interface GenPrefs {
  mode: Mode;
  password: PasswordOptions;
  passphrase: PassphraseOptions;
  pinLength: number;
}

const useGenPrefs = create<GenPrefs>()(
  persist(
    () => ({ mode: 'password' as Mode, password: DEFAULT_PASSWORD, passphrase: DEFAULT_PASSPHRASE, pinLength: 6 }),
    { name: 'dpm.generator' },
  ),
);

function make(p: GenPrefs): string {
  if (p.mode === 'passphrase') return generatePassphrase(p.passphrase);
  if (p.mode === 'pin') return generatePin(p.pinLength);
  return generatePassword(p.password);
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <label className="stepper">
      <span>{label}</span>
      <input type="number" min={min} max={max} value={value} onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))} />
    </label>
  );
}

export function GeneratorPanel({ onUse, compact }: { onUse?: (value: string) => void; compact?: boolean }) {
  const t = useT();
  const prefs = useGenPrefs();
  const [value, setValue] = useState(() => make(useGenPrefs.getState()));

  const regenerate = useCallback(() => setValue(make(useGenPrefs.getState())), []);
  useEffect(regenerate, [prefs.mode, prefs.password, prefs.passphrase, prefs.pinLength, regenerate]);

  const setPw = (patch: Partial<PasswordOptions>) => {
    const next = { ...prefs.password, ...patch };
    if (!next.lower && !next.upper && !next.digits && !next.symbols) return;
    useGenPrefs.setState({ password: next });
  };
  const setPp = (patch: Partial<PassphraseOptions>) => useGenPrefs.setState({ passphrase: { ...prefs.passphrase, ...patch } });
  const remember = () => void rememberGenerated({ value, createdAt: Date.now(), kind: prefs.mode }).catch(() => undefined);

  const o = prefs.password;
  return (
    <div className={`generator ${compact ? 'generator-compact' : ''}`}>
      <div className="gen-output">
        <PasswordText value={value} className="gen-value" />
        <div className="gen-output-actions">
          <button type="button" className="icon-btn" onClick={regenerate} aria-label={t('regenerate')} title={t('regenerate')}>
            <RefreshCw size={18} />
          </button>
          <CopyButton value={value} secret onCopied={remember} />
        </div>
      </div>
      <StrengthMeter password={value} showWarnings={false} />

      <Segmented
        label={t('generator')}
        value={prefs.mode}
        onChange={(mode) => useGenPrefs.setState({ mode })}
        options={[
          { value: 'password', label: t('genPassword') },
          { value: 'passphrase', label: t('genPassphrase') },
          { value: 'pin', label: t('genPin') },
        ]}
      />

      {prefs.mode === 'password' && (
        <div className="gen-options">
          <div className="gen-presets">
            {(['strong', 'device', 'wifi', 'max'] as const).map((k) => (
              <button type="button" key={k} className="chip" onClick={() => setPw(PRESETS[k])}>
                {t(`preset_${k}`)}
              </button>
            ))}
          </div>
          <label className="range">
            <span>
              {t('length')} <b className="mono">{o.length}</b>
            </span>
            <input type="range" min={6} max={64} value={o.length} onChange={(e) => setPw({ length: Number(e.target.value) })} />
          </label>
          <div className="gen-classes">
            <Toggle label={<span className="mono">{t('upper')}</span>} checked={o.upper} onChange={(upper) => setPw({ upper })} />
            <Toggle label={<span className="mono">{t('lower')}</span>} checked={o.lower} onChange={(lower) => setPw({ lower })} />
            <Toggle label={<span className="mono">{t('digits')}</span>} checked={o.digits} onChange={(digits) => setPw({ digits })} />
            <Toggle label={<span className="mono">{t('symbols')}</span>} checked={o.symbols} onChange={(symbols) => setPw({ symbols })} />
          </div>
          {!compact && (
            <>
              <Toggle label={t('avoidAmbiguous')} checked={o.avoidAmbiguous} onChange={(avoidAmbiguous) => setPw({ avoidAmbiguous })} />
              <Toggle label={t('startWithLetter')} checked={o.startWithLetter} onChange={(startWithLetter) => setPw({ startWithLetter })} />
              <div className="gen-steppers">
                <Stepper label={t('minDigits')} value={o.minDigits} min={0} max={10} onChange={(minDigits) => setPw({ minDigits })} />
                <Stepper label={t('minSymbols')} value={o.minSymbols} min={0} max={10} onChange={(minSymbols) => setPw({ minSymbols })} />
              </div>
              {o.symbols && (
                <label className="stepper symbols-input">
                  <span>{t('symbolSet')}</span>
                  <input
                    className="mono"
                    dir="ltr"
                    value={o.symbolSet}
                    onChange={(e) => setPw({ symbolSet: e.target.value.replace(/[a-zA-Z0-9\s]/g, '') })}
                  />
                </label>
              )}
            </>
          )}
        </div>
      )}

      {prefs.mode === 'passphrase' && (
        <div className="gen-options">
          <label className="range">
            <span>
              {t('words')} <b className="mono">{prefs.passphrase.words}</b>
            </span>
            <input type="range" min={3} max={10} value={prefs.passphrase.words} onChange={(e) => setPp({ words: Number(e.target.value) })} />
          </label>
          <div className="gen-classes">
            <Toggle label={t('capitalize')} checked={prefs.passphrase.capitalize} onChange={(capitalize) => setPp({ capitalize })} />
            <Toggle label={t('includeNumber')} checked={prefs.passphrase.includeNumber} onChange={(includeNumber) => setPp({ includeNumber })} />
          </div>
          <Segmented
            label={t('separator')}
            value={prefs.passphrase.separator}
            onChange={(separator) => setPp({ separator })}
            options={['-', '.', '_', ' '].map((s) => ({ value: s, label: s === ' ' ? '␣' : s }))}
          />
        </div>
      )}

      {prefs.mode === 'pin' && (
        <div className="gen-options">
          <label className="range">
            <span>
              {t('length')} <b className="mono">{prefs.pinLength}</b>
            </span>
            <input type="range" min={4} max={16} value={prefs.pinLength} onChange={(e) => useGenPrefs.setState({ pinLength: Number(e.target.value) })} />
          </label>
        </div>
      )}

      {onUse && (
        <Button
          tone="primary"
          onClick={() => {
            remember();
            onUse(value);
          }}
        >
          {t('useThis')}
        </Button>
      )}
    </div>
  );
}
