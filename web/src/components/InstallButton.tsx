import { Download } from 'lucide-react';
import { useT } from '../i18n';
import { promptInstall, useInstall } from '../lib/install';
import { Button } from './ui';
import { isNativeApp } from '../native/autofill';

/** Install button where the browser supports it; on the auth screens nothing shows otherwise. */
export function InstallButton({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const state = useInstall();
  if (state !== 'prompt' || isNativeApp()) return null;
  return (
    <Button tone={compact ? 'ghost' : 'primary'} icon={<Download size={16} />} onClick={() => void promptInstall()}>
      {t('installApp')}
    </Button>
  );
}

/** Settings: the button, or how to install on this browser, or "installed". */
export function InstallInfo() {
  const t = useT();
  const state = useInstall();
  if (state === 'prompt') return <InstallButton />;
  return <p className="muted">{t(state === 'installed' ? 'installed' : state === 'ios' ? 'installIos' : 'installManual')}</p>;
}
