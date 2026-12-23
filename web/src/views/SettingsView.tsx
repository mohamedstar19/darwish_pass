import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Download, FolderPlus, LogOut, Monitor, Pencil, Trash2, Upload } from 'lucide-react';
import { formatDate, useT, type TKey } from '../i18n';
import { usePrefs, type Theme } from '../state/prefs';
import { useUi } from '../state/ui';
import {
  AppError,
  changeMasterPassword,
  deleteAccount,
  deleteFolder,
  importItems,
  listShares,
  logout,
  rotateRecoveryCode,
  saveFolder,
  updateName,
  useVault,
  type ShareInfo,
} from '../state/vault';
import { api, type SessionInfo } from '../lib/api';
import { buildImport, exportCsv, type ImportCandidate, type ImportPreview } from '../lib/csv';
import { decryptBackup, encryptBackup, type BackupFile } from '../crypto/vault-crypto';
import { estimateStrength } from '../lib/strength';
import type { ItemData } from '../types';
import { Banner, Button, Field, IconButton, Modal, Segmented, confirmDialog } from '../components/ui';
import { CopyButton, StrengthMeter } from '../components/secret';
import { RecoveryKit } from './Auth';
import { InstallInfo } from '../components/InstallButton';
import { vaultUrl } from '../lib/address';
import { SubscriptionCard, WhatsAppCard } from './AccountCards';
import { isNativeApp } from '../native/autofill';
import { AutofillCard } from '../native/NativeViews';
import { ShareLine } from './ShareDialog';
import { FamilyCard } from './FamilyCard';

const errKey = (e: unknown) => `err_${e instanceof AppError ? e.code : 'generic'}` as TKey;

function download(name: string, content: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="settings-section">
      <h2>{title}</h2>
      <div className="settings-body">{children}</div>
    </section>
  );
}

function SettingLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="setting-line">
      <span className="setting-label">{label}</span>
      <div className="setting-control">{children}</div>
    </div>
  );
}

// ---------- modals ----------

function ChangeMasterModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const email = useVault((s) => s.account?.email ?? '');
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);
  async function submit() {
    setError(null);
    if (next !== confirm) return setError('err_mismatch');
    if (next.length < 10 || estimateStrength(next, [email.split('@')[0]]).score < 3) return setError('err_masterWeak');
    setBusy(true);
    try {
      await changeMasterPassword(cur, next);
      toast(t('masterChanged'));
      onClose();
    } catch (e) {
      setError(errKey(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t('changeMaster')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button tone="primary" busy={busy} onClick={submit}>
            {t('save')}
          </Button>
        </>
      }
    >
      <Field label={t('currentMaster')} type="password" autoComplete="current-password" dir="ltr" value={cur} onChange={(e) => setCur(e.target.value)} />
      <Field label={t('newMasterPassword')} type="password" autoComplete="new-password" dir="ltr" value={next} onChange={(e) => setNext(e.target.value)} />
      <StrengthMeter password={next} personal={[email.split('@')[0]]} />
      <Field label={t('confirmMasterPassword')} type="password" autoComplete="new-password" dir="ltr" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      {busy && <p className="muted">{t('working')}</p>}
      {error && <Banner tone="danger">{t(error)}</Banner>}
    </Modal>
  );
}

function PasswordPrompt({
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

function ImportModal({ preview, onClose }: { preview: ImportPreview; onClose: () => void }) {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState<TKey | null>(null);
  const n = preview.candidates.length;
  async function run() {
    setDone(0);
    try {
      const count = await importItems(preview.candidates, setDone);
      toast(t('imported', { n: count }));
      onClose();
    } catch (e) {
      setError(errKey(e));
      setDone(null);
    }
  }
  return (
    <Modal
      title={t('importCsv')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button tone="primary" busy={done !== null} disabled={!n} onClick={run}>
            {done !== null ? t('importing', { done, total: n }) : t('importNow', { n })}
          </Button>
        </>
      }
    >
      <p className="import-format mono">{preview.format}</p>
      <p>
        <strong>{t('importReady', { n })}</strong>
      </p>
      {preview.devices > 0 && <p>{t('importDevices', { n: preview.devices })}</p>}
      {preview.skippedExact > 0 && <p className="muted">{t('importSkipped', { n: preview.skippedExact })}</p>}
      {preview.sameUserDifferentPassword > 0 && <Banner tone="info">{t('importSameUser', { n: preview.sameUserDifferentPassword })}</Banner>}
      {error && <Banner tone="danger">{t(error)}</Banner>}
    </Modal>
  );
}

function BackupModal({ mode, file, onClose }: { mode: 'export' | 'restore'; file?: BackupFile; onClose: () => void }) {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const items = useVault((s) => s.items);
  const folders = useVault((s) => s.folders);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (mode === 'export') {
        const names = new Map(folders.map((f) => [f.id, f.data.name]));
        const payload = {
          items: items.filter((i) => !i.data.trashedAt).map((i) => ({ data: { ...i.data, folderId: null }, folder: names.get(i.data.folderId ?? '') })),
        };
        const backup = await encryptBackup(pw, payload);
        download(`darwish-pass-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup, null, 2), 'application/json');
        onClose();
      } else if (file) {
        const payload = await decryptBackup<{ items: ImportCandidate[] }>(pw, file).catch(() => {
          throw new AppError('wrongPassword');
        });
        const candidates = (payload.items ?? []).map((c) => ({ ...c, data: { ...(c.data as ItemData), passwordHistory: c.data.passwordHistory ?? [] } }));
        setProgress(0);
        const n = await importItems(candidates, setProgress);
        toast(t('imported', { n }));
        onClose();
      }
    } catch (e) {
      setError(errKey(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={mode === 'export' ? t('exportBackup') : t('restoreBackup')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button tone="primary" busy={busy} disabled={pw.length < (mode === 'export' ? 8 : 1)} onClick={submit}>
            {progress !== null && file ? t('importing', { done: progress, total: '…' }) : mode === 'export' ? t('download') : t('restore')}
          </Button>
        </>
      }
    >
      <Field label={t('backupPassword')} type="password" autoComplete="new-password" dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} hint={t('backupHint')} />
      {mode === 'export' && <StrengthMeter password={pw} />}
      {error && <Banner tone="danger">{t(error)}</Banner>}
    </Modal>
  );
}

// ---------- sections ----------

function Sessions() {
  const t = useT();
  const lang = usePrefs((p) => p.lang);
  const [data, setData] = useState<{ current: string; sessions: SessionInfo[] } | null>(null);
  const load = () => api.sessions().then(setData).catch(() => setData(null));
  useEffect(() => {
    void load();
  }, []);
  if (!data) return null;
  return (
    <ul className="session-list">
      {data.sessions.map((s) => (
        <li key={s.id}>
          <Monitor size={18} />
          <div>
            <strong dir="ltr">{s.device || '—'}</strong>
            <span className="muted">
              {s.id === data.current ? t('thisDevice') : t('lastActive', { date: formatDate(lang, s.lastSeen) })}
            </span>
          </div>
          {s.id !== data.current && (
            <Button tone="ghost" onClick={() => api.revokeSession(s.id).then(load)}>
              {t('signOutDevice')}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function SharedLinks() {
  const t = useT();
  const [shares, setShares] = useState<ShareInfo[] | null>(null);
  const load = () => listShares().then(setShares, () => setShares(null));
  useEffect(() => {
    void load();
  }, []);
  return (
    <>
      <p className="muted">{t('sharedLinksHint')}</p>
      {shares && shares.length === 0 && <p className="muted">{t('shareNone')}</p>}
      {shares && shares.length > 0 && (
        <ul className="share-list">
          {shares.map((s) => (
            <ShareLine key={s.id} share={s} onRevoked={load} showTitle />
          ))}
        </ul>
      )}
    </>
  );
}

function Folders() {
  const t = useT();
  const toast = useUi((s) => s.toast);
  const folders = useVault((s) => s.folders);
  const [editing, setEditing] = useState<{ id: string | null; name: string } | null>(null);
  const save = async () => {
    if (!editing?.name.trim()) return;
    try {
      await saveFolder(editing.id, editing.name);
      toast(t('saved'));
      setEditing(null);
    } catch (e) {
      toast(t(errKey(e)), 'error');
    }
  };
  return (
    <>
      <ul className="folder-list">
        {folders.map((f) => (
          <li key={f.id}>
            <span>{f.data.name}</span>
            <IconButton label={t('rename')} onClick={() => setEditing({ id: f.id, name: f.data.name })}>
              <Pencil size={16} />
            </IconButton>
            <IconButton
              label={t('remove')}
              onClick={async () => {
                if (await confirmDialog(t('confirmDeleteFolder', { name: f.data.name }), t('remove'))) {
                  await deleteFolder(f.id).catch((e) => toast(t(errKey(e)), 'error'));
                }
              }}
            >
              <Trash2 size={16} />
            </IconButton>
          </li>
        ))}
      </ul>
      <Button icon={<FolderPlus size={16} />} onClick={() => setEditing({ id: null, name: '' })}>
        {t('newFolder')}
      </Button>
      {editing && (
        <Modal
          title={editing.id ? t('rename') : t('newFolder')}
          onClose={() => setEditing(null)}
          footer={
            <>
              <Button onClick={() => setEditing(null)}>{t('cancel')}</Button>
              <Button tone="primary" onClick={save} disabled={!editing.name.trim()}>
                {t('save')}
              </Button>
            </>
          }
        >
          <Field label={t('folderName')} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void save()} />
        </Modal>
      )}
    </>
  );
}

/** Asks for the master password, makes a new recovery code and shows it to be kept. */
export function NewRecoveryCode({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [code, setCode] = useState<string | null>(null);
  if (code) return <RecoveryKit code={code} onDone={onClose} />;
  return <PasswordPrompt title={t('newRecovery')} body={t('newRecoveryBody')} action={t('newRecovery')} onClose={onClose} onSubmit={async (pw) => setCode(await rotateRecoveryCode(pw))} />;
}

export function SettingsView() {
  const t = useT();
  const prefs = usePrefs();
  const toast = useUi((s) => s.toast);
  const account = useVault((s) => s.account);
  const vaultPath = account?.vaultPath;
  const items = useVault((s) => s.items);
  const folders = useVault((s) => s.folders);
  const [modal, setModal] = useState<
    | null
    | { kind: 'master' }
    | { kind: 'recovery' }
    | { kind: 'delete' }
    | { kind: 'import'; preview: ImportPreview }
    | { kind: 'backup'; mode: 'export' | 'restore'; file?: BackupFile }
  >(null);
  const [name, setName] = useState(account?.name ?? '');
  const csvInput = useRef<HTMLInputElement>(null);
  const backupInput = useRef<HTMLInputElement>(null);
  const close = () => setModal(null);

  const onCsv = async (file: File | undefined) => {
    if (!file) return;
    try {
      setModal({ kind: 'import', preview: buildImport(await file.text(), items) });
    } catch {
      toast(t('err_generic'), 'error');
    }
  };
  const onBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as BackupFile;
      if (parsed.format !== 'darwish-pass-backup') throw new Error();
      setModal({ kind: 'backup', mode: 'restore', file: parsed });
    } catch {
      toast(t('err_generic'), 'error');
    }
  };

  return (
    <div className="page page-settings">
      <h1>{t('settings')}</h1>

      <SubscriptionCard />

      {isNativeApp() ? (
        <AutofillCard />
      ) : (
        <Card title={t('appSection')}>
          <InstallInfo />
        </Card>
      )}

      {vaultPath && (
        <Card title={t('vaultLink')}>
          <p className="muted">{t('vaultLinkBody')}</p>
          <div className="vault-link-row">
            <bdi className="mono vault-link" dir="ltr">
              {vaultUrl(vaultPath)}
            </bdi>
            <CopyButton value={vaultUrl(vaultPath)} />
          </div>
        </Card>
      )}
      <Card title={t('appearance')}>
        <SettingLine label={t('language')}>
          <Segmented
            label={t('language')}
            value={prefs.lang}
            onChange={(lang) => prefs.set({ lang })}
            options={[
              { value: 'ar', label: 'عربي' },
              { value: 'en', label: 'English' },
            ]}
          />
        </SettingLine>
        <SettingLine label={t('theme')}>
          <Segmented<Theme>
            label={t('theme')}
            value={prefs.theme}
            onChange={(theme) => prefs.set({ theme })}
            options={[
              { value: 'system', label: t('themeSystem') },
              { value: 'light', label: t('themeLight') },
              { value: 'dark', label: t('themeDark') },
            ]}
          />
        </SettingLine>
        <SettingLine label={t('autoLock')}>
          <Segmented
            label={t('autoLock')}
            value={prefs.lockMinutes}
            onChange={(lockMinutes) => prefs.set({ lockMinutes })}
            options={[1, 5, 15, 30, 60].map((n) => ({ value: n, label: t('minutes', { n }) }))}
          />
        </SettingLine>
        <SettingLine label={t('clipboardClear')}>
          <Segmented
            label={t('clipboardClear')}
            value={prefs.clipboardSeconds}
            onChange={(clipboardSeconds) => prefs.set({ clipboardSeconds })}
            options={[15, 30, 60, 120, 0].map((n) => ({ value: n, label: n ? t('seconds', { n }) : t('never') }))}
          />
        </SettingLine>
      </Card>

      <Card title={t('folders')}>
        <Folders />
      </Card>

      <Card title={t('sharedLinks')}>
        <SharedLinks />
      </Card>

      <Card title={t('importExport')}>
        <p className="muted">{t('importHint')}</p>
        <div className="row-actions">
          <Button icon={<Upload size={16} />} onClick={() => csvInput.current?.click()}>
            {t('importCsv')}
          </Button>
          <Button icon={<Upload size={16} />} onClick={() => backupInput.current?.click()}>
            {t('restoreBackup')}
          </Button>
        </div>
        <input ref={csvInput} type="file" accept=".csv,text/csv" hidden onChange={(e) => void onCsv(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
        <input ref={backupInput} type="file" accept=".json,application/json" hidden onChange={(e) => void onBackup(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
        <div className="row-actions">
          <Button icon={<Download size={16} />} onClick={() => setModal({ kind: 'backup', mode: 'export' })}>
            {t('exportBackup')}
          </Button>
          <Button
            icon={<Download size={16} />}
            onClick={async () => {
              if (await confirmDialog(t('exportCsvWarn'), t('exportCsv'))) {
                download(`darwish-pass-export-${new Date().toISOString().slice(0, 10)}.csv`, exportCsv(items, folders), 'text/csv;charset=utf-8');
              }
            }}
          >
            {t('exportCsv')}
          </Button>
        </div>
      </Card>

      <WhatsAppCard />
      <FamilyCard />

      <Card title={t('account')}>
        <p dir="ltr" className="account-email">
          {account?.email}
        </p>
        <div className="inline-form">
          <Field label={t('name')} value={name} onChange={(e) => setName(e.target.value)} />
          <Button disabled={name === (account?.name ?? '')} onClick={() => updateName(name).then(() => toast(t('saved')), () => toast(t('err_generic'), 'error'))}>
            {t('save')}
          </Button>
        </div>
        <div className="row-actions">
          <Button onClick={() => setModal({ kind: 'master' })}>{t('changeMaster')}</Button>
          <Button onClick={() => setModal({ kind: 'recovery' })}>{t('newRecovery')}</Button>
        </div>
        <h3>{t('sessions')}</h3>
        <Sessions />
        <div className="row-actions danger-zone">
          <Button icon={<LogOut size={16} />} onClick={() => void logout()}>
            {t('signOut')}
          </Button>
          <Button tone="danger" onClick={() => setModal({ kind: 'delete' })}>
            {t('deleteAccount')}
          </Button>
        </div>
      </Card>

      <p className="muted about">{t('about')}</p>

      {modal?.kind === 'master' && <ChangeMasterModal onClose={close} />}
      {modal?.kind === 'recovery' && <NewRecoveryCode onClose={close} />}
      {modal?.kind === 'delete' && (
        <PasswordPrompt title={t('deleteAccount')} body={t('deleteAccountBody')} action={t('deleteAccount')} danger onClose={close} onSubmit={deleteAccount} />
      )}
      {modal?.kind === 'import' && <ImportModal preview={modal.preview} onClose={close} />}
      {modal?.kind === 'backup' && <BackupModal mode={modal.mode} file={modal.file} onClose={close} />}
    </div>
  );
}
