import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, KeyRound, Smartphone } from 'lucide-react';
import { useT, type TKey } from '../i18n';
import { useUi } from '../state/ui';
import { AppError, saveItem, useVault } from '../state/vault';
import { normUser } from '../lib/vault-logic';
import { Banner, Button, Field, Modal } from '../components/ui';
import type { ItemData, VaultItem } from '../types';
import {
  Autofill,
  appUri,
  autofillWanted,
  dropSaveRequest,
  entryMatches,
  setAutofillWanted,
  toAutofillEntry,
  useSaveRequests,
  type AutofillStatus,
  type SaveRequest,
} from './autofill';
import { clearAutofillIndex, pushAutofillIndex } from './app';

const errKey = (e: unknown) => `err_${e instanceof AppError ? e.code : 'generic'}` as TKey;

/** Settings card (Android app only): turn the phone's autofill on or off. */
export function AutofillCard() {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const [st, setSt] = useState<AutofillStatus | null>(null);
  const [wanted, setWanted] = useState(autofillWanted);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);

  const refresh = () => Autofill.status().then(setSt, () => setSt(null));
  useEffect(() => {
    void refresh();
    // Coming back from Android's settings screen.
    const onShow = () => document.visibilityState === 'visible' && void refresh();
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
    };
  }, []);

  async function turnOn() {
    setError(null);
    if (!st?.secure) return setError('afNeedsLock');
    setBusy(true);
    setAutofillWanted(true);
    try {
      await pushAutofillIndex(true);
      setWanted(true);
      const now = await Autofill.status();
      setSt(now);
      if (!now.enabled) await Autofill.openSettings();
    } catch {
      setAutofillWanted(false);
      setError('afFailed');
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setAutofillWanted(false);
    setWanted(false);
    await clearAutofillIndex();
    toast(t('afTurnedOff'));
    void refresh();
  }

  async function openChrome() {
    setError(null);
    try {
      await Autofill.openChromeSettings();
    } catch {
      setError('afChromeNoOpen');
    }
  }

  if (!st) return null;
  const on = wanted && st.ready;
  const chrome = st.chrome ?? 'none';

  return (
    <section className="settings-section">
      <h2>{t('afSection')}</h2>
      <div className="settings-body">
        {!st.supported ? (
          <p className="muted">{t('afUnsupported')}</p>
        ) : (
          <>
            <p className="muted">{t('afBody')}</p>
            {on && (
              <ul className="af-steps">
                <AfStep done label={t('afStepCopy')} />
                <AfStep done={st.enabled} label={st.enabled ? t('afStepService') : t('afNeedsService')}>
                  {!st.enabled && (
                    <Button tone="primary" onClick={() => void Autofill.openSettings()}>
                      {t('afChoose')}
                    </Button>
                  )}
                </AfStep>
                {chrome !== 'none' && (
                  <AfStep done={chrome === 'on'} label={chrome === 'on' ? t('afStepChrome') : chrome === 'off' ? t('afChromeOff') : t('afChromeCheck')}>
                    {chrome !== 'on' && (
                      <>
                        <span className="muted">{t('afChromeHow')}</span>
                        <Button tone={st.enabled ? 'primary' : undefined} onClick={() => void openChrome()}>
                          {t('afChromeOpen')}
                        </Button>
                      </>
                    )}
                  </AfStep>
                )}
              </ul>
            )}
            {on && st.enabled && chrome === 'on' && (
              <p className="status-line">
                <KeyRound size={18} aria-hidden />
                <span>{t('afOn')}</span>
              </p>
            )}
            <div className="row-actions">
              {!on && (
                <Button tone="primary" icon={<Smartphone size={16} />} busy={busy} onClick={turnOn}>
                  {t('afTurnOn')}
                </Button>
              )}
              {on && <Button onClick={turnOff}>{t('afTurnOff')}</Button>}
            </div>
            {error && <Banner tone="danger">{t(error)}</Banner>}
          </>
        )}
      </div>
    </section>
  );
}

