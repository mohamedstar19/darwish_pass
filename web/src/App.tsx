import { useEffect, useState } from 'react';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { useT } from './i18n';
import { usePrefs } from './state/prefs';
import { useUi } from './state/ui';
import { boot, useVault } from './state/vault';
import { AuthScreen, OtpScreen, UnlockScreen } from './views/Auth';
import { Shell } from './views/Shell';
import { ConfirmHost } from './components/ui';
import { isNativeApp } from './native/autofill';
import { settleAt } from './lib/address';
import { SaveRequestHost } from './native/NativeViews';
import { MasterPromptHost } from './components/MasterPrompt';
import { ShareViewer, isShareViewer } from './views/ShareViewer';
import { AlertViewer, isAlertViewer } from './views/AlertViewer';

/** Android WebView 140+ draws the page behind the system bars (viewport-fit=cover); older ones get a strip
 * kept clear by Capacitor. Same rule as Capacitor's SystemBars. */
function drawsBehindStatusBar() {
  const chrome = /Chrome\/(\d+)/.exec(navigator.userAgent);
  return chrome !== null && Number(chrome[1]) >= 140;
}

function useDocumentPrefs() {
  const lang = usePrefs((p) => p.lang);
  const theme = usePrefs((p) => p.theme);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => setSystemDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    const resolved = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
    root.dataset.theme = resolved;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#0E2830' : '#EEF2F3');
    if (isNativeApp()) {
      // Behind the status bar is the app itself, so its clock and icons follow the app's theme. Otherwise
      // Android keeps a strip in the phone's own colours there, and the phone's own style stays.
      const style = !drawsBehindStatusBar() ? SystemBarsStyle.Default : resolved === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
      void SystemBars.setStyle({ style }).catch(() => undefined);
    }
  }, [lang, theme, systemDark]);
}

function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismiss);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <button type="button" key={t.id} className={`toast toast-${t.tone}`} onClick={() => dismiss(t.id)}>
          {t.text}
        </button>
      ))}
    </div>
  );
}

export function App() {
  const t = useT();
  const phase = useVault((s) => s.phase);
  const otpPending = useVault((s) => Boolean(s.otpPending));
  const [shareView] = useState(isShareViewer);
  const [alertView] = useState(isAlertViewer);
  useDocumentPrefs();
  useEffect(boot, []);
  const vaultPath = useVault((s) => s.account?.vaultPath);
  useEffect(() => {
    if (vaultPath && !shareView && !alertView) settleAt(vaultPath);
  }, [vaultPath, shareView, alertView]);

  if (!window.isSecureContext || !globalThis.crypto?.subtle) {
    return (
      <div className="auth-page">
        <div className="tag-card">
          <p>{t('err_insecure')}</p>
        </div>
      </div>
    );
  }

  // A secure share link (/s/#…) shows only the shared entry: no account, no vault.
  // The same for a WhatsApp alert's "not you?" link (/r/#…).
  if (shareView || alertView) {
    return (
      <>
        {shareView ? <ShareViewer /> : <AlertViewer />}
        <Toasts />
      </>
    );
  }

  return (
    <>
      {otpPending && phase !== 'unlocked' && <OtpScreen />}
      {!otpPending && phase === 'auth' && <AuthScreen />}
      {!otpPending && phase === 'locked' && <UnlockScreen />}
      {phase === 'unlocked' && <Shell />}
      {phase === 'unlocked' && isNativeApp() && <SaveRequestHost />}
      <Toasts />
      <ConfirmHost />
      <MasterPromptHost />
    </>
  );
}
