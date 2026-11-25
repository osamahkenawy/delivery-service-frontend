/**
 * Traseallo AI assistant panel. AI-6a (docs/claude-integration-2026-11/PLAN.md section 9b), redesigned as panel v2,
 * release AI-7a (owner approved Nov 14 2026; Figma RMbN page "Simplify · Traseallo AI": B1 docked, B4 your chats,
 * B5 talk to support, B6 streaming, B7 Arabic, B9 phone, B10 full screen; docs/claude-integration-2026-11/ai-panel-v2).
 * A slim light panel with a navy header, docked at the inline end: Layout moves the page over instead of covering it.
 * Full screen shows your chats on the side. Phones: full screen. Answers stream from POST /api/ai/chat; [[open:/path]]
 * lines come back as page buttons, shown only for pages this person can open.
 * AI-6b: answers from the company's own numbers (Checking your data, From your data). AI-7b: confirm cards (ActionCard).
 * AI-3 and AI-4 (Figma RMbN C4, C5): the paperclip: "Order from a chat or screenshot" reads a pasted chat or a screenshot
 * into an OrderFillCard (Open in New order); "Match a spreadsheet's columns" opens Upload orders, where Traseallo AI matches them.
 * These two are not saved in the chats.
 * Voice (Figma RMbN message box, Recording): the mic uses the browser's own speech recognition (Google in Chrome, Apple in
 * Safari; not offered where the browser has none). The words land in the field to check and send; nothing is sent by itself.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  History, SquarePen, Maximize2, Minimize2, X, ArrowUp, Square, ThumbsUp, ThumbsDown, Copy, Check, ArrowRight, ArrowLeft,
  Trash2, LifeBuoy, Loader2, Search, CircleCheck, Circle, Clock, Banknote, Sun, ShieldCheck, Paperclip, Image as ImageIcon, Sheet, Mic,
} from 'lucide-react';
import ClaudeMark from './ClaudeMark';
import ActionCard from './ActionCard';
import OrderFillCard from './OrderFillCard';
import { screenshotOf } from './FillFromMessage';
import api from '../../lib/api';
import { streamChat, readOrderMessage } from '../../lib/aiAssistant';
import { routeLabel } from '../shell/navConfig';
import './AssistantPanel.css';

const SETUP_STARTERS = ['s_setup_1', 's_setup_2', 's_setup_3'];
const DAILY_STARTERS = ['n_today', 'n_late', 's_daily_2'];
// AI-6b questions about the company's own numbers: shown only to people whose menu has the page they read
const NEEDS = { n_today: '/dashboard', n_late: '/dispatch', n_unassigned: '/dispatch', n_failed: '/dispatch', n_drivers: '/drivers', n_cash: '/cod' };
const LANDING_LANGS = ['ar', 'es', 'fr', 'hi', 'ja', 'pt', 'sw', 'tr', 'ur', 'zh'];
// Three questions for the page the person is on (panel v2, read me 510:2260)
const PAGE_STARTERS = [
  [['/dashboard'], ['n_today', 'n_late', 'p_dashboard_1']],
  [['/dispatch', '/live-map'], ['n_late', 'n_unassigned', 'p_dispatch_1']],
  [['/orders', '/bulk-import'], ['n_failed', 'p_orders_1', 'p_orders_3']],
  [['/drivers'], ['n_drivers', 'p_drivers_1', 'p_drivers_3']],
  [['/clients'], ['p_merchants_1', 'p_merchants_2']],
  [['/cashflow', '/cod', '/wallet', '/payouts', '/invoices', '/driver-earnings'], ['n_cash', 'p_cash_1', 'p_cash_2']],
  [['/reports'], ['p_reports_1', 'p_reports_2']],
  [['/settings', '/zones', '/pricing', '/warehouses', '/notifications', '/api-keys'], ['p_settings_1', 'p_settings_2', 'p_settings_3']],
];
const SETUP_STEPS = [['zones', '/zones', 'q_zones'], ['prices', '/pricing', 'q_prices'], ['drivers', '/drivers', 's_setup_2'], ['orders', '/orders', 's_setup_3']];
const ERROR_KEYS = { limit: 'err_limit', daily_limit: 'err_daily', person_limit: 'err_person', paused: 'err_paused', busy: 'err_busy', timeout: 'err_timeout', refused: 'err_refused', off: 'off', not_configured: 'unavailable' };
const DESCRIPTION_MAX = 9500;
// Voice: the browser's speech recognition, in the dashboard's language (the person's own region when it matches)
const speechRec = () => (typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition || null) : null);
const SPEECH_LANG = { en: 'en-US', ar: 'ar-AE', es: 'es-ES', fr: 'fr-FR', hi: 'hi-IN', ja: 'ja-JP', pt: 'pt-BR', sw: 'sw-KE', tl: 'fil-PH', tr: 'tr-TR', ur: 'ur-PK', zh: 'zh-CN' };
const speechLang = (ui) => {
  const two = String(ui || 'en').slice(0, 2);
  const nav = typeof navigator !== 'undefined' ? String(navigator.language || '') : '';
  return nav.slice(0, 2) === two && nav.length > 2 ? nav : (SPEECH_LANG[two] || 'en-US');
};
const VOICE_ERRORS = { 'not-allowed': 'voice_blocked', 'service-not-allowed': 'voice_blocked', 'no-speech': 'voice_none', network: 'voice_network', 'audio-capture': 'voice_nomic' };
const VOICE_MAX_MS = 60000;

/** Short answers: paragraphs, numbered and bulleted lists, **bold** */
function Rich({ text }) {
  const blocks = [];
  let list = null;
  const inline = (s, key) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') && p.endsWith('**') ? <strong key={`${key}-${i}`}>{p.slice(2, -2)}</strong> : p));
  String(text || '').split('\n').forEach((raw, i) => {
    const line = raw.trim();
    const num = line.match(/^(\d+)[.)]\s+(.*)$/);
    const dot = line.match(/^[-•*]\s+(.*)$/);
    if (num || dot) {
      const kind = num ? 'ol' : 'ul';
      if (!list || list.kind !== kind) { list = { kind, items: [] }; blocks.push(list); }
      list.items.push(inline(num ? num[2] : dot[1], i));
      return;
    }
    list = null;
    if (line) blocks.push({ kind: 'p', content: inline(line, i) });
  });
  return blocks.map((b, i) => (b.kind === 'p' ? <p key={i}>{b.content}</p>
    : b.kind === 'ol' ? <ol key={i}>{b.items.map((it, j) => <li key={j}>{it}</li>)}</ol>
      : <ul key={i}>{b.items.map((it, j) => <li key={j}>{it}</li>)}</ul>));
}

