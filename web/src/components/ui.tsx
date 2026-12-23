import { useEffect, useId, useRef, type ReactNode, type InputHTMLAttributes, type ButtonHTMLAttributes } from 'react';
import { create } from 'zustand';
import { X } from 'lucide-react';
import { useT } from '../i18n';

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'primary' | 'plain' | 'danger' | 'ghost';
  icon?: ReactNode;
  busy?: boolean;
};

export function Button({ tone = 'plain', icon, busy, children, className = '', ...rest }: BtnProps) {
  return (
    <button type="button" className={`btn btn-${tone} ${className}`} disabled={busy || rest.disabled} {...rest}>
      {busy ? <span className="spinner" aria-hidden /> : icon}
      {children && <span>{children}</span>}
    </button>
  );
}

export function IconButton({ label, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      {children}
    </button>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: ReactNode;
  mono?: boolean;
  trailing?: ReactNode;
  error?: string | null;
};

export function Field({ label, hint, mono, trailing, error, className = '', ...rest }: FieldProps) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      <div className={`input-wrap ${error ? 'has-error' : ''}`}>
        <input id={id} className={mono ? 'mono' : ''} spellCheck={false} autoCapitalize="off" {...rest} />
        {trailing && <div className="input-trailing">{trailing}</div>}
      </div>
      {error ? <p className="field-error">{error}</p> : hint ? <p className="field-hint">{hint}</p> : null}
    </div>
  );
}

export function TextArea({ label, value, onChange, rows = 4, mono }: { label: string; value: string; onChange: (v: string) => void; rows?: number; mono?: boolean }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-wrap">
        <textarea id={id} rows={rows} value={value} className={mono ? 'mono' : ''} onChange={(e) => onChange(e.target.value)} />
      </div>
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden />
      <span className="toggle-label">{label}</span>
    </label>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          type="button"
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-wrap">
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  // The latest onClose, without re-running the effect below: parents often pass a new function on
  // every render, and re-running it moved the cursor back to the first field after each key.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', onKey);
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input, textarea, select, button:not(.modal-close)')?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, []); // once, when the dialog opens
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header className="modal-head">
          <h2>{title}</h2>
          <IconButton label={t('close')} className="modal-close" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

/** A recovery or family code. In two joined lines, not loose groups: in an Arabic page those could be read, and typed, from the right. */
export function CodeBlock({ code }: { code: string }) {
  const half = code.length / 2 + 0.5;
  return (
    <div className="recovery-code mono" dir="ltr">
      <span>{code.slice(0, half)}</span>
      <span>{code.slice(half)}</span>
    </div>
  );
}

/** Deterministic tag colour so the same location/client always looks the same. */
export function tagHue(text: string): number {
  let h = 0;
  for (const ch of text.trim().toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return h % 6;
}

/** The key tag: the label that tells look-alike credentials apart. */
export function KeyTag({ text, size = 'sm' }: { text?: string; size?: 'sm' | 'lg' }) {
  if (!text?.trim()) return null;
  return (
    <span className={`keytag keytag-${size} tag-c${tagHue(text)}`}>
      <span className="keytag-hole" aria-hidden />
      <span className="keytag-text">{text.trim()}</span>
    </span>
  );
}

export function Banner({ tone = 'info', icon, title, children }: { tone?: 'info' | 'warn' | 'danger'; icon?: ReactNode; title?: ReactNode; children?: ReactNode }) {
  return (
    <div className={`banner banner-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      {icon && <span className="banner-icon">{icon}</span>}
      <div>
        {title && <strong className="banner-title">{title}</strong>}
        {children && <div className="banner-body">{children}</div>}
      </div>
    </div>
  );
}

// ---------- promise-based confirm dialog ----------

interface ConfirmState {
  open: { text: string; action: string; resolve: (v: boolean) => void } | null;
}
const useConfirm = create<ConfirmState>(() => ({ open: null }));

export function confirmDialog(text: string, action: string): Promise<boolean> {
  return new Promise((resolve) => useConfirm.setState({ open: { text, action, resolve } }));
}

export function ConfirmHost() {
  const t = useT();
  const open = useConfirm((s) => s.open);
  if (!open) return null;
  const finish = (v: boolean) => {
    open.resolve(v);
    useConfirm.setState({ open: null });
  };
  return (
    <Modal
      title={t('confirm')}
      onClose={() => finish(false)}
      footer={
        <>
          <Button onClick={() => finish(false)}>{t('cancel')}</Button>
          <Button tone="danger" onClick={() => finish(true)}>
            {open.action}
          </Button>
        </>
      }
    >
      <p className="confirm-text">{open.text}</p>
    </Modal>
  );
}
