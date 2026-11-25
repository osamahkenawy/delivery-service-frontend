/**
 * The hub in Dispatch (release 1.7b, Figma 01f 170:6251): the hub bar under Dispatch's tabs, Scan to receive here, and
 * the warehouse panel.
 * - HubBar: "In Al Quoz hub now · 4" (or every warehouse when none is chosen), Scan to receive here, and the panel.
 * - ReceiveDialog: scan labels one after another (a handheld scanner types and presses Enter; the camera works too).
 *   Each code puts its parcel in the warehouse (POST /orders/receive) and the list says what happened.
 * - WarehousePanel: what is in it now, waiting for a driver, the oldest since when, the drivers given parcels there,
 *   and today (received, sent out, the last scan in). Data: GET /dispatch/warehouses/:id/panel.
 */
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, ScanBarcode, Building, Camera, Check, WarningTriangle, Send } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import useModalA11y from '../../hooks/useModalA11y';
import './Warehouse.css';
import '../../styles/sheetHead.css';

const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const useTime = (lang) => useMemo(() => {
  let f;
  try { f = new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { hour: '2-digit', minute: '2-digit' }); } catch { f = new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit' }); }
  return (iso) => (iso ? f.format(new Date(iso)) : '');
}, [lang]);

/** The bar under Dispatch's tabs: what waits in the chosen warehouse (or all), Scan to receive, the panel */
export function HubBar({ warehouses, whId, onScan, onOpen }) {
  const { t } = useTranslation();
  const hubs = warehouses.filter(w => w.is_hub !== false);
  if (!hubs.length) return null;
  const chosen = whId ? warehouses.find(w => String(w.id) === String(whId)) : null;
  const count = chosen ? (chosen.now_count || 0) : hubs.reduce((a, w) => a + (w.now_count || 0), 0);
  return (
    <div className="whp-bar" role="region" aria-label={t('hub.bar_label', 'Warehouses')}>
      <Building width={18} height={18} aria-hidden="true" />
      <b>{chosen
        ? t('hub.in_now', { name: chosen.name, defaultValue: 'In {{name}} now' })
        : t('hub.in_all_now', 'In your warehouses now')} · {count}</b>
      <span className="whp-grow" />
      {chosen && <button type="button" className="whp-link" onClick={() => onOpen(chosen.id)}>{t('hub.open', { name: chosen.name, defaultValue: 'Open {{name}}' })}</button>}
      <button type="button" className="whp-btn" onClick={onScan}><ScanBarcode width={16} height={16} aria-hidden="true" /> {t('hub.scan', 'Scan to receive here')}</button>
    </div>
  );
}

