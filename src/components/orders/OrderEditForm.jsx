/*
 * OrderEditForm: edit an order's details from the Dispatch panel (release 1.2). PUT /api/orders/:id replaces
 * every field it knows (a field left out goes back to its default, so sender details would be wiped), so the
 * form starts from the loaded order and sends all of it back with the fields changed here. Packages are not
 * sent, so they stay as they are; the pickup place and pickup notes are not sent either, so they stay too.
 * Release 1.3: the reference number (typed freely) and the customer's second phone, which the PUT saves when sent.
 * Nov 13 2026: the zone is a list with search (ZonePicker). '' = from the pin, as before: the PUT then finds the zone
 * from the order's drop off pin, which this form keeps as it is.
 * Nov 13 2026: the region (the emirate in the UAE, the country's own division elsewhere, else a city), RegionField.
 * Nov 14 2026 (docs/fee-payer-2026-11): who pays the delivery fee on a merchant's order. When the customer pays it, the
 * cash field is the merchant's goods price (item_price) and the server adds the fee and VAT to what the driver collects.
 * Nov 21 2026 (owner, docs/cash-total-2026-11-21): the cash field is the total the customer pays. When they pay the fee, the
 * merchant's amount is that total less the fee after its discount and the VAT (shown under it); the PUT says cod_is_total.
 * Nov 22 2026 (owner: "تعديل الطلبات بعد التسليم علشان تقفيل الحساب", "money follows"): on a delivered order a new fee,
 * discount, cash or payment updates its fee invoice, the driver's cash and the shipper's statement (lib/delivered-edit.js).
 * Admins only; locked once the order is in a shipper payout or its invoice has a payment (a credit note then), and the
 * cash once the driver handed it in. The form says so before anything is typed; the server checks again.
 * Nov 23 2026 (owner: "in all edit order there is not drop off input as the creation"): the drop off as in the New order
 * sheet: the address search and the map with its pin (tap or drag), the zones drawn, the zone found or "outside" chip.
 * The pin rules are the sheet's (lib/placeLookup.js): a new place (more than 200 m away) replaces the address, area and
 * region, the map's lookup fills what is still empty, a small move keeps them. The zone follows the pin when the pin's
 * zone changes ('' = from the pin stays as it is); a zone chosen by hand stays when the new pin is in no zone. The server
 * moves the packages that went to the old drop off with it
 * (lib/dropoff-follow.js). This one form is the Edit order of Dispatch, Orders (panel and row menu), Tracking and the
 * order page.
 * Nov 23 2026 (owner: "Yes, re-price it"): a moved drop off is priced again from the pricing rules (POST /orders/quote-fee,
 * as the New order sheet): on an open order with one drop off the fee follows by itself (with the shipper's standing
 * discount when the order had one), unless the fee was typed here; a delivered order, or a fee typed here, gets "Use X"
 * instead. A multi stop order (its fee is every stop's) or locked money keeps its fee, and says so. Back on the order's
 * own drop off, its own fee comes back.
 */
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin } from 'iconoir-react';
import { api } from '../../lib/api';
import ZonePicker from './ZonePicker';
import RegionField from './RegionField';
import AddressSearch from './AddressSearch';
import OrderLocationMap from './OrderLocationMap';
import { AuthContext } from '../../context/AuthContext';
import CustomerLanguageSelect from './CustomerLanguageSelect';
import { getCountryCenter, orderRegionLabel, regionFits, regionFromParts } from '../../lib/regions';
import { detectZoneAt, isZoneActive } from '../../lib/zoneGeo';
import { reversePlace, dropOffAfterPin, dropOffFromLookup } from '../../lib/placeLookup';
import { PAY_METHODS, PAY_WORDS } from '../../lib/paymentMethods';

// Every field the PUT reads; the ones without a control here are sent back unchanged
const KEEP = ['zone_id', 'order_type', 'category', 'sender_name', 'sender_phone', 'sender_address', 'sender_lat', 'sender_lng',
  'recipient_name', 'recipient_phone', 'recipient_email', 'recipient_address', 'recipient_area', 'recipient_emirate',
  'recipient_lat', 'recipient_lng', 'weight_kg', 'dimensions', 'description', 'special_instructions', 'payment_method',
  'cod_amount', 'delivery_fee', 'discount', 'notes'];

