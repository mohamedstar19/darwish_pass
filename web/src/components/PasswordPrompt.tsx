import { useState } from 'react';
import { useT, type TKey } from '../i18n';
import { AppError } from '../state/vault';
import { Banner, Button, Field, Modal } from './ui';

const errKey = (e: unknown) => `err_${e instanceof AppError ? e.code : 'generic'}` as TKey;

/** Asks for the master password before something important. An error from onSubmit shows in the dialog. */
export function PasswordPrompt({
  title,
  body,
  action,
  danger,
  onSubmit,
  onClose,
}: {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
  onSubmit: (password: string) => Promise<void>;
  onClose: () => void;
}) {
  const t = useT();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);
  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await onSubmit(pw);
    } catch (e) {
      setError(errKey(e));
      setBusy(false);
    }
  }
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button tone={danger ? 'danger' : 'primary'} busy={busy} disabled={!pw} onClick={submit}>
            {action}
          </Button>
        </>
      }
    >
      <p>{body}</p>
      <Field
        label={t('masterPassword')}
        type="password"
        autoComplete="current-password"
        dir="ltr"
        value={pw}
        onChange={(e) => setPw(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && pw && void submit()}
      />
      {error && <Banner tone="danger">{t(error)}</Banner>}
    </Modal>
  );
}
