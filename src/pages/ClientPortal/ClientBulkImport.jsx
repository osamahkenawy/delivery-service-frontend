/* ══════════════════════════════════════════════════════════════
 * ClientBulkImport.jsx — CSV Bulk Order Import
 * Two steps: choosing a file parses it in the browser and shows a preview
 * (first rows, total count, the problems each row has — the same rules the
 * API applies); "Import N rows" then uploads the original file.
 * The API validates and inserts every row on its own and answers
 * { created, failed:[{row, line, error}], ... } — a bad row never aborts
 * the file, so the result can be a full, partial or total failure.
 * Delivery fees are not imported: the API prices every row from the
 * courier's pricing rules and returns each order's fee.
 * ══════════════════════════════════════════════════════════════ */
import { useState, useRef, useEffect, useMemo, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { pausedMessage } from '../../lib/merchantPause';
import { AuthContext } from '../../context/AuthContext';
import { Upload, Download, CheckCircle, WarningTriangle, XmarkCircle, NavArrowLeft, NavArrowRight, Page } from 'iconoir-react';
import { isRtlLang } from '../../lib/rtl';
import './ClientPages.css';
import './ClientBulkImport.css';
import { PAY_METHODS } from '../../lib/paymentMethods';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const MAX_FILE_MB = 5;
const PREVIEW_ROWS = 20;

/* ── Limits + rules mirrored from the API (client-portal.js → parseCsv / validateBulkRow).
 * Keep in step with the backend: the preview promises which rows will be imported. */
const MAX_ROWS = 1000;
const MAX_PACKAGES_PER_ROW = 100;
const MAX_PACKAGES_PER_FILE = 5000;
const REQUIRED_COLUMNS = ['recipient_name', 'recipient_phone', 'recipient_address'];
const TEXT_LIMITS = { recipient_name: 255, recipient_address: 1000, recipient_area: 100, recipient_emirate: 100,
  sender_name: 255, sender_address: 1000, description: 2000, notes: 2000, recipient_email: 255 };
const ENUMS = {
  order_type:     ['standard', 'express', 'same_day', 'scheduled', 'return'],
  category:       ['parcel', 'document', 'food', 'grocery', 'medicine', 'electronics', 'fragile', 'other'],
  payment_method: PAY_METHODS,
};
const NUMBERS = {
  cod_amount:     { max: 99999999 },
  weight_kg:      { max: 99999 },
  packages_count: { max: MAX_PACKAGES_PER_ROW, integer: true },
};
/* Optional drop-off pin (both or neither): lets the fee use the zone and distance */
const COORDS = { recipient_lat: 90, recipient_lng: 180 };
/* Columns the API reads, in the order the preview shows them. Anything else is ignored. */
const KNOWN_COLUMNS = [
  'recipient_name', 'recipient_phone', 'recipient_address', 'recipient_area', 'recipient_emirate', 'recipient_email',
  'recipient_lat', 'recipient_lng', 'payment_method', 'cod_amount', 'packages_count',
  'order_type', 'category', 'weight_kg', 'sender_name', 'sender_phone', 'sender_address', 'description', 'notes',
];
/* Columns a merchant may expect to set but the API ignores: fees come from the courier's pricing rules */
const FEE_COLUMNS = ['delivery_fee', 'discount'];

/* Localized label for each CSV column, so problem messages read "Recipient Phone
 * (recipient_phone)" in the merchant's language instead of a bare column id. Reuses the
 * dispatch importer's field labels (bulkImport.fields.*) and, where that list has no
 * entry, the order form / orders table labels. [i18n key, English default] */
const COLUMN_LABELS = {
  recipient_name:    ['bulkImport.fields.recipient_name', 'Recipient Name'],
  recipient_phone:   ['bulkImport.fields.recipient_phone', 'Recipient Phone'],
  recipient_address: ['bulkImport.fields.recipient_address', 'Recipient Address'],
  recipient_area:    ['bulkImport.fields.recipient_area', 'Area / District'],
  recipient_emirate: ['bulkImport.fields.recipient_emirate', 'Emirate / City'],
  recipient_email:   ['orders.form.recipient_email', 'Recipient Email'],
  recipient_lat:     ['orders.packages.lat', 'Latitude'],
  recipient_lng:     ['orders.packages.lng', 'Longitude'],
  payment_method:    ['bulkImport.fields.payment_method', 'Payment Method'],
  cod_amount:        ['bulkImport.fields.cod_amount', 'COD Amount'],
  packages_count:    ['orders.table.packages', 'Packages'],
  order_type:        ['bulkImport.fields.order_type', 'Order Type'],
  category:          ['bulkImport.fields.category', 'Category'],
  weight_kg:         ['bulkImport.fields.weight_kg', 'Weight (kg)'],
  sender_name:       ['bulkImport.fields.sender_name', 'Sender Name'],
  sender_phone:      ['bulkImport.fields.sender_phone', 'Sender Phone'],
  sender_address:    ['bulkImport.fields.sender_address', 'Sender Address'],
  description:       ['bulkImport.fields.description', 'Description'],
  notes:             ['bulkImport.fields.notes', 'Notes'],
};

/** "Recipient Phone (recipient_phone)" — the localized label plus the column id the merchant
 * has in their file. The id is wrapped in Unicode isolates (FSI…PDI) so it stays in one
 * piece inside RTL sentences. */
function columnLabel(col, t) {
  const [key, fallback] = COLUMN_LABELS[col] || [];
  if (!key) return col;
  return t('merchant.bulkImport.field_with_column', '{{label}} ({{column}})', {
    label: t(key, fallback), column: `\u2068${col}\u2069`,
  });
}

/** "a, b and c" in the UI language (falls back to a plain comma list). */
function listOf(items, lang) {
  try { return new Intl.ListFormat(lang, { style: 'long', type: 'conjunction' }).format(items); }
  catch { return items.join(', '); }
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/* RFC 4180 parser, identical to the API's so rows and line numbers match the import result:
 * quoted fields may hold commas, "" escapes and line breaks; blank records are dropped.
 * Returns [{ cells: [...], line: <1-based line in the file where the record starts> }]. */
function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const records = [];
  let cells = [], field = '', inQuotes = false, line = 1, recordLine = 1;
  const endField = () => { cells.push(field); field = ''; };
  const endRecord = () => { endField(); records.push({ cells, line: recordLine }); cells = []; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else {
        if (c === '\n') line++;
        field += c;
      }
    } else if (c === '"' && field === '') {
      inQuotes = true;
    } else if (c === ',') {
      endField();
    } else if (c === '\n') {
      endRecord(); line++; recordLine = line;
    } else if (c !== '\r') {
      field += c;
    }
  }
  if (field !== '' || cells.length) endRecord();
  return records.filter(r => r.cells.some(v => v.trim() !== ''));
}

