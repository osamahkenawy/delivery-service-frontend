/**
 * Settings › Customer messages › Messages (release T, Figma "Simplify · WhatsApp agent" W1 479:8845 and W2 481:703):
 * every WhatsApp message in every language the company uses, with Meta's status per language, and the editor
 * where the company writes its own text. Saving sends a new version to Meta; the version customers get keeps
 * sending until Meta approves the new one (D203). Backend: /api/whatsapp/messages, /api/whatsapp/languages
 * (lib/whatsapp-editor.js). Fields are chips in the text and {customer_name} tokens on the wire.
 */
import { forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { CircleCheck, CircleX, Clock, Plus, X, Search, Info, Loader2, RotateCcw, Send, Sparkles } from 'lucide-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { waLangName, waLangShort, isRtlCode, uiToWa } from '../../lib/waLanguages';
import './WhatsAppConnect.css';
import './WhatsAppMessages.css';

const EVENTS = {
  order_received: ['waMsg.ev.order_received', 'Order received', 'waMsg.ev.order_received_sub', 'When the order is created'],
  on_the_way: ['waMsg.ev.on_the_way', 'On the way', 'waMsg.ev.on_the_way_sub', 'When the driver leaves for the customer'],
  delivered: ['waMsg.ev.delivered', 'Delivered', 'waMsg.ev.delivered_sub', 'When it is delivered'],
  not_delivered: ['waMsg.ev.not_delivered', 'Not delivered', 'waMsg.ev.not_delivered_sub', 'When a delivery fails'],
  delivery_date: ['waMsg.ev.delivery_date', 'Delivery day', 'waMsg.ev.delivery_date_sub', 'Sent by you from Orders › WhatsApp'],
  follow_up: ['waMsg.ev.follow_up', 'Follow up', 'waMsg.ev.follow_up_sub', 'A team reply after the 24 hour reply window closed'],
};
const FIELD_LABELS = {
  customer_name: ['waMsg.field.customer_name', 'Customer name'],
  order_number: ['waMsg.field.order_number', 'Order number'],
  company_name: ['waMsg.field.company_name', 'Company name'],
  merchant_name: ['waMsg.field.merchant_name', 'Shipper name'],
  delivery_day: ['waMsg.field.delivery_day', 'Delivery day'],
  delivery_address: ['waMsg.field.delivery_address', 'Delivery address'],
  cash_to_collect: ['waMsg.field.cash_to_collect', 'Cash to collect'],
  driver_name: ['waMsg.field.driver_name', 'Driver name'],
};
const BUTTON_LABELS = {
  track: ['waMsg.btn.track', 'Track your order', 'waMsg.btn.track_sub', 'Opens your tracking page for this order'],
  talk: ['waMsg.btn.talk', 'Talk to us', 'waMsg.btn.talk_sub', 'Opens a chat with your team'],
  call: ['waMsg.btn.call', 'Call us', 'waMsg.btn.call_sub', 'Calls the number you set here'],
  show_reply: ['waMsg.btn.show_reply', 'Show reply', 'waMsg.btn.show_reply_sub', 'The waiting reply is sent when the customer taps it'],
  link: ['waMsg.btn.link', 'Website', 'waMsg.btn.link_sub', 'A website button made in WhatsApp Manager'],
};
const MAX_BODY = 1024;

/* ── The same checks the server makes (lib/whatsapp-messages.js checkContent), for live feedback ── */
const TOKEN = /\{([a-z_]+)\}/g;
const LINK = /(https?:\/\/|www\.)\S+/i;
export function checkLocal(c, event, repliesOn) {
  const out = [];
  const body = (c.body || '').trim();
  if (!body) out.push('BODY_EMPTY');
  if (compiledLength(body) > MAX_BODY) out.push('BODY_TOO_LONG');
  const tokens = [...body.matchAll(TOKEN)].map((m) => m[1]);
  if (tokens.some((f) => !FIELD_LABELS[f])) out.push('FIELD_UNKNOWN');
  if (/^\{[a-z_]+\}/.test(body)) out.push('FIELD_AT_START');
  if (/\{[a-z_]+\}$/.test(body)) out.push('FIELD_AT_END');
  if (/\}\s*\{/.test(body)) out.push('FIELDS_TOGETHER');
  if (body && !body.replace(TOKEN, '').replace(/[\s\p{P}]/gu, '')) out.push('ONLY_FIELDS');
  if (LINK.test(body) || LINK.test(c.footer || '')) out.push('LINK_IN_TEXT');
  if (c.header?.type === 'text') {
    if (!c.header.text?.trim()) out.push('HEADER_EMPTY');
    if ((c.header.text || '').length > 60) out.push('HEADER_TOO_LONG');
    if (/[{}]/.test(c.header.text || '')) out.push('HEADER_HAS_FIELD');
  }
  if ((c.footer || '').length > 60) out.push('FOOTER_TOO_LONG');
  if (/[{}]/.test(c.footer || '')) out.push('FOOTER_HAS_FIELD');
  if (c.buttons.length > 3) out.push('BUTTON_TOO_MANY');
  if (c.buttons.filter((b) => b.kind === 'track' || b.kind === 'link').length > 2 || c.buttons.filter((b) => b.kind === 'call').length > 1) out.push('BUTTON_KINDS');
  const seen = new Set();
  for (const b of c.buttons) {
    if (!b.text?.trim() || b.text.trim().length > 25) out.push('BUTTON_TEXT');
    if (seen.has(b.text.trim().toLowerCase())) out.push('BUTTON_SAME');
    seen.add(b.text.trim().toLowerCase());
    if (b.kind === 'call' && !/^\+?\d{8,15}$/.test(String(b.phone || '').replace(/[^\d+]/g, ''))) out.push('CALL_PHONE');
  }
  if (event === 'follow_up' && !c.buttons.some((b) => b.kind === 'show_reply')) out.push('NEEDS_SHOW_REPLY');
  if (!repliesOn && c.buttons.some((b) => b.kind === 'talk')) out.push('TALK_NEEDS_REPLIES');
  return [...new Set(out)];
}
/** Meta counts each field as {{n}} */
const compiledLength = (body) => String(body || '').replace(TOKEN, '{{1}}').length;

const CHECK_TEXT = {
  BODY_EMPTY: ['waMsg.check.BODY_EMPTY', 'Write the message.'],
  BODY_TOO_LONG: ['waMsg.check.BODY_TOO_LONG', 'The message can be up to 1,024 characters.'],
  FIELD_UNKNOWN: ['waMsg.check.FIELD_UNKNOWN', 'Use the field buttons to add fields.'],
  FIELD_AT_START: ['waMsg.check.FIELD_AT_START', 'The message can’t start with a field. Put a word before it.'],
  FIELD_AT_END: ['waMsg.check.FIELD_AT_END', 'The message can’t end with a field. Put a word or a full stop after it.'],
  FIELDS_TOGETHER: ['waMsg.check.FIELDS_TOGETHER', 'Two fields can’t sit next to each other. Put a word between them.'],
  ONLY_FIELDS: ['waMsg.check.ONLY_FIELDS', 'The message needs some words, not only fields.'],
  LINK_IN_TEXT: ['waMsg.check.LINK_IN_TEXT', 'No links in the text. Use the Track your order button for the tracking link.'],
  HEADER_EMPTY: ['waMsg.check.HEADER_EMPTY', 'Write the top line, or choose None.'],
  HEADER_TOO_LONG: ['waMsg.check.HEADER_TOO_LONG', 'The top line can be up to 60 characters.'],
  HEADER_HAS_FIELD: ['waMsg.check.HEADER_HAS_FIELD', 'The top line can’t have fields.'],
  FOOTER_TOO_LONG: ['waMsg.check.FOOTER_TOO_LONG', 'The small text can be up to 60 characters.'],
  FOOTER_HAS_FIELD: ['waMsg.check.FOOTER_HAS_FIELD', 'The small text can’t have fields.'],
  BUTTON_TOO_MANY: ['waMsg.check.BUTTON_TOO_MANY', 'Up to 3 buttons.'],
  BUTTON_KINDS: ['waMsg.check.BUTTON_KINDS', 'Up to 2 website buttons and 1 call button.'],
  BUTTON_TEXT: ['waMsg.check.BUTTON_TEXT', 'Button text must be 1 to 25 characters.'],
  BUTTON_SAME: ['waMsg.check.BUTTON_SAME', 'Two buttons have the same text.'],
  CALL_PHONE: ['waMsg.check.CALL_PHONE', 'Add the phone number for Call us, with its country code.'],
  NEEDS_SHOW_REPLY: ['waMsg.check.NEEDS_SHOW_REPLY', 'This message needs its Show reply button.'],
  TALK_NEEDS_REPLIES: ['waMsg.check.TALK_NEEDS_REPLIES', 'Talk to us needs customer replies turned on in Settings › WhatsApp.'],
  LOGO: ['waMsg.check.LOGO', 'Add a JPG or PNG logo in Company and country first.'],
};
// The checks shown green when they pass
const SHOWN_CHECKS = [
  ['FIELDS', ['FIELD_AT_START', 'FIELD_AT_END', 'FIELDS_TOGETHER', 'FIELD_UNKNOWN'], 'waMsg.ok.fields', 'Fields sit inside the text, not at the start or end'],
  ['LINKS', ['LINK_IN_TEXT'], 'waMsg.ok.links', 'No links except Track your order'],
  ['LENGTH', ['BODY_TOO_LONG', 'HEADER_TOO_LONG', 'FOOTER_TOO_LONG', 'BUTTON_TEXT'], 'waMsg.ok.length', 'Text and buttons are within WhatsApp’s lengths'],
  ['UTILITY', [], 'waMsg.ok.utility', 'Keep it an order update (no offers), so Meta keeps it a Utility message'],
];

/* ── Text with field chips ──────────────────────────────────── */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function toHtml(value, label) {
  return String(value || '').split(/(\{[a-z_]+\})/g).map((part) => {
    const m = /^\{([a-z_]+)\}$/.exec(part);
    if (m && FIELD_LABELS[m[1]]) return `<span class="wam-pill" contenteditable="false" data-field="${m[1]}">${esc(label(m[1]))}</span>`;
    return esc(part).replace(/\n/g, '<br>');
  }).join('');
}
function fromDom(root) {
  let out = '';
  const walk = (node, top) => {
    node.childNodes.forEach((n, i) => {
      if (n.nodeType === 3) out += n.textContent.replace(/ /g, ' ');
      else if (n.nodeName === 'BR') out += '\n';
      else if (n.dataset?.field) out += `{${n.dataset.field}}`;
      else if (n.nodeName === 'DIV' || n.nodeName === 'P') { if (top && i > 0) out += '\n'; walk(n, false); }
      else walk(n, false);
    });
  };
  walk(root, true);
  return out;
}

const FieldText = forwardRef(function FieldText({ value, onChange, label, dir, resetKey, id, describedBy }, ref) {
  const el = useRef(null);
  const caret = useRef(null); // where the cursor last was in the text; a field goes there, else at the end
  useEffect(() => { if (el.current) { el.current.innerHTML = toHtml(value, label); caret.current = null; } }, [resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && el.current?.contains(sel.getRangeAt(0).commonAncestorContainer)) caret.current = sel.getRangeAt(0).cloneRange();
  };
  useImperativeHandle(ref, () => ({
    insert(field) {
      const root = el.current; if (!root) return;
      const pill = document.createElement('span');
      pill.className = 'wam-pill'; pill.contentEditable = 'false'; pill.dataset.field = field; pill.textContent = label(field);
      const space = document.createTextNode(' ');
      let range = caret.current && root.contains(caret.current.commonAncestorContainer) ? caret.current : null;
      if (!range) { range = document.createRange(); range.selectNodeContents(root); range.collapse(false); }
      root.focus();
      const sel = window.getSelection();
      // A space before the field when the text right before it is a word
      const before = range.cloneRange(); before.setStart(root, 0);
      const lead = before.toString() && !/\s$/.test(before.toString()) ? document.createTextNode(' ') : null;
      range.deleteContents();
      range.insertNode(space); range.insertNode(pill); if (lead) range.insertNode(lead);
      range.setStartAfter(space); range.collapse(true);
      sel.removeAllRanges(); sel.addRange(range);
      caret.current = range.cloneRange();
      onChange(fromDom(root));
    },
  }));
  const onPaste = (e) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, text);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); document.execCommand('insertLineBreak'); }
  };
  return (
    <div ref={el} id={id} className="wam-text" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-labelledby={`${id}-label`}
      aria-describedby={describedBy} dir={dir} onInput={() => { keep(); onChange(fromDom(el.current)); }} onPaste={onPaste} onKeyDown={onKeyDown}
      onKeyUp={keep} onMouseUp={keep} onBlur={keep} />
  );
});

