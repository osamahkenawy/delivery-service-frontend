/**
 * Dispatch › Chats (release A, Figma W3 479:9137): customers' WhatsApp messages to the company's number. Needs reply
 * (oldest waiting first), Answered, All chats; a chat opens its conversation beside the list, and Open order opens the
 * order panel. Backend: GET /api/whatsapp/inbox/chats (routes/whatsapp-inbox.js); live on 'whatsapp:chat'.
 */
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChatBubbleEmpty } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { connectSocket } from '../../lib/socketClient';
import ChatThread from '../whatsapp/ChatThread';
import './DispatchChats.css';

const STATES = ['needs_reply', 'answered', 'all'];
const ago = (v, t) => {
  if (!v) return '';
  const d = new Date(String(v).replace(' ', 'T') + (String(v).includes('Z') ? '' : 'Z'));
  const m = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  if (m < 60) return t('chats.min', { n: m, defaultValue: '{{n}} min' });
  if (m < 1440) return t('chats.hours', { n: Math.round(m / 60), defaultValue: '{{n}} h' });
  return t('chats.days', { n: Math.round(m / 1440), defaultValue: '{{n}} d' });
};

export default function DispatchChats({ onOpenOrder, onCounts }) {
  const { t } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const [state, setState] = useState('needs_reply');
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);
  const countsTo = useRef(onCounts); // the host passes a new function each render: kept out of load's dependencies
  countsTo.current = onCounts;

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/whatsapp/inbox/chats?state=${state}`);
      if (res?.success) { setData(res.data); countsTo.current?.(res.data.counts); }
    } catch { /* the list keeps what it shows; the next event or tab change loads again */ }
  }, [state]);
  useEffect(() => { load(); }, [load]);
  // Every message and receipt of the company emits 'whatsapp:chat': a burst (a bulk send's receipts) reloads the list once
  useEffect(() => {
    if (!tenant?.id) return undefined;
    const s = connectSocket(tenant.id);
    if (!s) return undefined;
    let timer = null;
    const on = (e) => { if (e?.direction === 'status') return; clearTimeout(timer); timer = setTimeout(load, 1000); };
    s.on('whatsapp:chat', on);
    return () => { clearTimeout(timer); s.off('whatsapp:chat', on); };
  }, [tenant?.id, load]);

  const label = { needs_reply: t('chats.needs_reply', 'Needs reply'), answered: t('chats.answered', 'Answered'), all: t('chats.all', 'All chats') };
  const chats = data?.chats || [];
  return (
    <div className="dch">
      <section className="dch-list" aria-label={t('chats.title', 'Chats')}>
        <div className="dch-tabs" role="tablist">
          {STATES.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={state === s} className={state === s ? 'on' : ''} onClick={() => setState(s)}>
              {label[s]} <span className="dch-n">{data?.counts?.[s] ?? 0}</span>
            </button>
          ))}
        </div>
        {!data ? <p className="dch-muted">{t('chats.loading', 'Loading…')}</p>
          : !chats.length ? (
            <div className="dch-empty"><ChatBubbleEmpty width={22} height={22} aria-hidden="true" />
              <span>{state === 'needs_reply' ? t('chats.none_waiting', 'Nobody is waiting for a reply.') : t('chats.none', 'No chats yet. When customers write to your WhatsApp number, they show here.')}</span>
            </div>
          ) : chats.map((c) => (
            <button key={c.wa_id} type="button" className={`dch-card${open === c.wa_id ? ' is-on' : ''}`} onClick={() => setOpen(c.wa_id)}>
              <span className="dch-card__top">{c.name ? <strong dir="auto">{c.name}</strong> : <strong dir="ltr">+{c.wa_id}</strong>}<time>{ago(c.needs_reply ? c.needs_reply_since : c.last_in_at, t)}</time></span>
              {c.order_number && <span className="dch-card__order"><bdi>{c.order_number}</bdi>{c.order_status ? ` · ${t(`orders.status.${c.order_status}`, c.order_status.replace(/_/g, ' '))}` : ''}</span>}
              <span className="dch-card__text" dir="auto">{c.last_dir === 'out' ? `${t('chats.you', 'You')}: ` : ''}{c.last_text || ''}</span>
              <span className={`dch-chip ${c.needs_reply ? 'is-wait' : c.window?.open ? 'is-ok' : ''}`}>
                {c.needs_reply ? t('chats.waiting_for', { t: ago(c.needs_reply_since, t), defaultValue: 'Needs reply · {{t}}' })
                  : c.answered_by_name ? t('chats.answered_by', { name: c.answered_by_name, defaultValue: 'Answered by {{name}}' })
                    : c.window?.open ? t('chats.answered', 'Answered') : t('chats.window_closed', 'Window closed · Follow up')}
                {c.unread > 0 && <em>{c.unread}</em>}
              </span>
            </button>
          ))}
        <p className="dch-foot">{t('chats.foot', 'Customers write to your WhatsApp number. Replies here go from that number.')}</p>
      </section>
      <section className="dch-thread" aria-label={t('chats.conversation', 'Conversation')}>
        {open ? <ChatThread key={open} waId={open} onOpenOrder={(o) => onOpenOrder?.(o)} onChanged={load} />
          : <p className="dch-muted dch-pick">{t('chats.pick', 'Choose a chat to read and reply.')}</p>}
      </section>
    </div>
  );
}
