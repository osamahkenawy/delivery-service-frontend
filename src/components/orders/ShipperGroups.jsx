/**
 * Orders › By shipper (owner, Nov 21 2026: "a filter for each shipper with their orders under it, and I can send them
 * their orders; one press downloads every shipper's orders, or I tick several shippers and get one file per shipper,
 * organised"). The Orders page's tab and filters, split per shipper (GET /orders/by-shipper, lib/shipper-orders.js):
 *  - a line per shipper: name and phone, their orders (delivered, failed, open), the cash and the fees; open it to see
 *    their orders under it (the list's own rows, a row opens the order), with "Show all in the list" when there are more;
 *  - each line: PDF, CSV and Send on WhatsApp (SendShipperOrdersSheet: a link to their orders PDF);
 *  - tick several (or all): the same for each, a file per shipper in one .zip; with nothing ticked, the bar downloads
 *    every shipper in one press. Our own orders (no shipper) are a line too, last; they have nobody to send to.
 * The PDF's words are the page's language (shipperPdfLabels); the file names are the shipper's name and the days.
 *
 * by="status" (owner, Nov 21 2026: "حط كمان by status"): the same view split by status (GET /orders/by-status), the
 * shipper filter kept: a line per status with its orders, shippers, cash and fees, its orders under it (25 more at a
 * press), PDF and CSV per status (a zip of a file each, POST /orders/by-status/files). No WhatsApp: a status has nobody
 * to send to. Inside an opened status, "Shipper" narrows it to one shipper (each with their count, from GET
 * /orders/by-shipper with that status): its orders and its PDF / CSV are then that shipper's only (owner, Nov 21 2026).
 *
 * Owner, Nov 22 2026 ("نشيل السايق ونحط السيريال ونشيل الوقت"): the orders under a line are numbered 1, 2, 3 in place of
 * their time, and the PDF and CSV files have the same number and no Driver or Time (lib/shipper-orders.js).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Page, Table, NavArrowDown, Whatsapp, Xmark } from 'iconoir-react';
import api from '../../lib/api';
import { pdfLang } from '../reports/reportLabels';
import { shipperPdfLabels, cashWordOf } from './shipperOrdersLabels';
import SendShipperOrdersSheet from './SendShipperOrdersSheet';
import './ShipperGroups.css';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const MAX_SHIPPERS = 300;
const PEEK = 25;
// Two letters for Latin names; Arabic letters join into a word, so an Arabic name shows its first letter (after ال)
const initials = (name) => {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (/[\u0600-\u06ff]/.test(words[0] || '')) return (words[0].replace(/^ال(?=.)/, '')[0] || '');
  return words.slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
};
const n0 = (v) => (Number(v) || 0).toLocaleString('en-US');
// The colour of a status's dot, as the list's chips (OrdersPage TONE)
const TONE = { pending: 'amber', confirmed: 'amber', assigned: 'blue', accepted: 'blue', pickup_assigned: 'blue', picked_up: 'blue',
  in_transit: 'blue', delivery_assigned: 'blue', out_for_delivery: 'blue', delivered: 'green', completed: 'green', failed: 'red',
  returned: 'grey', cancelled: 'grey' };
const STATUS_EN = { pending: 'Pending', confirmed: 'Confirmed', assigned: 'Assigned', accepted: 'Accepted', pickup_assigned: 'Pickup assigned',
  picked_up: 'Picked up', in_transit: 'In transit', delivery_assigned: 'Delivery assigned', out_for_delivery: 'Out for delivery',
  delivered: 'Delivered', failed: 'Failed', returned: 'Returned', cancelled: 'Cancelled' };

/** The file's name from Content-Disposition: the UTF-8 one (Arabic names) first */
function nameFrom(cd, fallback) {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd || '');
  if (star) { try { return decodeURIComponent(star[1]); } catch { /* the plain one below */ } }
  return /filename="([^"]+)"/.exec(cd || '')?.[1] || fallback;
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * filters: the list's filters as GET /orders takes them (search, driver_id, zone_id, city, client_id, from, to, close),
 * with stage and card. scope: { tab, card, period, today } for the words. Row helpers come from the Orders page, so an
 * order here reads as it does in the list: amountCell, timeCell, statusBox, whereOf.
 */
