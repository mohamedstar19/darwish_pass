import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Router, Star } from 'lucide-react';
import { useT, type TKey } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useUi, type Filter } from '../state/ui';
import { AppError, moveToDevices, useVault } from '../state/vault';
import { loginsThatAreDevices } from '../lib/vault-logic';
import { byCompany, companyName, companyOf, matchesQuery, rowTitle, type Company } from '../lib/companies';
import type { VaultItem } from '../types';
import { Button, KeyTag } from '../components/ui';
import { CompanyIcon, ItemIcon, placeOf } from './itemMeta';

const errKey = (e: unknown) => `err_${e instanceof AppError ? e.code : 'generic'}` as TKey;

export function filterItems(items: VaultItem[], filter: Filter, query: string, lang: string): VaultItem[] {
  const list = items.filter((i) => {
    const d = i.data;
    if (filter.kind === 'trash') return !!d.trashedAt;
    if (d.trashedAt) return false;
    if (filter.kind === 'favorites' && !d.favorite) return false;
    if (filter.kind === 'type' && d.type !== filter.type) return false;
    if (filter.kind === 'company' && companyOf(d)?.key !== filter.key) return false;
    if (filter.kind === 'folder' && (d.folderId ?? null) !== filter.folderId) return false;
    return true;
  });
  const searched = list.filter((i) => matchesQuery(i.data, query));
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  return searched.sort(
    (a, b) =>
      collator.compare(a.data.title, b.data.title) ||
      collator.compare(a.data.label ?? '', b.data.label ?? '') ||
      collator.compare(a.data.username ?? '', b.data.username ?? ''),
  );
}

/**
 * Routers and other devices that came in as website logins (other managers have no device type).
 * Shown on Website accounts and on Devices & routers, until moved or kept.
 */
