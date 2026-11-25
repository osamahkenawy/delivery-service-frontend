/**
 * ZonePicker: the Delivery zone field of the New order sheet, its other stops and the Edit order form (Nov 13 2026,
 * owner: "delivery zones here in create new order should be nice and has search on it incase if u have a lot of zones").
 * It replaces a native select and keeps its value: '' = from the pin (the server finds the zone the drop off pin falls
 * in), else the zone id as a string.
 *
 * The button looks like the form's other inputs and shows the zone chosen, or "From the pin · <the pin's zone>", or
 * "Outside your delivery areas" in amber when the pin is in none of the zones. It opens a list with a search box:
 * "From the pin" first, then the pin's zone, then the others by name (zones switched off last). The search matches the
 * zone name, region and city, ignoring case, accents and Arabic marks and letter forms (foldText).
 *
 * Each row shows the zone's region or city and the price a delivery there starts from, worked out from the pricing rules
 * the way the server picks them (lib/pricing.js quoteDeliveryFee: the merchant's own rule, then the zone's, the client
 * type's, the general one, else the zone's old base fee). Pricing rules are for admins only (/api/pricing), so other
 * roles see no prices rather than a guess (the zone's own base_delivery_fee only applies when no rule matches).
 *
 * Rows have a fixed height and only the ones in view are drawn, so 500 zones stay quick. Keyboard: arrows and Page up or
 * down move, Enter picks, Escape and Tab close; typing on the closed button opens it with the search filled. The list
 * sits in a portal (position fixed) so the sheet's scrolling body never clips it; on a phone it is the screen's width.
 * Admins get "Manage zones" (/zones, in a new tab so the order being typed stays).
 *
 * Props: value, onChange(value), zones (the zones to offer), lat and lng (the drop off pin), pinZone (the zone the pin
 * falls in when the form has found it already; null = none), currency, clientId, clientType and orderType (for the
 * prices), className (the form's input class: nos-input, od-edit-input), id, labelId (the visible label's id),
 * fallbackName (the chosen zone's name while the zones load), disabled.
 */
