/**
 * Print labels: choose the paper (4×6 or 4×4 thermal, A6, A5, A4 with 1, 2 or 4 labels, Letter with 4), then Print
 * (a hidden frame and the browser's print window; a new tab where a browser can't print a PDF from a frame) or
 * Download PDF. The last choice is remembered per company in this browser; the first time it is the company's label
 * size from Settings (GET /packages/label-formats).
 *   POST {endpoint} { order_ids | package_ids, format }  → the PDF (lib/shipping-labels.js; X-Label-Count, X-Label-Pages)
 * Props: open, onClose, orderIds (the ids to print: orders for /orders/labels, packages for /packages/labels),
 *   endpoint = '/orders/labels', labelCount (how many labels, when the caller knows: an order prints one per box),
 *   onDone({ action: 'print' | 'download', format, count, pages }) after the labels were made.
 * Callers: const { openLabelPrint, labelPrintDialog } = useLabelPrint();  openLabelPrint(ids, { endpoint, labelCount, onDone });
 * and render {labelPrintDialog}.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, Printer, Download, WarningTriangle, OpenNewWindow } from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';
import { AuthContext } from '../../context/AuthContext';
import '../../pages/CRMPages.css';
import './LabelPrintDialog.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

// The formats (as lib/shipping-labels.js FORMATS): page size in points, labels across and down
export const LABEL_FORMATS = [
  { key: '4x6', group: 'labels', w: 288, h: 432, cols: 1, rows: 1, thermal: true },
  { key: '4x4', group: 'labels', w: 288, h: 288, cols: 1, rows: 1, thermal: true },
  { key: 'A6', group: 'labels', w: 297.64, h: 419.53, cols: 1, rows: 1 },
  { key: 'A5', group: 'labels', w: 419.53, h: 595.28, cols: 1, rows: 1 },
  { key: 'A4-1', group: 'sheets', w: 595.28, h: 841.89, cols: 1, rows: 1, sheet: true },
  { key: 'A4-2', group: 'sheets', w: 595.28, h: 841.89, cols: 1, rows: 2, sheet: true },
  { key: 'A4-4', group: 'sheets', w: 595.28, h: 841.89, cols: 2, rows: 2, sheet: true },
  { key: 'LETTER-4', group: 'sheets', w: 612, h: 792, cols: 2, rows: 2, sheet: true },
];
const BY_KEY = Object.fromEntries(LABEL_FORMATS.map(f => [f.key, f]));
const perPage = (f) => f.cols * f.rows;

// The last format, per company, in this browser
const storeKey = (tenantId) => `traseallo.labelFormat.${tenantId || 'default'}`;
function readStored(tenantId) {
  try { const v = localStorage.getItem(storeKey(tenantId)); return BY_KEY[v] ? v : null; } catch { return null; }
}
function writeStored(tenantId, key) {
  try { localStorage.setItem(storeKey(tenantId), key); } catch { /* private mode: nothing kept */ }
}

/* The company's label size from Settings, once per page load */
let defaultFormat = null;
function loadDefaultFormat() {
  if (!defaultFormat) {
    defaultFormat = api.get('/packages/label-formats')
      .then(r => (r?.success && BY_KEY[r.data?.default_format] ? r.data.default_format : 'A6'))
      .catch(() => 'A6');
  }
  return defaultFormat;
}

/* A hidden frame holding the last printed PDF: it stays until the next print (closing it while the browser's print
   window is still open would cancel the print) */
