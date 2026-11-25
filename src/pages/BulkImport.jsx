import { useState, useCallback, useMemo, useRef } from 'react';
import {
  Upload, Download, Check, Xmark, WarningCircle, Package,
  Clock, NavArrowRight, NavArrowLeft, RefreshDouble, Page,
  Plus, Cube, Search, Eye, ArrowDown
} from 'iconoir-react';
import { api } from '../lib/api';
import { isValidPhone } from '../lib/validation';
import Toast, { useToast } from '../components/Toast';
import './BulkImport.css';
import { useTranslation } from 'react-i18next';
import { isRtlLang } from '../lib/rtl';
import { readSheetFile, matchColumns, SheetError } from '../lib/sheets';
import { FILE_ERRORS } from '../components/imports/importKinds';
import { PAY_METHODS } from '../lib/paymentMethods';

const REQUIRED_FIELDS = ['recipient_name', 'recipient_phone', 'recipient_address'];

const VALID_ORDER_TYPES = ['standard', 'express', 'same_day', 'scheduled', 'return'];
const VALID_CATEGORIES  = ['parcel', 'document', 'food', 'grocery', 'medicine', 'electronics', 'fragile', 'other'];
const VALID_PAY_METHODS = PAY_METHODS;

/* Numeric columns — the API turns anything unparseable into 0 and rejects negatives,
   so catch both before import instead of creating orders with silently wrong amounts */
const NUMERIC_FIELDS = { weight_kg: 99999, cod_amount: 99999999, delivery_fee: 99999999, discount: 99999999, pkg_weight_kg: 99999, pkg_cod_amount: 99999999 };
/* Drop-off pin (decimal degrees, may be negative) — gives zone detection and per-km pricing */
const COORD_FIELDS = { recipient_lat: 90, recipient_lng: 180 };
const PHONE_FIELDS = ['recipient_phone', 'sender_phone', 'pkg_recipient_phone'];
const PREVIEW_PAGE = 20;

/* Row number as it appears in a spreadsheet (the header is row 1) */
const fileRow = (row) => row.__idx + 2;