const numStr = (v) => (v == null || v === '' ? '' : String(v));
// Any order but a person sender's can have the customer pay the fee at the door
const isMerchantOrder = (o) => !!o && o.sender_type !== 'person'; // a merchant's order, or one with no merchant
const customerPays = (o) => isMerchantOrder(o) && o?.fee_payer === 'receiver';
const r2 = (v) => Math.round((parseFloat(v) || 0) * 100) / 100;
const validPin = (lat, lng) => lat !== '' && lat != null && lng !== '' && lng != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));

// The drop off in the shape lib/placeLookup.js works on, and back. addr_hand / area_hand: written here by hand;
// region_auto false: a region chosen by hand; region_country: the pin's country when it is not the company's
const HELPERS = ['addr_hand', 'area_hand', 'region_auto', 'region_country', 'fee_hand', 'fee_auto', 'discount_hand', 'discount_auto'];
const asDrop = (f) => ({ lat: f.recipient_lat, lng: f.recipient_lng, address: f.recipient_address, addr_hand: f.addr_hand,
  area: f.recipient_area, area_hand: f.area_hand, region: f.recipient_emirate, region_auto: f.region_auto, region_country: f.region_country });
const FROM_DROP = { lat: 'recipient_lat', lng: 'recipient_lng', address: 'recipient_address', area: 'recipient_area', region: 'recipient_emirate' };
const fromDrop = (d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [FROM_DROP[k] || k, v]));

