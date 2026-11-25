/**
 * UploadOrdersWindow: Dispatch › Import (release 1.3, Figma "Simplify · Setup and orders" I1 to I4, decision D24).
 * Open orders: 1 upload a file or paste rows, 2 match the columns (remembered for files with the same columns),
 * 3 check and fix: addresses are found on the map first, then the server checks every row like a typed order
 * (POST /imports/orders: phone with the company calling code, merchant, zone from the pin or the area, price,
 * already uploaded by reference or by phone and address today), 4 done: the new orders go to Dispatch, where the
 * bar assigns, prints labels and messages them. Rows are created through POST /orders (import: true) and the
 * upload is kept in the history (POST /imports/runs). Merchants, drivers, past orders and opening balances use
 * the existing ImportWizard.
 * Several packages per order (release 1.5d, ALIGN.md step 3, the Bulk import page retired): rows sharing a reference
 * number are one order when the file repeats references (an option in step 2). A package row may leave out the
 * customer and address; each address is a stop, priced once with its packages (the server check). The order is
 * created with its packages inline. A Barcode column links a printed label (Settings › Printed barcodes) to the order.
 *
 * Props: open, initialTab ('orders' | 'merchants' | 'drivers' | 'history' | 'balances'), onClose(),
 * onDone(orders[]) (Dispatch selects them), isAdmin.
 */
import { useState, useEffect, useContext, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, Check, Upload, WarningTriangle } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { readSheetFile, parseCSV, matchColumns, downloadCSV, SheetError } from '../../lib/sheets';
import { FILE_ERRORS } from './importKinds';
import ImportWizard from './ImportWizard';
import ClientSearchSelect from '../ClientSearchSelect';
import { geocodeAddress } from '../orders/AddressSearch';
import { getPhoneCodeForCountry } from '../PhoneInput';
import { fmtCurrency } from '../../utils/currency';
import useModalA11y from '../../hooks/useModalA11y';
import '../orders/NewOrderSheet.css';
import AiColumnMatch, { AiTag } from '../ai/AiColumnMatch';
import './UploadOrdersWindow.css';

const PHONE = ['phone', 'mobile', 'phone number', 'mobile number', 'customer phone', 'customer mobile', 'consignee phone', 'receiver phone', 'contact number', 'tel', 'whatsapp',
  'الهاتف', 'الجوال', 'رقم الهاتف', 'رقم الجوال', 'موبايل', 'رقم الهاتف المحمول', 'رقم الهاتف المحمول للعميل', 'هاتف المستلم', 'هاتف الزبون'];
/** The open order columns (the server reads the same keys, lib/imports.js checkOpenOrders) */
export const ORDER_FIELDS = [
  { key: 'reference', label: 'Reference number', aliases: ['reference', 'ref', 'reference id', 'reference number', 'order number', 'order no', 'order id', 'awb', 'waybill', 'tracking number', 'الرقم المرجعي', 'رقم المرجع', 'رقم الطلب', 'المرجع'] },
  { key: 'barcode', label: 'Printed barcode', aliases: ['barcode', 'bar code', 'barcode number', 'printed barcode', 'pre printed barcode', 'pre-printed barcode', 'label barcode', 'label code', 'الباركود', 'باركود', 'رقم الباركود', 'الملصق'] },
  { key: 'recipient_phone', label: 'Customer phone', required: true, aliases: PHONE },
  { key: 'recipient_name', label: 'Customer name', required: true, aliases: ['name', 'customer', 'customer name', 'consignee', 'receiver', 'recipient', 'recipient name', 'الزبون', 'اسم الزبون', 'المستلم', 'اسم المستلم', 'الاسم'] },
  { key: 'recipient_address', label: 'Address', required: true, aliases: ['address', 'delivery address', 'customer address', 'consignee address', 'العنوان', 'عنوان المستلم', 'عنوان الزبون'] },
  { key: 'recipient_area', label: 'Area', aliases: ['area', 'district', 'sub area', 'neighbourhood', 'neighborhood', 'المنطقة', 'المنطقة الفرعية', 'الحي'] },
  { key: 'recipient_emirate', label: 'City or region', aliases: ['city', 'emirate', 'region', 'state', 'المدينة', 'الإمارة', 'الامارة'] },
  { key: 'recipient_phone_alt', label: 'Second phone', aliases: ['phone 2', 'second phone', 'other phone', 'alternate phone', 'alt phone', 'رقم هاتف اخر', 'رقم هاتف آخر', 'هاتف اخر'] },
  { key: 'merchant', label: 'Shipper', aliases: ['merchant', 'merchant name', 'shipper', 'shipper name', 'الشاحن', 'client', 'client name', 'shop', 'store', 'seller', 'vendor', 'sender', 'التاجر', 'العميل', 'المتجر', 'المرسل'] },
  { key: 'pickup', label: 'Pickup place', exact: true, aliases: ['pickup place', 'pickup warehouse', 'from warehouse', 'warehouse', 'مكان الاستلام'] },
  { key: 'zone', label: 'Zone', aliases: ['zone', 'zone name', 'delivery zone'] },
  { key: 'cod_amount', label: 'Cash to collect', aliases: ['cod', 'cod amount', 'cash on delivery', 'collect amount', 'amount to collect', 'amount', 'مبلغ التحصيل', 'التحصيل', 'قيمة التحصيل', 'المبلغ'] },
  { key: 'delivery_fee', label: 'Delivery fee', aliases: ['fee', 'delivery fee', 'delivery charge', 'shipping fee', 'سعر التوصيل', 'رسوم التوصيل', 'التوصيل'] },
  { key: 'payment_method', label: 'Payment', aliases: ['payment', 'payment type', 'payment method', 'الدفع', 'طريقة الدفع'] },
  { key: 'order_type', label: 'Order type', aliases: ['type', 'order type', 'service', 'service type', 'نوع الطلب'] },
  { key: 'category', label: 'Parcel type', aliases: ['parcel type', 'category', 'نوع الطرد'] },
  { key: 'weight_kg', label: 'Weight (kg)', aliases: ['weight', 'kg', 'الوزن'] },
  { key: 'description', label: 'Contents', aliases: ['description', 'contents', 'items', 'goods', 'المحتوى', 'الوصف'] },
  { key: 'special_instructions', label: 'Note for the driver', aliases: ['instructions', 'special instructions', 'delivery note', 'driver note', 'تعليمات'] },
  { key: 'notes', label: 'Internal note', aliases: ['note', 'notes', 'remarks', 'comments', 'ملاحظات', 'مذكرة'] },
  { key: 'latitude', label: 'Latitude', exact: true, aliases: ['lat', 'latitude'] },
  { key: 'longitude', label: 'Longitude', exact: true, aliases: ['lng', 'lon', 'long', 'longitude'] },
];
const MAX_ROWS = 5000;
const MAP_KEY = 'traseallo.uploadOrders.columns';
const headerKey = (headers) => headers.map(h => String(h).toLowerCase().trim()).sort().join('|');
const readMemory = () => { try { return JSON.parse(localStorage.getItem(MAP_KEY) || '{}'); } catch { return {}; } };
// A reference as the server groups rows by it (lib/imports.js checkOpenOrders: trimmed, 100 characters, any case)
const refKey = (v) => String(v ?? '').trim().slice(0, 100).toLowerCase();
const round2 = (v) => Math.round(v * 100) / 100;
const ADMIN_TABS = ['history', 'balances'];

