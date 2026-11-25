/**
 * Driver run sheet: choose a driver and the days, get the printed list of their deliveries (by zone)
 * or pickups (by merchant) for those days, for the driver to take on paper (lib/run-sheet.js).
 *   GET  /api/run-sheets/preview?driver_id&date&date_to&kind&include_done  what the sheet will hold
 *   POST /api/run-sheets/pdf  { driver_id, date, date_to, kind, include_done, labels, lang }  the PDF
 * The PDF gets its words from here, in the user's language (Hindi, Japanese, Chinese use English).
 * The preview lists the sheet's orders under their zone (or shipper), with a search (Nov 23 2026, owner: "also in driver
 * run sheet add search filter"; runSheetSearch.js). The search only narrows the list: the sheet always prints every order.
 * The Driver field is searchable too (owner, Nov 23 2026, with a screenshot of the open driver list: "still as is"): type a
 * name, phone (with 0 or the country code, either way round) or plate (lib/pickMatch.js, as the Dispatch and Orders driver
 * filters, plus the phone's other forms from runSheetSearch.js).
 * Props: open, drivers (optional, else loaded), initialDriverId, initialDay, initialKind, onClose.
 */
import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, Notes, Printer, Download, WarningTriangle, Search, Check, NavArrowDown } from 'iconoir-react';
import api from '../../lib/api';
import i18n from '../../i18n';
import useModalA11y from '../../hooks/useModalA11y';
import { AuthContext } from '../../context/AuthContext';
import { fmtCurrency } from '../../utils/currency';
import { pdfLang } from '../reports/reportLabels';
import { companyDay, dayLabel } from '../assign/DayField';
import { orderKeys, runSheetMatcher, phoneForms } from './runSheetSearch';
import { pickMatcher } from '../../lib/pickMatch';
import '../../pages/CRMPages.css';
import './RunSheetDialog.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const MAX_DAYS = 31; // as lib/run-sheet.js
// A name and a number each keep their own direction side by side (an Arabic name next to +971…)
const isolate = (s) => String.fromCharCode(0x2068) + s + String.fromCharCode(0x2069);
const COLUMNS = ['barcode', 'remarks', 'attempt', 'cod', 'collect', 'area', 'mobile', 'receiver', 'shipper', 'tracking', 'job', 'packages', 'day', 'address', 'reference'];
const COLUMN_FALLBACK = {
  barcode: 'Barcode', remarks: 'Remarks', attempt: 'Attempt', cod: 'COD', collect: 'To collect', area: 'Area', mobile: 'Mobile', receiver: 'Receiver',
  shipper: 'Shipper', tracking: 'Tracking No', job: 'Job No', packages: 'Packages', day: 'Day', address: 'Address', reference: 'Ref',
};

