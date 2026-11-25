/**
 * Orders › WhatsApp: one message to the customers (recipients) of the selected orders, from the
 * company's connected WhatsApp number (routes/whatsapp-bulk.js).
 *   GET  /api/whatsapp/bulk/options  connected, on, language, each message with Meta's approval
 *   POST /api/whatsapp/bulk          { ids, message, date? } → { sent, skipped, results }
 * Only messages Meta approved can go; an order never gets the same message twice in 10 minutes.
 * Props: open, ids (the selected orders), onClose.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Xmark, ShareAndroid, Check, WarningTriangle, Clock } from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';
import DayField, { companyDay } from '../assign/DayField';
import './BulkWhatsApp.css';

export const BULK_MAX = 200;
const MESSAGE_LABELS = {
  delivery_date: ['whatsapp.ev_delivery_date', 'Delivery day', 'bulkWa.delivery_date_sub', 'Tells each customer the day their order arrives'],
  order_received: ['whatsapp.ev_received', 'Order received', 'bulkWa.order_received_sub', 'We have your order; we tell you when it is on its way'],
  on_the_way: ['whatsapp.ev_on_the_way', 'On the way', 'whatsapp.ev_on_the_way_sub', 'With a “Track your order” button'],
  not_delivered: ['whatsapp.ev_not_delivered', 'Not delivered', 'bulkWa.not_delivered_sub', 'We couldn’t deliver today and will call to arrange a new time'],
};
const SKIP_REASONS = {
  NO_PHONE: ['bulkWa.skip.no_phone', 'No mobile number'],
  BAD_PHONE: ['bulkWa.skip.bad_phone', 'The mobile number isn’t valid'],
  NO_DATE: ['bulkWa.skip.no_date', 'No delivery day yet'],
  RECENT: ['bulkWa.skip.recent', 'Got this message in the last 10 minutes'],
  NOT_FOUND: ['bulkWa.skip.not_found', 'Order not found'],
  SEND_FAILED: ['bulkWa.skip.failed', 'WhatsApp didn’t take it'],
};
const ERRORS = {
  NOT_CONNECTED: ['bulkWa.err.not_connected', 'Connect your WhatsApp number in Settings › WhatsApp first.'],
  NOT_ENABLED: ['bulkWa.err.not_enabled', 'WhatsApp messages are switched off in Settings › WhatsApp.'],
  NOT_APPROVED: ['bulkWa.err.not_approved', 'Meta hasn’t approved this message for your number yet.'],
  TEMPLATE_PROBLEM: ['bulkWa.err.template', 'This message was changed in WhatsApp Manager and can’t be sent. Check Settings › WhatsApp.'],
  BAD_DATE: ['assignDay.bad_date', 'Choose a day within a year from today'],
  TOO_MANY: ['bulkWa.too_many', 'Select up to {{max}} orders at a time.'],
};

function Status({ m, t }) {
  if (m.approved) return <span className="bwa-chip is-ok"><Check width={12} height={12} aria-hidden="true" />{t('whatsapp.approved', 'Approved')}</span>;
  if (m.status === 'APPROVED' && m.problem) return <span className="bwa-chip is-bad" title={m.problem}>{t('whatsapp.needs_change', 'Needs a change')}</span>;
  if (['REJECTED', 'DISABLED', 'PAUSED'].includes(m.status)) return <span className="bwa-chip is-bad">{t('whatsapp.rejected', 'Not approved')}</span>;
  if (m.status && m.status !== 'MISSING') return <span className="bwa-chip is-wait"><Clock width={12} height={12} aria-hidden="true" />{t('whatsapp.pending', 'Waiting for Meta')}</span>;
  return <span className="bwa-chip">{t('whatsapp.not_created', 'Not created yet')}</span>;
}

/* The message as the customer gets it, with its blanks named */
function Preview({ text, t }) {
  const names = { 1: t('bulkWa.ph_name', 'customer'), 2: t('bulkWa.ph_order', 'order no.'), 3: t('bulkWa.ph_merchant', 'merchant'), 4: t('bulkWa.ph_day', 'day') };
  const parts = String(text || '').split(/(\{\{\d\}\})/);
  return (
    <p className="bwa-preview" dir="auto">
      {parts.map((p, i) => {
        const m = /^\{\{(\d)\}\}$/.exec(p);
        return m ? <span key={i} className="bwa-blank">{names[m[1]] || p}</span> : <span key={i}>{p}</span>;
      })}
    </p>
  );
}

