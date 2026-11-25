/**
 * ImportWizard.jsx — one import of Operations › Import: merchants, drivers, past orders or merchant
 * opening balances (importKinds.js). A template; the file (CSV or Excel); its columns matched to ours;
 * options; a check by the server (nothing saved: per row what will happen and why); the import in
 * batches; the results, with the rows that need fixing and the new logins to download.
 *
 * The server answers a check and an import the same way (backend lib/imports.js), so only the rows the
 * check will create or update are sent to import; skipped and refused rows keep the check's answer.
 */
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  Upload, Download, Check, Xmark, WarningCircle, NavArrowRight, NavArrowLeft,
  RefreshDouble, Page, Plus, Clock, Key, InfoCircle,
} from 'iconoir-react';
import { api } from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { isRtlLang } from '../../lib/rtl';
import { formatServerDate } from '../../lib/dates';
import { readSheetFile, matchColumns, guessDateOrder, downloadCSV, SheetError } from '../../lib/sheets';
import { IMPORT_KINDS, FILE_ERRORS, zoneFeeField } from './importKinds';
import '../../pages/BulkImport.css';
import AiColumnMatch, { AiTag } from '../ai/AiColumnMatch';
import './ImportWizard.css';

const PAGE = 100;
const CHECK_PART = 5000; // the server checks up to 5,000 rows at once

/** Where the imported records can be seen afterwards */
const LIST_PAGE = { merchants: '/clients', drivers: '/drivers', history: '/orders', balances: '/cod?tab=merchants' };
const VIEW_FALLBACK = { merchants: 'Open Shippers', drivers: 'Open Drivers', history: 'Open Orders', balances: 'Open shipper payouts' };
const TEMPLATE_FALLBACK = {
  merchants: 'The template has every column a shipper can have and an example row. Your own file works too: you match its columns next.',
  drivers: 'The template has every column a driver can have and an example row. Your own file works too: you match its columns next.',
  history: 'The template has every column a past order can have and an example row. Your own file works too: you match its columns next.',
  balances: 'The template has one row per shipper: their name, mobile number, email or ID and the balance. Your own file works too: you match its columns next.',
};