/* The words the PDF needs, in the user's language */
export function runSheetLabels(lang) {
  const t = i18n.getFixedT(pdfLang(lang));
  const ph = (n) => `{{${n}}}`;
  return {
    title: t('runSheet.pdf.title', 'Driver Run Sheet'),
    driver_mobile: t('runSheet.pdf.driver_mobile', 'Driver Mobile'),
    total_shipments: t('runSheet.pdf.total_shipments', 'Total Shipments'),
    total_pickups: t('runSheet.pdf.total_pickups', 'Total Pickups'),
    total_cod: t('runSheet.pdf.total_cod', 'Total COD'),
    // The cash to collect at the door: the merchants' COD plus the fee and VAT when customers pay them (Nov 19 2026)
    total_collect: t('runSheet.pdf.total_collect', 'Total to collect'),
    collect_split_total: t('runSheet.pdf.collect_split_total', 'COD for merchants {{cod}} + fees and VAT {{fee}}', { cod: ph('cod'), fee: ph('fee') }),
    collect_split: t('runSheet.pdf.collect_split', '{{cod}} + {{fee}} fee', { cod: ph('cod'), fee: ph('fee') }),
    dated: t('runSheet.pdf.dated', 'Dated'),
    dated_range: t('runSheet.pdf.dated_range', '{{from}} to {{to}}', { from: ph('from'), to: ph('to') }),
    zone_names: t('runSheet.pdf.zone_names', 'Zone Names'),
    merchants: t('runSheet.pdf.merchants', 'Merchants'),
    zone_name: t('runSheet.pdf.zone_name', 'Zone Name'),
    merchant: t('runSheet.pdf.merchant', 'Merchant'),
    no_zone: t('runSheet.pdf.no_zone', 'No zone'),
    empty_delivery: t('runSheet.pdf.empty_delivery', 'No deliveries for this driver on this day.'),
    empty_pickup: t('runSheet.pdf.empty_pickup', 'No pickups for this driver on this day.'),
    empty_delivery_range: t('runSheet.pdf.empty_delivery_range', 'No deliveries for this driver in these days.'),
    empty_pickup_range: t('runSheet.pdf.empty_pickup_range', 'No pickups for this driver in these days.'),
    page: t('runSheet.pdf.page', 'Page {{n}} of {{total}}', { n: ph('n'), total: ph('total') }),
    // The address line under each order: the door after the address (Nov 19 2026)
    floor: t('runSheet.pdf.floor', 'Floor {{n}}', { n: ph('n') }),
    flat: t('runSheet.pdf.flat', 'Flat {{n}}', { n: ph('n') }),
    col: Object.fromEntries(COLUMNS.map(k => [k, t(`runSheet.pdf.col.${k}`, COLUMN_FALLBACK[k])])),
    sign: {
      driver: t('runSheet.pdf.sign_driver', 'Driver signature'),
      dispatcher: t('runSheet.pdf.sign_dispatcher', 'Dispatcher signature'),
      cash: t('runSheet.pdf.sign_cash', 'Cash handed in'),
    },
  };
}

