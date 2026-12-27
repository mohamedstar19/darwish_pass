import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Building2,
  CloudOff,
  Folder,
  KeyRound,
  Layers,
  LayoutDashboard,
  LockKeyhole,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Star,
  Trash2,
  Users,
  WandSparkles,
  X,
} from 'lucide-react';
import { useT, type TKey } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useUi, type Filter, type View } from '../state/ui';
import { lock, lockByHand, sync, useVault } from '../state/vault';
import { ITEM_TYPES, type ItemType } from '../types';
import { IconButton, Modal } from '../components/ui';
import { VaultList, canGroup } from './VaultList';
import { ItemDetail } from './ItemDetail';
import { ItemEditor } from './ItemEditor';
import { GeneratorView } from './GeneratorView';
import { SecurityView } from './SecurityView';
import { SettingsView } from './SettingsView';
import { RecoveryKit } from './Auth';
import { FamilyBar } from './FamilyCard';
import { daysLeft } from './AccountCards';
import { CompanyIcon, TYPE_ICON } from './itemMeta';
import { companyFromKey, companyName, topCompanies } from '../lib/companies';

// Only the owner opens it, so nobody else downloads it.
const AdminView = lazy(() => import('./AdminView'));

const sameFilter = (a: Filter, b: Filter) => JSON.stringify(a) === JSON.stringify(b);