function DeviceHint({ items }: { items: VaultItem[] }) {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const keep = usePrefs((p) => p.keepAsLogins);
  const setPrefs = usePrefs((p) => p.set);
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState('');
  const found = useMemo(() => loginsThatAreDevices(items).filter((i) => !keep.includes(i.id)), [items, keep]);
  if (!found.length) return null;
  const n = found.length;
  async function move() {
    setDone(0);
    setError('');
    try {
      const count = await moveToDevices(found.map((i) => i.id), setDone);
      toast(t('devHintMoved', { n: count }));
    } catch (e) {
      setError(t(errKey(e)));
    } finally {
      setDone(null);
    }
  }
  return (
    <div className="device-hint" role="status">
      <Router size={18} aria-hidden className="device-hint-icon" />
      <div>
        <strong>{t('devHintTitle')}</strong>
        <p>{t('devHintBody', { n })}</p>
        <p className="device-hint-sample" dir="auto">
          {found
            .slice(0, 3)
            .map((i) => i.data.title)
            .join(', ')}
          {n > 3 ? ' …' : ''}
        </p>
        {error && <p className="device-hint-error">{error}</p>}
        <div className="device-hint-actions">
          <Button tone="primary" busy={done !== null} onClick={move}>
            {done !== null ? t('devHintMoving', { done, total: n }) : t('devHintMove', { n })}
          </Button>
          <Button disabled={done !== null} onClick={() => setPrefs({ keepAsLogins: [...keep, ...found.map((i) => i.id)] })}>
            {t('devHintKeep')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Company sections make sense where website accounts of several companies are listed together. */
export const canGroup = (filter: Filter, query: string) =>
  !query.trim() && (filter.kind === 'all' || filter.kind === 'favorites' || filter.kind === 'folder' || (filter.kind === 'type' && filter.type === 'login'));

const twinKey = (d: VaultItem['data']) => `${d.title.trim().toLowerCase()}|${(d.username ?? '').trim().toLowerCase()}`;

/** `where`: a row of its own in the company view, inside a company's section, or in the plain list. */
function ItemRow({ item, twin, where }: { item: VaultItem; twin: boolean; where: 'companies' | 'section' | 'plain' }) {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const option = where === 'plain';
  const selected = useUi((s) => s.selectedId === item.id);
  const select = useUi((s) => s.select);
  const d = item.data;
  const place = placeOf(d);
  const title = option ? d.title : rowTitle(d, lang, where === 'section');
  const byUser = title !== d.title && where === 'section';
  return (
    <button
      type="button"
      role={option ? 'option' : undefined}
      aria-selected={option ? selected : undefined}
      aria-current={!option && selected ? 'true' : undefined}
      className={`item-row ${selected ? 'selected' : ''} ${twin ? 'twin' : ''}`}
      onClick={() => select(item.id)}
    >
      <ItemIcon d={d} />
      <span className="item-text">
        <span className="item-title">
          <span className={`item-title-text ${byUser ? 'mono' : ''}`} dir={byUser ? 'ltr' : undefined}>
            {title}
          </span>
          {d.favorite && <Star size={13} className="fav-star" aria-label={t('favorite')} />}
        </span>
        <span className="item-sub">
          {d.username && !byUser && (
            <span className="item-user mono" dir="ltr">
              {d.username}
            </span>
          )}
          {place && (
            <span className="item-place" dir="ltr">
              {place}
            </span>
          )}
        </span>
      </span>
      <KeyTag text={d.label} />
    </button>
  );
}

/** One company's accounts: a header that opens to the separate entries. */
function CompanySection({ company, items, isTwin }: { company: Company; items: VaultItem[]; isTwin: (i: VaultItem) => boolean }) {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const open = useUi((s) => s.openCompanies.includes(company.key));
  const setOpen = useUi((s) => s.setCompanyOpen);
  const name = companyName(company, lang);
  const who = [...new Set(items.map((i) => i.data.username?.trim()).filter(Boolean))].join(', ');
  return (
    <li className={`company ${open ? 'open' : ''}`}>
      <button type="button" className="item-row company-head" aria-expanded={open} aria-label={`${name}, ${t('nAccounts', { n: items.length })}`} onClick={() => setOpen(company.key, !open)}>
        <CompanyIcon company={company} />
        <span className="item-text">
          <span className="item-title">
            <span className="item-title-text" dir="auto">
              {name}
            </span>
          </span>
          {!open && who && (
            <span className="item-sub">
              <span className="item-user mono" dir="ltr">
                {who}
              </span>
            </span>
          )}
        </span>
        <span className="company-count">{items.length}</span>
        <ChevronDown size={17} className="company-chevron" aria-hidden />
      </button>
      {open && (
        <ul className="company-items" aria-label={name}>
          {items.map((i) => (
            <li key={i.id}>
              <ItemRow item={i} twin={isTwin(i)} where="section" />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function VaultList() {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const items = useVault((s) => s.items);
  const filter = useUi((s) => s.filter);
  const query = useUi((s) => s.query);
  const selectedId = useUi((s) => s.selectedId);
  const setCompanyOpen = useUi((s) => s.setCompanyOpen);
  const grouped = usePrefs((p) => p.groupByCompany) && canGroup(filter, query);
  const list = useMemo(() => filterItems(items, filter, query, lang), [items, filter, query, lang]);
  const entries = useMemo(() => (grouped ? byCompany(list, lang) : null), [grouped, list, lang]);

  // An entry picked elsewhere (just added, or from the security page) shouldn't hide in a closed section.
  useEffect(() => {
    const item = selectedId ? useVault.getState().items.find((i) => i.id === selectedId) : undefined;
    const company = item && companyOf(item.data);
    if (company) setCompanyOpen(company.key, true);
  }, [selectedId, setCompanyOpen]);

  // How many live entries share each title+username: those rows put their key tag first.
  const twins = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) {
      if (i.data.trashedAt) continue;
      const k = twinKey(i.data);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [items]);
  const isTwin = (i: VaultItem) => (twins.get(twinKey(i.data)) ?? 0) > 1;

  const hint = filter.kind === 'type' && (filter.type === 'device' || filter.type === 'login') && !query.trim() ? <DeviceHint items={items} /> : null;

  if (!list.length) {
    const live = items.filter((i) => !i.data.trashedAt).length;
    return (
      <>
      {hint}
      <div className="empty">
        {query ? (
          <p>{t('emptySearch', { q: query })}</p>
        ) : filter.kind === 'trash' ? (
          <p>{t('emptyTrash')}</p>
        ) : live === 0 ? (
          <>
            <h3>{t('emptyVault')}</h3>
            <p>{t('emptyVaultBody')}</p>
          </>
        ) : (
          <p>{t('emptyList')}</p>
        )}
      </div>
      </>
    );
  }

  return (
    <>
    {hint}
    {entries ? (
      <ul className="item-list" aria-label={t('vault')}>
        {entries.map((e) =>
          e.company ? (
            <CompanySection key={e.company.key} company={e.company} items={e.items} isTwin={isTwin} />
          ) : (
            <li key={e.item.id}>
              <ItemRow item={e.item} twin={isTwin(e.item)} where="companies" />
            </li>
          ),
        )}
      </ul>
    ) : (
      <ul className="item-list" role="listbox" aria-label={t('vault')}>
        {list.map((i) => (
          <li key={i.id}>
            <ItemRow item={i} twin={isTwin(i)} where="plain" />
          </li>
        ))}
      </ul>
    )}
    </>
  );
}
