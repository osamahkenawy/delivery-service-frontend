/**
 * WhatsApp (Settings › WhatsApp): connect the company's own Meta WhatsApp
 * account so order updates go out automatically from its number.
 * Backend: /api/whatsapp (routes/whatsapp.js). The access token is stored
 * encrypted and never comes back to the browser. A number Meta hasn't registered
 * for the API yet needs a 6-digit PIN; the backend registers it.
 * The downloadable guide lives in public/guides (source: docs/guides/whatsapp-setup).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MessageCircle, CircleCheck, Clock, CircleX, RefreshCw, Send, Unlink, ExternalLink, Eye, EyeOff, ChevronDown, Info, Download,
} from 'lucide-react';
import api from '../../lib/api';
import { waLangName } from '../../lib/waLanguages';
import WhatsAppReplies from './WhatsAppReplies';
import './WhatsAppConnect.css';

const EVENT_LABELS = {
  order_received: ['whatsapp.ev_received', 'Order received', 'whatsapp.ev_received_sub', 'When the order is created'],
  on_the_way: ['whatsapp.ev_on_the_way', 'On the way', 'whatsapp.ev_on_the_way_sub', 'With a “Track your order” button'],
  delivered: ['whatsapp.ev_delivered', 'Delivered', 'whatsapp.ev_delivered_sub', 'When the order is delivered'],
  not_delivered: ['whatsapp.ev_not_delivered', 'Not delivered', 'whatsapp.ev_not_delivered_sub', 'When a delivery fails, with the tracking link'],
};
// Sent only from Orders › WhatsApp to the orders chosen there: no on/off switch
const BULK_LABELS = {
  delivery_date: ['whatsapp.ev_delivery_date', 'Delivery day', 'whatsapp.ev_delivery_date_sub', 'Sent from Orders › WhatsApp: the day each order arrives'],
};
// Language names in the dashboard's language (release T: any language WhatsApp has)
const LANG_LABEL = { en: 'English', ar: 'العربية' };

/** Step-by-step PDF guide: Arabic for Arabic, English for everyone else */
function GuideLink({ t, i18n }) {
  const lang = String(i18n.language || 'en').startsWith('ar') ? 'ar' : 'en';
  return (
    <a className="wa-guide-pdf" href={`/guides/whatsapp-setup-${lang}.pdf`} download={`Traseallo-WhatsApp-setup-guide-${lang}.pdf`}>
      <Download size={15} aria-hidden="true" />{t('whatsapp.download_guide', 'Download the step-by-step guide (PDF)')}
    </a>
  );
}

function Switch({ on, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} disabled={disabled}
      className={`wa-switch${on ? ' is-on' : ''}`} onClick={() => onChange(!on)}>
      <span className="wa-switch__knob" />
    </button>
  );
}

function TemplateStatus({ info, t }) {
  const s = info?.status;
  // Approved, but changed in WhatsApp Manager in a way we can't fill (reason listed below the events)
  if (s === 'APPROVED' && info.problem) return <span className="wa-chip is-bad" title={info.problem}><CircleX size={14} aria-hidden="true" />{t('whatsapp.needs_change', 'Needs a change')}</span>;
  if (s === 'APPROVED') return <span className="wa-chip is-ok"><CircleCheck size={14} aria-hidden="true" />{t('whatsapp.approved', 'Approved')}</span>;
  if (s === 'REJECTED' || s === 'DISABLED' || s === 'PAUSED') {
    return <span className="wa-chip is-bad" title={info.reason || ''}><CircleX size={14} aria-hidden="true" />{t('whatsapp.rejected', 'Not approved')}{info.reason ? ` · ${info.reason}` : ''}</span>;
  }
  if (s) return <span className="wa-chip is-wait"><Clock size={14} aria-hidden="true" />{t('whatsapp.pending', 'Waiting for Meta')}</span>;
  return <span className="wa-chip"><Clock size={14} aria-hidden="true" />{t('whatsapp.not_created', 'Not created yet')}</span>;
}