function Switch({ on, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} disabled={disabled}
      className={`wa-switch${on ? ' is-on' : ''}`} onClick={() => onChange(!on)}>
      <span className="wa-switch__knob" />
    </button>
  );
}

/* ── One language's state as a chip on the list ─────────────── */
function langState(s) {
  if (!s) return { tone: 'none', key: 'none' };
  const l = s.latest;
  if (l && ['PENDING', 'IN_APPEAL', 'CREATING'].includes(l.status)) return { tone: 'wait', key: 'review', v: l.version };
  if (l && l.status === 'REJECTED') return { tone: 'bad', key: 'rejected', v: l.version, reason: l.reason };
  if (l && l.status === 'APPROVED' && l.category === 'MARKETING') return { tone: 'bad', key: 'marketing', v: l.version };
  if (l && ['PAUSED', 'DISABLED', 'DELETED'].includes(l.status)) return { tone: 'bad', key: 'stopped', v: l.version };
  if (s.problem) return { tone: 'bad', key: 'problem' };
  if (s.current) return { tone: 'ok', key: 'ok' };
  return { tone: 'none', key: 'none' };
}

export default function WhatsAppMessages({ onOpenTab }) {
  const { t, i18n } = useTranslation();
  const ui = i18n.language;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState(null); // { event, lang }
  const [adding, setAdding] = useState(false);

  const load = useCallback(async (refresh = true) => {
    try {
      const res = await api.get(`/whatsapp/messages${refresh ? '' : '?refresh=0'}`);
      if (res?.success) setData(res.data);
      else setMsg({ tone: 'error', text: res?.message || t('waMsg.load_failed', 'Messages didn’t load. Try again.') });
    } catch {
      setMsg({ tone: 'error', text: t('waMsg.load_failed', 'Messages didn’t load. Try again.') });
    } finally { setLoading(false); }
  }, [t]);
  useEffect(() => { load(); }, [load]);

  const name = (code) => waLangName(code, ui);
  const evName = (ev) => t(EVENTS[ev][0], EVENTS[ev][1]);

  const toggleEvent = async (ev, on) => {
    setBusy(`ev:${ev}`); setMsg(null);
    try {
      const res = await api.put('/whatsapp/options', { events: { [ev]: on } });
      if (res?.success) setData((d) => ({ ...d, events: d.events.map((e) => (e.event === ev ? { ...e, on } : e)) }));
      else setMsg({ tone: 'error', text: res?.message || t('waMsg.save_failed', 'Couldn’t save. Try again.') });
    } finally { setBusy(''); }
  };
  const setDefault = async (lang) => {
    setBusy('default'); setMsg(null);
    try {
      const res = await api.put('/whatsapp/languages/default', { lang });
      if (res?.success) await load(false); else setMsg({ tone: 'error', text: res?.message || t('waMsg.save_failed', 'Couldn’t save. Try again.') });
    } finally { setBusy(''); }
  };
  const removeLang = async (lang) => {
    if (!window.confirm(t('waMsg.remove_confirm', { lang: name(lang), defaultValue: 'Stop sending messages in {{lang}}? Those customers get your default language. Your texts stay saved.' }))) return;
    setBusy(`rm:${lang}`); setMsg(null);
    try {
      const res = await api.delete(`/whatsapp/languages/${encodeURIComponent(lang)}`);
      if (res?.success) await load(false); else setMsg({ tone: 'error', text: res?.message || t('waMsg.save_failed', 'Couldn’t save. Try again.') });
    } finally { setBusy(''); }
  };
  const addLang = async (lang) => {
    setAdding(false); setBusy('add'); setMsg(null);
    try {
      const res = await api.post('/whatsapp/languages', { lang });
      if (res?.success) {
        const made = res.data.created?.length || 0;
        setMsg(res.data.lang.ready
          ? { tone: made ? 'ok' : 'info', text: t('waMsg.added_ready', { lang: name(lang), count: made, defaultValue: '{{lang}} added. {{count}} messages with our text went to Meta for review, usually minutes.' }) }
          : { tone: 'info', text: t('waMsg.added_write', { lang: name(lang), defaultValue: '{{lang}} added. Write each message in {{lang}}: open it and choose the {{lang}} tab.' }) });
        if (res.data.errors?.length) setMsg({ tone: 'error', text: res.data.errors.map((e) => e.message).join(' · ') });
        await load(false);
      } else setMsg({ tone: 'error', text: res?.message || t('waMsg.save_failed', 'Couldn’t save. Try again.') });
    } finally { setBusy(''); }
  };

  if (loading) return <div className="wam"><p className="wam-muted"><Loader2 className="wam-spin" size={16} /> {t('waMsg.loading', 'Loading…')}</p></div>;
  if (!data?.connected) {
    return (
      <div className="wam">
        <div className="wam-empty">
          <strong>{t('waMsg.not_connected', 'Connect your WhatsApp number first')}</strong>
          <span>{t('waMsg.not_connected_sub', 'Then write each message in your own words and in every language your customers use.')}</span>
          <button type="button" className="stg-btn-primary" onClick={() => onOpenTab?.('whatsapp')}>{t('waMsg.open_whatsapp', 'Open WhatsApp')}</button>
        </div>
      </div>
    );
  }

  const langs = data.languages || [];
  return (
    <div className="wam">
      {msg && <div className={`wa-msg is-${msg.tone}`} role={msg.tone === 'error' ? 'alert' : 'status'}>{msg.text}</div>}
      {data.sync_error && <div className="wa-msg is-error" role="alert">{data.sync_error}</div>}

      <section className="wam-card wam-langs" aria-labelledby="wam-langs-h">
        <div className="wam-langs__head">
          <h3 id="wam-langs-h">{t('waMsg.langs_title', 'Languages your customers get')}</h3>
          <label className="wam-default">
            {t('waMsg.default', 'Your default')}
            <select value={data.default_language} onChange={(e) => setDefault(e.target.value)} disabled={!!busy}>
              {langs.map((l) => <option key={l.code} value={l.code}>{name(l.code)}</option>)}
            </select>
          </label>
        </div>
        <div className="wam-langs__chips">
          {langs.map((l) => (
            <span key={l.code} className={`wam-lang${l.default ? ' is-default' : ''}`}>
              <span lang={l.code.replace('_', '-')}>{name(l.code)}</span>
              {l.default ? <em>{t('waMsg.default_short', 'default')}</em> : (
                <button type="button" aria-label={t('waMsg.remove_lang', { lang: name(l.code), defaultValue: 'Remove {{lang}}' })} onClick={() => removeLang(l.code)} disabled={!!busy}><X size={13} /></button>
              )}
            </span>
          ))}
          <div className="wam-add">
            <button type="button" className="stg-btn-ghost wam-add__btn" onClick={() => setAdding((v) => !v)} aria-expanded={adding} disabled={busy === 'add'}>
              {busy === 'add' ? <Loader2 className="wam-spin" size={15} /> : <Plus size={15} />}{t('waMsg.add_lang', 'Add a language')}
            </button>
            {adding && <LanguagePicker all={data.all_languages} have={langs.map((l) => l.code)} ui={ui} onPick={addLang} onClose={() => setAdding(false)} />}
          </div>
        </div>
        <p className="wam-hint">{t('waMsg.langs_hint', 'Each customer gets their own language: the order’s language, else the one they last wrote to you in, else your default. Our 12 languages come with ready text; any other language WhatsApp has, you write yourself.')}</p>
      </section>

      <section className="wam-card wam-list" aria-label={t('waMsg.list', 'Messages')}>
        <div className="wam-list__cols" aria-hidden="true">
          <span>{t('waMsg.col_message', 'Message')}</span><span>{t('waMsg.col_langs', 'Languages and status')}</span><span />
        </div>
        {data.events.map((e) => {
          const states = langs.map((l) => ({ l, s: e.langs[l.code], st: langState(e.langs[l.code]) }));
          const own = langs.some((l) => ['company', 'imported'].includes(e.langs[l.code]?.current?.source) || e.langs[l.code]?.latest?.source === 'company');
          const curDefault = e.langs[data.default_language]?.current;
          const note = states.find((x) => ['review', 'rejected', 'marketing', 'stopped', 'problem'].includes(x.st.key));
          return (
            <div key={e.event} className="wam-row">
              <div className="wam-row__name">
                <strong>{evName(e.event)}</strong>
                <span>{t(EVENTS[e.event][2], EVENTS[e.event][3])}</span>
                <span className={`wam-tag${own ? ' is-own' : ''}`}>
                  {own ? t('waMsg.your_text', 'Your text') : t('waMsg.our_text', 'Traseallo text')}
                  {own && curDefault?.version > 1 ? ` · ${t('waMsg.version_n', { n: curDefault.version, defaultValue: 'version {{n}}' })}` : ''}
                </span>
              </div>
              <div className="wam-row__langs">
                <div className="wam-chips">
                  {states.map(({ l, st }) => (
                    <button key={l.code} type="button" className={`wa-chip wam-chip is-${st.tone}`} onClick={() => setEditing({ event: e.event, lang: l.code })}
                      title={name(l.code)}>
                      {st.tone === 'ok' ? <CircleCheck size={13} aria-hidden="true" /> : st.tone === 'wait' ? <Clock size={13} aria-hidden="true" /> : st.tone === 'bad' ? <CircleX size={13} aria-hidden="true" /> : null}
                      {waLangShort(l.code)}
                      {st.key === 'review' && ` · ${t('waMsg.st.review', { v: st.v, defaultValue: 'v{{v}} in review' })}`}
                      {st.key === 'rejected' && ` · ${t('waMsg.st.rejected', 'not approved')}`}
                      {st.key === 'marketing' && ` · ${t('waMsg.st.marketing', 'Marketing')}`}
                      {st.key === 'stopped' && ` · ${t('waMsg.st.stopped', 'stopped by Meta')}`}
                      {st.key === 'problem' && ` · ${t('waMsg.st.problem', 'needs a change')}`}
                      {st.key === 'none' && ` · ${t('waMsg.st.none', 'not written')}`}
                    </button>
                  ))}
                </div>
                {note && <p className="wam-note">{noteText(t, note, name)}</p>}
              </div>
              <div className="wam-row__actions">
                {e.auto && <Switch on={e.on} label={evName(e.event)} disabled={!!busy || !data.enabled} onChange={(v) => toggleEvent(e.event, v)} />}
                <button type="button" className="stg-btn-ghost wam-edit" onClick={() => setEditing({ event: e.event, lang: data.default_language })}>{t('waMsg.edit', 'Edit')}</button>
              </div>
            </div>
          );
        })}
      </section>
      <p className="wam-foot"><Info size={14} aria-hidden="true" />{t('waMsg.foot', 'Saving sends your text to Meta as a new version. The version customers get now keeps sending until Meta approves the new one, so nothing stops. Meta allows one edit of an approved message a day, so we never edit in place.')}</p>

      {editing && (
        <MessageEditor key={`${editing.event}`} event={editing.event} initialLang={editing.lang} langs={langs} ui={ui} repliesOn={!!data.replies_on}
          onClose={() => setEditing(null)} onSaved={(text) => { setMsg({ tone: 'ok', text }); load(false); }} />
      )}
    </div>
  );
}

