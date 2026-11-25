/**
 * One WhatsApp conversation with a customer (release A, Figma W3 479:9137): the automatic messages, what the customer
 * wrote or shared (text, button taps, locations with "Use as delivery location", photos and voice notes), the team's
 * answers, the 24 hour reply window and the reply box. Used by the order panel's Chat tab and Dispatch › Chats.
 * Backend: /api/whatsapp/inbox (routes/whatsapp-inbox.js). Live: the 'whatsapp:chat' socket event reloads it.
 */
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Send, MapPin, DoubleCheck, Check, Clock, WarningTriangle, Refresh, MediaImage, SoundHigh, Page, ChatBubbleEmpty } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { connectSocket } from '../../lib/socketClient';
import './ChatThread.css';

const time = (v, lang) => {
  const d = new Date(String(v).replace(' ', 'T') + (String(v).includes('Z') || String(v).includes('+') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date().toDateString() === d.toDateString();
  return new Intl.DateTimeFormat(lang, today ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
};
const left = (iso) => {
  const ms = new Date(iso).getTime() - Date.now();
  return ms > 0 ? Math.max(1, Math.round(ms / 3600000)) : 0;
};

/** orderId: the order panel's order (its customer's chat); waId: a chat chosen in Dispatch › Chats */
export default function ChatThread({ orderId = null, waId = null, onOpenOrder, onChanged }) {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const [chat, setChat] = useState(null);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const end = useRef(null);
  // The chat this component shows now: a slow answer for a chat opened before is dropped
  const want = useRef('');

  const load = useCallback(async () => {
    const key = orderId ? `o:${orderId}` : `w:${waId}`;
    want.current = key;
    try {
      const res = await api.get(orderId ? `/whatsapp/inbox/orders/${orderId}` : `/whatsapp/inbox/chats/${waId}`);
      if (want.current !== key) return;
      if (res?.success) setChat(res.data);
      else setMsg({ tone: 'error', text: res?.message || t('chat.load_failed', 'The chat didn’t load.') });
    } catch {
      if (want.current === key) setMsg({ tone: 'error', text: t('chat.load_failed', 'The chat didn’t load.') });
    } finally {
      if (want.current === key) setLoading(false);
    }
  }, [orderId, waId, t]);
  useEffect(() => { setLoading(true); setChat(null); setMsg(null); load(); }, [load]);
  // New messages and receipts arrive live on the company's room (lib/whatsapp-inbox.js emits 'whatsapp:chat' with the
  // contact's id only). A burst (a bulk send's receipts) reloads once.
  const contactId = chat?.contact_id || null;
  const hasPhone = !!chat?.wa_id;
  useEffect(() => {
    if (!tenant?.id || !hasPhone) return undefined;
    const s = connectSocket(tenant.id);
    if (!s) return undefined;
    let timer = null;
    // No conversation yet (contact_id null): the first message from anyone may be this customer's
    const on = (e) => {
      if (contactId ? e?.contact_id !== contactId : e?.direction !== 'in') return;
      clearTimeout(timer); timer = setTimeout(load, 1000);
    };
    s.on('whatsapp:chat', on);
    return () => { clearTimeout(timer); s.off('whatsapp:chat', on); };
  }, [tenant?.id, contactId, hasPhone, load]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [chat?.messages?.length]);

  const reply = async (e) => {
    e?.preventDefault();
    if (!text.trim() || !chat?.wa_id) return;
    setBusy('reply'); setMsg(null);
    try {
      const res = await api.post(`/whatsapp/inbox/chats/${chat.wa_id}/reply`, { text: text.trim(), order_id: orderId || undefined });
      if (res?.success) {
        setText(''); setChat(res.data.chat);
        if (res.data.waiting) setMsg({ tone: 'info', text: res.data.follow_up_sent
          ? t('chat.waiting_sent', 'More than 24 hours since they last wrote: we sent your Follow up message. Your answer goes out when they tap Show reply.')
          : t('chat.waiting_more', 'Your answer waits with the others. It goes out when they tap Show reply or write to you.') });
        onChanged?.();
      } else setMsg({ tone: 'error', text: res?.message || t('chat.send_failed', 'Not sent. Try again.') });
    } catch {
      setMsg({ tone: 'error', text: t('chat.send_failed', 'Not sent. Try again.') });
    } finally { setBusy(''); }
  };
  const done = async () => {
    setBusy('done');
    try {
      const res = await api.post(`/whatsapp/inbox/chats/${chat.wa_id}/done`);
      if (res?.success) { await load(); onChanged?.(); } else setMsg({ tone: 'error', text: res?.message || t('chat.send_failed', 'Not sent. Try again.') });
    } catch {
      setMsg({ tone: 'error', text: t('chat.send_failed', 'Not sent. Try again.') });
    } finally { setBusy(''); }
  };
  const useLoc = async (m) => {
    const target = orderId || m.order_id;
    if (!target) { setMsg({ tone: 'error', text: t('chat.no_order', 'Open the order this location is for first.') }); return; }
    setBusy(`loc:${m.id}`); setMsg(null);
    try {
      const res = await api.post(`/whatsapp/inbox/messages/${m.id}/use-location`, { order_id: target });
      if (res?.success) {
        setMsg({ tone: 'ok', text: res.data.zone_changed
          ? t('chat.loc_used_zone', 'The order’s pin moved to this location, and its zone changed. Check the fee in Edit order.')
          : t('chat.loc_used', 'The order’s pin moved to this location.') });
        onChanged?.();
      } else setMsg({ tone: 'error', text: res?.message || t('chat.send_failed', 'Not sent. Try again.') });
    } catch {
      setMsg({ tone: 'error', text: t('chat.send_failed', 'Not sent. Try again.') });
    } finally { setBusy(''); }
  };
  const media = async (id) => {
    setMsg(null);
    const err = await openMedia(id);
    if (err) setMsg({ tone: 'error', text: err === 'big' ? t('chat.media_big', 'This file is too big to open here. Ask the customer to send it smaller.') : t('chat.media_failed', 'This file didn’t open. Try again, or ask the customer to send it again.') });
  };

  if (loading) return <div className="cht"><p className="cht-muted">{t('chat.loading', 'Loading…')}</p></div>;
  if (!chat?.wa_id) return <div className="cht"><p className="cht-muted">{msg?.text || t('chat.no_phone', 'This order has no WhatsApp number we can use.')}</p></div>;
  const lang = i18n.language;
  const win = chat.window || {};
  // "Open order": the order this conversation is about (the last one a message was tied to), else the newest
  const order = (chat.orders || []).find((o) => o.id === chat.last_order_id) || chat.orders?.[0] || null;
  return (
    <div className="cht">
      {!chat.replies_on && (
        <p className="cht-note"><WarningTriangle width={14} height={14} aria-hidden="true" />{t('chat.replies_off', 'Customer replies are off. Turn them on in Settings › WhatsApp to see what customers write.')}</p>
      )}
      <div className="cht-list" aria-live="polite">
        {!chat.messages.length && <p className="cht-muted cht-empty"><ChatBubbleEmpty width={18} height={18} aria-hidden="true" />{t('chat.empty', 'No WhatsApp messages with this customer yet.')}</p>}
        {chat.messages.map((m) => (
          <div key={m.id} className={`cht-row is-${m.direction}`}>
            <div className={`cht-bubble kind-${m.kind}${m.status === 'failed' ? ' is-failed' : ''}`}>
              {m.kind === 'template' && <span className="cht-tag">{t(`waMsg.ev.${m.payload?.event}`, String(m.payload?.event || '').replace(/_/g, ' '))} · {t('chat.automatic', 'sent automatically')}</span>}
              {m.direction === 'out' && m.kind !== 'template' && m.user_name && <span className="cht-tag">{m.user_name}</span>}
              {m.kind === 'button' && <span className="cht-tag">{t('chat.tapped', 'Tapped a button')}</span>}
              {m.kind === 'location' ? (
                <div className="cht-loc">
                  <a href={`https://www.google.com/maps?q=${m.payload?.lat},${m.payload?.lng}`} target="_blank" rel="noopener noreferrer"><MapPin width={15} height={15} aria-hidden="true" />{m.body || t('chat.location', 'Shared a location')}</a>
                  <button type="button" className="cht-btn" disabled={!!busy} onClick={() => useLoc(m)}>{busy === `loc:${m.id}` ? '…' : t('chat.use_location', 'Use as delivery location')}</button>
                </div>
              ) : ['image', 'video', 'audio', 'document', 'sticker'].includes(m.kind) ? (
                <a className="cht-media" href={`/api/whatsapp/inbox/media/${m.id}`} target="_blank" rel="noopener noreferrer"
                  onClick={(e) => { e.preventDefault(); media(m.id); }}>
                  {m.kind === 'image' || m.kind === 'sticker' ? <MediaImage width={15} height={15} /> : m.kind === 'audio' ? <SoundHigh width={15} height={15} /> : <Page width={15} height={15} />}
                  {t(`chat.media.${m.kind}`, m.kind)}{m.body ? `: ${m.body}` : ''}
                </a>
              ) : m.kind === 'unsupported' ? <p className="cht-text cht-muted">{t('chat.unsupported', 'A message WhatsApp doesn’t show here. Ask them to send it as text.')}</p>
                : <p className="cht-text" dir="auto">{m.body}</p>}
              <span className="cht-meta">
                {time(m.created_at, lang)}
                {m.direction === 'out' && <Status m={m} t={t} />}
              </span>
              {m.status === 'failed' && m.error && <span className="cht-err">{m.error}</span>}
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      {msg && <p className={`cht-msg is-${msg.tone}`} role={msg.tone === 'error' ? 'alert' : 'status'}>{msg.text}</p>}
      <div className="cht-bar">
        <span className={`cht-window${win.open ? ' is-open' : ''}`}>
          {win.open ? t('chat.window_open', { h: left(win.closes_at), defaultValue: 'Reply window open · {{h}} h left' }) : t('chat.window_closed', 'More than 24 hours: your answer waits for their Show reply tap')}
        </span>
        {chat.needs_reply && <button type="button" className="cht-link" onClick={done} disabled={!!busy}>{t('chat.done', 'No reply needed')}</button>}
        {onOpenOrder && order && <button type="button" className="cht-link" onClick={() => onOpenOrder(order)}>{t('chat.open_order', 'Open order')} <bdi>{order.order_number}</bdi></button>}
        <button type="button" className="cht-link" onClick={load} aria-label={t('chat.refresh', 'Refresh')}><Refresh width={14} height={14} /></button>
      </div>
      <form className="cht-reply" onSubmit={reply}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={4096} dir="auto"
          placeholder={t('chat.reply_ph', 'Write a reply…')} aria-label={t('chat.reply_ph', 'Write a reply…')}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) reply(e); }} />
        <button type="submit" className="cht-send" disabled={!text.trim() || !!busy}><Send width={15} height={15} aria-hidden="true" />{busy === 'reply' ? '…' : t('chat.send', 'Send')}</button>
      </form>
      <p className="cht-hint">{t('chat.hint', 'Goes from your WhatsApp number. Free text works within 24 hours of the customer’s last message; after that we send your Follow up message first.')}</p>
    </div>
  );
}

function Status({ m, t }) {
  if (m.status === 'waiting') return <span className="cht-st" title={t('chat.st.waiting', 'Waits for Show reply')}><Clock width={12} height={12} /></span>;
  if (m.status === 'failed') return <span className="cht-st is-bad" title={t('chat.st.failed', 'Not delivered')}><WarningTriangle width={12} height={12} /></span>;
  if (m.status === 'read') return <span className="cht-st is-read" title={t('chat.st.read', 'Read')}><DoubleCheck width={13} height={13} /></span>;
  if (m.status === 'delivered') return <span className="cht-st" title={t('chat.st.delivered', 'Delivered')}><DoubleCheck width={13} height={13} /></span>;
  return <span className="cht-st" title={t('chat.st.sent', 'Sent')}><Check width={13} height={13} /></span>;
}

/** Photos and files come through the backend with the signed-in user's token. The tab opens on the click itself (a tab
 * opened after the download is blocked as a popup), then shows the file. Returns null, 'big' or 'failed'. */
async function openMedia(id) {
  const w = window.open('', '_blank');
  try {
    const token = localStorage.getItem('crm_token');
    const base = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
    const res = await fetch(`${base}/whatsapp/inbox/media/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { w?.close(); return res.status === 413 ? 'big' : 'failed'; }
    const url = URL.createObjectURL(await res.blob());
    if (w) { w.opener = null; w.location.href = url; } else window.location.assign(url);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return null;
  } catch {
    w?.close();
    return 'failed';
  }
}
