import { useState } from 'react';
import { ArrowLeft, History, Lock, Pencil, Printer, QrCode as QrIcon, RotateCcw, Share2, Star, Trash2 } from 'lucide-react';
import { formatDate, useT } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useUi } from '../state/ui';
import { AppError, deleteItemForever, patchItem, useVault } from '../state/vault';
import { deviceUrl, launchUrl, placeName } from '../lib/url';
import { changeDueAt } from '../lib/vault-logic';
import { wifiQrText } from '../lib/share';
import { Banner, Button, IconButton, KeyTag, confirmDialog } from '../components/ui';
import { DetailRow, PasswordText, CopyButton, TotpCode } from '../components/secret';
import { QrCode } from '../components/QrCode';
import { PatternFigure, PatternRow } from '../components/PatternPad';
import { askMasterPassword } from '../components/MasterPrompt';
import { ItemIcon } from './itemMeta';
import { ShareDialog } from './ShareDialog';
import { LockedPhoneGuide } from './LockedPhoneGuide';
import { HandoverSheet, entriesForLabel } from './HandoverSheet';

export function ItemDetail({ id }: { id: string }) {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const item = useVault((s) => s.items.find((i) => i.id === id));
  const items = useVault((s) => s.items);
  const folder = useVault((s) => s.folders.find((f) => f.id === item?.data.folderId));
  const { select, openEditor, toast } = useUi();
  const [showHistory, setShowHistory] = useState(false);
  // A protected entry opens once per visit; moving to another entry locks it again.
  const [opened, setOpened] = useState(false);
  const [panel, setPanel] = useState<null | 'share' | 'sheet'>(null);
  const [showQr, setShowQr] = useState(false);

  if (!item) return null;
  const d = item.data;
  const locked = !!d.reprompt && !opened;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok);
    } catch (e) {
      toast(t(`err_${e instanceof AppError ? e.code : 'generic'}` as never), 'error');
    }
  };
  /** Runs fn, first asking for the master password if this entry is protected and still locked. */
  const unlocked = async (fn: () => void) => {
    if (locked) {
      if (!(await askMasterPassword())) return;
      setOpened(true);
    }
    fn();
  };
  const openSheet = async () => {
    // The sheet shows every entry with this label, so any protected one among them asks first.
    const others = entriesForLabel(items, d.label ?? '').some((i) => i.data.reprompt && i.id !== item.id);
    if ((others || locked) && !(await askMasterPassword())) return;
    if (locked) setOpened(true);
    setPanel('sheet');
  };

  const due = changeDueAt(d);
  const canQr = d.type === 'wifi' && !!d.ssid?.trim();

  return (
    <article className="detail">
      <header className="detail-head">
        <IconButton label={t('back')} className="mobile-only" onClick={() => history.back()}>
          <ArrowLeft size={20} className="flip" />
        </IconButton>
        <ItemIcon d={d} size={22} />
        <div className="detail-titles">
          <h2>{d.title}</h2>
          <div className="detail-meta">
            <span>{t(`one_${d.type}` as const)}</span>
            {folder && <span className="folder-name">{folder.data.name}</span>}
            {d.reprompt && (
              <span className="protected-mark">
                <Lock size={13} aria-hidden /> {t('protectedMark')}
              </span>
            )}
          </div>
        </div>
        {!d.trashedAt && (
          <div className="detail-head-actions">
            <IconButton label={t('favorite')} className={d.favorite ? 'is-fav' : ''} onClick={() => run(() => patchItem(item.id, { favorite: !d.favorite }), t('saved'))}>
              <Star size={19} />
            </IconButton>
            <Button icon={<Pencil size={16} />} onClick={() => unlocked(() => openEditor({ id: item.id, type: d.type }))}>
              {t('edit')}
            </Button>
          </div>
        )}
      </header>

      {d.label && (
        <div className="detail-tag">
          <KeyTag text={d.label} size="lg" />
        </div>
      )}

      {d.trashedAt && (
        <div className="trash-actions">
          <p className="muted">{t('trashNote')}</p>
          <div className="row-actions">
            <Button icon={<RotateCcw size={16} />} onClick={() => run(() => patchItem(item.id, { trashedAt: null }), t('restored'))}>
              {t('restore')}
            </Button>
            <Button
              tone="danger"
              icon={<Trash2 size={16} />}
              onClick={async () => {
                if (await confirmDialog(t('confirmDeleteForever', { title: d.title }), t('deleteForever'))) {
                  await run(() => deleteItemForever(item.id), t('deleted'));
                  select(null);
                }
              }}
            >
              {t('deleteForever')}
            </Button>
          </div>
        </div>
      )}

      {locked && (
        <Banner tone="info" icon={<Lock size={18} />} title={t('protectedTitle')}>
          <p>{t('protectedBody')}</p>
          <Button tone="primary" className="protected-open" onClick={() => unlocked(() => undefined)}>
            {t('unlockEntry')}
          </Button>
        </Banner>
      )}

      <section className="detail-fields">
        {d.type === 'wifi' && <DetailRow label={t('ssid')} value={d.ssid ?? ''} mono />}
        {d.type === 'device' && (
          <DetailRow label={t('host')} value={`${d.host ?? ''}${d.port ? ':' + d.port : ''}`} mono href={deviceUrl(d.host, d.port, d.protocol)}>
            {d.protocol && <span className="detail-extra">{d.protocol.toUpperCase()}</span>}
          </DetailRow>
        )}
        <DetailRow label={t('username')} value={d.username ?? ''} mono />
        <DetailRow label={t(d.type === 'phone' ? 'phonePin' : 'password')} value={d.password ?? ''} secret locked={locked} />
        {d.type === 'phone' && <PatternRow value={d.pattern} locked={locked} />}
        {d.totp && !locked && <TotpCode secret={d.totp} />}
        {d.type === 'login' &&
          (d.urls ?? []).filter(Boolean).map((u, i) => <DetailRow key={i} label={t('website')} value={u} mono href={launchUrl(u)} />)}
        {d.type !== 'login' && (d.autofillLinks ?? []).map((u) => <DetailRow key={u} label={t('alsoFillsIn')} value={placeName(u)} mono />)}
        {d.type === 'wifi' && <DetailRow label={t('wifiSecurity')} value={d.security ?? ''} />}
        {d.type === 'device' && <DetailRow label={t('model')} value={d.model ?? ''} />}
        {d.type === 'device' && <DetailRow label={t('mac')} value={d.mac ?? ''} mono />}
        {d.type === 'card' && (
          <>
            <DetailRow label={t('cardholder')} value={d.cardholder ?? ''} />
            <DetailRow label={t('cardNumber')} value={d.cardNumber ?? ''} secret locked={locked} />
            <DetailRow label={t('expiry')} value={d.expiry ?? ''} mono />
            <DetailRow label={t('cvv')} value={d.cvv ?? ''} secret locked={locked} />
            <DetailRow label={t('pin')} value={d.pin ?? ''} secret locked={locked} />
          </>
        )}
        {(d.fields ?? []).map((f, i) => (
          <DetailRow key={i} label={f.name || t('fieldName')} value={f.value} secret={f.hidden} locked={locked} />
        ))}
      </section>

      {canQr && showQr && !locked && (
        <figure className="wifi-qr">
          <QrCode text={wifiQrText(d.ssid!, d.password, d.security)} label={t('wifiQr')} />
          <figcaption className="muted">{t('wifiQrHint', { ssid: d.ssid! })}</figcaption>
        </figure>
      )}

      {!d.trashedAt && (
        <div className="detail-tools">
          <Button tone="ghost" icon={<Share2 size={16} />} onClick={() => unlocked(() => setPanel('share'))}>
            {t('shareSecurely')}
          </Button>
          {canQr && (
            <Button tone="ghost" icon={<QrIcon size={16} />} onClick={() => (showQr ? setShowQr(false) : unlocked(() => setShowQr(true)))}>
              {showQr && !locked ? t('hideQr') : t('wifiQr')}
            </Button>
          )}
          {d.label?.trim() && d.type !== 'phone' && (
            <Button tone="ghost" icon={<Printer size={16} />} onClick={openSheet}>
              {t('handoverFor', { label: d.label.trim() })}
            </Button>
          )}
        </div>
      )}

      {d.type === 'phone' && !d.trashedAt && <LockedPhoneGuide />}

      {d.notes && (
        <section className="detail-notes">
          <h3>{t('notes')}</h3>
          <p dir="auto">{d.notes}</p>
        </section>
      )}

      {(d.passwordHistory?.length ?? 0) > 0 && !locked && (
        <section className="detail-history">
          <button type="button" className="link history-toggle" onClick={() => setShowHistory(!showHistory)}>
            <History size={16} /> {t(d.type === 'phone' ? 'lockHistory' : 'passwordHistory')} ({d.passwordHistory!.length})
          </button>
          {showHistory && (
            <ul>
              {d.passwordHistory!.map((h, i) => (
                <li key={i}>
                  {h.password && <PasswordText value={h.password} />}
                  {h.pattern && <PatternFigure pattern={h.pattern} label={t('patternSpoken', { dots: [...h.pattern].join(', ') })} />}
                  <span className="muted">{formatDate(lang, h.changedAt)}</span>
                  {h.password && <CopyButton value={h.password} secret />}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <footer className="detail-dates muted">
        <span>
          {t('created')}: {formatDate(lang, d.createdAt)}
        </span>
        <span>
          {t('updated')}: {formatDate(lang, d.updatedAt)}
        </span>
        {d.passwordChangedAt && (
          <span>
            {t(d.type === 'phone' ? 'lockChanged' : 'passwordChanged')}: {formatDate(lang, d.passwordChangedAt)}
          </span>
        )}
        {due && !d.trashedAt && (
          <span className={due <= Date.now() ? 'danger-text' : undefined}>
            {due <= Date.now() ? t('changeOverdue', { date: formatDate(lang, due) }) : t('changeDue', { date: formatDate(lang, due) })}
          </span>
        )}
      </footer>

      {!d.trashedAt && (
        <div className="detail-bottom">
          <Button
            tone="ghost"
            icon={<Trash2 size={16} />}
            onClick={() =>
              run(async () => {
                await patchItem(item.id, { trashedAt: Date.now() });
                select(null);
              }, t('movedToTrash'))
            }
          >
            {t('moveToTrash')}
          </Button>
        </div>
      )}

      {panel === 'share' && <ShareDialog item={item} onClose={() => setPanel(null)} />}
      {panel === 'sheet' && d.label && <HandoverSheet label={d.label.trim()} onClose={() => setPanel(null)} />}
    </article>
  );
}
