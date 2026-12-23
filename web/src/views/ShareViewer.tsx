import { useEffect, useState } from 'react';
import { Eye } from 'lucide-react';
import { formatDate, useT } from '../i18n';
import { usePrefs } from '../state/prefs';
import { ApiError, api } from '../lib/api';
import { launchUrl } from '../lib/url';
import { openSealed, parseShareHash, wifiQrText, type SharedEntry } from '../lib/share';
import { Banner, Button, KeyTag } from '../components/ui';
import { DetailRow } from '../components/secret';
import { PatternRow } from '../components/PatternPad';
import { QrCode } from '../components/QrCode';
import { Brand, LangSwitch } from './Auth';
import { viewsText } from './ShareDialog';

type State =
  | { kind: 'checking' }
  | { kind: 'ready'; expiresAt: number; viewsLeft: number; opening?: boolean }
  | { kind: 'open'; entry: SharedEntry; expiresAt: number; viewsLeft: number }
  | { kind: 'gone' }
  | { kind: 'broken' }
  | { kind: 'offline' };

/** True on /s/ — the page a secure share link opens. It needs no account. */
export const isShareViewer = () => /\/s\/?$/.test(location.pathname);

export function SharedFields({ e }: { e: SharedEntry }) {
  const t = useT();
  return (
    <>
      <section className="detail-fields">
        {e.ssid && <DetailRow label={t('ssid')} value={e.ssid} mono />}
        {e.host && <DetailRow label={t('host')} value={`${e.host}${e.port ? ':' + e.port : ''}`} mono />}
        {(e.urls ?? []).map((u, i) => (
          <DetailRow key={i} label={t('website')} value={u} mono href={launchUrl(u)} />
        ))}
        <DetailRow label={t('username')} value={e.username ?? ''} mono />
        <DetailRow label={t(e.type === 'phone' ? 'phonePin' : 'password')} value={e.password ?? ''} secret />
        <PatternRow value={e.pattern} />
        {e.type === 'wifi' && <DetailRow label={t('wifiSecurity')} value={e.security ?? ''} />}
        <DetailRow label={t('model')} value={e.model ?? ''} />
        <DetailRow label={t('cardholder')} value={e.cardholder ?? ''} />
        <DetailRow label={t('cardNumber')} value={e.cardNumber ?? ''} secret />
        <DetailRow label={t('expiry')} value={e.expiry ?? ''} mono />
        <DetailRow label={t('cvv')} value={e.cvv ?? ''} secret />
        <DetailRow label={t('pin')} value={e.pin ?? ''} secret />
        {(e.fields ?? []).map((f, i) => (
          <DetailRow key={i} label={f.name || t('fieldName')} value={f.value} secret={f.hidden} />
        ))}
      </section>
      {e.type === 'wifi' && e.ssid && (
        <figure className="wifi-qr">
          <QrCode text={wifiQrText(e.ssid, e.password, e.security)} label={t('wifiQr')} />
          <figcaption className="muted">{t('wifiQrHint', { ssid: e.ssid })}</figcaption>
        </figure>
      )}
      {e.notes && (
        <section className="detail-notes">
          <h3>{t('notes')}</h3>
          <p dir="auto">{e.notes}</p>
        </section>
      )}
    </>
  );
}

export function ShareViewer() {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const [link] = useState(() => parseShareHash(location.hash));
  const [state, setState] = useState<State>({ kind: 'checking' });

  const failed = (e: unknown): State => (e instanceof ApiError && e.status === 0 ? { kind: 'offline' } : { kind: 'gone' });

  useEffect(() => {
    // Another link pasted into this tab changes only the #part: load it from the start.
    const reload = () => location.reload();
    window.addEventListener('hashchange', reload);
    return () => window.removeEventListener('hashchange', reload);
  }, []);

  useEffect(() => {
    document.title = t('svPageTitle');
    if (!link) return setState({ kind: 'broken' });
    api.peekShare(link.id).then(
      (r) => setState({ kind: 'ready', ...r }),
      (e) => setState(failed(e)),
    );
  }, [link]);

  async function show() {
    if (!link || state.kind !== 'ready') return;
    setState({ ...state, opening: true });
    try {
      const r = await api.openShare(link.id);
      const entry = await openSealed(r.data, link.key).catch(() => null);
      if (!entry) return setState({ kind: 'broken' });
      // The key is no longer needed in the address bar or the browser history.
      history.replaceState(null, '', location.pathname);
      setState({ kind: 'open', entry, expiresAt: r.expiresAt, viewsLeft: r.viewsLeft });
    } catch (e) {
      setState(failed(e));
    }
  }

  return (
    <div className="auth-page share-page">
      <div className="auth-top">
        <LangSwitch />
      </div>
      <main className={`tag-card share-card ${state.kind === 'open' ? 'is-open' : ''}`}>
        <span className="tag-card-hole" aria-hidden />
        <Brand />
        {state.kind === 'checking' && <p className="muted">{t('svChecking')}</p>}
        {state.kind === 'ready' && (
          <>
            <h1 className="share-heading">{t('svTitle')}</h1>
            <p>{t('svBody', { views: viewsText(t, state.viewsLeft), date: formatDate(lang, state.expiresAt) })}</p>
            <Button tone="primary" className="btn-block" icon={<Eye size={17} />} busy={state.opening} onClick={show}>
              {t('svShow')}
            </Button>
          </>
        )}
        {state.kind === 'open' && (
          <>
            <div className="share-entry-head">
              <h1 className="share-heading" dir="auto">
                {state.entry.title}
              </h1>
              <KeyTag text={state.entry.label} />
            </div>
            <SharedFields e={state.entry} />
            <Banner tone="warn">{state.viewsLeft > 0 ? t('svLeft', { views: viewsText(t, state.viewsLeft), date: formatDate(lang, state.expiresAt) }) : t('svSaveNow')}</Banner>
          </>
        )}
        {state.kind === 'gone' && <Banner tone="warn">{t('svGone')}</Banner>}
        {state.kind === 'broken' && <Banner tone="danger">{t('svBroken')}</Banner>}
        {state.kind === 'offline' && <Banner tone="danger">{t('err_offline')}</Banner>}
        <a className="link share-home" href="/">
          {t('svGetApp')}
        </a>
      </main>
    </div>
  );
}
