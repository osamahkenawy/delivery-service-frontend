/**
 * The merchant profile's Customers tab (release 1.8f-a, Figma Merchants M7 228:1272 and M7a; design
 * docs/release-1.8f-2026-11/DESIGN-a.md, R10 to R24). Their customers, read only: the people this merchant sent orders
 * to, one per phone (its last 8 digits; the server decides who counts and never mixes merchants or companies).
 * Three number cards (Their customers, Order again, Average cash order: always the whole book's), a search by phone or
 * name, the table (25 a page, newest first, Show more) with one chip a row (the latest note for drivers, else Top
 * customer), and one customer's card (last address, note for drivers, last order, messages): beside the table from
 * 1100 px, else a sheet from the inline end (full screen at 640 px and under) that the phone's Back closes. The privacy
 * note says other merchants never see them. ?customer=<key> (7 or 8 digits) holds the open card; nothing is picked and
 * no card is fetched unasked.
 * Data: GET /clients/:id/customers (search, after) and GET /clients/:id/customers/:key. The server checks Merchants; the
 * profile shows this tab only with the overview's can_merchants. onCount(n) gives the tab's pill its number.
 */
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { NavArrowLeft, NavArrowRight, Search, Xmark } from 'iconoir-react';
import api from '../../lib/api';
import { isRtlLang } from '../../lib/rtl';
import NumberCard, { NumberCards } from '../ui/NumberCard';

// A name, area, address or note in another script keeps its own direction (first strong isolate); an order number inside
// a sentence reads left to right (left to right isolate)
const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;
const ltr = (s) => `${String.fromCharCode(0x2066)}${s ?? ''}${String.fromCharCode(0x2069)}`;
// Counts and amounts with Western digits in every language
const en = (n) => (Number(n) || 0).toLocaleString('en-US');
const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const money = (v, cur) => `${cur || ''} ${amt(v)}`.trim();
const KEY = /^\d{7,8}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WIDE = '(min-width: 1100px)';
const FINE = '(pointer: fine)';
const CHANNELS = ['whatsapp', 'sms', 'email'];
// Arabic Indic and Persian digits read as 0 to 9, as the server reads a search (R15)
const western = (s) => Array.from(String(s ?? ''), (c) => {
  const n = c.charCodeAt(0);
  return (n >= 0x660 && n <= 0x669) || (n >= 0x6f0 && n <= 0x6f9) ? String(n % 16) : c;
}).join('');
// Invisible direction and spacing marks a copied phone or name brings (WhatsApp's U+202A and U+202C, U+200E, U+200F, U+061C,
// this file's own ltr() and iso() isolates): dropped as the server drops them (fix A1); ZWNJ and ZWJ stay
const MARKS = /[\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;
// A typed phone (the top search's test): only digits, spaces, plus, minus, brackets and dots; its digits without leading zeros
const phoneDigits = (s) => {
  const w = western(s).replace(MARKS, '').trim();
  return /^[\d\s+\-().]+$/.test(w) ? w.replace(/\D/g, '').replace(/^0+/, '') : null;
};
// The call link dials the phone as stored: its digits and a leading plus, no dial code added (R16)
const telHref = (phone) => `tel:${western(phone).replace(/[^\d+]/g, '')}`;
const addDay = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const asDate = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };

/** matchMedia as state (the live map's setup panel pattern) */
function useMedia(query) {
  const [on, setOn] = useState(() => {
    try { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(query).matches; } catch { return false; }
  });
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia(query);
    const sync = () => setOn(mq.matches);
    sync();
    if (mq.addEventListener) mq.addEventListener('change', sync);
    else mq.addListener(sync);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', sync);
      else mq.removeListener(sync);
    };
  }, [query]);
  return on;
}