function toCSVValue(v) {
  const str = v == null ? '' : String(v);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

// aliases: other header words that match a field (lib/sheets.js matchColumns)
const SYSTEM_FIELDS = [
  { key: 'reference', label: 'Your Order Number', required: false, aliases: ['reference', 'reference id', 'order number', 'order no', 'order id', 'awb', 'awb number', 'waybill', 'tracking number', 'رقم الطلب'] },
  { key: 'recipient_name', label: 'Recipient Name', required: true, aliases: ['name', 'customer', 'customer name', 'consignee', 'consignee name', 'receiver', 'receiver name', 'اسم المستلم'] },
  { key: 'recipient_phone', label: 'Recipient Phone', required: true, aliases: ['phone', 'mobile', 'customer phone', 'customer mobile', 'consignee phone', 'receiver phone', 'هاتف المستلم'] },
  { key: 'recipient_address', label: 'Recipient Address', required: true, aliases: ['address', 'delivery address', 'customer address', 'consignee address', 'العنوان'] },
  { key: 'recipient_area', label: 'Area / District', required: false, aliases: ['area', 'district', 'المنطقة'] },
  { key: 'recipient_emirate', label: 'Emirate / City', required: false, aliases: ['emirate', 'city', 'المدينة'] },
  { key: 'recipient_lat', label: 'Recipient Latitude', required: false, aliases: ['lat', 'latitude'] },
  { key: 'recipient_lng', label: 'Recipient Longitude', required: false, aliases: ['lng', 'lon', 'longitude'] },
  { key: 'sender_name', label: 'Sender Name', required: false },
  { key: 'sender_phone', label: 'Sender Phone', required: false },
  { key: 'sender_address', label: 'Sender Address', required: false },
  // One of the company's pickup places by name or code (resolve().warehouses): the order leaves from it
  // and the server fills the sender from it. Exact header words only, and none a hub or address column
  // of another system would have, since a value that matches no pickup place stops the row.
  { key: 'pickup_place', label: 'Pickup Place', required: false, exact: true, aliases: ['pickup place', 'pickup warehouse', 'pickup warehouse code', 'from warehouse', 'sending from', 'send from', 'مكان الاستلام'] },
  { key: 'order_type', label: 'Order Type', required: false },
  { key: 'category', label: 'Category', required: false },
  { key: 'weight_kg', label: 'Weight (kg)', required: false },
  { key: 'description', label: 'Description', required: false },
  { key: 'special_instructions', label: 'Special Instructions', required: false },
  { key: 'scheduled_at', label: 'Scheduled Date', required: false },
  { key: 'payment_method', label: 'Payment Method', required: false },
  { key: 'cod_amount', label: 'COD Amount', required: false, aliases: ['cod', 'cash on delivery', 'collect amount', 'amount to collect'] },
  { key: 'delivery_fee', label: 'Delivery Fee', required: false, aliases: ['fee', 'delivery charge', 'shipping fee'] },
  { key: 'discount', label: 'Discount', required: false },
  // Looked up by name, mobile number, email or ID (POST /imports/resolve) before the import
  { key: 'merchant', label: 'Shipper', required: false, aliases: ['client_id', 'client id', 'client', 'merchant', 'merchant name', 'shipper', 'shipper name', 'shop', 'store', 'seller', 'التاجر', 'الشاحن'] },
  { key: 'zone', label: 'Zone', required: false, aliases: ['zone_id', 'zone id', 'zone name', 'delivery zone'] },
  { key: 'notes', label: 'Notes', required: false },
  { key: 'pregenerated_token', label: 'Pre-Printed Barcode', required: false },
  // Package fields (for multi-parcel import)
  { key: 'order_reference', label: 'Order Reference (group)', required: false },
  { key: 'pkg_recipient_name', label: 'Package Recipient Name', required: false },
  { key: 'pkg_recipient_phone', label: 'Package Recipient Phone', required: false },
  { key: 'pkg_recipient_address', label: 'Package Recipient Address', required: false },
  { key: 'pkg_weight_kg', label: 'Package Weight (kg)', required: false },
  { key: 'pkg_cod_amount', label: 'Package COD Amount', required: false },
  { key: 'pkg_description', label: 'Package Description', required: false },
];

const TEMPLATE_SAMPLE = {
  reference: 'A10023', recipient_name: 'John Doe', recipient_phone: '+971501234567', recipient_address: '123 Al Barsha Dubai',
  recipient_area: 'Al Barsha', recipient_emirate: 'Dubai', recipient_lat: '25.1124', recipient_lng: '55.2006', sender_name: 'Sender Co',
  sender_phone: '+971501111111', sender_address: 'Warehouse 1', order_type: 'standard', category: 'parcel', weight_kg: '2.5',
  description: 'Electronics', special_instructions: 'Handle with care', payment_method: 'cod', cod_amount: '150', delivery_fee: '25',
  discount: '0', notes: 'Urgent delivery',
};

// The sender columns, which a row sent from a pickup place leaves to the server
const SENDER_FIELDS = ['sender_name', 'sender_phone', 'sender_address'];

/** A pickup place by its name, else its code (any case): { id, name } | { error: 'NOT_FOUND' | 'AMBIGUOUS' } */
function findPickupPlace(places, value) {
  const k = String(value).trim().toLowerCase();
  const named = places.find(p => String(p.name || '').trim().toLowerCase() === k);
  const hits = named ? [named] : places.filter(p => p.code && String(p.code).trim().toLowerCase() === k);
  if (hits.length === 1) return { id: hits[0].id, name: hits[0].name };
  return { error: hits.length ? 'AMBIGUOUS' : 'NOT_FOUND' };
}

function generateCSVTemplate() {
  return [SYSTEM_FIELDS.map(f => f.key), SYSTEM_FIELDS.map(f => TEMPLATE_SAMPLE[f.key] ?? '')]
    .map(r => r.map(toCSVValue).join(',')).join('\n');
}

function downloadCSV(content, filename) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

/** embedded: inside Operations › Import (pages/Imports.jsx), which has the page title */
export default function BulkImport({ embedded = false }) {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const fileRef = useRef(null);
  const [step, setStep] = useState(1); // 1=upload, 2=map, 3=preview, 4=importing, 5=done
  const [dragOver, setDragOver] = useState(false);
  const [fileName, setFileName] = useState('');
  const [csvHeaders, setCsvHeaders] = useState([]);
  const [csvRows, setCsvRows] = useState([]);
  const [mapping, setMapping] = useState({});
  const [importResult, setImportResult] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importHistory, setImportHistory] = useState([]);
  const [fileError, setFileError] = useState('');
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [previewLimit, setPreviewLimit] = useState(PREVIEW_PAGE);
  // Merchants, zones and order numbers of the file, looked up before the preview
  const [lookups, setLookups] = useState(null);
  const [resolving, setResolving] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [notify, setNotify] = useState(true);
  const { toasts, showToast } = useToast();

  // Headers matched to fields: exact names first (key, label, the label in the user's language, other
  // words), then loose ones; each column feeds at most one field (a loose match used to map e.g.
  // 'recipient_name' to both recipient_name and pkg_recipient_name, turning on package import)
  const autoMap = (headers) => matchColumns(headers, SYSTEM_FIELDS.map(f => ({
    ...f, aliases: [...(f.aliases || []), t('bulkImport.fields.' + f.key, { defaultValue: f.label })],
  })));

  const handleFile = async (file) => {
    if (!file) return;
    setFileError('');
    try {
      const { headers, rows } = await readSheetFile(file);
      if (!headers.length || !rows.length) {
        setFileError(t('bulkImport.empty_file', 'This file has no order rows — it needs a header row plus at least one row of data.'));
        return;
      }
      setFileName(file.name);
      setCsvHeaders(headers);
      setCsvRows(rows);
      setMapping(autoMap(headers));
      setLookups(null);
      setLookupError('');
      setIssuesOnly(false);
      setPreviewLimit(PREVIEW_PAGE);
      setStep(2);
    } catch (err) {
      const code = err instanceof SheetError ? err.code : 'READ_FAILED';
      setFileError(t(`imports.file_errors.${code}`, FILE_ERRORS[code] || FILE_ERRORS.READ_FAILED));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // The values of a mapped column, once each
  const distinct = (key) => (mapping[key] ? [...new Set(csvRows.map(r => String(r[mapping[key]] ?? '').trim()).filter(Boolean))] : []);

  // Merchants and zones by name, mobile number, email or ID, and order numbers already in Traseallo,
  // looked up on the server, and pickup places matched to the company's list; then the preview
  const goPreview = async () => {
    const merchants = distinct('merchant');
    const zones = distinct('zone');
    const references = [...new Set([...distinct('reference'), ...distinct('order_reference')])];
    const places = distinct('pickup_place');
    setLookupError('');
    setResolving(true);
    try {
      const found = { merchants: {}, zones: {}, references: {} };
      let warehouses = [];
      const PART = 5000; // the most the server looks up of each at once
      // At least one call when pickup places are mapped: every answer carries the company's list
      for (let i = 0; i < Math.max(merchants.length, zones.length, references.length, places.length ? 1 : 0); i += PART) {
        const res = await api.post('/imports/resolve', { merchants: merchants.slice(i, i + PART), zones: zones.slice(i, i + PART), references: references.slice(i, i + PART) });
        if (!res?.success) throw new Error(res?.message || 'lookup failed');
        Object.keys(found).forEach(k => Object.assign(found[k], res.data?.[k] || {}));
        if (Array.isArray(res.data?.warehouses)) warehouses = res.data.warehouses;
      }
      found.pickupPlaces = Object.fromEntries(places.map(v => [v, findPickupPlace(warehouses, v)]));
      setLookups(found);
      setIssuesOnly(false);
      setPreviewLimit(PREVIEW_PAGE);
      setStep(3);
    } catch {
      setLookupError(t('bulkImport.lookup_failed', 'Could not look up the merchants, zones and order numbers of this file. Check your connection and try again.'));
    } finally {
      setResolving(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    handleFile(e.dataTransfer.files[0]);
  };

  const handleFileSelect = (e) => {
    handleFile(e.target.files[0]);
  };

  // Validate rows — errors skip the row, warnings are imported as-is. __cells marks the
  // offending cells so the preview can highlight them.
  const validatedRows = useMemo(() => {
    // "Recipient Phone (mobile)": the localized field label, plus the header of the column
    // in the user's own file that feeds it, so the problem can be found in the spreadsheet.
    // The header is bidi-isolated (FSI…PDI) so a Latin header inside an Arabic/Urdu message
    // keeps its brackets and trailing digits in place. Skipped when it just repeats the label.
    const fieldName = (key) => {
      const label = t('bulkImport.fields.' + key, { defaultValue: SYSTEM_FIELDS.find(f => f.key === key)?.label || key });
      const column = String(mapping[key] || '').trim();
      if (!column || column.toLowerCase() === String(label).trim().toLowerCase()) return label;
      return t('bulkImport.field_with_column', { label, column: `⁨${column}⁩`, defaultValue: '{{label}} ({{column}})' });
    };
    // Rows grouped into one order (packages) share the group's order number; otherwise a repeated
    // order number is a repeated order
    const grouping = !!mapping.order_reference && SYSTEM_FIELDS.some(f => f.key.startsWith('pkg_') && mapping[f.key]);
    const refOf = (row) => (mapping.reference ? String(row[mapping.reference] ?? '').trim() : '')
      || (mapping.order_reference ? String(row[mapping.order_reference] ?? '').trim() : '');
    const firstByRef = new Map();
    if (!grouping) csvRows.forEach(r => { const ref = refOf(r); if (ref && !firstByRef.has(ref)) firstByRef.set(ref, r.__idx); });
    return csvRows.map(row => {
      const errors = [];
      const warnings = [];
      const cells = {};
      const val = (key) => (mapping[key] ? String(row[mapping[key]] ?? '').trim() : '');
      REQUIRED_FIELDS.forEach(field => {
        if (!val(field)) {
          errors.push(t('bulkImport.missing_field', { field: fieldName(field) }));
          cells[field] = 'error';
        }
      });
      // ENUM fields — unknown values fall back to the default on import
      [['order_type', VALID_ORDER_TYPES], ['category', VALID_CATEGORIES], ['payment_method', VALID_PAY_METHODS]].forEach(([key, allowed]) => {
        const v = val(key);
        if (v && !allowed.includes(v.toLowerCase().replace(/\s+/g, '_'))) {
          warnings.push(t('bulkImport.invalid_enum', { field: fieldName(key), value: v, allowed: allowed.join(', ') }));
          cells[key] = cells[key] || 'warning';
        }
      });
      Object.entries(NUMERIC_FIELDS).forEach(([key, max]) => {
        const v = val(key);
        if (!v) return;
        const n = Number(v.replace(/,/g, ''));
        if (!Number.isFinite(n)) {
          errors.push(t('bulkImport.not_a_number', { field: fieldName(key), value: v, defaultValue: '{{field}} must be a number (got “{{value}}”)' }));
          cells[key] = 'error';
        } else if (n < 0) {
          errors.push(t('bulkImport.negative_number', { field: fieldName(key), defaultValue: '{{field}} cannot be negative' }));
          cells[key] = 'error';
        } else if (n > max) {
          errors.push(t('bulkImport.number_too_large', { field: fieldName(key), defaultValue: '{{field}} is too large' }));
          cells[key] = 'error';
        }
      });
      Object.entries(COORD_FIELDS).forEach(([key, max]) => {
        const v = val(key);
        if (!v) return;
        const n = Number(v);
        if (!Number.isFinite(n)) {
          errors.push(t('bulkImport.not_a_number', { field: fieldName(key), value: v, defaultValue: '{{field}} must be a number (got “{{value}}”)' }));
          cells[key] = 'error';
        } else if (Math.abs(n) > max) {
          errors.push(t('bulkImport.coord_out_of_range', { field: fieldName(key), max, defaultValue: '{{field}} must be between -{{max}} and {{max}}' }));
          cells[key] = 'error';
        }
      });
      // Half a pin can't be placed
      if (!val('recipient_lat') !== !val('recipient_lng')) {
        errors.push(t('bulkImport.coord_pair', { lat: fieldName('recipient_lat'), lng: fieldName('recipient_lng'), defaultValue: 'Fill in both {{lat}} and {{lng}}, or leave both empty' }));
        cells[val('recipient_lat') ? 'recipient_lng' : 'recipient_lat'] = 'error';
      }
      PHONE_FIELDS.forEach(key => {
        const v = val(key);
        // A row from a pickup place doesn't send its sender phone (its own warning says so)
        if (key === 'sender_phone' && !val('merchant') && lookups?.pickupPlaces?.[val('pickup_place')]?.id) return;
        if (v && !isValidPhone(v)) {
          warnings.push(t('bulkImport.phone_suspicious', { field: fieldName(key), value: v, defaultValue: '{{field}} “{{value}}” doesn’t look like a phone number (7–15 digits)' }));
          cells[key] = cells[key] || 'warning';
        }
      });
      const sched = val('scheduled_at');
      if (sched && Number.isNaN(Date.parse(sched))) {
        warnings.push(t('bulkImport.invalid_date', { field: fieldName('scheduled_at'), value: sched, defaultValue: '{{field}} “{{value}}” is not a date (use YYYY-MM-DD)' }));
        cells.scheduled_at = cells.scheduled_at || 'warning';
      }
      const merchant = val('merchant');
      const m = merchant && lookups ? lookups.merchants[merchant] : null;
      if (merchant && lookups && !m?.id) {
        errors.push(m?.error === 'AMBIGUOUS'
          ? t('bulkImport.merchant_ambiguous', { value: merchant, defaultValue: 'More than one merchant is called “{{value}}”: use their mobile number or email' })
          : t('bulkImport.merchant_not_found', { value: merchant, defaultValue: 'No merchant “{{value}}” in Traseallo: add or import them first' }));
        cells.merchant = 'error';
      }
      const zone = val('zone');
      if (zone && lookups && !lookups.zones[zone]?.id) {
        errors.push(t('bulkImport.zone_not_found', { value: zone, defaultValue: 'No zone “{{value}}” in Traseallo' }));
        cells.zone = 'error';
      }
      // A pickup place is for orders the company sends itself: never with a merchant
      const pickup = val('pickup_place');
      const place = pickup && lookups ? lookups.pickupPlaces?.[pickup] : null;
      if (pickup && merchant) {
        errors.push(t('bulkImport.pickup_place_with_merchant', { merchant: fieldName('merchant'), place: fieldName('pickup_place'),
          defaultValue: 'Fill in {{merchant}} or {{place}}, not both: a pickup place is for orders your company sends' }));
        cells.pickup_place = 'error';
        cells.merchant = 'error';
      }
      if (pickup && lookups && !place?.id) {
        errors.push(place?.error === 'AMBIGUOUS'
          ? t('bulkImport.pickup_place_ambiguous', { value: pickup, defaultValue: 'More than one pickup place has the code “{{value}}”: use its name' })
          : t('bulkImport.pickup_place_not_found', { value: pickup, defaultValue: 'No pickup place “{{value}}”: on the Warehouses page, check its name or code, and that it is active with “Orders leave from here” on' }));
        cells.pickup_place = 'error';
      } else if (place?.id && !merchant) {
        const unused = SENDER_FIELDS.filter(k => val(k));
        if (unused.length) {
          warnings.push(t('bulkImport.pickup_place_sender_unused', { name: place.name, defaultValue: 'Leaves from {{name}}, so the sender columns of this row are not used' }));
          unused.forEach(k => { cells[k] = cells[k] || 'warning'; });
        }
      }
      const ref = refOf(row);
      const refCell = mapping.reference && val('reference') ? 'reference' : 'order_reference';
      if (ref && lookups?.references[ref]) {
        errors.push(t('bulkImport.reference_exists', { value: ref, number: lookups.references[ref], defaultValue: 'Order {{value}} is already in Traseallo as {{number}}' }));
        cells[refCell] = 'error';
      } else if (ref && !grouping && firstByRef.get(ref) !== row.__idx) {
        errors.push(t('bulkImport.reference_repeat', { value: ref, row: firstByRef.get(ref) + 2, defaultValue: 'Order {{value}} is also on row {{row}} of this file' }));
        cells[refCell] = 'error';
      }
      return { ...row, __errors: errors, __warnings: warnings, __cells: cells, __valid: errors.length === 0 };
    });
    // `t` changes with the UI language, so the messages re-localize on a language switch
  }, [csvRows, mapping, t, lookups]);

  const validCount = validatedRows.filter(r => r.__valid).length;
  const invalidCount = validatedRows.filter(r => !r.__valid).length;
  const warningCount = validatedRows.filter(r => r.__warnings?.length > 0).length;
  const issueRows = useMemo(() => validatedRows.filter(r => !r.__valid || r.__warnings?.length > 0), [validatedRows]);
  const previewRows = issuesOnly ? issueRows : validatedRows;

  // Build mapped data — trim values and lowercase ENUM fields
  // Separates order fields from pkg_* fields. Empty cells are left out, so an empty or unmapped
  // Delivery Fee is priced by the server from the pricing rules (a 0 is sent as 0: free delivery).
  const buildOrderData = (row) => {
    const data = {};
    const pkg = {};
    SYSTEM_FIELDS.forEach(f => {
      const csvCol = mapping[f.key];
      if (csvCol && row[csvCol]?.trim()) {
        let val = row[csvCol].trim();
        if (f.key === 'merchant') { if (lookups?.merchants[val]?.id) data.client_id = lookups.merchants[val].id; return; }
        if (f.key === 'zone') { if (lookups?.zones[val]?.id) data.zone_id = lookups.zones[val].id; return; }
        if (f.key === 'pickup_place') { if (lookups?.pickupPlaces?.[val]?.id) data.pickup_warehouse_id = lookups.pickupPlaces[val].id; return; }
        if (f.key === 'reference') { data.reference_id = val; return; }
        // Lowercase ENUM fields so backend accepts them
        if (['order_type', 'category', 'payment_method'].includes(f.key)) {
          val = val.toLowerCase().replace(/\s+/g, '_');
        }
        // "1,500" → 1500 (the API would otherwise read it as 1). Only valid rows are imported,
        // so these are always finite numbers.
        if (NUMERIC_FIELDS[f.key] !== undefined) val = Number(val.replace(/,/g, ''));
        else if (COORD_FIELDS[f.key] !== undefined) val = Number(val);
        if (f.key.startsWith('pkg_')) {
          // Strip pkg_ prefix for package payload
          pkg[f.key.replace('pkg_', '')] = val;
        } else if (f.key !== 'order_reference') {
          data[f.key] = val;
        }
      }
    });
    // No order number column: the group's (Order Reference) is the order's number
    if (!data.reference_id && mapping.order_reference && row[mapping.order_reference]?.trim()) data.reference_id = row[mapping.order_reference].trim();
    // From a pickup place the server fills the sender: the company, at the place's address, pin and phone
    if (data.pickup_warehouse_id) SENDER_FIELDS.forEach(k => { delete data[k]; });
    return { data, pkg };
  };

  // Check if package fields are mapped
  const hasPkgMapping = useMemo(() => {
    return SYSTEM_FIELDS.some(f => f.key.startsWith('pkg_') && mapping[f.key]);
  }, [mapping]);

  const hasRefMapping = useMemo(() => !!mapping['order_reference'], [mapping]);

  // Import — supports package grouping via order_reference. Every order is created on its
  // own, so one bad row never stops the rest; the result lists each failed row by its
  // spreadsheet row number with the reason.
  const runImport = async () => {
    setImporting(true);
    setImportProgress(0);
    setStep(4);
    const validRows = validatedRows.filter(r => r.__valid);
    let created = 0;
    const failed = [];    // { row, error, rows: [csv rows] }
    const warnings = [];  // { row, error } — order created, something secondary failed

    // Rows with validation errors are skipped — report them next to the server failures
    validatedRows.filter(r => !r.__valid).forEach(r => {
      failed.push({ row: fileRow(r), error: r.__errors.join('; '), rows: [r], skipped: true });
    });

    // Group rows by order_reference when mapped, else each row = 1 order
    const groups = [];
    if (hasRefMapping && hasPkgMapping) {
      const refCol = mapping['order_reference'];
      const grouped = {};
      const order = [];
      validRows.forEach(row => {
        const ref = row[refCol]?.trim() || '';
        if (!grouped[ref]) { grouped[ref] = []; order.push(ref); }
        grouped[ref].push(row);
      });
      order.forEach(ref => groups.push(grouped[ref]));
    } else {
      validRows.forEach(row => groups.push([row]));
    }

    const total = groups.length;
    let stopReason = '';
    for (let g = 0; g < groups.length; g++) {
      const group = groups[g];
      const rowNo = fileRow(group[0]);
      if (stopReason) {
        failed.push({ row: rowNo, error: stopReason, rows: group });
        continue;
      }
      try {
        // Build order from first row
        const { data: orderData } = buildOrderData(group[0]);
        const pkgPayloads = hasPkgMapping
          ? group.map(row => buildOrderData(row).pkg).filter(p => Object.keys(p).length > 0)
              // A package without its own recipient goes to the order's (the server gives it the
              // order's pin and zone too)
              .map(p => ({ ...p, recipient_name: p.recipient_name || orderData.recipient_name,
                recipient_phone: p.recipient_phone || orderData.recipient_phone,
                recipient_address: p.recipient_address || orderData.recipient_address }))
          : [];
        // With no fee in the file the server prices the order from what POST /orders gets, so the
        // packages go with it (their weight and COD count). Several drop-offs can't be priced that
        // way here (their packages arrive separately), so such an order needs a fee in the file.
        const feeOmitted = orderData.delivery_fee === undefined;
        const dropOffs = new Set(pkgPayloads.map(p =>
          [p.recipient_name, p.recipient_phone, p.recipient_address].map(v => String(v ?? '').trim().toLowerCase()).join('|')));
        if (feeOmitted && dropOffs.size > 1) {
          failed.push({ row: rowNo, rows: group, error: t('bulkImport.multi_drop_needs_fee',
            'This order has packages for different recipients: add its Delivery Fee to the file (automatic pricing covers one drop-off per order)') });
          setImportProgress(Math.round(((g + 1) / total) * 100));
          continue;
        }
        const inlinePackages = feeOmitted && pkgPayloads.length > 0;
        // Sent with the order they replace its default package, which carried the order's COD: when no
        // package of this order has a COD of its own, it is collected with the first package
        if (inlinePackages && orderData.cod_amount !== undefined && !pkgPayloads.some(p => p.cod_amount !== undefined)) {
          pkgPayloads[0] = { ...pkgPayloads[0], cod_amount: orderData.cod_amount };
        }
        // import: kept as made by an import; notify_customer false: no new order message to the recipient
        const body = { ...orderData, import: true, ...(notify ? {} : { notify_customer: false }) };
        const res = await api.post('/orders', inlinePackages ? { ...body, packages: pkgPayloads } : body);
        if (!res?.success) {
          const msg = res?.message || t('bulkImport.unknown_error');
          failed.push({ row: rowNo, error: msg, rows: group });
          // Plan limit reached — every remaining order would be refused the same way
          if (res?.upgrade_required) stopReason = t('bulkImport.not_imported_limit', { reason: msg, defaultValue: 'Not imported — {{reason}}' });
        } else {
          // Create packages if pkg fields are mapped (unless they went with the order)
          if (hasPkgMapping && res.data?.id && !inlinePackages) {
            if (pkgPayloads.length) {
              try {
                const pr = await api.post('/packages', { order_id: res.data.id, packages: pkgPayloads });
                if (pr && pr.success === false) {
                  warnings.push({ row: rowNo, error: t('bulkImport.packages_failed', { error: pr.message || t('bulkImport.unknown_error'), defaultValue: 'Order created but its packages failed: {{error}}' }) });
                }
              } catch (pkgErr) {
                warnings.push({ row: rowNo, error: t('bulkImport.packages_failed', { error: pkgErr.message, defaultValue: 'Order created but its packages failed: {{error}}' }) });
              }
            }
          }
          created++;
        }
      } catch (err) {
        failed.push({ row: rowNo, error: err?.message || t('bulkImport.network_error', 'Network error'), rows: group });
      }
      setImportProgress(Math.round(((g + 1) / total) * 100));
    }

    failed.sort((a, b) => a.row - b.row);
    const failedOrders = failed.filter(f => !f.skipped).length;
    const skipped = failed.filter(f => f.skipped).length;
    const result = {
      total,
      success: created,
      created,
      failed: failedOrders,
      skipped,
      failedRows: failed,
      errors: [...failed, ...warnings].sort((a, b) => a.row - b.row),
      warnings,
      fileName,
      timestamp: new Date().toISOString()
    };
    setImportResult(result);
    setImportHistory(prev => [result, ...prev]);
    setImporting(false);
    setStep(5);
    if (created === 0) {
      showToast(t('bulkImport.toast_none', 'No orders were imported — see the failed rows below'), 'error');
    } else if (failed.length > 0) {
      // Same three numbers as the result screen; "label: n" wording avoids plural forms
      showToast(t('bulkImport.toast_summary', { created, failed: failedOrders, skipped, defaultValue: 'Import finished — imported: {{created}} · failed: {{failed}} · skipped (invalid): {{skipped}}' }), 'warning');
    } else {
      showToast(t('bulkImport.toast_done', { count: created, defaultValue: '{{count}} orders imported' }));
    }
  };

  // Failed + skipped rows, as the original columns plus the row number and reason, so they can
  // be fixed in a spreadsheet and uploaded again
  const downloadFailedRows = () => {
    if (!importResult?.failedRows?.length) return;
    const header = ['import_row', 'import_error', ...csvHeaders];
    const lines = [header.map(toCSVValue).join(',')];
    importResult.failedRows.forEach(f => {
      f.rows.forEach(r => {
        lines.push([fileRow(r), f.error, ...csvHeaders.map(h => r[h])].map(toCSVValue).join(','));
      });
    });
    const base = (fileName || 'import').replace(/\.(csv|txt|tsv|xlsx|xlsm)$/i, '');
    downloadCSV('\uFEFF' + lines.join('\n'), `${base}_failed_rows.csv`);
  };

  const resetImport = () => {
    setStep(1);
    setFileName('');
    setCsvHeaders([]);
    setCsvRows([]);
    setMapping({});
    setImportResult(null);
    setImportProgress(0);
    setFileError('');
    setLookups(null);
    setLookupError('');
    setIssuesOnly(false);
    setPreviewLimit(PREVIEW_PAGE);
    if (fileRef.current) fileRef.current.value = '';
  };

  const requiredMapped = REQUIRED_FIELDS.every(f => mapping[f]);
  // Distinct CSV columns currently mapped ('Skip' leaves an empty value behind)
  const mappedColumnCount = new Set(Object.values(mapping).filter(Boolean)).size;

  return (
    <div className={embedded ? 'blk-embedded' : 'blk-page'}>
      {/* Hero */}
      {!embedded && <div className="module-hero">
        <div className="module-hero-left">
          <div className="module-hero-icon"><Upload size={26} /></div>
          <div>
            <h1 className="module-hero-title">{t("bulkImport.title")}</h1>
            <p className="module-hero-sub">{t("bulkImport.subtitle")}</p>
          </div>
        </div>
        <div className="module-hero-actions">
          <button className="module-btn module-btn-outline" onClick={() => downloadCSV(generateCSVTemplate(), 'trasealla_import_template.csv')}>
            <Download size={16} /> {t('bulkImport.download_template')}
          </button>
        </div>
      </div>}

      {/* Steps Indicator */}
      <div className="blk-steps">
        {[
          { num: 1, label: t('bulkImport.step_upload') },
          { num: 2, label: t('bulkImport.step_map') },
          { num: 3, label: t('bulkImport.step_preview') },
          { num: 4, label: t('bulkImport.step_import') },
          { num: 5, label: t('bulkImport.step_complete') },
        ].map((s, i) => (
          <span key={s.num} style={{ display: 'contents' }}>
            <div className={`blk-step ${step === s.num ? 'active' : ''} ${step > s.num ? 'completed' : ''}`}>
              <span className="blk-step-num">
                {step > s.num ? <Check size={14} /> : s.num}
              </span>
              <span className="blk-step-label">{s.label}</span>
            </div>
            {i < 4 && <div className={`blk-step-line ${step > s.num ? 'done' : ''}`} />}
          </span>
        ))}
      </div>

      {/* Step 1: Upload */}
      {step === 1 && (
        <>
          {/* Template Download Card */}
          <div className="blk-template-card">
            <div className="blk-template-icon"><Page size={24} /></div>
            <div className="blk-template-body">
              <div className="blk-template-title">{t('bulkImport.csv_template')}</div>
              <div className="blk-template-sub">{t('bulkImport.csv_template_desc')}</div>
            </div>
            <button className="blk-template-btn" onClick={() => downloadCSV(generateCSVTemplate(), 'trasealla_import_template.csv')}>
              <Download size={14} /> {t('bulkImport.download')}
            </button>
          </div>

          {fileError && (
            <div className="blk-file-error" role="alert">
              <WarningCircle size={16} /> {fileError}
            </div>
          )}

          {/* Upload Zone */}
          <div
            className={`blk-upload-zone ${dragOver ? 'drag-over' : ''}`}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileRef.current?.click()}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } }}
            role="button" tabIndex={0} aria-label={t('bulkImport.select_file')}
          >
            <div className="blk-upload-icon"><Upload size={28} /></div>
            <div className="blk-upload-title">{t('bulkImport.drag_drop_any', 'Drag and drop your CSV or Excel file here')}</div>
            <div className="blk-upload-sub">{t('bulkImport.browse_hint')}</div>
            <button className="blk-upload-btn" type="button"><Plus size={16} /> {t('bulkImport.select_file')}</button>
            <div className="blk-upload-formats">{t('bulkImport.supported_formats_any', 'CSV or Excel (.xlsx). The first sheet is read.')}</div>
            <input ref={fileRef} type="file" accept=".csv,.txt,.tsv,.xlsx,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style={{ display: 'none' }} onChange={handleFileSelect} />
          </div>

          {/* Import History */}
          {importHistory.length > 0 && (
            <div className="blk-history-card">
              <div className="blk-history-header"><Clock size={16} /> {t('bulkImport.recent_imports')}</div>
              {importHistory.slice(0, 5).map((h, i) => (
                <div key={i} className="blk-history-item">
                  <div className="blk-history-icon" style={{ background: (h.failed + (h.skipped || 0)) > 0 ? '#fef3c7' : '#dcfce7' }}>
                    <Package size={18} color={(h.failed + (h.skipped || 0)) > 0 ? '#d97706' : '#16a34a'} />
                  </div>
                  <div className="blk-history-body">
                    <div className="blk-history-name">{h.fileName}</div>
                    <div className="blk-history-meta">
                      <span>{t('bulkImport.imported_count', { count: h.success })}</span>
                      {(h.failed + (h.skipped || 0)) > 0 && <span>{t('bulkImport.failed_count', { count: h.failed + (h.skipped || 0) })}</span>}
                      <span>{new Date(h.timestamp).toLocaleString()}</span>
                    </div>
                  </div>
                  <span className={`blk-history-badge ${(h.failed + (h.skipped || 0)) === 0 ? 'success' : 'partial'}`}>
                    {(h.failed + (h.skipped || 0)) === 0 ? t('bulkImport.status_complete') : t('bulkImport.status_partial')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Step 2: Column Mapping */}
      {step === 2 && (
        <>
          <div className="blk-stats-grid">
            <div className="blk-stat-card primary">
              <div className="blk-stat-card-row">
                <div className="blk-stat-icon" style={{ background: '#fff7ed' }}><Page size={20} color="#f97316" /></div>
                <div><span className="blk-stat-val">{csvRows.length}</span><span className="blk-stat-lbl">{t("bulkImport.rows_detected")}</span></div>
              </div>
            </div>
            <div className="blk-stat-card success">
              <div className="blk-stat-card-row">
                <div className="blk-stat-icon" style={{ background: '#dcfce7' }}><Check size={20} color="#16a34a" /></div>
                <div><span className="blk-stat-val">{csvHeaders.length}</span><span className="blk-stat-lbl">{t("bulkImport.columns_found")}</span></div>
              </div>
            </div>
            <div className="blk-stat-card warning">
              <div className="blk-stat-card-row">
                <div className="blk-stat-icon" style={{ background: '#fef3c7' }}><NavArrowRight size={20} color="#d97706" /></div>
                <div><span className="blk-stat-val">{mappedColumnCount}</span><span className="blk-stat-lbl">{t('bulkImport.columns_mapped', 'COLUMNS MAPPED')}</span></div>
              </div>
            </div>
          </div>

          <div className="blk-mapping-card">
            <div className="blk-mapping-title"><NavArrowRight size={18} /> {t('bulkImport.column_mapping')}</div>
            <p style={{ fontSize: 13, color: '#94a3b8', marginBottom: 8 }}>
              {t('bulkImport.mapping_desc')}
            </p>
            <p style={{ fontSize: 13, color: '#94a3b8', marginBottom: 16 }}>
              {t('bulkImport.fee_hint', 'Leave Delivery Fee unmapped or empty to price from your pricing rules; 0 means free delivery.')}
              {' '}
              {t('bulkImport.pin_hint_zone', 'Map the Zone (its name or ID) or the recipient latitude and longitude so zone and per km rules can apply.')}
            </p>
            <p style={{ fontSize: 13, color: '#94a3b8', marginBottom: 16 }}>
              {t('bulkImport.merchant_hint', 'Merchant: their name, mobile number, email or ID in Traseallo. Your order number is kept as the order’s reference: an order number already in Traseallo is skipped, so a file can be imported again safely.')}
            </p>
            <p style={{ fontSize: 13, color: '#94a3b8', marginBottom: 16 }}>
              {t('bulkImport.pickup_place_hint', 'Pickup Place: the name or code of a warehouse your orders leave from. The order is picked up there and your company is the sender, so the sender columns of that row are not used. Leave it empty for orders of a merchant.')}
            </p>
            <div className="blk-mapping-grid">
              {SYSTEM_FIELDS.map(field => (
                <span key={field.key} style={{ display: 'contents' }}>
                  <div className="blk-mapping-label">
                    {t('bulkImport.fields.' + field.key, { defaultValue: field.label })} {field.required && <span style={{ color: '#ef4444' }}>*</span>}
                  </div>
                  <div className="blk-mapping-arrow"><NavArrowRight size={16} /></div>
                  <select
                    className="blk-mapping-select"
                    aria-label={t('bulkImport.fields.' + field.key, { defaultValue: field.label })}
                    value={mapping[field.key] || ''}
                    onChange={e => setMapping(prev => ({ ...prev, [field.key]: e.target.value }))}
                  >
                    <option value="">{t('bulkImport.skip')}</option>
                    {csvHeaders.map(h => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                </span>
              ))}
            </div>
          </div>

          <div className="blk-action-bar">
            <button className="blk-btn-secondary" onClick={resetImport}>
              {isRTL ? <NavArrowRight size={14} /> : <NavArrowLeft size={14} />} {t('bulkImport.back')}
            </button>
            <button className="blk-btn-primary" disabled={!requiredMapped || resolving} onClick={goPreview}>
              {resolving ? t('bulkImport.looking_up', 'Looking up merchants and zones…')
                : <>{t('bulkImport.next_preview')} {isRTL ? <NavArrowLeft size={14} /> : <NavArrowRight size={14} />}</>}
            </button>
          </div>
          {lookupError && <div className="blk-file-error" role="alert"><WarningCircle size={16} /> {lookupError}</div>}
        </>
      )}

      {/* Step 3: Preview & Validate */}
      {step === 3 && (
        <>
          <div className="blk-stats-grid">
            <div className="blk-stat-card primary">
              <div className="blk-stat-card-row">
                <div className="blk-stat-icon" style={{ background: '#fff7ed' }}><Package size={20} color="#f97316" /></div>
                <div><span className="blk-stat-val">{csvRows.length}</span><span className="blk-stat-lbl">{t("bulkImport.total_rows")}</span></div>
              </div>
            </div>
            <div className="blk-stat-card success">
              <div className="blk-stat-card-row">
                <div className="blk-stat-icon" style={{ background: '#dcfce7' }}><Check size={20} color="#16a34a" /></div>
                <div><span className="blk-stat-val">{validCount}</span><span className="blk-stat-lbl">{t("bulkImport.valid")}</span></div>
              </div>
            </div>
            <div className="blk-stat-card danger">
              <div className="blk-stat-card-row">
                <div className="blk-stat-icon" style={{ background: '#fee2e2' }}><Xmark size={20} color="#ef4444" /></div>
                <div><span className="blk-stat-val">{invalidCount}</span><span className="blk-stat-lbl">{t("bulkImport.invalid")}</span></div>
              </div>
            </div>
            {warningCount > 0 && (
              <div className="blk-stat-card warning">
                <div className="blk-stat-card-row">
                  <div className="blk-stat-icon" style={{ background: '#fef3c7' }}><WarningCircle size={20} color="#d97706" /></div>
                  <div><span className="blk-stat-val">{warningCount}</span><span className="blk-stat-lbl">{t("bulkImport.warnings")}</span></div>
                </div>
              </div>
            )}
          </div>

          {invalidCount > 0 && (
            <div className="blk-preview-note danger" role="status">
              <Xmark size={14} />
              <span>{t('bulkImport.invalid_rows_note', { count: invalidCount, valid: validCount, defaultValue: '{{count}} rows have errors and will be skipped. Fix them in your file and upload it again, or import the {{valid}} valid rows now.' })}</span>
            </div>
          )}

          <div className="blk-preview-toolbar">
            <div className="blk-preview-caption">
              {t('bulkImport.preview_caption', { shown: Math.min(previewLimit, previewRows.length), total: previewRows.length, defaultValue: 'Showing {{shown}} of {{total}} rows' })}
            </div>
            <div className="blk-seg" role="group" aria-label={t('bulkImport.preview_filter', 'Rows to show')}>
              <button type="button" className={!issuesOnly ? 'active' : ''} aria-pressed={!issuesOnly}
                onClick={() => { setIssuesOnly(false); setPreviewLimit(PREVIEW_PAGE); }}>
                {t('bulkImport.filter_all', { count: validatedRows.length, defaultValue: 'All rows ({{count}})' })}
              </button>
              <button type="button" className={issuesOnly ? 'active' : ''} aria-pressed={issuesOnly}
                disabled={issueRows.length === 0}
                onClick={() => { setIssuesOnly(true); setPreviewLimit(PREVIEW_PAGE); }}>
                {t('bulkImport.filter_issues', { count: issueRows.length, defaultValue: 'Rows with issues ({{count}})' })}
              </button>
            </div>
          </div>

          <div className="blk-preview-wrap" style={{ maxHeight: 480, overflowY: 'auto' }}>
            <table className="blk-preview-table">
              <thead>
                <tr>
                  <th title={t('bulkImport.row_hint', 'Row number in your file (the header is row 1)')}>{t('bulkImport.row_col', 'Row')}</th>
                  <th>{t('bulkImport.status')}</th>
                  {SYSTEM_FIELDS.filter(f => mapping[f.key]).map(f => (
                    <th key={f.key}>{t('bulkImport.fields.' + f.key, { defaultValue: f.label })}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.slice(0, previewLimit).map(row => {
                  const issues = [...row.__errors, ...(row.__warnings || [])];
                  return (
                    <tr key={row.__idx} className={row.__valid ? (row.__warnings?.length ? 'blk-row-warn' : 'blk-row-valid') : 'blk-row-invalid'}>
                      <td style={{ fontWeight: 600, color: '#64748b' }}>{fileRow(row)}</td>
                      <td className="blk-status-cell">
                        {row.__valid ? (
                          row.__warnings?.length > 0 ? (
                            <span className="blk-warning"><WarningCircle size={12} /> {t('bulkImport.warning_label')}</span>
                          ) : (
                            <span className="blk-valid"><Check size={12} /> {t('bulkImport.valid_label')}</span>
                          )
                        ) : (
                          <span className="blk-invalid"><Xmark size={12} /> {t('bulkImport.will_skip', 'Will be skipped')}</span>
                        )}
                        {issues.length > 0 && (
                          <ul className="blk-issue-list">
                            {row.__errors.map((m, k) => <li key={'e' + k} className="err">{m}</li>)}
                            {(row.__warnings || []).map((m, k) => <li key={'w' + k} className="warn">{m}</li>)}
                          </ul>
                        )}
                      </td>
                      {SYSTEM_FIELDS.filter(f => mapping[f.key]).map(f => {
                        const state = row.__cells?.[f.key];
                        const v = row[mapping[f.key]];
                        return (
                          <td key={f.key} className={state ? `blk-cell-${state}` : ''} title={v || ''}>
                            {v || (state === 'error' ? t('bulkImport.empty_cell', '(empty)') : '—')}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {previewRows.length > previewLimit && (
            <div className="blk-preview-more">
              <button type="button" className="blk-btn-secondary" onClick={() => setPreviewLimit(l => l + PREVIEW_PAGE)}>
                {t('bulkImport.show_more_rows', { count: Math.min(PREVIEW_PAGE, previewRows.length - previewLimit), defaultValue: 'Show {{count}} more' })}
              </button>
              <button type="button" className="blk-btn-link" onClick={() => setPreviewLimit(previewRows.length)}>
                {t('bulkImport.show_all_rows', { count: previewRows.length, defaultValue: 'Show all {{count}}' })}
              </button>
            </div>
          )}

          <label className="blk-notify">
            <input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />
            <span>
              <span className="blk-notify-title">{t('bulkImport.notify_customers', 'Send recipients the usual new order message')}</span>
              <span className="blk-notify-sub">{t('bulkImport.notify_customers_sub', 'By SMS, WhatsApp or email, as set in your notification settings. Turn it off when your previous system already told them.')}</span>
            </span>
          </label>

          <div className="blk-action-bar">
            <button className="blk-btn-secondary" onClick={() => setStep(2)}>
              {isRTL ? <NavArrowRight size={14} /> : <NavArrowLeft size={14} />} {t('bulkImport.back_to_mapping')}
            </button>
            <button className="blk-btn-primary" disabled={validCount === 0} onClick={runImport}>
              <Upload size={14} /> {t('bulkImport.import_orders', { count: validCount })}
            </button>
          </div>
        </>
      )}

      {/* Step 4: Importing */}
      {step === 4 && (
        <div className="blk-progress-card">
          <div className="blk-progress-ring">
            <svg viewBox="0 0 100 100" width="100" height="100">
              <circle cx="50" cy="50" r="42" fill="none" stroke="#f1f5f9" strokeWidth="6" />
              <circle cx="50" cy="50" r="42" fill="none" stroke="#f97316" strokeWidth="6"
                      strokeDasharray={264} strokeDashoffset={264 - (264 * importProgress / 100)}
                      strokeLinecap="round" style={{ transition: 'stroke-dashoffset 0.3s' }} />
            </svg>
            <div className="blk-progress-ring-text">{importProgress}%</div>
          </div>
          <div className="blk-progress-title">{t("bulkImport.importing")}</div>
          <div className="blk-progress-sub">{t("bulkImport.please_wait")}</div>
          <div className="blk-spinner" />
        </div>
      )}

      {/* Step 5: Complete */}
      {step === 5 && importResult && (
        <>
          <div className="blk-progress-card" style={{ marginBottom: 24 }}>
            <div style={{ width: 64, height: 64, borderRadius: '50%', margin: '0 auto 16px',
                         background: importResult.failedRows.length === 0 ? '#dcfce7' : importResult.created === 0 ? '#fee2e2' : '#fef3c7',
                         display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {importResult.failedRows.length === 0 ? <Check size={28} color="#16a34a" />
                : importResult.created === 0 ? <Xmark size={28} color="#ef4444" /> : <WarningCircle size={28} color="#d97706" />}
            </div>
            <div className="blk-progress-title">
              {importResult.failedRows.length === 0 ? t('bulkImport.import_complete')
                : importResult.created === 0 ? t('bulkImport.import_none', 'No orders were imported')
                : t('bulkImport.import_with_warnings')}
            </div>
            <div className="blk-progress-sub">
              {t('bulkImport.import_created_msg', { created: importResult.created, rows: csvRows.length, defaultValue: '{{created}} orders created from {{rows}} rows' })}
            </div>

            <div className="blk-stats-grid" style={{ marginTop: 24, maxWidth: 640, margin: '24px auto 0' }}>
              <div className="blk-stat-card success">
                <div className="blk-stat-card-row">
                  <div className="blk-stat-icon" style={{ background: '#dcfce7' }}><Check size={20} color="#16a34a" /></div>
                  <div><span className="blk-stat-val">{importResult.created}</span><span className="blk-stat-lbl">{t('bulkImport.created_label', 'CREATED')}</span></div>
                </div>
              </div>
              {importResult.failed > 0 && (
                <div className="blk-stat-card danger">
                  <div className="blk-stat-card-row">
                    <div className="blk-stat-icon" style={{ background: '#fee2e2' }}><Xmark size={20} color="#ef4444" /></div>
                    <div><span className="blk-stat-val">{importResult.failed}</span><span className="blk-stat-lbl">{t("bulkImport.failed")}</span></div>
                  </div>
                </div>
              )}
              {importResult.skipped > 0 && (
                <div className="blk-stat-card warning">
                  <div className="blk-stat-card-row">
                    <div className="blk-stat-icon" style={{ background: '#fef3c7' }}><WarningCircle size={20} color="#d97706" /></div>
                    <div><span className="blk-stat-val">{importResult.skipped}</span><span className="blk-stat-lbl">{t('bulkImport.skipped_label', 'SKIPPED (INVALID)')}</span></div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Failed / skipped rows */}
          {importResult.errors.length > 0 && (
            <div className="blk-failed-card">
              <div className="blk-failed-head">
                <div className="blk-failed-title">
                  <WarningCircle size={16} /> {t('bulkImport.failed_rows_title', { count: importResult.errors.length, defaultValue: 'Rows that need attention ({{count}})' })}
                </div>
                {importResult.failedRows.length > 0 && (
                  <button type="button" className="blk-btn-secondary" onClick={downloadFailedRows}>
                    <Download size={14} /> {t('bulkImport.download_failed', 'Download failed rows as CSV')}
                  </button>
                )}
              </div>
              <div className="blk-preview-wrap" style={{ maxHeight: 360, overflowY: 'auto', marginBottom: 0 }}>
                <table className="blk-preview-table blk-failed-table">
                  <thead>
                    <tr>
                      <th title={t('bulkImport.row_hint', 'Row number in your file (the header is row 1)')}>{t('bulkImport.row_col', 'Row')}</th>
                      <th>{t('bulkImport.fields.recipient_name')}</th>
                      <th>{t('bulkImport.result_col', 'Result')}</th>
                      <th>{t('bulkImport.error_col', 'Reason')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importResult.errors.map((err, i) => {
                      const first = err.rows?.[0];
                      const name = first && mapping.recipient_name ? first[mapping.recipient_name] : '';
                      const kind = err.skipped ? 'skipped' : err.rows ? 'failed' : 'warning';
                      return (
                        <tr key={i} className={kind === 'warning' ? 'blk-row-warn' : 'blk-row-invalid'}>
                          <td style={{ fontWeight: 600 }}>{err.row}</td>
                          <td>{name || '—'}</td>
                          <td>
                            <span className={kind === 'warning' ? 'blk-warning' : 'blk-invalid'}>
                              {kind === 'skipped' ? t('bulkImport.result_skipped', 'Skipped')
                                : kind === 'failed' ? t('bulkImport.result_failed', 'Not created')
                                : t('bulkImport.result_partial', 'Created with a problem')}
                            </span>
                          </td>
                          <td className="blk-error-cell">{err.error}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="blk-action-bar" style={{ justifyContent: 'center' }}>
            <button className="blk-btn-secondary" onClick={resetImport}>
              <RefreshDouble size={14} /> {t('bulkImport.import_more')}
            </button>
            <button className="blk-btn-primary" disabled={importResult.created === 0} onClick={() => window.location.href = '/orders'}>
              <Eye size={14} /> {t('bulkImport.view_orders')}
            </button>
          </div>
        </>
      )}

      <Toast toasts={toasts} />
    </div>
  );
}
