import { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, WarningTriangle, ArrowRight } from 'iconoir-react';
import useModalA11y from '../hooks/useModalA11y';
import './FailureReasonModal.css';

// `label` is the English text that is stored as the failure note (kept stable for reports /
// the driver app); the on-screen text comes from failureReason.<key>.
const PRESET_REASONS = [
  { key: 'no_answer', label: 'No Answer / Unreachable', icon: '📵' },
  { key: 'wrong_address', label: 'Wrong Address', icon: '📍' },
  { key: 'refused', label: 'Customer Refused', icon: '🚫' },
  { key: 'not_available', label: 'Customer Not Available', icon: '🏠' },
  { key: 'damaged', label: 'Package Damaged', icon: '📦' },
  { key: 'reschedule', label: 'Requested Reschedule', icon: '📅' },
  { key: 'incomplete_address', label: 'Incomplete Address', icon: '🗺️' },
  { key: 'security_issue', label: 'Security / Access Issue', icon: '🔒' },
];

/**
 * Modern failure reason modal with preset reasons + custom input.
 * Props:
 *   open:       boolean — whether the modal is visible
 *   onClose:    () => void — called on cancel / overlay click
 *   onConfirm:  (reason: string) => void — called with the selected reason
 *   title?:     string — modal title (default: "Reason for Failure")
 *   subtitle?:  string — descriptive text
 */
export default function FailureReasonModal({ open, onClose, onConfirm, title, subtitle }) {
  const [selected, setSelected] = useState(null);
  const [custom, setCustom] = useState('');
  const inputRef = useRef(null);
  const { t } = useTranslation();
  // Esc closes, focus trapped inside and returned to the opener on close.
  const dialogRef = useModalA11y(open, onClose);

  // Reset state when modal opens
  useEffect(() => {
    if (open) {
      setSelected(null);
      setCustom('');
    }
  }, [open]);

  // Focus custom input when switching to it
  useEffect(() => {
    if (selected === 'custom' && inputRef.current) {
      inputRef.current.focus();
    }
  }, [selected]);

  if (!open) return null;

  const canSubmit = selected === 'custom' ? custom.trim().length > 0 : !!selected;
  const finalReason = selected === 'custom' ? custom.trim() : PRESET_REASONS.find(r => r.key === selected)?.label || '';
  const reasonLabel = (r) => t(`failureReason.${r.key}`, r.label);

  return (
    <div className="frm-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="frm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="frm-title"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="frm-header">
          <div className="frm-header-icon">
            <WarningTriangle width={22} height={22} />
          </div>
          <div>
            <h3 id="frm-title" className="frm-title">{title || t('failureReason.title', 'Reason for Failure')}</h3>
            {subtitle && <p className="frm-subtitle">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="frm-close"
            onClick={onClose}
            title={t('common.close', 'Close')}
            aria-label={t('common.close', 'Close')}
          >
            <Xmark width={18} height={18} aria-hidden="true" />
          </button>
        </div>

        {/* Preset reasons grid */}
        <div className="frm-reasons">
          {PRESET_REASONS.map(r => (
            <button
              key={r.key}
              type="button"
              aria-pressed={selected === r.key}
              className={`frm-reason-btn${selected === r.key ? ' active' : ''}`}
              onClick={() => setSelected(prev => prev === r.key ? null : r.key)}
            >
              <span className="frm-reason-icon" aria-hidden="true">{r.icon}</span>
              <span className="frm-reason-label">{reasonLabel(r)}</span>
            </button>
          ))}
        </div>

        {/* Custom reason */}
        <div className="frm-custom-section">
          <button
            type="button"
            aria-pressed={selected === 'custom'}
            className={`frm-custom-toggle${selected === 'custom' ? ' active' : ''}`}
            onClick={() => setSelected(prev => prev === 'custom' ? null : 'custom')}
          >
            {t('failureReason.other', 'Other reason…')}
          </button>
          {selected === 'custom' && (
            <textarea
              ref={inputRef}
              className="frm-custom-input"
              placeholder={t('failureReason.describe', 'Describe the reason…')}
              aria-label={t('failureReason.describe', 'Describe the reason…')}
              value={custom}
              onChange={e => setCustom(e.target.value)}
              rows={3}
            />
          )}
        </div>

        {/* Actions */}
        <div className="frm-actions">
          <button type="button" className="frm-cancel" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
          <button
            type="button"
            data-modal-primary
            className="frm-confirm"
            disabled={!canSubmit}
            onClick={() => { if (canSubmit) onConfirm(finalReason); }}
          >
            <WarningTriangle width={14} height={14} aria-hidden="true" /> {t('failureReason.confirm', 'Confirm Failure')}
          </button>
        </div>
      </div>
    </div>
  );
}
