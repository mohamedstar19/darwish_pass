import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { formatDate, useT } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useVault } from '../state/vault';
import { wifiQrText } from '../lib/share';
import { displayHost } from '../lib/url';
import type { ItemType, VaultItem } from '../types';
import { Button, IconButton, KeyTag, Toggle } from '../components/ui';
import { QrCode } from '../components/QrCode';

const ORDER: ItemType[] = ['wifi', 'device', 'login', 'note'];
const sameLabel = (a: string | undefined, b: string) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

/** Entries that belong to one location / client, in the order a sheet lists them. */
export function entriesForLabel(items: VaultItem[], label: string): VaultItem[] {
  return items
    .filter((i) => !i.data.trashedAt && i.data.type !== 'card' && i.data.type !== 'phone' && sameLabel(i.data.label, label))
    .sort((a, b) => ORDER.indexOf(a.data.type) - ORDER.indexOf(b.data.type) || a.data.title.localeCompare(b.data.title));
}

function address(i: VaultItem): string {
  const d = i.data;
  if (d.type === 'device') return `${d.host ?? ''}${d.port ? ':' + d.port : ''}${d.protocol ? ` (${d.protocol.toUpperCase()})` : ''}`;
  if (d.type === 'login') return (d.urls ?? []).map(displayHost).filter(Boolean).join(', ');
  return '';
}

/**
 * A printable sheet of everything at one location or client: Wi-Fi networks with join QR codes,
 * devices and their logins. For the day a site is handed to a client or a new technician.
 */
export function HandoverSheet({ label, onClose }: { label: string; onClose: () => void }) {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const items = useVault((s) => s.items);
  const entries = useMemo(() => entriesForLabel(items, label), [items, label]);
  const [passwords, setPasswords] = useState(true);
  const [qr, setQr] = useState(true);
  const wifi = entries.filter((i) => i.data.type === 'wifi' && i.data.ssid);
  const rows = entries.filter((i) => i.data.type !== 'wifi' || !i.data.ssid);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const after = () => document.documentElement.classList.remove('printing-sheet');
    window.addEventListener('keydown', onKey);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('afterprint', after);
      after();
    };
  }, [onClose]);

  const print = () => {
    document.documentElement.classList.add('printing-sheet');
    window.print();
  };

  return createPortal(
    <div className="sheet-host" role="dialog" aria-modal="true" aria-label={t('handoverTitle', { label })}>
      <div className="sheet-toolbar">
        <Toggle label={t('handoverPasswords')} checked={passwords} onChange={setPasswords} />
        {wifi.length > 0 && <Toggle label={t('handoverQr')} checked={qr} onChange={setQr} />}
        <span className="spacer" />
        <Button tone="primary" icon={<Printer size={16} />} onClick={print}>
          {t('print')}
        </Button>
        <IconButton label={t('close')} onClick={onClose}>
          <X size={18} />
        </IconButton>
      </div>
      <article className="sheet">
        <header className="sheet-head">
          <div>
            <p className="sheet-kicker">{t('appName')}</p>
            <h1>{t('handoverTitle', { label })}</h1>
            <p className="muted">{t('handoverIntro', { label, n: entries.length })}</p>
          </div>
          <KeyTag text={label} size="lg" />
        </header>

        {wifi.length > 0 && (
          <section className="sheet-wifi">
            {wifi.map((i) => (
              <div className="sheet-wifi-card" key={i.id}>
                {qr && <QrCode text={wifiQrText(i.data.ssid!, i.data.password, i.data.security)} size={132} label={t('wifiQr')} />}
                <dl>
                  <dt>{t('ssid')}</dt>
                  <dd className="mono" dir="auto">
                    {i.data.ssid}
                  </dd>
                  {passwords && i.data.password && (
                    <>
                      <dt>{t('password')}</dt>
                      <dd className="mono" dir="ltr">
                        {i.data.password}
                      </dd>
                    </>
                  )}
                  {qr && <dd className="muted sheet-scan">{t('handoverScan')}</dd>}
                </dl>
              </div>
            ))}
          </section>
        )}

        {rows.length > 0 && (
          <table className="sheet-table">
            <thead>
              <tr>
                <th>{t('colName')}</th>
                <th>{t('colAddress')}</th>
                <th>{t('username')}</th>
                {passwords && <th>{t('password')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id}>
                  <td dir="auto">
                    <strong>{i.data.title}</strong>
                    {i.data.model && <span className="muted"> {i.data.model}</span>}
                  </td>
                  <td className="mono">
                    <bdi dir="ltr">{address(i)}</bdi>
                  </td>
                  <td className="mono">
                    <bdi dir="ltr">{i.data.username}</bdi>
                  </td>
                  {passwords && (
                    <td className="mono">
                      <bdi dir="ltr">{i.data.password}</bdi>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <footer className="sheet-foot">
          {passwords && <p className="sheet-warn">{t('handoverWarn')}</p>}
          <p className="muted">{t('handoverDate', { date: formatDate(lang, Date.now()) })}</p>
        </footer>
      </article>
    </div>,
    document.body,
  );
}