let printFrame = null;
function dropPrintFrame(keepUrl = null) {
  if (!printFrame) return;
  const { el, url } = printFrame;
  printFrame = null;
  el.remove();
  if (url !== keepUrl) setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Browsers that can't print a PDF from a frame: phones and tablets, Safari, and any browser without a PDF viewer
function framePrintWorks() {
  if (typeof navigator === 'undefined') return false;
  if (navigator.pdfViewerEnabled === false) return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return false;   // iPad asking for the desktop site
  if (/Safari/.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(ua)) return false;
  return true;
}

/* Prints a PDF (an object URL) through a hidden frame → true when the print window was asked for */
function printInFrame(url) {
  return new Promise((resolve) => {
    dropPrintFrame(url);
    const el = document.createElement('iframe');
    el.setAttribute('aria-hidden', 'true');
    el.tabIndex = -1;
    el.title = 'labels';
    Object.assign(el.style, { position: 'fixed', right: '0', bottom: '0', width: '1px', height: '1px', border: '0', opacity: '0', pointerEvents: 'none' });
    let settled = false;
    const finish = (ok) => { if (!settled) { settled = true; resolve(ok); } };
    const timer = setTimeout(() => finish(false), 15000);
    el.onload = () => {
      // The PDF viewer needs a moment after the frame loads
      setTimeout(() => {
        clearTimeout(timer);
        try {
          const win = el.contentWindow;
          if (!win) { finish(false); return; }
          win.focus();
          win.print();
          finish(true);
        } catch { finish(false); }
      }, 300);
    };
    printFrame = { el, url };
    el.src = url;
    document.body.appendChild(el);
  });
}

function saveFile(url, name) {
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}

/* A small drawing of the page: its shape, where the labels sit and the cut lines */
function PageSketch({ f }) {
  const box = 52;
  const k = box / Math.max(f.w, f.h);
  const pw = f.w * k, ph = f.h * k;
  const x0 = (box - pw) / 2 + 2, y0 = (box - ph) / 2 + 2;
  const m = f.sheet ? 18 * k : 0, gap = f.sheet ? 18 * k : 0;
  const cw = (pw - 2 * m - (f.cols - 1) * gap) / f.cols;
  const ch = (ph - 2 * m - (f.rows - 1) * gap) / f.rows;
  const cells = [];
  for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) cells.push({ x: x0 + m + c * (cw + gap), y: y0 + m + r * (ch + gap) });
  const label = ({ x, y }, i) => {
    const turned = cw > ch && !f.thermal;   // A4 with 2: the label lies on its side
    const p = Math.min(cw, ch) * 0.12;
    const lines = [];
    if (turned) {
      lines.push(<rect key="b" x={x + cw - p - ch * 0.16} y={y + p} width={ch * 0.16 * 0.9} height={ch - 2 * p} className="lpd-sk-bar" />);
      for (let j = 0; j < 3; j++) lines.push(<rect key={j} x={x + cw - p - ch * 0.3 - j * ch * 0.12} y={y + p} width={ch * 0.05} height={(ch - 2 * p) * (j === 0 ? 0.7 : 0.5)} className="lpd-sk-line" />);
    } else {
      lines.push(<rect key="b" x={x + p} y={y + p} width={cw - 2 * p} height={ch * 0.16} className="lpd-sk-bar" />);
      for (let j = 0; j < 3; j++) lines.push(<rect key={j} x={x + p} y={y + p + ch * 0.28 + j * ch * 0.12} width={(cw - 2 * p) * (j === 0 ? 0.75 : 0.5)} height={ch * 0.05} className="lpd-sk-line" />);
    }
    return <g key={i}>{f.sheet && <rect x={x} y={y} width={cw} height={ch} rx={0.8} className="lpd-sk-label" />}{lines}</g>;
  };
  const cuts = [];
  for (let c = 1; c < f.cols; c++) { const x = x0 + m + c * cw + (c - 0.5) * gap; cuts.push(<line key={`c${c}`} x1={x} y1={y0} x2={x} y2={y0 + ph} className="lpd-sk-cut" />); }
  for (let r = 1; r < f.rows; r++) { const y = y0 + m + r * ch + (r - 0.5) * gap; cuts.push(<line key={`r${r}`} x1={x0} y1={y} x2={x0 + pw} y2={y} className="lpd-sk-cut" />); }
  return (
    <svg className="lpd-sketch" width={box + 4} height={box + 4} viewBox={`0 0 ${box + 4} ${box + 4}`} aria-hidden="true" focusable="false">
      <rect x={x0} y={y0} width={pw} height={ph} rx={f.thermal ? 3 : 1.5} className="lpd-sk-page" />
      {cuts}
      {cells.map(label)}
    </svg>
  );
}