export default function RunSheetDialog({ open, drivers: given = null, initialDriverId = null, initialDay = '', initialKind = 'delivery', onClose }) {
  const { t, i18n: inst } = useTranslation();
  const lang = inst.resolvedLanguage || inst.language;
  const { tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const dialogRef = useModalA11y(open, onClose);

  const [loaded, setLoaded] = useState(null); // drivers fetched here when none are given
  const [driverId, setDriverId] = useState(initialDriverId ? String(initialDriverId) : '');
  const [dayFrom, setDayFrom] = useState(initialDay || companyDay(0));
  const [dayTo, setDayTo] = useState(initialDay || companyDay(0));
  const [kind, setKind] = useState(initialKind === 'pickup' ? 'pickup' : 'delivery');
  const [includeDone, setIncludeDone] = useState(false);
  const [preview, setPreview] = useState(null); // { totals, groups } | { error }
  const [previewBusy, setPreviewBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printed, setPrinted] = useState(null); // { number, url, name }
  const [error, setError] = useState('');
  const [search, setSearch] = useState(''); // narrows the listed orders only, never the printed sheet
  const searchRef = useRef(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!open || given) return;
    api.get('/drivers?limit=500').then(r => setLoaded(r?.success ? r.data || [] : [])).catch(() => setLoaded([]));
  }, [open, given]);

  const drivers = useMemo(() => (given || loaded || [])
    .filter(d => d.is_active !== false && d.is_active !== 0 || String(d.id) === driverId)
    .sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || ''))), [given, loaded, driverId]);

  const tooLong = (Date.parse(dayTo) - Date.parse(dayFrom)) / 86400000 + 1 > MAX_DAYS;
  const rangeError = t('runSheet.bad_range', 'Choose up to 31 days.');

  // What the sheet will hold, whenever the choice changes
  useEffect(() => {
    if (!open || !driverId || !dayFrom || !dayTo) { setPreview(null); return undefined; }
    if (tooLong) { seq.current++; setPreviewBusy(false); setPreview({ error: rangeError }); return undefined; }
    const mine = ++seq.current;
    setPreviewBusy(true);
    setPrinted(null);
    setError('');
    const q = new URLSearchParams({ driver_id: driverId, date: dayFrom, date_to: dayTo, kind, ...(includeDone ? { include_done: '1' } : {}) });
    api.get(`/run-sheets/preview?${q}`)
      .then(r => {
        if (mine !== seq.current) return;
        setPreview(r?.success ? r.data : { error: r?.code === 'BAD_DATE' ? t('assignDay.bad_date', 'Choose a day within a year from today') : r?.code === 'BAD_RANGE' ? rangeError : (r?.message || t('runSheet.load_failed', 'Couldn’t load the sheet. Try again.')) });
      })
      .catch(() => { if (mine === seq.current) setPreview({ error: t('runSheet.load_failed', 'Couldn’t load the sheet. Try again.') }); })
      .finally(() => { if (mine === seq.current) setPreviewBusy(false); });
    return undefined;
  }, [open, driverId, dayFrom, dayTo, kind, includeDone]);

  // The sheet's orders with their search keys, once per preview (an older backend sends no orders: no list, no search)
  const listGroups = useMemo(() => {
    const gs = preview && !preview.error ? preview.groups || [] : [];
    if (!gs.length || !gs.every(g => Array.isArray(g.orders))) return null;
    return gs.map(g => ({ ...g, orders: g.orders.map(o => ({ ...o, keys: orderKeys(o, g.name || '') })) }));
  }, [preview]);
  const matcher = useMemo(() => runSheetMatcher(search), [search]);
  const shownGroups = useMemo(() => (listGroups || [])
    .map(g => ({ ...g, shown: matcher ? g.orders.filter(o => matcher(o.keys)) : g.orders }))
    .filter(g => g.shown.length), [listGroups, matcher]);

  // Object URLs of printed sheets are freed when the dialog goes
  useEffect(() => () => { if (printed?.url) setTimeout(() => URL.revokeObjectURL(printed.url), 60000); }, [printed]);

  if (!open) return null;

  const shipments = preview?.totals?.shipments || 0;
  const canPrint = !!driverId && !previewBusy && !preview?.error && !printing;
  const oneDay = dayFrom === dayTo;
  const rangeText = oneDay ? dayLabel(dayFrom, t, lang)
    : t('runSheet.range_label', { from: dayLabel(dayFrom, t, lang), to: dayLabel(dayTo, t, lang), defaultValue: '{{from}} to {{to}}' });
  const shortcuts = [
    { key: 'today', label: t('assignDay.today', 'Today'), from: companyDay(0), to: companyDay(0) },
    { key: 'tomorrow', label: t('assignDay.tomorrow', 'Tomorrow'), from: companyDay(1), to: companyDay(1) },
    { key: 'week', label: t('runSheet.next_7', 'Next 7 days'), from: companyDay(0), to: companyDay(6) },
  ];
  const pickFrom = (v) => { if (!v) return; setDayFrom(v); if (v > dayTo) setDayTo(v); };
  const pickTo = (v) => { if (!v) return; setDayTo(v); if (v < dayFrom) setDayFrom(v); };

  const print = async () => {
    if (!canPrint) return;
    // A tab opened now, while the click still counts, so the browser doesn't block it; the PDF goes there
    const tab = window.open('', '_blank');
    setPrinting(true);
    setError('');
    try {
      const token = localStorage.getItem('crm_token');
      const res = await fetch(`${API_URL}/run-sheets/pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        credentials: 'include',
        body: JSON.stringify({ driver_id: Number(driverId), date: dayFrom, date_to: dayTo, kind, include_done: includeDone, labels: runSheetLabels(lang), lang: pdfLang(lang) }),
      });
      const type = res.headers.get('content-type') || '';
      if (!res.ok || !type.includes('application/pdf')) {
        let msg = '';
        if (type.includes('application/json')) { try { msg = (await res.json())?.message || ''; } catch { /* none */ } }
        throw new Error(msg || t('runSheet.print_failed', 'Couldn’t make the sheet. Try again.'));
      }
      const blob = await res.blob();
      const number = res.headers.get('x-run-sheet') || '';
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'run-sheet.pdf';
      const url = URL.createObjectURL(blob);
      const opened = !!tab && !tab.closed;
      setPrinted({ number, url, name, opened });
      if (opened) tab.location.href = url;
      else saveFile(url, name); // the browser blocked the tab: save it instead
    } catch (e) {
      if (tab && !tab.closed) tab.close();
      setError(e.message || t('runSheet.print_failed', 'Couldn’t make the sheet. Try again.'));
    } finally { setPrinting(false); }
  };

  const driver = drivers.find(d => String(d.id) === driverId);
  const groupLabel = (g) => g.name || (kind === 'delivery' ? t('runSheet.pdf.no_zone', 'No zone') : '');
  const filtering = !!matcher;
  const shownCount = shownGroups.reduce((n, g) => n + g.shown.length, 0);
  const clearSearch = () => { setSearch(''); searchRef.current?.focus(); };
  // One order: its number and the shipper's reference, the cash to collect, then who, where (and the day on a range)
  const orderSub = (o) => [o.receiver && isolate(o.receiver), o.mobile && isolate(o.mobile), o.area && isolate(o.area),
    kind === 'delivery' && o.shipper ? isolate(o.shipper) : '', !oneDay && o.day ? dayLabel(o.day, t, lang) : ''].filter(Boolean).join(' · ');

  return (
    <div className="rsd-overlay" onClick={onClose}>
      <div ref={dialogRef} className="rsd-modal" role="dialog" aria-modal="true" aria-labelledby="rsd-title" onClick={e => e.stopPropagation()}>
        <div className="rsd-header">
          <div className="rsd-header-icon" aria-hidden="true"><Notes width={22} height={22} /></div>
          <div>
            <h3 id="rsd-title" className="rsd-title">{t('runSheet.title', 'Driver run sheet')}</h3>
            <p className="rsd-subtitle">{t('runSheet.subtitle_range', 'Choose a driver and the days. The sheet lists their orders, for the driver to take on paper.')}</p>
          </div>
          <button type="button" className="rsd-close" onClick={onClose} aria-label={t('common.close', 'Close')} title={t('common.close', 'Close')}>
            <Xmark width={18} height={18} aria-hidden="true" />
          </button>
        </div>

        <div className="rsd-body">
          <div className="rsd-field">
            <span className="rsd-label" id="rsd-driver-label">{t('runSheet.driver', 'Driver')}</span>
            <DriverField drivers={drivers} value={driverId} onChange={setDriverId} loading={given === null && loaded === null} />
          </div>

          <div className="rsd-field">
            <span className="rsd-label">{t('runSheet.kind', 'Sheet')}</span>
            <div className="rsd-seg" role="radiogroup" aria-label={t('runSheet.kind', 'Sheet')}>
              {['delivery', 'pickup'].map(k => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
                  {k === 'delivery' ? t('runSheet.deliveries', 'Deliveries') : t('runSheet.pickups', 'Pickups')}
                </button>
              ))}
            </div>
            <span className="rsd-hint">{kind === 'delivery' ? t('runSheet.deliveries_sub', 'By zone, as they go out') : t('runSheet.pickups_sub', 'By merchant, to collect')}</span>
          </div>

          <div className="rsd-field">
            <span className="rsd-label">{t('runSheet.days', 'Days')}</span>
            <div className="rsd-chips">
              {shortcuts.map(c => {
                const on = dayFrom === c.from && dayTo === c.to;
                return (
                  <button key={c.key} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => { setDayFrom(c.from); setDayTo(c.to); }}>
                    {c.label}
                  </button>
                );
              })}
            </div>
            <div className="rsd-dates">
              <label className="rsd-field">
                <span className="rsd-hint">{t('runSheet.from', 'From')}</span>
                <input type="date" className="rsd-input" value={dayFrom} onChange={e => pickFrom(e.target.value)} />
              </label>
              <label className="rsd-field">
                <span className="rsd-hint">{t('runSheet.to', 'To')}</span>
                <input type="date" className="rsd-input" value={dayTo} onChange={e => pickTo(e.target.value)} />
              </label>
            </div>
          </div>

          <label className="rsd-check">
            <input type="checkbox" checked={includeDone} onChange={e => setIncludeDone(e.target.checked)} />
            {kind === 'delivery'
              ? t('runSheet.include_done', 'Also list orders already delivered, failed or returned')
              : t('runSheet.include_done_pickup', 'Also list orders already picked up')}
          </label>

          <div className="rsd-preview" aria-live="polite">
            {!driverId && <p className="rsd-muted">{t('runSheet.pick_first', 'Choose a driver to see their sheet.')}</p>}
            {driverId && previewBusy && <p className="rsd-muted">{t('common.loading', 'Loading…')}</p>}
            {driverId && !previewBusy && preview?.error && (
              <p className="rsd-error"><WarningTriangle width={14} height={14} aria-hidden="true" /> {preview.error}</p>
            )}
            {driverId && !previewBusy && preview && !preview.error && (shipments === 0 ? (
              <p className="rsd-muted">{oneDay
                ? (kind === 'delivery'
                  ? t('runSheet.none_delivery', 'No deliveries for {{name}} on {{day}}. Orders get a day when their driver is assigned.', { name: driver?.full_name || '', day: rangeText })
                  : t('runSheet.none_pickup', 'No pickups for {{name}} on {{day}}.', { name: driver?.full_name || '', day: rangeText }))
                : (kind === 'delivery'
                  ? t('runSheet.none_delivery_range', 'No deliveries for {{name}} in these days. Orders get a day when their driver is assigned.', { name: driver?.full_name || '' })
                  : t('runSheet.none_pickup_range', 'No pickups for {{name}} in these days.', { name: driver?.full_name || '' }))}</p>
            ) : (
              <>
                <div className="rsd-stats">
                  <div className="rsd-stat">
                    <strong>{shipments}</strong>
                    <span>{kind === 'delivery' ? t('runSheet.shipments', 'shipments') : t('runSheet.pickups_count', 'pickups')}</span>
                  </div>
                  {preview.totals.cod > 0 && (
                    <div className="rsd-stat">
                      <strong>{fmtCurrency(preview.totals.cod, cur)}</strong>
                      <span>{kind === 'delivery' ? t('runSheet.to_collect', 'to collect') : t('runSheet.cod', 'COD')}</span>
                      {/* The merchants' COD and the fees with VAT the customers pay at the door */}
                      {kind === 'delivery' && preview.totals.fees > 0.004 && (
                        <small className="rsd-split">{t('runSheet.collect_split', { cod: fmtCurrency(preview.totals.goods, cur), fee: fmtCurrency(preview.totals.fees, cur), defaultValue: 'COD {{cod}} + fees and VAT {{fee}}' })}</small>
                      )}
                    </div>
                  )}
                </div>
                <p className="rsd-muted">{rangeText}</p>
                {!listGroups && (
                  <ul className="rsd-groups">
                    {preview.groups.map((g, i) => (
                      <li key={i}><span>{groupLabel(g) || '—'}</span><span className="rsd-count">{g.shipments}</span></li>
                    ))}
                  </ul>
                )}
                {listGroups && (
                  <>
                    <div className="rsd-find">
                      <div className="rsd-search">
                        <Search width={15} height={15} aria-hidden="true" />
                        <input ref={searchRef} type="text" className="rsd-input rsd-search-input" value={search} onChange={e => setSearch(e.target.value)}
                          // Enter must not print the sheet; Escape clears the search before it closes the dialog
                          onKeyDown={e => {
                            if (e.key === 'Enter') e.preventDefault();
                            if (e.key === 'Escape' && search) { e.preventDefault(); e.stopPropagation(); setSearch(''); }
                          }}
                          placeholder={t('runSheet.search_placeholder', 'Order, ref, customer, phone, area or shipper')}
                          aria-label={t('runSheet.search_label', 'Search the orders on this sheet')} enterKeyHint="search" autoComplete="off" spellCheck={false} />
                        {search && (
                          <button type="button" className="rsd-search-clear" onClick={clearSearch}
                            aria-label={t('clients.fees.clear_search', 'Clear search')} title={t('clients.fees.clear_search', 'Clear search')}>
                            <Xmark width={14} height={14} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <span className="rsd-find-count" aria-live="polite">
                        {filtering ? t('runSheet.showing', '{{shown}} of {{total}} orders', { shown: shownCount, total: shipments }) : ''}
                      </span>
                    </div>
                    {filtering && shownCount === 0 ? (
                      <div className="rsd-nomatch">
                        <p>{t('runSheet.no_match', 'No order matches “{{q}}”.', { q: isolate(search.trim()) })}</p>
                        <button type="button" className="rsd-link" onClick={clearSearch}>{t('runSheet.show_all', 'Show all orders')}</button>
                      </div>
                    ) : (
                      <ul className="rsd-list">
                        {shownGroups.map((g, i) => (
                          <li key={i} className="rsd-group">
                            <div className="rsd-ghead"><span>{groupLabel(g) || '—'}</span><span className="rsd-count">{g.shown.length}</span></div>
                            <ul className="rsd-orders">
                              {g.shown.map(o => (
                                <li key={o.id} className="rsd-order">
                                  <div className="rsd-o-top">
                                    <strong className="rsd-o-no">{isolate(o.order_number || '')}</strong>
                                    {o.reference && <span className="rsd-o-ref">{t('runSheet.pdf.col.reference', 'Ref')} {isolate(o.reference)}</span>}
                                    {o.cod > 0 && <span className="rsd-o-cod">{isolate(fmtCurrency(o.cod, cur))}</span>}
                                  </div>
                                  {orderSub(o) && <div className="rsd-o-sub">{orderSub(o)}</div>}
                                </li>
                              ))}
                            </ul>
                          </li>
                        ))}
                      </ul>
                    )}
                    {filtering && <p className="rsd-hint">{t('runSheet.prints_all', 'The sheet prints all {{count}} orders, not only these.', { count: shipments })}</p>}
                  </>
                )}
              </>
            ))}
          </div>

          {error && <p className="rsd-error" role="alert"><WarningTriangle width={14} height={14} aria-hidden="true" /> {error}</p>}
          {printed && (
            <p className="rsd-done" role="status">
              {printed.opened
                ? t('runSheet.ready', 'Sheet {{number}} is open in a new tab.', { number: printed.number })
                : t('runSheet.saved', 'Sheet {{number}} was downloaded.', { number: printed.number })}{' '}
              <button type="button" className="rsd-link" onClick={() => saveFile(printed.url, printed.name)}>
                <Download width={13} height={13} aria-hidden="true" /> {t('runSheet.download', 'Download')}
              </button>
            </p>
          )}
        </div>

        <div className="rsd-actions">
          <button type="button" className="module-btn module-btn-outline on-light" onClick={onClose}>{t('common.close', 'Close')}</button>
          <button type="button" data-modal-primary className="module-btn module-btn-primary" disabled={!canPrint} onClick={print}>
            <Printer width={16} height={16} aria-hidden="true" />
            {printing ? t('runSheet.printing', 'Making the sheet…') : t('runSheet.print', 'Print run sheet')}
          </button>
        </div>
      </div>
    </div>
  );
}

/* The Driver field: shows the chosen driver; typing searches the drivers by name, phone (with 0 or the country code) or
   plate (lib/pickMatch.js). Arrow keys move, Enter picks (never prints the sheet), Escape closes the list before the dialog.
   With no driver chosen yet the list opens as the field gets focus, so the dialog opens ready to type. */
function DriverField({ drivers, value, onChange, loading }) {
  const { t } = useTranslation();
  const listId = useId();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const options = useMemo(() => drivers.map(d => ({ value: String(d.id), label: d.full_name || `#${d.id}`,
    phone: d.phone || '', plate: d.vehicle_plate || '', keys: [d.phone, ...phoneForms(d.phone), d.vehicle_plate].filter(Boolean).join(' ') })), [drivers]);
  const match = editing ? pickMatcher(q) : null;
  const shown = match ? options.filter(match) : options;
  const chosen = options.find(o => o.value === value);

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) close(); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  // The active row stays in view while the arrow keys move
  useEffect(() => { if (open) listRef.current?.querySelector('[data-active="1"]')?.scrollIntoView?.({ block: 'nearest' }); }, [active, open]);

  const openList = () => {
    if (open) return;
    const at = shown.findIndex(o => o.value === value);
    setOpen(true); setActive(at >= 0 ? at : 0);
  };
  const close = () => { setOpen(false); setEditing(false); setQ(''); };
  const pick = (o) => { onChange(o.value); close(); };
  const type = (v) => { setQ(v); setEditing(true); setOpen(true); setActive(0); };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) openList(); else setActive(a => Math.min(a + 1, shown.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && shown.length) pick(shown[Math.min(active, shown.length - 1)]); else openList(); }
    else if (e.key === 'Escape' && (open || editing)) { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') close();
  };

  const optId = (i) => `${listId}-o${i}`;
  const text = editing ? q : chosen ? `${chosen.label}${chosen.phone ? ` · ${chosen.phone}` : ''}` : '';
  return (
    <div ref={wrapRef} className={`rsd-dsel${open ? ' is-open' : ''}`}>
      <Search className="rsd-dsel-icon" width={15} height={15} aria-hidden="true" />
      <input ref={inputRef} type="text" className="rsd-input rsd-dsel-input" value={text} dir="auto" autoComplete="off" spellCheck={false}
        placeholder={loading ? t('common.loading', 'Loading…') : chosen ? '' : t('runSheet.driver_placeholder', 'Type a driver’s name or phone')}
        onChange={e => type(e.target.value)} onFocus={() => { if (!value) openList(); }} onClick={openList} onKeyDown={onKeyDown}
        role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-labelledby="rsd-driver-label"
        aria-activedescendant={open && shown.length ? optId(Math.min(active, shown.length - 1)) : undefined} />
      {chosen && !editing ? (
        <button type="button" className="rsd-dsel-btn" onClick={() => { onChange(''); setQ(''); setEditing(false); setOpen(true); setActive(0); inputRef.current?.focus(); }}
          aria-label={t('common.clear', 'Clear')} title={t('common.clear', 'Clear')}>
          <Xmark width={14} height={14} aria-hidden="true" />
        </button>
      ) : editing && q ? (
        <button type="button" className="rsd-dsel-btn" onClick={() => { setQ(''); inputRef.current?.focus(); }}
          aria-label={t('clients.fees.clear_search', 'Clear search')} title={t('clients.fees.clear_search', 'Clear search')}>
          <Xmark width={14} height={14} aria-hidden="true" />
        </button>
      ) : (
        <NavArrowDown className="rsd-dsel-caret" width={15} height={15} aria-hidden="true" />
      )}
      {open && (
        <ul id={listId} ref={listRef} role="listbox" className="rsd-dsel-list" aria-labelledby="rsd-driver-label">
          {shown.map((o, i) => (
            <li key={o.value} id={optId(i)} role="option" aria-selected={o.value === value} data-active={i === active ? '1' : undefined}
              className={`rsd-dsel-opt${i === active ? ' is-active' : ''}${o.value === value ? ' is-on' : ''}`}
              onMouseEnter={() => setActive(i)} onMouseDown={e => e.preventDefault()} onClick={() => pick(o)}>
              <span className="rsd-dsel-main">
                <bdi className="rsd-dsel-name">{o.label}</bdi>
                {(o.phone || o.plate) && <span className="rsd-dsel-sub">{[o.phone && isolate(o.phone), o.plate && isolate(o.plate)].filter(Boolean).join(' · ')}</span>}
              </span>
              {o.value === value && <Check width={15} height={15} aria-hidden="true" />}
            </li>
          ))}
          {!shown.length && (
            <li className="rsd-dsel-note" role="presentation">
              {options.length ? t('dispatch.no_drivers_match', 'No drivers match') : loading ? t('common.loading', 'Loading…') : t('dispatch.v2.no_drivers', 'No drivers yet. Add them in Drivers.')}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function saveFile(url, name) {
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}
