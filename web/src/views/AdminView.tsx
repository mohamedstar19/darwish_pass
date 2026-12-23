import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, RefreshCw, Search } from 'lucide-react';
import { useT, type Lang, type TKey } from '../i18n';
import { usePrefs } from '../state/prefs';
import { api, ApiError, type AdminCustomer, type AdminDevice, type AdminOverview } from '../lib/api';
import { Banner, Button, IconButton, Segmented } from '../components/ui';
import { matchesCustomer, tally, type CustomerFilter } from '../lib/customers';

// The same digits as the counts beside them.
const locale = (lang: Lang) => (lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
const day = (lang: Lang, ts: number) => new Intl.DateTimeFormat(locale(lang), { day: 'numeric', month: 'short', year: 'numeric' }).format(ts);

/** "3 days ago", or the date once it's more than a month back. */
function ago(lang: Lang, ts: number, now: number): string {
  const min = Math.round((ts - now) / 60_000);
  const f = new Intl.RelativeTimeFormat(locale(lang), { numeric: 'auto' });
  if (min > -60) return f.format(Math.min(0, min), 'minute');
  if (min > -60 * 24) return f.format(Math.round(min / 60), 'hour');
  if (min > -60 * 24 * 30) return f.format(Math.round(min / 60 / 24), 'day');
  return day(lang, ts);
}

function Sub({ c, lang }: { c: AdminCustomer; lang: Lang }) {
  const t = useT();
  const { state, until } = c.subscription;
  return (
    <span className="adm-sub">
      <span className={`adm-state adm-${state}`}>{t(`adm_${state === 'off' ? 'unknown' : state}` as TKey)}</span>
      {until && (state === 'trial' || state === 'active' || state === 'expired') ? (
        <span className="muted">{t(state === 'expired' ? 'admEndedOn' : 'admUntil', { date: day(lang, until) })}</span>
      ) : null}
    </span>
  );
}

function CustomerDetails({ c, lang, now }: { c: AdminCustomer; lang: Lang; now: number }) {
  const t = useT();
  const [devices, setDevices] = useState<AdminDevice[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    api.adminDevices(c.id).then(
      (r) => on && setDevices(r.devices),
      () => on && setFailed(true),
    );
    return () => {
      on = false;
    };
  }, [c.id]);
  return (
    <div className="adm-details">
      <div>
        <h3>{t('admDevices')}</h3>
        {failed && <p className="danger-text">{t('err_generic')}</p>}
        {devices && !devices.length && <p className="muted">{t('admNoDevices')}</p>}
        <ul>
          {devices?.map((d, i) => (
            <li key={i}>
              <span>{d.device[lang]}</span>
              <span className="muted">{ago(lang, d.lastSeen, now)}</span>
            </li>
          ))}
        </ul>
      </div>
      <dl>
        <div>
          <dt>{t('admOtp')}</dt>
          <dd>{t(c.otp ? 'admOn' : 'admOff')}</dd>
        </div>
        {c.request && (
          <div>
            <dt>{t('admRequest')}</dt>
            <dd>{t('admRequestNo', { id: c.request.id, state: t(`admReq_${c.request.state}` as TKey) })}</dd>
          </div>
        )}
        <div>
          <dt>{t('admLicence')}</dt>
          <dd>{t(c.subscription.hasKey ? 'admHasKey' : 'admNoKey')}</dd>
        </div>
      </dl>
    </div>
  );
}