/* "Recipient Name" and recipient_name both work (same normalisation as the API) */
const normalizeHeader = (h) => h.trim().toLowerCase().replace(/['"]/g, '').replace(/\s+/g, '_');

/** Every problem the API would reject this row for, as [{ field, message }]. */
function rowIssues(row, t) {
  const issues = [];
  const add = (field, key, fallback, opts = {}) =>
    issues.push({ field, message: t(`merchant.bulkImport.issue.${key}`, { field: columnLabel(field, t), defaultValue: fallback, ...opts }) });

  REQUIRED_COLUMNS.forEach(k => { if (!row[k]) add(k, 'required', '{{field}} is missing'); });
  Object.entries(TEXT_LIMITS).forEach(([k, max]) => {
    if (row[k] && row[k].length > max) add(k, 'too_long', '{{field}} is too long (max {{max}} characters)', { max });
  });
  ['recipient_phone', 'sender_phone'].forEach(k => {
    if (!row[k]) return;
    const digits = row[k].replace(/\D/g, '').length;
    if (digits < 7 || digits > 15) add(k, 'phone', '{{field}} must contain 7 to 15 digits');
  });
  if (row.recipient_email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(row.recipient_email)) {
    add('recipient_email', 'email', '{{field}} is not a valid email address');
  }
  Object.entries(ENUMS).forEach(([k, allowed]) => {
    if (row[k] && !allowed.includes(row[k].toLowerCase().replace(/[\s-]+/g, '_'))) {
      add(k, 'invalid_value', '{{field}} “{{value}}” is not allowed. Use one of: {{allowed}}', { value: row[k], allowed: allowed.join(', ') });
    }
  });
  Object.entries(NUMBERS).forEach(([k, { max, integer }]) => {
    if (!row[k]) return;
    const n = Number(row[k].replace(/,/g, ''));
    if (!Number.isFinite(n) || n < 0) add(k, 'not_number', '{{field}} must be a number of 0 or more');
    else if (integer && !Number.isInteger(n)) add(k, 'not_whole', '{{field}} must be a whole number');
    else if (n > max) add(k, 'too_big', '{{field}} cannot be more than {{max}}', { max });
  });
  Object.entries(COORDS).forEach(([k, max]) => {
    if (!row[k]) return;
    const n = Number(row[k]);
    if (!Number.isFinite(n) || Math.abs(n) > max) add(k, 'coordinate', '{{field}} must be a number between -{{max}} and {{max}}', { max });
  });
  if (!row.recipient_lat !== !row.recipient_lng) {
    add(row.recipient_lat ? 'recipient_lng' : 'recipient_lat', 'pin_pair', '{{field}} is missing. Set both the drop-off latitude and longitude, or leave both empty.');
  }
  return issues;
}

/** Parse + check a whole file. Returns { error } when the API would refuse the file, else the preview. */
function analyzeCsv(text, t, lang) {
  const records = parseCsv(text);
  if (records.length < 2) {
    return { error: t('merchant.bulkImport.no_data_rows', 'This file has no order rows — it needs a header row plus at least one row of data.') };
  }
  const header = records[0].cells.map(normalizeHeader);
  const missingCols = REQUIRED_COLUMNS.filter(c => !header.includes(c));
  if (missingCols.length) {
    return { error: t('merchant.bulkImport.missing_columns', 'The header row is missing required column(s): {{columns}}. Download the template to see the expected columns.', { columns: listOf(missingCols.map(c => columnLabel(c, t)), lang) }) };
  }
  const total = records.length - 1;
  if (total > MAX_ROWS) {
    return { error: t('merchant.bulkImport.too_many_rows', 'This file has {{count}} rows (max {{max}}). Split it and import it in parts.', { count: total, max: MAX_ROWS }) };
  }

  let totalPackages = 0;
  const rows = records.slice(1).map((rec, i) => {
    const values = {};
    header.forEach((h, idx) => { values[h] = (rec.cells[idx] ?? '').trim(); });
    const issues = rowIssues(values, t);
    if (!issues.length) {
      const n = Number((values.packages_count || '').replace(/,/g, ''));
      totalPackages += Math.max(1, n || 1);
    }
    return { index: i + 1, line: rec.line, values, issues, errorFields: new Set(issues.map(x => x.field)) };
  });
  if (totalPackages > MAX_PACKAGES_PER_FILE) {
    return { error: t('merchant.bulkImport.too_many_packages', 'This file would create {{count}} packages (max {{max}} per file). Split it and import it in parts.', { count: totalPackages, max: MAX_PACKAGES_PER_FILE }) };
  }

  const columns = KNOWN_COLUMNS.filter(c => header.includes(c));
  const unread = records[0].cells.map((raw, i) => ({ raw: raw.trim(), col: header[i] })).filter(h => h.raw && !KNOWN_COLUMNS.includes(h.col));
  const ignored = [...new Set(unread.filter(h => !FEE_COLUMNS.includes(h.col)).map(h => h.raw))];
  const feeIgnored = [...new Set(unread.filter(h => FEE_COLUMNS.includes(h.col)).map(h => h.raw))];
  const invalid = rows.filter(r => r.issues.length).length;
  return { rows, columns, ignored, feeIgnored, total, invalid, valid: total - invalid };
}

export default function ClientBulkImport() {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const numLocale = `${String(i18n.language || 'en').split('-')[0]}-u-nu-latn`;
  const money = (v) => `${cur} ${(parseFloat(v) || 0).toLocaleString(numLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const isRTL = isRtlLang(i18n.language);
  const [loading, setLoading] = useState(false);
  const [reading, setReading] = useState(false);
  const [result, setResult]   = useState(null);
  const [error, setError]     = useState('');
  const [preview, setPreview] = useState(null);   // { file, rows, columns, ignored, total, valid, invalid }
  const [issuesOnly, setIssuesOnly] = useState(false);
  const fileRef = useRef(null);
  const previewHeadingRef = useRef(null);
  const resultRef = useRef(null);

  // Move focus with the step (the button that was pressed unmounts): onto the preview
  // heading, the import result, or back to the file picker.
  const step = preview ? 'preview' : 'select';
  const prevStep = useRef(step);
  useEffect(() => {
    if (prevStep.current === step) return;
    prevStep.current = step;
    if (step === 'preview') previewHeadingRef.current?.focus();
    else (resultRef.current || fileRef.current)?.focus();
  }, [step]);

  // Re-analyze the open preview when the UI language changes so row messages follow it.
  const lang = i18n.resolvedLanguage || i18n.language;
  useEffect(() => {
    setPreview(p => {
      if (!p?.text) return p;
      const analysis = analyzeCsv(p.text, t, lang);
      return analysis.error ? p : { ...p, ...analysis };
    });
  }, [lang, t]);

  const clearInput = () => { if (fileRef.current) fileRef.current.value = ''; };

  const onFileChange = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    setError('');
    if (!/\.csv$/i.test(file.name)) {
      clearInput();
      return setError(t('merchant.bulkImport.not_csv', 'Only .csv files can be imported. Save your spreadsheet as CSV and try again.'));
    }
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      clearInput();
      return setError(t('merchant.bulkImport.too_large', 'File is too large (max {{mb}} MB). Split it and import it in parts.', { mb: MAX_FILE_MB }));
    }
    setReading(true);
    try {
      const text = await file.text();
      const analysis = analyzeCsv(text, t, lang);
      if (analysis.error) {
        clearInput();
        setError(analysis.error);
        return;
      }
      setResult(null);
      setIssuesOnly(false);
      setPreview({ file, text, ...analysis });
    } catch {
      clearInput();
      setError(t('merchant.bulkImport.read_failed', 'Could not read the file — please try again.'));
    } finally {
      setReading(false);
    }
  };

  const backToSelect = () => { setPreview(null); setError(''); };

  const handleUpload = async () => {
    const file = preview?.file;
    if (!file) return;
    setError('');
    setLoading(true);

    try {
      const token = localStorage.getItem('crm_token');
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch(`${API_URL}/client-portal/bulk-import`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        credentials: 'include',
        body: formData,
      });
      if (res.status === 401) { window.location.href = '/merchant/login'; return; }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const created = Number(data.created ?? data.data?.created ?? 0);
        // The API's row errors are English and name raw column ids; the preview already
        // checked the same rules per line, so show its localized messages where it has them.
        const localized = new Map(preview.rows.filter(r => r.issues.length)
          .map(r => [r.line, r.issues.map(x => x.message).join(' · ')]));
        const failed = Array.isArray(data.failed)
          ? data.failed.map(f => ({ row: f.row, line: f.line ?? f.row, error: localized.get(f.line) || f.error || f.message || '' }))
          : (data.data?.errors || []).map(f => ({ row: null, line: f.row, error: f.message || '' }));
        // The fee the API priced each created order at (fee_source 'none': the courier sets it)
        const priced = Array.isArray(data.results) ? data.results.filter(r => r.success && r.delivery_fee !== undefined) : [];
        setResult({ created, failed, priced, total: Number(data.total ?? created + failed.length), fileName: file.name, waiting: Number(data.waiting_ok) || 0 });
        setPreview(null);
      } else if (data.code === 'ORDERS_PAUSED') {
        // The courier paused new orders from this merchant (release 1.8d-b1): nothing from the file was saved
        setError(pausedMessage(t, data, i18n.resolvedLanguage || i18n.language));
      } else if (data.code === 'ORDER_LIMIT_REACHED') {
        // The courier's plan has a monthly order limit; nothing from the file was saved
        setError(data.remaining > 0 && data.valid_rows
          ? t('merchant.bulkImport.order_limit_partial', 'This file has {{rows}} orders, but your delivery company can take only {{remaining}} more this month. Import fewer rows, or contact them.', { rows: data.valid_rows, remaining: data.remaining })
          : t('merchant.order_limit_reached', 'Your delivery company has reached its monthly order limit, so new orders can’t be created right now. Please contact them.'));
      } else {
        setError(data.message || t('merchant.bulkImport.upload_failed', 'Upload failed. Check your connection and try again.'));
      }
    } catch {
      setError(t('merchant.bulkImport.upload_failed', 'Upload failed. Check your connection and try again.'));
    } finally {
      setLoading(false);
    }
  };

  const downloadTemplate = () => {
    const csv = 'recipient_name,recipient_phone,recipient_address,recipient_area,recipient_emirate,recipient_lat,recipient_lng,payment_method,cod_amount,description,notes,packages_count\n';
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'order_import_template.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  const downloadFailedRows = () => {
    if (!result?.failed?.length) return;
    const lines = ['line,row,error', ...result.failed.map(f => [f.line, f.row ?? '', f.error].map(csvCell).join(','))];
    const blob = new Blob(['﻿' + lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'import_failed_rows.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  const failedCount = result?.failed?.length || 0;
  const pricedRows = result?.priced || [];
  const unpricedCount = pricedRows.filter(r => r.fee_source === 'none').length;

  const shownRows = useMemo(() => {
    if (!preview) return [];
    return (issuesOnly ? preview.rows.filter(r => r.issues.length) : preview.rows).slice(0, PREVIEW_ROWS);
  }, [preview, issuesOnly]);
  const listTotal = preview ? (issuesOnly ? preview.invalid : preview.total) : 0;

  const errorAlert = error && (
    <div className="ca-alert ca-alert-error" role="alert" style={{ marginTop: 12 }}>
      <WarningTriangle width={16} height={16} aria-hidden="true" />{error}
    </div>
  );

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title">{t('merchant.bulkImport.title', 'Bulk Import Orders')}</h1>
        <button type="button" className="cp-btn cp-btn-outline" onClick={downloadTemplate}>
          <Download width={16} height={16} aria-hidden="true" /> {t('merchant.bulkImport.downloadTemplate', 'Download Template')}
        </button>
      </div>

      <ol className="cbi-steps" aria-label={t('merchant.bulkImport.steps_label', 'Import steps')}>
        <li className={step === 'select' ? 'active' : 'done'} aria-current={step === 'select' ? 'step' : undefined}>
          <span className="cbi-step-num" aria-hidden="true">1</span>{t('merchant.bulkImport.step_choose', 'Choose file')}
        </li>
        <li className={step === 'preview' ? 'active' : ''} aria-current={step === 'preview' ? 'step' : undefined}>
          <span className="cbi-step-num" aria-hidden="true">2</span>{t('merchant.bulkImport.step_review', 'Review & import')}
        </li>
      </ol>

      {step === 'select' && (
        <div className="cp-card" style={{ maxWidth: 600 }}>
          <h3 className="cp-card-title">{t('merchant.bulkImport.uploadCsv', 'Upload CSV File')}</h3>
          <p className="cp-detail-sub" style={{ marginBottom: 16 }}>
            {t('merchant.bulkImport.required_columns', 'Required columns:')} <code>recipient_name</code>, <code>recipient_phone</code>, <code>recipient_address</code>.
            {' '}{t('merchant.bulkImport.optional_columns', 'Optional:')} <code>recipient_area</code>, <code>recipient_emirate</code>, <code>recipient_lat</code>, <code>recipient_lng</code>, <code>payment_method</code>, <code>cod_amount</code>, <code>description</code>, <code>notes</code>, <code>packages_count</code>.
            <br /><small style={{ color: '#64748b' }}>{t('merchant.bulkImport.fees_hint', "Delivery fees are calculated automatically from the courier's price list.")}</small>
            <br /><small style={{ color: '#64748b' }}>{t('merchant.bulkImport.pin_hint', 'Add recipient_lat and recipient_lng (the drop-off location) so the fee can include zone and distance pricing.')}</small>
            <br /><small style={{ color: '#64748b' }}>{t('merchant.bulkImport.packages_hint', 'Set packages_count above 1 to create several packages, each with its own barcode, for one order.')}</small>
            <br /><small style={{ color: '#64748b' }}>{t('merchant.bulkImport.limits_hint', 'Up to {{rows}} rows and {{mb}} MB per file. Rows with problems are skipped and listed after the import; the other rows are still imported.', { rows: MAX_ROWS, mb: MAX_FILE_MB })}</small>
            <br /><small style={{ color: '#64748b' }}>{t('merchant.bulkImport.preview_hint', 'You will see a preview of your rows, with any problems marked, before anything is imported.')}</small>
          </p>

          <div className={`cp-upload-zone cbi-zone${reading ? ' cbi-zone-busy' : ''}`}>
            {reading
              ? <span className="cp-spinner" style={{ width: 28, height: 28, borderWidth: 3, display: 'inline-block' }} aria-hidden="true" />
              : <Upload width={32} height={32} style={{ color: '#94a3b8' }} aria-hidden="true" />}
            <p>{reading
              ? t('merchant.bulkImport.reading', 'Checking your file…')
              : t('merchant.bulkImport.drop_hint', 'Drag & drop or click to select a CSV file')}</p>
            <input
              type="file" accept=".csv,text/csv" ref={fileRef} className="cp-file-input"
              onChange={onFileChange} disabled={reading}
              aria-label={t('merchant.bulkImport.choose_file', 'Choose a CSV file to import')}
            />
          </div>

          {errorAlert}

          {result && (
            <div className="cp-import-result" style={{ marginTop: 24, outline: 'none' }} aria-live="polite" ref={resultRef} tabIndex={-1}>
              {result.created > 0 && failedCount === 0 && (
                <div className="ca-alert ca-alert-success" role="status">
                  <CheckCircle width={16} height={16} aria-hidden="true" />
                  <span>{t('merchant.bulkImport.created', { count: result.created, defaultValue: '{{count}} orders created successfully' })}</span>
                </div>
              )}
              {/* Over the credit limit (release 1.8d-b2): some wait for the courier's OK */}
              {result.waiting > 0 && (
                <div className="ca-alert ca-alert-warning" role="status">
                  <WarningTriangle width={16} height={16} aria-hidden="true" />
                  <span>{t('merchantCredit.portal_upload_waiting', { count: result.waiting, company: tenant?.name || t('merchantPause.portal_your_courier', 'Your delivery company'), defaultValue: '{{count}} of them go over your credit limit, so they wait for {{company}}’s OK before they get a driver.' })}</span>
                </div>
              )}
              {result.created > 0 && failedCount > 0 && (
                <div className="ca-alert ca-alert-warning" role="status">
                  <WarningTriangle width={16} height={16} aria-hidden="true" />
                  <span>{t('merchant.bulkImport.partial', '{{created}} of {{total}} rows imported. {{failed}} rows were not imported — fix them and import only those rows again.', { created: result.created, total: result.total, failed: failedCount })}</span>
                </div>
              )}
              {result.created === 0 && (
                <div className="ca-alert ca-alert-error" role="alert">
                  <XmarkCircle width={16} height={16} aria-hidden="true" />
                  <span>{failedCount > 0
                    ? t('merchant.bulkImport.none_imported', 'No orders were imported. Every row has a problem — see the list below.')
                    : t('merchant.bulkImport.no_rows', 'No orders were imported. The file has no data rows.')}</span>
                </div>
              )}

              {unpricedCount > 0 && (
                <p style={{ fontSize: 12, color: '#92400e', margin: '12px 0 0' }}>
                  {t('merchant.bulkImport.fees_unpriced', {
                    count: unpricedCount,
                    defaultValue_one: '{{count}} order has no price yet: the courier will set its delivery fee.',
                    defaultValue: '{{count}} orders have no price yet: the courier will set their delivery fees.',
                  })}
                </p>
              )}
              {pricedRows.length > 0 && (
                <details style={{ marginTop: 12 }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>
                    {t('merchant.bulkImport.fees_total', 'Delivery fees: {{total}} in total', {
                      total: money(pricedRows.reduce((a, r) => a + (parseFloat(r.delivery_fee) || 0), 0)),
                    })}
                  </summary>
                  <ul style={{ fontSize: 12, color: '#64748b', paddingInlineStart: 20, maxHeight: 280, overflowY: 'auto', marginTop: 8 }}>
                    {pricedRows.map(r => (
                      <li key={r.row}>{t('merchant.bulkImport.fee_line', 'Line {{line}} ({{order}}): {{fee}}', {
                        line: r.line, order: r.order_number,
                        fee: r.fee_source === 'none' ? t('merchant.bulkImport.fee_by_courier', 'set by the courier') : money(r.delivery_fee),
                      })}</li>
                    ))}
                  </ul>
                </details>
              )}

              {failedCount > 0 && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <p style={{ fontWeight: 600, color: '#ef4444', fontSize: 13, margin: 0 }}>
                      {t('merchant.bulkImport.errors', { count: failedCount, defaultValue: '{{count}} errors' })}
                    </p>
                    <button type="button" className="cp-btn cp-btn-outline" onClick={downloadFailedRows} style={{ padding: '6px 12px', fontSize: 12 }}>
                      <Download width={14} height={14} aria-hidden="true" /> {t('merchant.bulkImport.download_failed', 'Download failed rows (CSV)')}
                    </button>
                  </div>
                  <ul style={{ fontSize: 12, color: '#64748b', paddingInlineStart: 20, maxHeight: 280, overflowY: 'auto', marginTop: 8 }}>
                    {result.failed.map((f, i) => (
                      <li key={i}>{t('merchant.bulkImport.line_error', 'Line {{line}}: {{error}}', { line: f.line, error: f.error })}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {step === 'preview' && (
        <div className="cp-card cbi-preview">
          <h3 className="cp-card-title cbi-preview-title" ref={previewHeadingRef} tabIndex={-1}>
            {t('merchant.bulkImport.preview_title', 'Check your rows before importing')}
          </h3>
          <p className="cbi-file-name">
            <Page width={14} height={14} aria-hidden="true" />
            <bdi>{preview.file.name}</bdi>
          </p>

          <dl className="cbi-stats">
            <div className="cbi-stat">
              <dt>{t('merchant.bulkImport.stat_total', 'Rows in file')}</dt>
              <dd>{preview.total}</dd>
            </div>
            <div className="cbi-stat ok">
              <dt>{t('merchant.bulkImport.stat_ready', 'Ready to import')}</dt>
              <dd>{preview.valid}</dd>
            </div>
            <div className={`cbi-stat${preview.invalid ? ' bad' : ''}`}>
              <dt>{t('merchant.bulkImport.stat_problems', 'Have problems')}</dt>
              <dd>{preview.invalid}</dd>
            </div>
          </dl>

          {preview.invalid > 0 && (
            <div className="ca-alert ca-alert-warning cbi-note" role="status">
              <WarningTriangle width={16} height={16} aria-hidden="true" />
              <span>{preview.valid > 0
                ? t('merchant.bulkImport.skip_note', {
                    count: preview.invalid, valid: preview.valid,
                    defaultValue_one: '{{count}} row has a problem and will be skipped. Fix it in your file and choose it again, or import the {{valid}} ready rows now.',
                    defaultValue: '{{count}} rows have problems and will be skipped. Fix them in your file and choose it again, or import the {{valid}} ready rows now.',
                  })
                : t('merchant.bulkImport.all_invalid_note', 'Every row has a problem, so nothing can be imported yet. Fix the rows marked below and choose the file again.')}</span>
            </div>
          )}
          {preview.ignored.length > 0 && (
            <p className="cbi-ignored">
              {t('merchant.bulkImport.ignored_columns', 'These columns are not recognised and will be ignored:')}{' '}
              {preview.ignored.map((c, i) => <span key={c}>{i > 0 && ', '}<code>{c}</code></span>)}
            </p>
          )}
          {preview.feeIgnored?.length > 0 && (
            <p className="cbi-ignored">
              {t('merchant.bulkImport.fee_columns_ignored', "Delivery fees are calculated from the courier's price list, so these columns will be ignored:")}{' '}
              {preview.feeIgnored.map((c, i) => <span key={c}>{i > 0 && ', '}<code>{c}</code></span>)}
            </p>
          )}

          <div className="cbi-toolbar">
            <p className="cbi-caption" aria-live="polite">
              {listTotal > PREVIEW_ROWS
                ? t('merchant.bulkImport.preview_caption', 'Showing the first {{shown}} of {{total}} rows', { shown: shownRows.length, total: listTotal })
                : t('merchant.bulkImport.preview_caption_all', 'Showing all {{total}} rows', { total: listTotal })}
            </p>
            {preview.invalid > 0 && (
              <div className="cbi-seg" role="group" aria-label={t('merchant.bulkImport.preview_filter', 'Rows to show')}>
                <button type="button" className={!issuesOnly ? 'active' : ''} aria-pressed={!issuesOnly} onClick={() => setIssuesOnly(false)}>
                  {t('merchant.bulkImport.filter_all', 'All rows ({{count}})', { count: preview.total })}
                </button>
                <button type="button" className={issuesOnly ? 'active' : ''} aria-pressed={issuesOnly} onClick={() => setIssuesOnly(true)}>
                  {t('merchant.bulkImport.filter_issues', 'With problems ({{count}})', { count: preview.invalid })}
                </button>
              </div>
            )}
          </div>

          <div className="cp-table-wrap cbi-table-wrap">
            <table className="cp-table cbi-table">
              <caption className="sr-only">{t('merchant.bulkImport.preview_title', 'Check your rows before importing')}</caption>
              <thead>
                <tr>
                  <th scope="col" title={t('merchant.bulkImport.line_hint', 'Line number in your file (the header is line 1)')}>
                    {t('merchant.bulkImport.col_line', 'Line')}
                  </th>
                  <th scope="col">{t('merchant.bulkImport.col_status', 'Status')}</th>
                  {preview.columns.map(c => <th scope="col" key={c} className="cbi-col-name">{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {shownRows.map(r => {
                  const bad = r.issues.length > 0;
                  return (
                    <tr key={r.index} className={bad ? 'cbi-row-bad' : ''}>
                      <td className="cbi-line">{r.line}</td>
                      <td className="cbi-status">
                        {bad
                          ? <span className="cp-badge cp-badge-error"><XmarkCircle width={12} height={12} aria-hidden="true" /> {t('merchant.bulkImport.will_skip', 'Will be skipped')}</span>
                          : <span className="cp-badge cp-badge-success"><CheckCircle width={12} height={12} aria-hidden="true" /> {t('merchant.bulkImport.ready', 'Ready')}</span>}
                        {bad && (
                          <ul className="cbi-issues">
                            {r.issues.map((x, k) => <li key={k}>{x.message}</li>)}
                          </ul>
                        )}
                      </td>
                      {preview.columns.map(c => {
                        const v = r.values[c];
                        const cellBad = r.errorFields.has(c);
                        return (
                          <td key={c} className={cellBad ? 'cbi-cell-bad' : ''} title={v || undefined}>
                            {v ? <bdi>{v}</bdi> : (cellBad
                              ? <em className="cbi-empty">{t('merchant.bulkImport.empty_cell', '(empty)')}</em>
                              : <span className="cbi-dash" aria-hidden="true">—</span>)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {listTotal > PREVIEW_ROWS && (
            <p className="cbi-more">
              {t('merchant.bulkImport.more_rows', {
                count: listTotal - PREVIEW_ROWS,
                defaultValue_one: '{{count}} more row is not shown here; it is checked the same way and included in the counts above.',
                defaultValue: '{{count}} more rows are not shown here; they are checked the same way and included in the counts above.',
              })}
            </p>
          )}

          {errorAlert}

          <div className="cbi-actions">
            <button type="button" className="cp-btn cp-btn-outline" onClick={backToSelect} disabled={loading}>
              {isRTL ? <NavArrowRight width={16} height={16} aria-hidden="true" /> : <NavArrowLeft width={16} height={16} aria-hidden="true" />}
              {t('merchant.bulkImport.choose_another', 'Choose another file')}
            </button>
            <button type="button" className="cp-btn cp-btn-primary" onClick={handleUpload} disabled={loading || preview.valid === 0}>
              {loading
                ? <><span className="cp-spinner" style={{ width: 18, height: 18, borderWidth: 2 }} aria-hidden="true" /> {t('merchant.bulkImport.importing', 'Importing…')}</>
                : <><Upload width={16} height={16} aria-hidden="true" /> {t('merchant.bulkImport.import_n', { count: preview.valid, defaultValue_one: 'Import {{count}} row', defaultValue: 'Import {{count}} rows' })}</>}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