/** One step of turning autofill on: done, or what's still missing with the button that fixes it. */
function AfStep({ done, label, children }: { done: boolean; label: string; children?: ReactNode }) {
  return (
    <li className={done ? 'af-step done' : 'af-step'}>
      {done ? <CircleCheck size={18} aria-hidden /> : <CircleAlert size={18} aria-hidden />}
      <div>
        <span>{label}</span>
        {children && <div className="af-step-fix">{children}</div>}
      </div>
    </li>
  );
}

const LOCAL = /^(\d{1,3}\.){3}\d{1,3}$/;

function newEntry(req: SaveRequest, title: string, label: string): ItemData {
  const now = Date.now();
  const base = { title, label: label.trim() || undefined, username: req.username, password: req.password, createdAt: now, updatedAt: now };
  if (req.domain && (LOCAL.test(req.domain) || !req.domain.includes('.'))) return { ...base, type: 'device', host: req.domain };
  return { ...base, type: 'login', urls: [req.domain ? `https://${req.domain}` : appUri(req.app ?? '')] };
}

/** Entries saved for the same app / site with the same username. */
function sameEntries(items: VaultItem[], req: SaveRequest): VaultItem[] {
  return items.filter((it) => {
    const e = toAutofillEntry(it);
    return !!e && normUser(e.username) === normUser(req.username) && entryMatches(e, req);
  });
}

/** Android app: "Save this password?" for something typed in another app or in Chrome. */
export function SaveRequestHost() {
  const req = useSaveRequests((s) => s.queue[0]);
  if (!req) return null;
  return <SaveRequestModal key={`${req.app}|${req.domain}|${req.username}|${req.password.length}`} req={req} />;
}

function SaveRequestModal({ req }: { req: SaveRequest }) {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const items = useVault((s) => s.items);
  const same = useMemo(() => sameEntries(items, req), [items, req]);
  const known = same.some((it) => it.data.password === req.password);
  const place = req.domain || req.appName || req.app || '';
  const [choice, setChoice] = useState<string>(() => (req.filledId && same.some((s) => s.id === req.filledId) ? req.filledId : 'new'));
  const [title, setTitle] = useState(() => (req.domain ? req.domain.replace(/^www\./, '') : req.appName || req.app || ''));
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);

  useEffect(() => {
    if (!known) return;
    toast(t('saveAlready'));
    dropSaveRequest();
  }, [known]); // eslint-disable-line react-hooks/exhaustive-deps

  if (known) return null;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const target = same.find((s) => s.id === choice);
      if (target) await saveItem(target.id, { ...target.data, password: req.password, username: req.username || target.data.username });
      else await saveItem(null, newEntry(req, title.trim() || place, label));
      toast(t('saved'));
      dropSaveRequest();
    } catch (e) {
      setError(errKey(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={t('saveAsk')}
      onClose={dropSaveRequest}
      footer={
        <>
          <Button onClick={dropSaveRequest}>{t('notNow')}</Button>
          <Button tone="primary" busy={busy} onClick={save}>
            {t('save')}
          </Button>
        </>
      }
    >
      <p className="muted">{t('saveFrom', { place: `⁨${place}⁩` })}</p>
      <p className="save-user" dir="ltr">
        {req.username || '—'}
      </p>
      {same.length > 0 && <p className="muted">{t('saveSameNote')}</p>}
      <div className="save-choices" role="radiogroup">
        {same.map((it) => (
          <label key={it.id} className="check-line">
            <input type="radio" name="save-target" checked={choice === it.id} onChange={() => setChoice(it.id)} />
            <span>{t('saveUpdateEntry', { name: it.data.label ? `${it.data.title} (${it.data.label})` : it.data.title })}</span>
          </label>
        ))}
        {same.length > 0 && (
          <label className="check-line">
            <input type="radio" name="save-target" checked={choice === 'new'} onChange={() => setChoice('new')} />
            <span>{t('saveNewEntry')}</span>
          </label>
        )}
      </div>
      {choice === 'new' && (
        <>
          <Field label={t('title')} value={title} onChange={(e) => setTitle(e.target.value)} />
          <Field label={t('label')} hint={t('labelHint')} value={label} onChange={(e) => setLabel(e.target.value)} />
        </>
      )}
      {error && <Banner tone="danger">{t(error)}</Banner>}
    </Modal>
  );
}
