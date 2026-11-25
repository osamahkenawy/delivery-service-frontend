/**
 * Shared Toast notification component + hook.
 *
 * Usage:
 *   import Toast, { useToast } from '../components/Toast';
 *
 *   const { toasts, showToast } = useToast();
 *   // ...
 *   showToast('Order saved!');                // success (default)
 *   showToast('Something went wrong', 'error');
 *   showToast('Heads up', 'warning');
 *   // ...
 *   return <> ... <Toast toasts={toasts} /> </>;
 */
import React, { useState, useCallback } from 'react';
import { CheckCircle, WarningTriangle } from 'iconoir-react';

/* ── Component ────────────────────────────────────────────────── */
export default function Toast({ toasts = [] }) {
  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      style={{
        /* above page modals (z 10000–11000) and ConfirmDialog (100000) so feedback is never hidden */
        position: 'fixed', top: 24, right: 24, zIndex: 100001,
        display: 'flex', flexDirection: 'column', gap: 10,
        pointerEvents: 'none',
      }}
    >
      {toasts.map(t => (
        <div
          key={t.id}
          role={t.type === 'error' ? 'alert' : 'status'}
          style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '13px 18px', borderRadius: 12, fontWeight: 600,
            fontSize: 14, minWidth: 260, maxWidth: 380,
            boxShadow: '0 8px 30px rgba(0,0,0,0.15)',
            /* white text needs >=4.5:1 — #15803d 5.0, #dc2626 4.8, #c2410c 5.2 */
            background:
              t.type === 'success' ? '#15803d'
              : t.type === 'error'  ? '#dc2626'
              : '#c2410c',          /* warning / default */
            color: '#fff',
            animation: 'toastSlideIn 0.3s ease',
          }}
        >
          {t.type === 'success'
            ? <CheckCircle width={18} height={18} aria-hidden="true" />
            : <WarningTriangle width={18} height={18} aria-hidden="true" />}
          {t.msg}
        </div>
      ))}
      <style>{`
        @keyframes toastSlideIn {
          from { opacity: 0; transform: translateX(40px); }
          to   { opacity: 1; transform: translateX(0);    }
        }
      `}</style>
    </div>
  );
}

/* ── Hook ─────────────────────────────────────────────────────── */
/**
 * useToast()
 * Returns { toasts, showToast }.
 *
 * showToast(msg, type = 'success')
 *   msg  — string message to display
 *   type — 'success' | 'error' | 'warning'
 */
export function useToast(duration = 3500) {
  const [toasts, setToasts] = useState([]);

  const showToast = useCallback((msg, type = 'success') => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, msg, type }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), duration);
  }, [duration]);

  return { toasts, showToast };
}
