/**
 * ManyOrders: the New order sheet's "Many orders" grid (release 1.3, Figma O1, decision D27). The merchant, pickup,
 * type, payment, parcel type, when, and the phone code are set once for every row; each row is a phone, customer,
 * address, area, cash and a note, plus the merchant's reference number. A known phone fills the customer from the last
 * order, the address is found on the map (Photon) and the row is priced by the pricing rules (POST /orders/quote-fee)
 * as a typed order is. Rows pasted from Excel fill the grid from the cell they are pasted in. Rows are created through
 * POST /orders.
 *
 * Nov 10 2026 (owner: "this one has a lot of issues and incomplete functionalities"): a pasted header line is left
 * out; an address the map can't find gets "Set the pin" (a map with search, per row) and any pin can be moved; the fee
 * can be typed (kept when the row is priced again); rows can be removed; a row being typed shows what it still needs;
 * Enter moves down a column like a spreadsheet; the phone code is a choice for the grid (from the company's country)
 * instead of "+971" written in every cell; "When" for the whole batch; a merchant can be added from the picker; the
 * warning dot says why.
 */
import { useState, useEffect, useRef, useContext, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Xmark, WarningTriangle, MapPin, Trash } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { phoneProblem } from '../../lib/phone';
import { getPhoneCodeForCountry, loadCountries, PHONE_CODES } from '../PhoneInput';
import ClientSearchSelect from '../ClientSearchSelect';
import { CreditWarning } from '../merchants/MerchantCredit';
import AddressSearch, { geocodeAddress } from './AddressSearch';
import OrderLocationMap from './OrderLocationMap';
import QuickMerchant from './QuickMerchant';
import { detectZoneAt, isZoneActive } from '../../lib/zoneGeo';
import { getCountryCenter } from '../../lib/regions';
import { fmtCurrency } from '../../utils/currency';
import { useConfirm } from '../ConfirmDialog';
import { SHEET_TYPES, joinIntl, splitIntl, pickupOptions, senderFields, createError } from './orderSheet';
import { SHEET_PAY_METHODS, PAY_WORDS } from '../../lib/paymentMethods';

const COLS = ['reference', 'phone', 'name', 'address', 'area', 'cod', 'note'];
const NAV_COLS = ['reference', 'phone', 'name', 'address', 'area', 'fee', 'cod', 'note'];
let nextId = 1;
const emptyRow = () => ({ id: nextId++, reference: '', phone: '', name: '', address: '', area: '', cod: '', note: '',
  lat: null, lng: null, geo: '', known: null, zone: null, fee: null, feeText: '', feeManual: false, feeSource: '', quoting: false,
  status: '', error: '', order: null, fromLast: false });
const num = (v) => { const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : 0; };
const typedRow = (r) => COLS.some(c => String(r[c] || '').trim());

// The company's own phone code: its country, else the code of its phone number
function homeCodeOf(tenant) {
  if (tenant?.country) return getPhoneCodeForCountry(tenant.country);
  if (tenant?.phone && String(tenant.phone).trim().startsWith('+')) return splitIntl(tenant.phone, '').code || getPhoneCodeForCountry('');
  return getPhoneCodeForCountry('');
}