/** Scan to receive here: one code after another; each puts its parcel in the warehouse */
export function ReceiveDialog({ warehouses, whId, onClose, onChanged, onCamera }) {
  const { t } = useTranslation();
  const hubs = warehouses.filter(w => w.is_hub !== false);
  const [wid, setWid] = useState(() => (whId && hubs.some(w => String(w.id) === String(whId)) ? String(whId) : (hubs.length === 1 ? String(hubs[0].id) : '')));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState([]); // newest first: { key, ok, already, text, sub }
  const input = useRef(null);
  const ref = useModalA11y(true, onClose, { closeOnEsc: !busy });
  const wh = hubs.find(w => String(w.id) === wid);
  useEffect(() => { if (wid) setTimeout(() => input.current?.focus(), 30); }, [wid]);

  const why = (r) => (r?.code === 'NOT_FOUND' ? t('hub.err.not_found', 'No order has this code')
    : r?.code === 'MORE_THAN_ONE' ? t('hub.err.many', 'More than one order has this code: scan the label or type the order number')
    : r?.code === 'CLOSED' ? t('hub.err.closed', { status: t(`orders.status.${r.order_status}`, r.order_status), defaultValue: 'The order is {{status}}' })
    : r?.code === 'NOT_CONFIRMED' ? t('hub.err.not_confirmed', 'Confirm the order first')
    : r?.code === 'CANT_RECEIVE' ? (r.order_status === 'failed' ? t('hub.err.failed', 'The delivery failed: put it back in the queue first') : t('hub.err.driver', 'A driver is set to collect it: take the driver off first'))
    : r?.code === 'WAREHOUSE_NOT_YOURS' ? t('hub.err.not_yours', 'Choose one of your warehouses')
    : r?.message || t('hub.err.failed_receive', 'Couldn’t receive it. Try again.'));

  const receive = async (raw) => {
    const value = String(raw ?? code).trim();
    if (!value || busy || !wid) return;
    setBusy(true); setCode('');
    const r = await api.post('/orders/receive', { code: value, warehouse_id: Number(wid) }).catch(() => null);
    setBusy(false);
    const key = `${Date.now()}-${Math.random()}`;
    const o = r?.order;
    const title = o ? [o.order_number, o.area].filter(Boolean).join(' · ') : value;
    if (r?.success) {
      setLog(l => [{ key, ok: true, already: !!r.already, text: title, sub: r.already ? t('hub.already', 'Already here') : t('hub.received', 'Received') }, ...l].slice(0, 50));
      if (!r.already) onChanged?.();
    } else {
      setLog(l => [{ key, ok: false, text: title, sub: why(r) }, ...l].slice(0, 50));
    }
    setTimeout(() => input.current?.focus(), 20);
  };
  const received = log.filter(x => x.ok && !x.already).length;

  return (
    <div className="whp-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={ref} className="whp-dialog" role="dialog" aria-modal="true" aria-labelledby="whp-rc-title">
        <header>
          <h2 id="whp-rc-title">{t('hub.scan', 'Scan to receive here')}</h2>
          <button type="button" className="whp-x" onClick={onClose} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </header>
        {hubs.length > 1 && (
          <label className="whp-field">
            <span>{t('hub.warehouse', 'Warehouse')}</span>
            <select value={wid} onChange={e => setWid(e.target.value)}>
              <option value="">{t('hub.pick_warehouse', 'Choose the warehouse')}</option>
              {hubs.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
        )}
        {wh && hubs.length === 1 && <p className="whp-muted">{wh.name}</p>}
        <form className="whp-scanrow" onSubmit={(e) => { e.preventDefault(); receive(); }}>
          <input ref={input} value={code} onChange={e => setCode(e.target.value)} disabled={!wid}
            placeholder={t('hub.scan_ph', 'Scan a label or type the order number')} aria-label={t('hub.scan_ph', 'Scan a label or type the order number')} />
          <button type="submit" className="whp-btn primary" disabled={!wid || !code.trim() || busy}>{t('hub.receive', 'Receive')}</button>
          {onCamera && (
            <button type="button" className="whp-btn" disabled={!wid} onClick={() => onCamera((v) => receive(v))} aria-label={t('hub.camera', 'Use the camera')} title={t('hub.camera', 'Use the camera')}>
              <Camera width={16} height={16} aria-hidden="true" />
            </button>
          )}
        </form>
        <p className="whp-muted small">{t('hub.scan_hint', 'Scan one parcel after another. Each one goes into this warehouse as In transit.')}</p>
        {log.length > 0 && (
          <>
            <div className="whp-count">{t('hub.received_count', { count: received, defaultValue: 'Received now: {{count}}' })}</div>
            <ul className="whp-log">
              {log.map(x => (
                <li key={x.key} className={x.ok ? (x.already ? 'is-already' : 'is-ok') : 'is-bad'}>
                  {x.ok ? <Check width={15} height={15} aria-hidden="true" /> : <WarningTriangle width={15} height={15} aria-hidden="true" />}
                  <span><b>{x.text}</b><small>{x.sub}</small></span>
                </li>
              ))}
            </ul>
          </>
        )}
        <footer><button type="button" className="whp-btn" onClick={onClose}>{t('hub.done', 'Done')}</button></footer>
      </div>
    </div>
  );
}

/** The warehouse panel */
export function WarehousePanel({ warehouseId, reloadKey, onClose, onScan, onSendOut, onOpenDriver }) {
  const { t, i18n } = useTranslation();
  const time = useTime(i18n.resolvedLanguage || i18n.language || 'en');
  const { tenant } = useContext(AuthContext) || {};
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    api.get(`/dispatch/warehouses/${warehouseId}/panel`).then(r => {
      if (!live) return;
      if (r?.success) { setData(r.data); setError(''); } else setError(r?.message || t('hub.err.load', 'Couldn’t load the warehouse. Try again.'));
    }).catch(() => live && setError(t('hub.err.load', 'Couldn’t load the warehouse. Try again.')));
    return () => { live = false; };
  }, [warehouseId, reloadKey, t]);
  const w = data?.warehouse;
  const cur = data?.currency || tenant?.currency || '';
  return (
    <>
      <div className="whp-backdrop" onClick={onClose} />
      <aside className="whp" role="dialog" aria-modal="true" aria-label={w?.name || t('hub.warehouse', 'Warehouse')}>
        <header className="whp-head sheet-head">
          <span className="whp-icon" aria-hidden="true"><Building width={22} height={22} /></span>
          <div className="whp-who">
            <h2>{w?.name || t('common.loading', 'Loading…')}</h2>
            {w?.address && <p>{w.address}</p>}
          </div>
          <button type="button" className="whp-x" onClick={onClose} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </header>
        {error && <div className="whp-error" role="alert">{error}</div>}
        {data && (
          <div className="whp-body">
            <div className="whp-chips">
              {w.is_pickup && <span className="whp-chip">{t('hub.orders_leave', 'Orders leave from here')}</span>}
              {w.is_hub && <span className="whp-chip">{t('hub.parcels_wait', 'Parcels wait here')}</span>}
              {!w.is_active && <span className="whp-chip is-off">{t('hub.off', 'Switched off')}</span>}
            </div>
            <section className="whp-card whp-stats">
              <div><b>{data.now.parcels}</b><span>{t('hub.now_parcels', 'In the hub now')}</span></div>
              <div><b>{data.now.waiting_driver}</b><span>{t('hub.waiting_driver', 'Waiting for a driver')}</span></div>
              <div><b>{data.now.oldest_at ? time(data.now.oldest_at) : '—'}</b><span>{t('hub.oldest', 'Oldest in since')}</span></div>
              <div><b>{`${cur} ${amt(data.now.cod)}`.trim()}</b><span>{t('hub.cod_here', 'COD on parcels here')}</span></div>
            </section>
            <div className="whp-actions">
              <button type="button" className="whp-btn primary" onClick={onScan}><ScanBarcode width={16} height={16} aria-hidden="true" /> {t('hub.scan', 'Scan to receive here')}</button>
              <button type="button" className="whp-btn" onClick={onSendOut} disabled={!data.now.parcels}>
                <Send width={15} height={15} aria-hidden="true" /> {t('hub.send_out', { count: data.now.parcels, defaultValue: 'Send out {{count}}' })}
              </button>
            </div>
            <section className="whp-card">
              <h3>{t('hub.drivers_here', 'Drivers taking parcels from here')}</h3>
              {!data.drivers.length ? <p className="whp-muted">{t('hub.no_drivers', 'No driver has parcels here yet.')}</p> : (
                <ul className="whp-drivers">
                  {data.drivers.map(d => (
                    <li key={d.id}>
                      <button type="button" onClick={() => onOpenDriver?.(d.id)}>
                        <b>{d.name}</b>
                        <span>{t('hub.driver_parcels', { count: d.parcels, defaultValue: '{{count}} parcels' })}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="whp-card">
              <h3>{t('hub.today', 'Today at this warehouse')}</h3>
              <dl className="whp-rows">
                <div><dt>{t('hub.received_today', 'Received')}</dt><dd>{t('hub.parcels', { count: data.today.received, defaultValue: '{{count}} parcels' })}</dd></div>
                <div><dt>{t('hub.sent_out_today', 'Sent out')}</dt><dd>{t('hub.parcels', { count: data.today.sent_out, defaultValue: '{{count}} parcels' })}</dd></div>
                <div><dt>{t('hub.last_in', 'Last scan in')}</dt><dd>{data.today.last_in ? `${time(data.today.last_in.at)} · ${data.today.last_in.order_number}` : '—'}</dd></div>
              </dl>
            </section>
          </div>
        )}
      </aside>
    </>
  );
}
