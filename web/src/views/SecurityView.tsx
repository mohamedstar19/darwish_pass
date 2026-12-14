import { useMemo, useState, type ReactNode } from 'react';
import { formatDate, useT } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useUi } from '../state/ui';
import { useVault } from '../state/vault';
import { changeDueAt, securityReport, secretOf } from '../lib/vault-logic';
import { pwnedCount } from '../lib/hibp';
import type { VaultItem } from '../types';
import { Button, KeyTag } from '../components/ui';
import { TypeIcon, placeOf } from './itemMeta';

function Row({ item, extra }: { item: VaultItem; extra?: ReactNode }) {
  const select = useUi((s) => s.select);
  const setView = useUi((s) => s.setView);
  return (
    <li>
      <button
        type="button"
        className="sec-row"
        onClick={() => {
          setView('vault');
          select(item.id);
        }}
      >
        <TypeIcon type={item.data.type} size={16} />
        <span className="sec-row-title">{item.data.title}</span>
        <KeyTag text={item.data.label} />
        <span className="sec-row-place mono" dir="ltr">
          {item.data.username || placeOf(item.data)}
        </span>
        {extra && <span className="sec-row-extra">{extra}</span>}
      </button>
    </li>
  );
}

function Section({ title, body, count, children }: { title: string; body: string; count: number; children: ReactNode }) {
  return (
    <section className={`sec-section ${count ? 'has-issues' : ''}`}>
      <header>
        <h2>
          {title} <span className="count">{count}</span>
        </h2>
        <p className="muted">{body}</p>
      </header>
      {children}
    </section>
  );
}

export function SecurityView() {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const items = useVault((s) => s.items);
  const report = useMemo(() => securityReport(items), [items]);
  const [breach, setBreach] = useState<{ running: boolean; done: number; found: { item: VaultItem; count: number }[]; failed: boolean; ran: boolean }>({
    running: false,
    done: 0,
    found: [],
    failed: false,
    ran: false,
  });

  const bad = report.problems;
  const list = (rows: VaultItem[], extra?: (i: VaultItem) => ReactNode) => (
    <ul className="sec-list">
      {rows.map((i) => (
        <Row key={i.id} item={i} extra={extra?.(i)} />
      ))}
    </ul>
  );
  const live = items.filter((i) => !i.data.trashedAt && secretOf(i.data) && i.data.type !== 'card');

  async function runBreach() {
    setBreach({ running: true, done: 0, found: [], failed: false, ran: false });
    const unique = new Map<string, VaultItem[]>();
    for (const i of live) unique.set(secretOf(i.data), [...(unique.get(secretOf(i.data)) ?? []), i]);
    const found: { item: VaultItem; count: number }[] = [];
    let done = 0;
    try {
      for (const [pw, group] of unique) {
        const n = await pwnedCount(pw);
        if (n > 0) for (const item of group) found.push({ item, count: n });
        done += group.length;
        setBreach((b) => ({ ...b, done, found: [...found] }));
      }
      setBreach({ running: false, done, found, failed: false, ran: true });
    } catch {
      setBreach({ running: false, done, found, failed: true, ran: true });
    }
  }

  return (
    <div className="page page-security">
      <h1>{t('securityTitle')}</h1>
      <div className="sec-summary">
        <div className="sec-meter" role="img" aria-label={`${report.score}%`}>
          <span style={{ inlineSize: `${report.score}%` }} />
        </div>
        <p className="sec-summary-text">{bad ? t('secSummary', { bad, total: report.total }) : t('secAllGood', { total: report.total })}</p>
      </div>

      <Section title={t('breachTitle')} body={t('breachBody')} count={breach.found.length}>
        <div className="row-actions">
          <Button tone="primary" busy={breach.running} onClick={runBreach} disabled={!live.length}>
            {breach.running ? t('breachRunning', { done: breach.done, total: live.length }) : t('breachRun')}
          </Button>
        </div>
        {breach.failed && <p className="danger-text">{t('breachFailed')}</p>}
        {breach.ran && !breach.failed && !breach.found.length && <p className="ok-text">{t('breachNone')}</p>}
        {breach.found.length > 0 && (
          <ul className="sec-list">
            {breach.found.map((f) => (
              <Row key={f.item.id} item={f.item} extra={t('breachFound', { n: f.count.toLocaleString() })} />
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('defaultsTitle')} body={t('defaultsBody')} count={report.defaults.length}>
        {list(report.defaults)}
      </Section>

      <Section title={t('weakTitle')} body={t('weakBody')} count={report.weak.length}>
        <ul className="sec-list">
          {report.weak.map((i) => (
            <Row key={i.id} item={i} />
          ))}
        </ul>
      </Section>

      <Section title={t('reusedTitle')} body={t('reusedBody')} count={report.reused.length}>
        {report.reused.map((group, gi) => (
          <div className="sec-group" key={gi}>
            <p className="sec-group-head">{t('usedIn', { n: group.length })}</p>
            <ul className="sec-list">
              {group.map((i) => (
                <Row key={i.id} item={i} />
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <Section title={t('insecureTitle')} body={t('insecureBody')} count={report.insecure.length}>
        {list(report.insecure)}
      </Section>

      <Section title={t('dueTitle')} body={t('dueBody')} count={report.due.length}>
        {list(report.due, (i) => t('changeOverdue', { date: formatDate(lang, changeDueAt(i.data) ?? 0) }))}
      </Section>

      <Section title={t('unlabeledTitle')} body={t('unlabeledBody')} count={report.unlabeled.length}>
        {report.unlabeled.map((group, gi) => (
          <div className="sec-group" key={gi}>
            <ul className="sec-list">
              {group.map((i) => (
                <Row key={i.id} item={i} />
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <Section title={t('oldTitle')} body={t('oldBody')} count={report.old.length}>
        <ul className="sec-list">
          {report.old.map((i) => (
            <Row key={i.id} item={i} />
          ))}
        </ul>
      </Section>

      {report.cards.length > 0 && (
        <Section title={t('cardsTitle')} body={t('cardsBody')} count={report.cards.length}>
          <ul className="sec-list">
            {report.cards.map((c) => (
              <Row
                key={c.item.id}
                item={c.item}
                extra={c.endsAt <= Date.now() ? t('cardExpired') : t('cardEnds', { date: new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium' }).format(c.endsAt - 1) })}
              />
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