function useAutoLock() {
  const minutes = usePrefs((p) => p.lockMinutes);
  useEffect(() => {
    let last = Date.now();
    const limit = minutes * 60_000;
    const bump = () => (last = Date.now());
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const check = () => Date.now() - last > limit && lock();
    const timer = setInterval(check, 5000);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      check();
      if (useVault.getState().phase === 'unlocked') void sync();
    };
    document.addEventListener('visibilitychange', onVisible);
    const syncTimer = setInterval(() => void sync(), 5 * 60_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(timer);
      clearInterval(syncTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [minutes]);
}

/** On phones the detail view is a separate screen: let the system back button close it. */
function useMobileBack() {
  useEffect(() => {
    const narrow = () => window.matchMedia('(max-width: 860px)').matches;
    let prev = useUi.getState().selectedId;
    const unsub = useUi.subscribe((s) => {
      if (s.selectedId && !prev && narrow()) history.pushState({ dpmDetail: true }, '');
      prev = s.selectedId;
    });
    const onPop = () => {
      const ui = useUi.getState();
      if (ui.editor) ui.openEditor(null);
      else if (ui.selectedId) ui.select(null);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      unsub();
      window.removeEventListener('popstate', onPop);
    };
  }, []);
}

function useCounts() {
  const items = useVault((s) => s.items);
  return useMemo(() => {
    const c: Record<string, number> = { all: 0, favorites: 0, trash: 0 };
    for (const i of items) {
      if (i.data.trashedAt) {
        c.trash++;
        continue;
      }
      c.all++;
      if (i.data.favorite) c.favorites++;
      c[i.data.type] = (c[i.data.type] ?? 0) + 1;
      const f = `folder:${i.data.folderId ?? ''}`;
      c[f] = (c[f] ?? 0) + 1;
    }
    return c;
  }, [items]);
}

function NavFilter({ filter, icon, label, count }: { filter: Filter; icon: ReactNode; label: string; count?: number }) {
  const { view, filter: current, setFilter } = useUi();
  const active = view === 'vault' && sameFilter(filter, current);
  return (
    <button type="button" className={`nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => setFilter(filter)}>
      {icon}
      <span className="nav-label">{label}</span>
      {count ? <span className="nav-count">{count}</span> : null}
    </button>
  );
}

function NavPage({ view, icon, label }: { view: View; icon: ReactNode; label: string }) {
  const { view: current, setView } = useUi();
  return (
    <button type="button" className={`nav-item ${current === view ? 'active' : ''}`} aria-current={current === view ? 'page' : undefined} onClick={() => setView(view)}>
      {icon}
      <span className="nav-label">{label}</span>
    </button>
  );
}

function Sidebar() {
  const t = useT();
  const counts = useCounts();
  const lang = usePrefs((p) => p.lang);
  const items = useVault((s) => s.items);
  const companies = useMemo(() => topCompanies(items, lang, 6), [items, lang]);
  const folders = useVault((s) => s.folders);
  const account = useVault((s) => s.account);
  const syncing = useVault((s) => s.syncing);
  const sorted = [...folders].sort((a, b) => a.data.name.localeCompare(b.data.name));
  return (
    <aside className="sidebar">
      <div className="side-brand">
        <KeyRound size={20} />
        <span>{t('appName')}</span>
      </div>
      <nav aria-label={t('vault')}>
        <NavFilter filter={{ kind: 'all' }} icon={<Layers size={18} />} label={t('allItems')} count={counts.all} />
        <NavFilter filter={{ kind: 'favorites' }} icon={<Star size={18} />} label={t('favorites')} count={counts.favorites} />
        <div className="nav-group">
          {ITEM_TYPES.map((type) => {
            const Icon = TYPE_ICON[type];
            return <NavFilter key={type} filter={{ kind: 'type', type }} icon={<Icon size={18} />} label={t(`type_${type}` as TKey)} count={counts[type]} />;
          })}
        </div>
        {companies.length > 0 && (
          <div className="nav-group">
            <div className="nav-heading">{t('companies')}</div>
            {companies.map(({ company, count }) => (
              <NavFilter
                key={company.key}
                filter={{ kind: 'company', key: company.key }}
                icon={<CompanyIcon company={company} className="nav-company" />}
                label={companyName(company, lang)}
                count={count}
              />
            ))}
          </div>
        )}
        {sorted.length > 0 && (
          <div className="nav-group">
            <div className="nav-heading">{t('folders')}</div>
            {sorted.map((f) => (
              <NavFilter key={f.id} filter={{ kind: 'folder', folderId: f.id }} icon={<Folder size={18} />} label={f.data.name} count={counts[`folder:${f.id}`]} />
            ))}
          </div>
        )}
        <div className="nav-group">
          <NavPage view="generator" icon={<WandSparkles size={18} />} label={t('generator')} />
          <NavPage view="security" icon={<ShieldCheck size={18} />} label={t('security')} />
          <NavFilter filter={{ kind: 'trash' }} icon={<Trash2 size={18} />} label={t('trash')} count={counts.trash} />
          <NavPage view="settings" icon={<Settings size={18} />} label={t('settings')} />
          {account?.admin && <NavPage view="admin" icon={<LayoutDashboard size={18} />} label={t('dashboard')} />}
        </div>
      </nav>
      <div className="side-foot">
        <div className="side-account">
          <span className="side-email" dir="ltr">
            {account?.email}
          </span>
          {syncing && <span className="muted">{t('syncing')}</span>}
        </div>
        <button type="button" className="lock-btn" onClick={lockByHand}>
          <LockKeyhole size={17} />
          <span>{t('lock')}</span>
        </button>
      </div>
    </aside>
  );
}

function BottomNav() {
  const t = useT();
  const { view, setView, filter, setFilter } = useUi();
  const admin = useVault((s) => s.account?.admin);
  const tabs: { view: View; icon: ReactNode; label: string }[] = [
    { view: 'vault', icon: <Layers size={20} />, label: t('vault') },
    { view: 'generator', icon: <WandSparkles size={20} />, label: t('generator') },
    { view: 'security', icon: <ShieldCheck size={20} />, label: t('security') },
    { view: 'settings', icon: <Settings size={20} />, label: t('settings') },
    ...(admin ? [{ view: 'admin' as View, icon: <Users size={20} />, label: t('admCustomers') }] : []),
  ];
  return (
    <nav className="bottom-nav" aria-label={t('vault')}>
      {tabs.map((tab) => (
        <button
          type="button"
          key={tab.view}
          className={view === tab.view ? 'active' : ''}
          onClick={() => (tab.view === 'vault' && view === 'vault' && filter.kind !== 'all' ? setFilter({ kind: 'all' }) : setView(tab.view))}
        >
          {tab.icon}
          <span>{tab.label}</span>
        </button>
      ))}
      <button type="button" onClick={lockByHand}>
        <LockKeyhole size={20} />
        <span>{t('lock')}</span>
      </button>
    </nav>
  );
}

/** Horizontal filter chips shown on phones instead of the sidebar. */
function FilterChips() {
  const t = useT();
  const counts = useCounts();
  const lang = usePrefs((p) => p.lang);
  const folders = useVault((s) => s.folders);
  const { filter, setFilter } = useUi();
  const chips: { f: Filter; label: string; n?: number }[] = [
    { f: { kind: 'all' }, label: t('allItems'), n: counts.all },
    ...(filter.kind === 'company' ? [{ f: filter as Filter, label: companyName(companyFromKey(filter.key), lang) }] : []),
    { f: { kind: 'favorites' }, label: t('favorites'), n: counts.favorites },
    ...ITEM_TYPES.map((type) => ({ f: { kind: 'type', type } as Filter, label: t(`type_${type}` as TKey), n: counts[type] })),
    ...folders.map((fo) => ({ f: { kind: 'folder', folderId: fo.id } as Filter, label: fo.data.name, n: counts[`folder:${fo.id}`] })),
    { f: { kind: 'trash' }, label: t('trash'), n: counts.trash },
  ];
  return (
    <div className="filter-chips">
      {chips
        .filter((c) => c.n || sameFilter(c.f, filter) || c.f.kind === 'all')
        .map((c) => (
          <button type="button" key={JSON.stringify(c.f)} className={`chip ${sameFilter(c.f, filter) ? 'on' : ''}`} onClick={() => setFilter(c.f)}>
            {c.label}
            {c.n ? <span className="chip-n">{c.n}</span> : null}
          </button>
        ))}
    </div>
  );
}

function TypePicker({ onPick, onClose }: { onPick: (t: ItemType) => void; onClose: () => void }) {
  const t = useT();
  return (
    <Modal title={t('chooseType')} onClose={onClose}>
      <div className="type-picker">
        {ITEM_TYPES.map((type) => {
          const Icon = TYPE_ICON[type];
          return (
            <button type="button" key={type} className={`type-choice type-${type}`} onClick={() => onPick(type)}>
              <Icon size={22} />
              <span>{t(`one_${type}` as TKey)}</span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

function filterTitle(f: Filter, t: (k: TKey) => string, lang: 'ar' | 'en', folderName: (id: string | null) => string): string {
  if (f.kind === 'all') return t('allItems');
  if (f.kind === 'favorites') return t('favorites');
  if (f.kind === 'trash') return t('trash');
  if (f.kind === 'type') return t(`type_${f.type}` as TKey);
  if (f.kind === 'company') return companyName(companyFromKey(f.key), lang);
  return folderName(f.folderId);
}

function VaultPane() {
  const t = useT();
  const { filter, query, setQuery, selectedId, openEditor } = useUi();
  const folders = useVault((s) => s.folders);
  const lang = usePrefs((p) => p.lang);
  const grouped = usePrefs((p) => p.groupByCompany);
  const setPrefs = usePrefs((p) => p.set);
  const items = useVault((s) => s.items);
  const hasSections = useMemo(() => topCompanies(items, lang, 1).length > 0, [items, lang]);
  const [picking, setPicking] = useState(false);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const add = () => (filter.kind === 'type' ? openEditor({ id: null, type: filter.type }) : setPicking(true));
  const title = filterTitle(filter, t, lang, (id) => folders.find((f) => f.id === id)?.data.name ?? t('noFolder'));

  return (
    <div className="vault-pane">
      <div className="list-col">
        <div className="list-head">
          <div className="search">
            <Search size={17} aria-hidden />
            <input ref={search} type="search" placeholder={t('search')} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('search')} />
            {query && (
              <IconButton label={t('clear')} onClick={() => setQuery('')}>
                <X size={16} />
              </IconButton>
            )}
          </div>
          <button type="button" className="btn btn-primary add-btn" onClick={add} disabled={filter.kind === 'trash'}>
            <Plus size={18} />
            <span>{t('add')}</span>
          </button>
        </div>
        <FilterChips />
        <div className="list-title-row">
          <h1 className="list-title">{title}</h1>
          {hasSections && canGroup(filter, query) && (
            <button type="button" className={`group-toggle ${grouped ? 'on' : ''}`} aria-pressed={grouped} onClick={() => setPrefs({ groupByCompany: !grouped })}>
              <Building2 size={15} aria-hidden />
              {t('byCompany')}
            </button>
          )}
        </div>
        <VaultList />
      </div>
      <div className="detail-col">{selectedId ? <ItemDetail key={selectedId} id={selectedId} /> : <div className="detail-empty">{t('selectEntry')}</div>}</div>
      {picking && (
        <TypePicker
          onClose={() => setPicking(false)}
          onPick={(type) => {
            setPicking(false);
            openEditor({ id: null, type });
          }}
        />
      )}
    </div>
  );
}

export function Shell() {
  const t = useT();
  const view = useUi((s) => s.view);
  const selectedId = useUi((s) => s.selectedId);
  const editor = useUi((s) => s.editor);
  const offline = useVault((s) => s.offline);
  const recoveryCode = useVault((s) => s.recoveryCode);
  const sub = useVault((s) => s.subscription);
  const setView = useUi((s) => s.setView);
  const trialEnding = sub?.state === 'trial' && daysLeft(sub.until) <= 3;
  useAutoLock();
  useMobileBack();

  return (
    <div className={`shell view-${view} ${selectedId ? 'has-selection' : ''}`}>
      <Sidebar />
      <main className="main">
        {offline && (
          <div className="offline-bar" role="status">
            <CloudOff size={16} /> {t('offline')}
          </div>
        )}
        <FamilyBar />
        {(sub?.state === 'expired' || trialEnding) && view !== 'settings' && (
          <div className={`sub-bar ${sub?.state === 'expired' ? 'sub-bar-ended' : ''}`} role="status">
            <span>{sub?.state === 'expired' ? t('subBannerExpired') : t('subBannerTrial', { n: daysLeft(sub?.until) })}</span>
            <button type="button" className="link" onClick={() => setView('settings')}>
              {t('subOpenSettings')}
            </button>
          </div>
        )}
        {view === 'vault' && <VaultPane />}
        {view === 'generator' && <GeneratorView />}
        {view === 'security' && <SecurityView />}
        {view === 'settings' && <SettingsView />}
        {view === 'admin' && (
          <Suspense fallback={null}>
            <AdminView />
          </Suspense>
        )}
      </main>
      <BottomNav />
      {editor && <ItemEditor key={editor.id ?? `new-${editor.type}`} />}
      {recoveryCode && <RecoveryKit code={recoveryCode} />}
    </div>
  );
}
