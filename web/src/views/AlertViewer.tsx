import { useEffect, useState } from 'react';
import { LogOut, ShieldAlert } from 'lucide-react';
import { formatDate, useT } from '../i18n';
import { usePrefs } from '../state/prefs';
import { ApiError, api, type AlertInfo } from '../lib/api';
import { Banner, Button } from '../components/ui';
import { Brand, LangSwitch } from './Auth';

type State =
  | { kind: 'checking' }
  | { kind: 'ready'; info: AlertInfo; busy?: boolean }
  | { kind: 'done'; vaultPath?: string }
  | { kind: 'gone' }
  | { kind: 'offline' };

/** True on /r/ — the page the "not you?" link in a WhatsApp alert opens. It needs no account. */
export const isAlertViewer = () => /\/r\/?$/.test(location.pathname);

const tokenFromHash = (hash: string) => {
  const token = hash.replace(/^#/, '');
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
};

/** The link in a message about a family card: #f.<id>.<signature>. */
const familyToken = (hash: string) => /^#f\.([a-f0-9]{32}\.[A-Za-z0-9_-]{43})$/.exec(hash)?.[1] ?? null;

export function AlertViewer() {
  const [stop] = useState(() => familyToken(location.hash));
  useEffect(() => {
    const reload = () => location.reload();
    window.addEventListener('hashchange', reload);
    return () => window.removeEventListener('hashchange', reload);
  }, []);
  return stop ? <FamilyStop token={stop} /> : <SignInAlert />;
}

function SignInAlert() {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const [token] = useState(() => tokenFromHash(location.hash));
  const [state, setState] = useState<State>({ kind: 'checking' });
  const failed = (e: unknown): State => (e instanceof ApiError && e.status === 0 ? { kind: 'offline' } : { kind: 'gone' });

  useEffect(() => {
    document.title = t('raPageTitle');
    if (!token) return setState({ kind: 'gone' });
    api.alertInfo(token).then(
      (info) => setState(info.signedOut ? { kind: 'done', vaultPath: info.vaultPath } : { kind: 'ready', info }),
      (e) => setState(failed(e)),
    );
  }, [token]);

  async function signOut() {
    if (!token || state.kind !== 'ready') return;
    setState({ ...state, busy: true });
    try {
      const { vaultPath } = await api.alertSignOut(token);
      setState({ kind: 'done', vaultPath });
    } catch (e) {
      setState(failed(e));
    }
  }

  const info = state.kind === 'ready' ? state.info : null;
  return (
    <div className="auth-page share-page">
      <div className="auth-top">
        <LangSwitch />
      </div>
      <main className="tag-card share-card">
        <span className="tag-card-hole" aria-hidden />
        <Brand />
        {state.kind === 'checking' && <p className="muted">{t('svChecking')}</p>}
        {info && (
          <>
            <h1 className="share-heading">{t(info.kind === 'recovery' ? 'raTitleRecovery' : info.kind === 'code' ? 'raTitleCode' : info.kind === 'password' ? 'raTitlePassword' : 'raTitle')}</h1>
            <dl className="alert-facts">
              <dt>{t('raDevice')}</dt>
              <dd>{info.device[lang]}</dd>
              <dt>{t('raTime')}</dt>
              <dd>{formatDate(lang, info.at)}</dd>
              <dt>{t('raPlace')}</dt>
              <dd dir="auto">{info.place[lang]}</dd>
            </dl>
            <p>{t('raBody')}</p>
            <Button tone="danger" className="btn-block" icon={<LogOut size={17} />} busy={state.kind === 'ready' && state.busy} onClick={signOut}>
              {t('raSignOut')}
            </Button>
            <p className="muted share-note">{t('raNote')}</p>
          </>
        )}
        {state.kind === 'done' && (
          <>
            <Banner tone="warn" icon={<ShieldAlert size={18} />} title={t('raDoneTitle')}>
              {t('raDoneBody')}
            </Banner>
            {state.vaultPath && (
              <a className="btn btn-primary btn-block" href={state.vaultPath}>
                {t('raOpenVault')}
              </a>
            )}
          </>
        )}
        {state.kind === 'gone' && <Banner tone="warn">{t('raGone')}</Banner>}
        {state.kind === 'offline' && <Banner tone="danger">{t('err_offline')}</Banner>}
      </main>
    </div>
  );
}

type StopState = { kind: 'checking' } | { kind: 'asked'; opensAt: number; openedAt: number | null; askedAt: number; busy?: boolean } | { kind: 'done'; opened: boolean; vaultPath: string } | { kind: 'gone' } | { kind: 'offline' };

/** The owner refuses a family card's request, or closes the vault it opened. */
function FamilyStop({ token }: { token: string }) {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const [state, setState] = useState<StopState>({ kind: 'checking' });
  const failed = (e: unknown): StopState => (e instanceof ApiError && e.status === 0 ? { kind: 'offline' } : { kind: 'gone' });

  useEffect(() => {
    document.title = t('fsPageTitle');
    api.familyStopInfo(token).then(
      (info) => setState({ kind: 'asked', ...info }),
      (e) => setState(failed(e)),
    );
  }, [token]);

  async function refuse() {
    if (state.kind !== 'asked') return;
    setState({ ...state, busy: true });
    try {
      const { vaultPath } = await api.familyStop(token);
      setState({ kind: 'done', opened: Boolean(state.openedAt), vaultPath });
    } catch (e) {
      setState(failed(e));
    }
  }

  return (
    <div className="auth-page share-page">
      <div className="auth-top">
        <LangSwitch />
      </div>
      <main className="tag-card share-card">
        <span className="tag-card-hole" aria-hidden />
        <Brand />
        {state.kind === 'checking' && <p className="muted">{t('svChecking')}</p>}
        {state.kind === 'asked' && (
          <>
            <h1 className="share-heading">{t(state.openedAt ? 'fsTitleOpened' : 'fsTitle')}</h1>
            <p>
              {state.openedAt
                ? t('fsBodyOpened', { date: formatDate(lang, state.openedAt) })
                : t('fsBody', { date: formatDate(lang, state.askedAt), opens: formatDate(lang, state.opensAt) })}
            </p>
            <Button tone="danger" className="btn-block" icon={<ShieldAlert size={17} />} busy={state.busy} onClick={() => void refuse()}>
              {t(state.openedAt ? 'fsClose' : 'famRefuse')}
            </Button>
          </>
        )}
        {state.kind === 'done' && (
          <>
            <Banner tone="info" title={t(state.opened ? 'fsDoneOpened' : 'fsDone')}>
              {state.opened && <p>{t('fsChange')}</p>}
              <p>{t('fsRemove', { section: t('famTitle') })}</p>
            </Banner>
            <a className="btn btn-primary btn-block" href={state.vaultPath}>
              {t('raOpenVault')}
            </a>
          </>
        )}
        {state.kind === 'gone' && <Banner tone="warn">{t('fsGone')}</Banner>}
        {state.kind === 'offline' && <Banner tone="danger">{t('err_offline')}</Banner>}
      </main>
    </div>
  );
}
