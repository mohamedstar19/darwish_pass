import { useState } from 'react';
import { create } from 'zustand';
import { useT } from '../i18n';
import { verifyMasterPassword } from '../state/vault';
import { Banner, Button, Field, Modal } from './ui';

// Protected entries ask for the master password again. This guards the screen: the vault is
// already open in memory, so it stops someone at an unlocked device, not someone with its data.
const usePrompt = create<{ open: { resolve: (ok: boolean) => void } | null }>(() => ({ open: null }));

/** Resolves true once the right master password is typed, false if the dialog is closed. */
export function askMasterPassword(): Promise<boolean> {
  return new Promise((resolve) => usePrompt.setState({ open: { resolve } }));
}

export function MasterPromptHost() {
  const t = useT();
  const open = usePrompt((s) => s.open);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  if (!open) return null;
  const finish = (ok: boolean) => {
    open.resolve(ok);
    usePrompt.setState({ open: null });
    setPassword('');
    setWrong(false);
  };
  const check = async () => {
    if (!password || busy) return;
    setBusy(true);
    try {
      await verifyMasterPassword(password);
      finish(true);
    } catch {
      setWrong(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={t('masterPromptTitle')}
      onClose={() => finish(false)}
      footer={
        <>
          <Button onClick={() => finish(false)}>{t('cancel')}</Button>
          <Button tone="primary" busy={busy} onClick={check} disabled={!password}>
            {t('unlockEntry')}
          </Button>
        </>
      }
    >
      <form
        className="prompt-form"
        onSubmit={(e) => {
          e.preventDefault();
          void check();
        }}
      >
        <p className="muted">{t('masterPromptBody')}</p>
        <Field
          label={t('masterPassword')}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setWrong(false);
          }}
        />
        {wrong && <Banner tone="danger">{t('err_wrongMaster')}</Banner>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