/** An amount in the company's currency (its own code; plain number when it has none) */
const moneyText = (n, cur, ui) => { try { return cur ? new Intl.NumberFormat(ui, { style: 'currency', currency: cur, maximumFractionDigits: 2 }).format(n) : Number(n).toLocaleString(ui); } catch { return `${cur} ${Number(n).toLocaleString(ui)}`; } };
const chatDate = (v) => new Date(`${String(v).replace(' ', 'T')}Z`);
const dayGroup = (d) => {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  if (d >= start) return 'today';
  return d >= new Date(start.getTime() - 864e5) ? 'yesterday' : 'earlier';
};

export default function AssistantPanel({ open, onClose, user, info, allowedPaths = [], isPhone = false }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const ui = i18n.resolvedLanguage || i18n.language || 'en';
  const a = (k, opts) => t(`aiPanel.${k}`, opts);
  const [view, setView] = useState('chat'); // chat | history (docked); full screen always shows the chats beside
  const [full, setFull] = useState(false);
  const [chatId, setChatId] = useState(null);
  const [msgs, setMsgs] = useState([]); // { id?, role, text, pages, streaming?, error?, feedback? }
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [chats, setChats] = useState(null);
  const [search, setSearch] = useState('');
  const [remaining, setRemaining] = useState(info?.remaining ?? null);
  const [copied, setCopied] = useState(null);
  const [support, setSupport] = useState(null); // { at: message index, note, sending, sent?: {id, number}, failed? }
  const [brief, setBrief] = useState(null);
  const [noteSeen, setNoteSeen] = useState(() => { try { return localStorage.getItem('tr_ai_datanote2') === '1'; } catch { return true; } });
  const abortRef = useRef(null);
  // AI-3: the paperclip menu, and the order mode (a pasted chat and/or a screenshot to read into an order)
  const [clipMenu, setClipMenu] = useState(false);
  const [attach, setAttach] = useState(null); // null | { shot: { blob, url, name } | null }
  const fileRef = useRef(null);
  // Voice: listening since (ms) or null, the text before it started, the recognizer, a note shown on first use, an error key
  const [listening, setListening] = useState(null);
  const [, setTick] = useState(0);
  const [voiceErr, setVoiceErr] = useState('');
  const [voiceNote, setVoiceNote] = useState(false);
  const recRef = useRef(null);
  const voiceBase = useRef('');
  const listRef = useRef(null);
  const inputRef = useRef(null);

  const available = !!(info?.available && info.enabled && info.features?.assistant_chat);
  const canOrderFill = !!(info?.available && info.enabled && info.features?.order_fill);
  const canMatchColumns = !!(info?.available && info.enabled && info.features?.import_columns);
  const firstName = String(user?.full_name || user?.username || '').trim().split(/\s+/)[0];
  const isFull = full && !isPhone;

  const loadChats = useCallback(async () => {
    try { const res = await api.get('/ai/chats'); setChats(res?.success ? res.data : []); } catch { setChats([]); }
  }, []);

  useEffect(() => { setRemaining(info?.remaining ?? null); }, [info]);
  useEffect(() => { if (open) { setTimeout(() => inputRef.current?.focus(), 60); if (chats === null) loadChats(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && isFull) loadChats(); }, [open, isFull, loadChats]);
  useEffect(() => {
    if (!open || !available) return;
    api.get('/ai/assistant/brief').then((r) => { if (r?.success) setBrief(r.data); }).catch(() => {});
  }, [open, available]);
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => { if (e.key !== 'Escape') return; if (isFull) setFull(false); else onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open, onClose, isFull]);
  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs, support]);
  useEffect(() => () => abortRef.current?.abort(), []);
  // The field grows with the text, up to about six lines
  useEffect(() => { const el = inputRef.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 140)}px`; }, [input, open, view]);

  const pageOk = useCallback((p) => {
    const base = p.split('?')[0];
    return allowedPaths.some((ap) => base === ap || base.startsWith(`${ap}/`)) || (base === '/settings' && allowedPaths.includes('/settings'));
  }, [allowedPaths]);
  const pageName = (p) => {
    const [base, q] = p.split('?');
    const tab = q && new URLSearchParams(q).get('tab');
    if (base === '/settings' && tab) return `${routeLabel(t, '/settings')} › ${t(`settings.tabs.${tab}`, tab)}`;
    return routeLabel(t, base);
  };
  const starters = useMemo(() => {
    const path = location.pathname.replace(/\/+$/, '');
    const hit = PAGE_STARTERS.find(([paths]) => paths.some((p) => path === p || path.startsWith(`${p}/`)));
    const keys = hit ? hit[1] : (info?.setup_done ? DAILY_STARTERS : SETUP_STARTERS);
    return keys.filter((k) => !NEEDS[k] || pageOk(NEEDS[k]));
  }, [location.pathname, info?.setup_done, pageOk]);

  const ask = async (question) => {
    const q = String(question || '').trim();
    if (!q || busy || !available) return;
    setInput('');
    setSupport(null);
    setBusy(true);
    setView('chat');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setMsgs((m) => [...m, { role: 'user', text: q }, { role: 'assistant', text: '', pages: [], streaming: true }]);
    const patchLast = (fn) => setMsgs((m) => { const c = [...m]; c[c.length - 1] = fn(c[c.length - 1]); return c; });
    try {
      await streamChat({
        chatId, message: q, lang: ui, signal: ctrl.signal,
        onEvent: (ev) => {
          if (ev.type === 'chat') setChatId(ev.chat_id);
          else if (ev.type === 'tool') patchLast((x) => ({ ...x, checking: true, preparing: String(ev.name || '').startsWith('propose_') || !!x.preparing }));
          else if (ev.type === 'text') patchLast((x) => ({ ...x, text: x.text + ev.text, checking: x.checking && !ev.text.trim() }));
          else if (ev.type === 'reset') patchLast((x) => ({ ...x, text: '' }));
          else if (ev.type === 'done') {
            patchLast((x) => ({ ...x, id: ev.message_id, text: ev.text, pages: (ev.pages || []).filter(pageOk), actions: ev.actions || [], streaming: false, checking: false, cutOff: ev.cut_off,
              dataAt: ev.from_data ? new Date().toLocaleTimeString(ui, { hour: '2-digit', minute: '2-digit' }) : null }));
            if (ev.remaining != null) setRemaining(ev.remaining);
          } else if (ev.type === 'error') {
            patchLast((x) => ({ ...x, streaming: false, error: a(ERROR_KEYS[ev.code] || 'error') }));
          }
        },
      });
      patchLast((x) => (x.streaming ? { ...x, streaming: false, error: x.text ? null : a('error') } : x));
    } catch (e) {
      if (e?.name === 'AbortError') patchLast((x) => ({ ...x, streaming: false }));
      else patchLast((x) => ({ ...x, streaming: false, error: a('error') }));
    } finally {
      setBusy(false);
      abortRef.current = null;
      setChats(null); // the list shows the new or updated chat next time
      if (isFull) loadChats();
    }
  };

  /* Voice: the words go into the field as they are heard; the person checks them and sends */
  const stopVoice = useCallback(() => { try { recRef.current?.stop(); } catch { /* already stopped */ } }, []);
  const startVoice = () => {
    const SpeechRec = speechRec();
    if (!SpeechRec || busy) return;
    if (listening) { stopVoice(); return; }
    setVoiceErr('');
    try { if (localStorage.getItem('tr_ai_voicenote') !== '1') setVoiceNote(true); } catch { /* private mode */ }
    let rec;
    try { rec = new SpeechRec(); } catch { setVoiceErr('voice_none'); return; }
    rec.lang = speechLang(ui);
    rec.interimResults = true;
    rec.continuous = true;
    voiceBase.current = input.trim();
    rec.onresult = (e) => {
      let heard = '';
      for (let i = 0; i < e.results.length; i++) heard += e.results[i][0]?.transcript || '';
      const words = heard.replace(/\s+/g, ' ').trim();
      setInput([voiceBase.current, words].filter(Boolean).join(' ').slice(0, attach ? 8000 : 2000));
    };
    rec.onerror = (e) => { if (e?.error !== 'aborted') setVoiceErr(VOICE_ERRORS[e?.error] || 'voice_none'); };
    rec.onend = () => { recRef.current = null; setListening(null); setTimeout(() => inputRef.current?.focus(), 30); };
    recRef.current = rec;
    try { rec.start(); setListening(Date.now()); } catch { recRef.current = null; setVoiceErr('voice_none'); }
  };
  // The timer while listening; a minute at most
  useEffect(() => {
    if (!listening) return undefined;
    const id = setInterval(() => { setTick((n) => n + 1); if (Date.now() - listening > VOICE_MAX_MS) stopVoice(); }, 500);
    return () => clearInterval(id);
  }, [listening, stopVoice]);
  useEffect(() => { if (!open) stopVoice(); }, [open, stopVoice]);
  useEffect(() => () => { try { recRef.current?.abort(); } catch { /* gone */ } }, []);
  const listenTime = listening ? (() => { const s = Math.floor((Date.now() - listening) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; })() : '';

  /* AI-3: read the pasted chat and/or screenshot into an order card (POST /ai/order-fill); not saved in the chats */
  const readOrder = async () => {
    const text = input.trim();
    const shot = attach?.shot || null;
    if ((!text && !shot) || busy) return;
    setInput(''); setSupport(null); setBusy(true); setView('chat'); setClipMenu(false); setAttach(null);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setMsgs((m) => [...m, { role: 'user', text, shotUrl: shot?.url || null }, { role: 'assistant', text: '', pages: [], streaming: true, checking: true, reading: true }]);
    const patchLast = (fn) => setMsgs((m) => { const c = [...m]; c[c.length - 1] = fn(c[c.length - 1]); return c; });
    let r;
    try { r = await readOrderMessage({ text, image: shot?.blob || null, signal: ctrl.signal }); } catch { r = { aborted: true }; }
    if (r?.aborted) patchLast((x) => ({ ...x, streaming: false, checking: false }));
    else if (!r?.success) patchLast((x) => ({ ...x, streaming: false, checking: false, error: r?.message && !ERROR_KEYS[r?.code] ? r.message : a(ERROR_KEYS[r?.code] || 'error') }));
    else {
      patchLast((x) => ({ ...x, streaming: false, checking: false, orderFill: r.data }));
      if (r.data?.remaining != null) setRemaining(r.data.remaining);
    }
    setBusy(false);
    abortRef.current = null;
  };
  const addShot = async (file) => { const s = await screenshotOf(file); if (s) setAttach({ shot: s }); };
  const onBoxPaste = (e) => {
    if (!canOrderFill) return;
    const item = [...(e.clipboardData?.items || [])].find((x) => x.kind === 'file' && /^image\//.test(x.type));
    if (item) { e.preventDefault(); addShot(item.getAsFile()); }
  };
  const send = () => { if (listening) stopVoice(); setVoiceErr(''); return attach ? readOrder() : ask(input); };

  const newChat = () => { abortRef.current?.abort(); setChatId(null); setMsgs([]); setSupport(null); setView('chat'); setTimeout(() => inputRef.current?.focus(), 30); };
  const showHistory = () => {
    if (view === 'history') { setView('chat'); return; }
    setView('history'); setSearch('');
    loadChats();
  };
  const openChat = async (id) => {
    abortRef.current?.abort();
    try {
      const res = await api.get(`/ai/chats/${id}`);
      if (!res?.success) return;
      setChatId(id);
      setSupport(null);
      setMsgs(res.data.messages.map((m) => ({ id: m.id, role: m.role, text: m.text, pages: (m.pages || []).filter(pageOk), feedback: m.feedback, actions: m.actions || [] })));
      setView('chat');
    } catch { /* stays on the list */ }
  };
  const removeChat = async (id) => {
    if (!window.confirm(a('delete_confirm'))) return;
    try { await api.delete(`/ai/chats/${id}`); } catch { return; }
    setChats((c) => (c || []).filter((x) => x.id !== id));
    if (chatId === id) newChat();
  };
  const rate = async (msg, idx, value) => {
    const v = msg.feedback === value ? 0 : value;
    setMsgs((m) => m.map((x) => (x === msg ? { ...x, feedback: v, thanked: v === 1 } : x)));
    if (v === -1) setSupport({ at: idx, note: '' }); else if (support?.at === idx && !support.sent) setSupport(null);
    try { await api.post(`/ai/messages/${msg.id}/feedback`, { value: v }); } catch { /* not important enough to show */ }
  };
  const copy = async (msg, idx) => {
    try { await navigator.clipboard.writeText(msg.text); setCopied(idx); setTimeout(() => setCopied((c) => (c === idx ? null : c)), 1600); } catch { /* clipboard blocked */ }
  };
  // Talk to support: the chat becomes a support ticket (the Support page's own API), so nobody explains it twice
  const sendSupport = async () => {
    if (!support || support.sending) return;
    setSupport((s) => ({ ...s, sending: true, failed: false }));
    const firstQ = msgs.find((m) => m.role === 'user')?.text || a('title');
    const lines = msgs.filter((m) => m.text).map((m) => `${m.role === 'user' ? (firstName || 'You') : 'Traseallo AI'}: ${m.text}`);
    let description = `${support.note ? `${support.note.trim()}\n\n` : ''}Sent from Traseallo AI${chatId ? ` (chat ${chatId})` : ''}.\n\n${lines.join('\n\n')}`;
    if (description.length > DESCRIPTION_MAX) description = `${description.slice(0, DESCRIPTION_MAX)}\n…`;
    try {
      const res = await api.post('/support/tickets', { subject: firstQ.replace(/\s+/g, ' ').slice(0, 140), description, category: 'question', lang: ui.slice(0, 2) });
      if (!res?.success) throw new Error('not sent');
      setSupport((s) => ({ ...s, sending: false, sent: { id: res.data.id, number: res.data.number } }));
    } catch {
      setSupport((s) => ({ ...s, sending: false, failed: true }));
    }
  };
  const go = (p) => { navigate(p); if (isPhone || isFull) { setFull(false); if (isPhone) onClose(); } };

  if (!open) return null;
  const rtl = document.documentElement.dir === 'rtl';
  const Fwd = rtl ? ArrowLeft : ArrowRight;
  const q = search.trim().toLowerCase();
  const shown = (chats || []).filter((c) => !q || String(c.title).toLowerCase().includes(q));
  const groups = ['today', 'yesterday', 'earlier'].map((g) => [g, shown.filter((c) => dayGroup(chatDate(c.updated_at)) === g)]).filter(([, l]) => l.length);
  const timeOf = (c) => { const d = chatDate(c.updated_at); return dayGroup(d) === 'earlier' ? d.toLocaleDateString(ui, { day: 'numeric', month: 'short' }) : d.toLocaleTimeString(ui, { hour: '2-digit', minute: '2-digit' }); };
  const recent = (chats || []).slice(0, 2);
  const progress = info?.progress;
  const setupCard = info && info.setup_done === false && progress;
  const doneSteps = setupCard ? SETUP_STEPS.filter(([k]) => progress[k] > 0).length : 0;

  const tip = (label, extra = {}) => ({ 'aria-label': label, 'data-tip': label, ...extra });

  const chatsList = (
    <div className="aip-chats-view">
      {!isFull && <h3 className="aip-h3">{a('chats', { defaultValue: 'Your chats' })}</h3>}
      {isFull && (
        <button type="button" className="aip-newchat" onClick={newChat}><SquarePen size={16} />{a('new_chat')}</button>
      )}
      <label className="aip-search">
        <Search size={15} aria-hidden="true" />
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={a('search_chats', { defaultValue: 'Search your chats' })} aria-label={a('search_chats', { defaultValue: 'Search your chats' })} />
      </label>
      {chats === null ? <p className="aip-muted"><Loader2 size={16} className="aip-spin" /></p>
        : shown.length === 0 ? <p className="aip-muted">{a('history_empty')}</p>
          : groups.map(([g, list]) => (
            <div key={g} className="aip-group">
              <p className="aip-group-label">{a(g, { defaultValue: g })}</p>
              <ul className="aip-chats">
                {list.map((c) => (
                  <li key={c.id} className={c.id === chatId ? 'is-on' : ''}>
                    <button type="button" className="aip-chat" onClick={() => openChat(c.id)}>
                      <span className="aip-chat-title">{c.title}</span>
                      <span className="aip-chat-date">{timeOf(c)}</span>
                    </button>
                    <button type="button" className="aip-iconbtn aip-del" onClick={() => removeChat(c.id)} {...tip(a('delete_chat'))}><Trash2 size={15} /></button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
    </div>
  );

  const empty = (
    <div className="aip-empty">
      <div className="aip-greeting">
        <h2 className="aip-greet">{firstName ? a('greeting', { name: firstName }) : a('greeting_noname')}</h2>
        <p className="aip-sub">{a('sub', { defaultValue: 'Ask how to do anything in Traseallo, in your own words.' })}</p>
      </div>
      {!available && <p className="aip-note">{a(info?.available === false ? 'unavailable' : info ? 'off' : 'unavailable')}</p>}
      {available && !noteSeen && (
        <div className="aip-datanote" role="note">
          <ShieldCheck size={16} aria-hidden="true" />
          <p>{a('data_note', { defaultValue: 'Traseallo AI answers from your own numbers without customer names, phone numbers or addresses. A chat, screenshot or file you attach is sent with what is in it, only to read it.' })}{' '}
            <a href={`https://traseallo.com${LANDING_LANGS.includes(ui.slice(0, 2)) ? `/${ui.slice(0, 2)}` : ''}/privacy-policy`} target="_blank" rel="noopener noreferrer">{a('privacy', { defaultValue: 'Privacy policy' })}</a></p>
          <button type="button" className="aip-linkbtn" onClick={() => { setNoteSeen(true); try { localStorage.setItem('tr_ai_datanote2', '1'); } catch { /* private mode */ } }}>{a('dismiss', { defaultValue: 'Got it' })}</button>
        </div>
      )}
      {available && brief && (info?.setup_done !== false || (brief.yesterday?.delivered || 0) + (brief.yesterday?.failed || 0) + (brief.late_now || 0) + (brief.cash?.with_drivers || 0) > 0) && (
        <div className="aip-card aip-brief">
          <div className="aip-card-head"><span className="aip-card-title"><Sun size={17} aria-hidden="true" />{a('brief_title', { defaultValue: 'Today at a glance' })}</span><span>{brief.as_of?.slice(11)}</span></div>
          <ul>
            {brief.yesterday && <li><CircleCheck size={15} aria-hidden="true" />{a('brief_yesterday', { delivered: brief.yesterday.delivered.toLocaleString(ui), failed: brief.yesterday.failed.toLocaleString(ui) })}</li>}
            {brief.late_now != null && (
              <li><Clock size={15} aria-hidden="true" />
                {brief.late_now > 0 ? <button type="button" className="aip-linkbtn" onClick={() => ask(a('n_late'))}>{a('brief_late', { count: brief.late_now.toLocaleString(ui) })}</button> : a('brief_late', { count: '0' })}
              </li>
            )}
            {brief.cash && (
              <li><Banknote size={15} aria-hidden="true" />
                {brief.cash.with_drivers > 0 ? <button type="button" className="aip-linkbtn" onClick={() => ask(a('n_cash'))}>{a('brief_cash', { amount: moneyText(brief.cash.with_drivers, brief.currency, ui) })}</button>
                  : a('brief_cash', { amount: moneyText(0, brief.currency, ui) })}
              </li>
            )}
            {brief.cash?.drivers > 0 && (
              <li><CircleCheck size={15} aria-hidden="true" style={{ visibility: 'hidden' }} />{a('brief_holders', { drivers: brief.cash.drivers.toLocaleString(ui) })}</li>
            )}
          </ul>
        </div>
      )}
      {available && setupCard && (
        <div className="aip-card aip-setup">
          <div className="aip-card-head"><strong>{a('setup_title', { defaultValue: 'Finish setting up' })}</strong><span>{a('setup_steps', { done: doneSteps, total: SETUP_STEPS.length, defaultValue: `${doneSteps} of ${SETUP_STEPS.length} done` })}</span></div>
          <ul>
            {SETUP_STEPS.map(([k, path, question]) => {
              const done = progress[k] > 0;
              return (
                <li key={k} className={done ? 'is-done' : ''}>
                  {done ? <CircleCheck size={16} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
                  {done ? <span>{routeLabel(t, path)}</span> : <button type="button" className="aip-linkbtn" onClick={() => ask(a(question))}>{a(question)}</button>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {available && !isFull && recent.length > 0 && (
        <div className="aip-recent">
          <p className="aip-group-label">{a('continue', { defaultValue: 'Continue' })}</p>
          {recent.map((c) => (
            <button type="button" key={c.id} className="aip-recent-row" onClick={() => openChat(c.id)}>
              <History size={15} aria-hidden="true" /><span>{c.title}</span><small>{timeOf(c)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const thread = (
    <div className="aip-thread" aria-live="polite">
      {msgs.map((m, i) => (m.role === 'user' ? (
        <div key={i} className="aip-you">
          {m.shotUrl && <img className="aip-you-shot" src={m.shotUrl} alt={a('att_shot', { defaultValue: 'Screenshot' })} />}
          {m.text && <p>{m.text}</p>}
        </div>
      ) : (
        <div key={i} className="aip-ans">
          <div className="aip-who"><span className="aip-av" aria-hidden="true"><ClaudeMark size={13} /></span>{a('title')}</div>
          {m.text ? <div className="aip-rich"><Rich text={m.text} /></div>
            : m.streaming ? <p className="aip-typing" aria-label={a('thinking')}><i /><i /><i /></p> : null}
          {m.streaming && m.checking && <p className="aip-checking"><Loader2 size={14} className="aip-spin" aria-hidden="true" />{m.reading ? a('att_reading', { defaultValue: 'Reading the message' }) : m.preparing ? a('preparing', { defaultValue: 'Preparing the card' }) : a('checking', { defaultValue: 'Checking your data' })}</p>}
          {!m.streaming && m.dataAt && <p className="aip-source"><Clock size={13} aria-hidden="true" />{a('from_data', { time: m.dataAt, defaultValue: `From your data, ${m.dataAt}` })}</p>}
          {!m.streaming && m.orderFill && <OrderFillCard data={m.orderFill} t={t} ui={ui} rtl={rtl} go={go} canOpen={pageOk} currency={brief?.currency || info?.currency} />}
          {!m.streaming && m.actions?.map((ac) => (
            <ActionCard key={ac.id} action={ac} t={t} ui={ui} rtl={rtl} go={go} canOpen={pageOk} pageName={pageName}
              onChange={(next) => setMsgs((ms) => ms.map((x, xi) => (xi === i ? { ...x, actions: (x.actions || []).map((y) => (y.id === next.id ? { ...y, ...next } : y)) } : x)))} />
          ))}
          {m.error && (
            <div className="aip-err" role="alert">
              <p>{m.error}</p>
              <button type="button" className="aip-linkbtn" onClick={() => setSupport({ at: i, note: '' })}><LifeBuoy size={14} />{a('talk_support')}</button>
            </div>
          )}
          {m.cutOff && <p className="aip-muted aip-small">{a('cut_off')}</p>}
          {!m.streaming && !m.error && m.id && (
            <>
              {m.pages?.length > 0 && (
                <div className="aip-pages">
                  {m.pages.map((p) => (
                    <button type="button" key={p} className="aip-open" onClick={() => go(p)}>{a('open_page', { page: pageName(p) })}<Fwd size={15} /></button>
                  ))}
                </div>
              )}
              <div className="aip-tools">
                <button type="button" className="aip-iconbtn aip-tool" onClick={() => copy(m, i)} {...tip(copied === i ? a('copied', { defaultValue: 'Copied' }) : a('copy', { defaultValue: 'Copy answer' }))}>{copied === i ? <Check size={15} /> : <Copy size={15} />}</button>
                <button type="button" className={`aip-iconbtn aip-tool${m.feedback === 1 ? ' on' : ''}`} onClick={() => rate(m, i, 1)} {...tip(a('helpful'), { 'aria-pressed': m.feedback === 1 })}><ThumbsUp size={15} /></button>
                <button type="button" className={`aip-iconbtn aip-tool${m.feedback === -1 ? ' on' : ''}`} onClick={() => rate(m, i, -1)} {...tip(a('not_helpful'), { 'aria-pressed': m.feedback === -1 })}><ThumbsDown size={15} /></button>
                {m.thanked && <span className="aip-muted aip-small">{a('thanks')}</span>}
              </div>
            </>
          )}
          {support?.at === i && (
            <div className="aip-card aip-support">
              <div className="aip-card-head"><span className="aip-card-title"><LifeBuoy size={17} aria-hidden="true" />{a('talk_support')}</span></div>
              {support.sent ? (
                <>
                  <p className="aip-ok"><CircleCheck size={16} aria-hidden="true" />{a('support_sent', { number: support.sent.number, defaultValue: `Sent as ticket ${support.sent.number}.` })}</p>
                  <button type="button" className="aip-open" onClick={() => go(`/support/${support.sent.id}`)}>{a('support_open', { defaultValue: 'Open the ticket' })}<Fwd size={15} /></button>
                </>
              ) : (
                <>
                  <p className="aip-card-text">{a('support_text', { defaultValue: 'We send this chat to the Traseallo team as a ticket.' })}</p>
                  <textarea rows={2} className="aip-note-input" value={support.note} maxLength={1000} onChange={(e) => setSupport((s) => ({ ...s, note: e.target.value }))}
                    placeholder={a('support_note', { defaultValue: 'Add a note (optional)' })} aria-label={a('support_note', { defaultValue: 'Add a note (optional)' })} />
                  {support.failed && <p className="aip-errline" role="alert">{a('support_failed', { defaultValue: 'Couldn’t send it. Please try again.' })}</p>}
                  <div className="aip-card-btns">
                    <button type="button" className="aip-btn aip-btn--primary" onClick={sendSupport} disabled={support.sending}>
                      {support.sending ? <Loader2 size={15} className="aip-spin" /> : <LifeBuoy size={15} />}{a('support_send', { defaultValue: 'Send to support' })}
                    </button>
                    <button type="button" className="aip-btn aip-btn--ghost" onClick={() => setSupport(null)}>{a('not_now', { defaultValue: 'Not now' })}</button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )))}
    </div>
  );

  const footer = (
    <footer className="aip-foot">
      {available && msgs.length === 0 && (
        <div className="aip-starters">
          <p className="aip-group-label">{a('page_starters', { defaultValue: 'Ask about this page' })}</p>
          {starters.map((k) => (
            <button type="button" key={k} className="aip-starter" onClick={() => ask(a(k))}><span>{a(k)}</span><Fwd size={15} aria-hidden="true" /></button>
          ))}
        </div>
      )}
      {clipMenu && (
        <div className="aip-clipmenu" role="menu">
          {canOrderFill && pageOk('/dispatch') && (
            <button type="button" role="menuitem" onClick={() => { setClipMenu(false); setAttach({ shot: null }); setTimeout(() => inputRef.current?.focus(), 30); }}>
              <ImageIcon size={17} aria-hidden="true" /><span>{a('att_order', { defaultValue: 'Order from a chat or screenshot' })}</span>
            </button>
          )}
          {canMatchColumns && pageOk('/dispatch') && (
            <button type="button" role="menuitem" onClick={() => { setClipMenu(false); go('/dispatch?import=orders'); }}>
              <Sheet size={17} aria-hidden="true" /><span>{a('att_sheet', { defaultValue: 'Match a spreadsheet\u2019s columns' })}<small>{a('att_sheet_sub', { defaultValue: 'Opens Upload orders' })}</small></span>
            </button>
          )}
        </div>
      )}
      <div className={`aip-box${input.trim() ? ' has-text' : ''}${attach ? ' has-attach' : ''}${listening ? ' is-rec' : ''}`}>
        {attach && (
          <div className="aip-attach">
            <span className="aip-attach-chip"><ImageIcon size={14} aria-hidden="true" />{a('att_order', { defaultValue: 'Order from a chat or screenshot' })}
              <button type="button" onClick={() => setAttach(null)} aria-label={a('att_cancel', { defaultValue: 'Stop making an order' })}><X size={13} /></button></span>
            {attach.shot ? (
              <span className="aip-attach-chip is-shot"><img src={attach.shot.url} alt="" /><span dir="ltr">{attach.shot.name}</span>
                <button type="button" onClick={() => setAttach({ shot: null })} aria-label={a('att_remove', { defaultValue: 'Remove the screenshot' })}><X size={13} /></button></span>
            ) : (
              <button type="button" className="aip-linkbtn" onClick={() => fileRef.current?.click()}>{a('att_add_shot', { defaultValue: 'Add a screenshot' })}</button>
            )}
          </div>
        )}
        <div className="aip-box-row">
          {(canOrderFill || canMatchColumns) && pageOk('/dispatch') && (
            <button type="button" className={`aip-iconbtn aip-clip${clipMenu ? ' on' : ''}`} onClick={() => setClipMenu((v) => !v)} aria-expanded={clipMenu}
              aria-haspopup="menu" disabled={!available || busy} {...tip(a('att', { defaultValue: 'Attach' }))}><Paperclip size={17} /></button>
          )}
          <textarea
            ref={inputRef} rows={1} value={input} maxLength={attach ? 8000 : 2000} disabled={!available}
            placeholder={listening ? `${a('voice_listening', { defaultValue: 'Listening' })}  ${listenTime}` : attach ? a('att_placeholder', { defaultValue: 'Paste the chat, or add a screenshot' }) : a('placeholder', { defaultValue: a('ask') })} aria-label={a('ask')}
            onChange={(e) => setInput(e.target.value)} onPaste={onBoxPaste}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          />
          {speechRec() && (
            <button type="button" className={`aip-iconbtn aip-mic${listening ? ' is-rec' : ''}`} onClick={startVoice} disabled={!available || busy}
              aria-pressed={!!listening} {...tip(listening ? a('voice_stop', { defaultValue: 'Stop listening' }) : a('voice', { defaultValue: 'Talk instead of typing' }))}><Mic size={17} /></button>
          )}
          {busy ? (
            <button type="button" className="aip-send is-stop" onClick={() => abortRef.current?.abort()} {...tip(a('stop'))}><Square size={13} fill="currentColor" /></button>
          ) : (
            <button type="button" className="aip-send" onClick={send} disabled={(!input.trim() && !attach?.shot) || !available} {...tip(attach ? a('att_read', { defaultValue: 'Read it' }) : a('send'))}><ArrowUp size={18} /></button>
          )}
        </div>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { addShot(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {voiceErr && <p className="aip-voice-err" role="alert">{a(voiceErr)}</p>}
      {voiceNote && (
        <div className="aip-voice-note" role="note">
          <Mic size={14} aria-hidden="true" />
          <p>{a('voice_note', { defaultValue: 'Voice uses your browser’s own speech recognition, for example Google in Chrome. The sound goes to them; Traseallo AI gets only the words.' })}</p>
          <button type="button" className="aip-linkbtn" onClick={() => { setVoiceNote(false); try { localStorage.setItem('tr_ai_voicenote', '1'); } catch { /* private mode */ } }}>{a('dismiss', { defaultValue: 'Got it' })}</button>
        </div>
      )}
      <p className="aip-hint">
        {remaining != null && remaining <= 20 ? `${a('left', { n: remaining.toLocaleString(ui) })} · ` : ''}{a('hint2', { defaultValue: a('hint') })}
      </p>
    </footer>
  );

  return (
    <aside className={`aip${isPhone ? ' aip--phone' : ''}${isFull ? ' aip--full' : ''}`} role="dialog" aria-label={a('title')}>
      <header className="aip-head">
        <span className="aip-head-mark" aria-hidden="true"><ClaudeMark size={19} /></span>
        <div className="aip-title">
          <strong>{a('title')}</strong>
          <span>{a('powered')}</span>
        </div>
        {!isFull && (
          <button type="button" className="aip-iconbtn" onClick={showHistory} {...tip(a('chats', { defaultValue: 'Your chats' }), { 'aria-pressed': view === 'history' })}><History size={18} /></button>
        )}
        <button type="button" className="aip-iconbtn" onClick={newChat} {...tip(a('new_chat'))}><SquarePen size={18} /></button>
        {!isPhone && (
          <button type="button" className="aip-iconbtn" onClick={() => { setFull((f) => !f); setView('chat'); }} {...tip(isFull ? a('exit_full', { defaultValue: 'Exit full screen' }) : a('full_screen', { defaultValue: 'Full screen' }))}>
            {isFull ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
        )}
        <button type="button" className="aip-iconbtn" onClick={() => { setFull(false); onClose(); }} {...tip(a('close'))}><X size={19} /></button>
      </header>

      {isFull ? (
        <div className="aip-cols">
          <nav className="aip-side" aria-label={a('chats', { defaultValue: 'Your chats' })}>{chatsList}</nav>
          <div className="aip-main">
            <div className="aip-body" ref={listRef}><div className="aip-col">{msgs.length === 0 ? empty : thread}</div></div>
            <div className="aip-col">{footer}</div>
          </div>
        </div>
      ) : (
        <>
          <div className="aip-body" ref={listRef}>{view === 'history' ? chatsList : msgs.length === 0 ? empty : thread}</div>
          {view === 'chat' && footer}
        </>
      )}
    </aside>
  );
}
