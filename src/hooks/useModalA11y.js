/**
 * useModalA11y — keyboard & focus behaviour for any modal/dialog.
 *
 *   const dialogRef = useModalA11y(isOpen, onClose, {
 *     closeOnEsc: true,       // Esc calls onClose (pass false while saving)
 *     initialFocus: null,     // ref or CSS selector; default: [data-autofocus] → first field → first focusable
 *     returnFocus: true,      // re-focus the element that opened the modal when it closes
 *   });
 *
 *   <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="my-title">…</div>
 *
 * Behaviour:
 *   • Esc closes (only the top-most open modal reacts when several are stacked).
 *   • Tab / Shift+Tab stay inside the dialog (focus trap).
 *   • Focus moves into the dialog on open and back to the opener on close.
 *   • Enter submits: a <form> with a submit button already does this natively.
 *     For modals WITHOUT a <form>, mark the primary button with `data-modal-primary`
 *     and Enter pressed in a single-line input clicks it.
 */
import { useEffect, useRef } from 'react';

const FOCUSABLE = [
  'a[href]', 'area[href]', 'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])', 'select:not([disabled])',
  'textarea:not([disabled])', 'iframe', 'summary',
  '[contenteditable="true"]', '[tabindex]:not([tabindex="-1"])',
].join(',');

const FIELDS = 'input:not([disabled]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([readonly]), select:not([disabled]), textarea:not([disabled]):not([readonly])';

/* Stack of open modals so only the top-most one handles Esc / Tab. */
const stack = [];

function isVisible(el) {
  if (!el || el.hidden) return false;
  if (el.getClientRects().length === 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

function focusables(container) {
  return Array.from(container.querySelectorAll(FOCUSABLE)).filter(isVisible);
}

function resolveTarget(container, initialFocus) {
  if (initialFocus) {
    if (typeof initialFocus === 'string') {
      const el = container.querySelector(initialFocus);
      if (el) return el;
    } else if (initialFocus.current) {
      return initialFocus.current;
    }
  }
  const auto = container.querySelector('[data-autofocus], [autofocus]');
  if (auto && isVisible(auto)) return auto;
  const field = Array.from(container.querySelectorAll(FIELDS)).find(isVisible);
  if (field) return field;
  return focusables(container)[0] || container;
}

function focusEl(el) {
  if (!el || typeof el.focus !== 'function') return;
  try { el.focus({ preventScroll: true }); } catch { el.focus(); }
}

export default function useModalA11y(open, onClose, options = {}) {
  const { closeOnEsc = true, initialFocus = null, returnFocus = true } = options;
  const ref = useRef(null);

  // Keep the latest callbacks/options without re-running the open/close effect.
  const latest = useRef({ onClose, closeOnEsc });
  latest.current = { onClose, closeOnEsc };
  const initialFocusRef = useRef(initialFocus);
  initialFocusRef.current = initialFocus;

  useEffect(() => {
    if (!open) return undefined;

    const token = {};
    stack.push(token);
    const opener = document.activeElement;
    const isTop = () => stack[stack.length - 1] === token;

    // Move focus inside once the dialog has rendered.
    const raf = window.requestAnimationFrame(() => {
      const container = ref.current;
      if (!container || container.contains(document.activeElement)) return;
      const target = resolveTarget(container, initialFocusRef.current);
      if (target === container && !container.hasAttribute('tabindex')) {
        container.setAttribute('tabindex', '-1');
      }
      focusEl(target);
    });

    const onKeyDown = (e) => {
      const container = ref.current;
      if (!container || !isTop()) return;

      if (e.key === 'Escape' || e.key === 'Esc') {
        if (e.defaultPrevented || e.isComposing) return;
        if (!latest.current.closeOnEsc || typeof latest.current.onClose !== 'function') return;
        e.stopPropagation();
        latest.current.onClose(e);
        return;
      }

      if (e.key === 'Tab') {
        const items = focusables(container);
        if (items.length === 0) {
          e.preventDefault();
          focusEl(container);
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (!container.contains(active)) {
          e.preventDefault();
          focusEl(e.shiftKey ? last : first);
        } else if (e.shiftKey && (active === first || active === container)) {
          e.preventDefault();
          focusEl(last);
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          focusEl(first);
        }
        return;
      }

      if (e.key === 'Enter' && !e.defaultPrevented && !e.isComposing && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const t = e.target;
        if (!(t instanceof HTMLInputElement) || !container.contains(t)) return;
        const type = (t.type || 'text').toLowerCase();
        if (['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'color', 'range'].includes(type)) return;
        // A real <form> with a submit button handles Enter natively.
        if (t.form && t.form.querySelector('button[type="submit"], input[type="submit"], button:not([type])')) return;
        const primary = container.querySelector('[data-modal-primary]');
        if (primary && !primary.disabled && primary.getAttribute('aria-disabled') !== 'true') {
          e.preventDefault();
          primary.click();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);

    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKeyDown);
      const i = stack.indexOf(token);
      if (i !== -1) stack.splice(i, 1);
      if (returnFocus && opener && opener !== document.body && document.contains(opener)) {
        // Defer so the closing modal is gone before focus moves back.
        window.setTimeout(() => focusEl(opener), 0);
      }
    };
  }, [open, returnFocus]);

  return ref;
}