function Customers({ data }: { data: AdminOverview }) {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<CustomerFilter>('all');
  const [sort, setSort] = useState<'joined' | 'seen'>('joined');
  const [open, setOpen] = useState<string | null>(null);
  const n = useMemo(() => tally(data.customers, data.now), [data]);
  const rows = useMemo(
    () =>
      data.customers
        .filter((c) => matchesCustomer(c, filter, query))
        .sort((a, b) => (sort === 'seen' ? (b.lastSeen ?? 0) - (a.lastSeen ?? 0) : b.createdAt - a.createdAt)),
    [data, filter, query, sort],
  );
  return (
    <section className="adm-section">
      <h2>{t('admCustomers')}</h2>
      <div className="adm-tools">
        <div className="search">
          <Search size={17} aria-hidden />
          <input type="search" placeholder={t('admSearch')} aria-label={t('admSearch')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Segmented<CustomerFilter>
          label={t('admFilter')}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `${t('admAll')} ${n.total}` },
            { value: 'trial', label: `${t('adm_trial')} ${n.trial}` },
            { value: 'active', label: `${t('adm_active')} ${n.active}` },
            { value: 'expired', label: `${t('adm_expired')} ${n.expired}` },
          ]}
        />
        <Segmented<'joined' | 'seen'>
          label={t('admSort')}
          value={sort}
          onChange={setSort}
          options={[
            { value: 'joined', label: t('admNewest') },
            { value: 'seen', label: t('admRecent') },
          ]}
        />
      </div>
      {!rows.length ? (
        <p className="muted">{t('admNobody')}</p>
      ) : (
        <table className="adm-table adm-customers">
          <thead>
            <tr>
              <th scope="col">{t('admCustomer')}</th>
              <th scope="col">{t('admPhone')}</th>
              <th scope="col">{t('subSection')}</th>
              <th scope="col">{t('admEntries')}</th>
              <th scope="col">{t('admDevicesN')}</th>
              <th scope="col">{t('admJoined')}</th>
              <th scope="col">{t('admSeen')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <Fragment key={c.id}>
                <tr className={open === c.id ? 'open' : ''}>
                  <th scope="row">
                    <button type="button" className="adm-who" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>
                      <ChevronDown size={16} className="adm-chevron" aria-hidden />
                      <span>
                        <span className="adm-name">
                          <bdi>{c.name || t('admNoName')}</bdi>
                        </span>
                        <span className="adm-email mono">
                          <bdi dir="ltr">{c.email}</bdi>
                        </span>
                      </span>
                    </button>
                  </th>
                  <td data-label={t('admPhone')}>
                    {c.phone ? (
                      <a className="mono" dir="ltr" href={`https://wa.me/${c.phone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">
                        {c.phone}
                      </a>
                    ) : (
                      <span className="muted">{t('admNoPhone')}</span>
                    )}
                  </td>
                  <td data-label={t('subSection')}>
                    <Sub c={c} lang={lang} />
                  </td>
                  <td data-label={t('admEntries')} className="num">
                    {c.entries}
                  </td>
                  <td data-label={t('admDevicesN')} className="num">
                    {c.devices}
                  </td>
                  <td data-label={t('admJoined')} className="adm-date">{day(lang, c.createdAt)}</td>
                  <td data-label={t('admSeen')}>{c.lastSeen ? ago(lang, c.lastSeen, data.now) : <span className="muted">{t('admSignedOut')}</span>}</td>
                </tr>
                {open === c.id && (
                  <tr className="adm-more">
                    <td colSpan={7}>
                      <CustomerDetails c={c} lang={lang} now={data.now} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted adm-note">{t('admPrivacy')} {t('admNotYou')}</p>
    </section>
  );
}

function Downloads({ data }: { data: AdminOverview }) {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const { apps, since } = data.downloads;
  return (
    <section className="adm-section">
      <h2>{t('admDownloads')}</h2>
      <table className="adm-table adm-downloads">
        <thead>
          <tr>
            <th scope="col">{t('admApp')}</th>
            <th scope="col">{t('admToday')}</th>
            <th scope="col">{t('admWeek')}</th>
            <th scope="col">{t('admMonth')}</th>
            <th scope="col">{t('admTotal')}</th>
          </tr>
        </thead>
        <tbody>
          {apps.map((a) => (
            <tr key={a.name}>
              <th scope="row">
                <span className="adm-name">{t(`admApp_${a.name}` as TKey)}</span>
                <span className="muted adm-versions">
                  {a.versions.length ? (
                    a.versions.slice(0, 4).map((v) => (
                      <span key={v.version}>
                        <bdi dir="ltr">v{v.version}</bdi>: {v.n}
                      </span>
                    ))
                  ) : a.current ? (
                    <bdi dir="ltr">v{a.current}</bdi>
                  ) : null}
                </span>
              </th>
              <td className="num">{a.today}</td>
              <td className="num">{a.week}</td>
              <td className="num">{a.month}</td>
              <td className="num adm-total">{a.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted adm-note">{since ? t('admSince', { date: day(lang, Date.parse(`${since}T12:00:00Z`)) }) : t('admNoDownloads')}</p>
    </section>
  );
}

/** The owner's dashboard. The server answers it only for the owner's account. */
export default function AdminView() {
  const t = useT();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<TKey | null>(null);
  const load = useCallback(async () => {
    setBusy(true);
    try {
      setData(await api.adminOverview());
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 0 ? 'err_offline' : e instanceof ApiError && e.status === 403 ? 'admForbidden' : 'err_generic');
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const n = data && tally(data.customers, data.now);
  return (
    <div className="page page-admin">
      <div className="adm-head">
        <h1>{t('dashboard')}</h1>
        <IconButton label={t('admRefresh')} onClick={load} disabled={busy}>
          <RefreshCw size={18} className={busy ? 'spin' : ''} />
        </IconButton>
      </div>
      {error && (
        <Banner tone="danger" title={t(error)}>
          <Button onClick={load}>{t('admRefresh')}</Button>
        </Banner>
      )}
      {!data && busy && <p className="muted">{t('working')}</p>}
      {data && n && (
        <>
          <dl className="adm-figures">
            <div className="adm-main">
              <dt>{t('admCustomers')}</dt>
              <dd>{n.total}</dd>
              <dd className="muted">{t('admNewThisMonth', { n: n.newMonth })}</dd>
            </div>
            <div>
              <dt>{t('admActiveWeek')}</dt>
              <dd>{n.activeWeek}</dd>
            </div>
            <div>
              <dt>{t('adm_trial')}</dt>
              <dd>{n.trial}</dd>
            </div>
            <div>
              <dt>{t('adm_active')}</dt>
              <dd>{n.active}</dd>
            </div>
            <div>
              <dt>{t('adm_expired')}</dt>
              <dd>{n.expired}</dd>
            </div>
            <div>
              <dt>{t('admDownloads')}</dt>
              <dd>{data.downloads.apps.reduce((s, a) => s + a.total, 0)}</dd>
            </div>
          </dl>
          <Customers data={data} />
          <Downloads data={data} />
        </>
      )}
    </div>
  );
}
