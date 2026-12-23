import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useT } from '../i18n';
import { MIN_DOTS, addDot, dotAt, isPattern } from '../lib/pattern';
import { IconButton } from './ui';

const DOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
/** Center of a dot in the 300 x 300 drawing. */
const center = (n: string | number) => ({ x: 50 + dotAt(n).col * 100, y: 50 + dotAt(n).row * 100 });

/** The pattern as a drawing: each dot shows its turn, and the first one is filled in. */
export function PatternFigure({ pattern, to, play, label }: { pattern: string; to?: { x: number; y: number } | null; play?: boolean; label?: string }) {
  const points = [...pattern].map(center);
  const line = (to ? [...points, to] : points).map((p) => `${p.x},${p.y}`).join(' ');
  return (
    <svg
      viewBox="0 0 300 300"
      className={`pattern-figure ${play ? 'plays' : ''}`}
      style={{ '--steps': Math.max(1, pattern.length - 1) } as CSSProperties}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {points.length > 0 && <polyline points={line} pathLength={1} className="pattern-line" />}
      {DOTS.map((n) => {
        const turn = pattern.indexOf(String(n));
        const { x, y } = center(n);
        if (turn < 0) return <circle key={n} cx={x} cy={y} r={7} className="pattern-dot" />;
        return (
          <g key={n} className={`pattern-hit ${turn === 0 ? 'first' : ''}`} style={{ '--turn': turn } as CSSProperties}>
            <circle cx={x} cy={y} r={25} />
            <text x={x} y={y} textAnchor="middle" dominantBaseline="central">
              {turn + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Draw a pattern with a finger or the mouse. From the keyboard, each dot is a button. */
export function PatternPad({ value, onChange }: { value: string; onChange: (pattern: string) => void }) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const [short, setShort] = useState(false);
  // Pointer moves come faster than renders, so the drawing in progress is kept here.
  const live = useRef<{ pattern: string; x: number; y: number } | null>(null);

  const place = (e: { clientX: number; clientY: number }, box: DOMRect) => ({ x: ((e.clientX - box.left) / box.width) * 300, y: ((e.clientY - box.top) / box.height) * 300 });
  const reach = (p: { x: number; y: number }) => DOTS.find((n) => Math.hypot(center(n).x - p.x, center(n).y - p.y) <= 34);

  function visit(p: { x: number; y: number }) {
    const d = live.current!;
    // A quick finger skips over dots between two readings: walk the line between them.
    const steps = Math.max(1, Math.ceil(Math.hypot(p.x - d.x, p.y - d.y) / 12));
    for (let i = 1; i <= steps; i++) {
      const dot = reach({ x: d.x + ((p.x - d.x) * i) / steps, y: d.y + ((p.y - d.y) * i) / steps });
      if (dot) d.pattern = addDot(d.pattern, dot);
    }
    Object.assign(d, p);
  }

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || live.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = place(e, e.currentTarget.getBoundingClientRect());
    live.current = { pattern: '', ...p };
    visit(p);
    setShort(false);
    setDraft(live.current.pattern);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!live.current) return;
    const box = e.currentTarget.getBoundingClientRect();
    const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const one of all.length ? all : [e]) visit(place(one, box));
    setDraft(live.current.pattern);
    setTip(live.current.pattern ? { x: live.current.x, y: live.current.y } : null);
  }
  function finish(keep: boolean) {
    const drawn = live.current?.pattern ?? '';
    live.current = null;
    setTip(null);
    setDraft(null);
    if (!keep || !drawn) return;
    if (drawn.length < MIN_DOTS) setShort(true);
    else onChange(drawn);
  }
  function press(dot: number) {
    const next = addDot(draft ?? '', dot);
    setDraft(next);
    setShort(next.length < MIN_DOTS);
    if (next.length >= MIN_DOTS) onChange(next);
  }

  const shown = draft ?? value;
  return (
    <div className="field pattern-field" role="group" aria-label={t('pattern')}>
      <span className="field-label">{t('pattern')}</span>
      <div className="pattern-pad" dir="ltr" onPointerDown={down} onPointerMove={move} onPointerUp={() => finish(true)} onPointerCancel={() => finish(false)}>
        <PatternFigure pattern={shown} to={tip} />
        {DOTS.map((n) => (
          // detail 0: pressed from the keyboard or a screen reader. Fingers and mice draw instead.
          <button type="button" key={n} aria-label={t('patternDot', { n })} aria-pressed={shown.includes(String(n))} onClick={(e) => e.detail === 0 && press(n)} />
        ))}
      </div>
      <div className="pattern-foot">
        <p className={short ? 'field-error' : 'field-hint'} aria-live="polite">
          {short ? t('patternShort') : shown ? t('patternCheck') : t('patternHint')}
        </p>
        {shown && (
          <button
            type="button"
            className="link"
            onClick={() => {
              setDraft(null);
              setShort(false);
              onChange('');
            }}
          >
            {t('patternClear')}
          </button>
        )}
      </div>
    </div>
  );
}

/** A saved pattern in the entry details: hidden until asked for, then drawn step by step. */
export function PatternRow({ value, locked }: { value: string | undefined; locked?: boolean }) {
  const t = useT();
  const [shown, setShown] = useState(false);
  if (!isPattern(value)) return null;
  const open = shown && !locked;
  return (
    <div className="detail-row pattern-row">
      <div className="detail-main">
        <span className="detail-label">{t('pattern')}</span>
        {open ? (
          <>
            <PatternFigure pattern={value} play label={t('patternSpoken', { dots: [...value].join(', ') })} />
            <span className="muted pattern-read">{t('patternRead')}</span>
          </>
        ) : (
          <span className="detail-value mono" dir="ltr">
            <span className="masked">{'•'.repeat(9)}</span>
          </span>
        )}
      </div>
      {!locked && (
        <div className="detail-actions">
          <IconButton label={open ? t('hide') : t('show')} onClick={() => setShown(!shown)}>
            {open ? <EyeOff size={17} /> : <Eye size={17} />}
          </IconButton>
        </div>
      )}
    </div>
  );
}
