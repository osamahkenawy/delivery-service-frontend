/**
 * NewOrderSheet: New order as a side sheet over Dispatch (release 1.3, Figma "Simplify · Dispatch hub" 04 and
 * "Simplify · Setup and orders" O1). One order on one page, or many at once in a grid (ManyOrders).
 *
 * One order, courier first (owner, Nov 9: merchant and money first): the merchant and its pickup (the company's
 * places, or the merchant's own address and saved addresses), the reference number, then the customer (a phone
 * already used fills the name, address and pin from the last order), the drop off with its pin and zone, parcel
 * and payment, when, and the fee from the pricing rules (POST /orders/quote-fee), which can be changed. The reference number is typed freely. "Save and add another" keeps the merchant, pickup, type and
 * payment; "Create and assign" hands the new order to the host's driver picker. An order with no price asks first.
 *
 * Extra charges (release 1.6c): the company's charges that can be picked (Pricing › Extra charges) show as chips under
 * the fee; a picked one is added to the fee (the server adds it, from its own amounts).
 *
 * Packages (Nov 12 2026, docs/order-sheet-packages-2026-11/DESIGN.md P8 to P16): each stop's packages are rows (parcel
 * type, weight, description; PackageRows in SheetStop.jsx), stop 1's in Parcel and payment. One cash and one fee per stop,
 * carried on its first package (the driver is asked once, the ledger books it once). The last line is the cash the
 * driver collects; no line adds the cash and the fee (orders.total_amount is the fee billed).
 *
 * Traseallo AI (AI-3, Figma RMbN C1 to C3): "Fill from a WhatsApp chat or screenshot" fills the customer, drop off, cash, items
 * and note from a pasted chat or a screenshot (FillFromMessage); the AI panel hands one over too (takeOrderFill on open).
 *
 * Props: open, onClose(), onCreated(orders[], { assign }), zones (optional, fetched when missing),
 * onAdvanced() (multi stop and printed barcodes: the full form in Orders).
 */
