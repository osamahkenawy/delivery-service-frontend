/*
 * Dashboard 2.0 overlays: Feedback/Toast, Overlay/Modal (Dialog), Popover and
 * Form/Checkbox. Portaled to <body>, which carries the .v2-app tokens.
 * Feedback contract (SPEC §4.3): every action ends in a toast or an inline
 * message; toasts sit bottom-centre of the page area, 360 wide, and stay 6 s
 * (8 s with an action), paused while hovered or focused.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleCheck, CircleAlert, Info, X, Check, Minus } from 'lucide-react';

/* ── Toast ─────────────────────────────────────────────── */
const ToastCtx = createContext({ showToast: () => {} });
let toastSeq = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const remove = useCallback((id) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);
  const arm = useCallback((t) => {
    clearTimeout(timers.current.get(t.id));
    timers.current.set(t.id, setTimeout(() => remove(t.id), t.action ? 8000 : 6000));
  }, [remove]);

  /** showToast({ tone: 'success'|'error'|'info', title, message, action: { label, onClick } }) */
  const showToast = useCallback((toast) => {
    const t = { id: ++toastSeq, tone: 'success', ...(typeof toast === 'string' ? { title: toast } : toast) };
    setToasts((list) => [...list.slice(-2), t]);
    arm(t);
    return t.id;
  }, [arm]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastCtx.Provider value={value}>
      {children}
      {createPortal(
        <div className="v2-portal v2-toasts" aria-live="polite">
          {toasts.map((t) => {
            const Icon = t.tone === 'error' ? CircleAlert : t.tone === 'info' ? Info : CircleCheck;
            return (
              <div key={t.id} className={`v2-toast is-${t.tone}`} role={t.tone === 'error' ? 'alert' : 'status'}
                onMouseEnter={() => clearTimeout(timers.current.get(t.id))} onMouseLeave={() => arm(t)}
                onFocus={() => clearTimeout(timers.current.get(t.id))} onBlur={() => arm(t)}>
                <Icon className="v2-toast__icon" aria-hidden="true" strokeWidth={2} />
                <div className="v2-toast__text">
                  <p className="v2-toast__title">{t.title}</p>
                  {t.message && <p className="v2-toast__message">{t.message}</p>}
                </div>
                {t.action && (
                  <button type="button" className="v2-toast__action" onClick={() => { t.action.onClick(); remove(t.id); }}>
                    {t.action.label}
                  </button>
                )}
                <button type="button" className="v2-toast__close" aria-label="Dismiss" onClick={() => remove(t.id)}>
                  <X aria-hidden="true" strokeWidth={2} />
                </button>
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}

/* ── Dialog (Overlay/Modal) ───────────────────────────── */
export function Dialog({ open, title, description, onClose, children, footer, size = 'm', labelledBy }) {
  const panelRef = useRef(null);
  const titleId = useRef(`v2-dialog-${Math.random().toString(36).slice(2)}`).current;
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(() => {
      const first = panelRef.current?.querySelector('input, select, textarea, button:not(.v2-dialog__close)');
      (first || panelRef.current)?.focus();
    });
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="v2-portal v2-dialog-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div ref={panelRef} className={`v2-dialog v2-dialog--${size}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy || titleId} tabIndex={-1}>
        <div className="v2-dialog__header">
          <div className="v2-dialog__titles">
            <h2 id={titleId} className="v2-dialog__title">{title}</h2>
            {description && <p className="v2-dialog__description">{description}</p>}
          </div>
          <button type="button" className="v2-iconbtn v2-iconbtn--s v2-iconbtn--muted v2-dialog__close" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" strokeWidth={2} />
          </button>
        </div>
        <div className="v2-dialog__body">{children}</div>
        {footer && <div className="v2-dialog__footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ── Popover (anchored, portaled; closes on outside click / Esc / scroll) ── */
export function Popover({ open, anchorRef, onClose, children, align = 'start', width, role = 'dialog', label }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!open || !anchorRef?.current) return;
    const place = () => {
      const r = anchorRef.current.getBoundingClientRect();
      const rtl = document.documentElement.dir === 'rtl';
      const w = width || ref.current?.offsetWidth || 240;
      const endAligned = (align === 'end') !== rtl;
      let left = endAligned ? r.right - w : r.left;
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      let top = r.bottom + 4;
      const h = ref.current?.offsetHeight || 0;
      if (top + h > window.innerHeight - 8 && r.top - h - 4 > 8) top = r.top - h - 4;
      setPos({ top, left });
    };
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', place); };
  }, [open, anchorRef, align, width]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current?.contains(e.target) || anchorRef?.current?.contains(e.target)) return;
      onClose?.();
    };
    const onKey = (e) => { if (e.key === 'Escape') { onClose?.(); anchorRef?.current?.focus?.(); } };
    const onScroll = (e) => { if (!ref.current?.contains(e.target)) onClose?.(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, onClose, anchorRef]);
  if (!open) return null;
  return createPortal(
    <div ref={ref} className="v2-portal v2-popover" role={role} aria-label={label}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width }}>
      {children}
    </div>,
    document.body,
  );
}

/* ── Form/Checkbox ─────────────────────────────────────── */
export function Checkbox({ checked, indeterminate, onChange, label, hideLabel, disabled, onClick }) {
  return (
    <label className={`v2-checkbox${disabled ? ' is-disabled' : ''}`} onClick={onClick}>
      <input type="checkbox" checked={!!checked} disabled={disabled}
        aria-checked={indeterminate ? 'mixed' : !!checked}
        ref={(el) => { if (el) el.indeterminate = !!indeterminate; }}
        onChange={(e) => onChange?.(e.target.checked)} />
      <span className="v2-checkbox__box" aria-hidden="true">
        {indeterminate ? <Minus strokeWidth={3} /> : checked ? <Check strokeWidth={3} /> : null}
      </span>
      {label && <span className={hideLabel ? 'v2-visually-hidden' : 'v2-checkbox__label'}>{label}</span>}
    </label>
  );
}