import { useState, useEffect, useRef, useMemo, useContext, useId, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { NavArrowDown, Search, Check, MapPin, WarningTriangle, OpenNewWindow, Xmark } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { detectZoneAt, isZoneActive, zoneColor } from '../../lib/zoneGeo';
import { fmtCurrency } from '../../utils/currency';
import './ZonePicker.css';

const ROW = 48;           // a zone row's height in px (rows are windowed, so every row is this tall)
const OVERSCAN = 6;       // rows drawn above and below the visible ones
const PAGE = 7;           // Page up and Page down move this many rows
const EXPRESS = ['express', 'same_day'];               // lib/pricing.js EXPRESS_ORDER_TYPES
const CLIENT_TYPES = ['ecommerce', 'restaurant', 'corporate'];

/* ── Search text ──────────────────────────────────────────────────
   Compatibility forms folded (NFKD), every combining mark dropped: Latin accents, Arabic harakat, and the hamza and
   madda that NFKD splits off alef, waw and yeh. Then alef wasla, alef maqsura, Persian and Urdu yeh, keheh, teh marbuta,
   Urdu heh, dotless i and Arabic or Persian digits are evened out, tatweel removed, and the text lower cased.
   Built from code points so the file holds no hidden characters. */
const ch = (n) => String.fromCharCode(n);
const FOLD = new Map([
  [0x0671, 0x0627], [0x0649, 0x064A], [0x06CC, 0x064A], [0x06D2, 0x064A], [0x06A9, 0x0643],
  [0x0629, 0x0647], [0x06C1, 0x0647], [0x06BE, 0x0647], [0x0131, 0x0069],
].map(([a, b]) => [ch(a), ch(b)]));
for (let d = 0; d < 10; d += 1) { FOLD.set(ch(0x0660 + d), String(d)); FOLD.set(ch(0x06F0 + d), String(d)); }
const TATWEEL = ch(0x0640);
const MARKS = /\p{M}/gu;

export const foldText = (s) => {
  const base = String(s ?? '').normalize('NFKD').replace(MARKS, '').toLowerCase();
  let out = '';
  for (const c of base) { if (c !== TATWEEL) out += FOLD.get(c) ?? c; }
  return out.replace(/\s+/g, ' ').trim();
};

/* ── Prices ──────────────────────────────────────────────────────── */
const pf = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const isOn = (r) => r.is_active === true || Number(r.is_active) === 1;

// The pricing rules, shared by every picker for a minute (admins only: /api/pricing); false when they can't be read
const RULES_TTL = 60000;
let rulesCache = { at: 0, data: null, promise: null };
const freshRules = () => (rulesCache.at && Date.now() - rulesCache.at < RULES_TTL ? rulesCache.data : null);
const loadRules = () => {
  const fresh = freshRules();
  if (fresh !== null) return Promise.resolve(fresh);
  if (!rulesCache.promise) {
    rulesCache.promise = api.get('/pricing')
      .then(r => (r?.success && Array.isArray(r.data) ? r.data : false))
      .catch(() => false)
      .then(data => { rulesCache = { at: Date.now(), data, promise: null }; return data; });
  }
  return rulesCache.promise;
};

/**
 * What a delivery to each zone starts from: { [zoneId]: { fee, from } }, from = true when the rule adds per km, per kg
 * or a COD share on top. The rule is the one quoteDeliveryFee would take: active, this merchant's or nobody's, this zone's
 * or every zone's, this client type's or all; the merchant's first, then the zone's, then the client type's, then
 * priority, then the newest. The fee is its base (plus the express surcharge for express and same day orders), kept
 * between the rule's minimum and maximum. No rule: the zone's base fee when it has one, else no price.
 */
export const zonePrices = (rules, zones, clientId, clientType, orderType) => {
  const cid = Number(clientId) || null;
  const ct = CLIENT_TYPES.includes(clientType) ? clientType : 'all';
  const tier = (r) => [r.client_id ? 0 : 1, r.zone_id ? 0 : 1, (r.client_type || 'all') === 'all' ? 1 : 0];
  const usable = (rules || [])
    .filter(r => isOn(r) && (!r.client_id || Number(r.client_id) === cid) && ['all', ct].includes(r.client_type || 'all'))
    .sort((a, b) => {
      const ta = tier(a), tb = tier(b);
      return ta[0] - tb[0] || ta[1] - tb[1] || ta[2] - tb[2] || pf(b.priority) - pf(a.priority) || Number(b.id) - Number(a.id);
    });
  const express = EXPRESS.includes(orderType);
  const out = {};
  for (const z of zones) {
    const zid = Number(z.id);
    const r = usable.find(x => !x.zone_id || Number(x.zone_id) === zid);
    if (r) {
      const max = pf(r.max_price) || 999999;
      const fee = Math.max(pf(r.min_price), Math.min(pf(r.base_price) + (express ? pf(r.express_surcharge) : 0), max));
      out[String(z.id)] = { fee: Math.round(fee * 100) / 100, from: pf(r.price_per_km) > 0 || pf(r.price_per_kg) > 0 || pf(r.cod_fee_pct) > 0 };
    } else if (pf(z.base_delivery_fee) > 0) {
      out[String(z.id)] = { fee: Math.round(pf(z.base_delivery_fee) * 100) / 100, from: false };
    }
  }
  return out;
};

/* The zone's city and region, each once */
const placeOf = (z) => {
  const parts = [];
  for (const p of [z?.city, z?.emirate]) {
    const s = String(p || '').trim();
    if (s && !parts.some(x => foldText(x) === foldText(s))) parts.push(s);
  }
  return parts.join(' · ');
};

const hasCoord = (v) => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v));

