/**
 * Google Sheets (release I2, docs/integrations-2026-11/PLAN.md I-D17 to I-D20). The company shares its sheet with Traseallo's
 * Google address as Editor and pastes the link; Traseallo reads it (POST /store-integrations/sheets/check), the columns are
 * matched once (the same names as Upload orders, English and Arabic), and new rows become orders every 2 minutes. The order
 * number, status and tracking link are written back into 3 columns at the end of the sheet.
 *   SheetsConnectDialog  share, paste, read, match, owner, auto or review, status language, old rows → POST /store-integrations/sheets
 *   SheetColumns         the column matching table (also on the store page's Settings)
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, Copy, Check, Download } from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';
import { matchColumns, downloadCSV } from '../../lib/sheets';
import { ORDER_FIELDS } from '../imports/UploadOrdersWindow';
import { usePickupPlaces } from '../warehouses/pickupPlaces';
import { providerOf } from './catalog';
import { errorText } from './integrationText';
import { MerchantPicker } from './ConnectStoreDialog';

// The fields a sheet can fill (backend lib/integrations/sheets.js SHEET_FIELDS), required first
const KEYS = ['recipient_name', 'recipient_phone', 'recipient_address', 'recipient_area', 'recipient_emirate', 'cod_amount', 'payment_method',
  'reference', 'description', 'special_instructions', 'recipient_phone_alt', 'weight_kg', 'latitude', 'longitude'];
const REQUIRED = ['recipient_name', 'recipient_phone', 'recipient_address'];
export const SHEET_FIELDS = KEYS.map((k) => ORDER_FIELDS.find((f) => f.key === k)).filter(Boolean)
  .map((f) => ({ ...f, required: REQUIRED.includes(f.key) }));

export function useFieldLabel() {
  const { t } = useTranslation();
  return (f) => t(`imports.orders.f.${f.key}`, f.label);
}

/** Guessed matches: the field names and aliases, and their names in the reader's language */
export function guessColumns(headers, label) {
  return matchColumns(headers, SHEET_FIELDS.map((f) => ({ ...f, aliases: [...(f.aliases || []), label(f)] })));
}

// Traseallo's own 3 columns (backend OUR_HEADERS) are never a source
const OURS = ['traseallo order', 'traseallo status', 'tracking link'];
export const sourceHeaders = (headers) => headers.filter((h) => h && !OURS.includes(String(h).trim().toLowerCase()));