export default function BulkWhatsApp({ open, ids = [], onClose }) {
  const { t } = useTranslation();
  const dialogRef = useModalA11y(open, onClose);
  const [options, setOptions] = useState(null); // null while loading
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [dayMode, setDayMode] = useState('own'); // 'own' (each order's delivery day) | 'one'
  const [day, setDay] = useState(() => companyDay(1));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!open) return;
    setOptions(null); setLoadError(''); setResult(null); setError('');
    api.get('/whatsapp/bulk/options')
      .then(r => {
        if (!r?.success) { setLoadError(r?.message || t('bulkWa.load_failed', 'Couldn’t load WhatsApp. Try again.')); return; }
        setOptions(r.data);
        const usable = (r.data.messages || []).filter(m => m.approved);
        setMessage((usable.find(m => m.key === 'delivery_date') || usable[0])?.key || '');
      })
      .catch(() => setLoadError(t('bulkWa.load_failed', 'Couldn’t load WhatsApp. Try again.')));
  }, [open]);

  if (!open) return null;
  const count = ids.length;
  const tooMany = count > BULK_MAX;
  const chosen = options?.messages?.find(m => m.key === message);
  const ready = options?.connected && options.enabled;
  const canSend = ready && chosen?.approved && count > 0 && !tooMany && !sending && !(message === 'delivery_date' && dayMode === 'one' && !day);

  const send = async () => {
    if (!canSend) return;
    setSending(true); setError('');
    try {
      const body = { ids, message, ...(message === 'delivery_date' && dayMode === 'one' ? { date: day } : {}) };
      const r = await api.post('/whatsapp/bulk', body);
      if (r?.success) setResult(r);
      else {
        const e = ERRORS[r?.code];
        setError(e ? t(e[0], e[1], { max: BULK_MAX }) : (r?.message || t('bulkWa.send_failed', 'Couldn’t send. Try again.')));
      }
    } catch { setError(t('bulkWa.send_failed', 'Couldn’t send. Try again.')); }
    finally { setSending(false); }
  };

  // Skipped orders by reason, with their order numbers
  const skipped = (result?.results || []).filter(r => !r.ok);
  const byReason = skipped.reduce((acc, r) => {
    const key = r.code === 'SEND_FAILED' && r.message ? `SEND_FAILED:${r.message}` : r.code;
    (acc[key] = acc[key] || { code: r.code, message: r.message, orders: [] }).orders.push(r.order_number || `#${r.id}`);
    return acc;
  }, {});

  return (
    <div className="bwa-overlay" onClick={onClose}>
      <div ref={dialogRef} className="bwa-modal" role="dialog" aria-modal="true" aria-labelledby="bwa-title" onClick={e => e.stopPropagation()}>
        <div className="bwa-header">
          <div className="bwa-header-icon" aria-hidden="true"><ShareAndroid width={22} height={22} /></div>
          <div>
            <h3 id="bwa-title" className="bwa-title">{t('bulkWa.title', 'WhatsApp the customers')}</h3>
            <p className="bwa-subtitle">{t('bulkWa.subtitle', 'One message to the recipient of each of the {{count}} selected orders, from your company’s WhatsApp number.', { count })}</p>
          </div>
          <button type="button" className="bwa-close" onClick={onClose} aria-label={t('common.close', 'Close')} title={t('common.close', 'Close')}>
            <Xmark width={18} height={18} aria-hidden="true" />
          </button>
        </div>

        <div className="bwa-body">
          {!options && !loadError && <p className="bwa-muted">{t('common.loading', 'Loading…')}</p>}
          {loadError && <p className="bwa-error" role="alert"><WarningTriangle width={14} height={14} aria-hidden="true" /> {loadError}</p>}

          {options && !ready && (
            <div className="bwa-setup">
              <p>{options.connected
                ? t('bulkWa.err.not_enabled', 'WhatsApp messages are switched off in Settings › WhatsApp.')
                : t('bulkWa.err.not_connected', 'Connect your WhatsApp number in Settings › WhatsApp first.')}</p>
              <Link to="/settings?tab=whatsapp" className="bwa-setup-link" onClick={onClose}>{t('bulkWa.open_settings', 'Open Settings › WhatsApp')}</Link>
            </div>
          )}

          {options && ready && !result && (
            <>
              {tooMany && <p className="bwa-error" role="alert"><WarningTriangle width={14} height={14} aria-hidden="true" /> {t('bulkWa.too_many', 'Select up to {{max}} orders at a time.', { max: BULK_MAX })}</p>}
              <div className="bwa-messages" role="radiogroup" aria-label={t('bulkWa.message', 'Message')}>
                {(options.messages || []).map(m => {
                  const [lk, lf, sk, sf] = MESSAGE_LABELS[m.key] || [m.key, m.key, '', ''];
                  return (
                    <button key={m.key} type="button" role="radio" aria-checked={message === m.key} disabled={!m.approved}
                      className={`bwa-msg${message === m.key ? ' is-on' : ''}`} onClick={() => setMessage(m.key)}>
                      <span className="bwa-msg-top">
                        <strong>{t(lk, lf)}</strong>
                        <Status m={m} t={t} />
                      </span>
                      {sk && <span className="bwa-msg-sub">{t(sk, sf)}</span>}
                      {message === m.key && <Preview text={m.text} t={t} />}
                    </button>
                  );
                })}
              </div>
              {(options.messages || []).some(m => !m.approved) && (
                <p className="bwa-muted">{t('bulkWa.approval_note', 'Meta approves each message for your number, usually within minutes. Settings › WhatsApp shows where each one is.')}</p>
              )}

              {message === 'delivery_date' && (
                <div className="bwa-days" role="radiogroup" aria-label={t('assignDay.delivery', 'Delivery day')}>
                  <label className="bwa-radio">
                    <input type="radio" name="bwa-day" checked={dayMode === 'own'} onChange={() => setDayMode('own')} />
                    {t('bulkWa.day_own', 'Each order’s delivery day (set when its driver was assigned)')}
                  </label>
                  <label className="bwa-radio">
                    <input type="radio" name="bwa-day" checked={dayMode === 'one'} onChange={() => setDayMode('one')} />
                    {t('bulkWa.day_one', 'One day for all of them')}
                  </label>
                  {dayMode === 'one' && <DayField value={day} onChange={setDay} kind="delivery" />}
                </div>
              )}
              {error && <p className="bwa-error" role="alert"><WarningTriangle width={14} height={14} aria-hidden="true" /> {error}</p>}
            </>
          )}

          {result && (
            <div className="bwa-result" role="status">
              {result.sent > 0
                ? <p className="bwa-sent"><Check width={16} height={16} aria-hidden="true" /> {t('bulkWa.sent', 'Sent to {{count}} customers.', { count: result.sent })}</p>
                : <p className="bwa-sent is-none">{t('bulkWa.sent_none', 'Nothing was sent.')}</p>}
              {skipped.length > 0 && (
                <>
                  <p className="bwa-muted">{t('bulkWa.skipped', '{{count}} not sent:', { count: skipped.length })}</p>
                  <ul className="bwa-skips">
                    {Object.entries(byReason).map(([key, g]) => {
                      const why = SKIP_REASONS[g.code];
                      const shown = g.orders.slice(0, 12).join(', ');
                      const more = g.orders.length > 12 ? ` ${t('bulkWa.and_more', 'and {{count}} more', { count: g.orders.length - 12 })}` : '';
                      return (
                        <li key={key}>
                          <strong>{why ? t(why[0], why[1]) : g.code}{g.code === 'SEND_FAILED' && g.message ? `: ${g.message}` : ''}</strong>
                          <span>{shown}{more}</span>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>

        <div className="bwa-actions">
          <span style={{ flex: 1 }} />
          <button type="button" className="bwa-cancel" onClick={onClose}>{result ? t('bulkWa.done', 'Done') : t('common.cancel', 'Cancel')}</button>
          {options && ready && !result && (
            <button type="button" data-modal-primary className="bwa-confirm" disabled={!canSend} onClick={send}>
              <ShareAndroid width={16} height={16} aria-hidden="true" />
              {sending ? t('bulkWa.sending', 'Sending…') : t('bulkWa.send', 'Send to {{count}} customers', { count })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
