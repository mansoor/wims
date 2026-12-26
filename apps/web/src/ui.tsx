import { ICONS, iconFor, t, type AppError, type IconName, type Point, type Status } from '@wims/core';
import type { UseQueryResult } from '@tanstack/react-query';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Link } from 'react-router';
import { photoUrl, useOnline, type Action } from './api';

const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ');

export const Icon = ({ name, size = 22 }: { name: IconName; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className="icon" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);
export type Kind = 'primary' | 'outline' | 'quiet' | 'danger' | 'highlight' | 'text';
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind; busy?: boolean; saves?: boolean; icon?: IconName };
/** `saves` turns the button off while the server can't be reached. */
export function Button({ kind = 'outline', busy, saves, icon, className, children, disabled, ...rest }: ButtonProps) {
  const online = useOnline();
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy || (saves && !online)}
      aria-busy={busy || undefined}
      className={cx('btn', kind, className)}
    >
      {icon && <Icon name={icon} size={20} />}
      {children}
    </button>
  );
}
export const LinkButton = ({
  to,
  kind = 'outline',
  children,
  className,
}: {
  to: string;
  kind?: Kind;
  children: ReactNode;
  className?: string;
}) => (
  <Link to={to} className={cx('btn', kind, className)}>
    {children}
  </Link>
);

