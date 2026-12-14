import { useMemo, useState } from 'react';
import { Router, Star } from 'lucide-react';
import { useT, type TKey } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useUi, type Filter } from '../state/ui';
import { AppError, moveToDevices, useVault } from '../state/vault';
import { loginsThatAreDevices, matchesSearch } from '../lib/vault-logic';
import type { VaultItem } from '../types';
import { Button, KeyTag } from '../components/ui';
import { TypeIcon, placeOf } from './itemMeta';

const errKey = (e: unknown) => `err_${e instanceof AppError ? e.code : 'generic'}` as TKey;

export function filterItems(items: VaultItem[], filter: Filter, query: string, lang: string): VaultItem[] {
  const list = items.filter((i) => {
    const d = i.data;
    if (filter.kind === 'trash') return !!d.trashedAt;
    if (d.trashedAt) return false;
    if (filter.kind === 'favorites' && !d.favorite) return false;
    if (filter.kind === 'type' && d.type !== filter.type) return false;
    if (filter.kind === 'folder' && (d.folderId ?? null) !== filter.folderId) return false;
    return true;
  });
  const searched = list.filter((i) => matchesSearch(i.data, query.trim()));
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

export function VaultList() {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const items = useVault((s) => s.items);
  const { filter, query, selectedId, select } = useUi();
  const list = useMemo(() => filterItems(items, filter, query, lang), [items, filter, query, lang]);

  // How many live entries share each title+username: those rows put their key tag first.
  const twins = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) {
      if (i.data.trashedAt) continue;
      const k = `${i.data.title.trim().toLowerCase()}|${(i.data.username ?? '').trim().toLowerCase()}`;
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [items]);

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
    <ul className="item-list" role="listbox" aria-label={t('vault')}>
      {list.map((i) => {
        const d = i.data;
        const twin = (twins.get(`${d.title.trim().toLowerCase()}|${(d.username ?? '').trim().toLowerCase()}`) ?? 0) > 1;
        const place = placeOf(d);
        return (
          <li key={i.id}>
            <button
              type="button"
              role="option"
              aria-selected={selectedId === i.id}
              className={`item-row ${selectedId === i.id ? 'selected' : ''} ${twin ? 'twin' : ''}`}
              onClick={() => select(i.id)}
            >
              <TypeIcon type={d.type} />
              <span className="item-text">
                <span className="item-title">
                  <span className="item-title-text">{d.title}</span>
                  {d.favorite && <Star size={13} className="fav-star" aria-label={t('favorite')} />}
                </span>
                <span className="item-sub">
                  {d.username && (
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
          </li>
        );
      })}
    </ul>
    </>
  );
}