export default function ImportWizard({ kind, runs = [], onImported }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const isRTL = isRtlLang(lang);
  const { tenant } = useContext(AuthContext);
  const currency = tenant?.currency || 'AED';
  const cfg = IMPORT_KINDS[kind];
  const fileRef = useRef(null);
  const zonesRef = useRef(null);
  const [zones, setZones] = useState([]);
  const [step, setStep] = useState(1); // 1 file, 2 columns and options, 3 check, 4 importing, 5 done
  const [dragOver, setDragOver] = useState(false);
  const [sheet, setSheet] = useState(null); // { name, headers, rows, sheet }
  const [fileError, setFileError] = useState('');
  const [mapping, setMapping] = useState({});
  const [aiKeys, setAiKeys] = useState(() => new Set()); // fields Traseallo AI matched (AI-4), for their tag
  const [options, setOptions] = useState(() => ({ ...cfg.options }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [checked, setChecked] = useState(null); // the check's answers, by row
  const [final, setFinal] = useState(null);     // { results, stopped }
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const [loginsSaved, setLoginsSaved] = useState(false);

  // Merchants: a delivery fee column per zone
  useEffect(() => {
    if (kind !== 'merchants') return;
    zonesRef.current = api.get('/zones')
      .then(r => { const list = r?.success ? r.data || [] : []; setZones(list); return list; })
      .catch(() => []);
  }, [kind]);

  const fieldsFor = (zoneList) => (kind === 'merchants' ? [...cfg.fields, ...zoneList.map(zoneFeeField)] : cfg.fields);
  const fields = useMemo(() => fieldsFor(zones), [kind, zones]); // eslint-disable-line react-hooks/exhaustive-deps
  const label = (f) => (f.zoneName
    ? t('imports.fee_in_zone', { zone: f.zoneName, defaultValue: 'Delivery fee: {{zone}}' })
    : t(`imports.${kind}.f.${f.key}`, f.label));
  const hint = (f) => (!f.hint ? '' : f.values ? f.hint : t(`imports.${kind}.h.${f.key}`, f.hint));
  const fieldLabel = (key) => { const f = fields.find(x => x.key === key); return f ? label(f) : key; };
  const int = (n) => Number(n || 0).toLocaleString('en-US');
  const money = (v) => `${currency} ${Math.abs(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  /* ── File ── */
  const downloadTemplate = () => {
    downloadCSV(`traseallo_${kind}_template.csv`, [fields.map(label), fields.map(f => cfg.sample[f.key] ?? '')]);
  };

  const handleFile = async (file) => {
    if (!file) return;
    setFileError('');
    try {
      const zoneList = kind === 'merchants' && zonesRef.current ? await zonesRef.current : zones;
      const s = await readSheetFile(file);
      if (!s.headers.length || !s.rows.length) throw new SheetError('EMPTY');
      if (s.rows.length > cfg.maxRows) {
        setFileError(t('imports.file_errors.TOO_MANY', { count: int(s.rows.length), max: int(cfg.maxRows),
          defaultValue: 'This file has {{count}} rows; one import takes up to {{max}}. Split it into smaller files.' }));
        return;
      }
      const all = fieldsFor(zoneList);
      // Headers in the user's language match too (a template downloaded in Arabic, say)
      const map = matchColumns(s.headers, all.map(f => ({ ...f, aliases: [...(f.aliases || []), label(f)] })));
      const dateColumns = all.filter(f => f.date && map[f.key]).map(f => map[f.key]);
      setSheet({ ...s, name: file.name });
      setMapping(map);
      setAiKeys(new Set());
      setOptions(o => ({ ...cfg.options, ...o, date_order: guessDateOrder(s.rows.slice(0, 2000).flatMap(r => dateColumns.map(c => r[c]))) }));
      setChecked(null);
      setFinal(null);
      setError('');
      setStep(2);
    } catch (err) {
      const code = err instanceof SheetError ? err.code : 'READ_FAILED';
      setFileError(t(`imports.file_errors.${code}`, FILE_ERRORS[code] || FILE_ERRORS.READ_FAILED));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  /* ── Columns ── */
  const mappedCount = new Set(Object.values(mapping).filter(Boolean)).size;
  const missing = fields.filter(f => f.required && !mapping[f.key]);
  const missingGroups = (cfg.oneOf || []).filter(group => !group.some(k => mapping[k]));
  const canCheck = sheet && !missing.length && !missingGroups.length;
  const sample = (col) => {
    if (!col || !sheet) return '';
    const hit = sheet.rows.find(r => String(r[col] || '').trim());
    return hit ? String(hit[col]).trim() : '';
  };
  const usesDates = fields.some(f => f.date && mapping[f.key]);

  /** A row of the file as the server reads it: { _row, <field>: value, fees: { all, <zone id> } } */
  const payloadRow = (r) => {
    const out = { _row: r.__idx + 2 };
    const fees = {};
    for (const f of fields) {
      const col = mapping[f.key];
      if (!col) continue;
      const v = String(r[col] ?? '').trim();
      if (f.key === 'fee_all') { if (v) fees.all = v; }
      else if (f.key.startsWith('fee_zone_')) { if (v) fees[f.key.slice(9)] = v; }
      else out[f.key] = v;
    }
    if (Object.keys(fees).length) out.fees = fees;
    return out;
  };

  const serverError = (res) => (res?.code
    ? t(`imports.code.${res.code}`, { defaultValue: res.message || res.code })
    : res?.message || t('imports.network', 'The connection to the server was lost. Try again.'));

  /* ── Check ── */
  const runCheck = async () => {
    setBusy(true);
    setError('');
    setProgress(0);
    try {
      const rows = sheet.rows.map(payloadRow);
      const results = [];
      // A big file of past orders is checked in parts: an order number already met in an earlier part is
      // a repeat here (the server finds repeats within each part)
      const firstRef = new Map();
      for (let i = 0; i < rows.length; i += CHECK_PART) {
        let part = rows.slice(i, i + CHECK_PART);
        if (kind === 'history' && i > 0) {
          part = part.filter(r => {
            const ref = String(r.reference || '').trim();
            if (!ref || !firstRef.has(ref)) return true;
            results.push({ row: r._row, action: 'skip', code: 'DUPLICATE_IN_FILE', params: { row: firstRef.get(ref) }, label: ref });
            return false;
          });
        }
        if (part.length) {
          let res;
          try { res = await api.post(`/imports/${kind}`, { rows: part, options, dry_run: true, file_name: sheet.name }); } catch { res = null; }
          if (!res?.success) { setError(serverError(res)); return; }
          results.push(...res.data.results);
          if (kind === 'history') {
            part.forEach(r => { const ref = String(r.reference || '').trim(); if (ref && !firstRef.has(ref)) firstRef.set(ref, r._row); });
          }
        }
        setProgress(Math.round((Math.min(rows.length, i + CHECK_PART) / rows.length) * 100));
      }
      results.sort((a, b) => a.row - b.row);
      setChecked(results);
      setFilter('all');
      setLimit(PAGE);
      setStep(3);
    } finally {
      setBusy(false);
    }
  };

  const toImport = useMemo(() => (checked || []).filter(r => r.action === 'create' || r.action === 'update'), [checked]);

  /* ── Import ── */
  const runImport = async () => {
    const byRow = new Map(sheet.rows.map(r => [r.__idx + 2, r]));
    const rows = toImport.map(r => payloadRow(byRow.get(r.row)));
    const answers = new Map(checked.map(r => [r.row, r]));
    let runId = null;
    let stopped = '';
    setStep(4);
    setProgress(0);
    for (let i = 0; i < rows.length; i += cfg.batch) {
      const part = rows.slice(i, i + cfg.batch);
      let res;
      try { res = await api.post(`/imports/${kind}`, { rows: part, options, dry_run: false, file_name: sheet.name, run_id: runId }); } catch { res = null; }
      if (!res?.success) {
        // This part and the rest weren't imported (a dropped connection may have saved some: the check
        // finds those as already in Traseallo next time)
        stopped = serverError(res);
        rows.slice(i).forEach(p => answers.set(p._row, { ...answers.get(p._row), row: p._row, action: 'error', code: 'NOT_SENT', params: null, credentials: undefined }));
        break;
      }
      runId = res.data.run_id || runId;
      res.data.results.forEach(r => answers.set(r.row, r));
      setProgress(Math.round(((i + part.length) / rows.length) * 100));
    }
    setFinal({ results: [...answers.values()].sort((a, b) => a.row - b.row), stopped });
    setFilter('all');
    setLimit(PAGE);
    setLoginsSaved(false);
    setStep(5);
    onImported?.();
  };

  const logins = useMemo(() => (final?.results || []).filter(r => r.credentials?.password), [final]);
  // The temporary passwords are shown once: leaving the page before saving them asks first
  useEffect(() => {
    if (!logins.length || loginsSaved) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [logins.length, loginsSaved]);

  const downloadLogins = () => {
    const portal = `${window.location.origin}/merchant/login${tenant?.slug ? `?tenant=${encodeURIComponent(tenant.slug)}` : ''}`;
    const head = [t('imports.col_row', 'Row'), t('imports.col_name', 'Name'), t('imports.col_login', 'Signs in with'), t('imports.col_password', 'Temporary password')];
    if (kind === 'merchants') head.push(t('imports.col_sign_in_at', 'Sign in at'));
    const rows = logins.map(r => [r.row, r.label || '', r.credentials.login, r.credentials.password, ...(kind === 'merchants' ? [portal] : [])]);
    downloadCSV(`traseallo_${kind}_logins.csv`, [head, ...rows]);
    setLoginsSaved(true);
  };

  /* ── Answers ── */
  const describe = (r) => {
    if (r.code) {
      const p = { ...(r.params || {}) };
      if (p.field) p.field = fieldLabel(p.field);
      if (p.amount !== undefined) p.amount = money(p.amount);
      return t(`imports.code.${r.code}`, { ...p, defaultValue: r.message || r.code });
    }
    if (r.credentials?.login) {
      return kind === 'drivers'
        ? t(r.emailed ? 'imports.d.app_login_emailed' : 'imports.d.app_login', { login: r.credentials.login, defaultValue: r.emailed ? 'App login {{login}}, emailed to them' : 'App login {{login}}' })
        : t('imports.d.portal_login', { login: r.credentials.login, defaultValue: 'Signs in to the portal with {{login}}' });
    }
    if (r.invited === true) return t('imports.d.invited', 'Portal invite emailed');
    if (r.invited === false) return t('imports.d.not_invited', 'No invite sent: it needs an email');
    if (kind === 'history' && final && r.action === 'create' && r.id) {
      return r.reference
        ? t('imports.d.order_from', { number: r.label, reference: r.reference, defaultValue: 'Order {{number}}, was {{reference}}' })
        : t('imports.d.order', { number: r.label, defaultValue: 'Order {{number}}' });
    }
    if (kind === 'balances' && r.amount !== undefined) {
      return Number(r.amount) > 0
        ? t('imports.d.owed_to_merchant', { amount: money(r.amount), defaultValue: 'You owe the merchant {{amount}}' })
        : t('imports.d.merchant_owes', { amount: money(r.amount), defaultValue: 'The merchant owes you {{amount}}' });
    }
    return '';
  };

  const BADGE = {
    create: ['ok', t('imports.r.will_create', 'Will be created'), t('imports.r.created', 'Created')],
    update: ['info', t('imports.r.will_update', 'Will be updated'), t('imports.r.updated', 'Updated')],
    skip: ['muted', t('imports.r.skipped', 'Skipped'), t('imports.r.skipped', 'Skipped')],
    error: ['bad', t('imports.r.problem', 'Needs fixing'), t('imports.r.not_imported', 'Not imported')],
  };
  const countOf = (results, action) => results.filter(r => r.action === action).length;

  const downloadProblems = (results) => {
    const bad = results.filter(r => r.action === 'error');
    const byRow = new Map(sheet.rows.map(r => [r.__idx + 2, r]));
    const base = sheet.name.replace(/\.(csv|txt|tsv|xlsx|xlsm)$/i, '');
    downloadCSV(`${base}_to_fix.csv`, [
      [t('imports.col_row_in_file', 'Row in your file'), t('imports.col_problem', 'Problem'), ...sheet.headers],
      ...bad.map(r => [r.row, describe(r), ...sheet.headers.map(h => byRow.get(r.row)?.[h] ?? '')]),
    ]);
  };

  const renderResults = (results, done) => {
    const counts = { create: countOf(results, 'create'), update: countOf(results, 'update'), skip: countOf(results, 'skip'), error: countOf(results, 'error') };
    const shown = filter === 'all' ? results : results.filter(r => r.action === filter);
    const segs = [['all', t('imports.filter_all', { count: int(results.length), defaultValue: 'All ({{count}})' })],
      ['create', `${done ? BADGE.create[2] : BADGE.create[1]} (${int(counts.create)})`],
      ['update', `${done ? BADGE.update[2] : BADGE.update[1]} (${int(counts.update)})`],
      ['skip', `${BADGE.skip[1]} (${int(counts.skip)})`],
      ['error', `${done ? BADGE.error[2] : BADGE.error[1]} (${int(counts.error)})`]];
    return (
      <>
        <div className="blk-stats-grid imp-stats">
          {[['create', 'success', Check], ['update', 'primary', RefreshDouble], ['skip', 'warning', NavArrowRight], ['error', 'danger', Xmark]].map(([a, tone, Icon]) => (
            <button key={a} type="button" className={`blk-stat-card ${tone} imp-stat${filter === a ? ' is-on' : ''}`}
              onClick={() => { setFilter(filter === a ? 'all' : a); setLimit(PAGE); }} aria-pressed={filter === a}>
              <div className="blk-stat-card-row">
                <div className={`blk-stat-icon imp-tone-${tone}`}><Icon width={20} height={20} /></div>
                <div>
                  <span className="blk-stat-val">{int(counts[a])}</span>
                  <span className="blk-stat-lbl">{done ? BADGE[a][2] : BADGE[a][1]}</span>
                </div>
              </div>
            </button>
          ))}
        </div>

        <div className="blk-preview-toolbar">
          <div className="blk-preview-caption">
            {t('imports.showing', { shown: int(Math.min(limit, shown.length)), total: int(shown.length), defaultValue: 'Showing {{shown}} of {{total}} rows' })}
          </div>
          <div className="blk-seg" role="group" aria-label={t('imports.rows_to_show', 'Rows to show')}>
            {segs.filter(([k]) => k === 'all' || counts[k] > 0).map(([k, text]) => (
              <button key={k} type="button" className={filter === k ? 'active' : ''} aria-pressed={filter === k}
                onClick={() => { setFilter(k); setLimit(PAGE); }}>{text}</button>
            ))}
          </div>
        </div>

        <div className="blk-preview-wrap imp-results">
          <table className="blk-preview-table">
            <thead>
              <tr>
                <th title={t('imports.row_hint', 'Row number in your file (the column names are row 1)')}>{t('imports.col_row', 'Row')}</th>
                <th>{t('imports.col_name', 'Name')}</th>
                <th>{t('imports.col_result', 'Result')}</th>
                <th>{t('imports.col_details', 'Details')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, limit).map(r => {
                const [tone, willText, didText] = BADGE[r.action] || BADGE.error;
                return (
                  <tr key={r.row} className={r.action === 'error' ? 'blk-row-invalid' : ''}>
                    <td className="imp-num">{r.row}</td>
                    <td className="imp-name">{r.label || '—'}</td>
                    <td><span className={`imp-badge imp-badge-${tone}`}>{done ? didText : willText}</span></td>
                    <td className="imp-details">{describe(r) || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {shown.length > limit && (
          <div className="blk-preview-more">
            <button type="button" className="blk-btn-secondary" onClick={() => setLimit(l => l + PAGE)}>
              {t('imports.show_more', { count: int(Math.min(PAGE, shown.length - limit)), defaultValue: 'Show {{count}} more' })}
            </button>
            <button type="button" className="blk-btn-link" onClick={() => setLimit(shown.length)}>
              {t('imports.show_all', { count: int(shown.length), defaultValue: 'Show all {{count}}' })}
            </button>
          </div>
        )}
      </>
    );
  };

  /* ── Options ── */
  const radio = (name, value, text, sub) => (
    <label className={`imp-choice${options[name] === value ? ' is-on' : ''}`}>
      <input type="radio" name={`${kind}-${name}`} checked={options[name] === value} onChange={() => setOptions(o => ({ ...o, [name]: value }))} />
      <span>
        <span className="imp-choice-title">{text}</span>
        {sub && <span className="imp-choice-sub">{sub}</span>}
      </span>
    </label>
  );

  const renderOptions = () => (
    <div className="blk-mapping-card imp-options">
      <div className="blk-mapping-title"><InfoCircle width={18} height={18} /> {t('imports.options_title', 'Options')}</div>

      {kind === 'merchants' && (
        <>
          <fieldset className="imp-group">
            <legend>{t('imports.merchants.o.existing', 'Merchants already in Traseallo (same mobile number or email)')}</legend>
            {radio('existing', 'skip', t('imports.o.skip_existing', 'Leave them as they are'))}
            {radio('existing', 'update', t('imports.o.update_existing', 'Update them with the columns filled in the file'),
              t('imports.merchants.o.update_note', 'A merchant who already signs in to the portal keeps their email.'))}
          </fieldset>
          <fieldset className="imp-group">
            <legend>{t('imports.merchants.o.portal', 'Merchant portal for the new merchants')}</legend>
            {radio('portal', 'none', t('imports.merchants.o.portal_none', 'No access for now'), t('imports.merchants.o.portal_none_note', 'Invite them or set a password later, from Merchants.'))}
            {radio('portal', 'invite', t('imports.merchants.o.portal_invite', 'Email each one an invite'), t('imports.merchants.o.portal_invite_note', 'Only merchants with an email in the file get one.'))}
            {radio('portal', 'password', t('imports.merchants.o.portal_password', 'Give each one a temporary password'),
              t('imports.merchants.o.portal_password_note', 'They sign in with their email or mobile number. You download the logins after the import.'))}
            {options.portal === 'password' && (
              <label className="imp-check">
                <input type="checkbox" checked={options.must_change !== false} onChange={e => setOptions(o => ({ ...o, must_change: e.target.checked }))} />
                {t('imports.merchants.o.must_change', 'They choose their own password the first time they sign in')}
              </label>
            )}
          </fieldset>
        </>
      )}

      {kind === 'drivers' && (
        <>
          <fieldset className="imp-group">
            <legend>{t('imports.drivers.o.existing', 'Drivers already in Traseallo (same mobile number)')}</legend>
            {radio('existing', 'skip', t('imports.o.skip_existing', 'Leave them as they are'))}
            {radio('existing', 'update', t('imports.o.update_existing', 'Update them with the columns filled in the file'),
              t('imports.drivers.o.update_note', 'Their app login stays as it is.'))}
          </fieldset>
          <fieldset className="imp-group">
            <legend>{t('imports.drivers.o.logins', 'App logins')}</legend>
            <p className="imp-note">{t('imports.drivers.o.logins_note', 'Each new driver gets a login for the driver app with a temporary password. You download the logins after the import.')}</p>
            <label className="imp-check">
              <input type="checkbox" checked={!!options.email_credentials} onChange={e => setOptions(o => ({ ...o, email_credentials: e.target.checked }))} />
              {t('imports.drivers.o.email_logins', 'Also email each driver their login (drivers with an email in the file)')}
            </label>
          </fieldset>
        </>
      )}

      {kind === 'history' && (
        <div className="imp-info">
          <InfoCircle width={16} height={16} />
          <div>
            <p>{t('imports.history.o.as_they_were', 'Past orders are saved as they were: no messages to customers or drivers, no invoices, wallet entries or commissions, and they don’t count toward your plan’s monthly orders.')}</p>
            <p>{t('imports.history.o.cod', 'Cash collected on delivered orders counts as already paid out to the merchant. Carry any money still owed over with Opening balances.')}</p>
            <p>{t('imports.history.o.repeat', 'Each order gets a new Traseallo number and keeps its old one as the reference: an order number already imported is skipped, so the same file can be imported again safely.')}</p>
          </div>
        </div>
      )}

      {kind === 'balances' && (
        <>
          <div className="imp-info">
            <InfoCircle width={16} height={16} />
            <div>
              <p>{t('imports.balances.o.meaning', 'A plus balance is money you owe the merchant: it is added to their next payout. A minus balance is money the merchant owes you: it is taken from their next payout.')}</p>
              <p>{t('imports.balances.o.statement', 'It shows on the merchant’s statement as the balance from the previous system.')}</p>
            </div>
          </div>
          <fieldset className="imp-group">
            <legend>{t('imports.balances.o.existing', 'Merchants with an opening balance already')}</legend>
            {radio('existing', 'skip', t('imports.o.skip_existing', 'Leave them as they are'))}
            {radio('existing', 'replace', t('imports.balances.o.replace', 'Replace it with the one in the file'),
              t('imports.balances.o.replace_note', 'Only while no payout has settled it.'))}
          </fieldset>
        </>
      )}

      {usesDates && (
        <fieldset className="imp-group">
          <legend>{t('imports.o.date_order', 'Dates in this file are written')}</legend>
          {radio('date_order', 'dmy', t('imports.o.dmy', 'Day first (31/10/2026)'))}
          {radio('date_order', 'mdy', t('imports.o.mdy', 'Month first (10/31/2026)'))}
          <p className="imp-note">{t('imports.o.date_note', 'Dates like 2026-10-31 and Excel dates are read either way. Times are in your company’s time zone.')}</p>
        </fieldset>
      )}
    </div>
  );

  const reset = () => {
    setStep(1);
    setSheet(null);
    setMapping({});
    setChecked(null);
    setFinal(null);
    setError('');
    setFileError('');
    setProgress(0);
  };

  const Back = isRTL ? NavArrowRight : NavArrowLeft;
  const Next = isRTL ? NavArrowLeft : NavArrowRight;
  const myRuns = runs.filter(r => r.kind === kind).slice(0, 5);

  return (
    <div className="imp-wizard">
      <div className="blk-steps">
        {[t('imports.steps.file', 'File'), t('imports.steps.columns', 'Columns'), t('imports.steps.check', 'Check'), t('imports.steps.import', 'Import'), t('imports.steps.done', 'Done')].map((text, i) => (
          <span key={text} style={{ display: 'contents' }}>
            <div className={`blk-step ${step === i + 1 ? 'active' : ''} ${step > i + 1 ? 'completed' : ''}`}>
              <span className="blk-step-num">{step > i + 1 ? <Check width={14} height={14} /> : i + 1}</span>
              <span className="blk-step-label">{text}</span>
            </div>
            {i < 4 && <div className={`blk-step-line ${step > i + 1 ? 'done' : ''}`} />}
          </span>
        ))}
      </div>

      {step === 1 && (
        <>
          <div className="blk-template-card">
            <div className="blk-template-icon"><Page width={24} height={24} /></div>
            <div className="blk-template-body">
              <div className="blk-template-title">{t('imports.template_title', 'Start from our template, or use your own file')}</div>
              <div className="blk-template-sub">{t(`imports.${kind}.template_desc`, TEMPLATE_FALLBACK[kind])}</div>
            </div>
            <button type="button" className="blk-template-btn" onClick={downloadTemplate}>
              <Download width={14} height={14} /> {t('imports.download_template', 'Template')}
            </button>
          </div>

          {fileError && <div className="blk-file-error" role="alert"><WarningCircle width={16} height={16} /> {fileError}</div>}

          <div
            className={`blk-upload-zone ${dragOver ? 'drag-over' : ''}`}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => { e.preventDefault(); setDragOver(false); handleFile(e.dataTransfer.files[0]); }}
            onClick={() => fileRef.current?.click()}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } }}
            role="button" tabIndex={0} aria-label={t('imports.choose_file', 'Choose a file')}
          >
            <div className="blk-upload-icon"><Upload width={28} height={28} /></div>
            <div className="blk-upload-title">{t('imports.drop_title', 'Drop your file here')}</div>
            <div className="blk-upload-sub">{t('imports.drop_sub', 'CSV or Excel (.xlsx). The first sheet is read, and its first row holds the column names.')}</div>
            <button className="blk-upload-btn" type="button"><Plus width={16} height={16} /> {t('imports.choose_file', 'Choose a file')}</button>
            <input ref={fileRef} type="file" accept=".csv,.xlsx,.xlsm,.txt,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              style={{ display: 'none' }} onChange={e => handleFile(e.target.files[0])} />
          </div>

          {myRuns.length > 0 && (
            <div className="blk-history-card">
              <div className="blk-history-header"><Clock width={16} height={16} /> {t('imports.recent_title', 'Recent imports')}</div>
              {myRuns.map(r => (
                <div key={r.id} className="blk-history-item">
                  <div className="blk-history-body">
                    <div className="blk-history-name">{r.file_name || t('imports.no_file_name', 'File')}</div>
                    <div className="blk-history-meta">
                      <span>{t('imports.recent_counts', { created: int(r.created), updated: int(r.updated), skipped: int(r.skipped), failed: int(r.failed),
                        defaultValue: '{{created}} created · {{updated}} updated · {{skipped}} skipped · {{failed}} not imported' })}</span>
                      <span>{formatServerDate(r.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                      {r.created_by_name && <span>{r.created_by_name}</span>}
                    </div>
                  </div>
                  <span className={`blk-history-badge ${Number(r.failed) ? 'partial' : 'success'}`}>
                    {Number(r.failed) ? t('imports.recent_partial', 'Some rows not imported') : t('imports.recent_ok', 'Complete')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {step === 2 && sheet && (
        <>
          <div className="imp-file-line">
            <Page width={16} height={16} />
            <span className="imp-file-name">{sheet.name}</span>
            <span>{t('imports.file_counts', { rows: int(sheet.rows.length), columns: int(sheet.headers.length), defaultValue: '{{rows}} rows · {{columns}} columns' })}</span>
            {sheet.sheet && <span>{t('imports.file_sheet', { sheet: sheet.sheet, defaultValue: 'Sheet: {{sheet}}' })}</span>}
            <button type="button" className="blk-btn-link" onClick={reset}>{t('imports.other_file', 'Choose another file')}</button>
          </div>

          <div className="blk-mapping-card">
            <div className="blk-mapping-title"><NavArrowRight width={18} height={18} /> {t('imports.columns_title', 'Match the columns')}</div>
            <p className="imp-note">
              {t('imports.columns_desc', { count: int(mappedCount), defaultValue: 'We matched {{count}} columns of your file by their names. Check them, and pick the right column where one is wrong or missing.' })}
              {kind !== 'balances' && <> {t('imports.phone_note', 'Mobile numbers without a country code get your company’s country code.')}</>}
            </p>
            <AiColumnMatch headers={sheet.headers} rows={sheet.rows} fields={fields.map(f => ({ key: f.key, label: label(f), hint: hint(f) || '', required: !!f.required }))}
              mapping={mapping} onApply={(next, keys) => { setMapping(next); setAiKeys(keys); }} />
            <div className="imp-map-grid">
              {fields.map(f => {
                const inGroup = (cfg.oneOf || []).find(g => g.includes(f.key));
                const need = f.required || (inGroup && !inGroup.some(k => mapping[k]));
                const value = sample(mapping[f.key]);
                return (
                  <div key={f.key} className={`imp-map-row${need && !mapping[f.key] ? ' is-missing' : ''}`}>
                    <div className="imp-map-label">
                      <span>{label(f)}{f.required && <span className="imp-req" aria-hidden="true"> *</span>}{mapping[f.key] && aiKeys.has(f.key) && <AiTag title={t('aiImport.tag_title', 'Matched by Traseallo AI')} />}</span>
                      {hint(f) && <span className="imp-map-hint">{hint(f)}</span>}
                    </div>
                    <div className="imp-map-pick">
                      <select className="blk-mapping-select" aria-label={label(f)} value={mapping[f.key] || ''}
                        onChange={e => { setAiKeys(s => { const n = new Set(s); n.delete(f.key); return n; }); setMapping(m => ({ ...m, [f.key]: e.target.value })); }}>
                        <option value="">{t('imports.not_in_file', 'Not in my file')}</option>
                        {sheet.headers.map(h => <option key={h} value={h}>{h}</option>)}
                      </select>
                      {value && <span className="imp-map-sample" title={value}>{t('imports.example', { value, defaultValue: 'e.g. {{value}}' })}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            {(missing.length > 0 || missingGroups.length > 0) && (
              <div className="blk-preview-note danger" role="status">
                <WarningCircle width={14} height={14} />
                <span>
                  {missing.length > 0 && t('imports.needs_columns', { fields: missing.map(label).join(', '), defaultValue: 'Pick the column for: {{fields}}' })}
                  {missing.length > 0 && missingGroups.length > 0 && ' '}
                  {missingGroups.map(g => t('imports.needs_one_of', { fields: g.map(fieldLabel).join(' / '), defaultValue: 'Pick a column for one of: {{fields}}' })).join(' ')}
                </span>
              </div>
            )}
          </div>

          {renderOptions()}

          {error && <div className="blk-file-error" role="alert"><WarningCircle width={16} height={16} /> {error}</div>}

          <div className="blk-action-bar">
            <button type="button" className="blk-btn-secondary" onClick={reset} disabled={busy}><Back width={14} height={14} /> {t('imports.back', 'Back')}</button>
            <button type="button" className="blk-btn-primary" disabled={!canCheck || busy} onClick={runCheck}>
              {busy ? t('imports.checking', { percent: progress, defaultValue: 'Checking… {{percent}}%' })
                : <>{t('imports.check_btn', { count: int(sheet.rows.length), defaultValue: 'Check {{count}} rows' })} <Next width={14} height={14} /></>}
            </button>
          </div>
        </>
      )}

      {step === 3 && checked && (
        <>
          <div className={`imp-verdict ${toImport.length ? 'ok' : 'none'}`} role="status">
            {toImport.length
              ? t('imports.check_ok', { count: int(toImport.length), defaultValue: 'Nothing is saved yet. Import saves the {{count}} rows that will be created or updated; skipped rows and rows that need fixing are left out.' })
              : t('imports.check_none', 'Nothing to import: every row is skipped or needs fixing. Fix the file and choose it again.')}
          </div>
          {renderResults(checked, false)}
          <div className="blk-action-bar">
            <button type="button" className="blk-btn-secondary" onClick={() => setStep(2)}><Back width={14} height={14} /> {t('imports.back_columns', 'Back to the columns')}</button>
            <div className="imp-actions">
              {countOf(checked, 'error') > 0 && (
                <button type="button" className="blk-btn-secondary" onClick={() => downloadProblems(checked)}>
                  <Download width={14} height={14} /> {t('imports.download_problems', 'Rows that need fixing (CSV)')}
                </button>
              )}
              <button type="button" className="blk-btn-primary" disabled={!toImport.length} onClick={runImport}>
                <Upload width={14} height={14} /> {t('imports.import_btn', { count: int(toImport.length), defaultValue: 'Import {{count}} rows' })}
              </button>
            </div>
          </div>
        </>
      )}

      {step === 4 && (
        <div className="blk-progress-card">
          <div className="blk-progress-ring">
            <svg viewBox="0 0 100 100" width="100" height="100" aria-hidden="true">
              <circle cx="50" cy="50" r="42" fill="none" stroke="#f1f5f9" strokeWidth="6" />
              <circle cx="50" cy="50" r="42" fill="none" stroke="#f97316" strokeWidth="6"
                strokeDasharray={264} strokeDashoffset={264 - (264 * progress / 100)} strokeLinecap="round" style={{ transition: 'stroke-dashoffset 0.3s' }} />
            </svg>
            <div className="blk-progress-ring-text">{progress}%</div>
          </div>
          <div className="blk-progress-title">{t('imports.importing', 'Importing…')}</div>
          <div className="blk-progress-sub">{t('imports.importing_sub', 'Keep this page open until it finishes.')}</div>
        </div>
      )}

      {step === 5 && final && (
        <>
          <div className={`imp-verdict ${final.stopped ? 'bad' : countOf(final.results, 'error') ? 'warn' : 'ok'}`} role="status">
            {final.stopped
              ? t('imports.stopped', { reason: final.stopped, defaultValue: 'The import stopped: {{reason}} The rows marked “Not imported” were not saved; check them again before importing them.' })
              : t('imports.done', { created: int(countOf(final.results, 'create')), updated: int(countOf(final.results, 'update')),
                defaultValue: 'Import finished: {{created}} created, {{updated}} updated.' })}
          </div>

          {logins.length > 0 && (
            <div className="imp-logins" role="region" aria-label={t('imports.logins_title', 'New logins')}>
              <Key width={20} height={20} />
              <div>
                <div className="imp-logins-title">{t('imports.logins_title', 'New logins')}: {int(logins.length)}</div>
                <div className="imp-logins-sub">
                  {loginsSaved ? t('imports.logins_saved', 'Saved. Share each login with its owner privately.')
                    : t('imports.logins_desc', 'Download them now: the temporary passwords are shown only this once.')}
                </div>
              </div>
              <button type="button" className="blk-btn-primary" onClick={downloadLogins}>
                <Download width={14} height={14} /> {t('imports.download_logins', 'Download the logins')}
              </button>
            </div>
          )}

          {renderResults(final.results, true)}

          <div className="blk-action-bar">
            <button type="button" className="blk-btn-secondary" onClick={reset}><RefreshDouble width={14} height={14} /> {t('imports.start_over', 'Import another file')}</button>
            <div className="imp-actions">
              {countOf(final.results, 'error') > 0 && (
                <button type="button" className="blk-btn-secondary" onClick={() => downloadProblems(final.results)}>
                  <Download width={14} height={14} /> {t('imports.download_not_imported', 'Rows not imported (CSV)')}
                </button>
              )}
              <Link className="blk-btn-primary" to={LIST_PAGE[kind]}>{t(`imports.${kind}.view`, VIEW_FALLBACK[kind])} <Next width={14} height={14} /></Link>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