export default function MerchantCustomers({ id, name, reloadKey = 0, onCount, onOpenOrder }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const rtl = isRtlLang(lang);
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const wide = useMedia(WIDE);
  const fine = useMedia(FINE);
  const nameId = useId();

  // The open card: ?customer=<key>, 7 or 8 digits, else ignored (R20)
  const raw = params.get('customer') || '';
  const picked = KEY.test(raw) ? raw : null;

  const [typed, setTyped] = useState('');
  const [q, setQ] = useState(''); // what was sent: the box 300 ms after typing stops, at most 60 characters
  const [list, setList] = useState(null); // the answer for q: { q, rows, total, more, next, searched, today, currency }
  const [numbers, setNumbers] = useState(null); // the whole book's numbers (a first page without a search)
  const [loading, setLoading] = useState(true);
  const [fail, setFail] = useState(''); // '' | 'busy' | 'error' for the current query
  const [paging, setPaging] = useState(false);
  const [pageFail, setPageFail] = useState('');
  const [card, setCard] = useState(null); // { key, state: 'loading' | 'ok' | 'error' | 'missing', data }
  const [cardTick, setCardTick] = useState(0);

  const seq = useRef(0); // the list answer that counts; older ones are dropped
  const pendingOpen = useRef(null); // Enter before its answer: that query's first row opens when it comes
  const pickedRow = useRef(null); // the row a pick came from, for the card's facts while it loads
  const focusRow = useRef(null);
  const focusedOnce = useRef(false);
  const searchRef = useRef(null);
  const moreRef = useRef(null);
  const bodyRef = useRef(null);
  const sheetRef = useRef(null);
  const backRef = useRef(null);
  // The latest values for callbacks made once: React Router's setter reads the search params of its own render
  const latest = useRef({});
  latest.current = { setParams, wide, picked, onCount };

  const fmt = useMemo(() => {
    const make = (opts) => {
      try { return new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { ...opts, timeZone: 'UTC' }); } catch { return new Intl.DateTimeFormat('en', { ...opts, timeZone: 'UTC' }); }
    };
    return { short: make({ day: 'numeric', month: 'short' }), year: make({ day: 'numeric', month: 'short', year: 'numeric' }),
      full: make({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) };
  }, [lang]);
  // A day key of the company's calendar: Today, Yesterday, 4 Nov, or 4 Nov 2025 in another year (R16)
  const dayLabel = (key, today) => {
    if (!DAY.test(key || '')) return '';
    const known = DAY.test(today || '');
    if (known && key === today) return t('merchantPickups.today', 'Today');
    if (known && key === addDay(today, -1)) return t('merchantPickups.yesterday', 'Yesterday');
    return (known && key.slice(0, 4) !== today.slice(0, 4) ? fmt.year : fmt.short).format(asDate(key));
  };
  const dayFull = (key) => (DAY.test(key || '') ? fmt.full.format(asDate(key)) : '');
  const langName = (code) => { try { return new Intl.DisplayNames([lang], { type: 'language' }).of(code) || code; } catch { return code; } };
  const failText = (f) => (f === 'busy'
    ? t('merchantCustomers.busy', 'This list is busy right now. Try again in a moment.')
    : t('merchantCustomers.err_load', 'Couldn’t load their customers. Try again.'));

  // Picking a row: replace at 1100 px and wider; below, one history entry, so the phone's Back closes the sheet (R20)
  const pickRow = useCallback((row) => {
    if (!row?.key) return;
    pickedRow.current = row;
    const { setParams: set, wide: isWide, picked: now } = latest.current;
    if (row.key === now) return;
    set((prev) => { const n = new URLSearchParams(prev); n.set('customer', row.key); return n; },
      isWide ? { replace: true } : { state: { mcuSheet: true } });
  }, []);
  const close = useCallback(() => {
    if (location.state?.mcuSheet) { navigate(-1); return; }
    latest.current.setParams((prev) => { const n = new URLSearchParams(prev); n.delete('customer'); return n; }, { replace: true });
  }, [location.state, navigate]);

  const load = useCallback(async (query) => {
    const my = ++seq.current;
    setLoading(true); setFail(''); setPaging(false); setPageFail('');
    const r = await api.get(`/clients/${id}/customers`, { params: { search: query || undefined } }).catch(() => null);
    if (my !== seq.current) return;
    setLoading(false);
    if (!r?.success) { setFail(r?.code === 'CUSTOMERS_BUSY' ? 'busy' : 'error'); return; }
    const d = r.data || {};
    const rows = Array.isArray(d.rows) ? d.rows : [];
    setList({ q: query, rows, total: d.total == null ? null : Number(d.total), more: Number(d.more) || 0, next: d.next || null,
      searched: !!d.searched, today: d.today || '', currency: d.currency || '' });
    if (d.numbers) {
      setNumbers({ ...d.numbers, currency: d.currency || '' });
      latest.current.onCount?.(Number(d.numbers.customers) || 0);
    }
    // Enter opens the first row; from 1100 px a phone of 8 digits or more with exactly one match opens by itself (R15)
    if (pendingOpen.current != null && pendingOpen.current === query) {
      pendingOpen.current = null;
      if (rows.length) pickRow(rows[0]);
      return;
    }
    const digits = d.searched ? phoneDigits(query) : null;
    if (digits && digits.length >= 8 && Number(d.total) === 1 && rows.length === 1 && latest.current.wide) pickRow(rows[0]);
  }, [id, pickRow]);
  useEffect(() => { load(q); }, [load, q, reloadKey]);
  useEffect(() => {
    const h = setTimeout(() => setQ(typed.trim().slice(0, 60)), 300);
    return () => clearTimeout(h);
  }, [typed]);

  // Show more: the next page after the cursor, keys already shown dropped; the button keeps focus, and after the last
  // page focus moves to the first new row
  const showMore = async () => {
    // Not while a search or a reload is on its way: its answer replaces the list this page would follow (fix A5)
    if (loading || paging || !list?.next) return;
    const my = seq.current;
    const from = { q: list.q, next: list.next }; // the list this page follows
    const keep = document.activeElement === moreRef.current;
    setPaging(true); setPageFail('');
    const r = await api.get(`/clients/${id}/customers`, { params: { search: from.q || undefined, after: from.next } }).catch(() => null);
    if (my !== seq.current) return;
    setPaging(false);
    if (!r?.success) { setPageFail(r?.code === 'CUSTOMERS_BUSY' ? 'busy' : 'error'); return; }
    const d = r.data || {};
    const got = (Array.isArray(d.rows) ? d.rows : []).filter((x) => x?.key);
    const more = Number(d.more) || 0;
    setList((prev) => {
      // Only onto the list it was asked for
      if (!prev || prev.q !== from.q || prev.next !== from.next) return prev;
      const seen = new Set(prev.rows.map((x) => x.key));
      const add = got.filter((x) => !seen.has(x.key));
      if (keep && more === 0 && add.length) focusRow.current = add[0].key;
      return { ...prev, rows: [...prev.rows, ...add], more, next: more > 0 ? d.next || null : null };
    });
  };
  useEffect(() => {
    const k = focusRow.current;
    if (!k) return;
    focusRow.current = null;
    bodyRef.current?.querySelector(`tr[data-key="${k}"]`)?.focus();
  }, [list]);

  const empty = !!numbers && Number(numbers.customers) === 0;

  // The card: fetched only for a picked key; an answer for an older pick is dropped
  useEffect(() => {
    if (!picked || empty) { setCard(null); return undefined; }
    let alive = true;
    setCard((c) => ({ key: picked, state: 'loading', data: c?.key === picked ? c.data : null }));
    api.get(`/clients/${id}/customers/${picked}`).then((r) => {
      if (!alive) return;
      if (r?.success && r.data) setCard({ key: picked, state: 'ok', data: r.data });
      else setCard({ key: picked, state: ['CUSTOMER_NOT_FOUND', 'BAD_KEY'].includes(r?.code) ? 'missing' : 'error', data: null });
    }).catch(() => { if (alive) setCard({ key: picked, state: 'error', data: null }); });
    return () => { alive = false; };
  }, [id, picked, empty, cardTick, reloadKey]);

  // Closing the card or the sheet gives focus back to its row
  const wasPicked = useRef(picked);
  useEffect(() => {
    const before = wasPicked.current;
    wasPicked.current = picked;
    if (before && !picked) bodyRef.current?.querySelector(`tr[data-key="${before}"]`)?.focus();
  }, [picked]);

  // Below 1100 px the card is a sheet: the page under it doesn't scroll, focus moves in
  const sheetOpen = !wide && !!picked && !!list && !empty;
  useEffect(() => {
    if (!sheetOpen) return undefined;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    backRef.current?.focus();
    return () => { document.body.style.overflow = before; };
  }, [sheetOpen]);
  const sheetKeys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    const items = [...(sheetRef.current?.querySelectorAll('a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])') || [])]
      .filter((el) => el.getClientRects().length > 0);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  // The search gets focus when the tab opens, only with a mouse at 1100 px and wider and no card in the address
  useEffect(() => {
    if (focusedOnce.current || !list) return;
    focusedOnce.current = true;
    if (wide && fine && !picked && !empty) searchRef.current?.focus({ preventScroll: true });
  }, [list, wide, fine, picked, empty]);

  const clearSearch = () => { pendingOpen.current = null; setTyped(''); setQ(''); searchRef.current?.focus(); };
  const onSearchKey = (e) => {
    if (e.key === 'Escape') {
      if (typed) { e.preventDefault(); e.stopPropagation(); pendingOpen.current = null; setTyped(''); setQ(''); }
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const now = typed.trim().slice(0, 60);
    if (now !== q || loading) { pendingOpen.current = now; setQ(now); return; }
    if (list?.rows?.length) pickRow(list.rows[0]);
  };

  if (!list && fail) {
    return <div className="mpf-error" role="alert">{failText(fail)} <button type="button" className="mpf-btn" onClick={() => load(q)}>{t('common.retry', 'Retry')}</button></div>;
  }
  if (!list) return <div className="mpf-loading">{t('common.loading', 'Loading...')}</div>;

  const who = iso(name);
  const nb = numbers;
  const rows = list.rows;
  const noMatch = !fail && list.searched && rows.length === 0;
  const none = (text) => <span className="mpf-muted">{text}</span>;
  const areaOf = (r) => (r.area ? <span dir="auto">{r.area}</span> : none(t('merchantProfile.no_area', 'No area given')));
  // One chip a row (R12): the latest note for drivers, else Top customer
  const chipOf = (r) => {
    if (r.chip?.kind === 'note' && r.chip.text) return <span className="mpf-chip is-info mcu-chip" dir="auto" title={r.chip.text}>{r.chip.text}</span>;
    if (r.chip?.kind === 'top') {
      const top = t('merchantCustomers.top', 'Top customer');
      return <span className="mpf-chip is-ok mcu-chip" dir="auto" title={top}>{top}</span>;
    }
    return null;
  };

  // The card: the row's facts at once, the rest when its answer comes (R13)
  const d = card?.key === picked ? card.data : null;
  const cstate = card?.key === picked ? card.state : 'loading';
  const head = picked ? (d || rows.find((r) => r.key === picked) || (pickedRow.current?.key === picked ? pickedRow.current : null)) : null;
  const place = head ? [head.area, d?.building].filter(Boolean).map(iso).join(' ') : '';
  const facts = head ? [
    head.phone ? <a key="tel" className="mcu-tel" href={telHref(head.phone)}><bdi dir="ltr">{head.phone}</bdi></a> : null,
    place ? <span key="place">{place}</span> : null,
    <span key="orders">{t('merchantCustomers.orders_with', { count: Number(head.orders) || 0, replace: { count: en(head.orders), name: who }, defaultValue: '{{count}} orders with {{name}}' })}</span>,
  ].filter(Boolean) : [];
  const channels = d ? CHANNELS.filter((c) => (d.messages?.channels || []).includes(c)) : [];
  const said = channels.map((c) => {
    if (c === 'whatsapp') {
      return d.messages?.whatsapp_lang
        ? t('merchantCustomers.wa_lang', { lang: langName(d.messages.whatsapp_lang), defaultValue: 'WhatsApp, {{lang}}' })
        : t('merchantPanel.whatsapp', 'WhatsApp');
    }
    return c === 'sms' ? t('merchantCustomers.sms', 'SMS') : t('merchantCustomers.email', 'Email');
  });
  const cardBody = picked && (
    <>
      <div className="mcu-card-head">
        <div className="mcu-card-who">
          <h3 id={nameId} className={head ? 'mcu-card-name' : 'mcu-sr'}>
            {head?.name ? iso(head.name) : head ? t('merchantCustomers.no_name', 'No name given') : t('merchantCustomers.c_customer', 'Customer')}
          </h3>
          {head?.top && <span className="mpf-chip is-ok">{t('merchantCustomers.top', 'Top customer')}</span>}
        </div>
        {wide && (
          <button type="button" className="mcu-x" onClick={close} aria-label={t('common.close', 'Close')} title={t('common.close', 'Close')}>
            <Xmark width={18} height={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {facts.length > 0 && <p className="mcu-facts">{facts.map((f, i) => <Fragment key={i}>{i > 0 && ' · '}{f}</Fragment>)}</p>}
      {!d && cstate === 'loading' && <p className="mcu-wait">{t('common.loading', 'Loading...')}</p>}
      {!d && cstate === 'error' && (
        <div className="mpf-error" role="alert">
          {t('merchantCustomers.err_card', 'Couldn’t load this customer. Try again.')}{' '}
          <button type="button" className="mpf-btn" onClick={() => setCardTick((x) => x + 1)}>{t('common.retry', 'Retry')}</button>
        </div>
      )}
      {!d && cstate === 'missing' && (
        <div className="mcu-missing">
          <p>{t('merchantCustomers.not_found', { name: who, defaultValue: 'No orders from this number with {{name}}.' })}</p>
          <button type="button" className="mpf-btn" onClick={close}>{t('common.close', 'Close')}</button>
        </div>
      )}
      {d && (
        <dl className="mpf-dl mcu-dl">
          <dt>{t('merchantCustomers.last_address', 'Last address')}</dt>
          <dd>{d.last_address ? iso(d.last_address) : none(t('merchantCustomers.no_address', 'No address yet'))}</dd>
          <dt>{t('merchantCustomers.note', 'Note for drivers')}</dt>
          <dd>{d.note?.text ? (<>
            <span className="mcu-note" dir="auto">{d.note.text}</span>
            {d.note.from_last === false && d.note.order_number && (
              <span className="mcu-src">{t('merchantCustomers.note_from', { order: ltr(d.note.order_number), day: dayLabel(d.note.day, d.today), defaultValue: 'From {{order}} · {{day}}' })}</span>
            )}
          </>) : none(t('merchantCustomers.no_note', 'No note yet'))}</dd>
          <dt>{t('merchantCustomers.last_order', 'Last order')}</dt>
          <dd>{d.last_order?.id ? (<>
            <button type="button" className="mpf-link mcu-order" onClick={() => onOpenOrder?.(d.last_order.id)}><bdi dir="ltr">{d.last_order.order_number}</bdi></button>
            {Number(d.last_order.cash) > 0 && <>{' · '}<bdi dir="ltr">{money(d.last_order.cash, d.currency)}</bdi></>}
          </>) : none(t('merchantsList.none', 'none'))}</dd>
          <dt>{t('merchantCustomers.messages', 'Messages')}</dt>
          <dd>{said.length ? said.join(' · ') : none(t('merchantCustomers.no_messages', 'No messages yet'))}</dd>
        </dl>
      )}
    </>
  );

  const tableCard = (
    <section className="mpf-card mcu-table-card">
      <div className="mcu-head">
        <div className="mcu-search">
          <Search width={16} height={16} aria-hidden="true" />
          <input ref={searchRef} type="search" dir="auto" maxLength={60} value={typed} autoComplete="off" spellCheck={false}
            onChange={(e) => setTyped(e.target.value)} onKeyDown={onSearchKey}
            placeholder={t('merchantCustomers.search', 'Phone or name')}
            aria-label={t('merchantCustomers.search_label', 'Search their customers by phone or name')} />
          {typed && (
            <button type="button" className="mcu-clear" onClick={clearSearch} aria-label={t('merchantCustomers.clear', 'Clear search')} title={t('merchantCustomers.clear', 'Clear search')}>
              <Xmark width={14} height={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {fail ? (
        <div className="mpf-error" role="alert">{failText(fail)} <button type="button" className="mpf-btn" onClick={() => load(q)}>{t('common.retry', 'Retry')}</button></div>
      ) : noMatch ? (
        <div className="mcu-nomatch">
          <p>{t('merchantCustomers.no_match', { q: iso(list.q), defaultValue: 'No customer matches “{{q}}”.' })}</p>
          <button type="button" className="mpf-btn" onClick={clearSearch}>{t('merchantCustomers.clear', 'Clear search')}</button>
        </div>
      ) : (
        <div className="mcu-scroll">
          <table className="mpf-table mcu-table" aria-label={t('merchantCustomers.n_customers', 'Their customers')} aria-busy={loading ? 'true' : undefined}>
            <thead>
              <tr>
                <th scope="col" className="mcu-c-who">{t('merchantCustomers.c_customer', 'Customer')}</th>
                <th scope="col" className="mcu-c-area">{t('merchantCustomers.c_area', 'Area')}</th>
                <th scope="col" className="mcu-c-n">{t('merchantCustomers.c_orders', 'Orders')}</th>
                <th scope="col" className="mcu-c-last">{t('merchantCustomers.c_last', 'Last')}</th>
                <th scope="col" className="mcu-c-tag"><span className="mcu-sr">{t('merchantCustomers.c_tag', 'Note or tag')}</span></th>
              </tr>
            </thead>
            <tbody ref={bodyRef}>
              {rows.map((r) => {
                const on = r.key === picked;
                const chip = chipOf(r);
                const last = dayLabel(r.last_day, list.today);
                const full = dayFull(r.last_day);
                return (
                  <tr key={r.key} data-key={r.key} tabIndex={0} className={on ? 'is-on' : undefined} aria-current={on ? 'true' : undefined}
                    onClick={() => pickRow(r)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickRow(r); } }}>
                    <td className="mcu-c-who">
                      <span className={r.name ? 'mcu-name' : 'mcu-name is-none'}>{r.name ? iso(r.name) : t('merchantCustomers.no_name', 'No name given')}</span>
                      {r.phone && <span className="mcu-phone"><bdi dir="ltr">{r.phone}</bdi></span>}
                      {/* 640 px and under: AREA and LAST fold under the phone, the chip under them (R21) */}
                      <span className="mcu-fold">{areaOf(r)}{last && <>{' · '}<span title={full}>{last}</span></>}</span>
                      {chip && <span className="mcu-fold">{chip}</span>}
                    </td>
                    <td className="mcu-c-area">{areaOf(r)}</td>
                    <td className="mcu-c-n">{en(r.orders)}</td>
                    <td className="mcu-c-last" title={full}>{last}</td>
                    <td className="mcu-c-tag">{chip}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!fail && !noMatch && list.more > 0 && (
        <div className="mcu-foot" aria-live="polite">
          {/* Show more failed (Figma 393:1907): the error line takes the count's place and the button says Retry (fix A7) */}
          {pageFail ? <span className="mcu-foot-err">{failText(pageFail)}</span> : <span>{list.searched
            ? t('merchantCustomers.more_found', { count: list.more, replace: { count: en(list.more) }, defaultValue: '{{count}} more' })
            : t('merchantCustomers.more', { count: list.more, replace: { count: en(list.more) }, defaultValue: '{{count}} more · search by phone or name' })}</span>}
          <button ref={moreRef} type="button" className="mpf-btn mcu-more" aria-disabled={paging || loading ? 'true' : undefined} onClick={showMore}>
            {paging ? t('common.loading', 'Loading...') : pageFail ? t('common.retry', 'Retry') : t('merchantProfile.more', 'Show more')}
          </button>
        </div>
      )}
    </section>
  );

  return (
    <div className="mcu">
      {nb && (
        <NumberCards label={t('merchantCustomers.numbers', 'Their customers in numbers')}>
          <NumberCard label={t('merchantCustomers.n_customers', 'Their customers')} icon="map-pin" value={en(nb.customers)}
            title={t('merchantCustomers.n_customers_tip', { name: who, defaultValue: 'People {{name}} sent orders to, counted by phone number, all time' })} />
          <NumberCard label={t('merchantCustomers.n_again', 'Order again')} icon="lightning"
            value={nb.order_again_pct == null ? t('merchantCustomers.n_none', 'not yet') : `${en(nb.order_again_pct)}%`} muted={nb.order_again_pct == null}
            sub={Number(nb.repeat) > 0 ? t('merchantCustomers.n_again_sub', { replace: { count: en(nb.repeat), total: en(nb.customers) }, defaultValue: '{{count}} of {{total}}' }) : undefined}
            title={t('merchantCustomers.n_again_tip', 'Customers with 2 or more orders, all time')} />
          <NumberCard label={t('merchantCustomers.n_avg', 'Average cash order')} icon="banknotes"
            currency={nb.avg_cash != null && nb.currency ? nb.currency : undefined}
            value={nb.avg_cash == null ? t('merchantCustomers.n_none', 'not yet') : amt(nb.avg_cash)} muted={nb.avg_cash == null}
            sub={nb.avg_cash == null ? undefined : t('merchantCustomers.n_avg_sub', { count: Number(nb.cash_orders) || 0, replace: { count: en(nb.cash_orders) }, defaultValue: 'from {{count}} delivered cash orders' })}
            title={t('merchantCustomers.n_avg_tip', 'Cash to collect on their delivered cash orders, all time')} />
        </NumberCards>
      )}

      <div className="mcu-split">
        <div className="mcu-main">
          {empty
            ? <section className="mpf-card"><p className="mpf-empty">{t('merchantCustomers.empty', { name: who, defaultValue: 'No customers yet. People {{name}} sends orders to show up here.' })}</p></section>
            : tableCard}
        </div>
        <div className="mcu-side">
          {wide && !empty && (picked
            ? <section className="mpf-card mcu-card" role="region" aria-labelledby={nameId}>{cardBody}</section>
            : <div className="mpf-card mcu-hint"><p>{t('merchantCustomers.pick', 'Pick a customer to see their last address, note for drivers and messages.')}</p></div>)}
          <p className="mcu-privacy">{t('merchantCustomers.privacy', { name: who, defaultValue: 'Customers belong to {{name}}. Other merchants never see their names or orders.' })}</p>
        </div>
      </div>

      {sheetOpen && (
        <div className="mcu-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div ref={sheetRef} className="mcu-sheet" role="dialog" aria-modal="true" aria-labelledby={nameId} onKeyDown={sheetKeys}>
            <div className="mcu-sheet-top">
              <button ref={backRef} type="button" className="mcu-back" onClick={close}>
                {rtl ? <NavArrowRight width={18} height={18} aria-hidden="true" /> : <NavArrowLeft width={18} height={18} aria-hidden="true" />}
                {t('merchantCustomers.back', 'Back to customers')}
              </button>
            </div>
            <div className="mcu-sheet-body">{cardBody}</div>
          </div>
        </div>
      )}
    </div>
  );
}