function noteText(t, { l, s, st }, name) {
  const cur = s?.current?.version;
  const lang = name(l.code);
  if (st.key === 'review') {
    return cur
      ? t('waMsg.note.review', { lang, v: cur, defaultValue: 'Your new {{lang}} text is with Meta, usually minutes. Customers keep getting version {{v}} until it is approved.' })
      : t('waMsg.note.review_first', { lang, defaultValue: 'Your {{lang}} text is with Meta, usually minutes. Until then those customers get your default language.' });
  }
  if (st.key === 'rejected') return t('waMsg.note.rejected', { lang, reason: st.reason || '-', defaultValue: 'Meta didn’t approve the new {{lang}} text ({{reason}}). The approved version keeps sending. Change the wording and send it again.' });
  if (st.key === 'marketing') return t('waMsg.note.marketing', { lang, defaultValue: 'Meta filed the new {{lang}} text as Marketing (it reads like an offer). The approved version keeps sending. Change the wording and send it again.' });
  if (st.key === 'stopped') return t('waMsg.note.stopped', { lang, defaultValue: 'Meta stopped the newest {{lang}} version. The approved one keeps sending.' });
  return s?.problem || '';
}

function LanguagePicker({ all, have, ui, onPick, onClose }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    const off = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [onClose]);
  const list = useMemo(() => {
    const f = q.trim().toLowerCase();
    return all.filter((l) => !have.includes(l.code))
      .map((l) => ({ ...l, label: waLangName(l.code, ui) }))
      .filter((l) => !f || l.label.toLowerCase().includes(f) || l.name.toLowerCase().includes(f) || l.code.toLowerCase().includes(f))
      .sort((a, b) => (b.ready - a.ready) || a.label.localeCompare(b.label, ui));
  }, [all, have, q, ui]);
  return (
    <div className="wam-picker" ref={ref} role="dialog" aria-label={t('waMsg.add_lang', 'Add a language')}>
      <label className="wam-picker__search"><Search size={15} aria-hidden="true" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('waMsg.search_lang', 'Search languages')} aria-label={t('waMsg.search_lang', 'Search languages')} />
      </label>
      <ul>
        {list.map((l) => (
          <li key={l.code}>
            <button type="button" onClick={() => onPick(l.code)}>
              <span>{l.label}</span>{l.ready && <em>{t('waMsg.ready_text', 'Ready text')}</em>}
            </button>
          </li>
        ))}
        {!list.length && <li className="wam-picker__none">{t('waMsg.no_lang', 'No language found')}</li>}
      </ul>
    </div>
  );
}

