/**
 * OrderStatusConfirm — confirmation dialog before moving an order to a
 * terminal status (Delivered / Returned / Cancelled). Used by the Orders
 * drawer and the Order Detail page.
 *
 * Props:
 *   open, status, orderNumber
 *   isFinal   — true when the target status has no way out (shows a "can't be changed" line)
 *   showNote  — show an optional note input (default true)
 *   busy      — disables the buttons while the request runs
 *   onConfirm(note, { receivedBy, photo }), onClose()
 *
 * Delivered also asks who took the parcel and for an optional photo: an order marked delivered from
 * the dashboard had no proof at all (the driver app has its own photo / signature).
 */
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { WarningTriangle, CheckCircle, Camera, User } from 'iconoir-react';
import useModalA11y from '../hooks/useModalA11y';

export default function OrderStatusConfirm({ open, status, orderNumber, isFinal, showNote = true, busy = false, onConfirm, onClose }) {
  const { t } = useTranslation();
  const [note, setNote] = useState('');
  const [receivedBy, setReceivedBy] = useState('');
  const [photo, setPhoto] = useState(null);

  useEffect(() => { if (open) { setNote(''); setReceivedBy(''); setPhoto(null); } }, [open, status]);

  // Esc closes (only when this is the top-most dialog — e.g. above the Orders drawer),
  // focus is trapped and returned; Enter in the note field confirms (data-modal-primary).
  const dialogRef = useModalA11y(!!(open && status), () => onClose?.(), { closeOnEsc: !busy, initialFocus: '[data-modal-primary]' });

  if (!open || !status) return null;

  const positive = status === 'delivered';
  const accent = positive ? '#16a34a' : '#dc2626';
  const statusLabel = t(`orders.status.${status}`);
  const body = {
    delivered: t('orders.status_confirm.delivered', 'Confirm the parcel reached the recipient. Cash-on-delivery amounts will be marked as collected and the driver released.'),
    returned:  t('orders.status_confirm.returned', 'The order will be recorded as returned to the sender and the driver released.'),
    cancelled: t('orders.status_confirm.cancelled', 'The order will be cancelled and taken off the driver’s queue.'),
    failed:    t('orders.status_confirm.failed', 'The delivery attempt will be recorded as failed and the driver released.'),
  }[status] || '';

  return (
    <div
      onClick={() => { if (!busy) onClose?.(); }}
      style={{ position:'fixed', inset:0, background:'rgba(15,23,42,0.5)', zIndex:10002,
        display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="osc-title"
        onClick={e => e.stopPropagation()}
        style={{ background:'#fff', borderRadius:18, padding:'28px 26px 22px', width:400, maxWidth:'100%',
          textAlign:'center', boxShadow:'0 24px 70px rgba(0,0,0,0.22)', boxSizing:'border-box' }}>
        <div style={{ width:56, height:56, borderRadius:'50%', background: positive ? '#dcfce7' : '#fee2e2',
          display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 14px' }}>
          {positive ? <CheckCircle width={26} height={26} color={accent} /> : <WarningTriangle width={26} height={26} color={accent} />}
        </div>
        <h3 id="osc-title" style={{ margin:'0 0 8px', fontSize:18, fontWeight:800, color:'#1e293b' }}>
          {t('orders.status_confirm.title', 'Mark order as {{status}}?', { status: statusLabel })}
        </h3>
        {orderNumber && (
          <div dir="ltr" style={{ fontFamily:'monospace', fontSize:13, fontWeight:700, color:'#475569', marginBottom:8 }}>{orderNumber}</div>
        )}
        {body && <p style={{ color:'#64748b', fontSize:14, lineHeight:1.55, margin:'0 0 8px' }}>{body}</p>}
        {isFinal && (
          <p style={{ color:'#b45309', fontSize:13, fontWeight:600, margin:'0 0 8px' }}>
            {t('orders.status_confirm.final', 'This is a final status — it can’t be changed afterwards.')}
          </p>
        )}
        {positive && (
          <div style={{ textAlign:'start', margin:'10px 0 2px', display:'grid', gap:8 }}>
            <label style={{ display:'flex', alignItems:'center', gap:8, border:'1px solid #e2e8f0', borderRadius:9, padding:'0 12px' }}>
              <User width={15} height={15} color="#94a3b8" aria-hidden="true" />
              <input value={receivedBy} onChange={e => setReceivedBy(e.target.value)} disabled={busy} maxLength={120}
                placeholder={t('orders.status_confirm.received_by', 'Received by (name), optional')}
                aria-label={t('orders.status_confirm.received_by', 'Received by (name), optional')}
                style={{ flex:1, border:'none', outline:'none', padding:'10px 0', fontSize:14, background:'transparent', minWidth:0 }} />
            </label>
            <label style={{ display:'flex', alignItems:'center', gap:8, border:'1px dashed #cbd5e1', borderRadius:9, padding:'9px 12px',
              cursor: busy ? 'not-allowed' : 'pointer', fontSize:13, color: photo ? '#15803d' : '#64748b', fontWeight:600 }}>
              <Camera width={15} height={15} aria-hidden="true" />
              <span style={{ flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                {photo ? photo.name : t('orders.status_confirm.add_photo', 'Add a delivery photo, optional')}
              </span>
              <input type="file" accept="image/*" capture="environment" disabled={busy} style={{ display:'none' }}
                onChange={e => setPhoto(e.target.files?.[0] || null)} />
            </label>
          </div>
        )}
        {showNote && (
          <input value={note} onChange={e => setNote(e.target.value)} disabled={busy}
            placeholder={t('orderDetail.add_note')} aria-label={t('orderDetail.add_note')}
            style={{ width:'100%', padding:'10px 13px', borderRadius:9, border:'1px solid #e2e8f0', fontSize:14,
              boxSizing:'border-box', outline:'none', margin:'8px 0 4px' }} />
        )}
        <div style={{ display:'flex', gap:10, marginTop:16 }}>
          <button type="button" onClick={onClose} disabled={busy}
            style={{ flex:1, padding:12, borderRadius:10, border:'1px solid #e2e8f0', background:'#fff',
              cursor: busy ? 'not-allowed' : 'pointer', fontWeight:600, fontSize:14, color:'#374151' }}>
            {t('orders.status_confirm.back', 'Go back')}
          </button>
          <button type="button" onClick={() => onConfirm?.(note.trim(), { receivedBy: receivedBy.trim(), photo })} disabled={busy} data-modal-primary
            style={{ flex:1, padding:12, borderRadius:10, border:'none', background: accent, color:'#fff',
              cursor: busy ? 'wait' : 'pointer', fontWeight:700, fontSize:14, opacity: busy ? 0.7 : 1 }}>
            {busy ? t('common.saving') : t('orders.status_confirm.confirm', 'Mark as {{status}}', { status: statusLabel })}
          </button>
        </div>
      </div>
    </div>
  );
}