export default function ZonePicker({
  value = '', onChange, zones = [], lat, lng, pinZone, currency = 'AED', clientId, clientType, orderType,
  className = '', id, labelId, fallbackName = '', disabled = false,
}) {
  const { t, i18n } = useTranslation();
  const { user } = useContext(AuthContext) || {};
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';           // who can open /zones (AdminRoute)
  const canPrice = user?.role === 'admin' || !!user?.permissions?.platform_owner;    // who can read /api/pricing
  const uid = useId();
  const listId = `${uid}-list`;
  const valueId = `${uid}-value`;
  const optId = (i) => `${uid}-o${i}`;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);          // 0 = From the pin, i = the list's row i - 1
  const [scrollTop, setScrollTop] = useState(0);
  const [pos, setPos] = useState(null);
  const [rules, setRules] = useState(freshRules);
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const inputRef = useRef(null);
  const scrollRef = useRef(null);
  const manageRef = useRef(null);
  const scrimRef = useRef(null);

  const val = value === null || value === undefined ? '' : String(value);
  const chosen = val ? zones.find(z => String(z.id) === val) || null : null;

  // The pin and the zone it falls in (the form's own answer when it gave one)
  const hasPin = hasCoord(lat) && hasCoord(lng);
  const activeZones = useMemo(() => zones.filter(isZoneActive), [zones]);
  const pinFound = useMemo(() => {
    if (pinZone !== undefined) return pinZone || null;
    return hasPin ? detectZoneAt(activeZones, Number(lat), Number(lng)) : null;
  }, [pinZone, hasPin, activeZones, lat, lng]);
  const pinId = pinFound ? String(pinFound.id) : '';
  const outside = hasPin && activeZones.length > 0 && !pinFound;

  const collator = useMemo(() => {
    try { return new Intl.Collator(i18n.language || undefined, { numeric: true, sensitivity: 'base' }); }
    catch { return new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }); }
  }, [i18n.language]);

  // Each zone with its search text, once per zones list
  const items = useMemo(() => zones.map(z => {
    const name = String(z.name || '');
    const place = placeOf(z);
    return { z, id: String(z.id), name, place, on: isZoneActive(z), nameKey: foldText(name), key: foldText(`${name} ${z.city || ''} ${z.emirate || ''}`) };
  }), [zones]);

  // What the list shows: the matches, the pin's zone first, then names that start with the search, then the rest by
  // name; zones switched off last
  const list = useMemo(() => {
    const q = foldText(query);
    const words = q ? q.split(' ') : [];
    const rank = (it) => {
      if (pinId && it.id === pinId) return 0;
      if (!it.on) return 9;
      if (!q) return 1;
      if (it.nameKey.startsWith(q)) return 1;
      if (it.nameKey.split(' ').some(w => w.startsWith(words[0]))) return 2;
      return it.nameKey.includes(words[0]) ? 3 : 4;
    };
    return items
      .filter(it => words.every(w => it.key.includes(w)))
      .map(it => ({ it, r: rank(it) }))
      .sort((a, b) => a.r - b.r || collator.compare(a.it.name, b.it.name))
      .map(x => x.it);
  }, [items, query, pinId, collator]);

  // Prices: the rules once the list first opens (admins), worked out for these zones while it is open
  useEffect(() => {
    if (!open || !canPrice) return undefined;
    let live = true;
    loadRules().then(d => { if (live) setRules(d); });
    return () => { live = false; };
  }, [open, canPrice]);
  const prices = useMemo(() => (open && canPrice && Array.isArray(rules) ? zonePrices(rules, zones, clientId, clientType, orderType) : null),
    [open, canPrice, rules, zones, clientId, clientType, orderType]);
  const money = (v) => fmtCurrency(v, currency || 'AED');

  /* ── Where the list sits. Wider screens: under the button (above when there is more room there), at least 340 px wide,
     its start edge on the button's start edge (RTL: the right edge). Phones: the screen's width at the top of what can
     be seen, so the keyboard that opens for the search never covers it ── */
  const place = useCallback(() => {
    const b = btnRef.current;
    if (!b) return;
    const r = b.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const rtl = window.getComputedStyle(b).direction === 'rtl';
    if (vw <= 640) {
      const vv = window.visualViewport;
      const vh = vv ? vv.height : window.innerHeight;
      setPos({ left: 8, width: vw - 16, room: Math.max(200, Math.min(520, vh - 16)), rtl, phone: true, top: (vv ? vv.offsetTop : 0) + 8 });
      return;
    }
    const vh = window.innerHeight;
    if (r.bottom < 0 || r.top > vh) { setOpen(false); setQuery(''); return; }   // the button scrolled out of view
    const width = Math.min(Math.max(r.width, 340), 480, vw - 16);
    const left = Math.max(8, Math.min(rtl ? r.right - width : r.left, vw - width - 8));
    const below = vh - r.bottom - 12;
    const above = r.top - 12;
    const down = below >= 300 || below >= above;
    const room = Math.max(200, Math.min(500, down ? below : above));
    setPos({ left, width, room, rtl, phone: false, top: down ? r.bottom + 6 : undefined, bottom: down ? undefined : vh - r.top + 6 });
  }, []);

  const listH = pos ? Math.max(ROW * 2, Math.min(ROW * 7, pos.room - 160)) : ROW * 7;
  const viewH = Math.min(listH, list.length * ROW);

  // Scroll the list so row i shows (center: in the middle, on opening)
  const showRow = (i, center = false) => {
    const el = scrollRef.current;
    if (!el || i < 0) return;
    const h = el.clientHeight || viewH;
    const top = i * ROW;
    let st = el.scrollTop;
    if (center) st = top - (h - ROW) / 2;
    else if (top < st) st = top;
    else if (top + ROW > st + h) st = top + ROW - h;
    st = Math.max(0, Math.min(st, list.length * ROW - h));
    el.scrollTop = st;
    setScrollTop(st);
  };

  const openPicker = (q = '') => {
    if (disabled) return;
    place();
    setQuery(q);
    setOpen(true);
  };
  const close = (refocus) => {
    setOpen(false);
    setQuery('');
    if (refocus) { try { btnRef.current?.focus({ preventScroll: true }); } catch { btnRef.current?.focus(); } }
  };
  const pick = (v) => {
    close(true);
    if (String(v) !== val) onChange?.(String(v));
  };
  const choose = (i) => {
    if (i === 0) { pick(''); return; }
    const it = list[i - 1];
    if (it) pick(it.id);
  };

  // On opening: the search box takes the focus (the typed letter stays, the caret after it)
  useEffect(() => {
    if (!open) return undefined;
    const raf = window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      try { el.focus({ preventScroll: true }); } catch { el.focus(); }
      const n = el.value.length;
      try { el.setSelectionRange(n, n); } catch { /* not a text field */ }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  // The row to start on: the zone chosen when nothing is typed (scrolled to the middle), else the first match
  useEffect(() => {
    if (!open) return;
    if (!query) {
      const i = val ? list.findIndex(it => it.id === val) : -1;
      setActive(i >= 0 ? i + 1 : 0);
      if (i >= 0) showRow(i, true);
      else if (scrollRef.current) { scrollRef.current.scrollTop = 0; setScrollTop(0); }
    } else {
      setActive(list.length ? 1 : 0);
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
      setScrollTop(0);
    }
  }, [open, query]); // eslint-disable-line react-hooks/exhaustive-deps

  // While open: a press outside closes it; scrolling, resizing and the phone keyboard move it with the button
  useEffect(() => {
    if (!open) return undefined;
    // (the phone scrim closes on its own click, so the tap never reaches what is under it)
    const down = (e) => {
      if (popRef.current?.contains(e.target) || btnRef.current?.contains(e.target) || scrimRef.current?.contains(e.target)) return;
      setOpen(false);
      setQuery('');
    };
    const move = (e) => { if (!(e?.target instanceof Node) || !popRef.current?.contains(e.target)) place(); };
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('resize', move);
    window.addEventListener('scroll', move, true);
    window.visualViewport?.addEventListener('resize', move);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('resize', move);
      window.removeEventListener('scroll', move, true);
      window.visualViewport?.removeEventListener('resize', move);
    };
  }, [open, place]);

  const total = list.length + 1;
  const act = Math.min(active, total - 1);
  const goTo = (i) => {
    const n = Math.max(0, Math.min(total - 1, i));
    setActive(n);
    if (n > 0) showRow(n - 1);
  };

  const onTriggerKey = (e) => {
    if (open || disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') { e.preventDefault(); openPicker(); return; }
    // A letter or digit typed on the button opens the list with the search started
    if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); openPicker(e.key); }
  };

  const onSearchKey = (e) => {
    if (e.nativeEvent?.isComposing) return;
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); goTo(act + 1); break;
      case 'ArrowUp': e.preventDefault(); goTo(act - 1); break;
      case 'PageDown': e.preventDefault(); goTo(act + PAGE); break;
      case 'PageUp': e.preventDefault(); goTo(act - PAGE); break;
      case 'Enter':
        // Never the sheet's own Enter (it saves the order)
        e.preventDefault(); e.stopPropagation();
        if (query && !list.length) break;
        choose(act);
        break;
      case 'Escape':
        // Only this list closes, not the sheet around it
        e.preventDefault(); e.stopPropagation(); close(true); break;
      case 'Tab':
        // Tab goes on to Manage zones when it shows, else the list closes and the button keeps the focus
        e.preventDefault(); e.stopPropagation();
        if (!e.shiftKey && manageRef.current) manageRef.current.focus();
        else close(true);
        break;
      default:
    }
  };

  /* ── The button ── */
  const fromPin = t('orders.sheet.zone_from_pin', 'From the pin');
  const outsideText = t('orders.sheet.outside', 'Outside your delivery areas');
  let shown;
  let plain;
  if (val) {
    const name = chosen ? String(chosen.name || '') : (fallbackName || `#${val}`);
    const where = chosen ? placeOf(chosen) : '';
    plain = where ? `${name} · ${where}` : name;
    shown = (<>
      <span className="zp-dot" style={{ background: chosen ? zoneColor(chosen) : '#94a3b8' }} aria-hidden="true" />
      <span className="zp-v-name">{name}</span>
      {where && <span className="zp-v-sub">{where}</span>}
    </>);
  } else if (pinFound) {
    plain = `${fromPin} · ${pinFound.name}`;
    shown = (<>
      <MapPin className="zp-v-ico" width={15} height={15} aria-hidden="true" />
      <span className="zp-v-muted">{fromPin}</span>
      <span className="zp-v-sep" aria-hidden="true">·</span>
      <span className="zp-v-name">{pinFound.name}</span>
    </>);
  } else if (outside) {
    plain = outsideText;
    shown = (<>
      <WarningTriangle className="zp-v-ico" width={15} height={15} aria-hidden="true" />
      <span className="zp-v-name">{outsideText}</span>
    </>);
  } else {
    plain = fromPin;
    shown = (<>
      <MapPin className="zp-v-ico" width={15} height={15} aria-hidden="true" />
      <span className="zp-v-name">{fromPin}</span>
    </>);
  }

  /* ── The rows in view ── */
  const first = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN);
  const last = Math.min(list.length, Math.ceil((scrollTop + listH) / ROW) + OVERSCAN);
  const rows = [];
  for (let i = first; i < last; i += 1) {
    const it = list[i];
    const oi = i + 1;
    const isChosen = it.id === val;
    const price = prices ? prices[it.id] : null;
    rows.push(
      <div key={it.id} id={optId(oi)} role="option" aria-selected={isChosen}
        className={`zp-opt${act === oi ? ' is-active' : ''}${isChosen ? ' is-chosen' : ''}${it.on ? '' : ' is-off'}`}
        style={{ top: i * ROW, height: ROW }}
        onMouseDown={(e) => e.preventDefault()} onMouseMove={() => { if (active !== oi) setActive(oi); }} onClick={() => choose(oi)}>
        <span className="zp-dot" style={{ background: zoneColor(it.z) }} aria-hidden="true" />
        <span className="zp-main">
          <span className="zp-name">
            <span className="zp-name-t">{it.name}</span>
            {it.id === pinId && <span className="zp-tag">{t('orders.zone_picker.pin_here', 'Pin is here')}</span>}
            {!it.on && <span className="zp-tag is-off">{t('clients.fees.zone_inactive', 'Zone switched off')}</span>}
          </span>
          {it.place && <span className="zp-sub">{it.place}</span>}
        </span>
        {price && (
          <bdi className="zp-price">
            {price.from ? t('orders.zone_picker.from_price', { price: money(price.fee), defaultValue: 'from {{price}}' }) : money(price.fee)}
          </bdi>
        )}
        <span className="zp-tick" aria-hidden="true">{isChosen && <Check width={16} height={16} />}</span>
      </div>,
    );
  }

  const pinSub = hasPin
    ? (pinFound ? t('orders.zone_picker.pin_in', { zone: pinFound.name, defaultValue: 'The pin is in {{zone}}' }) : outside ? outsideText : '')
    : t('orders.zone_picker.pin_none', 'The zone the drop off pin falls in');
  const priceNote = prices && !query && list.some(it => prices[it.id])
    ? (Number(clientId) ? t('orders.zone_picker.price_note_merchant', 'Starting prices for this merchant') : t('orders.zone_picker.price_note', 'Starting prices from your pricing rules'))
    : '';

  return (
    <>
      <button ref={btnRef} id={id} type="button" disabled={disabled}
        className={`zp-trigger${open ? ' is-open' : ''}${!val && outside ? ' is-warn' : ''}${className ? ` ${className}` : ''}`}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-labelledby={labelId ? `${labelId} ${valueId}` : undefined} title={plain}
        onClick={() => (open ? close(false) : openPicker())} onKeyDown={onTriggerKey}>
        <span id={valueId} className="zp-value">{shown}</span>
        <NavArrowDown className="zp-caret" width={16} height={16} aria-hidden="true" />
      </button>

      {open && pos && createPortal(<>
        {/* Phones: a light scrim, so a tap beside the list closes it without pressing what is under it */}
        {pos.phone && <div ref={scrimRef} className="zp-scrim" aria-hidden="true" onClick={() => close(false)} />}
        <div ref={popRef} className={`zp-pop${pos.phone ? ' is-phone' : ''}`} dir={pos.rtl ? 'rtl' : 'ltr'}
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}>
          <div className="zp-search">
            <Search className="zp-search-ico" width={16} height={16} aria-hidden="true" />
            <input ref={inputRef} type="text" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onSearchKey}
              role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list" aria-activedescendant={optId(act)}
              aria-label={t('orders.zone_picker.search_label', 'Search zones')}
              placeholder={t('orders.zone_picker.search', 'Search by zone, city or region')}
              autoComplete="off" spellCheck={false} />
            {query && (
              <button type="button" className="zp-clear" onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setQuery(''); inputRef.current?.focus(); }} aria-label={t('orders.zone_picker.clear', 'Clear the search')}>
                <Xmark width={14} height={14} />
              </button>
            )}
          </div>

          <div id={listId} role="listbox" aria-label={t('orders.form.delivery_zone', 'Delivery Zone')} className="zp-list">
            <div id={optId(0)} role="option" aria-selected={!val}
              className={`zp-opt zp-opt-pin${act === 0 ? ' is-active' : ''}${!val ? ' is-chosen' : ''}`}
              onMouseDown={(e) => e.preventDefault()} onMouseMove={() => { if (active !== 0) setActive(0); }} onClick={() => choose(0)}>
              <span className="zp-pin-ico" aria-hidden="true"><MapPin width={16} height={16} /></span>
              <span className="zp-main">
                <span className="zp-name"><span className="zp-name-t">{fromPin}</span></span>
                {pinSub && <span className={`zp-sub${outside ? ' is-warn' : ''}`}>{pinSub}</span>}
              </span>
              <span className="zp-tick" aria-hidden="true">{!val && <Check width={16} height={16} />}</span>
            </div>

            {list.length > 0 ? (
              <div ref={scrollRef} className="zp-scroll" role="presentation" tabIndex={-1} style={{ height: viewH }}
                onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
                <div className="zp-rows" role="presentation" style={{ height: list.length * ROW }}>{rows}</div>
              </div>
            ) : (
              <div className="zp-empty" role="presentation">
                <b>{zones.length ? t('orders.zone_picker.none', 'No zones match') : t('orders.zone_picker.no_zones', 'No delivery zones yet')}</b>
                {zones.length > 0 && <span>{t('orders.zone_picker.none_hint', 'Try another name, city or region')}</span>}
              </div>
            )}
          </div>

          {(query || priceNote || isAdmin) && (
            <div className="zp-foot">
              <span className="zp-count" aria-live="polite">
                {query ? t('orders.zone_picker.found', { n: list.length, defaultValue: 'Zones found: {{n}}' }) : priceNote}
              </span>
              {isAdmin && (
                <a ref={manageRef} className="zp-manage" href="/zones" target="_blank" rel="noopener noreferrer"
                  title={t('orders.zone_picker.manage_hint', 'Opens in a new tab')}
                  onKeyDown={(e) => {
                    if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) inputRef.current?.focus(); else close(true); }
                    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
                    else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                      // Typing goes back to the search
                      e.preventDefault(); setQuery(q => q + e.key); inputRef.current?.focus();
                    }
                  }}>
                  {t('orders.zone_picker.manage', 'Manage zones')}
                  <OpenNewWindow width={13} height={13} aria-hidden="true" />
                </a>
              )}
            </div>
          )}
        </div>
      </>, document.body)}
    </>
  );
}
