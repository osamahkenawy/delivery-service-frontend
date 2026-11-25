/**
 * Settings › WhatsApp › Customer replies (release A): turns on Meta's webhook for the company's own number so what
 * customers write back shows in Dispatch › Chats and each order's Chat tab. Needs the Meta app's App secret (to check
 * that every post really comes from Meta); stored encrypted, never shown again. Backend: POST /api/whatsapp/replies,
 * /replies/off (routes/whatsapp.js, lib/whatsapp-inbox.js).
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { MessageCircle, Eye, EyeOff, CircleCheck, Info, ExternalLink } from 'lucide-react';
import api from '../../lib/api';

export default function WhatsAppReplies({ state, onChanged }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [secret, setSecret] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [field, setField] = useState(false);
  const wb = state?.webhook || {};

  const turnOn = async (e) => {
    e.preventDefault();
    setBusy('on'); setMsg(null); setField(false);
    try {
      const res = await api.post('/whatsapp/replies', { app_secret: secret.trim() });
      if (res?.success) {
        setSecret('');
        setMsg({ tone: 'ok', text: t('waReplies.on_ok', 'Customer replies are on. Send a message to your number from any phone: it shows in Dispatch › Chats within a minute.') });
        onChanged?.();
      } else {
        setField(res?.field === 'app_secret');
        setMsg({ tone: 'error', text: res?.message || t('waReplies.failed', 'Couldn’t turn replies on. Try again.') });
      }
    } catch {
      setMsg({ tone: 'error', text: t('waReplies.failed', 'Couldn’t turn replies on. Try again.') });
    } finally { setBusy(''); }
  };
  const turnOff = async () => {
    if (!window.confirm(t('waReplies.off_confirm', 'Turn customer replies off? What customers write stops showing in Traseallo. Your chats stay.'))) return;
    setBusy('off'); setMsg(null);
    try {
      const res = await api.post('/whatsapp/replies/off');
      if (res?.success) {
        // Off here; Meta didn't take the address back (it may still post, and we ignore those posts)
        if (res.data?.meta_error) setMsg({ tone: 'info', text: t('waReplies.off_meta', { why: res.data.meta_error, defaultValue: 'Replies are off in Traseallo. Meta answered: {{why}}' }) });
        onChanged?.();
      } else setMsg({ tone: 'error', text: res?.message || t('waReplies.failed_off', 'Couldn’t turn replies off. Try again.') });
    } catch {
      setMsg({ tone: 'error', text: t('waReplies.failed_off', 'Couldn’t turn replies off. Try again.') });
    } finally { setBusy(''); }
  };
  const since = wb.since ? new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(wb.since)) : '';

  return (
    <section className="wa-replies" aria-labelledby="wa-replies-h">
      <div className="wa-replies__head">
        <MessageCircle size={18} aria-hidden="true" />
        <div>
          <h4 id="wa-replies-h">{t('waReplies.title', 'Customer replies')}</h4>
          <p>{t('waReplies.sub', 'See and answer what customers write back to your number, in Dispatch › Chats and in each order.')}</p>
        </div>
        {wb.on && <span className="wa-chip is-ok"><CircleCheck size={14} aria-hidden="true" />{t('waReplies.on_since', { since, defaultValue: 'On since {{since}}' })}</span>}
      </div>
      {msg && <div className={`wa-msg is-${msg.tone}`} role={msg.tone === 'error' ? 'alert' : 'status'}>{msg.text}</div>}
      {wb.error && <div className="wa-msg is-error" role="alert">{wb.error}</div>}
      {wb.on ? (
        <div className="wa-replies__on">
          <button type="button" className="stg-btn-primary" onClick={() => navigate('/dispatch?dtab=chats')}>{t('waReplies.open_chats', 'Open Chats')}</button>
          <button type="button" className="stg-btn-ghost" onClick={turnOff} disabled={!!busy}>{t('waReplies.turn_off', 'Turn off')}</button>
          <p className="wa-note"><Info size={14} aria-hidden="true" />{t('waReplies.no_messages', 'No messages arriving? In your Meta app open WhatsApp › Configuration, and under Webhook fields make sure “messages” is subscribed.')}</p>
        </div>
      ) : (
        <form className="wa-replies__form" onSubmit={turnOn}>
          <label htmlFor="wa-app-secret">{t('waReplies.secret', 'App secret')}</label>
          <div className="wa-secret">
            <input id="wa-app-secret" type={show ? 'text' : 'password'} value={secret} onChange={(e) => { setSecret(e.target.value); setField(false); }}
              autoComplete="off" spellCheck={false} dir="ltr" aria-invalid={field || undefined} aria-describedby="wa-app-secret-hint"
              placeholder={state?.has_app_secret ? t('waReplies.secret_saved', 'Saved. Leave empty to use it') : ''} />
            <button type="button" className="wa-secret__eye" onClick={() => setShow((v) => !v)} aria-label={show ? t('waReplies.hide', 'Hide') : t('waReplies.show', 'Show')}>
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <span className="wa-hint" id="wa-app-secret-hint">
            {t('waReplies.secret_hint', 'In your Meta app: App settings › Basic › App secret (Show). Stored encrypted and only used to check that messages really come from Meta.')}
            {' '}<a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">{t('whatsapp.open', 'Open')} <ExternalLink size={12} aria-hidden="true" /></a>
          </span>
          <button type="submit" className="stg-btn-primary" disabled={!!busy || (!secret.trim() && !state?.has_app_secret)}>
            {busy === 'on' ? t('waReplies.turning_on', 'Checking with Meta…') : t('waReplies.turn_on', 'Turn on replies')}
          </button>
        </form>
      )}
    </section>
  );
}