export default function OrderEditForm({ order, zones = [], currency = '', onCancel, onSaved }) {
  const { t, i18n } = useTranslation();
  const { tenant, user } = useContext(AuthContext) || {};
  const country = tenant?.country;
  const initial = useMemo(() => ({
    reference_id: order.reference_id || '',
    recipient_name: order.recipient_name || '',
    recipient_phone: order.recipient_phone || '',
    recipient_phone_alt: order.recipient_phone_alt || '',
    recipient_language: order.recipient_language || '',
    recipient_address: order.recipient_address || '',
    recipient_area: order.recipient_area || '',
    recipient_emirate: order.recipient_emirate || '',
    recipient_lat: numStr(order.recipient_lat),
    recipient_lng: numStr(order.recipient_lng),
    zone_id: order.zone_id ? String(order.zone_id) : '',
    payment_method: PAY_METHODS.includes(order.payment_method) ? order.payment_method : 'cod',
    cod_amount: numStr(order.cod_amount), // the total the customer pays
    fee_payer: customerPays(order) ? 'receiver' : 'sender',
    delivery_fee: numStr(order.delivery_fee),
    discount: numStr(order.discount),
    weight_kg: numStr(order.weight_kg),
    special_instructions: order.special_instructions || '',
    notes: order.notes || '',
  }), [order]);
  // The drop off helpers: nothing typed here yet, and the saved region follows the pin (only one chosen here stays)
  const [form, setForm] = useState(() => ({ ...initial, addr_hand: false, area_hand: false, region_auto: true, region_country: '' }));
  // A delivered order's money (Nov 22 2026): who may change it and what is locked, as the server decides (lib/delivered-edit.js)
  const delivered = ['delivered', 'completed'].includes(order.status);
  const isAdmin = user?.role === 'admin' || !!user?.permissions?.platform_owner;
  const moneyLock = !delivered ? null
    : !isAdmin ? 'ADMIN_ONLY'
      : order.merchant_payout_id != null || order.extras_lock === 'PAID_OUT' ? 'PAID_OUT'
        : order.extras_lock === 'INVOICE_PAID' ? 'INVOICE_PAID' : null;
  const takenDiffers = Number(order.cod_collected) === 1 && order.cod_collected_amount != null && Math.abs(r2(order.cod_collected_amount) - r2(order.cod_amount)) > 0.004;
  const cashLock = !delivered || moneyLock ? null
    : Number(order.cod_collected) >= 2 && order.payment_method === 'cod' ? 'CASH_HANDED_IN' : takenDiffers ? 'CASH_TAKEN_DIFFERS' : null;
  const lockText = (code, data = {}) => {
    const fallback = {
      ADMIN_ONLY: 'Only an admin can change the money of a delivered order.',
      PAID_OUT: 'This order is in a shipper payout, so its money can’t change. Make a credit note instead.',
      INVOICE_PAID: 'This order’s fee invoice has a payment, so its money can’t change. Make a credit note instead.',
      INVOICE_CREDITED: 'This order’s fee invoice has a credit note, so its money can’t change.',
      CASH_HANDED_IN: 'The driver handed this cash in already, so the cash and the payment can’t change. The fee can.',
      CASH_TAKEN_DIFFERS: 'The driver recorded {{taken}} taken, not {{planned}}, so the cash can’t change here.',
    }[code];
    return fallback ? t(`deliveredEdit.lock.${code}`, { ...data, defaultValue: fallback }) : '';
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [field, setField] = useState('');
  const set = (k, v, more = {}) => { setForm(f => ({ ...f, [k]: v, ...more })); if (field === k) { setField(''); setError(''); } };

  // ── The drop off (Nov 23 2026), as the New order sheet's: search, map pin, zone ──
  const activeZones = useMemo(() => zones.filter(isZoneActive), [zones]);
  const hasPin = validPin(form.recipient_lat, form.recipient_lng);
  const pinZone = hasPin ? detectZoneAt(activeZones, Number(form.recipient_lat), Number(form.recipient_lng)) : null;
  const regionCountry = form.region_country || country;
  const pinSeq = useRef(0);
  const lookupPin = (lat, lng) => {
    const id = ++pinSeq.current;
    reversePlace(lat, lng).then(r => {
      if (!r || id !== pinSeq.current) return;
      setForm(prev => (String(prev.recipient_lat) === String(lat) && String(prev.recipient_lng) === String(lng)
        ? { ...prev, ...fromDrop(dropOffFromLookup(asDrop(prev), r, country)) } : prev));
    });
  };
  // A new pin from the address search (its address, area and region) or the map (tapped, dragged)
  const movePin = (pin) => {
    pinSeq.current++;
    setForm(prev => {
      const next = { ...prev, ...fromDrop(dropOffAfterPin(asDrop(prev), pin, country)) };
      // The zone follows the pin when the pin's zone changes; one chosen by hand stays when the new pin is in none
      const was = validPin(prev.recipient_lat, prev.recipient_lng) ? detectZoneAt(activeZones, Number(prev.recipient_lat), Number(prev.recipient_lng)) : null;
      const now = detectZoneAt(activeZones, Number(next.recipient_lat), Number(next.recipient_lng));
      if (prev.zone_id !== '' && (now?.id ?? null) !== (was?.id ?? null)) {
        if (now) next.zone_id = String(now.id);
        else if (was && prev.zone_id === String(was.id)) next.zone_id = '';
      }
      // An empty region takes the zone's own (the map's lookup may name a better one)
      const zone = (next.zone_id && activeZones.find(z => String(z.id) === String(next.zone_id))) || now;
      if (!next.recipient_emirate && zone?.emirate && regionFits(next.region_country || country, zone.emirate)) {
        Object.assign(next, { recipient_emirate: zone.emirate, region_auto: true });
      }
      return next;
    });
    if (field === 'recipient_address') { setField(''); setError(''); }
    const named = pin.from === 'search' && !!pin.area && !!pin.place && !!regionFromParts(pin.place.name, pin.parts);
    if (!named) lookupPin(String(pin.lat), String(pin.lng));
  };
  const zoneNow = form.zone_id ? zones.find(z => String(z.id) === String(form.zone_id)) : pinZone;
  const outside = hasPin && activeZones.length > 0 && !form.zone_id && !pinZone;
  // The fee is not priced again when the drop off moves to another zone: say it stays
  const dropMoved = form.recipient_lat !== initial.recipient_lat || form.recipient_lng !== initial.recipient_lng || form.zone_id !== initial.zone_id;
  const zoneMoved = dropMoved && !!zoneNow && String(zoneNow.id) !== String(order.zone_id ?? ''); // outside: the chip says it

  // ── The fee for a moved drop off (Nov 23 2026), from the pricing rules as in the New order sheet ──
  // One drop off only: a multi stop order's fee is every stop's, so one quote can't price it (counted as the server counts)
  const [stopsN, setStopsN] = useState(Number(order.is_multi_stop) === 1 ? 2 : 1);
  useEffect(() => {
    let on = true;
    api.get(`/packages/order/${order.id}`).then(r => {
      const pk = r?.success ? r.data?.packages || [] : [];
      const low = (v) => String(v ?? '').trim().toLowerCase();
      const n = new Set(pk.map(p => (p.stop_seq != null ? `#${p.stop_seq}` : `${low(p.recipient_name)}|${low(p.recipient_phone)}|${low(p.address)}`))).size;
      if (on && n > 1) setStopsN(n);
    }).catch(() => {});
    return () => { on = false; };
  }, [order.id]);
  const canPrice = !moneyLock && stopsN <= 1;
  const [quote, setQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const quoteSeq = useRef(0);
  const priceKey = JSON.stringify([form.zone_id, form.recipient_lat, form.recipient_lng]);
  useEffect(() => {
    if (!canPrice || !dropMoved) {
      quoteSeq.current++; setQuote(null); setQuoting(false);
      // Back on the order's own drop off: its own fee and discount again, unless typed here
      if (!dropMoved) {
        setForm(f => (f.fee_auto || f.discount_auto ? {
          ...f, ...(f.fee_auto ? { delivery_fee: initial.delivery_fee, fee_auto: false } : {}),
          ...(f.discount_auto ? { discount: initial.discount, discount_auto: false } : {}),
        } : f));
      }
      return undefined;
    }
    const seq = ++quoteSeq.current;
    setQuoting(true);
    const timer = setTimeout(async () => {
      let q;
      try {
        const pin = validPin(form.recipient_lat, form.recipient_lng);
        const r = await api.post('/orders/quote-fee', {
          zone_id: form.zone_id || null, order_type: order.order_type, client_id: order.client_id || null,
          weight_kg: parseFloat(form.weight_kg) || null, cod_amount: form.payment_method === 'cod' ? r2(form.cod_amount) : 0,
          payment_method: form.payment_method, pickup_lat: order.sender_lat ?? null, pickup_lng: order.sender_lng ?? null,
          delivery_lat: pin ? Number(form.recipient_lat) : null, delivery_lng: pin ? Number(form.recipient_lng) : null,
        });
        q = r?.success ? r.data : { error: true };
      } catch { q = { error: true }; }
      if (seq !== quoteSeq.current) return;
      setQuote(q); setQuoting(false);
      if (q.error || q.fee == null || delivered) return; // a delivered order's fee changes only with "Use"
      setForm(f => {
        if (f.fee_hand) return f;
        const next = { ...f, delivery_fee: r2(q.fee).toFixed(2), fee_auto: true };
        // The shipper's standing discount follows the new fee when the order had a discount (not typed here)
        if (q.discount && !f.discount_hand && r2(initial.discount) > 0) Object.assign(next, { discount: r2(q.discount.amount).toFixed(2), discount_auto: true });
        return next;
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [priceKey, canPrice]);
  const applyQuote = () => setForm(f => ({ ...f, delivery_fee: r2(quote.fee).toFixed(2), fee_auto: true, fee_hand: false }));
  const changed = Object.keys(initial).some(k => String(initial[k]) !== String(form[k]));
  // When the customer pays the fee: the fee after its discount with the order's VAT rate, and the merchant's amount left
  const vatRate = Math.max(0, parseFloat(order.vat_rate) || 0);
  const feeNet = Math.max(0, r2(form.delivery_fee) - r2(form.discount));
  const feeVat = r2(feeNet + (vatRate > 0 ? r2(feeNet * vatRate / 100) : 0));
  const totalMode = isMerchantOrder(order) && form.fee_payer === 'receiver' && form.payment_method === 'cod';
  const short = totalMode && r2(form.cod_amount) + 0.004 < feeVat ? feeVat : null;
  const money = (v) => `${currency ? `${currency} ` : ''}${r2(v).toFixed(2)}`;
  const quoteLine = quoting ? t('orders.fee_quote.calculating_short', 'Calculating fee…')
    : quote?.error ? t('orders.fee_quote.error', 'Couldn’t get the fee from your pricing rules. Enter it manually.')
      : quote?.source === 'rule' ? t('orders.sheet.fee_rule', { name: quote.rule_name || '', zone: quote.zone_name || '', defaultValue: '{{name}} · {{zone}}' }).replace(/ · $/, '')
        : quote?.source === 'zone' ? t('orders.sheet.fee_zone', { zone: quote.zone_name || '', defaultValue: 'Area price · {{zone}}' })
          : quote ? t('orders.sheet.fee_none', 'No price matches yet') : '';

  const save = async (e) => {
    e.preventDefault();
    if (!form.recipient_name.trim()) { setField('recipient_name'); setError(t('orderDetail.edit_required', 'Name, phone and address are needed')); return; }
    if (!form.recipient_phone.trim()) { setField('recipient_phone'); setError(t('orderDetail.edit_required', 'Name, phone and address are needed')); return; }
    if (!form.recipient_address.trim()) { setField('recipient_address'); setError(t('orderDetail.edit_required', 'Name, phone and address are needed')); return; }
    if (short != null) { setField('cod_amount'); setError(t('feePayer.total_short', { amount: money(short), defaultValue: 'The total is less than the delivery fee with its VAT ({{amount}}).' })); return; }
    const body = {};
    for (const k of KEEP) body[k] = order[k] ?? null;
    const sent = { ...form };
    for (const k of HELPERS) delete sent[k];
    Object.assign(body, sent, {
      recipient_lat: validPin(form.recipient_lat, form.recipient_lng) ? form.recipient_lat : null,
      recipient_lng: validPin(form.recipient_lat, form.recipient_lng) ? form.recipient_lng : null,
      zone_id: form.zone_id || null,
      cod_amount: form.payment_method === 'cod' ? form.cod_amount : 0,
      // The cash field is the total the customer pays; the server takes the fee and VAT out of it when they pay them
      ...(isMerchantOrder(order) ? { fee_payer: form.fee_payer, cod_is_total: true } : { fee_payer: undefined }),
      // stored as the wall clock time typed when the order was made, so it goes back as it came
      scheduled_at: order.scheduled_at ? String(order.scheduled_at).slice(0, 16) : null,
    });
    setSaving(true); setError(''); setField('');
    try {
      const r = await api.put(`/orders/${order.id}`, body);
      if (r.success) { onSaved?.(); return; }
      if (r.code === 'TOTAL_BELOW_FEE') { setField('cod_amount'); setError(t('feePayer.total_short', { amount: money(r.owed), defaultValue: 'The total is less than the delivery fee with its VAT ({{amount}}).' })); return; }
      // A delivered order's money that can't change now (lib/delivered-edit.js)
      const why = lockText(r.code, r.data ? { taken: money(r.data.taken), planned: money(r.data.planned) } : {});
      if (why) { setError(why); return; }
      setField(r.field || ''); setError(r.message || t('common.failed', 'Something went wrong'));
    } catch {
      setError(t('common.network_error', 'Couldn’t reach the server. Check your connection and try again.'));
    } finally { setSaving(false); }
  };

  const input = (k, label, props = {}) => (
    <label className="od-edit-field">
      <span>{label}</span>
      <input className={`od-edit-input${field === k ? ' invalid' : ''}`} value={form[k]} onChange={e => set(k, e.target.value)} {...props} />
    </label>
  );

  return (
    <form className="od-card od-edit-form" onSubmit={save} noValidate>
      <div className="od-card-header"><h4>{t('orderDetail.edit_order', 'Edit order')}</h4></div>
      <div className="od-card-body od-edit-grid">
        <div className="od-edit-wide">{input('reference_id', t('orders.sheet.reference', 'Reference number'), { maxLength: 100 })}</div>
        {input('recipient_name', t('orders.form.recipient_name', 'Recipient name'), { autoFocus: true })}
        {input('recipient_phone', t('orders.form.recipient_phone', 'Recipient phone'), { type: 'tel', dir: 'ltr' })}
        {input('recipient_phone_alt', t('orders.sheet.phone_alt', 'Second phone'), { type: 'tel', dir: 'ltr' })}
        <label className="od-edit-field">
          <span>{t('orders.sheet.customer_language', 'Customer language')}</span>
          <CustomerLanguageSelect className="od-edit-input" value={form.recipient_language} onChange={v => set('recipient_language', v)} />
        </label>
        {/* The drop off, as in the New order sheet (Nov 23 2026) */}
        <h5 className="od-edit-wide od-edit-drop-head"><MapPin width={15} height={15} aria-hidden="true" /> {t('orders.sheet.drop_off', 'Drop off')}</h5>
        <div className="od-edit-wide ow od-edit-ow">
          <AddressSearch zones={zones} onSelect={(r) => movePin({ ...r, from: 'search' })}
            placeholder={t('orders.wizard.search_placeholder', 'Search for a building, street or area')} />
        </div>
        <div className="od-edit-wide">{input('recipient_address', t('orderDetail.address', 'Address'), { onChange: e => set('recipient_address', e.target.value, { addr_hand: true }) })}</div>
        <div className="od-edit-wide od-edit-map">
          <OrderLocationMap lat={form.recipient_lat} lng={form.recipient_lng} zones={zones} zoneId={form.zone_id} height={210} showZoneChip={false}
            fallbackCenter={getCountryCenter(country, tenant?.company_lat, tenant?.company_lng)}
            onPick={(lat, lng) => movePin({ lat, lng, from: 'map' })} />
        </div>
        <div className="od-edit-wide od-edit-known">
          {zoneNow?.name ? <span className="od-edit-chip info">{t('orders.sheet.zone_found', { zone: zoneNow.name, defaultValue: 'Zone found · {{zone}}' })}</span>
            : outside ? <span className="od-edit-chip warn">{t('orders.sheet.outside', 'Outside your delivery areas')}</span>
              : !hasPin ? <span className="od-edit-note">{t('orders.sheet.no_pin', 'Search the address or tap the map to drop the pin')}</span> : null}
          {hasPin && <span className="od-edit-note">{t('orders.sheet.drag_pin', 'Drag the pin to adjust')}</span>}
        </div>
        {input('recipient_area', t('orders.form.area', 'Area'), { maxLength: 100, onChange: e => set('recipient_area', e.target.value, { area_hand: true }) })}
        <label className="od-edit-field">
          <span>{orderRegionLabel(regionCountry, t, i18n.language)}</span>
          <RegionField country={regionCountry} className="od-edit-input" value={form.recipient_emirate} onChange={v => set('recipient_emirate', v, { region_auto: false })} />
        </label>
        {/* A div, not a label: the zone list opens from a button, and a label around it would click it again */}
        <div className="od-edit-field">
          <span id={`oef-zone-${order.id}`}>{t('orders.form.delivery_zone', 'Zone')}</span>
          <ZonePicker labelId={`oef-zone-${order.id}`} className="od-edit-input" value={form.zone_id} onChange={v => set('zone_id', v)}
            zones={zones} lat={form.recipient_lat} lng={form.recipient_lng} pinZone={pinZone} currency={currency || undefined}
            clientId={order.client_id} orderType={order.order_type} fallbackName={order.zone_name || ''} />
          {zoneMoved && !canPrice && (
            <span className="od-edit-note">{t('orderDetail.drop_zone_fee', { fee: money(form.delivery_fee), defaultValue: 'New zone. The delivery fee stays {{fee}}.' })}</span>
          )}
        </div>
        {/* A delivered order: what a change of its money does, or why it can't change now (Nov 22 2026) */}
        {delivered && (
          <p className={`od-edit-wide od-edit-money${moneyLock || cashLock ? ' locked' : ''}`} role="note">
            {moneyLock ? lockText(moneyLock)
              : cashLock ? lockText(cashLock, { taken: money(order.cod_collected_amount), planned: money(order.cod_amount) })
                : t('deliveredEdit.note', 'This order is delivered: a new fee, discount or cash updates its fee invoice and the shipper’s statement.')}
          </p>
        )}
        <label className="od-edit-field">
          <span>{t('orders.form.payment_method', 'Payment')}</span>
          <select className="od-edit-input" value={form.payment_method} onChange={e => set('payment_method', e.target.value)} disabled={!!(moneyLock || cashLock)}>
            {PAY_METHODS.map(m => <option key={m} value={m}>{t(`orderDetail.payment_labels.${m}`, PAY_WORDS[m] || m)}</option>)}
          </select>
        </label>
        {form.payment_method === 'cod' && input('cod_amount', `${totalMode ? t('feePayer.cash_total', 'Total the customer pays') : t('orderDetail.cod_amount', 'COD amount')}${currency ? ` (${currency})` : ''}`, { type: 'number', min: 0, step: '0.01', dir: 'ltr', disabled: !!(moneyLock || cashLock) })}
        {isMerchantOrder(order) && (
          <label className="od-edit-field">
            <span>{t('senders.who_pays', 'Who pays the delivery fee?')}</span>
            <select className="od-edit-input" value={form.fee_payer} onChange={e => set('fee_payer', e.target.value)} disabled={!!moneyLock}>
              <option value="sender">{t('feePayer.merchant', 'The merchant, from their cash')}</option>
              <option value="receiver">{t('feePayer.customer', 'The customer, at the door')}</option>
            </select>
          </label>
        )}
        {input('delivery_fee', `${t('orderDetail.delivery_fee', 'Delivery fee')}${currency ? ` (${currency})` : ''}`, { type: 'number', min: 0, step: '0.01', dir: 'ltr', disabled: !!moneyLock,
          onChange: e => set('delivery_fee', e.target.value, { fee_hand: true, fee_auto: false }) })}
        {input('discount', `${t('orderDetail.discount', 'Discount')}${currency ? ` (${currency})` : ''}`, { type: 'number', min: 0, step: '0.01', dir: 'ltr', disabled: !!moneyLock,
          onChange: e => set('discount', e.target.value, { discount_hand: true, discount_auto: false }) })}
        {/* The price for the moved drop off (Nov 23 2026): where it comes from, what it was, or "Use" it */}
        {canPrice && dropMoved && (quoting || quote) && (
          <p className="od-edit-wide od-edit-fee-line" role="status">
            <span className="od-edit-note">{quoteLine}</span>
            {form.fee_auto && r2(form.delivery_fee) !== r2(initial.delivery_fee) && (
              <span className="od-edit-note">{t('orderDetail.drop_fee_was', { fee: money(initial.delivery_fee), defaultValue: 'It was {{fee}} before the drop off moved.' })}</span>
            )}
            {!quoting && !form.fee_auto && quote?.fee != null && r2(quote.fee) !== r2(form.delivery_fee) && (
              <button type="button" className="od-edit-use" onClick={applyQuote}>{t('orders.fee_quote.use', { fee: money(quote.fee), defaultValue: 'Use {{fee}}' })}</button>
            )}
          </p>
        )}
        {input('weight_kg', t('orders.form.weight_kg', 'Weight (kg)'), { type: 'number', min: 0, step: '0.1', dir: 'ltr' })}
        {/* The merchant's amount, worked out from the total (docs/cash-total-2026-11-21) */}
        {totalMode && short == null && (
          <p className="od-edit-wide" style={{ margin: 0, fontSize: 13, color: '#475569' }}>
            {t('feePayer.split_line', { goods: money(r2(form.cod_amount) - feeVat), fee: money(feeVat), defaultValue: 'Cash for the merchant {{goods}} · fee with VAT {{fee}}' })}
          </p>
        )}
        <label className="od-edit-field od-edit-wide">
          <span>{t('orders.form.special_instructions', 'Special instructions')}</span>
          <textarea className="od-edit-input" rows={2} value={form.special_instructions} onChange={e => set('special_instructions', e.target.value)} />
        </label>
        <label className="od-edit-field od-edit-wide">
          <span>{t('orders.form.internal_notes', 'Internal notes')}</span>
          <textarea className="od-edit-input" rows={2} value={form.notes} onChange={e => set('notes', e.target.value)} />
        </label>
      </div>
      {error && <div className="od-edit-error" role="alert">{error}</div>}
      <div className="od-edit-actions">
        <button type="button" className="module-btn module-btn-outline" onClick={onCancel} disabled={saving}>{t('orderDetail.cancel', 'Cancel')}</button>
        <button type="submit" className="module-btn module-btn-primary" disabled={saving || !changed}>
          {saving ? t('orderDetail.saving_ellipsis', 'Saving…') : t('orderDetail.save_changes', 'Save changes')}
        </button>
      </div>
    </form>
  );
}
