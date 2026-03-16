import { useState, useRef, useEffect } from 'react';
import { Xmark, WarningTriangle, ArrowRight } from 'iconoir-react';
import './FailureReasonModal.css';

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

  return (
    <div className="frm-overlay" onClick={onClose}>
      <div className="frm-modal" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="frm-header">
          <div className="frm-header-icon">
            <WarningTriangle width={22} height={22} />
          </div>
          <div>
            <h3 className="frm-title">{title || 'Reason for Failure'}</h3>
            {subtitle && <p className="frm-subtitle">{subtitle}</p>}
          </div>
          <button className="frm-close" onClick={onClose}>
            <Xmark width={18} height={18} />
          </button>
        </div>

        {/* Preset reasons grid */}
        <div className="frm-reasons">
          {PRESET_REASONS.map(r => (
            <button
              key={r.key}
              className={`frm-reason-btn${selected === r.key ? ' active' : ''}`}
              onClick={() => setSelected(prev => prev === r.key ? null : r.key)}
            >
              <span className="frm-reason-icon">{r.icon}</span>
              <span className="frm-reason-label">{r.label}</span>
            </button>
          ))}
        </div>

        {/* Custom reason */}
        <div className="frm-custom-section">
          <button
            className={`frm-custom-toggle${selected === 'custom' ? ' active' : ''}`}
            onClick={() => setSelected(prev => prev === 'custom' ? null : 'custom')}
          >
            Other reason...
          </button>
          {selected === 'custom' && (
            <textarea
              ref={inputRef}
              className="frm-custom-input"
              placeholder="Describe the reason..."
              value={custom}
              onChange={e => setCustom(e.target.value)}
              rows={3}
            />
          )}
        </div>

        {/* Actions */}
        <div className="frm-actions">
          <button className="frm-cancel" onClick={onClose}>Cancel</button>
          <button
            className="frm-confirm"
            disabled={!canSubmit}
            onClick={() => { if (canSubmit) onConfirm(finalReason); }}
          >
            <WarningTriangle width={14} height={14} /> Confirm Failure
          </button>
        </div>
      </div>
    </div>
  );
}
