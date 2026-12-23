import { useMemo, useState } from 'react';
import { Eye, EyeOff, Info, Plus, Trash2, WandSparkles } from 'lucide-react';
import { useT, type TKey } from '../i18n';
import { useUi } from '../state/ui';
import { AppError, saveItem, useVault } from '../state/vault';
import { findSameAccount } from '../lib/vault-logic';
import { displayHost, placeName } from '../lib/url';
import type { CustomField, ItemData, ItemType } from '../types';
import { Banner, Button, Field, IconButton, KeyTag, Modal, Select, TextArea, Toggle } from '../components/ui';
import { StrengthMeter } from '../components/secret';
import { GeneratorPanel } from '../components/GeneratorPanel';
import { PatternPad } from '../components/PatternPad';

function blank(type: ItemType, folderId: string | null): ItemData {
  const now = Date.now();
  return {
    type,
    title: '',
    label: '',
    username: '',
    password: '',
    urls: [''],
    folderId,
    createdAt: now,
    updatedAt: now,
    protocol: type === 'device' ? 'http' : undefined,
    // What opens somebody's phone shouldn't be one click away on an unlocked computer.
    reprompt: type === 'phone' || undefined,
  };
}

/** `plain`: something the user already has (a phone's PIN), so nothing to generate or to judge. */
function PasswordInput({ label, value, onChange, personal = [], plain }: { label: string; value: string; onChange: (v: string) => void; personal?: string[]; plain?: boolean }) {
  const t = useT();
  const [shown, setShown] = useState(false);
  const [gen, setGen] = useState(false);
  return (
    <div className="pw-input">
      <Field
        label={label}
        type={shown ? 'text' : 'password'}
        autoComplete="new-password"
        mono
        dir="ltr"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        trailing={
          <>
            <IconButton label={shown ? t('hide') : t('show')} onClick={() => setShown(!shown)}>
              {shown ? <EyeOff size={17} /> : <Eye size={17} />}
            </IconButton>
            {!plain && (
              <IconButton label={t('generate')} className={gen ? 'on' : ''} onClick={() => setGen(!gen)}>
                <WandSparkles size={17} />
              </IconButton>
            )}
          </>
        }
      />
      {!plain && <StrengthMeter password={value} personal={personal} />}
      {gen && (
        <div className="inline-generator">
          <GeneratorPanel
            compact
            onUse={(v) => {
              onChange(v);
              setShown(true);
              setGen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

export function ItemEditor() {
  const t = useT();
  const { editor, openEditor, select, toast } = useUi();
  const items = useVault((s) => s.items);
  const folders = useVault((s) => s.folders);
  const filter = useUi((s) => s.filter);
  const existing = editor?.id ? items.find((i) => i.id === editor.id) : undefined;
  const [d, setD] = useState<ItemData>(() =>
    existing ? { ...existing.data, urls: existing.data.urls?.length ? existing.data.urls : [''] } : blank(editor!.type, filter.kind === 'folder' ? filter.folderId : null),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(null);
  const up = (patch: Partial<ItemData>) => setD((x) => ({ ...x, ...patch }));

  const same = useMemo(() => findSameAccount(items, { ...d, urls: (d.urls ?? []).filter(Boolean) }, existing?.id), [items, d, existing?.id]);
  const personal = useMemo(() => [d.username ?? '', d.title, displayHost(d.urls?.[0])].filter(Boolean), [d.username, d.title, d.urls]);

  if (!editor) return null;
  const close = () => openEditor(null);

  async function save() {
    const urls = (d.urls ?? []).map((u) => u.trim()).filter(Boolean);
    const title =
      d.title.trim() ||
      (d.type === 'login' ? displayHost(urls[0]) : d.type === 'device' ? (d.host ?? '').trim() : d.type === 'wifi' ? (d.ssid ?? '').trim() : '');
    if (!title) return setError('err_titleRequired');
    if (d.type === 'phone' && !d.password && !d.pattern) return setError('err_lockRequired');
    const clean: ItemData = {
      ...d,
      title,
      createdAt: existing ? existing.data.createdAt : Date.now(),
      label: d.label?.trim() || undefined,
      username: d.username?.trim() || undefined,
      pattern: d.pattern || undefined,
      urls: d.type === 'login' ? urls : undefined,
      fields: (d.fields ?? []).filter((f) => f.name.trim() || f.value),
    };
    setBusy(true);
    setError(null);
    try {
      const saved = await saveItem(existing?.id ?? null, clean);
      toast(t('saved'));
      close();
      select(saved.id);
    } catch (e) {
      setError(`err_${e instanceof AppError ? e.code : 'generic'}` as TKey);
    } finally {
      setBusy(false);
    }
  }

  const setField = (i: number, patch: Partial<CustomField>) => up({ fields: (d.fields ?? []).map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const hasCredentials = d.type === 'login' || d.type === 'device';

  return (
    <Modal
      wide
      title={existing ? `${t('edit')}: ${existing.data.title}` : `${t('newEntry')}: ${t(`one_${d.type}` as const)}`}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>{t('cancel')}</Button>
          <Button tone="primary" busy={busy} onClick={save}>
            {t('save')}
          </Button>
        </>
      }
    >
      <form
        className="editor"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid-2">
          <Field label={t('title')} placeholder={d.type === 'phone' ? 'Samsung A54' : undefined} value={d.title} onChange={(e) => up({ title: e.target.value })} dir="auto" />
          <Field label={t(d.type === 'phone' ? 'phoneOwner' : 'label')} value={d.label ?? ''} onChange={(e) => up({ label: e.target.value })} dir="auto" hint={t(d.type === 'phone' ? 'phoneOwnerHint' : 'labelHint')} trailing={d.label ? <KeyTag text={d.label} /> : undefined} />
        </div>

        {d.type === 'device' && (
          <div className="grid-3">
            <Field label={t('host')} mono dir="ltr" placeholder="192.168.1.1" value={d.host ?? ''} onChange={(e) => up({ host: e.target.value })} />
            <Field label={t('port')} mono dir="ltr" inputMode="numeric" placeholder="80" value={d.port ?? ''} onChange={(e) => up({ port: e.target.value.replace(/\D/g, '') })} />
            <Select
              label={t('protocol')}
              value={d.protocol ?? 'http'}
              onChange={(protocol) => up({ protocol })}
              options={['http', 'https', 'ssh', 'telnet', 'winbox', 'rdp', 'vnc', 'other'].map((p) => ({ value: p, label: p.toUpperCase() }))}
            />
          </div>
        )}
        {d.type === 'wifi' && (
          <div className="grid-2">
            <Field label={t('ssid')} dir="auto" value={d.ssid ?? ''} onChange={(e) => up({ ssid: e.target.value })} />
            <Select
              label={t('wifiSecurity')}
              value={d.security ?? 'WPA2'}
              onChange={(security) => up({ security })}
              options={['WPA3', 'WPA2', 'WPA', 'WEP', 'Open'].map((p) => ({ value: p, label: p }))}
            />
          </div>
        )}

        {(hasCredentials || d.type === 'wifi') && (
          <div className="grid-2">
            {hasCredentials && <Field label={t('username')} mono dir="ltr" autoComplete="off" value={d.username ?? ''} onChange={(e) => up({ username: e.target.value })} />}
            <PasswordInput label={t('password')} value={d.password ?? ''} onChange={(password) => up({ password })} personal={personal} />
          </div>
        )}

        {d.type === 'phone' && (
          <div className="grid-2 phone-lock">
            <PasswordInput plain label={t('phonePin')} value={d.password ?? ''} onChange={(password) => up({ password })} />
            <PatternPad value={d.pattern ?? ''} onChange={(pattern) => up({ pattern })} />
          </div>
        )}

        {d.type === 'login' && (
          <div className="urls">
            {(d.urls ?? ['']).map((u, i) => (
              <Field
                key={i}
                label={t('website')}
                mono
                dir="ltr"
                placeholder="https://example.com"
                value={u}
                onChange={(e) => up({ urls: (d.urls ?? []).map((x, j) => (j === i ? e.target.value : x)) })}
                trailing={
                  (d.urls?.length ?? 0) > 1 ? (
                    <IconButton label={t('remove')} onClick={() => up({ urls: (d.urls ?? []).filter((_, j) => j !== i) })}>
                      <Trash2 size={16} />
                    </IconButton>
                  ) : undefined
                }
              />
            ))}
            <button type="button" className="link" onClick={() => up({ urls: [...(d.urls ?? []), ''] })}>
              <Plus size={15} /> {t('addUrl')}
            </button>
          </div>
        )}

        {d.type !== 'login' && (d.autofillLinks?.length ?? 0) > 0 && (
          <div className="urls">
            {(d.autofillLinks ?? []).map((u, i) => (
              <Field
                key={u}
                label={t('alsoFillsIn')}
                mono
                dir="ltr"
                readOnly
                value={placeName(u)}
                trailing={
                  <IconButton label={t('remove')} onClick={() => up({ autofillLinks: (d.autofillLinks ?? []).filter((_, j) => j !== i) })}>
                    <Trash2 size={16} />
                  </IconButton>
                }
              />
            ))}
          </div>
        )}

        {same.length > 0 && (
          <Banner tone="info" icon={<Info size={18} />} title={t('sameAccountTitle', { n: same.length, user: d.username || '—' })}>
            <p>{t('sameAccountBody')}</p>
            <ul className="same-list">
              {same.map((s) => (
                <li key={s.id}>
                  <span>{s.data.title}</span>
                  {s.data.label ? <KeyTag text={s.data.label} /> : <span className="muted">—</span>}
                </li>
              ))}
            </ul>
            {!d.label?.trim() && <p className="banner-strong">{t('sameAccountAddLabel')}</p>}
          </Banner>
        )}

        {d.type === 'device' && (
          <div className="grid-2">
            <Field label={t('model')} dir="auto" value={d.model ?? ''} onChange={(e) => up({ model: e.target.value })} />
            <Field label={t('mac')} mono dir="ltr" value={d.mac ?? ''} onChange={(e) => up({ mac: e.target.value })} />
          </div>
        )}

        {d.type === 'card' && (
          <>
            <div className="grid-2">
              <Field label={t('cardholder')} value={d.cardholder ?? ''} onChange={(e) => up({ cardholder: e.target.value })} />
              <Field label={t('cardNumber')} mono dir="ltr" inputMode="numeric" autoComplete="off" value={d.cardNumber ?? ''} onChange={(e) => up({ cardNumber: e.target.value })} />
            </div>
            <div className="grid-3">
              <Field label={t('expiry')} mono dir="ltr" placeholder="MM/YY" value={d.expiry ?? ''} onChange={(e) => up({ expiry: e.target.value })} />
              <Field label={t('cvv')} mono dir="ltr" type="password" autoComplete="off" value={d.cvv ?? ''} onChange={(e) => up({ cvv: e.target.value })} />
              <Field label={t('pin')} mono dir="ltr" type="password" autoComplete="off" value={d.pin ?? ''} onChange={(e) => up({ pin: e.target.value })} />
            </div>
          </>
        )}

        {hasCredentials && (
          <Field label={t('totp')} mono dir="ltr" autoComplete="off" value={d.totp ?? ''} onChange={(e) => up({ totp: e.target.value })} hint={t('totpHint')} />
        )}

        <TextArea label={t('notes')} value={d.notes ?? ''} onChange={(notes) => up({ notes })} rows={d.type === 'note' ? 10 : 3} />

        <fieldset className="custom-fields">
          <legend>{t('customFields')}</legend>
          {(d.fields ?? []).map((f, i) => (
            <div className="custom-field" key={i}>
              <Field label={t('fieldName')} value={f.name} onChange={(e) => setField(i, { name: e.target.value })} />
              <Field label={t('fieldValue')} type={f.hidden ? 'password' : 'text'} value={f.value} onChange={(e) => setField(i, { value: e.target.value })} dir="auto" />
              <Toggle label={t('hideValue')} checked={f.hidden} onChange={(hidden) => setField(i, { hidden })} />
              <IconButton label={t('remove')} onClick={() => up({ fields: (d.fields ?? []).filter((_, j) => j !== i) })}>
                <Trash2 size={16} />
              </IconButton>
            </div>
          ))}
          <button type="button" className="link" onClick={() => up({ fields: [...(d.fields ?? []), { name: '', value: '', hidden: false }] })}>
            <Plus size={15} /> {t('addField')}
          </button>
        </fieldset>

        <div className="grid-2 editor-foot">
          <Select
            label={t('folder')}
            value={d.folderId ?? ''}
            onChange={(v) => up({ folderId: v || null })}
            options={[{ value: '', label: t('noFolder') }, ...folders.map((f) => ({ value: f.id, label: f.data.name }))]}
          />
          <Toggle label={t('favorite')} checked={!!d.favorite} onChange={(favorite) => up({ favorite })} />
        </div>

        <div className="grid-2 editor-foot">
          {d.type !== 'card' && d.type !== 'note' && d.type !== 'phone' ? (
            <Select
              label={t('changeEvery')}
              value={String(d.changeEvery ?? 0)}
              onChange={(v) => up({ changeEvery: Number(v) || undefined })}
              options={[0, 30, 90, 180, 365].map((n) => ({ value: String(n), label: n ? t('every_n', { n }) : t('every_0') }))}
            />
          ) : (
            <span />
          )}
          <Toggle label={t('repromptLabel')} checked={!!d.reprompt} onChange={(reprompt) => up({ reprompt: reprompt || undefined })} />
        </div>

        {error && <Banner tone="danger">{t(error)}</Banner>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
