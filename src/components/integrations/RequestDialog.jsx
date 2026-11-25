/**
 * Request an integration (I-D16): opens a support ticket in the Integrations category (POST /support/tickets), so the
 * request reaches Traseallo's support team and its replies come back in Support and by email.
 * contact: an integration that is ready and opened by the team on request (Salla, Nov 15): "Contact us" words, same ticket.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark } from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';

export default function RequestDialog({ name = '', contact = false, onClose, onSent }) {
  const { t } = useTranslation();
  const [what, setWhat] = useState(name);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useModalA11y(true, onClose, { closeOnEsc: !busy });
  const ok = what.trim().length >= 2;
  const send = async (e) => {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true); setError('');
    const r = await api.post('/support/tickets', {
      subject: t('integ.request.subject', { name: what.trim(), defaultValue: 'Integration request: {{name}}' }),
      description: note.trim() || (contact
        ? t('integ.request.contact_note', { name: what.trim(), defaultValue: 'Please turn on {{name}} for our company.' })
        : t('integ.request.default_note', { name: what.trim(), defaultValue: 'We would like to connect {{name}} to Traseallo.' })),
      category: 'integrations',
    }).catch(() => null);
    setBusy(false);
    if (!r?.success) { setError(r?.message || t('integ.err.generic', 'Something went wrong. Try again.')); return; }
    onSent?.();
  };
  return (
    <div className="ig-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form ref={dialogRef} className="ig-dialog narrow" role="dialog" aria-modal="true" aria-labelledby="ig-req-title" onSubmit={send}>
        <div className="ig-dlg-head">
          <div>
            <h2 id="ig-req-title">{contact ? t('integ.request.contact_title', { name, defaultValue: 'Get {{name}} for your company' }) : t('integ.request.title', 'Request an integration')}</h2>
            <p>{contact
              ? t('integ.request.contact_sub', { name, defaultValue: '{{name}} opens on request while it finishes the store\'s app review. Send this and our team sets it up with you. We reply in Support and by email.' })
              : t('integ.request.sub', 'Tell us what you use. We build the most asked first and tell you when it is ready.')}</p>
          </div>
          <button type="button" className="ig-btn quiet small ig-x" onClick={onClose} disabled={busy} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </div>
        <div className="ig-field">
          <label htmlFor="ig-req-what">{t('integ.request.what', 'Which app or system')}</label>
          <div className="ig-input"><input id="ig-req-what" value={what} onChange={(e) => setWhat(e.target.value)} maxLength={80} data-autofocus /></div>
        </div>
        <div className="ig-field">
          <label htmlFor="ig-req-note">{t('integ.request.note', 'What should it do for you (optional)')}</label>
          <textarea id="ig-req-note" className="ig-textarea" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1500} />
        </div>
        {error && <p className="ig-error" role="alert">{error}</p>}
        <div className="ig-dlg-foot">
          <button type="button" className="ig-btn" onClick={onClose} disabled={busy}>{t('common.cancel', 'Cancel')}</button>
          <button type="submit" className="ig-btn primary" disabled={!ok || busy}>{busy ? t('integ.request.sending', 'Sending…') : t('integ.request.send', 'Send request')}</button>
        </div>
      </form>
    </div>
  );
}