/** `standalone`: on its own Settings tab, whose header already says "WhatsApp" */
export default function WhatsAppConnect({ standalone = false, onOpenTab }) {
  const { t, i18n } = useTranslation();
  const langLabel = (l) => LANG_LABEL[l] && i18n.language.startsWith(l) ? LANG_LABEL[l] : waLangName(l, i18n.language);
  const pinRef = useRef(null);
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null); // { tone: 'ok'|'error'|'info', text }
  const [form, setForm] = useState({ phone_number_id: '', waba_id: '', access_token: '', pin: '', languages: ['en', 'ar'] });
  const [pinError, setPinError] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [guideOpen, setGuideOpen] = useState(true);
  const [testTo, setTestTo] = useState('');

  const load = useCallback(async (refresh = true) => {
    try {
      const res = await api.get(`/whatsapp/status${refresh ? '' : '?refresh=0'}`);
      if (res?.success) setState(res.data);
      else setMsg({ tone: 'error', text: res?.message || t('whatsapp.load_failed', 'WhatsApp settings didn’t load.') });
    } catch {
      setMsg({ tone: 'error', text: t('whatsapp.load_failed', 'WhatsApp settings didn’t load.') });
    } finally {
      setLoading(false);
    }
  }, [t]);
  useEffect(() => { load(); }, [load]);

  const run = async (key, fn) => {
    setBusy(key); setMsg(null);
    try { await fn(); } finally { setBusy(''); }
  };

  const connect = (e) => {
    e.preventDefault();
    setPinError('');
    if (form.pin && !/^\d{6}$/.test(form.pin)) {
      setPinError(t('whatsapp.pin_invalid', 'Enter exactly 6 digits.'));
      pinRef.current?.focus();
      return;
    }
    run('connect', async () => {
      const res = await api.post('/whatsapp/connect', form).catch(() => null);
      if (!res?.success) {
        if (res?.needs_pin) {
          // Meta's dashboard can't register a number for the API; we do it with the number's PIN
          setPinError(t('whatsapp.needs_pin', 'One more step: this number isn’t registered with the WhatsApp API yet. Enter a 6-digit PIN and click Connect again.'));
          pinRef.current?.focus();
          return;
        }
        if (res?.field === 'pin') { setPinError(res.message); pinRef.current?.focus(); return; }
        setMsg({ tone: 'error', text: res?.message || t('whatsapp.connect_failed', 'Couldn’t connect. Check the three values and try again.') });
        return;
      }
      setForm((f) => ({ ...f, access_token: '', pin: '' }));
      setState(res.data); // includes the saved on/off map in "events"
      setMsg(res.template_errors?.length
        ? { tone: 'info', text: `${t('whatsapp.connected_some', 'Connected. Some message templates couldn’t be created:')} ${res.template_errors.join(' · ')}` }
        : { tone: 'ok', text: t('whatsapp.connected_ok', 'Connected. Your message templates were sent to Meta for approval; this usually takes a few minutes.') });
    });
  };

  const saveOptions = (patch) => run('options', async () => {
    const res = await api.put('/whatsapp/options', patch).catch(() => null);
    if (res?.success) setState((s) => ({ ...s, ...res.data }));
    else setMsg({ tone: 'error', text: res?.message || t('whatsapp.save_failed', 'Couldn’t save.') });
  });

  const recreate = () => run('templates', async () => {
    const res = await api.post('/whatsapp/templates', { languages: state.languages }).catch(() => null);
    if (res?.success) {
      setState((s) => ({ ...s, ...res.data }));
      setMsg(res.template_errors?.length ? { tone: 'error', text: res.template_errors.join(' · ') } : { tone: 'ok', text: t('whatsapp.templates_ok', 'Templates are up to date.') });
    } else setMsg({ tone: 'error', text: res?.message || t('whatsapp.save_failed', 'Couldn’t save.') });
  });

  const sendTest = (e) => {
    e.preventDefault();
    run('test', async () => {
      const res = await api.post('/whatsapp/test', { to: testTo }).catch(() => null);
      if (res?.success) {
        setMsg({ tone: 'ok', text: res.data?.template === 'hello_world'
          ? t('whatsapp.test_hello', 'Sent Meta’s “hello world” test message. Your own templates are used once Meta approves them.')
          : t('whatsapp.test_ok', 'Test message sent. Check WhatsApp on that phone.') });
      } else setMsg({ tone: 'error', text: res?.message || t('whatsapp.test_failed', 'The test message wasn’t sent.') });
    });
  };

  const disconnect = () => {
    if (!window.confirm(t('whatsapp.disconnect_confirm', 'Disconnect WhatsApp? Order updates stop going out on WhatsApp. Your Meta account is not changed.'))) return;
    run('disconnect', async () => {
      const res = await api.delete('/whatsapp').catch(() => null);
      if (!res?.success) { setMsg({ tone: 'error', text: res?.message || t('whatsapp.save_failed', 'Couldn’t save.') }); return; }
      setState({ connected: false });
      setMsg({ tone: 'info', text: t('whatsapp.disconnected', 'WhatsApp is disconnected.') });
    });
  };

  const toggleLang = (l) => setForm((f) => ({ ...f, languages: f.languages.includes(l) ? f.languages.filter((x) => x !== l) : [...f.languages, l] }));

  // Approved templates that were changed in WhatsApp Manager in a way Traseallo can't fill
  const problems = Object.entries({ ...EVENT_LABELS, ...BULK_LABELS }).flatMap(([ev, [lk, lf]]) => (state?.languages || ['en'])
    .filter((l) => state?.templates?.[`${ev}:${l}`]?.problem)
    .map((l) => ({ key: `${ev}:${l}`, label: t(lk, lf), lang: l, text: state.templates[`${ev}:${l}`].problem })));

  return (
    <div className={`stg-section wa${standalone ? ' wa--standalone' : ''}`}>
      {standalone ? (
        <div className="wa-intro">
          <p>{t('whatsapp.sub', 'Send order updates automatically from your own WhatsApp Business number. Meta bills you directly for each message.')}</p>
          {state?.connected && <span className="wa-chip is-ok"><CircleCheck size={14} aria-hidden="true" />{t('whatsapp.connected', 'Connected')}</span>}
        </div>
      ) : (
        <div className="stg-section-head">
          <div className="stg-section-icon wa-icon"><MessageCircle size={18} aria-hidden="true" /></div>
          <div>
            <div className="stg-section-title">{t('whatsapp.title', 'WhatsApp')}</div>
            <div className="stg-section-sub">{t('whatsapp.sub', 'Send order updates automatically from your own WhatsApp Business number. Meta bills you directly for each message.')}</div>
          </div>
          {state?.connected && <span className="wa-chip is-ok wa-head-chip"><CircleCheck size={14} aria-hidden="true" />{t('whatsapp.connected', 'Connected')}</span>}
        </div>
      )}

      {msg && <div className={`wa-msg is-${msg.tone}`} role={msg.tone === 'error' ? 'alert' : 'status'}>{msg.text}</div>}

      {loading ? (
        <p className="wa-muted">{t('whatsapp.loading', 'Loading…')}</p>
      ) : !state?.connected ? (
        <>
          <div className="wa-guide-bar">
            <button type="button" className="wa-guide-toggle" aria-expanded={guideOpen} onClick={() => setGuideOpen((o) => !o)}>
              <ChevronDown size={16} aria-hidden="true" className={guideOpen ? 'is-open' : ''} />
              {t('whatsapp.guide_title', 'How to get these 3 values from Meta (about 15 minutes)')}
            </button>
            <GuideLink t={t} i18n={i18n} />
          </div>
          {guideOpen && (
            <ol className="wa-guide">
              <li>
                <strong>{t('whatsapp.step1_t', 'Create a WhatsApp app.')}</strong>{' '}
                {t('whatsapp.step1', 'At Meta for Developers, click “Create app”, choose the use case “Connect with customers through WhatsApp” and select your business portfolio.')}{' '}
                <a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">{t('whatsapp.open', 'Open')} <ExternalLink size={12} aria-hidden="true" /></a>
              </li>
              <li>
                <strong>{t('whatsapp.step2_t', 'Add your business number.')}</strong>{' '}
                {t('whatsapp.step2', 'In the app, click “Start using the API” (WhatsApp › API Setup) and choose or create your WhatsApp Business account. Under “From”, choose “Add phone number”, enter your business name and number, and verify it with the code Meta sends. Use a number that isn’t on the WhatsApp app. Then copy the “Phone number ID” and “WhatsApp Business Account ID” shown under “From”.')}
              </li>
              <li>
                <strong>{t('whatsapp.step3_t', 'Create a permanent access token.')}</strong>{' '}
                {t('whatsapp.step3', 'In Business Settings › System users, click “Add” and create a system user with the Admin role. Click “Assign assets” and give it your app (“Manage app”) and your WhatsApp account (“Manage WhatsApp Business accounts”) with full control. Then click “Generate token”: choose your app, set the expiry to “Never”, tick whatsapp_business_messaging, whatsapp_business_management and business_management, and copy the token.')}{' '}
                <a href="https://business.facebook.com/latest/settings/system_users" target="_blank" rel="noopener noreferrer">{t('whatsapp.open', 'Open')} <ExternalLink size={12} aria-hidden="true" /></a>
              </li>
              <li>
                <strong>{t('whatsapp.step4_t', 'Add a payment method.')}</strong>{' '}
                {t('whatsapp.step4', 'In Business Settings › Accounts › WhatsApp accounts, choose your account, open the “Settings” tab and click “Payment settings” to add a credit or debit card. Meta charges you per message.')}{' '}
                <a href="https://business.facebook.com/latest/settings" target="_blank" rel="noopener noreferrer">{t('whatsapp.open', 'Open')} <ExternalLink size={12} aria-hidden="true" /></a>
              </li>
            </ol>
          )}

          <form className="wa-form" onSubmit={connect}>
            <div className="stg-grid">
              <div className="stg-field">
                <label htmlFor="wa-phone-id">{t('whatsapp.phone_id', 'Phone number ID')}</label>
                <input id="wa-phone-id" inputMode="numeric" autoComplete="off" value={form.phone_number_id}
                  onChange={(e) => setForm((f) => ({ ...f, phone_number_id: e.target.value.trim() }))} placeholder="123456789012345" required />
              </div>
              <div className="stg-field">
                <label htmlFor="wa-waba-id">{t('whatsapp.waba_id', 'WhatsApp Business Account ID')}</label>
                <input id="wa-waba-id" inputMode="numeric" autoComplete="off" value={form.waba_id}
                  onChange={(e) => setForm((f) => ({ ...f, waba_id: e.target.value.trim() }))} placeholder="109876543210987" required />
              </div>
              <div className="stg-field stg-span-full">
                <label htmlFor="wa-token">{t('whatsapp.token', 'Permanent access token')}</label>
                <div className="wa-token">
                  <input id="wa-token" type={showToken ? 'text' : 'password'} autoComplete="off" spellCheck={false} value={form.access_token}
                    onChange={(e) => setForm((f) => ({ ...f, access_token: e.target.value.trim() }))} placeholder="EAAG…" required />
                  <button type="button" className="wa-eye" onClick={() => setShowToken((v) => !v)}
                    aria-label={showToken ? t('settings.hide_password', 'Hide password') : t('settings.show_password', 'Show password')}>
                    {showToken ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                  </button>
                </div>
                <span className="wa-hint">{t('whatsapp.token_hint', 'Stored encrypted. It is never shown again, and only used to send your order messages.')}</span>
              </div>
              <div className="stg-field">
                <label htmlFor="wa-pin">{t('whatsapp.pin', '6-digit PIN')}</label>
                <input id="wa-pin" ref={pinRef} inputMode="numeric" autoComplete="off" maxLength={6} dir="ltr" value={form.pin}
                  aria-invalid={!!pinError} aria-describedby="wa-pin-hint"
                  onChange={(e) => { setPinError(''); setForm((f) => ({ ...f, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })); }} placeholder="••••••" />
                {pinError && <span className="wa-pin-error" role="alert">{pinError}</span>}
              </div>
              <div className="stg-field wa-pin-hint">
                <span className="wa-hint" id="wa-pin-hint">{t('whatsapp.pin_hint', 'The two-step verification PIN of this number. We use it to register the number with Meta’s API (Meta has no button for this). New number: choose any 6 digits and keep them safe. If the number already has a PIN, enter that one.')}</span>
              </div>
            </div>
            <fieldset className="wa-langs">
              <legend>{t('whatsapp.langs', 'Message languages')}</legend>
              {Object.entries(LANG_LABEL).map(([l, label]) => (
                <label key={l} className="wa-check"><input type="checkbox" checked={form.languages.includes(l)} onChange={() => toggleLang(l)} />{label}</label>
              ))}
            </fieldset>
            <button type="submit" className="stg-btn-primary" disabled={busy === 'connect' || !form.languages.length}>
              {busy === 'connect' ? <><span className="stg-spin" />{t('whatsapp.connecting', 'Checking with Meta…')}</> : <><MessageCircle size={16} aria-hidden="true" />{t('whatsapp.connect', 'Connect WhatsApp')}</>}
            </button>
          </form>
        </>
      ) : (
        <>
          <div className="wa-number">
            <div>
              <div className="wa-number__name">{state.verified_name || t('whatsapp.your_number', 'Your number')}</div>
              <div className="wa-number__phone">{state.display_phone}</div>
            </div>
            {state.quality_rating && <span className={`wa-chip ${state.quality_rating === 'GREEN' ? 'is-ok' : state.quality_rating === 'RED' ? 'is-bad' : 'is-wait'}`}>{t('whatsapp.quality', 'Quality')}: {state.quality_rating.toLowerCase()}</span>}
            <button type="button" className="stg-btn-ghost wa-disconnect" onClick={disconnect} disabled={!!busy}><Unlink size={15} aria-hidden="true" />{t('whatsapp.disconnect', 'Disconnect')}</button>
          </div>
          {state.last_error && <div className="wa-msg is-error" role="alert">{state.last_error}</div>}

          <div className="stg-toggle-row">
            <div className="stg-toggle-label">
              <strong>{t('whatsapp.auto', 'Send WhatsApp messages automatically')}</strong>
              <span>{t('whatsapp.auto_sub', 'To the recipient’s phone on each order, from your number')}</span>
            </div>
            <Switch on={state.enabled} onChange={(v) => saveOptions({ enabled: v })} label={t('whatsapp.auto', 'Send WhatsApp messages automatically')} disabled={!!busy} />
          </div>

          {/* Customer replies (release A): Meta's webhook for this number */}
          <WhatsAppReplies state={state} onChanged={() => load(false)} />

          {onOpenTab && (
            <div className="wa-own-text">
              <span>{t('whatsapp.own_text', 'Write these messages in your own words and in any language your customers use.')}</span>
              <button type="button" className="stg-btn-ghost" onClick={() => onOpenTab('wa_messages')}>{t('whatsapp.open_messages', 'Open WhatsApp messages')}</button>
            </div>
          )}
          <div className="wa-events">
            {Object.entries(EVENT_LABELS).map(([ev, [lk, lf, sk, sf]]) => (
              <div key={ev} className="wa-event">
                <Switch on={state.events?.[ev] !== false} label={t(lk, lf)} disabled={!!busy || !state.enabled}
                  onChange={(v) => saveOptions({ events: { ...state.events, [ev]: v } })} />
                <div className="wa-event__text">
                  <strong>{t(lk, lf)}</strong>
                  <span>{t(sk, sf)}</span>
                </div>
                <div className="wa-event__status">
                  {(state.languages || ['en']).map((l) => (
                    <span key={l} className="wa-event__lang">{langLabel(l)} <TemplateStatus info={state.templates?.[`${ev}:${l}`]} t={t} /></span>
                  ))}
                </div>
              </div>
            ))}
            {(state.bulk_events || []).filter((ev) => BULK_LABELS[ev]).map((ev) => {
              const [lk, lf, sk, sf] = BULK_LABELS[ev];
              return (
                <div key={ev} className="wa-event">
                  <span className="wa-event__bulk" aria-hidden="true"><Send size={15} /></span>
                  <div className="wa-event__text">
                    <strong>{t(lk, lf)}</strong>
                    <span>{t(sk, sf)}</span>
                  </div>
                  <div className="wa-event__status">
                    {(state.languages || ['en']).map((l) => (
                      <span key={l} className="wa-event__lang">{langLabel(l)} <TemplateStatus info={state.templates?.[`${ev}:${l}`]} t={t} /></span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          {problems.length > 0 && (
            <div className="wa-problems" role="alert">
              {problems.map(({ key, label, lang, text }) => (
                <p key={key}><CircleX size={14} aria-hidden="true" /><span><strong>{label} · {langLabel(lang)}:</strong> {text}</span></p>
              ))}
            </div>
          )}

          <div className="wa-actions">
            {(state.languages || []).length > 1 && (
              <label className="wa-select">
                {t('whatsapp.send_in', 'Send messages in')}
                <select value={state.default_language} onChange={(e) => saveOptions({ default_language: e.target.value })} disabled={!!busy}>
                  {state.languages.map((l) => <option key={l} value={l}>{langLabel(l)}</option>)}
                </select>
              </label>
            )}
            <button type="button" className="stg-btn-ghost" onClick={() => run('refresh', () => load(true))} disabled={!!busy}>
              <RefreshCw size={15} aria-hidden="true" className={busy === 'refresh' ? 'wa-spin' : ''} />{t('whatsapp.check', 'Check approval')}
            </button>
            <button type="button" className="stg-btn-ghost" onClick={recreate} disabled={!!busy}>{t('whatsapp.recreate', 'Create missing templates')}</button>
          </div>

          <form className="wa-test" onSubmit={sendTest}>
            <label htmlFor="wa-test-to">{t('whatsapp.test_label', 'Send a test message to')}</label>
            <input id="wa-test-to" type="tel" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="+971 50 123 4567" required />
            <button type="submit" className="stg-btn-primary" disabled={busy === 'test'}>
              {busy === 'test' ? <span className="stg-spin" /> : <Send size={15} aria-hidden="true" />}{t('whatsapp.test', 'Send test')}
            </button>
          </form>
          <p className="wa-note"><Info size={14} aria-hidden="true" />
            {t('whatsapp.note', 'Messages go to the recipient phone on the order. Numbers without a country code are treated as numbers in your company’s country.')}
          </p>
          <div className="wa-guide-bar wa-guide-bar--end"><GuideLink t={t} i18n={i18n} /></div>
        </>
      )}
    </div>
  );
}