export default function ManyOrders({ zones = [], companyPlaces, categories, catLabel, typeLabel, onCreated, onClose }) {
  const { t, i18n } = useTranslation();
  const { tenant, user } = useContext(AuthContext) || {};
  // Adding a merchant here: admins, and team roles that have Merchants (the server refuses the others since T4)
  const canAddMerchant = ['admin', 'superadmin', 'super_admin'].includes(user?.role) || !!user?.permissions?.platform_owner
    || !Array.isArray(user?.permitted_modules) || user.permitted_modules.includes('clients');
  const { confirm, confirmDialog } = useConfirm();
  const lang = (i18n.resolvedLanguage || i18n.language || 'en').split('-')[0];
  const regionNames = useMemo(() => { try { return new Intl.DisplayNames([lang], { type: 'region' }); } catch { return null; } }, [lang]);
  const countryName = (c) => { try { return regionNames?.of(c.iso) || c.name; } catch { return c.name; } };
  const cur = tenant?.currency || 'AED';
  const money = (v) => fmtCurrency(v, cur);
  const [code, setCode] = useState(() => homeCodeOf(tenant));
  const [codes, setCodes] = useState(PHONE_CODES);
  const [every, setEvery] = useState({ client_id: '', pickup_key: '', order_type: 'standard', payment: 'cod', category: 'parcel', when: 'now', scheduled_at: '' });
  const [client, setClient] = useState(null);
  const [merchantPlaces, setMerchantPlaces] = useState(null);
  const [quickMerchant, setQuickMerchant] = useState(null);
  const [notice, setNotice] = useState('');      // a short line under the grid (a skipped header, a new merchant)
  const [problem, setProblem] = useState('');    // why Create is blocked
  const [rows, setRows] = useState(() => Array.from({ length: 5 }, emptyRow));
  const [touched, setTouched] = useState({});    // rows the cursor left: their missing cells show
  const [pinFor, setPinFor] = useState(null);    // { id, n, lat, lng } while the pin window is open
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState('');
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const gridRef = useRef(null);
  const activeZones = zones.filter(isZoneActive);

  useEffect(() => { loadCountries().then(() => { setCodes([...PHONE_CODES]); setCode(homeCodeOf(tenant)); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!notice) return undefined; const tm = setTimeout(() => setNotice(''), 7000); return () => clearTimeout(tm); }, [notice]);

  useEffect(() => {
    setMerchantPlaces(null);
    if (!every.client_id) return;
    api.get(`/orders/merchant-places/${every.client_id}`).then(r => {
      if (!r?.success) return;
      setMerchantPlaces(r.data);
      const def = (r.data.saved || []).find(s => s.is_default) || (r.data.saved || [])[0];
      setEvery(e => ({ ...e, pickup_key: def ? String(def.id) : (r.data.main ? 'main' : '') }));
    }).catch(() => {});
  }, [every.client_id]);
  const picks = pickupOptions(every.client_id, merchantPlaces, companyPlaces, t);
  const pick = picks.find(p => p.key === every.pickup_key) || picks[0] || null;

  const patch = (id, p) => setRows(prev => {
    const next = prev.map(r => (r.id === id ? { ...r, ...(typeof p === 'function' ? p(r) : p) } : r));
    return typedRow(next[next.length - 1]) ? [...next, emptyRow()] : next; // always one empty row at the end
  });
  const rowOf = (id) => rowsRef.current.find(r => r.id === id);
  const removeRow = (id) => setRows(prev => {
    const next = prev.filter(r => r.id !== id);
    return next.length && !typedRow(next[next.length - 1]) ? next : [...next, emptyRow()];
  });

  // Each step passes what it just changed (extra): the row in rowsRef is only updated after the next render
  const price = async (id, extra = {}) => {
    const r = rowOf(id) && { ...rowOf(id), ...extra };
    if (!r || !r.address.trim()) return;
    const hasPin = r.lat != null && r.lng != null;
    const pinZone = hasPin ? detectZoneAt(activeZones, r.lat, r.lng) : null;
    patch(id, { quoting: true });
    try {
      const res = await api.post('/orders/quote-fee', {
        zone_id: null, order_type: every.order_type, client_id: every.client_id || null, cod_amount: every.payment === 'cod' ? num(r.cod) : 0,
        payment_method: every.payment, pickup_lat: pick?.lat ?? null, pickup_lng: pick?.lng ?? null,
        delivery_lat: hasPin ? r.lat : null, delivery_lng: hasPin ? r.lng : null,
      });
      const q = res?.success ? res.data : null;
      const zone = q?.zone_id ? { id: q.zone_id, name: q.zone_name } : pinZone ? { id: pinZone.id, name: pinZone.name } : null;
      // A fee typed by hand stays; the zone and the source still follow the address
      patch(id, cur0 => (cur0.feeManual ? { quoting: false, feeSource: q?.source || 'none', zone }
        : { quoting: false, fee: q?.fee ?? null, feeText: q?.fee != null ? String(q.fee) : '', feeSource: q?.source || 'none', zone }));
    } catch { patch(id, { quoting: false, feeSource: 'error' }); }
  };

  const findOnMap = async (id, extra = {}) => {
    const r = rowOf(id) && { ...rowOf(id), ...extra };
    if (!r || !r.address.trim() || (r.geo === 'found' && r.lat != null)) return price(id, extra);
    patch(id, { geo: 'looking' });
    const hit = await geocodeAddress([r.address, r.area].filter(Boolean).join(', '), tenant || {});
    const pin = hit ? { geo: 'found', lat: hit.lat, lng: hit.lng } : { geo: 'missing', lat: null, lng: null };
    patch(id, pin);
    await price(id, { ...extra, ...pin });
  };

  const lookup = async (id, extra = {}) => {
    const r = rowOf(id) && { ...rowOf(id), ...extra };
    const phone = r ? joinIntl(code, r.phone) : '';
    if (!r || phoneProblem(phone)) return;
    try {
      const res = await api.post('/orders/customer-lookup', { phones: [phone] });
      const c = res?.success ? res.data?.[phone] : null;
      if (!c) { patch(id, { known: null }); return; }
      const fromLast = !r.address.trim() && !!c.address;
      const fill = {
        known: c.count,
        name: r.name.trim() ? r.name : c.name,
        ...(fromLast ? { address: c.address, area: r.area || c.area || '', lat: c.lat != null ? Number(c.lat) : null, lng: c.lng != null ? Number(c.lng) : null,
          geo: c.lat != null ? 'found' : '', fromLast: true } : {}),
      };
      patch(id, fill);
      if (fromLast) await findOnMap(id, { ...extra, ...fill });
    } catch { /* the row stays as typed */ }
  };

  // When something set for every row changes, the typed rows are priced again
  useEffect(() => { rowsRef.current.filter(r => r.address.trim() && r.status !== 'done').forEach(r => price(r.id)); }, [every.order_type, every.payment, every.client_id, pick?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rows copied from Excel: tab separated columns, one line a row, from the cell pasted into. A first line of column
  // names (no digits where the phone goes, while the next line has them) is left out.
  const onPaste = (e, rowIdx, col) => {
    const text = e.clipboardData?.getData('text/plain') || '';
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    let lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim());
    const start = Math.max(0, COLS.indexOf(col));
    const phoneAt = COLS.indexOf('phone') - start;
    const digits = (line) => /\d{5,}/.test((line.split('\t')[phoneAt] || '').replace(/\D/g, ''));
    if (lines.length > 1 && phoneAt >= 0 && !digits(lines[0]) && digits(lines[1])) {
      lines = lines.slice(1);
      setNotice(t('orders.sheet.header_skipped', 'The first line looked like column names, so it was left out.'));
    }
    const pasted = [];
    setRows(prev => {
      const next = [...prev];
      lines.forEach((line, i) => {
        const at = rowIdx + i;
        while (next.length <= at) next.push(emptyRow());
        const cells = line.split('\t');
        const r = { ...next[at], geo: '', lat: null, lng: null, fee: null, feeText: '', feeManual: false, zone: null, status: next[at].status === 'done' ? 'done' : '' };
        cells.forEach((v, j) => { const c = COLS[start + j]; if (c) r[c] = v.trim(); });
        next[at] = r;
        pasted.push(r);
      });
      return typedRow(next[next.length - 1]) ? [...next, emptyRow()] : next;
    });
    // Look the pasted rows up and find them on the map, three at a time
    setTimeout(async () => {
      for (let i = 0; i < pasted.length; i += 3) {
        await Promise.all(pasted.slice(i, i + 3).map(async row => {
          const vals = Object.fromEntries(COLS.map(c => [c, row[c]]));
          await lookup(row.id, vals);
          await findOnMap(row.id, vals);
        }));
      }
    }, 0);
  };

  const missingOf = (r) => {
    const m = [];
    if (!r.phone.trim() || phoneProblem(joinIntl(code, r.phone))) m.push('phone');
    if (!r.name.trim()) m.push('name');
    if (!r.address.trim()) m.push('address');
    return m;
  };
  const state = (r) => {
    if (!typedRow(r)) return 'empty';
    if (r.status === 'done') return 'done';
    if (missingOf(r).length) return 'typing';
    if (r.quoting || r.geo === 'looking') return 'checking';
    return 'ready';
  };
  const ready = rows.filter(r => state(r) === 'ready');
  const typing = rows.filter(r => state(r) === 'typing').length;
  const cash = ready.reduce((a, r) => a + (every.payment === 'cod' ? num(r.cod) : 0), 0);
  const fees = ready.reduce((a, r) => a + (r.fee || 0), 0);

  const create = async (assign) => {
    if (!ready.length || busy) return;
    if (every.when === 'later' && !every.scheduled_at) { setProblem(t('orders.sheet.when_required', 'Choose the day and time, or pick As soon as possible')); return; }
    setProblem('');
    const unpriced = ready.filter(r => !(r.fee > 0)).length;
    if (unpriced) {
      const ok = await confirm({ title: t('orders.sheet.unpriced_title', 'No price for this order'),
        message: t('orders.sheet.unpriced_many', { count: unpriced, defaultValue: '{{count}} of these orders have no price, so their delivery fee is 0. They show under Unpriced in Dispatch until a fee is set. Create them anyway?' }),
        confirmLabel: t('orders.wizard.create_anyway', 'Create anyway'), tone: 'primary' });
      if (!ok) return;
    }
    setBusy(assign ? 'assign' : 'create');
    const made = [];
    const list = [...ready];
    for (let i = 0; i < list.length; i += 3) {
      await Promise.all(list.slice(i, i + 3).map(async (r) => {
        patch(r.id, { status: 'creating', error: '' });
        const body = {
          ...senderFields(every.client_id, client, pick),
          reference_id: r.reference.trim() || undefined,
          recipient_name: r.name.trim(), recipient_phone: joinIntl(code, r.phone), recipient_address: r.address.trim(),
          recipient_area: r.area.trim() || undefined,
          recipient_lat: r.lat ?? undefined, recipient_lng: r.lng ?? undefined, zone_id: r.zone?.id || undefined,
          order_type: every.order_type, payment_method: every.payment, category: every.category,
          scheduled_at: every.when === 'later' ? every.scheduled_at : undefined,
          cod_amount: every.payment === 'cod' ? num(r.cod) : 0,
          delivery_fee: r.fee != null ? r.fee : undefined,
          special_instructions: r.note.trim() || undefined,
          ...(notify ? {} : { notify_customer: false }),
        };
        Object.keys(body).forEach(k => body[k] === undefined && delete body[k]);
        try {
          const res = await api.post('/orders', body);
          if (res?.success) { made.push(res.data); patch(r.id, { status: 'done', order: res.data }); }
          else patch(r.id, { status: 'failed', error: createError(res, t, cur) });
        } catch { patch(r.id, { status: 'failed', error: t('orders.toast.network_error', 'Network error. Please try again.') }); }
      }));
    }
    setBusy('');
    if (made.length) onCreated?.(made, { assign, many: true });
    if (made.length === list.length) onClose?.();
  };

  // Enter moves down the column (Shift+Enter up), as in a spreadsheet; the last row's Enter lands on the new empty row
  const moveFrom = (e, i, col) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const to = e.shiftKey ? i - 1 : i + 1;
    setTimeout(() => gridRef.current?.querySelector(`[data-cell="${to}-${col}"]`)?.focus(), 0);
  };
  const leaveRow = (id) => setTouched(prev => (prev[id] ? prev : { ...prev, [id]: true }));

  const cell = (r, i, col, props = {}) => {
    const missing = touched[r.id] && typedRow(r) && r.status !== 'done' && missingOf(r).includes(col);
    const { onKeyDown, onBlur, ...rest } = props;
    return (
      <input className={`nos-input${missing ? ' mo-missing' : ''}`} value={r[col]} data-cell={`${i}-${col}`}
        aria-label={`${t(`orders.sheet.col_${col}`, col)} ${i + 1}`} aria-invalid={missing || undefined}
        disabled={r.status === 'done' || r.status === 'creating'}
        onChange={e => patch(r.id, { [col]: e.target.value, ...(col === 'address' || col === 'area' ? { geo: '', lat: null, lng: null, zone: null, fromLast: false } : {}) })}
        onPaste={e => onPaste(e, i, col)}
        onKeyDown={e => { onKeyDown?.(e); moveFrom(e, i, col); }}
        onBlur={e => { onBlur?.(e); if (!gridRef.current?.querySelector(`tr[data-row="${r.id}"]`)?.contains(e.relatedTarget)) leaveRow(r.id); }}
        {...rest} />
    );
  };

  // The pin window: search the place or tap the map, then the row is priced again
  const savePin = async () => {
    const p = pinFor;
    if (!p || p.lat == null) { setPinFor(null); return; }
    const extra = { lat: Number(p.lat), lng: Number(p.lng), geo: 'found', fromLast: false };
    patch(p.id, extra);
    setPinFor(null);
    await price(p.id, extra);
  };
  const center = getCountryCenter(tenant?.country, tenant?.company_lat, tenant?.company_lng);

  return (
    <div className="mo">
      <div className="mo-every">
        <b>{t('orders.sheet.every_row', 'For every row')}</b>
        <label className="mo-pick"><span>{t('orders.sheet.merchant', 'Merchant')}</span>
          <ClientSearchSelect value={every.client_id} selected={client} size="sm"
            onChange={(id, c) => { setClient(c || null); setEvery(e => ({ ...e, client_id: id, pickup_key: '' })); setQuickMerchant(null); }}
            onCreate={canAddMerchant ? (name) => setQuickMerchant({ name, key: Date.now() }) : null}
            emptyLabel={t('orders.sheet.our_company', 'Our company (no merchant)')} ariaLabel={t('orders.sheet.merchant', 'Merchant')} />
        </label>
        <label className="mo-pick"><span>{t('orders.sheet.pickup_address', 'Pickup address')}</span>
          <select className="nos-input" value={pick?.key ?? ''} onChange={e => setEvery(x => ({ ...x, pickup_key: e.target.value }))} disabled={!picks.length}>
            {!picks.length && <option value="">{t('orders.sheet.no_saved', 'No saved address')}</option>}
            {picks.map(p => <option key={p.key || 'main'} value={p.key}>{p.label}</option>)}
          </select>
        </label>
        <label className="mo-pick"><span>{t('orders.form.order_type', 'Type')}</span>
          <select className="nos-input" value={every.order_type} onChange={e => setEvery(x => ({ ...x, order_type: e.target.value }))}>
            {SHEET_TYPES.map(k => <option key={k} value={k}>{typeLabel(k)}</option>)}
          </select>
        </label>
        <label className="mo-pick"><span>{t('orders.form.payment_method', 'Payment')}</span>
          <select className="nos-input" value={every.payment} onChange={e => setEvery(x => ({ ...x, payment: e.target.value }))}>
            {SHEET_PAY_METHODS.map(k => <option key={k} value={k}>{t(`orders.payment.${k}`, PAY_WORDS[k] || k)}</option>)}
          </select>
        </label>
        <label className="mo-pick"><span>{t('orders.sheet.parcel_type', 'Parcel type')}</span>
          <select className="nos-input" value={every.category} onChange={e => setEvery(x => ({ ...x, category: e.target.value }))}>
            {categories.map(c => <option key={c} value={c}>{catLabel(c)}</option>)}
          </select>
        </label>
        <label className="mo-pick"><span>{t('orders.sheet.when', 'When')}</span>
          <select className="nos-input" value={every.when} onChange={e => { setProblem(''); setEvery(x => ({ ...x, when: e.target.value, scheduled_at: e.target.value === 'now' ? '' : x.scheduled_at })); }}>
            <option value="now">{t('orders.sheet.asap', 'As soon as possible')}</option>
            <option value="later">{t('orders.sheet.later', 'Choose a day and time')}</option>
          </select>
        </label>
        {every.when === 'later' && (
          <label className="mo-pick"><span>{t('orders.sheet.day_time', 'Day and time')}</span>
            <input type="datetime-local" className="nos-input" value={every.scheduled_at} onChange={e => { setProblem(''); setEvery(x => ({ ...x, scheduled_at: e.target.value })); }} />
          </label>
        )}
        <label className="mo-pick mo-code"><span>{t('orders.sheet.phone_code', 'Phone code')}</span>
          <select className="nos-input" dir="ltr" value={code} onChange={e => setCode(e.target.value)}>
            {!codes.some(c => c.code === code) && <option value={code}>{code}</option>}
            {codes.map(c => <option key={c.iso} value={c.code}>{c.flag} {c.code} {countryName(c)}</option>)}
          </select>
        </label>
      </div>
      {/* Pause new orders (release 1.8d-b1, D126): the team can still make them, after this warning */}
      {Number(client?.orders_paused) === 1 && (
        <div className="nos-warn" role="status">{t('merchantPause.sheet_warn_many', { name: client.company_name || client.full_name, defaultValue: 'New orders from {{name}} are paused. You can still make these.' })}</div>
      )}
      {/* The credit limit (release 1.8d-b2, D134): already over, saving counts as the OK */}
      {client?.id && <CreditWarning clientId={client.id} name={client.company_name || client.full_name} currency={cur} />}

      {quickMerchant && (
        <div className="mo-pinwin-back" onMouseDown={e => { if (e.target === e.currentTarget) setQuickMerchant(null); }}>
          <div className="mo-pinwin mo-quickwin" role="dialog" aria-modal="true" aria-labelledby="qm-title">
          <QuickMerchant key={quickMerchant.key} initialName={quickMerchant.name} homeCode={code} zones={zones}
            onCancel={() => setQuickMerchant(null)}
            onSaved={(c, existing) => {
              setQuickMerchant(null); setClient(c); setEvery(e => ({ ...e, client_id: String(c.id), pickup_key: '' }));
              if (!existing) setNotice(t('orders.quick_merchant.added', { name: c.company_name || c.full_name, defaultValue: '{{name}} is now a merchant, and chosen for this order.' }));
            }} />
          </div>
        </div>
      )}

      <div className="mo-wrap" ref={gridRef}>
        <table className="mo-grid">
          <thead><tr>
            <th>#</th><th>{t('orders.sheet.col_reference', 'Reference')}</th><th>{t('orders.sheet.col_phone', 'Phone')}</th>
            <th>{t('orders.sheet.col_name', 'Customer')}</th><th>{t('orders.sheet.col_address', 'Address')}</th><th>{t('orders.sheet.col_area', 'Area')}</th>
            <th>{t('orders.sheet.col_price', 'Zone and price')}</th><th>{t('orders.sheet.col_cod', 'Cash')}</th><th>{t('orders.sheet.col_note', 'Note')}</th><th />
          </tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const st = state(r);
              const noPin = r.geo === 'missing';
              const reasons = st === 'ready' ? [
                ...(r.geo === 'missing' ? [t('orders.sheet.pin_missing', 'Not found on the map: address only')] : []),
                ...(!(r.fee > 0) ? [t('orders.sheet.unpriced', 'Unpriced')] : []),
              ] : [];
              const locked = r.status === 'done' || r.status === 'creating';
              return (
                <tr key={r.id} data-row={r.id} className={r.status === 'done' ? 'done' : r.status === 'failed' ? 'failed' : ''}>
                  <td className="n">{i + 1}</td>
                  <td className="mo-c-ref">{cell(r, i, 'reference')}</td>
                  <td className="mo-c-phone">
                    {cell(r, i, 'phone', { dir: 'ltr', inputMode: 'tel', onBlur: () => lookup(r.id) })}
                    {r.phone.trim() && phoneProblem(joinIntl(code, r.phone)) && <div className="mo-sub bad">{t('orders.sheet.check_phone', 'Check the number')}</div>}
                  </td>
                  <td className="mo-c-name">
                    {cell(r, i, 'name')}
                    {r.known ? <div className="mo-sub ok">{t('orders.sheet.known_short', { count: r.known, defaultValue: 'Known · {{count}} past orders' })}</div>
                      : r.phone.trim() && !phoneProblem(joinIntl(code, r.phone)) ? <div className="mo-sub">{t('orders.sheet.new_customer', 'New customer')}</div> : null}
                  </td>
                  <td className="mo-addr">
                    {cell(r, i, 'address', { onBlur: () => findOnMap(r.id), onKeyDown: e => { if (e.key === 'Enter') findOnMap(r.id); } })}
                    {r.geo === 'looking' ? <div className="mo-sub">{t('orders.sheet.finding', 'Finding it on the map…')}</div>
                      : r.geo === 'found' ? (
                        <div className="mo-sub mo-pinline">
                          <span>{r.fromLast ? t('orders.sheet.from_last', 'From the last order') : t('orders.sheet.pin_found', 'Pin found')}</span>
                          {!locked && <button type="button" className="mo-link" onClick={() => setPinFor({ id: r.id, n: i + 1, lat: r.lat, lng: r.lng })}>{t('orders.sheet.move_pin', 'Move pin')}</button>}
                        </div>)
                      : noPin && r.address.trim() ? (
                        <div className="mo-sub warn mo-pinline">
                          <span>{t('orders.sheet.pin_missing', 'Not found on the map: address only')}</span>
                          {!locked && <button type="button" className="mo-link strong" onClick={() => setPinFor({ id: r.id, n: i + 1, lat: null, lng: null })}><MapPin width={12} height={12} /> {t('orders.sheet.set_pin', 'Set the pin')}</button>}
                        </div>) : null}
                  </td>
                  <td className="mo-c-area">{cell(r, i, 'area', { onBlur: () => r.address.trim() && r.geo !== 'found' && findOnMap(r.id) })}</td>
                  <td className="mo-c-price">
                    {r.address.trim() ? (<>
                      <div className="mo-fee" dir="ltr">
                        <span className="mo-fee-cur">{cur}</span>
                        <input className={`nos-input${r.feeManual ? ' is-manual' : ''}`} inputMode="decimal" dir="ltr" value={r.feeText} data-cell={`${i}-fee`}
                          placeholder={r.quoting ? '…' : '0'} disabled={locked}
                          aria-label={t('orders.sheet.fee_aria', { n: i + 1, defaultValue: 'Delivery fee, row {{n}}' })}
                          onChange={e => { const v = e.target.value.replace(/[^\d.]/g, ''); patch(r.id, { feeText: v, fee: v === '' ? null : num(v), feeManual: v !== '' }); }}
                          onKeyDown={e => moveFrom(e, i, 'fee')} />
                      </div>
                      <div className={`mo-sub ${r.quoting ? '' : r.zone ? '' : 'warn'}`}>
                        {r.quoting ? t('orders.fee_quote.calculating_short', 'Calculating fee…')
                          : r.zone?.name || (r.feeSource ? t('orders.sheet.outside_short', 'Outside your areas') : '')}
                        {!r.quoting && r.feeManual && <span className="mo-manual"> · {t('orders.sheet.fee_typed', 'typed')}</span>}
                      </div>
                    </>) : <div className="mo-sub mo-wait">{t('orders.sheet.fee_after_address', 'After the address')}</div>}
                  </td>
                  <td className="mo-c-cod">{cell(r, i, 'cod', { inputMode: 'decimal', dir: 'ltr', disabled: every.payment !== 'cod' || locked, onBlur: () => r.address.trim() && price(r.id) })}</td>
                  <td className="mo-c-note">{cell(r, i, 'note')}{r.error && <div className="mo-sub bad">{r.error}</div>}</td>
                  <td className="st">
                    {r.status === 'done' ? <span className="mo-dot ok" title={r.order?.order_number}><Check width={13} height={13} /></span>
                      : r.status === 'failed' ? <span className="mo-dot bad" title={r.error}><Xmark width={13} height={13} /></span>
                      : st === 'ready' ? <span className={`mo-dot ${reasons.length ? 'warn' : 'ok'}`} title={reasons.join(' · ') || t('orders.sheet.row_ready', 'Ready')}>{reasons.length ? <WarningTriangle width={12} height={12} /> : <Check width={13} height={13} />}</span>
                      : st === 'typing' && touched[r.id] ? <span className="mo-dot need" title={t('orders.sheet.row_needs', { what: missingOf(r).map(c => t(`orders.sheet.col_${c}`, c)).join(', '), defaultValue: 'Needs {{what}}' })}>!</span> : null}
                    {typedRow(r) && !locked && (
                      <button type="button" className="mo-del" onClick={() => removeRow(r.id)} aria-label={t('orders.sheet.remove_row', { n: i + 1, defaultValue: 'Remove row {{n}}' })}
                        title={t('orders.sheet.remove_row', { n: i + 1, defaultValue: 'Remove row {{n}}' })}><Trash width={14} height={14} /></button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(notice || problem) && <div className={`mo-notice${problem ? ' bad' : ''}`} role="status">{problem || notice}</div>}
      <div className="mo-hints">
        <span>{t('orders.sheet.hint_phone', 'Phone first: known customers fill in')}</span>
        <span>{t('orders.sheet.hint_columns', 'Excel columns in this order: Reference, Phone, Customer, Address, Area, Cash, Note')}</span>
        <span>{t('orders.sheet.hint_code', { code, defaultValue: 'Numbers without a country code get {{code}}' })}</span>
        <span>{t('orders.sheet.hint_needed', 'Phone, customer and address are needed')}</span>
      </div>

      <footer className="nos-foot">
        <div className="mo-foot-sum">
          <div><b>{t('orders.sheet.ready_count', { count: ready.length, defaultValue: '{{count}} orders ready' })}</b>{typing ? ` · ${t('orders.sheet.typing_count', { count: typing, defaultValue: '{{count}} being typed' })}` : ''}</div>
          <p className="nos-note">{t('orders.sheet.money_sum', { cash: money(cash), fees: money(fees), defaultValue: 'Cash to collect {{cash}} · delivery fees {{fees}}' })}</p>
        </div>
        <div className="nos-foot-end">
          <label className="mo-toggle"><input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} /> {t('orders.sheet.send_links', 'Send tracking links')}</label>
          <button type="button" className="nos-btn" onClick={() => create(false)} disabled={!ready.length || !!busy}>
            {busy === 'create' ? t('common.saving', 'Saving…') : t('orders.sheet.create_n', { count: ready.length, defaultValue: 'Create {{count}}' })}
          </button>
          <button type="button" className="nos-btn primary" onClick={() => create(true)} disabled={!ready.length || !!busy}>
            {busy === 'assign' ? t('common.saving', 'Saving…') : t('orders.sheet.create_assign_n', { count: ready.length, defaultValue: 'Create and assign {{count}}' })}
          </button>
        </div>
      </footer>

      {pinFor && (
        <div className="mo-pinwin-back" onMouseDown={e => { if (e.target === e.currentTarget) setPinFor(null); }}>
          <div className="mo-pinwin" role="dialog" aria-modal="true" aria-labelledby="mo-pin-title"
            onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setPinFor(null); } }}>
            <div className="mo-pinwin-head">
              <div>
                <b id="mo-pin-title">{t('orders.sheet.pin_title', { n: pinFor.n, defaultValue: 'Pin for row {{n}}' })}</b>
                <span>{rowOf(pinFor.id)?.address}</span>
              </div>
              <button type="button" className="nos-x" onClick={() => setPinFor(null)} aria-label={t('common.close', 'Close')}><Xmark width={16} height={16} /></button>
            </div>
            <div className="ow nos-ow">
              <AddressSearch zones={zones} placeholder={t('orders.wizard.search_placeholder', 'Search for a building, street or area')}
                onSelect={({ lat, lng }) => setPinFor(p => ({ ...p, lat, lng }))} />
            </div>
            <OrderLocationMap lat={pinFor.lat ?? ''} lng={pinFor.lng ?? ''} zones={zones} height={300} showZoneChip
              fallbackCenter={center} onPick={(lat, lng) => setPinFor(p => ({ ...p, lat, lng }))} />
            <p className="nos-note">{t('orders.sheet.pin_sub', 'Search the place or tap the map. Drag the pin to adjust.')}</p>
            <div className="qm-actions">
              <button type="button" className="nos-btn ghost" onClick={() => setPinFor(null)}>{t('common.cancel', 'Cancel')}</button>
              <button type="button" className="nos-btn primary" onClick={savePin} disabled={pinFor.lat == null}><Check width={16} height={16} /> {t('orders.sheet.pin_save', 'Save pin')}</button>
            </div>
          </div>
        </div>
      )}
      {confirmDialog}
    </div>
  );
}
