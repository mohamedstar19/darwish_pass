import { useEffect, useState } from 'react';
import { Link2, MessageCircle } from 'lucide-react';
import { formatDate, useT, type TKey } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useUi } from '../state/ui';
import { AppError, createShare, listShares, revokeShare, type ShareInfo } from '../state/vault';
import { SHARE_EXPIRY, whatsappLink, type ShareExpiry } from '../lib/share';
import type { VaultItem } from '../types';
import { Banner, Button, Field, Modal, Segmented, Toggle } from '../components/ui';
import { CopyButton } from '../components/secret';

const VIEW_CHOICES = [1, 3, 10] as const;

export function viewsText(t: ReturnType<typeof useT>, n: number) {
  return n === 1 ? t('views_1') : n === 2 ? t('views_2') : t('views_n', { n });
}

/** One active link: how long it has left, and a way to stop it at once. */
export function ShareLine({ share, onRevoked, showTitle }: { share: ShareInfo; onRevoked: () => void; showTitle?: boolean }) {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const toast = useUi((s) => s.toast);
  const [busy, setBusy] = useState(false);
  return (
    <li className="share-line">
      <Link2 size={17} aria-hidden />
      <div>
        {showTitle && <strong dir="auto">{share.title || t('deletedEntry')}</strong>}
        <span className="muted">{t('shareLeft', { views: viewsText(t, share.viewsLeft), date: formatDate(lang, share.expiresAt) })}</span>
      </div>
      <Button
        tone="ghost"
        busy={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await revokeShare(share.id);
            toast(t('shareRevoked'));
            onRevoked();
          } catch (e) {
            toast(t(`err_${e instanceof AppError ? e.code : 'generic'}` as TKey), 'error');
          } finally {
            setBusy(false);
          }
        }}
      >
        {t('shareRevoke')}
      </Button>
    </li>
  );
}

export function ShareDialog({ item, onClose }: { item: VaultItem; onClose: () => void }) {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const d = item.data;
  const [expiry, setExpiry] = useState<ShareExpiry>('day');
  const [views, setViews] = useState<number>(1);
  const [notes, setNotes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);
  const [made, setMade] = useState<{ link: string; share: ShareInfo } | null>(null);
  const [active, setActive] = useState<ShareInfo[]>([]);
  const load = () => listShares().then((all) => setActive(all.filter((s) => s.itemId === item.id)), () => undefined);
  useEffect(() => {
    void load();
  }, [item.id]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      setMade(await createShare(item, { expiresIn: SHARE_EXPIRY[expiry], maxViews: views, notes }));
      void load();
    } catch (e) {
      setError(`err_${e instanceof AppError ? e.code : 'generic'}` as TKey);
    } finally {
      setBusy(false);
    }
  }

  const others = active.filter((s) => s.id !== made?.share.id);
  return (
    <Modal
      title={t('shareTitle', { title: d.title })}
      onClose={onClose}
      footer={
        made ? (
          <Button tone="primary" onClick={onClose}>
            {t('done')}
          </Button>
        ) : (
          <>
            <Button onClick={onClose}>{t('cancel')}</Button>
            <Button tone="primary" busy={busy} onClick={create} icon={<Link2 size={16} />}>
              {t('shareCreate')}
            </Button>
          </>
        )
      }
    >
      {!made ? (
        <div className="share-form">
          <p className="muted">{t('shareIntro')}</p>
          <div className="share-choice">
            <span className="setting-label">{t('shareExpires')}</span>
            <Segmented
              label={t('shareExpires')}
              value={expiry}
              onChange={setExpiry}
              options={(Object.keys(SHARE_EXPIRY) as ShareExpiry[]).map((k) => ({ value: k, label: t(`exp_${k}` as TKey) }))}
            />
          </div>
          <div className="share-choice">
            <span className="setting-label">{t('shareViews')}</span>
            <Segmented label={t('shareViews')} value={views} onChange={setViews} options={VIEW_CHOICES.map((n) => ({ value: n, label: n === 1 ? t('viewsOpt_1') : t('viewsOpt_n', { n }) }))} />
          </div>
          {d.notes && <Toggle label={t('shareNotes')} checked={notes} onChange={setNotes} />}
          {error && <Banner tone="danger">{t(error)}</Banner>}
        </div>
      ) : (
        <div className="share-made">
          <Field label={t('shareLink')} value={made.link} readOnly mono dir="ltr" onFocus={(e) => e.target.select()} trailing={<CopyButton value={made.link} />} />
          <p className="share-note">{t('shareLinkNote', { views: viewsText(t, made.share.viewsLeft), date: formatDate(lang, made.share.expiresAt) })}</p>
          <a className="btn btn-plain whatsapp-btn" href={whatsappLink(`${t('shareWaText', { title: d.title })}\n${made.link}`)} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={17} aria-hidden />
            <span>{t('shareWhatsApp')}</span>
          </a>
        </div>
      )}
      {others.length > 0 && (
        <section className="share-active">
          <h3>{t('shareActive')}</h3>
          <ul className="share-list">
            {others.map((s) => (
              <ShareLine key={s.id} share={s} onRevoked={load} />
            ))}
          </ul>
        </section>
      )}
    </Modal>
  );
}
