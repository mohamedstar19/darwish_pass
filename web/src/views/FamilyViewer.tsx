import { useEffect, useMemo, useState, type FormEvent, type SyntheticEvent } from 'react';
import { Download, HeartHandshake, KeyRound, Search } from 'lucide-react';
import { formatDate, useT, type TKey } from '../i18n';
import { usePrefs } from '../state/prefs';
import { AppError } from '../state/vault';
import { askWithCard, lookWithCard, openWithCard } from '../state/family';
import type { FamilyView } from '../lib/api';
import { codeFromHash, waitKey } from '../lib/family';
import { exportCsv } from '../lib/csv';
import { shareSnapshot } from '../lib/share';
import { matchesSearch } from '../lib/vault-logic';
import type { VaultFolder, VaultItem } from '../types';
import { Banner, Button, Field, KeyTag, confirmDialog } from '../components/ui';
import { TotpCode } from '../components/secret';
import { ItemIcon, placeOf } from './itemMeta';
import { SharedFields } from './ShareViewer';
import { Brand, LangSwitch } from './Auth';

/** True on /family/ — the page a family card opens. It needs no account. */
export const isFamilyViewer = () => /\/family\/?$/.test(location.pathname);

const errKey = (e: unknown) => `err_${e instanceof AppError ? e.code : 'generic'}` as TKey;
const isolate = (s: string) => `\u2068${s}\u2069`; // a name or an e-mail keeps its own direction

interface Contents {
  items: VaultItem[];
  folders: VaultFolder[];
}

export function FamilyViewer() {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const [code, setCode] = useState(() => codeFromHash(location.hash) ?? '');
  const [view, setView] = useState<FamilyView | null>(null);
  const [contents, setContents] = useState<Contents | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errKey(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    document.title = t('fvPageTitle');
    // The card's QR code brings the code along: go straight to what it opens.
    if (code) void run(async () => setView(await lookWithCard(code)));
    const reload = () => location.reload();
    window.addEventListener('hashchange', reload);
    return () => window.removeEventListener('hashchange', reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (view && contents) return <OpenVault owner={view.owner} {...contents} />;

  const enter = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => setView(await lookWithCard(code)));
  };
  const open = () =>
    run(async () => {
      const all = await openWithCard(code);
      // The code is not needed any more: keep it out of this browser's history.
      history.replaceState(null, '', location.pathname);
      setContents(all);
    });
  const askLater = view?.askAgainAt && view.askAgainAt > Date.now() ? view.askAgainAt : null;
  const owner = view ? isolate(view.owner) : '';

  return (
    <div className="auth-page share-page">
      <div className="auth-top">
        <LangSwitch />
      </div>
      <main className="tag-card share-card">
        <span className="tag-card-hole" aria-hidden />
        <Brand />
        {!view && (
          <form className="share-form" onSubmit={enter}>
            <h1 className="share-heading">{t('fvEnterTitle')}</h1>
            <p>{t('fvEnterBody')}</p>
            <Field
              label={t('fvCode')}
              mono
              dir="ltr"
              autoComplete="off"
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
            {error && <Banner tone="danger">{t(error)}</Banner>}
            <Button tone="primary" type="submit" className="btn-block" busy={busy} disabled={!code.trim()}>
              {t('fvContinue')}
            </Button>
          </form>
        )}
        {view && (
          <>
            <h1 className="share-heading">{t(view.state === 'waiting' ? 'fvWaitTitle' : 'fvTitle', { owner })}</h1>
            {view.state === 'closed' && (
              <>
                <p>{t('fvClosedBody', { wait: t(waitKey(view.waitDays)) })}</p>
                {view.refusedAt && (
                  <Banner tone="warn">
                    {t('fvRefused', { date: formatDate(lang, view.refusedAt) })} {askLater && t('fvAskAgain', { date: formatDate(lang, askLater) })}
                  </Banner>
                )}
                {error && <Banner tone="danger">{t(error)}</Banner>}
                <Button tone="primary" className="btn-block" icon={<HeartHandshake size={17} />} busy={busy} disabled={Boolean(askLater)} onClick={() => void run(async () => setView(await askWithCard(code)))}>
                  {t('fvAsk')}
                </Button>
              </>
            )}
            {view.state === 'waiting' && (
              <>
                <p>{t('fvWaitBody', { owner, date: formatDate(lang, view.opensAt!) })}</p>
                <p className="muted">{t('fvWaitKeep')}</p>
              </>
            )}
            {view.state === 'open' && (
              <>
                <p>{t('fvOpenBody')}</p>
                {error && <Banner tone="danger">{t(error)}</Banner>}
                <Button tone="primary" className="btn-block" icon={<KeyRound size={17} />} busy={busy} onClick={() => void open()}>
                  {t('fvOpen')}
                </Button>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function OpenVault({ owner, items, folders }: { owner: string } & Contents) {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const [query, setQuery] = useState('');
  const sorted = useMemo(() => [...items].sort((a, b) => a.data.title.localeCompare(b.data.title, lang)), [items, lang]);
  const list = sorted.filter((i) => matchesSearch(i.data, query));
  const folder = useMemo(() => new Map(folders.map((f) => [f.id, f.data.name])), [folders]);

  const save = async () => {
    if (!(await confirmDialog(t('fvSaveWarn'), t('fvSave')))) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportCsv(items, folders)], { type: 'text/csv;charset=utf-8' }));
    a.download = 'darwish-pass-family-copy.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="family-page">
      <header className="family-head">
        <Brand />
        <LangSwitch />
      </header>
      <main>
        <h1>{t('fvTitle', { owner: isolate(owner) })}</h1>
        <p className="muted">{t('fvReadOnly')}</p>
        <div className="family-tools">
          <div className="search">
            <Search size={18} aria-hidden />
            <input type="search" aria-label={t('search')} placeholder={t('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <Button icon={<Download size={16} />} onClick={() => void save()}>
            {t('fvSave')}
          </Button>
        </div>
        <p className="muted family-count">{t('fvCount', { n: list.length })}</p>
        {!list.length && <p>{query ? t('emptySearch', { q: query }) : t('fvEmpty')}</p>}
        <ul className="family-items">
          {list.map((i) => (
            <li key={i.id}>
              <Entry item={i} folder={folder.get(i.data.folderId ?? '')} />
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

function Entry({ item, folder }: { item: VaultItem; folder?: string }) {
  const [open, setOpen] = useState(false);
  const t = useT();
  const d = item.data;
  const under = [d.username, placeOf(d)].filter(Boolean);
  return (
    <details onToggle={(e: SyntheticEvent<HTMLDetailsElement>) => setOpen(e.currentTarget.open)}>
      <summary>
        <ItemIcon d={d} />
        <span className="family-name">
          <strong dir="auto">{d.title}</strong>
          {under.length > 0 && (
            <span className="muted">
              {under.map((u, i) => (
                <bdi key={i}>{u}</bdi>
              ))}
            </span>
          )}
        </span>
        <KeyTag text={d.label} />
      </summary>
      {open && (
        <div className="family-entry">
          <SharedFields e={shareSnapshot(d, { notes: true })} />
          {d.totp && <TotpCode secret={d.totp} />}
          {folder && (
            <p className="muted">
              {t('folder')}: <bdi>{folder}</bdi>
            </p>
          )}
        </div>
      )}
    </details>
  );
}