// --- Forms ---
type FieldShell = { label: string; hint?: ReactNode; error?: string | null; className?: string };
function Shell({ label, hint, error, className, id, children }: FieldShell & { id: string; children: ReactNode }) {
  return (
    <div className={cx('field', className)}>
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? (
        <p id={`${id}-note`} className="field-error" role="alert">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-note`} className="hint">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
const described = (id: string, p: FieldShell) => ({
  id,
  'aria-describedby': p.hint || p.error ? `${id}-note` : undefined,
  'aria-invalid': p.error ? true : undefined,
});
export function Field({ label, hint, error, className, ...rest }: FieldShell & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const shell = { label, hint, error, className };
  return (
    <Shell {...shell} id={id}>
      <input {...described(id, shell)} {...rest} />
    </Shell>
  );
}
export function TextArea({ label, hint, error, className, ...rest }: FieldShell & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  const shell = { label, hint, error, className };
  return (
    <Shell {...shell} id={id}>
      <textarea rows={3} {...described(id, shell)} {...rest} />
    </Shell>
  );
}
export function Select({ label, hint, error, className, children, ...rest }: FieldShell & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  const shell = { label, hint, error, className };
  return (
    <Shell {...shell} id={id}>
      <select {...described(id, shell)} {...rest}>
        {children}
      </select>
    </Shell>
  );
}
export const Check = ({ label, hint, ...rest }: { label: ReactNode; hint?: string } & InputHTMLAttributes<HTMLInputElement>) => (
  <label className="check">
    <input type="checkbox" {...rest} />
    <span>
      {label}
      {hint && <span className="hint">{hint}</span>}
    </span>
  </label>
);
export function Choice<V extends string>(p: {
  label: string;
  value: V;
  options: { value: V; label: string; hint?: string }[];
  onChange: (v: V) => void;
  big?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className={cx('choice', p.big && 'big')}>
      <legend>{p.label}</legend>
      <div>
        {p.options.map((o) => (
          <label key={o.value} className={cx(o.value === p.value && 'on')}>
            <input type="radio" name={name} checked={o.value === p.value} onChange={() => p.onChange(o.value)} />
            <span>{o.label}</span>
            {o.hint && <small>{o.hint}</small>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
export function Tabs<V extends string>(p: { label: string; value: V; options: { value: V; label: string }[]; onChange: (v: V) => void }) {
  return (
    <div className="tabs" role="group" aria-label={p.label}>
      {p.options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === p.value} onClick={() => p.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
export const Stepper = ({
  label,
  value,
  onChange,
  min = 1,
  max = 100_000,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
}) => (
  <div className="stepper" role="group" aria-label={label}>
    <span>{label}</span>
    <button type="button" aria-label={t('One less')} disabled={value <= min} onClick={() => onChange(value - 1)}>
      <Icon name="minus" />
    </button>
    <output>{value}</output>
    <button type="button" aria-label={t('One more')} disabled={value >= max} onClick={() => onChange(value + 1)}>
      <Icon name="plus" />
    </button>
  </div>
);
/** A form whose main button also works with Enter. */
export const Form = ({ onSubmit, children, className }: { onSubmit: () => void; children: ReactNode; className?: string }) => (
  <form
    className={cx('form', className)}
    noValidate
    onSubmit={(e) => {
      e.preventDefault();
      e.stopPropagation();
      onSubmit();
    }}
  >
    {children}
  </form>
);
/** Text values of a form, with ready-made props for each field. */
export function useForm<T extends Record<string, string>>(start: T) {
  const [values, setValues] = useState(start);
  const set = (more: Partial<T>) => setValues((v) => ({ ...v, ...more }));
  const bind = (key: keyof T) => ({
    value: values[key],
    onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value } as Partial<T>),
  });
  /** Fills in only what still has its starting value. */
  const fill = (more: Partial<T>, blank: T) =>
    setValues((v) => ({ ...v, ...Object.fromEntries(Object.entries(more).filter(([k]) => v[k] === blank[k])) }));
  return { values, set, bind, fill };
}

// --- States ---
export const ErrorNote = ({ error, retry }: { error: { message: string } | null | undefined; retry?: () => void }) =>
  error ? (
    <div className="note error" role="alert">
      <Icon name="alert" />
      <p>{error.message}</p>
      {retry && <Button onClick={retry}>{t('Try again')}</Button>}
    </div>
  ) : null;
export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div className="empty">
    <p>{children}</p>
    {action}
  </div>
);
export function Loading() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShow(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p className="muted" role="status">
      {show ? t('Loading…') : ''}
    </p>
  );
}
export function Load<T>({ q, children }: { q: UseQueryResult<T, AppError>; children: (data: T) => ReactNode }) {
  if (q.data !== undefined) return children(q.data);
  return q.error ? <ErrorNote error={q.error} retry={() => void q.refetch()} /> : <Loading />;
}
/** Shows an action's error, or the question it needs answered. */
export const Outcome = ({ act, yes }: { act: Action; yes?: string }) =>
  act.ask ? (
    <div className="note error" role="alert">
      <Icon name="alert" />
      <p>{act.ask.message}</p>
      <Button saves busy={act.busy} onClick={act.ask.yes}>
        {yes ?? t('Yes, go on')}
      </Button>
    </div>
  ) : (
    <ErrorNote error={act.error} />
  );

// --- Dialogs and short messages ---
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close(); // Gives the focus back to where it was.
  }, []);
  return (
    <dialog
      ref={ref}
      className={cx(wide && 'wide')}
      aria-labelledby={id}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="dialog">
        <header>
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon-btn" aria-label={t('Close')} onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
type Message = { text: string; undo?: () => void; id: number };
let message: Message | null = null;
const listeners = new Set<() => void>();
const show = (m: Message | null) => {
  message = m;
  for (const l of listeners) l();
};
export function toast(text: string, undo?: () => void) {
  const id = Date.now();
  show({ text, undo, id });
  setTimeout(() => message?.id === id && show(null), undo ? 12_000 : 5000);
}
export function Toasts() {
  const m = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => message,
  );
  return (
    <div className="toasts" role="status">
      {m && (
        <div className="toast">
          {m.text}
          {m.undo && (
            <button
              type="button"
              onClick={() => {
                m.undo!();
                show(null);
              }}
            >
              {t('Undo')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
export function useNarrow() {
  const query = useRef(window.matchMedia('(max-width: 799px)'));
  return useSyncExternalStore(
    (l) => (query.current.addEventListener('change', l), () => query.current.removeEventListener('change', l)),
    () => query.current.matches,
  );
}

// --- Pieces of lists ---
export const Code = ({ children }: { children: string }) => (children ? <span className="code">{children}</span> : null);
export const StatusText = ({ status }: { status: Status }) => <span className={`status tone-${status.tone}`}>{status.text}</span>;
export const Dot = ({ color }: { color: string }) => <span className="dot" style={{ background: color }} aria-hidden="true" />;
/** A photo's address. One that hasn't arrived is asked for again, because phones may send it later. */
function usePhoto(id: string, size: 'small' | 'large' | 'full') {
  const [state, setState] = useState({ id, tries: 0, broken: false });
  const now = state.id === id ? state : { id, tries: 0, broken: false };
  useEffect(() => {
    if (!state.broken || state.id !== id) return;
    const timer = setTimeout(() => setState({ id, tries: state.tries + 1, broken: false }), state.tries < 5 ? 1200 : 30_000);
    return () => clearTimeout(timer);
  }, [state, id]);
  return {
    src: photoUrl(id, size) + (now.tries ? `?try=${now.tries}` : ''),
    broken: now.broken,
    onError: () => setState({ id, tries: now.tries, broken: true }),
  };
}
/** The photo, or a drawing when there is none. */
export function Tile({ photoId, name, category, icon }: { photoId?: string | null; name: string; category?: string; icon?: IconName }) {
  const { src, broken, onError } = usePhoto(photoId ?? '', 'small');
  return (
    <span className="tile" aria-hidden="true">
      {photoId && !broken ? (
        <img src={src} alt="" loading="lazy" onError={onError} />
      ) : (
        <Icon name={icon ?? iconFor(name, category)} size={26} />
      )}
    </span>
  );
}

// --- Pictures with outlines ---
export type Mark = { id: string; points: Point[]; n?: number; label?: string; faint?: boolean; selected?: boolean };
/** A photo fitted into its frame, with outlines on top. Outlines are buttons when they can be chosen. */
export function Outlined(p: {
  photoId: string;
  alt: string;
  marks?: Mark[];
  onPick?: (id: string) => void;
  size?: 'large' | 'full';
  free?: boolean;
  children?: ReactNode;
}) {
  const [ratio, setRatio] = useState(4 / 3);
  const { src, broken: failed, onError } = usePhoto(p.photoId, p.size ?? 'large');
  return (
    <div className={cx('stage', p.free && 'free')} style={p.free ? { aspectRatio: ratio } : undefined}>
      {failed ? (
        <p className="stage-note">{t('The photo hasn’t arrived yet.')}</p>
      ) : (
        <div className="fit" style={{ aspectRatio: ratio, width: `min(100cqw, ${100 * ratio}cqh)` }}>
          <img
            src={src}
            alt={p.alt}
            draggable={false}
            onLoad={(e) => setRatio(e.currentTarget.naturalWidth / (e.currentTarget.naturalHeight || 1) || 4 / 3)}
            onError={onError}
          />
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            {p.marks?.map((m) => {
              const pts = m.points.map((q) => q.join(',')).join(' ');
              return (
                <g key={m.id} className={cx('mark', m.faint && 'faint', m.selected && 'selected')}>
                  <polygon className="edge" points={pts} />
                  <polygon className="line" points={pts} />
                </g>
              );
            })}
          </svg>
          {p.marks?.map((m) => {
            const xs = m.points.map((q) => q[0]);
            const ys = m.points.map((q) => q[1]);
            const [x, y] = [Math.min(...xs), Math.min(...ys)];
            const spot = {
              left: `${x * 100}%`,
              top: `${y * 100}%`,
              width: `${(Math.max(...xs) - x) * 100}%`,
              height: `${(Math.max(...ys) - y) * 100}%`,
            };
            const badge = m.n !== undefined && <span className={cx('badge', m.faint && 'faint')}>{m.n}</span>;
            return p.onPick ? (
              <button key={m.id} type="button" className="spot" style={spot} aria-label={m.label} onClick={() => p.onPick!(m.id)}>
                {badge}
              </button>
            ) : (
              <span key={m.id} className="spot" style={spot} aria-hidden="true">
                {badge}
              </span>
            );
          })}
          {p.children}
        </div>
      )}
    </div>
  );
}
/** Buttons for taking or choosing pictures. On a phone browser the first one opens the camera. */
export function PhotoInput({
  label,
  many,
  camera,
  kind = 'outline',
  onFiles,
  busy,
}: {
  label: string;
  many?: boolean;
  camera?: boolean;
  kind?: Kind;
  busy?: boolean;
  onFiles: (files: File[]) => void;
}) {
  const online = useOnline();
  return (
    <label className={cx('btn', kind, 'file', (busy || !online) && 'off')}>
      <Icon name="camera" size={20} />
      {busy ? t('Sending…') : label}
      <input
        type="file"
        accept="image/*,.heic,.heif"
        multiple={many}
        disabled={busy || !online}
        {...(camera ? { capture: 'environment' as const } : {})}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}
