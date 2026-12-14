import { formatDate, useT } from '../i18n';
import { usePrefs } from '../state/prefs';
import { clearGenerated, useVault } from '../state/vault';
import { GeneratorPanel } from '../components/GeneratorPanel';
import { CopyButton, PasswordText } from '../components/secret';
import { Button } from '../components/ui';

export function GeneratorView() {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const history = useVault((s) => s.settings.data.generatorHistory);
  return (
    <div className="page page-generator">
      <h1>{t('generator')}</h1>
      <GeneratorPanel />
      <section className="gen-history">
        <div className="section-head">
          <h2>{t('history')}</h2>
          {history.length > 0 && (
            <Button tone="ghost" onClick={() => void clearGenerated()}>
              {t('clear')}
            </Button>
          )}
        </div>
        <p className="muted">{t('historyHint')}</p>
        {history.length === 0 ? (
          <p className="muted">{t('nothingHere')}</p>
        ) : (
          <ul className="history-list">
            {history.map((h) => (
              <li key={h.createdAt + h.value}>
                <PasswordText value={h.value} />
                <span className="muted">{formatDate(lang, h.createdAt)}</span>
                <CopyButton value={h.value} secret />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