export default function UploadOrdersWindow({ open, initialTab = 'orders', onClose, onDone, isAdmin = false }) {
  const { t } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const cur = tenant?.currency || 'AED';
  const money = (v) => fmtCurrency(v, cur);
  const code = getPhoneCodeForCountry(tenant?.country);
  const startTab = !isAdmin && ADMIN_TABS.includes(initialTab) ? 'orders' : initialTab || 'orders';
  const [tab, setTab] = useState(startTab);
  const [group, setGroup] = useState(true);        // rows sharing a reference are one order (when the file repeats them)
  const [step, setStep] = useState(1);
  const [runs, setRuns] = useState([]);
  const [file, setFile] = useState(null);          // { name, headers, rows }
  const [fileError, setFileError] = useState('');
  const [pasting, setPasting] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [map, setMap] = useState({});              // field key → header
  const [aiKeys, setAiKeys] = useState(() => new Set()); // fields Traseallo AI matched (AI-4), for their tag
  const [remember, setRemember] = useState(true);
  const [merchantId, setMerchantId] = useState('');
  const [merchant, setMerchant] = useState(null);
  const [checked, setChecked] = useState(null);     // { results: [...], summary }
  const [progress, setProgress] = useState(null);   // { label, done, total }
  const [onlyProblems, setOnlyProblems] = useState(true);
  const [accepted, setAccepted] = useState({});     // row → true (asks answered)
  const [edits, setEdits] = useState({});           // row → { field: value } typed fixes
  const [created, setCreated] = useState([]);       // orders
  const [failed, setFailed] = useState([]);         // { row, error }
  const [error, setError] = useState('');
  const stopGeo = useRef(false);
  const winRef = useModalA11y(open, () => !progress && onClose?.(), { closeOnEsc: !progress });

  const loadRuns = () => api.get('/imports/runs?limit=30').then(r => { if (r?.success) setRuns(r.data || []); }).catch(() => {});
  useEffect(() => { if (open) { loadRuns(); setTab(startTab); } }, [open, startTab]);
  const reset = () => { setStep(1); setFile(null); setFileError(''); setMap({}); setAiKeys(new Set()); setGroup(true); setChecked(null); setAccepted({}); setEdits({}); setCreated([]); setFailed([]); setError(''); setPasting(false); setPasteText(''); };
  useEffect(() => { if (!open) reset(); }, [open]);

  const fields = ORDER_FIELDS;
  const label = (f) => t(`imports.orders.f.${f.key}`, f.label);

  const takeTable = (name, table) => {
    if (!table.headers.length || !table.rows.length) { setFileError(t('imports.file_errors.EMPTY', FILE_ERRORS.EMPTY)); return; }
    if (table.rows.length > MAX_ROWS) { setFileError(t('imports.orders.too_many', { max: MAX_ROWS.toLocaleString(), defaultValue: 'At most {{max}} rows in one upload. Split the file.' })); return; }
    const remembered = readMemory()[headerKey(table.headers)];
    const auto = matchColumns(table.headers, fields);
    setMap(remembered && Object.values(remembered).every(h => table.headers.includes(h)) ? remembered : auto);
    setFile({ name, ...table }); setFileError(''); setStep(2); setAiKeys(new Set());
  };
  const pickFile = async (f) => {
    if (!f) return;
    try { takeTable(f.name, await readSheetFile(f)); }
    catch (e) { setFileError(e instanceof SheetError ? t(`imports.file_errors.${e.code}`, FILE_ERRORS[e.code] || FILE_ERRORS.READ_FAILED) : FILE_ERRORS.READ_FAILED); }
  };
  const takePaste = () => takeTable(t('imports.orders.pasted', 'Pasted rows'), parseCSV(pasteText));

  const template = () => {
    const keys = ['reference', 'recipient_phone', 'recipient_name', 'recipient_address', 'recipient_area', 'merchant', 'cod_amount', 'payment_method', 'notes'];
    const local = code === '+966' ? '0551234567' : code === '+971' ? '0501234567' : '';
    downloadCSV('traseallo-orders-template.csv', [
      keys.map(k => fields.find(f => f.key === k).label),
      keys.map(k => fields.find(f => f.key === k).aliases.find(a => /[؀-ۿ]/.test(a)) || ''),
      ['A1001', local || `${code}501234567`, 'Sara Ahmed', 'Marina Gate 2, Tower 1', 'Dubai Marina', 'Blue Shop', '180', 'cod', 'Call before'],
    ]);
  };

  const rowsFor = (list, extra = {}) => list.map(r => {
    const out = { _row: r.__idx + 2 };
    for (const [k, h] of Object.entries(map)) if (h) out[k] = r[h] ?? '';
    return { ...out, ...(edits[out._row] || {}), ...(extra[out._row] || {}) };
  });

  // Rows sharing a reference number (typed fixes count): with grouping on, each such set is one order whose first
  // row is the order's own. `repeats` is how many references the file repeats (the step 2 option shows then).
  const orders = useMemo(() => {
    const byRef = new Map(), of = new Map(), list = new Map();
    if (file && map.reference) {
      for (const r of file.rows) {
        const row = r.__idx + 2;
        const k = refKey(edits[row]?.reference ?? r[map.reference]);
        if (k) byRef.set(k, [...(byRef.get(k) || []), row]);
      }
    }
    const sets = [...byRef.values()].filter(l => l.length > 1);
    if (group) for (const l of sets) { list.set(l[0], l); l.forEach(n => of.set(n, l[0])); }
    return { repeats: sets.length, of, list };
  }, [file, map, edits, group]);
  const grouping = group && orders.repeats > 0;
  const rowsOfOrder = (row) => orders.list.get(orders.of.get(row)) || [row];

  // Step 3: find the addresses on the map (rows without a pin, each address once), then the server check
  const runCheck = async (only = null, extra = {}) => {
    setError('');
    const base = rowsFor(file.rows, extra).filter(r => !only || only.includes(r._row));
    const need = base.filter(r => !(parseFloat(r.latitude) && parseFloat(r.longitude)) && String(r.recipient_address || '').trim());
    const looked = new Map(); // address → the map search's promise (a grouped order repeats its address)
    stopGeo.current = false;
    if (!only) setStep(3);
    for (let i = 0; i < need.length && !stopGeo.current; i += 4) {
      setProgress({ label: 'map', done: i, total: need.length });
      await Promise.all(need.slice(i, i + 4).map(async (r) => {
        const q = [r.recipient_address, r.recipient_area, r.recipient_emirate].filter(Boolean).join(', ');
        if (!looked.has(q)) looked.set(q, geocodeAddress(q, tenant || {}).catch(() => null));
        const hit = await looked.get(q);
        if (hit) { r.latitude = hit.lat; r.longitude = hit.lng; r._found = true; }
      }));
    }
    setProgress({ label: 'check', done: 0, total: base.length });
    try {
      const options = { ...(merchantId ? { merchant_id: Number(merchantId) } : {}), ...(grouping ? { group: true } : {}) };
      const res = await api.post('/imports/orders', { rows: base, options, dry_run: true });
      if (!res?.success) { setError(res?.message || t('imports.orders.check_failed', 'The check did not finish. Try again.')); return; }
      const byRow = new Map(base.map(r => [r._row, r]));
      const results = res.data.results.map(x => ({ ...x, input: byRow.get(x.row) }));
      setChecked(prev => (only && prev ? { ...prev, results: prev.results.map(p => results.find(n => n.row === p.row) || p) } : { results, summary: res.data.summary }));
      if (remember && !only) { const m = readMemory(); m[headerKey(file.headers)] = map; try { localStorage.setItem(MAP_KEY, JSON.stringify(m)); } catch { /* private window */ } }
    } catch { setError(t('imports.orders.check_failed', 'The check did not finish. Try again.')); }
    finally { setProgress(null); }
  };

  // A row is ready when it may be created and its asks are answered; an order when all its rows are. A ready row
  // of an order that still has a problem row waits for it.
  const groups = useMemo(() => {
    const res = checked?.results || [];
    const okRow = (r) => r.action === 'create' && (!r.asks?.length || accepted[r.row]);
    const keyOf = (r) => r.data?.group ?? orders.of.get(r.row) ?? r.row;
    const members = new Map();
    for (const r of res) { const k = keyOf(r); members.set(k, [...(members.get(k) || []), r]); }
    const okOrder = (k) => members.get(k).every(okRow);
    return {
      ready: res.filter(r => okRow(r) && okOrder(keyOf(r))),
      waiting: res.filter(r => okRow(r) && !okOrder(keyOf(r))),
      readyOrders: [...members.entries()].filter(([k]) => okOrder(k)).map(([, list]) => list),
      ask: res.filter(r => r.action === 'create' && r.asks?.length && !accepted[r.row]),
      fix: res.filter(r => r.action === 'error'), skip: res.filter(r => r.action === 'skip'),
      members, keyOf, okRow,
    };
  }, [checked, accepted, orders]);

  // POST /orders for one order: a row, or a grouped order's rows as its packages (each stop's fee as checked; the
  // order adds up the cash, weight and fees). Its printed barcode is the first one its rows carry.
  const bodyFor = (list) => {
    const [h] = list;
    const d = h.data || {}, x = h.input || {};
    const many = list.length > 1;
    const sum = (k) => round2(list.reduce((a, r) => a + (parseFloat(r.data?.[k]) || 0), 0));
    const text = (v) => String(v ?? '').trim() || undefined;
    const body = {
      import: true, notify_customer: false, reference_id: d.reference || undefined,
      client_id: d.client_id || undefined, pickup_warehouse_id: d.pickup_warehouse_id || undefined,
      recipient_name: d.recipient_name || String(x.recipient_name || '').trim(), recipient_phone: d.recipient_phone,
      recipient_phone_alt: d.recipient_phone_alt || undefined,
      recipient_address: d.recipient_address || String(x.recipient_address || '').trim(),
      recipient_area: d.recipient_area || x.recipient_area || undefined, recipient_emirate: d.recipient_emirate || x.recipient_emirate || undefined,
      recipient_lat: d.lat ?? undefined, recipient_lng: d.lng ?? undefined, zone_id: d.zone_id || undefined,
      order_type: d.order_type, payment_method: d.payment_method, category: d.category,
      cod_amount: many ? sum('cod_amount') : d.cod_amount || 0,
      weight_kg: (many ? sum('weight_kg') : d.weight_kg) || undefined,
      delivery_fee: !many && d.fee != null ? d.fee : undefined,
      pregenerated_token: list.find(r => r.data?.barcode)?.data.barcode || undefined,
      description: text(x.description), special_instructions: text(x.special_instructions), notes: text(x.notes),
      packages: many ? list.map(r => {
        const p = r.data || {}, y = r.input || {};
        const pkg = {
          recipient_name: p.recipient_name, recipient_phone: p.recipient_phone, recipient_address: p.recipient_address,
          recipient_area: p.recipient_area || undefined, recipient_emirate: p.recipient_emirate || undefined,
          recipient_lat: p.lat ?? undefined, recipient_lng: p.lng ?? undefined, zone_id: p.zone_id || undefined, stop_seq: p.stop || undefined,
          order_type: p.order_type, payment_method: p.payment_method, category: p.category,
          cod_amount: p.cod_amount || 0, weight_kg: p.weight_kg || undefined, delivery_fee: p.fee ?? undefined,
          description: text(y.description), special_instructions: text(y.special_instructions), notes: text(y.notes),
        };
        Object.keys(pkg).forEach(k => pkg[k] === undefined && delete pkg[k]);
        return pkg;
      }) : undefined,
    };
    Object.keys(body).forEach(k => body[k] === undefined && delete body[k]);
    return body;
  };

  const createAll = async () => {
    const list = groups.readyOrders;
    if (!list.length) return;
    if (checked?.summary?.plan_left != null && list.length > checked.summary.plan_left) {
      setError(t('imports.orders.plan_left', { count: checked.summary.plan_left, defaultValue: 'Your plan allows {{count}} more orders this month. Upgrade in Settings › Subscription, or remove rows.' }));
      return;
    }
    setError('');
    const made = [], bad = [];
    for (let i = 0; i < list.length; i += 4) {
      setProgress({ label: 'create', done: i, total: list.length });
      await Promise.all(list.slice(i, i + 4).map(async (rows) => {
        const row = rows[0].row;
        try {
          const res = await api.post('/orders', bodyFor(rows));
          if (res?.success) made.push(res.data); else bad.push({ row, error: res?.message || 'Not created' });
        } catch { bad.push({ row, error: t('orders.toast.network_error', 'Network error. Please try again.') }); }
      }));
    }
    setProgress(null);
    setCreated(made); setFailed(bad); setStep(4);
    api.post('/imports/runs', { kind: 'orders', file_name: file?.name, total: checked.results.length, created: made.length,
      skipped: groups.skip.length, failed: bad.length + groups.fix.length + groups.ask.length + groups.waiting.length }).then(loadRuns).catch(() => {});
  };

  const problemsCSV = () => {
    const rows = [...groups.fix, ...groups.ask, ...groups.waiting, ...groups.skip].sort((a, b) => a.row - b.row);
    downloadCSV(`${(file?.name || 'upload').replace(/\.[^.]+$/, '')}-problems.csv`, [
      [t('imports.orders.row', 'Row'), ...fields.filter(f => map[f.key]).map(label), t('imports.orders.problem', 'Problem')],
      ...rows.map(r => [r.row, ...fields.filter(f => map[f.key]).map(f => r.input?.[f.key] ?? ''), problemText(r)]),
    ]);
  };

  const askText = (a) => ({
    MERCHANT_SUGGEST: t('imports.orders.ask.MERCHANT_SUGGEST', { name: a.params?.name, defaultValue: 'Did you mean {{name}}?' }),
    NO_PIN: t('imports.orders.ask.NO_PIN', 'Address not found on the map'),
    OUTSIDE_AREAS: t('imports.orders.ask.OUTSIDE_AREAS', 'Outside your delivery areas'),
    UNPRICED: t('imports.orders.ask.UNPRICED', 'No price matches: fee 0'),
  }[a.code] || a.code);
  const problemText = (r) => {
    if (r.action === 'create' && groups.okRow(r)) {
      const stuck = (groups.members.get(groups.keyOf(r)) || []).find(x => !groups.okRow(x));
      return stuck ? t('imports.orders.waits', { row: stuck.row, defaultValue: 'Waits for row {{row}} of its order' }) : '';
    }
    if (r.action === 'create') return (r.asks || []).map(askText).join(' · ');
    if (r.code === 'BARCODE_UNKNOWN') return t('orders.sheet.barcode_unknown', 'This barcode was not found among your printed labels.');
    if (r.code === 'BARCODE_USED') return t('orders.sheet.barcode_used', { order: r.params?.order || '', defaultValue: 'This barcode is already on order {{order}}.' });
    if (r.code === 'BARCODE_EXPIRED') return t('orders.sheet.barcode_expired', 'This barcode has expired.');
    if (r.code === 'BARCODE_TWICE') return t('imports.orders.barcode_twice', { row: r.params?.row, defaultValue: 'This barcode is on row {{row}} too' });
    if (r.code === 'BARCODE_GROUP') return t('imports.orders.barcode_group', { value: r.params?.other, row: r.params?.row, defaultValue: 'Its order already has barcode {{value}} (row {{row}})' });
    if (r.code === 'GROUP_DIFFERENT') return r.params?.field === 'pickup'
      ? t('imports.orders.group_pickup', { row: r.params?.row, defaultValue: 'Its order (row {{row}}) has another pickup place' })
      : t('imports.orders.group_merchant', { row: r.params?.row, defaultValue: 'Its order (row {{row}}) has another merchant' });
    if (r.code === 'MULTI_STOP_PLAN') return t('imports.orders.multi_stop_plan', 'Your plan delivers each order to one address: give this row its own reference number, or upgrade in Settings › Subscription');
    if (r.code === 'TOO_MANY_STOPS') return t('imports.orders.too_many_stops', { max: r.params?.max, defaultValue: 'Your plan allows {{max}} stops in one order' });
    if (r.code === 'ALREADY_UPLOADED') return t('imports.orders.already', { order: r.params?.order, defaultValue: 'Already uploaded as {{order}}' });
    if (r.code === 'DUPLICATE_IN_FILE') return t('imports.orders.dup_file', { row: r.params?.row, defaultValue: 'The same as row {{row}}' });
    if (r.code === 'MISSING') return t('imports.orders.missing', { field: label(fields.find(f => f.key === r.params?.field) || { key: r.params?.field, label: r.params?.field }), defaultValue: '{{field}} is missing' });
    if (r.code === 'BAD_PHONE') return t('imports.orders.bad_phone', 'Check this phone number');
    if (r.code === 'BAD_NUMBER') return t('imports.orders.bad_number', { field: label(fields.find(f => f.key === r.params?.field) || { key: r.params?.field, label: r.params?.field }), defaultValue: '{{field}} is not a number' });
    if (r.code === 'MERCHANT_NOT_FOUND') return t('imports.orders.no_merchant', { value: r.params?.value, defaultValue: 'No merchant “{{value}}”' });
    if (r.code === 'AMBIGUOUS') return t('imports.orders.ambiguous', { value: r.params?.value, defaultValue: 'More than one merchant is called “{{value}}”' });
    if (r.code === 'ZONE_NOT_FOUND') return t('imports.orders.no_zone', { value: r.params?.value, defaultValue: 'No zone “{{value}}”' });
    if (r.code === 'PICKUP_NOT_FOUND') return t('imports.orders.no_pickup', { value: r.params?.value, defaultValue: 'No pickup place “{{value}}”' });
    if (r.code === 'PICKUP_WITH_MERCHANT') return t('imports.orders.pickup_with_merchant', 'A pickup place is for orders your company sends: leave the merchant or the place empty');
    return r.message || r.code;
  };

  // A typed fix: the row is checked again on its own
  const fixField = (r) => (r.code === 'BAD_PHONE' ? r.params?.field || 'recipient_phone' : r.code === 'MISSING' ? r.params?.field
    : r.code === 'BAD_NUMBER' ? r.params?.field : ['MERCHANT_NOT_FOUND', 'AMBIGUOUS'].includes(r.code) ? 'merchant'
    : r.code === 'ZONE_NOT_FOUND' ? 'zone' : ['PICKUP_NOT_FOUND', 'PICKUP_WITH_MERCHANT'].includes(r.code) ? 'pickup'
    : r.code?.startsWith('BARCODE_') ? 'barcode' : ['MULTI_STOP_PLAN', 'TOO_MANY_STOPS'].includes(r.code) ? 'reference'
    : r.code === 'GROUP_DIFFERENT' ? 'same' : null);
  const setEdit = (row, field, value) => setEdits(e => ({ ...e, [row]: { ...(e[row] || {}), [field]: value } }));
  // A typed fix: the row is checked again with the rest of its order (a package row needs its order's first row)
  const recheck = (row, extra) => runCheck(rowsOfOrder(row), extra ? { [row]: extra } : {});

  if (!open) return null;
  const steps = [t('imports.orders.s1', 'Upload'), t('imports.orders.s2', 'Match columns'), t('imports.orders.s3', 'Check and fix'), t('imports.orders.s4', 'Done')];
  const TABS = [
    { key: 'orders', label: t('imports.tabs.orders', 'Open orders') },
    { key: 'merchants', label: t('imports.tabs.merchants', 'Merchants') },
    { key: 'drivers', label: t('imports.tabs.drivers', 'Drivers') },
    ...(isAdmin ? [{ key: 'history', label: t('imports.tabs.history', 'Past orders') }, { key: 'balances', label: t('imports.tabs.balances', 'Opening balances') }] : []),
  ];
  const orderRuns = runs.filter(r => r.kind === 'orders').slice(0, 3);
  const readyRows = new Set(groups.ready.map(r => r.row));
  const shown = (checked?.results || []).filter(r => !onlyProblems || !readyRows.has(r.row));
  const grouped = [...groups.members.values()].some(l => l.length > 1);
  // "Order with 3 packages", "Package 2 of 3, order of row 5" and its stop, under a grouped row's customer
  const packageLine = (r) => {
    const list = groups.members.get(groups.keyOf(r)) || [];
    if (list.length < 2) return null;
    const n = list.indexOf(r) + 1;
    const stops = new Set(list.map(x => x.data?.stop).filter(Boolean)).size;
    const line = n === 1 ? t('imports.orders.pkg_first', { n: list.length, defaultValue: 'Order with {{n}} packages' })
      : t('imports.orders.pkg_n', { n, all: list.length, row: list[0].row, defaultValue: 'Package {{n}} of {{all}}, order of row {{row}}' });
    return stops > 1 && r.data?.stop ? `${line} · ${t('orders.sheet.stop_n', { n: r.data.stop, defaultValue: 'Stop {{n}}' })}` : line;
  };
  const cash = groups.ready.reduce((a, r) => a + (r.data?.cod_amount || 0), 0);
  const fees = groups.ready.reduce((a, r) => a + (r.data?.fee || 0), 0);
  const onMap = (checked?.results || []).filter(r => r.data?.lat != null).length;

  return (
    <div className="uow-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !progress) onClose?.(); }}>
      <div ref={winRef} className="uow" role="dialog" aria-modal="true" aria-labelledby="uow-title">
        <header className="uow-head">
          <div>
            <h2 id="uow-title">{t('imports.orders.title', 'Upload orders')}</h2>
            <p>{t('imports.orders.sub', 'Open orders go to Dispatch, priced and ready to assign')}</p>
          </div>
          {tab === 'orders' && (
            <ol className="uow-steps">
              {steps.map((s, i) => (
                <li key={s} className={step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}>
                  <span>{step > i + 1 ? <Check width={12} height={12} /> : i + 1}</span>{s}
                </li>
              ))}
            </ol>
          )}
          <button type="button" className="nos-x uow-x" onClick={() => !progress && onClose?.()} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </header>

        {step === 1 && (
          <nav className="uow-tabs" role="tablist">
            {TABS.map(x => <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} className={tab === x.key ? 'on' : ''} onClick={() => setTab(x.key)}>{x.label}</button>)}
          </nav>
        )}

        <div className="uow-body">
          {tab !== 'orders' ? (
            <ImportWizard kind={tab} runs={runs} onImported={loadRuns} />
          ) : step === 1 ? (
            <div className="uow-up">
              <div className="uow-drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); pickFile(e.dataTransfer.files?.[0]); }}>
                {pasting ? (<>
                  <textarea className="uow-paste" value={pasteText} onChange={e => setPasteText(e.target.value)} autoFocus
                    placeholder={t('imports.orders.paste_hint', 'Copy the rows in Excel with their column names, then paste them here')} />
                  <div className="uow-row">
                    <button type="button" className="nos-btn" onClick={() => setPasting(false)}>{t('common.cancel', 'Cancel')}</button>
                    <button type="button" className="nos-btn primary" onClick={takePaste} disabled={!pasteText.trim()}>{t('common.continue', 'Continue')}</button>
                  </div>
                </>) : (<>
                  <Upload width={30} height={30} />
                  <h3>{t('imports.orders.drop', 'Drop your Excel or CSV file here')}</h3>
                  <p>{t('imports.orders.drop_sub', { max: MAX_ROWS.toLocaleString(), defaultValue: 'Any column names, any order, Arabic or English headers. Up to {{max}} rows. Nothing is created until you check it.' })}</p>
                  <div className="uow-row">
                    <label className="nos-btn primary uow-file">
                      {t('imports.orders.choose', 'Choose a file')}
                      <input type="file" accept=".csv,.xlsx,.xlsm,.txt,.tsv" onChange={e => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
                    </label>
                    <button type="button" className="nos-btn" onClick={() => setPasting(true)}>{t('imports.orders.paste', 'Paste from Excel')}</button>
                  </div>
                </>)}
                {fileError && <div className="nos-error" role="alert"><WarningTriangle width={16} height={16} /> {fileError}</div>}
              </div>
              <aside className="uow-side">
                <div className="uow-card">
                  <b>{t('imports.orders.template', 'Start from our template')}</b>
                  <p>{t('imports.orders.template_sub', 'Column names in English and Arabic, one sample row.')}</p>
                  <button type="button" className="nos-btn" onClick={template}>{t('imports.orders.template_btn', 'Download the template')}</button>
                </div>
                <div className="uow-card">
                  <b>{t('imports.orders.pkgs_title', 'Several packages per order?')}</b>
                  <p>{t('imports.orders.pkgs_sub', 'One row per package, with the same reference number for the packages of one order. Customer and address can stay empty after the first row.')}</p>
                  <p>{t('imports.orders.labels_sub', 'Printed barcode labels: add a Barcode column, one label per order.')}</p>
                </div>
                <div className="uow-card">
                  <b>{t('imports.orders.recent', 'Recent uploads')}</b>
                  {orderRuns.length ? orderRuns.map(r => (
                    <div key={r.id} className="uow-run">
                      <span>{r.file_name || t('imports.orders.pasted', 'Pasted rows')}</span>
                      <small>{t('imports.orders.run_line', { count: r.created, by: r.created_by_name || '', defaultValue: '{{count}} created · {{by}}' })}</small>
                    </div>
                  )) : <p>{t('imports.orders.no_recent', 'No uploads yet')}</p>}
                </div>
              </aside>
            </div>
          ) : step === 2 ? (
            <div>
              <div className="uow-file-line">
                <b>{file.name}</b> <span>{t('imports.orders.file_line', { rows: file.rows.length, cols: file.headers.length, defaultValue: '{{rows}} rows · {{cols}} columns' })}</span>
                <span className="nos-chip ok">{t('imports.orders.matched', { count: Object.values(map).filter(Boolean).length, all: file.headers.length, defaultValue: '{{count}} of {{all}} matched by themselves' })}</span>
              </div>
              <AiColumnMatch headers={file.headers} rows={file.rows} fields={fields.map(f => ({ key: f.key, label: f.label, required: f.required }))}
                mapping={map} onApply={(next, keys) => { setMap(next); setAiKeys(keys); }} />
              <table className="uow-table">
                <thead><tr><th>{t('imports.orders.your_col', 'Your column')}</th><th>{t('imports.orders.first_rows', 'First rows')}</th><th>{t('imports.orders.goes_to', 'Goes to')}</th><th /></tr></thead>
                <tbody>
                  {file.headers.map(h => {
                    const key = Object.keys(map).find(k => map[k] === h) || '';
                    return (
                      <tr key={h}>
                        <td><b>{h}</b></td>
                        <td className="uow-muted">{file.rows.slice(0, 2).map(r => r[h]).filter(Boolean).join(' · ')}</td>
                        <td>
                          <select className="nos-input" value={key} onChange={e => { setAiKeys(s => { const n = new Set(s); n.delete(key); n.delete(e.target.value); return n; }); setMap(m => {
                            const next = Object.fromEntries(Object.entries(m).filter(([k, v]) => v !== h && k !== e.target.value));
                            if (e.target.value) next[e.target.value] = h;
                            return next;
                          }); }}>
                            <option value="">{t('imports.orders.leave_out', 'Leave out')}</option>
                            {fields.map(f => <option key={f.key} value={f.key}>{label(f)}{f.required ? ' *' : ''}</option>)}
                          </select>
                        </td>
                        <td>{key ? <span className="nos-chip ok">{t('imports.orders.chip_matched', 'Matched')}</span> : <span className="nos-chip muted">{t('imports.orders.chip_out', 'Not used')}</span>}
                          {key && aiKeys.has(key) && <AiTag title={t('aiImport.tag_title', 'Matched by Traseallo AI')} />}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {fields.filter(f => f.required && !map[f.key]).length > 0 && (
                <div className="nos-error" role="alert"><WarningTriangle width={16} height={16} /> {t('imports.orders.need_cols', { list: fields.filter(f => f.required && !map[f.key]).map(label).join(', '), defaultValue: 'Choose a column for: {{list}}' })}</div>
              )}
              {orders.repeats > 0 && (
                <label className="uow-group">
                  <input type="checkbox" checked={group} onChange={e => setGroup(e.target.checked)} />
                  <span>
                    <b>{t('imports.orders.group_title', 'Rows with the same reference number are one order')}</b>
                    <small>{t('imports.orders.group_sub', { n: orders.repeats, defaultValue: 'Some reference numbers repeat in this file ({{n}}). Each of their rows becomes a package of that order. Turn this off if the repeats are copies.' })}</small>
                  </span>
                </label>
              )}
              {!map.merchant && (
                <div className="uow-merchant">
                  <span>{t('imports.orders.merchant_all', 'Merchant for every row (leave empty for your own orders)')}</span>
                  <ClientSearchSelect value={merchantId} selected={merchant} onChange={(id, c) => { setMerchantId(id); setMerchant(c || null); }}
                    emptyLabel={t('orders.sheet.our_company', 'Our company (no merchant)')} ariaLabel={t('orders.sheet.merchant', 'Merchant')} />
                </div>
              )}
              <label className="mo-toggle uow-remember"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} /> {t('imports.orders.remember', 'Remember this matching for files with these columns')}</label>
            </div>
          ) : step === 3 ? (
            <div className="uow-check">
              {progress ? (
                <div className="uow-progress" role="status">
                  <b>{progress.label === 'map' ? t('imports.orders.finding', { done: progress.done, total: progress.total, defaultValue: 'Finding addresses on the map: {{done}} of {{total}}' })
                    : progress.label === 'create' ? t('imports.orders.creating', { done: progress.done, total: progress.total, defaultValue: 'Creating orders: {{done}} of {{total}}' })
                    : t('imports.orders.checking', { total: progress.total, defaultValue: 'Checking {{total}} rows like typed orders…' })}</b>
                  <div className="uow-bar"><i style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 100}%` }} /></div>
                  {progress.label === 'map' && <button type="button" className="nos-link" onClick={() => { stopGeo.current = true; }}>{t('imports.orders.skip_map', 'Skip the map search')}</button>}
                </div>
              ) : checked ? (<>
                <div className="uow-sum">
                  <b>{grouped ? t('imports.orders.rows_orders', { rows: checked.results.length, count: groups.members.size, defaultValue: '{{rows}} rows checked: {{count}} orders' })
                    : t('imports.orders.rows_checked', { count: checked.results.length, defaultValue: '{{count}} rows checked' })}</b>
                  <span className="nos-chip ok">{t('imports.orders.n_ready', { count: groups.readyOrders.length, defaultValue: '{{count}} ready' })}</span>
                  {groups.fix.length > 0 && <span className="nos-chip bad">{t('imports.orders.n_fix', { count: groups.fix.length, defaultValue: '{{count}} need a fix' })}</span>}
                  {groups.ask.length > 0 && <span className="nos-chip warn">{t('imports.orders.n_ask', { count: groups.ask.length, defaultValue: '{{count}} to decide' })}</span>}
                  {groups.skip.length > 0 && <span className="nos-chip muted">{t('imports.orders.n_skip', { count: groups.skip.length, defaultValue: '{{count}} already uploaded' })}</span>}
                  <label className="mo-toggle" style={{ marginInlineStart: 'auto' }}><input type="checkbox" checked={onlyProblems} onChange={e => setOnlyProblems(e.target.checked)} /> {t('imports.orders.only_problems', 'Show only problems')}</label>
                </div>
                <div className="uow-split">
                  <div className="uow-list">
                    <table className="uow-table">
                      <thead><tr><th>{t('imports.orders.row', 'Row')}</th><th>{t('imports.orders.customer', 'Customer')}</th><th>{t('orders.sheet.col_price', 'Zone and price')}</th><th>{t('imports.orders.problem_fix', 'Problem and fix')}</th></tr></thead>
                      <tbody>
                        {shown.slice(0, 300).map(r => {
                          const field = r.action === 'error' ? fixField(r) : null;
                          const isReady = readyRows.has(r.row);
                          const pkg = packageLine(r);
                          const sub = (groups.members.get(groups.keyOf(r)) || [r])[0] !== r;
                          // A stop's other packages show 0: the stop's fee is on its first package
                          const feeText = r.data?.fee_source === 'stop' || (r.data?.fee_source === 'file' && !r.data?.fee_from_file) ? t('imports.orders.fee_in_stop', 'In the stop’s fee')
                            : r.data?.fee > 0 ? money(r.data.fee) : t('orders.sheet.unpriced', 'Unpriced');
                          return (
                            <tr key={r.row} className={sub ? 'uow-sub' : undefined}>
                              <td className="uow-muted">{r.row}</td>
                              <td><b>{r.data?.recipient_name || r.input?.recipient_name || r.label || '—'}</b>
                                <div className="uow-muted">{(() => {
                                  // The phone reads left to right in Arabic too (its + stays in front)
                                  const phone = r.data?.recipient_phone || r.input?.recipient_phone, addr = r.data?.recipient_address || r.input?.recipient_address;
                                  return <>{phone && <bdi dir="ltr">{phone}</bdi>}{phone && addr ? ' · ' : ''}{addr}</>;
                                })()}</div>
                                {(r.data?.reference || r.data?.barcode) && <div className="uow-muted">{[r.data?.reference && `${t('orders.sheet.reference', 'Reference number')}: ${r.data.reference}`,
                                  r.data?.barcode && `${t('imports.orders.f.barcode', 'Printed barcode')}: ${r.data.barcode}`].filter(Boolean).join(' · ')}</div>}
                                {pkg && <div className="uow-pkg">{pkg}</div>}</td>
                              <td>{r.action === 'create' && r.data ? (<>{r.data.zone_name || <span className="uow-warn">{t('orders.sheet.outside_short', 'Outside your areas')}</span>}
                                <div className="uow-muted">{feeText}{r.data.client_name ? ` · ${r.data.client_name}` : ''}</div></>) : null}</td>
                              <td>
                                {isReady ? <span className="nos-chip ok">{t('imports.orders.ready', 'Ready')}</span>
                                  : r.action === 'skip' ? <span className="nos-chip muted">{problemText(r)}</span>
                                  : r.action === 'create' && groups.okRow(r) ? <span className="nos-chip muted">{problemText(r)}</span>
                                  : r.action === 'create' ? (
                                    <div className="uow-fix">
                                      <span className="nos-chip warn">{problemText(r)}</span>
                                      <button type="button" className="nos-btn" onClick={() => setAccepted(a => ({ ...a, [r.row]: true }))}>
                                        {r.asks.some(a => a.code === 'MERCHANT_SUGGEST') ? t('imports.orders.yes_use', 'Yes, use it') : t('imports.orders.create_anyway', 'Create anyway')}
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="uow-fix">
                                      <span className="nos-chip bad">{problemText(r)}</span>
                                      {field === 'merchant' ? (
                                        <ClientSearchSelect value={edits[r.row]?.merchant || ''} onChange={(id) => { setEdit(r.row, 'merchant', id); }} ariaLabel={t('orders.sheet.merchant', 'Merchant')} size="sm" />
                                      ) : field === 'pickup' || field === 'same' ? null : field ? (
                                        <input className="nos-input" defaultValue={r.input?.[field] ?? ''} onChange={e => setEdit(r.row, field, e.target.value)} aria-label={problemText(r)} />
                                      ) : null}
                                      {field === 'pickup' ? (
                                        <button type="button" className="nos-btn" onClick={() => { setEdit(r.row, 'pickup', ''); recheck(r.row, { pickup: '' }); }}>{t('imports.orders.clear_pickup', 'Leave the pickup place out')}</button>
                                      ) : field === 'same' ? (
                                        <button type="button" className="nos-btn" onClick={() => { const f = r.params?.field === 'pickup' ? 'pickup' : 'merchant'; setEdit(r.row, f, ''); recheck(r.row, { [f]: '' }); }}>{t('imports.orders.same_as_order', 'Same as its order')}</button>
                                      ) : field && <button type="button" className="nos-btn" onClick={() => recheck(r.row)}>{t('imports.orders.check_again', 'Check again')}</button>}
                                    </div>
                                  )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {shown.length > 300 && <p className="uow-muted" style={{ padding: 10 }}>{t('imports.orders.more_rows', { count: shown.length - 300, defaultValue: '{{count}} more rows: download the problems to see them all' })}</p>}
                    {!shown.length && <p className="uow-muted" style={{ padding: 14 }}>{t('imports.orders.no_problems', 'No problems: every row is ready.')}</p>}
                  </div>
                  <aside className="uow-side">
                    <div className="uow-card">
                      <b>{t('imports.orders.on_map', { count: onMap, all: checked.results.length, defaultValue: '{{count}} of {{all}} found on the map' })}</b>
                      <p>{t('imports.orders.on_map_sub', 'Each row gets its zone, price and pickup from the pin, the same as a typed order.')}</p>
                    </div>
                    <div className="uow-card">
                      <div className="uow-kv"><span>{t('orders.sheet.cash', 'Cash to collect')}</span><b>{money(cash)}</b></div>
                      <div className="uow-kv"><span>{t('orders.sheet.delivery_fee', 'Delivery fee')}</span><b>{money(fees)}</b></div>
                      {checked.summary?.plan_left != null && <div className="uow-kv"><span>{t('imports.orders.plan_room', 'Left in your plan this month')}</span><b>{checked.summary.plan_left}</b></div>}
                    </div>
                  </aside>
                </div>
              </>) : null}
              {error && <div className="nos-error" role="alert"><WarningTriangle width={16} height={16} /> {error}</div>}
            </div>
          ) : (
            <div className="uow-done">
              <span className="uow-done-mark"><Check width={30} height={30} /></span>
              <h3>{t('imports.orders.done_title', { count: created.length, defaultValue: '{{count}} orders are in Dispatch' })}</h3>
              <p className="uow-muted">{t('imports.orders.done_sub', { file: file?.name || '', cash: money(created.reduce((a, o) => a + (parseFloat(o.cod_amount) || 0), 0)), fees: money(created.reduce((a, o) => a + (parseFloat(o.delivery_fee) || 0), 0)), defaultValue: 'From {{file}} · cash to collect {{cash}} · delivery fees {{fees}}' })}</p>
              <div className="uow-cards">
                <div className="uow-card">
                  <b>{t('imports.orders.next_title', 'Assign, print labels, message customers')}</b>
                  <p>{t('imports.orders.next_sub', 'The new orders are selected in Dispatch: the bar at the bottom assigns a driver, prints one label per parcel and sends WhatsApp tracking links.')}</p>
                  <button type="button" className="nos-btn primary" onClick={() => { onDone?.(created); onClose?.(); }} disabled={!created.length}>
                    {t('imports.orders.select_them', { count: created.length, defaultValue: 'Select the {{count}} orders in Dispatch' })}
                  </button>
                </div>
                {(failed.length + groups.fix.length + groups.ask.length + groups.waiting.length) > 0 && (
                  <div className="uow-card">
                    <b>{t('imports.orders.still_title', { count: failed.length + groups.fix.length + groups.ask.length + groups.waiting.length, defaultValue: '{{count}} rows still need you' })}</b>
                    <p>{t('imports.orders.still_sub', { skip: groups.skip.length, defaultValue: 'Download them, fix them and upload that file. {{skip}} were skipped as already uploaded.' })}</p>
                    {failed.slice(0, 5).map(f => <div key={f.row} className="uow-muted">{t('imports.orders.row', 'Row')} {f.row}: {f.error}</div>)}
                    <button type="button" className="nos-btn" onClick={problemsCSV}>{t('imports.orders.download_problems', 'Download problems')}</button>
                  </div>
                )}
              </div>
              <p className="uow-muted">{t('imports.orders.saved_history', 'Saved in the upload history with who uploaded it.')}</p>
            </div>
          )}
        </div>

        {tab === 'orders' && (
          <footer className="nos-foot">
            <div className="uow-muted">{step === 1 ? t('imports.orders.foot1', 'Customers are not messaged for uploaded orders unless you send them from Dispatch.')
              : step === 2 ? t('imports.orders.foot2', { code, defaultValue: 'Phones without a country code get {{code}}.' })
              : step === 3 ? t('imports.orders.foot3', 'Rows that still need a fix stay in a list; nothing is lost.') : ''}</div>
            <div className="nos-foot-end">
              {step === 2 && <button type="button" className="nos-btn" onClick={() => setStep(1)}>{t('common.back', 'Back')}</button>}
              {step === 2 && <button type="button" className="nos-btn primary" onClick={() => runCheck()} disabled={fields.some(f => f.required && !map[f.key])}>
                {t('imports.orders.check_n', { count: file.rows.length, defaultValue: 'Check {{count}} rows' })}</button>}
              {step === 3 && !progress && <button type="button" className="nos-btn" onClick={() => setStep(2)}>{t('common.back', 'Back')}</button>}
              {step === 3 && !progress && checked && <button type="button" className="nos-btn" onClick={problemsCSV} disabled={!(groups.fix.length + groups.ask.length + groups.waiting.length + groups.skip.length)}>{t('imports.orders.download_problems', 'Download problems')}</button>}
              {step === 3 && !progress && checked && <button type="button" className="nos-btn primary" onClick={createAll} disabled={!groups.readyOrders.length}>
                {t('imports.orders.create_n', { count: groups.readyOrders.length, defaultValue: 'Create {{count}} orders' })}</button>}
              {step === 4 && <button type="button" className="nos-btn" onClick={reset}>{t('imports.orders.another', 'Upload another file')}</button>}
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}