export default function LabelPrintDialog({ open, onClose, orderIds = [], endpoint = '/orders/labels', labelCount, onDone }) {
  const { t } = useTranslation();
  const auth = useContext(AuthContext) || {};
  const tenantId = auth.tenant?.id ?? auth.user?.tenant_id ?? null;
  const [busy, setBusy] = useState(null);       // 'print' | 'download' while the PDF is made
  const dialogRef = useModalA11y(open, onClose, { closeOnEsc: !busy });
  const [format, setFormat] = useState(() => readStored(tenantId));
  const [made, setMade] = useState(null);        // { format, url, name, count, pages } the last PDF, reused for the same format
  const [status, setStatus] = useState(null);    // { kind: 'ok' | 'tab' | 'blocked', text, url }
  const [error, setError] = useState('');
  const madeRef = useRef(null);

  const ids = useMemo(() => [...(orderIds || [])], [orderIds]);
  const idsKey = /\/packages\//.test(endpoint) ? 'package_ids' : 'order_ids';

  // The first time for this company: the label size from Settings
  useEffect(() => {
    if (!open || format) return undefined;
    let live = true;
    loadDefaultFormat().then(k => { if (live) setFormat(f => f || k); });
    return () => { live = false; };
  }, [open, format]);

  useEffect(() => { madeRef.current = made; }, [made]);
  // The PDF kept for reuse is freed when the dialog goes (a printed one lives on in the print frame)
  useEffect(() => () => {
    const m = madeRef.current;
    if (m?.url && printFrame?.url !== m.url) setTimeout(() => URL.revokeObjectURL(m.url), 60000);
  }, []);

  if (!open) return null;

  const f = BY_KEY[format] || null;
  const names = {
    '4x6': t('labelPrint.fmt_4x6', '4×6 in'),
    '4x4': t('labelPrint.fmt_4x4', '4×4 in'),
    A6: t('labelPrint.fmt_a6', 'A6'),
    A5: t('labelPrint.fmt_a5', 'A5'),
    'A4-1': t('labelPrint.fmt_a4', 'A4'),
    'A4-2': t('labelPrint.fmt_a4', 'A4'),
    'A4-4': t('labelPrint.fmt_a4', 'A4'),
    'LETTER-4': t('labelPrint.fmt_letter', 'Letter'),
  };
  const hints = {
    '4x6': t('labelPrint.hint_thermal', 'Thermal printer'),
    '4x4': t('labelPrint.hint_thermal', 'Thermal printer'),
    A6: t('labelPrint.hint_a6', '105×148 mm'),
    A5: t('labelPrint.hint_a5', '148×210 mm'),
    'A4-1': t('labelPrint.per_page_1', '1 per page'),
    'A4-2': t('labelPrint.per_page_2', '2 per page'),
    'A4-4': t('labelPrint.per_page_4', '4 per page'),
    'LETTER-4': t('labelPrint.per_page_4', '4 per page'),
  };

  // "12 labels on 3 A4 pages" (the server's own count once the PDF is made)
  const summaryFor = (fmt, count) => {
    const labels = t('labelPrint.labels', { count, defaultValue_one: '{{count}} label', defaultValue: '{{count}} labels' });
    if (!fmt) return labels;
    if (!fmt.sheet) return t('labelPrint.summary_single', '{{labels}}, one per page', { labels });
    const n = Math.ceil(count / perPage(fmt));
    const pages = t('labelPrint.sheet_pages', { count: n, paper: names[fmt.key], defaultValue_one: '{{count}} {{paper}} page', defaultValue: '{{count}} {{paper}} pages' });
    return t('labelPrint.summary_sheets', '{{labels}} on {{pages}}', { labels, pages });
  };
  const known = made && made.format === format ? made.count : null;
  const count = known ?? (labelCount > 0 ? labelCount : ids.length);
  const canAct = !!f && ids.length > 0 && !busy;

  const choose = (key) => {
    if (busy) return;
    setFormat(key);
    writeStored(tenantId, key);
    setStatus(null);
    setError('');
  };

  // The PDF for the chosen format (made once per format while the dialog is open)
  const getPdf = async () => {
    if (made && made.format === format) return made;
    const token = localStorage.getItem('crm_token');
    const res = await fetch(`${API_URL}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      credentials: 'include',
      body: JSON.stringify({ [idsKey]: ids, format }),
    });
    if (res.status === 401) { localStorage.removeItem('crm_token'); window.location.href = '/login'; throw new Error('Session expired'); }
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.includes('application/pdf')) {
      let msg = '';
      if (type.includes('application/json')) { try { msg = (await res.json())?.message || ''; } catch { /* none */ } }
      throw new Error(msg || t('labelPrint.failed', 'Couldn’t make the labels. Try again.'));
    }
    const blob = await res.blob();
    const next = {
      format,
      url: URL.createObjectURL(blob),
      name: /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || `labels-${format.toLowerCase()}.pdf`,
      count: Number(res.headers.get('x-label-count')) || count,
      pages: Number(res.headers.get('x-label-pages')) || null,
    };
    if (made?.url && printFrame?.url !== made.url) URL.revokeObjectURL(made.url);
    setMade(next);
    return next;
  };

  const print = async () => {
    if (!canAct) return;
    const viaFrame = framePrintWorks();
    // Where a frame can't print, a tab opened now (while the click still counts) takes the PDF
    const tab = viaFrame ? null : window.open('', '_blank');
    setBusy('print'); setError(''); setStatus(null);
    try {
      const pdf = await getPdf();
      const summary = summaryFor(BY_KEY[pdf.format], pdf.count);
      if (viaFrame && await printInFrame(pdf.url)) {
        onDone?.({ action: 'print', format: pdf.format, count: pdf.count, pages: pdf.pages });
        onClose?.();
        return;
      }
      if (tab && !tab.closed) tab.location.href = pdf.url;
      const opened = (tab && !tab.closed) || (!tab && !!window.open(pdf.url, '_blank'));
      setStatus(opened
        ? { kind: 'tab', text: t('labelPrint.opened_tab', 'The labels opened in a new tab. Print them from there.') }
        : { kind: 'blocked', text: t('labelPrint.blocked', 'Your browser blocked the new tab.'), url: pdf.url });
      if (!opened && tab && !tab.closed) tab.close();
      onDone?.({ action: 'print', format: pdf.format, count: pdf.count, pages: pdf.pages, summary });
    } catch (e) {
      if (tab && !tab.closed) tab.close();
      setError(e.message || t('labelPrint.failed', 'Couldn’t make the labels. Try again.'));
    } finally { setBusy(null); }
  };

  const download = async () => {
    if (!canAct) return;
    setBusy('download'); setError(''); setStatus(null);
    try {
      const pdf = await getPdf();
      saveFile(pdf.url, pdf.name);
      setStatus({ kind: 'ok', text: t('labelPrint.downloaded', 'Downloaded: {{summary}}', { summary: summaryFor(BY_KEY[pdf.format], pdf.count) }) });
      onDone?.({ action: 'download', format: pdf.format, count: pdf.count, pages: pdf.pages });
    } catch (e) {
      setError(e.message || t('labelPrint.failed', 'Couldn’t make the labels. Try again.'));
    } finally { setBusy(null); }
  };

  const groups = [
    { key: 'labels', title: t('labelPrint.group_labels', 'Label sizes') },
    { key: 'sheets', title: t('labelPrint.group_sheets', 'Office paper') },
  ];

  return (
    <div className="lpd-overlay" onClick={busy ? undefined : onClose}>
      <div ref={dialogRef} className="lpd-modal" role="dialog" aria-modal="true" aria-labelledby="lpd-title" onClick={e => e.stopPropagation()}>
        <div className="lpd-header">
          <div className="lpd-header-icon" aria-hidden="true"><Printer width={22} height={22} /></div>
          <div>
            <h3 id="lpd-title" className="lpd-title">{t('labelPrint.title', 'Print labels')}</h3>
            <p className="lpd-subtitle">{t('labelPrint.subtitle', 'Choose the paper you print on. We keep your choice for next time.')}</p>
          </div>
          <button type="button" className="lpd-close" onClick={onClose} disabled={!!busy} aria-label={t('common.close', 'Close')} title={t('common.close', 'Close')}>
            <Xmark width={18} height={18} aria-hidden="true" />
          </button>
        </div>

        <div className="lpd-body">
          {groups.map(g => (
            <div key={g.key} className="lpd-group">
              <span className="lpd-label" id={`lpd-g-${g.key}`}>{g.title}</span>
              <div className="lpd-tiles" role="radiogroup" aria-labelledby={`lpd-g-${g.key}`}>
                {LABEL_FORMATS.filter(x => x.group === g.key).map(x => {
                  const on = format === x.key;
                  return (
                    <button key={x.key} type="button" role="radio" aria-checked={on} className={`lpd-tile${on ? ' on' : ''}`}
                      onClick={() => choose(x.key)} disabled={!!busy} aria-label={`${names[x.key]}, ${hints[x.key]}`} data-format={x.key}>
                      <PageSketch f={x} />
                      <span className="lpd-tile-name">{names[x.key]}</span>
                      <span className="lpd-tile-hint">{hints[x.key]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          <div className="lpd-summary" aria-live="polite">
            {f ? <strong>{summaryFor(f, count)}</strong> : <span>{t('common.loading', 'Loading…')}</span>}
            {endpoint === '/orders/labels' && !(labelCount > 0) && known == null && (
              <span className="lpd-hint">{t('labelPrint.per_package_note', 'An order with several packages gets a label for each package.')}</span>
            )}
          </div>

          {error && <p className="lpd-error" role="alert"><WarningTriangle width={14} height={14} aria-hidden="true" /> {error}</p>}
          {status && (
            <p className={`lpd-status ${status.kind}`} role="status">
              {status.text}
              {status.kind === 'blocked' && (
                <a className="lpd-link" href={status.url} target="_blank" rel="noopener noreferrer">
                  <OpenNewWindow width={13} height={13} aria-hidden="true" /> {t('labelPrint.open_pdf', 'Open the labels')}
                </a>
              )}
            </p>
          )}
        </div>

        <div className="lpd-actions">
          <button type="button" className="module-btn module-btn-outline on-light" onClick={download} disabled={!canAct}>
            <Download width={16} height={16} aria-hidden="true" />
            {busy === 'download' ? t('labelPrint.making', 'Making the labels…') : t('labelPrint.download', 'Download PDF')}
          </button>
          <button type="button" data-modal-primary className="module-btn module-btn-primary" onClick={print} disabled={!canAct}>
            <Printer width={16} height={16} aria-hidden="true" />
            {busy === 'print' ? t('labelPrint.making', 'Making the labels…') : t('labelPrint.print', 'Print')}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Opens the Print labels window from anywhere:
 *   const { openLabelPrint, labelPrintDialog } = useLabelPrint();
 *   openLabelPrint(ids, { endpoint: '/packages/labels', labelCount, onDone });   …   {labelPrintDialog}
 */
export function useLabelPrint(defaults = {}) {
  const [req, setReq] = useState(null);
  const openLabelPrint = useCallback((ids, opts = {}) => {
    const list = [...(ids || [])];
    if (list.length) setReq({ ids: list, ...opts });
  }, []);
  const close = useCallback(() => setReq(null), []);
  const labelPrintDialog = req ? (
    <LabelPrintDialog open orderIds={req.ids} endpoint={req.endpoint || defaults.endpoint || '/orders/labels'}
      labelCount={req.labelCount} onDone={req.onDone || defaults.onDone} onClose={close} />
  ) : null;
  return { openLabelPrint, closeLabelPrint: close, labelPrintDialog };
}