/* ── The editor (side sheet) ─────────────────────────────────── */
function MessageEditor({ event, initialLang, langs, ui, repliesOn, onClose, onSaved }) {
  const { t } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const [lang, setLang] = useState(initialLang);
  const [detail, setDetail] = useState(null);
  const [c, setC] = useState(null);
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState(null);
  const textRef = useRef(null);
  const sheetRef = useRef(null);
  const rtl = isRtlCode(lang);

  const fieldLabel = useCallback((f) => t(FIELD_LABELS[f][0], FIELD_LABELS[f][1]), [t]);
  const wanted = useRef(initialLang); // the language asked for last: a slower answer for another tab is dropped
  const aiReq = useRef(0); // each AI draft and each load takes a number: a draft that comes back after either is dropped
  const load = useCallback(async (l) => {
    wanted.current = l;
    aiReq.current += 1;
    setDetail(null); setC(null); setErr(null);
    let res;
    try { res = await api.get(`/whatsapp/messages/${event}/${encodeURIComponent(l)}`); } catch { res = null; }
    if (wanted.current !== l) return;
    if (res?.success) {
      setDetail(res.data);
      setC({ ...res.data.content, buttons: res.data.content.buttons.map((b) => ({ ...b })) });
      setResetKey((k) => k + 1);
    } else setErr({ text: res?.message || t('waMsg.load_failed', 'Messages didn’t load. Try again.') });
  }, [event, t]);
  useEffect(() => { load(lang); }, [lang, load]);
  const closeRef = useRef(onClose);
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') closeRef.current(); }; // asks before losing changes, like the close button
    document.addEventListener('keydown', esc);
    sheetRef.current?.focus();
    return () => document.removeEventListener('keydown', esc);
  }, []);

  const startText = detail ? JSON.stringify(detail.content) : '';
  const dirty = !!c && JSON.stringify(c) !== startText;
  const problems = c ? checkLocal(c, event, repliesOn) : [];
  const switchLang = (l) => {
    if (l === lang) return;
    if (dirty && !window.confirm(t('waMsg.discard', 'Leave without sending? Your changes in this language are lost.'))) return;
    setLang(l);
  };
  const close = () => {
    if (dirty && !window.confirm(t('waMsg.discard', 'Leave without sending? Your changes in this language are lost.'))) return;
    onClose();
  };
  closeRef.current = close;

  const btn = (kind) => c?.buttons.find((b) => b.kind === kind);
  const setBtn = (kind, patch) => setC((p) => ({ ...p, buttons: p.buttons.map((b) => (b.kind === kind ? { ...b, ...patch } : b)) }));
  const toggleBtn = (kind, on) => setC((p) => {
    if (!on) return { ...p, buttons: p.buttons.filter((b) => b.kind !== kind) };
    const text = detail?.button_texts?.[kind] || t(BUTTON_LABELS[kind][0], BUTTON_LABELS[kind][1]);
    const nb = { kind, text, ...(kind === 'call' ? { phone: detail?.company?.phone || '' } : {}) };
    const order = { track: 0, link: 0, call: 1, talk: 2, show_reply: 2 };
    return { ...p, buttons: [...p.buttons, nb].sort((a, b) => order[a.kind] - order[b.kind]) };
  });

  const send = async (path, label) => {
    setBusy(label); setErr(null);
    try {
      let res;
      try { res = await api.post(path, path.endsWith('/reset') ? {} : { content: c }); }
      catch { res = { success: false, message: t('waMsg.network', 'Couldn’t reach the server. Check your connection and try again.') }; }
      if (res?.success) {
        const v = res.data.saved;
        onSaved(v.status === 'APPROVED'
          ? t('waMsg.saved_approved', { v: v.version, lang: waLangName(lang, ui), defaultValue: 'Version {{v}} in {{lang}} is approved and sends from now on.' })
          : t('waMsg.saved', { v: v.version, lang: waLangName(lang, ui), defaultValue: 'Sent to Meta as version {{v}} in {{lang}}. Meta usually reviews in minutes; customers keep getting the current version until then.' }));
        setDetail(res.data.detail);
        setC({ ...res.data.detail.content, buttons: res.data.detail.content.buttons.map((b) => ({ ...b })) });
        setResetKey((k) => k + 1);
      } else {
        setErr({ text: res?.message || t('waMsg.save_failed', 'Couldn’t save. Try again.'), problems: res?.problems });
      }
    } finally { setBusy(''); }
  };

  /* ── Draft with AI (AI-1, docs/claude-integration-2026-11): Traseallo AI writes this language from the company's
     English text. The draft only fills the form; the checks and Send to Meta stay as they are. ── */
  const [ai, setAi] = useState(null); // GET /ai/status
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState(null); // { kind: 'done' | 'error', text, left, missing }
  useEffect(() => {
    let on = true;
    api.get('/ai/status').then((res) => { if (on && res?.success) setAi(res.data); }).catch(() => {});
    return () => { on = false; };
  }, []);
  useEffect(() => { setAiNote(null); }, [lang]);
  const english = detail?.english;
  const canDraft = !!(ai?.available && ai.enabled && ai.features?.draft_message) && lang !== 'en' && !!english?.body;
  const cNow = useRef(c);
  cNow.current = c;
  const draftWithAi = async () => {
    const replaceMsg = t('waMsg.ai.replace', { lang: langLabel, defaultValue: 'Replace your changes in {{lang}} with a draft from Traseallo AI?' });
    if (dirty && !window.confirm(replaceMsg)) return;
    const forLang = lang;
    const my = ++aiReq.current;
    const before = JSON.stringify(c);
    setAiBusy(true); setAiNote(null); setErr(null);
    let res;
    try { res = await api.post('/ai/draft-message', { event, lang: forLang, from: { lang: 'en', content: english } }); }
    catch { res = { success: false, code: 'network', message: t('waMsg.network', 'Couldn’t reach the server. Check your connection and try again.') }; }
    setAiBusy(false); // no second draft can start while this one is busy, so this is always ours
    if (aiReq.current !== my || wanted.current !== forLang) return; // a tab switch or a fresh load came in between
    if (res?.success) {
      // Typed something while it was writing: ask again rather than lose it
      if (JSON.stringify(cNow.current) !== before && !window.confirm(replaceMsg)) return;
      const d = res.data;
      setC({ ...d.content, buttons: d.content.buttons.map((b) => ({ ...b })) });
      setResetKey((k) => k + 1);
      const fieldsOf = (code) => (d.problems || []).filter((p) => p.code === code && FIELD_LABELS[p.field]).map((p) => fieldLabel(p.field));
      setAiNote({ kind: 'done', left: d.remaining, missing: fieldsOf('FIELD_MISSING'), extra: fieldsOf('FIELD_ADDED'), contact: (d.problems || []).some((p) => p.code === 'CONTACT_ADDED') });
      if (d.remaining != null) setAi((p) => (p ? { ...p, used: d.used, remaining: d.remaining } : p));
    } else {
      const code = res?.code || 'provider_error';
      const known = ['not_configured', 'off', 'limit', 'daily_limit', 'person_limit', 'paused', 'busy', 'timeout', 'refused', 'too_long', 'bad_output', 'provider_error'];
      const text = code === 'network' ? res.message
        : code === 'SOURCE_INVALID' ? t('waMsg.ai.err.source_invalid', 'Fix your English text first: its top line, small text or buttons break a WhatsApp rule.')
          : known.includes(code) ? t(`waMsg.ai.err.${code}`, res?.message)
            : (res?.message || t('waMsg.ai.err.provider_error', 'Traseallo AI isn’t available right now. Please try again later.'));
      setAiNote({ kind: 'error', text });
      if (code === 'limit' || code === 'off' || code === 'not_configured') setAi((p) => (p ? { ...p, available: code !== 'not_configured', enabled: code !== 'off', remaining: code === 'limit' ? 0 : p.remaining } : p));
    }
  };

  const samples = useMemo(() => sampleValues(lang, detail?.company, tenant), [lang, detail, tenant]);
  const nextV = (detail?.versions?.[0]?.version || 0) + 1;
  const cur = detail?.current;
  const latest = detail?.latest;
  const langLabel = waLangName(lang, ui);

  // In document.body: the Settings page's own layers (sidebar, top bar) must not sit above the sheet
  return createPortal(
    <div className="wam-sheet-wrap" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="wam-sheet" role="dialog" aria-modal="true" aria-labelledby="wam-sheet-h" tabIndex={-1} ref={sheetRef}>
        <header className="wam-sheet__head">
          <div>
            <h2 id="wam-sheet-h">{t(EVENTS[event][0], EVENTS[event][1])}</h2>
            <p>{t(EVENTS[event][2], EVENTS[event][3])}. {t('waMsg.editor_sub', 'Write it your way; Meta checks each version.')}</p>
          </div>
          <button type="button" className="wam-x" onClick={close} aria-label={t('waMsg.close', 'Close')}><X size={18} /></button>
        </header>
        <div className="wam-tabs" role="tablist" aria-label={t('waMsg.languages', 'Languages')}>
          {langs.map((l) => (
            <button key={l.code} type="button" role="tab" aria-selected={l.code === lang} className={l.code === lang ? 'on' : ''} onClick={() => switchLang(l.code)}>
              <span lang={l.code.replace('_', '-')}>{waLangName(l.code, ui)}</span>
            </button>
          ))}
        </div>

        {!detail || !c ? (
          <div className="wam-sheet__body"><p className="wam-muted">{err ? err.text : <><Loader2 className="wam-spin" size={16} /> {t('waMsg.loading', 'Loading…')}</>}</p></div>
        ) : (
          <div className="wam-sheet__body">
            <div className="wam-form">
              {detail.from_english && (
                <div className="wa-msg is-info"><Info size={14} aria-hidden="true" /> {t('waMsg.from_english', { lang: langLabel, defaultValue: 'We don’t have ready text in {{lang}}. This is your English text: write it in {{lang}} before you send it.' })}</div>
              )}
              {canDraft && (
                <div className="wam-ai">
                  <div className="wam-ai__row">
                    <span className="wam-ai__icon" aria-hidden="true"><Sparkles size={16} /></span>
                    <div className="wam-ai__txt">
                      <strong>{t('waMsg.ai.title', 'Draft with AI')}</strong>
                      <span>{t('waMsg.ai.sub', { lang: langLabel, defaultValue: 'Traseallo AI writes this message in {{lang}} from your English text. Nothing goes to Meta until you check it and press Send.' })}</span>
                    </div>
                    <button type="button" className="stg-btn-ghost wam-ai__btn" disabled={aiBusy || !!busy || ai?.remaining === 0} onClick={draftWithAi}>
                      {aiBusy ? <Loader2 className="wam-spin" size={15} /> : <Sparkles size={15} />}
                      {aiBusy ? t('waMsg.ai.drafting', 'Writing…') : t('waMsg.ai.button', { lang: langLabel, defaultValue: 'Draft in {{lang}}' })}
                    </button>
                  </div>
                  {aiNote?.kind === 'done' && (
                    <p className="wam-ai__note" role="status">
                      <CircleCheck size={14} aria-hidden="true" />
                      {t('waMsg.ai.done', 'Drafted by Traseallo AI. Read it, change what you like, then send it to Meta.')}
                      {aiNote.missing?.length > 0 && ` ${t('waMsg.ai.missing', { list: listIn(aiNote.missing, ui), defaultValue: 'Add these fields back before you send: {{list}}.' })}`}
                      {aiNote.extra?.length > 0 && ` ${t('waMsg.ai.extra', { list: listIn(aiNote.extra, ui), defaultValue: 'Your English text doesn’t have these fields: {{list}}. Remove them if you don’t want them.' })}`}
                      {aiNote.contact && ` ${t('waMsg.ai.contact', 'The draft has a link or phone number your English text doesn’t have. Remove it before you send.')}`}
                    </p>
                  )}
                  {aiNote?.kind === 'error' && <p className="wam-ai__note is-bad" role="alert"><CircleX size={14} aria-hidden="true" />{aiNote.text}</p>}
                  <p className="wam-ai__meta">
                    {ai?.remaining != null && <span>{t('waMsg.ai.left', { n: ai.remaining.toLocaleString(ui), defaultValue: 'AI drafts left this month: {{n}}' })}</span>}
                    <span>{t('waMsg.ai.powered', 'Traseallo AI, powered by Claude')}</span>
                  </p>
                </div>
              )}
              <p className="wam-version">
                {cur ? t('waMsg.now_sending', { v: cur.version, defaultValue: 'Customers get version {{v}} now.' }) : t('waMsg.none_sending', { lang: langLabel, defaultValue: 'Nothing approved in {{lang}} yet: those customers get your default language.' })}
                {latest && ['PENDING', 'IN_APPEAL'].includes(latest.status) && ` ${t('waMsg.waiting_v', { v: latest.version, defaultValue: 'Version {{v}} is with Meta.' })}`}
                {latest && latest.status === 'REJECTED' && ` ${t('waMsg.rejected_v', { v: latest.version, reason: latest.reason || '-', defaultValue: 'Meta didn’t approve version {{v}} ({{reason}}): fix it below and send again.' })}`}
                {latest && latest.category === 'MARKETING' && latest.status === 'APPROVED' && ` ${t('waMsg.marketing_v', { v: latest.version, defaultValue: 'Meta filed version {{v}} as Marketing: change the wording below and send again.' })}`}
              </p>

              <fieldset className="wam-group">
                <legend>{t('waMsg.top', 'Top of the message')}</legend>
                <div className="wam-seg" role="radiogroup" aria-label={t('waMsg.top', 'Top of the message')}>
                  {[['none', t('waMsg.top_none', 'None')], ['text', t('waMsg.top_text', 'Text')], ['logo', t('waMsg.top_logo', 'Your logo')]].map(([k, lbl]) => (
                    <button key={k} type="button" role="radio" aria-checked={c.header.type === k} className={c.header.type === k ? 'on' : ''}
                      disabled={k === 'logo' && !detail.company.has_logo} onClick={() => setC((p) => ({ ...p, header: { type: k, text: k === 'text' ? p.header.text || detail.company.name : '' } }))}>{lbl}</button>
                  ))}
                </div>
                {c.header.type === 'text' && (
                  <input className="wam-input" dir={rtl ? 'rtl' : 'ltr'} value={c.header.text} maxLength={60} onChange={(e) => setC((p) => ({ ...p, header: { ...p.header, text: e.target.value } }))}
                    aria-label={t('waMsg.top_text', 'Text')} />
                )}
                <span className="wam-hint">{detail.company.has_logo ? t('waMsg.top_hint', 'Your logo from Company and country goes with every message.') : t('waMsg.top_hint_nologo', 'Add a JPG or PNG logo in Company and country to show it here.')}</span>
              </fieldset>

              <div className="wam-group">
                <label className="wam-label" id="wam-body-label" htmlFor="wam-body">{t('waMsg.message', 'Message')}</label>
                <FieldText ref={textRef} id="wam-body" describedBy="wam-count" value={c.body} resetKey={resetKey} dir={rtl ? 'rtl' : 'ltr'} label={fieldLabel}
                  onChange={(v) => setC((p) => ({ ...p, body: v }))} />
                <span id="wam-count" className={`wam-hint${compiledLength(c.body) > MAX_BODY ? ' is-bad' : ''}`}>
                  {t('waMsg.count', { n: compiledLength(c.body).toLocaleString(ui), max: MAX_BODY.toLocaleString(ui), defaultValue: '{{n}} of {{max}} characters' })}
                </span>
              </div>

              <div className="wam-group">
                <span className="wam-label" id="wam-fields-h">{t('waMsg.insert_field', 'Insert a field')}</span>
                <div className="wam-fields" role="group" aria-labelledby="wam-fields-h">
                  {Object.keys(FIELD_LABELS).map((f) => (
                    <button key={f} type="button" className="wam-field" onMouseDown={(e) => e.preventDefault()} onClick={() => textRef.current?.insert(f)}>
                      <Plus size={13} aria-hidden="true" />{fieldLabel(f)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="wam-group">
                <label className="wam-label" htmlFor="wam-footer">{t('waMsg.footer', 'Small text under the message')}</label>
                <input id="wam-footer" className="wam-input" dir={rtl ? 'rtl' : 'ltr'} value={c.footer} maxLength={60} onChange={(e) => setC((p) => ({ ...p, footer: e.target.value }))}
                  placeholder={t('waMsg.footer_ph', 'Optional')} />
                <span className="wam-hint">{t('waMsg.footer_hint', 'Up to 60 characters.')}</span>
              </div>

              <div className="wam-group">
                <span className="wam-label">{t('waMsg.buttons', 'Buttons')}</span>
                <div className="wam-btns">
                  {(event === 'follow_up' ? ['show_reply'] : ['track', ...(repliesOn || btn('talk') ? ['talk'] : []), 'call', ...(btn('link') ? ['link'] : [])]).map((kind) => {
                    const b = btn(kind);
                    const fixed = kind === 'show_reply';
                    return (
                      <div key={kind} className="wam-btn">
                        <div className="wam-btn__row">
                          <div className="wam-btn__txt"><strong>{t(BUTTON_LABELS[kind][0], BUTTON_LABELS[kind][1])}</strong><span>{t(BUTTON_LABELS[kind][2], BUTTON_LABELS[kind][3])}</span></div>
                          {!fixed && <Switch on={!!b} label={t(BUTTON_LABELS[kind][0], BUTTON_LABELS[kind][1])} onChange={(v) => toggleBtn(kind, v)} />}
                        </div>
                        {b && (
                          <div className="wam-btn__edit">
                            <input className="wam-input" dir={rtl ? 'rtl' : 'ltr'} value={b.text} maxLength={25} onChange={(e) => setBtn(kind, { text: e.target.value })}
                              aria-label={t('waMsg.button_text', 'Button text')} />
                            {kind === 'call' && (
                              <input className="wam-input" dir="ltr" type="tel" value={b.phone || ''} onChange={(e) => setBtn(kind, { phone: e.target.value })}
                                aria-label={t('waMsg.call_phone', 'Phone number with country code')} placeholder={t('waMsg.call_phone', 'Phone number with country code')} />
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <span className="wam-hint">{t('waMsg.buttons_hint', 'Button text up to 25 characters. Up to 3 buttons.')}</span>
              </div>

              <div className="wam-group">
                <span className="wam-label">{t('waMsg.checks', 'Checks before it goes to Meta')}</span>
                <ul className={`wam-checks${problems.length ? ' has-bad' : ''}`}>
                  {problems.map((p) => <li key={p} className="is-bad"><CircleX size={14} aria-hidden="true" />{t(...(CHECK_TEXT[p] || [p, p]))}</li>)}
                  {SHOWN_CHECKS.filter(([, codes]) => !codes.some((x) => problems.includes(x))).map(([k, , key, def]) => (
                    <li key={k}><CircleCheck size={14} aria-hidden="true" />{t(key, def)}</li>
                  ))}
                </ul>
              </div>
              {err && (
                <div className="wa-msg is-error" role="alert">
                  {err.problems?.length ? err.problems.map((p) => t(...(CHECK_TEXT[p.code] || [p.code, p.message]))).join(' ') : err.text}
                </div>
              )}
            </div>

            <aside className="wam-preview" aria-label={t('waMsg.preview', 'Preview')}>
              <span className="wam-label">{t('waMsg.preview_title', 'Preview with sample values')}</span>
              <div className="wam-phone">
                <div className="wam-phone__top"><span className="wam-avatar">{initials(detail.company.name)}</span><strong>{detail.company.name}</strong></div>
                <div className="wam-bubble" dir={rtl ? 'rtl' : 'ltr'}>
                  {c.header.type === 'logo' && <div className="wam-bubble__logo">{detail.company.name}</div>}
                  {c.header.type === 'text' && <strong className="wam-bubble__head">{c.header.text}</strong>}
                  <p>{fill(c.body, samples)}</p>
                  {c.footer && <small>{c.footer}</small>}
                  <time>10:42</time>
                </div>
                {c.buttons.map((b) => <div key={b.kind} className="wam-bubble__btn" dir={rtl ? 'rtl' : 'ltr'}>{b.text}</div>)}
              </div>
              <span className="wam-hint">{t('waMsg.preview_hint', 'Sample values. Arabic and Urdu read right to left.')}</span>
            </aside>
          </div>
        )}

        <footer className="wam-sheet__bar">
          <span>{t('waMsg.saves_as', { v: nextV, lang: langLabel, defaultValue: 'Saves as version {{v}} for {{lang}}. Meta usually reviews in minutes; customers keep getting the current version until then.' })}</span>
          {detail?.ready && (
            <button type="button" className="stg-btn-ghost" disabled={!!busy} onClick={() => { if (window.confirm(t('waMsg.reset_confirm', 'Send our ready text to Meta as a new version?'))) send(`/whatsapp/messages/${event}/${encodeURIComponent(lang)}/reset`, 'reset'); }}>
              {busy === 'reset' ? <Loader2 className="wam-spin" size={15} /> : <RotateCcw size={15} />}{t('waMsg.reset', 'Reset to Traseallo text')}
            </button>
          )}
          {/* A change is needed, except a ready text that was never sent (no version in this language yet) */}
          <button type="button" className="stg-btn-primary" disabled={!c || !!busy || problems.length > 0 || !(dirty || (!cur && !latest && !detail?.from_english))}
            onClick={() => send(`/whatsapp/messages/${event}/${encodeURIComponent(lang)}`, 'save')}>
            {busy === 'save' ? <Loader2 className="wam-spin" size={15} /> : <Send size={15} />}{t('waMsg.send', 'Send to Meta')}
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
}

const initials = (s) => String(s || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
/** "A, B and C" in the dashboard's language (Arabic gets its own comma and و) */
const listIn = (items, ui) => {
  try { return new Intl.ListFormat(ui, { style: 'long', type: 'conjunction' }).format(items); } catch { return items.join(', '); }
};
const fill = (body, v) => String(body || '').replace(TOKEN, (all, f) => v[f] ?? all);
function sampleValues(lang, company, tenant) {
  const ar = String(lang).startsWith('ar');
  const ur = lang === 'ur';
  const tomorrow = new Date(Date.now() + 86400000);
  let day;
  try { day = new Intl.DateTimeFormat(String(lang).replace('_', '-') + (ar ? '-u-nu-latn' : ''), { weekday: 'long', day: 'numeric', month: 'long' }).format(tomorrow); }
  catch { day = tomorrow.toDateString(); }
  return {
    customer_name: ar ? 'مريم' : ur ? 'مریم' : 'Mariam',
    order_number: 'TRS-4821',
    company_name: company?.name || 'Your company',
    merchant_name: ar ? 'متجر ليلى' : 'Layla Boutique',
    delivery_day: day,
    delivery_address: ar ? 'برج الخليج، الطابق 4' : 'Gulf Tower, floor 4',
    cash_to_collect: `150.00 ${company?.currency || tenant?.currency || ''}`.trim(),
    driver_name: ar ? 'يوسف' : ur ? 'یوسف' : 'Yousef',
  };
}

export { uiToWa };