export function SheetColumns({ headers: all, sample = [], value, onChange }) {
  const { t } = useTranslation();
  const label = useFieldLabel();
  const first = sample[0] || [];
  const headers = sourceHeaders(all);
  return (
    <table className="ig-table ig-cols-table">
      <thead><tr>
        <th>{t('integ.sheets.col_field', 'Traseallo field')}</th>
        <th>{t('integ.sheets.col_column', 'Column in your sheet')}</th>
        <th>{t('integ.sheets.col_example', 'Example')}</th>
      </tr></thead>
      <tbody>
        {SHEET_FIELDS.map((f) => {
          const h = value[f.key] || '';
          const ex = h ? first[all.indexOf(h)] || '' : '';
          return (
            <tr key={f.key}>
              <td>{label(f)}{f.required && <span className="ig-req" aria-hidden="true"> *</span>}</td>
              <td>
                <div className="ig-input ig-input-sm">
                  <select value={h} aria-label={label(f)} onChange={(e) => onChange({ ...value, [f.key]: e.target.value || undefined })}>
                    <option value="">{f.required ? t('integ.sheets.choose', 'Choose a column') : t('integ.sheets.none', 'Not in the sheet')}</option>
                    {headers.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </div>
              </td>
              <td className="ig-muted" dir="auto">{ex}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function SheetsConnectDialog({ email, usage, onClose, onConnected }) {
  const { t } = useTranslation();
  const label = useFieldLabel();
  const meta = providerOf('sheets');
  const [url, setUrl] = useState('');
  const [read, setRead] = useState(null);
  const [columns, setColumns] = useState({});
  const [owner, setOwner] = useState('merchant');
  const [merchant, setMerchant] = useState(null);
  const [place, setPlace] = useState('');
  const [mode, setMode] = useState('auto');
  const [lang, setLang] = useState(document.documentElement.lang?.startsWith('ar') ? 'ar' : 'en');
  const [bring, setBring] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const places = usePickupPlaces(owner === 'company');
  const dialogRef = useModalA11y(true, onClose, { closeOnEsc: !busy });

  const readSheet = async (tab) => {
    if (!url.trim() || busy) return;
    setBusy('read'); setError('');
    const r = await api.post('/store-integrations/sheets/check', { url: url.trim(), ...(tab ? { tab } : {}) }).catch(() => null);
    setBusy('');
    if (!r?.success) { setRead(null); setError(errorText(t, r?.code, r?.message)); return; }
    setRead(r.data);
    setColumns(guessColumns(sourceHeaders(r.data.headers), label));
  };
  const missing = useMemo(() => REQUIRED.filter((k) => !columns[k]), [columns]);
  const ready = read && !missing.length && (owner === 'company' || merchant);

  const connect = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy('connect'); setError('');
    const r = await api.post('/store-integrations/sheets', {
      url: url.trim(), tab: read.tab, columns, mode, lang, bring_existing: bring,
      client_id: owner === 'merchant' ? merchant?.id : null,
      pickup_warehouse_id: owner === 'company' && place ? Number(place) : null,
    }).catch(() => null);
    setBusy('');
    if (!r?.success) { setError(errorText(t, r?.code, r?.message)); return; }
    onConnected?.(r.data);
  };
  const copyEmail = async () => {
    try { await navigator.clipboard.writeText(email || ''); } catch { /* the address is shown to copy by hand */ }
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  };
  const template = () => {
    const keys = ['reference', 'recipient_name', 'recipient_phone', 'recipient_address', 'recipient_area', 'recipient_emirate', 'cod_amount', 'payment_method', 'description', 'special_instructions'];
    downloadCSV('traseallo-orders-sheet.csv', [keys.map((k) => label(SHEET_FIELDS.find((f) => f.key === k)))]);
  };

  return (
    <div className="ig-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form ref={dialogRef} className="ig-dialog" role="dialog" aria-modal="true" aria-labelledby="ig-sheets-title" onSubmit={connect}>
        <div className="ig-dlg-head">
          <img className="ig-logo" src={meta?.logo} alt="" />
          <div>
            <h2 id="ig-sheets-title">{t('integ.sheets.title', 'Connect a Google sheet')}</h2>
            <p>{t('integ.sheets.sub', 'New rows become orders every 2 minutes. Traseallo writes the order number, status and tracking link back into the sheet.')}</p>
          </div>
          <button type="button" className="ig-btn quiet small ig-x" onClick={onClose} disabled={!!busy} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </div>

        <ol className="ig-steps">
          <li><i>1</i><div>{t('integ.sheets.step1', 'Open the sheet in Google Sheets and click Share')}</div></li>
          <li><i>2</i><div>{t('integ.sheets.step2', 'Add this address as Editor, so Traseallo can write the status back:')}
            <div className="ig-codes"><code dir="ltr">{email}</code>
              <button type="button" className="ig-btn small quiet" onClick={copyEmail}>{copied ? <Check width={14} height={14} /> : <Copy width={14} height={14} />}{copied ? t('integ.salla.copied', 'Copied') : t('integ.salla.copy', 'Copy')}</button></div></div></li>
          <li><i>3</i><div>{t('integ.sheets.step3', 'Copy the sheet\'s link from the address bar and paste it here')}</div></li>
        </ol>

        <div className="ig-field">
          <label htmlFor="ig-sheet-url">{t('integ.sheets.link', 'Sheet link')}</label>
          <div className="ig-row-btn">
            <div className="ig-input"><input id="ig-sheet-url" className="ig-ltr" dir="ltr" value={url} onChange={(e) => { setUrl(e.target.value); setRead(null); }} autoComplete="off" data-autofocus
              placeholder="https://docs.google.com/spreadsheets/d/…" /></div>
            <button type="button" className="ig-btn" onClick={() => readSheet()} disabled={!url.trim() || !!busy}>{busy === 'read' ? t('integ.sheets.reading', 'Reading…') : t('integ.sheets.read', 'Read the sheet')}</button>
          </div>
          {!read && <button type="button" className="ig-link-btn" onClick={template}><Download width={14} height={14} />{t('integ.sheets.template', 'No sheet yet? Download a starter file to open in Google Sheets')}</button>}
        </div>

        {read && (
          <>
            <p className="ig-ok-line" role="status"><Check width={18} height={18} />
              {t('integ.sheets.found', { title: read.title, n: read.rows, defaultValue: '{{title}}: {{n}} rows found' })}</p>
            {read.tabs.length > 1 && (
              <div className="ig-field">
                <label htmlFor="ig-sheet-tab">{t('integ.sheets.tab', 'Tab')}</label>
                <div className="ig-input"><select id="ig-sheet-tab" value={read.tab} onChange={(e) => readSheet(e.target.value)} disabled={!!busy}>
                  {read.tabs.map((x) => <option key={x.id} value={x.title}>{x.title}</option>)}
                </select></div>
              </div>
            )}
            <div className="ig-field">
              <span className="ig-label">{t('integ.sheets.match', 'Match the columns once')}</span>
              <SheetColumns headers={read.headers} sample={read.sample} value={columns} onChange={setColumns} />
              {missing.length > 0 && <small className="ig-warn-text">{t('integ.sheets.need', { list: missing.map((k) => label(SHEET_FIELDS.find((f) => f.key === k))).join(', '), defaultValue: 'Still needed: {{list}}' })}</small>}
            </div>
            <hr className="ig-hr" />
            <div className="ig-field">
              <span className="ig-label">{t('integ.sheets.whose', 'Whose orders are these?')}</span>
              <div className="ig-row2">
                <div className="ig-seg" role="radiogroup">
                  <button type="button" role="radio" aria-checked={owner === 'merchant'} className={owner === 'merchant' ? 'on' : ''} onClick={() => setOwner('merchant')}>{t('integ.connect.a_merchant', 'A merchant')}</button>
                  <button type="button" role="radio" aria-checked={owner === 'company'} className={owner === 'company' ? 'on' : ''} onClick={() => setOwner('company')}>{t('integ.connect.our_company', 'Our company')}</button>
                </div>
                {owner === 'merchant' && <MerchantPicker value={merchant} onChange={setMerchant} />}
              </div>
            </div>
            <div className="ig-row2">
              {owner === 'company' && (
                <div className="ig-field">
                  <label htmlFor="ig-sheet-place">{t('integ.connect.send_from', 'Send from')}</label>
                  <div className="ig-input"><select id="ig-sheet-place" value={place} onChange={(e) => setPlace(e.target.value)}>
                    <option value="">{t('integ.connect.main_address', 'Your main address')}</option>
                    {(places?.places || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select></div>
                </div>
              )}
              <div className="ig-field">
                <span className="ig-label">{t('integ.connect.new_orders', 'New orders')}</span>
                <div className="ig-seg" role="radiogroup">
                  <button type="button" role="radio" aria-checked={mode === 'auto'} className={mode === 'auto' ? 'on' : ''} onClick={() => setMode('auto')}>{t('integ.connect.auto', 'Create automatically')}</button>
                  <button type="button" role="radio" aria-checked={mode === 'review'} className={mode === 'review' ? 'on' : ''} onClick={() => setMode('review')}>{t('integ.connect.review', 'Wait for my review')}</button>
                </div>
              </div>
              <div className="ig-field">
                <span className="ig-label">{t('integ.sheets.lang', 'Status words in the sheet')}</span>
                <div className="ig-seg" role="radiogroup">
                  <button type="button" role="radio" aria-checked={lang === 'en'} className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
                  <button type="button" role="radio" aria-checked={lang === 'ar'} className={lang === 'ar' ? 'on' : ''} onClick={() => setLang('ar')}>العربية</button>
                </div>
              </div>
            </div>
            {read.rows > 0 && (
              <label className="ig-check"><input type="checkbox" checked={bring} onChange={(e) => setBring(e.target.checked)} />
                {t('integ.sheets.bring', { n: read.rows, defaultValue: 'Also make orders from the {{n}} rows already in the sheet' })}</label>
            )}
          </>
        )}
        {error && <p className="ig-error" role="alert">{error}</p>}

        <div className="ig-dlg-foot">
          {usage && usage.limit != null && (
            <small>{t('integ.connect.uses', { used: usage.used + 1, limit: usage.limit, defaultValue: 'Uses {{used}} of the {{limit}} store integrations on your plan' })}</small>
          )}
          <button type="button" className="ig-btn" onClick={onClose} disabled={!!busy}>{t('common.cancel', 'Cancel')}</button>
          <button type="submit" className="ig-btn primary" disabled={!ready || !!busy}>{busy === 'connect' ? t('integ.sheets.connecting', 'Connecting…') : t('integ.sheets.connect', 'Connect the sheet')}</button>
        </div>
      </form>
    </div>
  );
}
