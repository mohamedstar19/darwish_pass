import { useT } from '../i18n';
import { vaultUrl } from '../lib/address';
import { isNativeApp } from '../native/autofill';
import { usePrefs } from '../state/prefs';

/** The privacy policy. Google Play wants a link to it inside the app, not only on the store page. */
export function PrivacyLink() {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  // "&app" leaves out the page's links to the rest of the site, which offers the app as a download.
  const href = vaultUrl(`/privacy?lang=${lang}${isNativeApp() ? '&app' : ''}`);
  return (
    <a className="link" href={href} target="_blank" rel="noopener noreferrer">
      {t('privacyPolicy')}
    </a>
  );
}