export default function ShipperGroups({ by = 'shipper', filters, filterKey, bump, scope: pageScope, money, onOpenOrder, onShowInList, showToast,
  amountCell, timeCell, statusBox, whereOf, emptyText, shipperOf = (o) => o.client_company || o.client_name || '', fullAddressOf = (o) => o.recipient_address || '' }) {
  const { t, i18n } = useTranslation();
  const byStatus = by === 'status';
  // The words that change with the grouping
  const W = byStatus ? {
    pick_all: t('byStatus.pick_all', 'Choose every status'), count: (n) => t('byStatus.statuses_n', { n, defaultValue: 'Statuses: {{n}}' }),
    for_chosen: t('byStatus.for_chosen', 'For the statuses chosen'), for_all: t('byStatus.for_all', 'Every status, a file each'),
    pdf_each: t('byStatus.pdf_each', 'PDF, a file per status'), csv_each: t('byStatus.csv_each', 'CSV for Excel, a file per status'),
    download_all: t('byStatus.download_all', 'Download every status'), head: t('byStatus.c_status', 'Status'), foot: t('byStatus.c_statuses', 'Statuses'),
    show: t('byStatus.show_orders', 'Show these orders'), hide: t('byStatus.hide_orders', 'Hide these orders'),
    nothing: t('byStatus.nothing', 'No orders in these statuses here, nothing to download'),
    too_many: (total, cap) => t('byStatus.too_many_orders', { total, cap, defaultValue: 'That is {{total}} orders. PDFs take up to {{cap}} at a time: choose fewer statuses or days, or download CSV.' }),
    downloaded: (files, orders) => t('byStatus.downloaded_n', { files, orders, defaultValue: '{{files}} files with {{orders}} orders, one per status' }),
    failed: t('byStatus.failed', 'The statuses did not load. Try again.'),
  } : {
    pick_all: t('byShipper.pick_all', 'Choose every shipper'), count: (n) => t('byShipper.shippers_n', { n, defaultValue: 'Shippers: {{n}}' }),
    for_chosen: t('byShipper.for_chosen', 'For the shippers chosen'), for_all: t('byShipper.for_all', 'Every shipper, a file each'),
    pdf_each: t('byShipper.pdf_each', 'PDF, a file per shipper'), csv_each: t('byShipper.csv_each', 'CSV for Excel, a file per shipper'),
    download_all: t('byShipper.download_all', 'Download every shipper'), head: t('byShipper.c_shipper', 'Shipper'), foot: t('byShipper.c_shipper', 'Shipper'),
    show: t('byShipper.show_orders', 'Show their orders'), hide: t('byShipper.hide_orders', 'Hide their orders'),
    nothing: t('byShipper.nothing', 'No orders for these shippers here, nothing to download'),
    too_many: (total, cap) => t('byShipper.too_many_orders', { total, cap, defaultValue: 'That is {{total}} orders. PDFs take up to {{cap}} at a time: choose fewer shippers or days, or download CSV.' }),
    downloaded: (files, orders) => t('byShipper.downloaded_n', { files, orders, defaultValue: '{{files}} files with {{orders}} orders, one per shipper' }),
    failed: t('byShipper.failed', 'The shippers did not load. Try again.'),
  };
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const [open, setOpen] = useState(() => new Set());
  const [peek, setPeek] = useState({}); // key → { rows, total, loading, failed }
  const [busy, setBusy] = useState(''); // what is being made: 'pdf' | 'csv' (+ ':' + key for one shipper)
  const [sendTo, setSendTo] = useState(null);
  // By status: the shipper picked inside an opened status (key → client id or 'none'), and the shippers in it with counts
  const [subPick, setSubPick] = useState({});
  const [subs, setSubs] = useState({});
  const seq = useRef(0);
  const peekSeq = useRef({});

  const params = useMemo(() => {
    const p = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) p.set(k, v); });
    return p;
  }, [filterKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const id = ++seq.current;
    setLoading(true); setFailed(false);
    api.get(`/orders/${byStatus ? 'by-status' : 'by-shipper'}?${params}`)
      .then(r => {
        if (id !== seq.current) return;
        if (!r?.success) { setFailed(true); return; }
        setData(r.data);
        // Ticks and open lines stay only for shippers still here; open lines load again for the new filters
        const keys = new Set((r.data.groups || []).map(g => g.key));
        setPicked(prev => new Set([...prev].filter(k => keys.has(k))));
        setOpen(prev => new Set([...prev].filter(k => keys.has(k))));
        // Open lines keep their rows on screen while they load again
        setPeek(p => Object.fromEntries(Object.entries(p).filter(([k]) => keys.has(k)).map(([k, v]) => [k, { ...v, stale: true }])));
        setSubs(p => Object.fromEntries(Object.entries(p).filter(([k]) => keys.has(k)).map(([k, v]) => [k, { ...v, stale: true }])));
      })
      .catch(() => { if (id === seq.current) setFailed(true); })
      .finally(() => { if (id === seq.current) setLoading(false); });
  }, [params, bump]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = data?.groups || [];
  // The words say which orders: the tab, its days (the server's) and the number card
  const scope = { ...pageScope, period: data?.period || null, today: data?.today || pageScope.today };
  const nameOf = (g) => (byStatus ? t(`dispatch.status.${g.key}`, STATUS_EN[g.key] || g.key)
    : g.name || t('orders.sheet.our_company', 'Our company (no shipper)'));
  const cashWord = cashWordOf(t, scope.tab);
  const allKeys = groups.map(g => g.key);
  const allPicked = groups.length > 0 && groups.every(g => picked.has(g.key));
  const pickedGroups = groups.filter(g => picked.has(g.key));
  const togglePick = (key) => setPicked(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(allKeys));
  const totals = useMemo(() => groups.reduce((a, g) => ({ orders: a.orders + g.orders, cash: a.cash + g.cash, fees: a.fees + g.fees }), { orders: 0, cash: 0, fees: 0 }), [groups]);

  const statusParam = (key) => (key === 'delivered' ? 'delivered,completed' : key);
  // The shippers inside an opened status, with their counts (the same tab and filters)
  const loadSubs = (key) => {
    setSubs(x => ({ ...x, [key]: { ...(x[key] || {}), loading: true, stale: false } }));
    const p = new URLSearchParams(params);
    p.set('status', statusParam(key));
    api.get(`/orders/by-shipper?${p}`)
      .then(r => setSubs(x => ({ ...x, [key]: r?.success ? { groups: r.data?.groups || [] } : { failed: true } })))
      .catch(() => setSubs(x => ({ ...x, [key]: { failed: true } })));
  };
  useEffect(() => {
    if (!byStatus) return;
    open.forEach(k => { const v = subs[k]; if (!v || (v.stale && !v.loading)) loadSubs(k); });
  }, [open, subs]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickSub = (key, client) => {
    setSubPick(x => ({ ...x, [key]: client }));
    setPeek(x => ({ ...x, [key]: { ...(x[key] || {}), stale: true, rows: undefined } }));
  };

  // A line's orders under it: the list's first rows for the same tab and filters (a status: 25 more at a press)
  const loadPeek = (key, page = 1) => {
    const id = (peekSeq.current[key] || 0) + 1;
    peekSeq.current[key] = id;
    setPeek(p => ({ ...p, [key]: { ...(p[key] || {}), loading: true, stale: false, failed: false } }));
    const p = new URLSearchParams(params);
    if (byStatus) { p.set('status', statusParam(key)); if (subPick[key]) p.set('client_id', subPick[key]); } else p.set('client_id', key);
    p.set('page', String(page)); p.set('limit', String(PEEK));
    const done = (v) => { if (peekSeq.current[key] === id) setPeek(x => ({ ...x, [key]: v })); };
    api.get(`/orders?${p}`)
      .then(r => done(r?.success
        ? { rows: page > 1 ? [...(peek[key]?.rows || []), ...(r.data || [])] : (r.data || []), total: r.pagination?.total || 0, page }
        : { failed: true }))
      .catch(() => done({ failed: true }));
  };
  const toggleOpen = (key) => setOpen(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; });
  // An open line loads its orders, and loads them again after the list's filters change (peek is emptied then)
  useEffect(() => { open.forEach(k => { const v = peek[k]; if (!v || (v.stale && !v.loading)) loadPeek(k); }); }, [open, peek]); // eslint-disable-line react-hooks/exhaustive-deps

  /* The files: one shipper's file, or a .zip with a file each */
  const download = async (keys, format, tag = '', shipper = '', shipperName = '') => {
    if (!keys.length || busy) return;
    if (!byStatus && keys.length > MAX_SHIPPERS) { showToast(t('byShipper.too_many_shippers', { max: MAX_SHIPPERS, defaultValue: 'Choose at most {{max}} shippers at a time.' }), 'warning'); return; }
    setBusy(`${format}${tag}`);
    try {
      // By status keeps the page's shipper filter; by shipper the ticks are the shippers
      const kept = Object.fromEntries(Object.entries(filters).filter(([k, v]) => v && (byStatus || k !== 'client_id')));
      const body = { filters: shipper ? { ...kept, client_id: shipper } : kept,
        ...(byStatus ? { statuses: keys } : { client_ids: keys }), format, labels: shipperPdfLabels(lang, scope), lang: pdfLang(lang) };
      const r = await fetch(`${API_BASE_URL}/orders/${byStatus ? 'by-status' : 'by-shipper'}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('crm_token') || ''}` },
        body: JSON.stringify(body),
      });
      if (r.status === 204) { showToast(W.nothing, 'warning'); return; }
      if (!r.ok) {
        const j = await r.json().catch(() => null);
        if (j?.code === 'TOO_MANY_ORDERS') {
          showToast(W.too_many(n0(j.total), n0(j.cap)), 'warning');
        } else if (j?.code === 'TOO_MANY_SHIPPERS') {
          showToast(t('byShipper.too_many_shippers', { max: MAX_SHIPPERS, defaultValue: 'Choose at most {{max}} shippers at a time.' }), 'warning');
        } else showToast(t('byShipper.download_failed', 'The files could not be made. Try again.'), 'error');
        return;
      }
      const blob = await r.blob();
      const files = Number(r.headers.get('X-Export-Files')) || 1;
      const orders = Number(r.headers.get('X-Export-Total')) || 0;
      let name = nameFrom(r.headers.get('Content-Disposition'), files > 1 ? 'orders.zip' : `orders.${format}`);
      // A status narrowed to one shipper: the shipper's name goes in before the days ("معلق QA Shop 2026-11-21.csv")
      if (shipperName) {
        const clean = String(shipperName).replace(/[\u0000-\u001f\u007f"'\\/:*?<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
        name = name.replace(/ (\d{4}-\d{2}-\d{2}[^.]*)\.(\w+)$/, ` ${clean} $1.$2`);
      }
      saveBlob(blob, name);
      showToast(files > 1
        ? W.downloaded(n0(files), n0(orders))
        : t('byShipper.downloaded_one', { name, defaultValue: 'Downloaded {{name}}' }));
    } catch {
      showToast(t('byShipper.download_failed', 'The files could not be made. Try again.'), 'error');
    } finally { setBusy(''); }
  };

  const sendable = (list) => list.filter(g => g.client_id != null);
  const openSend = (list) => {
    const to = sendable(list);
    if (!to.length) { showToast(t('byShipper.none_to_send', 'Our own orders have no shipper to send to'), 'warning'); return; }
    if (to.length > 200) { showToast(t('byShipper.too_many_shippers', { max: 200, defaultValue: 'Choose at most {{max}} shippers at a time.' }), 'warning'); return; }
    setSendTo(to);
  };

  const fileBtn = (keys, format, tag, label, cls = 'shp-btn', shipper = '', shipperName = '') => (
    <button type="button" className={cls} disabled={!!busy} onClick={() => download(keys, format, tag, shipper, shipperName)}
      aria-label={label} title={label}>
      {format === 'pdf' ? <Page width={15} height={15} aria-hidden="true" /> : <Table width={15} height={15} aria-hidden="true" />}
      <span>{busy === `${format}${tag}` ? t('byShipper.making', 'Making…') : format === 'pdf' ? 'PDF' : 'CSV'}</span>
    </button>
  );

  return (
    <div className="shp" aria-busy={loading}>
      <div className="shp-top">
        <label className="shp-check">
          <input type="checkbox" checked={allPicked} onChange={toggleAll} disabled={!groups.length}
            aria-label={W.pick_all} />
        </label>
        <div className="shp-sum">
          {picked.size > 0
            ? <b>{t('byShipper.chosen', { n: n0(picked.size), defaultValue: '{{n}} chosen' })}</b>
            : <b>{W.count(n0(byStatus ? data?.statuses || 0 : data?.shippers || 0))}</b>}
          <span>{t('byShipper.orders_n', { n: n0(picked.size ? pickedGroups.reduce((a, g) => a + g.orders, 0) : totals.orders), defaultValue: 'Orders: {{n}}' })}</span>
        </div>
        <div className="shp-bulk" role="group" aria-label={picked.size ? W.for_chosen : W.for_all}>
          {picked.size > 0 ? (<>
            {fileBtn([...picked], 'pdf', ':picked', W.pdf_each)}
            {fileBtn([...picked], 'csv', ':picked', W.csv_each)}
            {!byStatus && (
              <button type="button" className="shp-btn wa" disabled={!sendable(pickedGroups).length} onClick={() => openSend(pickedGroups)}>
                <Whatsapp width={15} height={15} aria-hidden="true" /> <span>{t('byShipper.send', 'Send on WhatsApp')}</span>
              </button>
            )}
            <button type="button" className="shp-clear" onClick={() => setPicked(new Set())} aria-label={t('common.clear', 'Clear')}>
              <Xmark width={14} height={14} aria-hidden="true" />
            </button>
          </>) : (<>
            <span className="shp-bulk-label"><Download width={15} height={15} aria-hidden="true" /> {W.download_all}</span>
            {fileBtn(allKeys, 'pdf', ':all', W.pdf_each)}
            {fileBtn(allKeys, 'csv', ':all', W.csv_each)}
          </>)}
        </div>
      </div>

      {groups.length > 0 && (
        <div className="shp-head" aria-hidden="true">
          <span />
          <span>{W.head}</span>
          <span>{t('ordersPage.title', 'Orders')}</span>
          <span>{cashWord}</span>
          <span>{t('rpt.col.fees', 'Fees')}</span>
          <span />
        </div>
      )}
      <ul className="shp-list">
        {groups.map(g => {
          const isOpen = open.has(g.key);
          const pk = peek[g.key];
          const name = nameOf(g);
          return (
            <li key={g.key} className={`shp-item${isOpen ? ' open' : ''}${picked.has(g.key) ? ' sel' : ''}`}>
              <div className="shp-row">
                <label className="shp-check">
                  <input type="checkbox" checked={picked.has(g.key)} onChange={() => togglePick(g.key)}
                    aria-label={t('byShipper.pick', { name, defaultValue: 'Choose {{name}}' })} />
                </label>
                <button type="button" className="shp-who" aria-expanded={isOpen} onClick={() => toggleOpen(g.key)}
                  aria-label={`${name}, ${isOpen ? W.hide : W.show}`}>
                  <NavArrowDown className="shp-caret" width={16} height={16} aria-hidden="true" />
                  {byStatus
                    ? <span className={`shp-avatar st ${TONE[g.key] || 'grey'}`} aria-hidden="true"><i /></span>
                    : <span className={`shp-avatar${g.client_id == null ? ' us' : ''}`} aria-hidden="true">{g.client_id == null ? '•' : initials(name)}</span>}
                  <span className="shp-name"><b><bdi>{name}</bdi></b>
                    {byStatus
                      ? <small>{t('byStatus.shippers_n', { n: n0(g.shippers), defaultValue: 'Shippers: {{n}}' })}</small>
                      : g.phone ? <small dir="ltr">{g.phone}</small> : null}</span>
                </button>
                <div className="shp-n">
                  <b>{n0(g.orders)}</b>
                  <small className="shp-n-word">{t('ordersPage.title', 'Orders')}</small>
                  {!byStatus && <span className="shp-mini">
                    {g.delivered > 0 && <span className="ord-chip small green">{t('byShipper.delivered_n', { n: n0(g.delivered), defaultValue: '{{n}} delivered' })}</span>}
                    {g.problems > 0 && <span className="ord-chip small red">{t('byShipper.problems_n', { n: n0(g.problems), defaultValue: '{{n}} failed' })}</span>}
                    {g.open > 0 && scope.tab !== 'current' && scope.tab !== 'scheduled' && <span className="ord-chip small blue">{t('byShipper.open_n', { n: n0(g.open), defaultValue: '{{n}} open' })}</span>}
                  </span>}
                </div>
                <div className="shp-money cash"><b><bdi dir="ltr">{money(g.cash)}</bdi></b><small>{cashWord}</small></div>
                <div className="shp-money fees"><b><bdi dir="ltr">{money(g.fees)}</bdi></b><small>{t('rpt.col.fees', 'Fees')}</small></div>
                <div className="shp-acts">
                  {fileBtn([g.key], 'pdf', `:${g.key}`, t('byShipper.pdf_of', { name, defaultValue: 'PDF of {{name}}\'s orders' }))}
                  {fileBtn([g.key], 'csv', `:${g.key}`, t('byShipper.csv_of', { name, defaultValue: 'CSV of {{name}}\'s orders' }))}
                  {byStatus ? null : g.client_id != null
                    ? <button type="button" className="shp-btn wa icon" onClick={() => openSend([g])}
                        aria-label={t('byShipper.send_to', { name, defaultValue: 'Send {{name}} their orders on WhatsApp' })}
                        title={t('byShipper.send_to', { name, defaultValue: 'Send {{name}} their orders on WhatsApp' })}><Whatsapp width={16} height={16} aria-hidden="true" /></button>
                    : <span className="shp-btn icon off" title={t('byShipper.none_to_send', 'Our own orders have no shipper to send to')} aria-hidden="true"><Whatsapp width={16} height={16} /></span>}
                </div>
              </div>

              {isOpen && (
                <div className="shp-orders">
                  {byStatus && (subs[g.key]?.groups?.length > 0) && (() => {
                    const list = subs[g.key].groups;
                    const pickedSub = subPick[g.key] || '';
                    const pickedName = pickedSub ? (list.find(x => x.key === pickedSub)?.name || t('orders.sheet.our_company', 'Our company (no shipper)')) : '';
                    return (
                      <div className="shp-sub">
                        <label className="shp-sub-pick">
                          <span>{t('byShipper.c_shipper', 'Shipper')}</span>
                          <select value={pickedSub} onChange={e => pickSub(g.key, e.target.value)}
                            aria-label={t('byStatus.shipper_filter', { status: name, defaultValue: 'Shipper in {{status}}' })}>
                            <option value="">{t('byStatus.all_shippers', { n: n0(g.orders), defaultValue: 'All shippers ({{n}})' })}</option>
                            {list.map(x => (
                              <option key={x.key} value={x.key}>{`${x.name || t('orders.sheet.our_company', 'Our company (no shipper)')} (${n0(x.orders)})`}</option>
                            ))}
                          </select>
                        </label>
                        {pickedSub && (
                          <span className="shp-sub-files">
                            {fileBtn([g.key], 'pdf', `:${g.key}:${pickedSub}`, t('byShipper.pdf_of', { name: `${name} · ${pickedName}`, defaultValue: 'PDF: {{name}}' }), 'shp-btn', pickedSub, pickedName)}
                            {fileBtn([g.key], 'csv', `:${g.key}:${pickedSub}`, t('byShipper.csv_of', { name: `${name} · ${pickedName}`, defaultValue: 'CSV: {{name}}' }), 'shp-btn', pickedSub, pickedName)}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                  {pk?.loading && !pk?.rows && <p className="shp-note">{t('common.loading', 'Loading…')}</p>}
                  {pk?.failed && <p className="shp-note bad" role="alert">{t('dispatch.list.failed', 'The list did not load. Try again.')}</p>}
                  {pk?.rows && (
                    <ul className="shp-order-list">
                      {pk.rows.map((o, i) => {
                        const [amtMain, amtSub] = amountCell(o);
                        return (
                          <li key={o.id}>
                            <button type="button" className={`shp-order${byStatus ? ' with-ship' : ''}`} onClick={() => onOpenOrder(o.id)}
                              aria-label={t('byShipper.open_order', { number: o.order_number, defaultValue: 'Open order {{number}}' })}>
                              <span className="so-serial" aria-hidden="true"><b>{i + 1}</b></span>
                              <span className="so-num"><b dir="ltr">{o.order_number}</b>{o.reference_id && <small className="so-ref"><bdi>{t('orders.ref_of', { ref: o.reference_id, defaultValue: 'Ref {{ref}}' })}</bdi></small>}</span>
                              {byStatus && <span className="so-ship"><b className={o.client_id ? '' : 'us'}><bdi>{shipperOf(o)}</bdi></b></span>}
                              <span className="so-who"><b><bdi>{o.recipient_name}</bdi></b><small dir="ltr">{o.recipient_phone}</small></span>
                              <span className="so-where" title={fullAddressOf(o) || o.recipient_area || ''}><b dir="auto">{fullAddressOf(o) || o.recipient_area || '—'}</b><small dir="auto">{whereOf(o)}</small></span>
                              <span className="so-amt">{amtMain}{amtSub}</span>
                              <span className="so-st">{statusBox(o)}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {pk?.rows && pk.total > pk.rows.length && (byStatus
                    ? (
                      <button type="button" className="shp-more" disabled={pk.loading} onClick={() => loadPeek(g.key, (pk.page || 1) + 1)}>
                        {pk.loading ? t('common.loading', 'Loading…')
                          : t('byStatus.show_more', { n: n0(Math.min(PEEK, pk.total - pk.rows.length)), left: n0(pk.total - pk.rows.length), defaultValue: 'Show {{n}} more' })}
                      </button>
                    ) : (
                      <button type="button" className="shp-more" onClick={() => onShowInList(g)}>
                        {t('byShipper.more_in_list', { n: n0(pk.total), defaultValue: 'Show all {{n}} in the list' })}
                      </button>
                    ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {!loading && !failed && !groups.length && <p className="ord-note">{emptyText}</p>}
      {failed && <p className="ord-note bad" role="alert">{W.failed}</p>}

      {groups.length > 0 && (
        <div className="ord-foot">
          <div className="ord-sum" role="group" aria-label={t('ordersPage.sum_label', 'Totals')}>
            <dl>
              <div><dt>{W.foot}</dt><dd><bdi dir="ltr">{n0(byStatus ? data?.statuses || 0 : data?.shippers || 0)}</bdi></dd></div>
              <div><dt>{t('ordersPage.title', 'Orders')}</dt><dd><bdi dir="ltr">{n0(totals.orders)}</bdi></dd></div>
              <div><dt>{cashWord}</dt><dd><bdi dir="ltr">{money(Math.round(totals.cash * 100) / 100)}</bdi></dd></div>
              <div className="grand"><dt>{t('rpt.col.fees', 'Fees')}</dt><dd><bdi dir="ltr">{money(Math.round(totals.fees * 100) / 100)}</bdi></dd></div>
            </dl>
          </div>
        </div>
      )}

      {sendTo && <SendShipperOrdersSheet shippers={sendTo} filters={filters} scope={scope} onClose={() => setSendTo(null)} />}
    </div>
  );
}