import { useState, useEffect, useRef, useContext, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, Check, Plus, MapPin, User, Package, Clock, Shop, WarningTriangle } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { phoneProblem } from '../../lib/phone';
import PhoneInput, { getPhoneCodeForCountry } from '../PhoneInput';
import { SHEET_TYPES, FALLBACK_CATEGORIES, splitIntl, joinIntl, pickupOptions, senderFields, createError } from './orderSheet';
import ClientSearchSelect from '../ClientSearchSelect';
import OrderLocationMap from './OrderLocationMap';
import AddressSearch from './AddressSearch';
import ManyOrders from './ManyOrders';
import SheetStop, { PackageRows, newPkg, pkgWeight } from './SheetStop';
import QuickMerchant from './QuickMerchant';
import ZonePicker from './ZonePicker';
import { CreditWarning } from '../merchants/MerchantCredit';
import { usePickupPlaces } from '../warehouses/pickupPlaces';
import { detectZoneAt, isZoneActive } from '../../lib/zoneGeo';
import { getCountryCenter, orderRegionLabel, regionFits, regionFromParts } from '../../lib/regions';
import { reversePlace, dropOffAfterPin, dropOffFromLookup } from '../../lib/placeLookup';
import RegionField from './RegionField';
import { fmtCurrency } from '../../utils/currency';
import { useConfirm } from '../ConfirmDialog';
import useModalA11y from '../../hooks/useModalA11y';
import CustomerLanguageSelect from './CustomerLanguageSelect';
import FillFromMessage from '../ai/FillFromMessage';
import ClaudeMark from '../ai/ClaudeMark';
import { takeOrderFill } from '../../lib/aiAssistant';
import './NewOrderSheet.css';
import '../../styles/sheetHead.css';
import { SHEET_PAY_METHODS, PAY_WORDS } from '../../lib/paymentMethods';

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const fmtAmount = (v) => (Math.round(num(v) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
// VAT on a fee, rounded as the server rounds it (lib/financial.js computeOrderFinancials, the invoices)
const vatOf = (base, rate) => (rate > 0 && base > 0 ? Math.round(base * (rate / 100) * 100) / 100 : 0);
const MAX_PKGS = 100;   // packages in one order: the server's cap (the merchant portal's too)
const MAX_KG = 99999;   // a package's weight and the order's, as the server checks them

// initialClientId: open with this merchant chosen (old "new order for this merchant" links, release 1.5c)
export default function NewOrderSheet({ open, onClose, onCreated, zones: zonesIn, onAdvanced, initialMode = 'one', initialClientId = '' }) {
  const { t, i18n } = useTranslation();
  const { tenant, user } = useContext(AuthContext) || {};
  // Adding a merchant here: admins, and team roles that have Merchants (the server refuses the others since T4)
  const canAddMerchant = ['admin', 'superadmin', 'super_admin'].includes(user?.role) || !!user?.permissions?.platform_owner
    || !Array.isArray(user?.permitted_modules) || user.permitted_modules.includes('clients');
  const { confirm, confirmDialog } = useConfirm();
  const cur = tenant?.currency || 'AED';
  const money = (v) => fmtCurrency(v, cur);
  const homeCode = getPhoneCodeForCountry(tenant?.country);
  const blank = () => ({
    reference: '', phone_code: homeCode, phone: '', name: '', phone_alt_code: homeCode, phone_alt: '', show_alt: false,
    // The customer's language for WhatsApp messages (release T); '' = the company's default
    lang: '', show_lang: false,
    to_merchant: false, to_merchant_id: '', address: '', area: '', lat: '', lng: '', zone_id: '',
    // The address and area written by hand (typed, or read from a message): they stay when the pin is first dropped or
    // only moved a little; a new place replaces them (Nov 16 2026, lib/placeLookup.js dropOffAfterPin)
    addr_hand: false, area_hand: false,
    // The region (emirate, province, state... or a city): filled from the pin until chosen by hand (Nov 13 2026)
    region: '', region_auto: true, region_country: '',
    client_id: '', pickup_key: '', order_type: 'standard', payment: 'cod', cod: '',
    // Stop 1's packages (P8): at least one row { id, category, weight, description }; package 1 is the old type and weight
    pkgs: [newPkg('parcel')],
    when: 'now', scheduled_at: '', instructions: '', notes: '', fee: '', fee_manual: false, discount: '', discount_manual: false, extras: [],
    // A person sends it (release 2.1s-a, D85, D86): their phone, name and pickup; the item price; who pays the fee
    sender: 'merchant', s_phone_code: homeCode, s_phone: '', s_name: '', s_place: 'address', s_address: '', item: '', fee_payer: 'sender',
  });
  const [mode, setMode] = useState(initialMode);
  const [f, setF] = useState(blank);
  const fRef = useRef(f);
  fRef.current = f;
  const [client, setClient] = useState(null);
  // Who pays the delivery fee on a merchant's order (docs/fee-payer-2026-11): the choice made for this merchant here, else
  // the merchant's own setting (clients.fee_payer). The customer pays it at the door only with one drop off.
  const [mPayer, setMPayer] = useState({ id: null, v: null });
  const [quickMerchant, setQuickMerchant] = useState(null); // { name } while the New merchant card is open
  const [merchantAdded, setMerchantAdded] = useState('');   // the name, for a few seconds after saving
  const [merchantPlaces, setMerchantPlaces] = useState(null);
  const [zones, setZones] = useState(zonesIn || []);
  const [categories, setCategories] = useState([]);
  const [quote, setQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);
  // The company's VAT rate on this order's fee (0: no VAT, or a tax exempt merchant), from the fee quote
  const vatRate = Number(quote?.vat?.rate) > 0 ? Number(quote.vat.rate) : 0;
  const [known, setKnown] = useState(null);       // { count, filled } for the phone typed
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');       // '' | 'create' | 'assign' | 'another'
  const [lastCreated, setLastCreated] = useState(null);
  const [showMore, setShowMore] = useState(false);
  // Traseallo AI (AI-3): the fields a message filled (the small AI tags) and what the fill said
  const [aiFilled, setAiFilled] = useState(() => new Set());
  const [aiOutcome, setAiOutcome] = useState(null);
  const [extraList, setExtraList] = useState([]);  // the company's extra charges that can be picked
  const companyPlaces = usePickupPlaces(open);
  const lookedUp = useRef('');
  const [senderKnown, setSenderKnown] = useState(null); // { count, filled } for the sender's phone (the sender book)
  const senderLooked = useRef('');
  const quoteSeq = useRef(0);
  const bodyRef = useRef(null);
  const sheetRef = useModalA11y(open, () => !saving && onClose?.(), { closeOnEsc: !saving });
  const set = (patch) => setF(prev => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));
  /** AI-3: a read message (POST /ai/order-fill) → the customer, drop off, cash, items and driver note. Only what it found */
  const applyAiFill = (res) => {
    if (!res) return;
    if (res.is_order === false) { setAiOutcome({ not_order: true }); return; }
    const x = res.fields || {};
    const patch = {};
    const tags = new Set();
    if (x.customer_name) { patch.name = x.customer_name; tags.add('name'); }
    if (x.phone) { const p = splitIntl(x.phone, homeCode); Object.assign(patch, { phone_code: p.code, phone: p.local }); tags.add('phone'); }
    if (x.phone_alt) { const p = splitIntl(x.phone_alt, homeCode); Object.assign(patch, { phone_alt_code: p.code, phone_alt: p.local, show_alt: true }); tags.add('phone_alt'); }
    const addr = [x.address, x.landmark && !String(x.address || '').includes(x.landmark) ? x.landmark : null].filter(Boolean).join(', ');
    if (addr) { Object.assign(patch, { address: addr, addr_hand: true }); tags.add('address'); }
    if (x.area) { Object.assign(patch, { area: String(x.area).slice(0, 100), area_hand: true }); tags.add('area'); }
    if (x.prepaid === true) { Object.assign(patch, { payment: 'prepaid', cod: '' }); tags.add('payment'); }
    else if (x.cash_to_collect != null) { Object.assign(patch, { payment: 'cod', cod: String(x.cash_to_collect) }); tags.add('cod'); }
    if (x.items) tags.add('items');
    const cap = (v) => (v ? String(v).charAt(0).toUpperCase() + String(v).slice(1) : v);
    const note = [x.instructions, cap(x.delivery_time)].filter(Boolean).join('. ');
    if (note) { patch.instructions = note.slice(0, 500); tags.add('instructions'); setShowMore(true); }
    if (x.reference) { patch.reference = String(x.reference).slice(0, 100); tags.add('reference'); }
    set(prev => ({ ...patch, ...(x.items ? { pkgs: prev.pkgs.map((p, i) => (i === 0 ? { ...p, description: String(x.items).slice(0, 500) } : p)) } : {}) }));
    setAiFilled(tags);
    const fieldName = { customer_name: t('orders.form.recipient_name', 'Name'), phone: t('orders.form.recipient_phone', 'Phone'),
      address: t('orders.form.delivery_address', 'Address'), area: t('orders.sheet.area', 'Area'), cash_to_collect: t('orders.sheet.cash', 'Cash to collect'),
      items: t('orders.packages.description', 'Description') };
    const missing = ['customer_name', 'phone', 'address'].filter(k => !x[k] && !(k === 'address' && x.landmark)).map(k => fieldName[k]);
    if (x.prepaid !== true && x.cash_to_collect == null) missing.push(fieldName.cash_to_collect);
    const unclear = (res.unclear || []).map(k => fieldName[k]).filter(Boolean);
    const msgCur = String(x.currency || '').trim().toUpperCase();
    setAiOutcome({
      filled: tags.size, missing, unclear,
      when: x.delivery_date ? [x.delivery_date, x.delivery_time].filter(Boolean).join(' ') : null,
      currency: /^[A-Z]{3}$/.test(msgCur) && msgCur !== String(cur).toUpperCase() ? msgCur : null,
      several: res.orders_in_message || 1, needPin: !!addr,
    });
  };
  const aiTag = (k) => (aiFilled.has(k) ? <span className="aif-tag" title={t('aiFill.tag_title', 'Filled by Traseallo AI')}><ClaudeMark size={9} />AI</span> : null);
  // Extra charges picked (only ones still on the list count)
  const picked = extraList.filter(x => f.extras.includes(x.id));
  const pickedTotal = picked.reduce((a, x) => a + num(x.amount), 0);
  const toggleExtra = (id) => set(prev => ({ extras: prev.extras.includes(id) ? prev.extras.filter(x => x !== id) : [...prev.extras, id] }));

  useEffect(() => { if (open) { setMode(initialMode); setError(''); setLastCreated(null); setQuickMerchant(null); setMerchantAdded(''); } }, [open, initialMode]);
  // A message read in the Traseallo AI panel ("Open in New order"): fill it once, on opening
  useEffect(() => { if (!open) return; const handed = takeOrderFill(); if (handed) { setMode('one'); applyAiFill(handed); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // …and while it is already open (the panel's "Open in New order" again)
  useEffect(() => {
    if (!open) return undefined;
    const on = () => { const handed = takeOrderFill(); if (handed) { setMode('one'); applyAiFill(handed); } };
    window.addEventListener('tr:ai-order-fill', on);
    return () => window.removeEventListener('tr:ai-order-fill', on);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    api.get('/orders/extra-charges').then(r => { if (live && r?.success && Array.isArray(r.data)) setExtraList(r.data); }).catch(() => {});
    return () => { live = false; };
  }, [open]);
  useEffect(() => {
    if (!merchantAdded) return undefined;
    const timer = setTimeout(() => setMerchantAdded(''), 6000);
    return () => clearTimeout(timer);
  }, [merchantAdded]);
  // A merchant made (or found) in the New merchant card: chosen for this order, its address the pickup
  const chooseNewMerchant = (c, existing = false) => {
    setQuickMerchant(null);
    setClient(c);
    set({ client_id: String(c.id), pickup_key: '' });
    // Who pays the fee for them (their own setting, else the company's): read once, as the merchant search does
    api.get(`/clients?lite=1&ids=${encodeURIComponent(c.id)}&limit=1`).then(r => { if (r?.success && r.data?.[0]) setClient(prev => (prev && String(prev.id) === String(c.id) ? { ...prev, ...r.data[0] } : prev)); }).catch(() => {});
    setMerchantAdded(existing ? '' : (c.company_name || c.full_name || ''));
  };
  // More stops (release 1.5c): stop 1 is the form above, these are stops 2 and on; a printed barcode label.
  // pkgs [] is one package of stop 1's first parcel type, with no weight and no description (P8)
  // zone_id '' = from the pin, as stop 1 (Nov 13 2026: each stop has the zone picker)
  const blankStop = () => ({ id: Math.random().toString(36).slice(2), phone_code: homeCode, phone: '', name: '', address: '', area: '',
    addr_hand: false, area_hand: false,
    region: '', region_auto: true, region_country: '',
    lat: '', lng: '', zone_id: '', cod: '', note: '', fee: '', fee_manual: false, quote: null, known: null, pkgs: [] });
  const [stops, setStops] = useState([]);
  const [barcode, setBarcode] = useState('');
  const patchStop = (id, p) => setStops(prev => prev.map(x => (x.id === id ? { ...x, ...p } : x)));
  // A merchant chosen before opening (the merchant's own page)
  useEffect(() => {
    if (!open || !initialClientId) return;
    set({ client_id: String(initialClientId), pickup_key: '' });
    api.get(`/clients?lite=1&ids=${encodeURIComponent(initialClientId)}&limit=1`).then(r => { if (r?.success && r.data?.[0]) setClient(r.data[0]); }).catch(() => {});
  }, [open, initialClientId]);
  useEffect(() => { if (zonesIn) setZones(zonesIn); }, [zonesIn]);
  useEffect(() => {
    if (!open) return;
    if (!zonesIn) api.get('/zones').then(r => { if (r?.success) setZones(r.data || []); }).catch(() => {});
    api.get('/settings/categories').then(r => { if (r?.success) setCategories((r.data || []).filter(c => c.is_active)); }).catch(() => {});
  }, [open]);

  // The merchant's own address and saved addresses
  useEffect(() => {
    setMerchantPlaces(null);
    if (!f.client_id) return;
    let live = true;
    api.get(`/orders/merchant-places/${f.client_id}`).then(r => {
      if (!live || !r?.success) return;
      setMerchantPlaces(r.data);
      const def = (r.data.saved || []).find(s => s.is_default) || (r.data.saved || [])[0];
      set(prev => (prev.pickup_key && (prev.pickup_key === 'main' || (r.data.saved || []).some(s => String(s.id) === prev.pickup_key)) ? {}
        : { pickup_key: def ? String(def.id) : (r.data.main ? 'main' : '') }));
    }).catch(() => {});
    return () => { live = false; };
  }, [f.client_id]);

  const person = f.sender === 'person';
  // The fee quote answers the default (the merchant's own, else the company's), also for an order with no merchant
  const payerKey = f.client_id || 'none';
  const payerPicked = !!(mPayer.id && mPayer.id === payerKey);
  const payerDefault = quote?.fee_payer || client?.fee_payer_effective || client?.fee_payer;
  // Until the quote answers, the platform default: the customer pays (owner, Nov 14 2026)
  const payerEff = payerPicked ? mPayer.v : (payerDefault || 'receiver') === 'receiver' ? 'receiver' : 'sender';
  const mReceiver = !person && stops.length === 0 && payerEff === 'receiver';
  const picks = pickupOptions(f.client_id, merchantPlaces, companyPlaces, t);
  // A person: picked up from their address (no saved pin), or they bring it to one of the company's places
  const pick = person
    ? (f.s_place.startsWith('hub:') ? picks.find(p => `hub:${p.key}` === f.s_place) || null : null)
    : (picks.find(p => p.key === f.pickup_key) || picks[0] || null);
  const fullSenderPhone = joinIntl(f.s_phone_code, f.s_phone);
  const activeZones = useMemo(() => zones.filter(isZoneActive), [zones]);
  const fullPhone = joinIntl(f.phone_code, f.phone);
  const fullAlt = joinIntl(f.phone_alt_code, f.phone_alt);
  const hasPin = f.lat !== '' && f.lng !== '' && Number.isFinite(Number(f.lat)) && Number.isFinite(Number(f.lng));
  const pinZone = hasPin ? detectZoneAt(activeZones, Number(f.lat), Number(f.lng)) : null;

  // The order's region (Nov 13 2026): the emirate in the UAE, the country's own division elsewhere, else a city. It follows
  // the pin (address search, a tap on the map) until chosen by hand; the map's lookup fills in what the search didn't name,
  // and the zone's own region fills an empty one.
  // Nov 16 2026 (owner: "once i change the dropoff the delivery address and area not changed"): the address and area
  // follow the pin too. A new place (the pin moved more than 200 m) replaces all three; the first pin, or a small move,
  // keeps what was written by hand (lib/placeLookup.js dropOffAfterPin). The map's lookup then fills what is still empty
  // for that pin, so whatever is typed after the move stays
  const home = tenant?.country;
  const regionCountry = f.region_country || home;
  const pinSeq = useRef(0);
  const lookupPin = (lat, lng) => {
    const id = ++pinSeq.current;
    reversePlace(lat, lng).then(r => {
      if (!r || id !== pinSeq.current) return;
      set(prev => (String(prev.lat) === String(lat) && String(prev.lng) === String(lng) ? dropOffFromLookup(prev, r, home) : {}));
    });
  };
  // A new pin from the address search (from 'search': the result's address, area and region) or the map (dragged, tapped)
  const movePin = (pin) => {
    pinSeq.current++;
    set(prev => dropOffAfterPin(prev, pin, home));
    const named = pin.from === 'search' && !!pin.area && !!pin.place && !!regionFromParts(pin.place.name, pin.parts);
    if (!named) lookupPin(String(pin.lat), String(pin.lng));
  };
  const pickAddress = (r) => movePin({ ...r, from: 'search' });
  const regionZone = (f.zone_id && activeZones.find(z => String(z.id) === String(f.zone_id))) || pinZone;
  // Also after each pin move: a new place empties the region until the lookup answers (or if it fails)
  useEffect(() => {
    const em = regionZone?.emirate;
    const now = fRef.current;
    if (!em || now.region || !regionFits(now.region_country || home, em)) return;
    set({ region: em, region_auto: true });
  }, [regionZone?.id, f.lat, f.lng]);
  const outside = hasPin && activeZones.length > 0 && !f.zone_id && !pinZone;

  // Phone first: a number this company delivered to before fills the empty fields from the last order
  useEffect(() => {
    if (!open || phoneProblem(fullPhone) || fullPhone === lookedUp.current) { if (phoneProblem(fullPhone)) setKnown(null); return undefined; }
    const timer = setTimeout(async () => {
      lookedUp.current = fullPhone;
      try {
        const r = await api.post('/orders/customer-lookup', { phones: [fullPhone] });
        const c = r?.success ? r.data?.[fullPhone] : null;
        if (!c) { setKnown(null); return; }
        const prev = fRef.current;
        const patch = {};
        if (!prev.name.trim() && c.name) patch.name = c.name;
        if (!prev.address.trim() && c.address) {
          Object.assign(patch, { address: c.address, addr_hand: false, area: prev.area || c.area || '', area_hand: !!prev.area && prev.area_hand });
          if (c.lat != null && c.lng != null) Object.assign(patch, { lat: String(c.lat), lng: String(c.lng) });
          if (!prev.region && c.emirate) Object.assign(patch, { region: c.emirate, region_auto: true });
        }
        if (!prev.phone_alt && c.phone_alt) { const a = splitIntl(c.phone_alt, homeCode); Object.assign(patch, { phone_alt_code: a.code, phone_alt: a.local, show_alt: true }); }
        const filled = !!(patch.name || patch.address);
        set(patch);
        setKnown({ count: c.count, filled });
      } catch { setKnown(null); }
    }, 450);
    return () => clearTimeout(timer);
  }, [fullPhone, open]);

  // A person who sent before: found by phone in the sender book, their name and pickup address filled
  useEffect(() => {
    if (!open || !person || phoneProblem(fullSenderPhone) || fullSenderPhone === senderLooked.current) {
      if (!person || phoneProblem(fullSenderPhone)) setSenderKnown(null);
      return undefined;
    }
    const timer = setTimeout(async () => {
      senderLooked.current = fullSenderPhone;
      const r = await api.get(`/orders/sender-book?phone=${encodeURIComponent(fullSenderPhone)}`).catch(() => null);
      const s = r?.success && r.data?.found ? r.data : null;
      if (!s) { setSenderKnown(null); return; }
      const prev = fRef.current;
      const patch = {};
      if (!prev.s_name.trim() && s.name) patch.s_name = s.name;
      if (prev.s_place === 'address' && !prev.s_address.trim() && s.address) patch.s_address = s.address;
      set(patch);
      setSenderKnown({ count: s.orders, filled: !!(patch.s_name || patch.s_address) });
    }, 450);
    return () => clearTimeout(timer);
  }, [fullSenderPhone, open, person]);

  // Delivering to a merchant: its name, phone, address and pin
  const pickRecipientMerchant = async (id, c) => {
    set({ to_merchant_id: id });
    if (!id) return;
    const r = await api.get(`/orders/merchant-places/${id}`).catch(() => null);
    const m = r?.success ? r.data?.main : null;
    const ph = splitIntl(c?.phone || m?.contact_phone || '', homeCode);
    lookedUp.current = joinIntl(ph.code, ph.local); // it is a merchant, not a past customer
    setKnown(null);
    // A new drop off (Nov 16 2026): the area and region from before go, the merchant's pin fills them in
    const lat = m?.lat != null ? String(m.lat) : '', lng = m?.lng != null ? String(m.lng) : '';
    pinSeq.current++;
    set({ name: c?.company_name || c?.full_name || m?.label || '', phone_code: ph.code, phone: ph.local,
      address: m?.address || '', addr_hand: false, area: '', area_hand: false, region: '', region_auto: true, lat, lng });
    if (lat && lng) lookupPin(lat, lng);
  };

  // The fee from the pricing rules whenever something that prices it changes
  const quoteCod = person ? num(f.item) : (f.payment === 'cod' ? num(f.cod) : 0);
  const quotePay = person ? (num(f.item) > 0 ? 'cod' : 'prepaid') : f.payment;
  const quoteWeight = pkgWeight(f.pkgs); // stop 1's package weights added up (P11)
  const priceKey = JSON.stringify([f.zone_id, f.order_type, f.client_id, quoteWeight, quoteCod, quotePay, f.lat, f.lng, pick?.lat, pick?.lng]);
  useEffect(() => {
    if (!open || mode !== 'one') return undefined;
    const seq = ++quoteSeq.current;
    setQuoting(true);
    const timer = setTimeout(async () => {
      let q = null;
      try {
        const r = await api.post('/orders/quote-fee', {
          zone_id: f.zone_id || null, order_type: f.order_type, client_id: f.client_id || null, weight_kg: quoteWeight || null,
          cod_amount: quoteCod, payment_method: quotePay,
          pickup_lat: pick?.lat ?? null, pickup_lng: pick?.lng ?? null,
          delivery_lat: hasPin ? Number(f.lat) : null, delivery_lng: hasPin ? Number(f.lng) : null,
        });
        q = r?.success ? r.data : { error: true };
      } catch { q = { error: true }; }
      if (seq !== quoteSeq.current) return;
      setQuote(q); setQuoting(false);
      // The shipper's standing discount (Shippers › Prices › Discount) fills the Discount box, so the team
      // sees what comes off before they save. Typing in the box keeps what they typed.
      if (!q.error) {
        set(prev => ({
          ...(prev.fee_manual ? {} : { fee: q.fee != null ? String(q.fee) : '' }),
          ...(prev.discount_manual ? {} : { discount: q.discount?.amount > 0 ? String(q.discount.amount) : '' }),
        }));
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [priceKey, open, mode]);

  const reset = (keep) => {
    const b = blank();
    // Save and add another (P16): one package row with the kept parcel type, its weight and description empty
    setF(keep ? { ...b, client_id: f.client_id, pickup_key: f.pickup_key, order_type: f.order_type, payment: f.payment, sender: f.sender,
      pkgs: [newPkg(f.pkgs[0]?.category || 'parcel')] } : b);
    setSenderKnown(null); senderLooked.current = '';
    if (!keep) setClient(null);
    setStops([]); setBarcode('');
    setKnown(null); lookedUp.current = ''; setQuote(null); setError('');
    setAiFilled(new Set()); setAiOutcome(null);
    bodyRef.current?.scrollTo?.({ top: 0 });
  };

  const validate = () => {
    if (person) {
      if (!f.s_phone.trim() || phoneProblem(fullSenderPhone)) return t('senders.need_phone', 'Add the sender’s phone number');
      if (!f.s_name.trim()) return t('senders.need_name', 'Add the sender’s name');
      if (f.s_place === 'address' && !f.s_address.trim()) return t('senders.need_address', 'Add the pickup address, or choose where they bring it');
      if (num(f.item) < 0) return t('orders.validation.cod_range', 'Check the cash amount');
    }
    if (!f.name.trim()) return t('orders.validation.recipient_name_required', 'Recipient name is required');
    if (!f.phone.trim()) return t('orders.validation.recipient_phone_required', 'Recipient phone is required');
    if (phoneProblem(fullPhone)) return t('orders.validation.recipient_phone_check', 'Check the recipient’s phone number: it has too few or too many digits for its country.');
    if (f.phone_alt.trim() && phoneProblem(fullAlt)) return t('orders.sheet.alt_phone_invalid', 'Check the second phone number: it has too few or too many digits for its country.');
    if (!f.address.trim()) return t('orders.validation.delivery_address_required', 'Delivery address is required');
    if (f.payment === 'cod' && num(f.cod) < 0) return t('orders.validation.cod_range', 'Check the cash amount');
    // P12: every package weight blank or 0 to 99,999 kg, and the order's weight (all of them added up) at most 99,999
    const allPkgs = [...f.pkgs, ...stops.flatMap(x => x.pkgs || [])];
    if (allPkgs.some(p => String(p.weight).trim() !== '' && !(num(p.weight) >= 0 && num(p.weight) <= MAX_KG)) || pkgWeight(allPkgs) > MAX_KG) {
      return t('orders.validation.weight_range', 'Weight must be between 0 and 99,999 kg');
    }
    // The discount comes off the whole fee, as the fee line shows it and the server checks it: stop 1's, the other stops'
    // and the picked extras
    const wholeFee = num(f.fee) + stops.reduce((a, x) => a + num(x.fee), 0) + pickedTotal;
    if (num(f.discount) > wholeFee + 0.004) return t('orders.validation.discount_above_fee', { discount: money(num(f.discount)), fee: money(wholeFee), defaultValue: 'The discount ({{discount}}) can’t be more than the delivery fee ({{fee}}).' });
    if (f.when === 'later' && !f.scheduled_at) return t('orders.sheet.when_required', 'Choose the day and time, or pick As soon as possible');
    for (const [i, x] of stops.entries()) {
      const n = i + 2;
      if (!x.name.trim() || !x.phone.trim() || !x.address.trim()) return t('orders.sheet.stop_missing', { n, defaultValue: 'Stop {{n}}: a name, phone and address are needed' });
      if (phoneProblem(joinIntl(x.phone_code, x.phone))) return t('orders.sheet.stop_phone', { n, defaultValue: 'Stop {{n}}: check the phone number' });
    }
    return '';
  };

  const submit = async (how) => {
    if (saving || quoting) return;
    const err = validate();
    if (err) { setError(err); bodyRef.current?.scrollTo?.({ top: 0 }); return; }
    if (outside) {
      const ok = await confirm({ title: t('orders.wizard.outside_title', 'Outside your delivery zones'),
        message: t('orders.sheet.outside_confirm', 'This drop off is outside all your delivery areas, so no area price applies. Create the order anyway?'),
        confirmLabel: t('orders.wizard.create_anyway', 'Create anyway'), tone: 'primary' });
      if (!ok) return;
    }
    if (!(num(f.fee) > 0) || stops.some(x => !(num(x.fee) > 0))) {
      const ok = await confirm({ title: t('orders.sheet.unpriced_title', 'No price for this order'),
        message: t('orders.sheet.unpriced_confirm', 'No pricing rule or area price matches this order, so its delivery fee is 0. It shows under Unpriced in Dispatch until a fee is set. Save it anyway?'),
        confirmLabel: t('orders.sheet.save_anyway', 'Save anyway'), tone: 'primary' });
      if (!ok) return;
    }
    // A printed barcode label: checked before the order is made (the old form did the same)
    if (barcode.trim()) {
      const v = await api.post('/orders/validate-pregenerated', { tracking_token: barcode.trim() }).catch(() => null);
      if (!v?.success || !v.data?.valid) {
        const reason = v?.data?.reason;
        setError(reason === 'already_used' ? t('orders.sheet.barcode_used', { order: v.data?.order_number || '', defaultValue: 'This barcode is already on order {{order}}.' })
          : reason === 'expired' ? t('orders.sheet.barcode_expired', 'This barcode has expired.') : t('orders.sheet.barcode_unknown', 'This barcode was not found among your printed labels.'));
        bodyRef.current?.scrollTo?.({ top: 0 });
        return;
      }
    }
    setError(''); setSaving(how);
    // A person (release 2.1s-a): the cash at the door is the item price, plus the fee when the receiver pays it
    // With its VAT when the company charges it: the fee's invoice (paid at the counter, or from the door cash) bills it
    const personFee = Math.max(0, num(f.fee) + pickedTotal - num(f.discount));
    const personCod = num(f.item) + (f.fee_payer === 'receiver' ? personFee + vatOf(personFee, vatRate) : 0);
    // Packages (P13, DESIGN.md section 6): packages[] goes when there are more stops or stop 1 has 2 or more packages.
    // Otherwise the body is the one package body, plus package 1's description: the server's default package takes the
    // order's description, category and weight
    const many = stops.length > 0 || f.pkgs.length > 1;
    const payload = {
      ...(person ? {
        sender_type: 'person', sender_name: f.s_name.trim(), sender_phone: fullSenderPhone,
        sender_address: f.s_place === 'address' ? f.s_address.trim() : undefined,
        ...(pick ? (pick.key ? { pickup_warehouse_id: Number(pick.key) } : {}) : {}),
        fee_payer: f.fee_payer, fee_paid: f.fee_payer === 'sender' ? 'counter' : undefined, item_price: num(f.item),
      } : senderFields(f.client_id, client, pick)),
      reference_id: f.reference.trim() || undefined,
      recipient_name: f.name.trim(), recipient_phone: fullPhone, recipient_phone_alt: f.phone_alt.trim() ? fullAlt : undefined,
      recipient_language: f.lang || undefined,
      recipient_address: f.address.trim(), recipient_area: f.area.trim() || undefined, recipient_emirate: f.region.trim() || undefined,
      recipient_lat: hasPin ? Number(f.lat) : undefined, recipient_lng: hasPin ? Number(f.lng) : undefined,
      zone_id: f.zone_id || quote?.zone_id || undefined,
      order_type: f.order_type, scheduled_at: f.when === 'later' ? f.scheduled_at : undefined,
      category: f.pkgs[0].category, weight_kg: pkgWeight(f.pkgs) || 0,
      description: many ? undefined : (f.pkgs[0].description.trim() || undefined),
      // A merchant's order: who pays the fee (the server adds the fee and VAT to the cash when the customer pays it)
      // sent only when picked here; else the server uses the merchant's setting, else the company's
      ...(!person && (payerPicked || stops.length > 0) ? { fee_payer: mReceiver ? 'receiver' : 'sender' } : {}),
      payment_method: person ? (personCod > 0 ? 'cod' : 'prepaid') : f.payment,
      cod_amount: person ? personCod : (f.payment === 'cod' ? num(f.cod) : 0),
      delivery_fee: f.fee !== '' ? num(f.fee) : undefined, discount: num(f.discount),
      special_instructions: f.instructions.trim() || undefined, notes: f.notes.trim() || undefined,
      extra_charge_ids: picked.length ? picked.map(x => x.id) : undefined,
    };
    if (barcode.trim()) payload.pregenerated_token = barcode.trim();
    // Several stops or packages: one package per row with its stop number, in order (stop 1's rows, then each card's).
    // Each stop's cash and fee go on its first package and '0' on the others, so the driver is asked once and the ledger
    // books it once; stop 1's first package carries the discount. A type the server doesn't know (a company's own) goes
    // as parcel, and every package takes the order's payment (a person's too). The order adds them up.
    if (many) {
      const safeCat = (c) => (FALLBACK_CATEGORIES.includes(c) ? c : 'parcel');
      const amt = (v) => String(Math.round(num(v) * 100) / 100);
      const rowsOf = (list, to, n, m) => list.map((p, i) => ({
        ...to, order_type: f.order_type, stop_seq: n, payment_method: payload.payment_method,
        category: safeCat(p.category), weight_kg: num(p.weight) || '', description: p.description.trim(),
        cod_amount: i ? '0' : m.cod, delivery_fee: i ? '0' : m.fee, discount: i ? '0' : m.disc,
      }));
      const first = rowsOf(f.pkgs, {
        recipient_name: payload.recipient_name, recipient_phone: payload.recipient_phone, recipient_address: payload.recipient_address,
        recipient_area: payload.recipient_area || '', recipient_emirate: payload.recipient_emirate || '',
        recipient_lat: payload.recipient_lat ?? '', recipient_lng: payload.recipient_lng ?? '',
        zone_id: payload.zone_id || '', special_instructions: payload.special_instructions || '',
      }, 1, { cod: amt(payload.cod_amount), fee: f.fee !== '' ? amt(f.fee) : '0', disc: amt(f.discount) });
      // A stop card with no rows is one package of stop 1's first parcel type
      const more = stops.flatMap((x, i) => rowsOf(x.pkgs?.length ? x.pkgs : [newPkg(f.pkgs[0].category)], {
        recipient_name: x.name.trim(), recipient_phone: joinIntl(x.phone_code, x.phone), recipient_address: x.address.trim(),
        recipient_area: x.area.trim(), recipient_emirate: (x.region || '').trim(),
        recipient_lat: x.lat !== '' ? Number(x.lat) : '', recipient_lng: x.lng !== '' ? Number(x.lng) : '',
        zone_id: x.zone_id || x.quote?.zone_id || '', special_instructions: x.note.trim(),
      }, i + 2, { cod: amt(f.payment === 'cod' ? x.cod : 0), fee: amt(x.fee), disc: '0' }));
      payload.packages = [...first, ...more];
      const sum = (k) => Math.round(payload.packages.reduce((a, p) => a + num(p[k]), 0) * 100) / 100;
      payload.cod_amount = sum('cod_amount');
      payload.delivery_fee = sum('delivery_fee');
      payload.weight_kg = pkgWeight([...f.pkgs, ...stops.flatMap(x => x.pkgs || [])]) || 0;
    }
    Object.keys(payload).forEach(k => payload[k] === undefined && delete payload[k]);
    try {
      const res = await api.post('/orders', payload);
      if (!res?.success) { setError(createError(res, t, cur)); return; }
      onCreated?.([res.data], { assign: how === 'assign' });
      if (how === 'another') { setLastCreated(res.data?.order_number || ''); reset(true); }
      // Saved: the next New order starts empty (owner, Nov 22 2026: the old data was still there when it opened again). A sheet
      // closed without saving keeps what was typed, as before
      else { reset(false); onClose?.(); }
    } catch { setError(t('orders.toast.network_error', 'Network error. Please try again.')); }
    finally { setSaving(''); }
  };

  if (!open) return null;
  const typeLabel = (k) => t(`rpt.order_type.${k}`, k);
  const catLabel = (slug) => {
    const c = categories.find(x => x.slug === slug);
    return c ? (i18n.language === 'ar' && c.name_ar ? c.name_ar : c.name) : slug.charAt(0).toUpperCase() + slug.slice(1);
  };
  const catList = categories.length ? categories.map(c => c.slug) : FALLBACK_CATEGORIES;
  const stopFees = stops.reduce((a, x) => a + num(x.fee), 0);
  // fee: stop 1's, the other stops' and the picked extras, before the discount (and before VAT, which the invoice adds).
  // cod: every stop's cash, what the driver collects (P14)
  const fee = num(f.fee) + stopFees + pickedTotal, disc = num(f.discount),
    cod = f.payment === 'cod' ? num(f.cod) + stops.reduce((a, x) => a + num(x.cod), 0) : 0;
  // VAT (owner, Nov 13): the fee's VAT as the invoice bills it, the company's rate on the fee after the discount, none for
  // a tax exempt merchant (POST /orders/quote-fee answers vat: { rate, exempt }). Rounded as the server rounds it.
  const feeNet = Math.max(0, fee - disc), vatAmt = vatOf(feeNet, vatRate);
  // What the driver collects: the cash, plus the fee and its VAT when the customer pays them (docs/fee-payer-2026-11)
  const collect = cod + (mReceiver ? feeNet + vatAmt : 0);
  // Packages in the order (a stop card with no rows is one): "Add a package" and "Add a stop" hide at 100
  const pkgCount = f.pkgs.length + stops.reduce((a, x) => a + Math.max(1, (x.pkgs || []).length), 0);
  const canAddPkg = pkgCount < MAX_PKGS;
  const quoteLine = quoting ? t('orders.fee_quote.calculating_short', 'Calculating fee…')
    : quote?.error ? t('orders.fee_quote.error', 'Couldn’t get the fee from your pricing rules. Enter it manually.')
    : quote?.source === 'rule' ? t('orders.sheet.fee_rule', { name: quote.rule_name || '', zone: quote.zone_name || '', defaultValue: '{{name}} · {{zone}}' }).replace(/ · $/, '')
    : quote?.source === 'zone' ? t('orders.sheet.fee_zone', { zone: quote.zone_name || '', defaultValue: 'Area price · {{zone}}' })
    : quote ? t('orders.sheet.fee_none', 'No price matches yet') : '';
  const zoneName = f.zone_id ? zones.find(z => String(z.id) === String(f.zone_id))?.name : (pinZone?.name || quote?.zone_name);

  return (
    <div className="nos-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose?.(); }}>
      <aside ref={sheetRef} className={`nos ${mode === 'many' ? 'is-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="nos-title">
        <header className="nos-head sheet-head">
          <div>
            <h2 id="nos-title">{mode === 'many' ? t('orders.sheet.title_many', 'New orders') : t('orders.sheet.title', 'New order')}</h2>
            <p>{mode === 'many' ? t('orders.sheet.sub_many', 'Type them like a spreadsheet. Each row is checked and priced as you go.') : t('orders.sheet.sub_full', 'The fee is worked out as you type.')}</p>
          </div>
          <div className="nos-head-end">
            <div className="nos-seg" role="tablist" aria-label={t('orders.sheet.mode', 'One order or many')}>
              <button type="button" role="tab" aria-selected={mode === 'one'} className={mode === 'one' ? 'on' : ''} onClick={() => setMode('one')}>{t('orders.sheet.one', 'One order')}</button>
              <button type="button" role="tab" aria-selected={mode === 'many'} className={mode === 'many' ? 'on' : ''} onClick={() => setMode('many')}>{t('orders.sheet.many', 'Many orders')}</button>
            </div>
            <button type="button" className="nos-x" onClick={() => !saving && onClose?.()} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
          </div>
        </header>

        {mode === 'many' ? (
          <ManyOrders zones={zones} companyPlaces={companyPlaces} categories={catList} catLabel={catLabel} typeLabel={typeLabel}
            onCreated={onCreated} onClose={onClose} />
        ) : (<>
          <div className="nos-body" ref={bodyRef}>
            {lastCreated != null && <div className="nos-done" role="status"><Check width={16} height={16} /> {t('orders.sheet.created_another', { number: lastCreated, defaultValue: 'Order {{number}} created. Add the next one.' })}</div>}
            {error && <div className="nos-error" role="alert"><WarningTriangle width={16} height={16} /> {error}</div>}

            {/* Owner, Nov 12: the sheet opens in full. Wide screens get two columns: who and where, then the parcel and the money */}
            <div className="nos-cols">
            <div className="nos-col">
            <section className="nos-sec">
              <h3><Shop width={15} height={15} /> {person ? t('senders.sender_pickup', 'Sender and pickup') : t('orders.sheet.merchant_pickup', 'Merchant and pickup')}</h3>
              <div className="nos-field">
                <label id="nos-who">{t('senders.who_sends', 'Who sends it?')}</label>
                <div className="nos-chips" role="group" aria-labelledby="nos-who">
                  <button type="button" className={!person ? 'on' : ''} aria-pressed={!person} onClick={() => set({ sender: 'merchant' })}>{t('senders.a_merchant', 'A merchant')}</button>
                  <button type="button" className={person ? 'on' : ''} aria-pressed={person}
                    onClick={() => { setClient(null); setQuickMerchant(null); setMerchantAdded(''); setStops([]); set({ sender: 'person', client_id: '', pickup_key: '' }); }}>
                    {t('senders.a_person', 'A person')}
                  </button>
                </div>
              </div>
              {person ? (<>
                <div className="nos-row">
                  <div className="nos-field grow">
                    <label htmlFor="nos-sphone">{t('senders.phone', 'Sender phone')}</label>
                    <PhoneInput id="nos-sphone" value={f.s_phone} onChange={v => set({ s_phone: v })} phoneCode={f.s_phone_code} onPhoneCodeChange={c => set({ s_phone_code: c })} />
                  </div>
                  <div className="nos-field grow">
                    <label htmlFor="nos-sname">{t('senders.name', 'Sender name')}</label>
                    <input id="nos-sname" className="nos-input" value={f.s_name} onChange={e => set({ s_name: e.target.value })} autoComplete="off" />
                  </div>
                </div>
                {senderKnown && (
                  <div className="nos-known">
                    <span className="nos-chip ok">{t('senders.known', { count: senderKnown.count, defaultValue: 'Known sender · {{count}} past parcels' })}</span>
                    {senderKnown.filled && <span className="nos-note">{t('senders.filled', 'Filled from the last parcel')}</span>}
                  </div>
                )}
                <div className="nos-field">
                  <label htmlFor="nos-splace">{t('senders.pickup', 'Pickup')}</label>
                  <select id="nos-splace" className="nos-input" value={f.s_place} onChange={e => set({ s_place: e.target.value })}>
                    <option value="address">{t('senders.from_address', 'From the sender’s address')}</option>
                    {picks.map(p => <option key={`hub:${p.key}`} value={`hub:${p.key}`}>{t('senders.bring_to', { place: p.label, defaultValue: 'They bring it to {{place}}' })}</option>)}
                  </select>
                </div>
                {f.s_place === 'address' ? (
                  <div className="nos-field">
                    <label htmlFor="nos-saddr">{t('senders.address', 'Pickup address')}</label>
                    <input id="nos-saddr" className="nos-input" value={f.s_address} onChange={e => set({ s_address: e.target.value })} />
                  </div>
                ) : pick?.sub ? <p className="nos-note">{pick.sub}</p> : null}
              </>) : (<>
              <div className="nos-row">
                <div className="nos-field grow">
                  <label>{t('orders.sheet.merchant', 'Merchant')}</label>
                  <ClientSearchSelect value={f.client_id} selected={client}
                    onChange={(id, c) => { setClient(c || null); set({ client_id: id, pickup_key: '' }); setQuickMerchant(null); setMerchantAdded(''); }}
                    onCreate={canAddMerchant ? (name) => { setMerchantAdded(''); setQuickMerchant({ name, key: Date.now() }); } : null}
                    emptyLabel={t('orders.sheet.our_company', 'Our company (no merchant)')} ariaLabel={t('orders.sheet.merchant', 'Merchant')} />
                </div>
                <div className="nos-field grow">
                  <label htmlFor="nos-pick">{t('orders.sheet.pickup_address', 'Pickup address')}</label>
                  <select id="nos-pick" className="nos-input" value={pick?.key ?? ''} onChange={e => set({ pickup_key: e.target.value })} disabled={!picks.length}>
                    {!picks.length && <option value="">{t('orders.sheet.no_saved', 'No saved address')}</option>}
                    {picks.map(p => <option key={p.key || 'main'} value={p.key}>{p.label}{p.is_default ? ` · ${t('orders.sheet.default', 'default')}` : ''}</option>)}
                  </select>
                </div>
              </div>
              {pick?.sub && <p className="nos-note">{pick.sub}</p>}
              {/* Pause new orders (release 1.8d-b1, D126): the team can still make one, after this warning */}
              {Number(client?.orders_paused) === 1 && (
                <div className="nos-warn" role="status">{t('merchantPause.sheet_warn', { name: client.company_name || client.full_name, defaultValue: 'New orders from {{name}} are paused. You can still make this one.' })}</div>
              )}
              {/* The credit limit (release 1.8d-b2, D134): the numbers first, saving counts as the OK. The order's whole
                  fee: every stop, the extras, less the discount (P15) */}
              {client?.id && <CreditWarning clientId={client.id} fee={Math.max(0, fee - disc)} name={client.company_name || client.full_name} currency={cur} />}
              {merchantAdded && !quickMerchant && (
                <div className="nos-done qm-added" role="status"><Check width={16} height={16} /> {t('orders.quick_merchant.added', { name: merchantAdded, defaultValue: '{{name}} is now a merchant, and chosen for this order.' })}</div>
              )}
              {quickMerchant && (
                <QuickMerchant key={quickMerchant.key} initialName={quickMerchant.name} homeCode={homeCode} zones={zones}
                  onSaved={chooseNewMerchant} onCancel={() => setQuickMerchant(null)} />
              )}
              </>)}
            </section>

            <div className="nos-field nos-ref">
              <label htmlFor="nos-ref">{t('orders.sheet.reference', 'Reference number')}{aiTag('reference')}</label>
              <input id="nos-ref" className="nos-input" value={f.reference} maxLength={100} onChange={e => set({ reference: e.target.value })}
                placeholder={t('orders.sheet.reference_hint', 'Your own number for this order, any letters or digits')} />
              <label htmlFor="nos-barcode" style={{ marginTop: 10 }}>{t('orders.sheet.barcode', 'Printed barcode label (optional)')}</label>
              <input id="nos-barcode" className="nos-input" dir="ltr" value={barcode} maxLength={60} onChange={e => setBarcode(e.target.value)}
                placeholder={t('orders.sheet.barcode_hint', 'Scan or type the code on a label you printed before')} />
            </div>

            <section className="nos-sec">
              <h3><User width={15} height={15} /> {t('orders.sheet.customer', 'Customer')}</h3>
              <FillFromMessage onFill={applyAiFill} outcome={aiOutcome} />
              <label className="nos-switch">
                <input type="checkbox" checked={f.to_merchant} onChange={e => { set({ to_merchant: e.target.checked, to_merchant_id: '' }); }} />
                <span>{t('orders.sheet.to_merchant', 'The customer is one of your merchants')}</span>
              </label>
              {f.to_merchant && (
                <div className="nos-field">
                  <ClientSearchSelect value={f.to_merchant_id} onChange={pickRecipientMerchant} placeholder={t('orders.sheet.pick_merchant', 'Search a merchant')}
                    ariaLabel={t('orders.sheet.to_merchant', 'The customer is one of your merchants')} />
                </div>
              )}
              <div className="nos-row">
                <div className="nos-field grow">
                  <label htmlFor="nos-phone">{t('orders.form.recipient_phone', 'Phone')}{aiTag('phone')}</label>
                  <PhoneInput id="nos-phone" value={f.phone} onChange={v => set({ phone: v })} phoneCode={f.phone_code} onPhoneCodeChange={c => set({ phone_code: c })} />
                </div>
                <div className="nos-field grow">
                  <label htmlFor="nos-name">{t('orders.form.recipient_name', 'Name')}{aiTag('name')}</label>
                  <input id="nos-name" className="nos-input" value={f.name} onChange={e => set({ name: e.target.value })} autoComplete="off" />
                </div>
              </div>
              {known && (
                <div className="nos-known">
                  <span className="nos-chip ok">{t('orders.sheet.known', { count: known.count, defaultValue: 'Known customer · {{count}} past orders' })}</span>
                  {known.filled && <span className="nos-note">{t('orders.sheet.filled_last', 'Filled from the last order')}</span>}
                </div>
              )}
              {f.show_alt ? (
                <div className="nos-field">
                  <label htmlFor="nos-alt">{t('orders.sheet.phone_alt', 'Second phone')}{aiTag('phone_alt')}</label>
                  <PhoneInput id="nos-alt" value={f.phone_alt} onChange={v => set({ phone_alt: v })} phoneCode={f.phone_alt_code} onPhoneCodeChange={c => set({ phone_alt_code: c })} />
                </div>
              ) : (
                <button type="button" className="nos-link" onClick={() => set({ show_alt: true })}><Plus width={14} height={14} /> {t('orders.sheet.add_phone_alt', 'Second phone')}</button>
              )}
              {f.show_lang ? (
                <div className="nos-field">
                  <label htmlFor="nos-lang">{t('orders.sheet.customer_language', 'Customer language')}</label>
                  <CustomerLanguageSelect id="nos-lang" className="nos-input" value={f.lang} onChange={v => set({ lang: v })} />
                  <span className="nos-note">{t('orders.sheet.customer_language_hint', 'Their WhatsApp messages go in this language.')}</span>
                </div>
              ) : (
                <button type="button" className="nos-link" onClick={() => set({ show_lang: true })}><Plus width={14} height={14} /> {t('orders.sheet.customer_language', 'Customer language')}</button>
              )}
            </section>

            <section className="nos-sec">
              <h3><MapPin width={15} height={15} /> {t('orders.sheet.drop_off', 'Drop off')}</h3>
              <div className="ow nos-ow">
                <AddressSearch zones={zones} onSelect={pickAddress}
                  placeholder={t('orders.wizard.search_placeholder', 'Search for a building, street or area')} />
              </div>
              <div className="nos-field">
                <label htmlFor="nos-addr">{t('orders.form.delivery_address', 'Address')}{aiTag('address')}</label>
                <input id="nos-addr" className="nos-input" value={f.address} onChange={e => set({ address: e.target.value, addr_hand: true })} />
              </div>
              <div className="nos-row three">
                <div className="nos-field grow">
                  <label htmlFor="nos-area">{t('orders.sheet.area', 'Area')}{aiTag('area')}</label>
                  <input id="nos-area" className="nos-input" maxLength={100} value={f.area} onChange={e => set({ area: e.target.value, area_hand: true })} />
                </div>
                <div className="nos-field grow">
                  <label htmlFor="nos-region">{orderRegionLabel(regionCountry, t, i18n.language)}</label>
                  <RegionField id="nos-region" country={regionCountry} value={f.region} onChange={v => set({ region: v, region_auto: false })} />
                </div>
                <div className="nos-field grow">
                  <label id="nos-zone-l" htmlFor="nos-zone">{t('orders.form.delivery_zone', 'Zone')}</label>
                  {/* Nov 13 2026: a list with search (ZonePicker), same value as the old select: '' = from the pin */}
                  <ZonePicker id="nos-zone" labelId="nos-zone-l" className="nos-input" value={f.zone_id} onChange={v => set({ zone_id: v })}
                    zones={activeZones} lat={f.lat} lng={f.lng} pinZone={pinZone} currency={cur}
                    clientId={f.client_id} clientType={client?.type} orderType={f.order_type} />
                </div>
              </div>
              <div className="nos-map">
                <OrderLocationMap lat={f.lat} lng={f.lng} zones={zones} zoneId={f.zone_id} height={190} showZoneChip={false}
                  fallbackCenter={getCountryCenter(tenant?.country, tenant?.company_lat, tenant?.company_lng)}
                  onPick={(lat, lng) => movePin({ lat, lng, from: 'map' })} />
              </div>
              <div className="nos-known">
                {zoneName ? <span className="nos-chip info">{t('orders.sheet.zone_found', { zone: zoneName, defaultValue: 'Zone found · {{zone}}' })}</span>
                  : outside ? <span className="nos-chip warn">{t('orders.sheet.outside', 'Outside your delivery areas')}</span>
                  : !hasPin ? <span className="nos-note">{t('orders.sheet.no_pin', 'Search the address or tap the map to drop the pin')}</span> : null}
                {hasPin && <span className="nos-note">{t('orders.sheet.drag_pin', 'Drag the pin to adjust')}</span>}
              </div>
              {!person && stops.map((x, i) => (
                <SheetStop key={x.id} index={i} stop={x} onChange={(p) => patchStop(x.id, p)} onRemove={() => setStops(prev => prev.filter(y => y.id !== x.id))}
                  zones={zones} pick={pick} clientId={f.client_id} clientType={client?.type} orderType={f.order_type} payment={f.payment} cur={cur}
                  cats={catList} catLabel={catLabel} firstCat={f.pkgs[0]?.category || 'parcel'} canAddPkg={canAddPkg} />
              ))}
              {!person && canAddPkg && (
                <button type="button" className="nos-link" onClick={() => setStops(prev => [...prev, blankStop()])}>
                  <Plus width={14} height={14} /> {t('orders.sheet.add_stop_btn', 'Add a stop')}
                </button>
              )}
            </section>


            </div>
            <div className="nos-col is-side">
            <section className="nos-sec">
              <h3><Package width={15} height={15} /> {t('orders.sheet.parcel_payment', 'Parcel and payment')}</h3>
              <div className="nos-row three">
                <div className="nos-field">
                  <label htmlFor="nos-type">{t('orders.form.order_type', 'Type')}</label>
                  <select id="nos-type" className="nos-input" value={f.order_type} onChange={e => set({ order_type: e.target.value })}>
                    {SHEET_TYPES.map(k => <option key={k} value={k}>{typeLabel(k)}</option>)}
                  </select>
                </div>
                {person ? (
                  <div className="nos-field nos-span2">
                    <label htmlFor="nos-item">{t('senders.item', 'Item price, for the sender')}</label>
                    <input id="nos-item" className="nos-input" inputMode="decimal" value={f.item}
                      onChange={e => set({ item: e.target.value.replace(/[^\d.]/g, '') })} placeholder={t('senders.item_none', 'Leave empty if nothing is sold')} />
                  </div>
                ) : (<>
                <div className="nos-field">
                  <label htmlFor="nos-pay">{t('orders.form.payment_method', 'Payment')}{aiTag('payment')}</label>
                  <select id="nos-pay" className="nos-input" value={f.payment} onChange={e => set({ payment: e.target.value })}>
                    {SHEET_PAY_METHODS.map(k => <option key={k} value={k}>{t(`orders.payment.${k}`, PAY_WORDS[k] || k)}</option>)}
                  </select>
                </div>
                <div className="nos-field">
                  <label htmlFor="nos-cod">{mReceiver ? t('feePayer.cash_merchant', 'Cash for the merchant') : t('orders.sheet.cash', 'Cash to collect')}{aiTag('cod')}</label>
                  <input id="nos-cod" className="nos-input" inputMode="decimal" value={f.payment === 'cod' ? f.cod : ''} disabled={f.payment !== 'cod'}
                    onChange={e => set({ cod: e.target.value.replace(/[^\d.]/g, '') })} placeholder={cur} />
                </div>
                </>)}
              </div>
              {!person && (
                <div className="nos-field">
                  <label id="nos-mpayer">{t('senders.who_pays', 'Who pays the delivery fee?')}</label>
                  <div className="nos-chips" role="group" aria-labelledby="nos-mpayer">
                    <button type="button" className={!mReceiver ? 'on' : ''} aria-pressed={!mReceiver}
                      onClick={() => setMPayer({ id: payerKey, v: 'sender' })}>{t('feePayer.merchant', 'The merchant, from their cash')}</button>
                    <button type="button" className={mReceiver ? 'on' : ''} aria-pressed={mReceiver} disabled={stops.length > 0}
                      onClick={() => setMPayer({ id: payerKey, v: 'receiver' })}>{t('feePayer.customer', 'The customer, at the door')}</button>
                  </div>
                  <p className="nos-note">{stops.length > 0 ? t('feePayer.several_stops', 'Several drop offs: the merchant pays the fee.')
                    : mReceiver ? t('feePayer.customer_note', 'The driver collects the cash, the fee and its VAT together. The merchant gets their cash.')
                      : t('feePayer.merchant_note', 'The fee comes off the merchant’s cash when they are paid.')}</p>
                </div>
              )}
              {person && (
                <div className="nos-field">
                  <label id="nos-feepayer">{t('senders.who_pays', 'Who pays the delivery fee?')}</label>
                  <div className="nos-chips" role="group" aria-labelledby="nos-feepayer">
                    <button type="button" className={f.fee_payer === 'sender' ? 'on' : ''} aria-pressed={f.fee_payer === 'sender'} onClick={() => set({ fee_payer: 'sender' })}>{t('senders.pays_sender', 'The sender, now')}</button>
                    <button type="button" className={f.fee_payer === 'receiver' ? 'on' : ''} aria-pressed={f.fee_payer === 'receiver'} onClick={() => set({ fee_payer: 'receiver' })}>{t('senders.pays_receiver', 'The receiver, at the door')}</button>
                  </div>
                  <p className="nos-note">{f.fee_payer === 'sender'
                    ? t('senders.pays_sender_note', 'Take the fee from the sender now: it goes into Hub cash and the fee is paid.')
                    : t('senders.pays_receiver_note', 'The driver collects the fee at the door with the rest of the cash.')}
                    {num(f.item) > 0 ? ` ${t('senders.item_note', { name: f.s_name.trim() || t('senders.the_sender', 'the sender'), defaultValue: 'The item price is {{name}}’s: Cashflow keeps it for them.' })}` : ''}</p>
                </div>
              )}
              {/* Stop 1's packages (P9): parcel type, weight and description per row, then "Add a package" */}
              <PackageRows pkgs={f.pkgs} onChange={(list) => set({ pkgs: list })} cats={catList} catLabel={catLabel} canAdd={canAddPkg} />
            </section>

            <section className="nos-sec">
              <h3><Clock width={15} height={15} /> {t('orders.sheet.when', 'When')}</h3>
              <div className="nos-chips">
                <button type="button" className={f.when === 'now' ? 'on' : ''} onClick={() => set({ when: 'now', scheduled_at: '' })}>{t('orders.sheet.asap', 'As soon as possible')}</button>
                <button type="button" className={f.when === 'later' ? 'on' : ''} onClick={() => set({ when: 'later' })}>{t('orders.sheet.later', 'Choose a day and time')}</button>
              </div>
              {f.when === 'later' && (
                <input type="datetime-local" className="nos-input nos-when" value={f.scheduled_at} onChange={e => set({ scheduled_at: e.target.value })}
                  aria-label={t('orders.sheet.later', 'Choose a day and time')} />
              )}
            </section>

            <section className="nos-sec">
              <button type="button" className="nos-link" onClick={() => setShowMore(v => !v)} aria-expanded={showMore}>
                {showMore ? '−' : '+'} {t('orders.sheet.notes', 'Notes')}
              </button>
              {showMore && (<>
                <div className="nos-field">
                  <label htmlFor="nos-ins">{t('orders.sheet.driver_note', 'Note for the driver')}{aiTag('instructions')}</label>
                  <textarea id="nos-ins" className="nos-input nos-area" value={f.instructions} onChange={e => set({ instructions: e.target.value })} />
                </div>
                <div className="nos-field">
                  <label htmlFor="nos-notes">{t('orders.sheet.internal_note', 'Internal note (your team only)')}</label>
                  <textarea id="nos-notes" className="nos-input nos-area" value={f.notes} onChange={e => set({ notes: e.target.value })} />
                </div>
              </>)}
            </section>

            {/* Amber while stop 1's own fee is 0 (P15): the other stops' fees don't price this one */}
            <div className={`nos-fee ${!(num(f.fee) > 0) && !quoting ? 'is-unpriced' : ''}`}>
              <div>
                <div className="nos-fee-label">{t('orders.sheet.delivery_fee', 'Delivery fee')}</div>
                <div className="nos-note">{quoteLine}</div>
              </div>
              <div className="nos-fee-end">
                <input className="nos-input nos-fee-input" inputMode="decimal" value={f.fee} aria-label={t('orders.sheet.delivery_fee', 'Delivery fee')}
                  onChange={e => set({ fee: e.target.value.replace(/[^\d.]/g, ''), fee_manual: true })} placeholder="0" />
                <span className="nos-cur">{cur}</span>
                {f.fee_manual && quote?.fee != null && Number(quote.fee) !== num(f.fee) && (
                  <button type="button" className="nos-link" onClick={() => set({ fee: String(quote.fee), fee_manual: false })}>
                    {t('orders.fee_quote.use', { fee: money(quote.fee), defaultValue: 'Use {{fee}}' })}
                  </button>
                )}
              </div>
            </div>
            {extraList.length > 0 && (
              <div className="nos-extras">
                <div className="nos-extras-label">{t('extras.title', 'Extra charges')}</div>
                <div className="nos-chips" role="group" aria-label={t('extras.title', 'Extra charges')}>
                  {extraList.map(x => {
                    const on = f.extras.includes(x.id);
                    return (
                      <button key={x.id} type="button" className={on ? 'on' : ''} aria-pressed={on} title={x.description || undefined} onClick={() => toggleExtra(x.id)}>
                        {on && <Check width={13} height={13} aria-hidden="true" />} {x.name} <span className="nos-extra-amt"><bdi dir="ltr">+{fmtAmount(x.amount)}</bdi></span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {picked.map(x => (
              <div key={x.id} className="nos-total">
                <span>{x.name}</span><strong><bdi dir="ltr">+ {money(x.amount)}</bdi></strong>
              </div>
            ))}
            {stops.length > 0 && (
              <div className="nos-total">
                <span>{t('orders.sheet.stops_fees', { count: stops.length, defaultValue: 'Fees of the other {{count}} stops' })}</span>
                <strong>{money(stopFees)}</strong>
              </div>
            )}
            {/* The discount (P10), moved here from the parcel row: same input, same check */}
            <div className="nos-disc">
              <label htmlFor="nos-disc">{t('orders.sheet.discount', 'Discount')}</label>
              <input id="nos-disc" className="nos-input" inputMode="decimal" value={f.discount}
                onChange={e => set({ discount: e.target.value.replace(/[^\d.]/g, ''), discount_manual: true })} placeholder={cur} />
            </div>
            {/* Where a discount nobody typed came from (Shippers › Prices › Discount) */}
            {!f.discount_manual && quote?.discount && disc > 0 && (
              <p className="nos-disc-why">{quote.discount.type === 'percent'
                ? t('orders.sheet.discount_standing_pct', { name: client?.company_name || client?.full_name || '', pct: quote.discount.value, defaultValue: '{{name}}’s standing discount: {{pct}}% off' })
                : t('orders.sheet.discount_standing_amt', { name: client?.company_name || client?.full_name || '', amount: money(quote.discount.value), defaultValue: '{{name}}’s standing discount: {{amount}} off' })}</p>
            )}
            {/* One fee line (P14): after the discount, else with the extras, else every stop's fee added up */}
            {disc > 0 ? (
              <div className="nos-total is-fee">
                <span>{t('orders.drawer.fee_after_discount', { discount: money(disc), defaultValue: 'Fee after {{discount}} discount' })}</span>
                <strong>{money(Math.max(0, fee - disc))}</strong>
              </div>
            ) : picked.length > 0 || stops.length > 0 ? (
              <div className="nos-total is-fee">
                <span>{picked.length > 0 ? t('extras.fee_with', 'Fee with extra charges') : t('extras.fee', 'Fee')}</span>
                <strong>{money(fee)}</strong>
              </div>
            ) : null}
            {/* VAT (owner, Nov 13): its rate and amount, then the fee the invoice bills */}
            {vatRate > 0 ? (<>
              <div className="nos-total">
                <span>{t('orderDetail.fin.vat', 'VAT')} (<bdi dir="ltr">{vatRate}%</bdi>)</span>
                <strong><bdi dir="ltr">+ {money(vatAmt)}</bdi></strong>
              </div>
              <div className="nos-total is-fee">
                <span>{t('orders.sheet.fee_with_vat', 'Fee with VAT')}</span>
                <strong>{money(feeNet + vatAmt)}</strong>
              </div>
            </>) : quote?.vat?.exempt ? (
              <div className="nos-total"><span>{t('orders.sheet.vat_exempt', 'No VAT for this merchant (tax exempt)')}</span></div>
            ) : null}
            {person ? (<>
              {f.fee_payer === 'sender' && (
                <div className="nos-total">
                  <span>{t('senders.take_now', 'Take from the sender now')}</span>
                  <strong>{money(feeNet + vatAmt)}</strong>
                </div>
              )}
              <div className="nos-total">
                <span>{t('senders.at_door', 'Collected at the door')}</span>
                <strong>{money(num(f.item) + (f.fee_payer === 'receiver' ? feeNet + vatAmt : 0))}</strong>
              </div>
            </>) : (
            // What the driver collects (P14): its own line; the fee is billed apart
            <div className="nos-total">
              {collect > 0
                ? <><span>{mReceiver ? t('feePayer.collect_all', 'Cash to collect (with the fee and VAT)') : t('orders.sheet.cash', 'Cash to collect')}</span><strong>{money(collect)}</strong></>
                : <span>{t('ordersPage.no_cash', 'No cash to collect')}</span>}
            </div>
            )}
            {/* Order total (owner, Nov 13): the cash (a person's item price) plus the fee with its VAT, under a rule so it
                isn't read as what the driver collects */}
            <div className="nos-total is-grand">
              <span>{t('orders.sheet.order_total', 'Order total')}</span>
              <strong>{money((person ? num(f.item) : cod) + feeNet + vatAmt)}</strong>
            </div>
            </div>
            </div>
          </div>

          <footer className="nos-foot">
            <button type="button" className="nos-btn ghost" onClick={() => submit('another')} disabled={!!saving || quoting}>
              {saving === 'another' ? t('common.saving', 'Saving…') : t('orders.sheet.save_another', 'Save and add another')}
            </button>
            <div className="nos-foot-end">
              <button type="button" className="nos-btn" onClick={() => submit('create')} disabled={!!saving || quoting}>
                {saving === 'create' ? t('common.saving', 'Saving…') : t('orders.sheet.create', 'Create')}
              </button>
              <button type="button" className="nos-btn primary" onClick={() => submit('assign')} disabled={!!saving || quoting}>
                {saving === 'assign' ? t('common.saving', 'Saving…') : t('orders.sheet.create_assign', 'Create and assign')}
              </button>
            </div>
          </footer>
        </>)}
      </aside>
      {confirmDialog}
    </div>
  );
}
