import { useState } from 'react';
import { Copy, HeartHandshake, Printer, UserPlus } from 'lucide-react';
import { formatDate, useT, type TKey } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useUi } from '../state/ui';
import { AppError, useVault } from '../state/vault';
import { addFamily, refuseFamily, removeFamily, type FamilyCard as Card } from '../state/family';
import { WAIT_DAYS, waitKey, type FamilyMember, type WaitDays } from '../lib/family';
import { isNativeApp } from '../native/autofill';
import { Banner, Button, CodeBlock, Field, Modal, Segmented, confirmDialog } from '../components/ui';
import { QrCode } from '../components/QrCode';
import { useCopy } from '../components/secret';

const errKey = (e: unknown) => `err_${e instanceof AppError ? e.code : 'generic'}` as TKey;

/** Refuses or closes one person's request, and says so. */
function useRefuse() {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const [busy, setBusy] = useState<string | null>(null);
  const refuse = async (id: string) => {
    setBusy(id);
    try {
      await refuseFamily(id);
      toast(t('famRefusedToast'));
    } catch (e) {
      toast(t(errKey(e)), 'error');
    } finally {
      setBusy(null);
    }
  };
  return { busy, refuse };
}

/** Across the top of the vault while somebody is waiting for it, or has opened it. */
export function FamilyBar() {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const asked = useVault((s) => s.family).filter((f) => f.requestedAt);
  const { busy, refuse } = useRefuse();
  return asked.map((f) => (
    <div className="sub-bar sub-bar-ended family-bar" role="alert" key={f.id}>
      <span>
        {f.openedAt
          ? t('famBarOpened', { name: f.name, date: formatDate(lang, f.openedAt) })
          : f.opensAt! <= Date.now()
            ? t('famBarReady', { name: f.name })
            : t('famBarAsked', { name: f.name, date: formatDate(lang, f.opensAt!) })}
      </span>
      <Button tone="danger" busy={busy === f.id} onClick={() => void refuse(f.id)}>
        {t(f.openedAt ? 'famClose' : 'famRefuse')}
      </Button>
    </div>
  ));
}

/** Settings card: who may open this vault if its owner dies. */
export function FamilyCard() {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const lang = usePrefs((p) => p.lang);
  const family = useVault((s) => s.family);
  const noPhone = useVault((s) => !s.otp?.enabled);
  const [adding, setAdding] = useState(false);
  const { busy, refuse } = useRefuse();

  const remove = async (f: FamilyMember) => {
    if (await confirmDialog(t('famRemoveConfirm', { name: f.name }), t('remove'))) {
      await removeFamily(f.id).catch((e) => toast(t(errKey(e)), 'error'));
    }
  };
  const status = (f: FamilyMember) =>
    f.openedAt
      ? t('famOpened', { date: formatDate(lang, f.openedAt) })
      : f.requestedAt
        ? t('famAsked', { date: formatDate(lang, f.opensAt!) })
        : f.refusedAt
          ? t('famRefused', { date: formatDate(lang, f.refusedAt) })
          : null;

  return (
    <section className="settings-section">
      <h2>{t('famTitle')}</h2>
      <div className="settings-body">
        <p className="muted">{t('famBody')}</p>
        {noPhone && <Banner tone="warn">{t('famNoPhone', { section: t('otpSection') })}</Banner>}
        {family.length > 0 && (
          <ul className="share-list">
            {family.map((f) => (
              <li className="share-line" key={f.id}>
                <HeartHandshake size={18} aria-hidden />
                <div>
                  <strong dir="auto">{f.name}</strong>
                  <span className="muted">{t('famWaits', { wait: t(waitKey(f.waitDays)) })}</span>
                  {status(f) && <span className={f.requestedAt ? 'family-asked' : 'muted'}>{status(f)}</span>}
                </div>
                {f.requestedAt && (
                  <Button tone="danger" busy={busy === f.id} onClick={() => void refuse(f.id)}>
                    {t(f.openedAt ? 'famClose' : 'famRefuse')}
                  </Button>
                )}
                <Button tone="ghost" onClick={() => void remove(f)}>
                  {t('remove')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div>
          <Button icon={<UserPlus size={16} />} onClick={() => setAdding(true)}>
            {t('famAdd')}
          </Button>
        </div>
      </div>
      {adding && <AddFamily onClose={() => setAdding(false)} />}
    </section>
  );
}

function AddFamily({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const [wait, setWait] = useState<WaitDays>(7);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const ready = Boolean(name.trim() && password);

  async function make() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      setCard(await addFamily(name.trim(), wait, password));
    } catch (e) {
      setError(errKey(e));
      setBusy(false);
    }
  }

  if (card) return <PrintedCard card={card} onClose={onClose} />;
  return (
    <Modal
      title={t('famAdd')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button tone="primary" busy={busy} disabled={!ready} onClick={() => void make()}>
            {t('famMake')}
          </Button>
        </>
      }
    >
      <Field label={t('famName')} placeholder={t('famNameEg')} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="share-choice">
        <span className="field-label">{t('famWait')}</span>
        <Segmented label={t('famWait')} value={wait} onChange={setWait} options={WAIT_DAYS.map((d) => ({ value: d, label: t(waitKey(d)) }))} />
        <p className="field-hint">{t('famWaitHint')}</p>
      </div>
      <Field
        label={t('masterPassword')}
        type="password"
        autoComplete="current-password"
        dir="ltr"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void make()}
      />
      {error && <Banner tone="danger">{t(error)}</Banner>}
    </Modal>
  );
}

/** What the trusted person keeps: a link, a code, and what to do with them. Shown once. */
function PrintedCard({ card, onClose }: { card: Card; onClose: () => void }) {
  const t = useT();
  const copy = useCopy();
  const owner = useVault((s) => s.account?.name || s.account?.email || '');
  const page = card.link.split('#')[0];
  const steps = [t('fcStep1'), t('fcStep2', { owner }), t('fcStep3', { wait: t(waitKey(card.waitDays)) })];
  const text = [t('fcTitle', { name: card.name }), t('fcIntro', { owner }), '', ...steps.map((s, i) => `${i + 1}. ${s}`), '', card.link, '', t('fvCode'), card.code].join('\n');
  return (
    <Modal title={t('fcTitle', { name: card.name })} onClose={onClose}>
      <p>{t('fcIntro', { owner })}</p>
      <div className="family-card">
        <QrCode text={card.link} size={148} label={t('fcQr')} />
        <ol className="family-steps">
          {steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      </div>
      <p>
        <bdi className="mono vault-link" dir="ltr">
          {page}
        </bdi>
      </p>
      <CodeBlock code={card.code} />
      <div className="no-print">
        <Banner tone="warn">{t('fcKeep')}</Banner>
        <div className="row-actions">
          {!isNativeApp() && (
            <Button icon={<Printer size={17} />} onClick={() => window.print()}>
              {t('print')}
            </Button>
          )}
          <Button icon={<Copy size={17} />} onClick={() => void copy(text)}>
            {t('fcCopy')}
          </Button>
        </div>
      </div>
      <Button tone="primary" className="btn-block" onClick={onClose}>
        {t('fcDone')}
      </Button>
    </Modal>
  );
}
