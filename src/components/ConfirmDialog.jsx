/**
 * Shared confirmation dialog for destructive / irreversible actions.
 *
 * Imperative (drop-in for window.confirm):
 *   import { useConfirm } from '../components/ConfirmDialog';
 *   const { confirm, confirmDialog } = useConfirm();
 *   if (!(await confirm({ title, message, confirmLabel, tone: 'danger' }))) return;
 *   …
 *   return <>{page}{confirmDialog}</>;
 *
 * Declarative:
 *   <ConfirmDialog open={open} title="Delete zone?" message="This cannot be undone."
 *     confirmLabel="Delete" tone="danger" busy={deleting}
 *     onConfirm={doDelete} onCancel={() => setOpen(false)} />
 *
 * Esc / backdrop = cancel (ignored while busy), focus is trapped and returned to the
 * opener, rendered in a portal above page modals.
 */
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { WarningTriangle, InfoCircle } from 'iconoir-react';
import useModalA11y from '../hooks/useModalA11y';
import './ConfirmDialog.css';

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}) {
  const { t } = useTranslation();
  const cancelRef = useRef(null);
  const confirmRef = useRef(null);
  const uid = useId();
  const titleId = `cd-title-${uid}`;
  const descId = `cd-desc-${uid}`;
  const isDanger = tone !== 'primary';

  const cancel = useCallback(() => {
    if (!busy && typeof onCancel === 'function') onCancel();
  }, [busy, onCancel]);

  // Danger dialogs focus "Cancel" first so a stray Enter never destroys data.
  const dialogRef = useModalA11y(open, cancel, {
    closeOnEsc: !busy,
    initialFocus: isDanger ? cancelRef : confirmRef,
  });

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="cd-overlay" onMouseDown={e => { if (e.target === e.currentTarget) cancel(); }}>
      <div
        ref={dialogRef}
        className={`cd-dialog cd-${isDanger ? 'danger' : 'primary'}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? descId : undefined}
        aria-busy={busy || undefined}
      >
        <div className="cd-body">
          <span className="cd-icon" aria-hidden="true">
            {isDanger ? <WarningTriangle width={22} height={22} /> : <InfoCircle width={22} height={22} />}
          </span>
          <div className="cd-text">
            <h2 id={titleId} className="cd-title">
              {title || t('common.are_you_sure', 'Are you sure?')}
            </h2>
            {message && (
              <div id={descId} className="cd-message">{message}</div>
            )}
          </div>
        </div>
        <div className="cd-actions">
          <button
            ref={cancelRef}
            type="button"
            className="cd-btn cd-btn-cancel"
            onClick={cancel}
            disabled={busy}
          >
            {cancelLabel || t('common.cancel', 'Cancel')}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className="cd-btn cd-btn-confirm"
            onClick={() => { if (!busy && typeof onConfirm === 'function') onConfirm(); }}
            disabled={busy}
          >
            {busy && <span className="cd-spinner" aria-hidden="true" />}
            {confirmLabel || t('common.confirm', 'Confirm')}
          </button>
        </div>
      </div>
    </div>,
    document.fullscreenElement || document.body,
  );
}

/**
 * useConfirm() → { confirm, confirmDialog }
 *   confirm(options | message) → Promise<boolean>
 *   options: { title, message, confirmLabel, cancelLabel, tone }
 * Render {confirmDialog} once in the component's JSX.
 */
export function useConfirm() {
  const [state, setState] = useState(null);
  const resolverRef = useRef(null);

  const settle = useCallback((value) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setState(null);
    if (resolve) resolve(value);
  }, []);

  const confirm = useCallback((options = {}) => {
    // A new request cancels any pending one.
    if (resolverRef.current) resolverRef.current(false);
    const opts = typeof options === 'string' ? { message: options } : (options || {});
    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setState(opts);
    });
  }, []);

  // Resolve a pending promise if the component unmounts.
  useEffect(() => () => { if (resolverRef.current) resolverRef.current(false); }, []);

  const confirmDialog = (
    <ConfirmDialog
      open={!!state}
      title={state?.title}
      message={state?.message}
      confirmLabel={state?.confirmLabel}
      cancelLabel={state?.cancelLabel}
      tone={state?.tone}
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
    />
  );

  return { confirm, confirmDialog };
}
