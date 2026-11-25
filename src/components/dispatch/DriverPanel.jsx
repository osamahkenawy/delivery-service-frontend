/**
 * The driver panel in Dispatch (release 1.7a, Figma 05 128:1873) and its Collect cash dialog (05b 128:2654).
 *
 * Opens from a driver card (or pin) like the order panel opens from an order: who the driver is and when the app was
 * last heard from, today's jobs (now, delivered, failed, km driven), the route now (their open deliveries and the
 * pickups given to them, each opening the order panel), the cash they hold with the orders behind it and their last
 * handover. "Collect cash" settles the ticked orders through COD settle (the same as COD reconciliation), so the
 * cash moves to the cash box and the merchants' payouts.
 * Data: GET /dispatch/drivers/:id/panel. Props: driverId, onClose, onChanged, onOpenOrder(orderId), onRunSheet(driverId)
 */
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, Phone, Notes, Cash, Check } from 'iconoir-react';
import api from '../../lib/api';
import { zoneMore } from '../../lib/zoneRule';
import { AuthContext } from '../../context/AuthContext';
import useModalA11y from '../../hooks/useModalA11y';
import HubPick, { useHubNeeded } from '../warehouses/HubPick';
import './DriverPanel.css';
import '../../styles/sheetHead.css';

const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const amt0 = (v) => (Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

export default function DriverPanel({ driverId, onClose, onChanged, onOpenOrder, onRunSheet }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const { user, tenant } = useContext(AuthContext) || {};
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [collect, setCollect] = useState(false);
  const [done, setDone] = useState('');
  const canCollect = ['admin', 'dispatcher', 'superadmin', 'super_admin'].includes(user?.role) || !!user?.permissions?.platform_owner;

  const load = useCallback(async () => {
    const r = await api.get(`/dispatch/drivers/${driverId}/panel`).catch(() => null);
    if (r?.success) { setData(r.data); setError(''); } else setError(r?.message || t('driverPanel.err_load', 'Couldn’t load the driver. Try again.'));
  }, [driverId, t]);
  useEffect(() => { setData(null); setDone(''); load(); }, [load]);

  const cur = data?.currency || tenant?.currency || '';
  const money = (v) => `${cur} ${amt(v)}`.trim();
  const time = useMemo(() => {
    let f;
    try { f = new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { hour: '2-digit', minute: '2-digit' }); } catch { f = new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit' }); }
    return (iso) => (iso ? f.format(new Date(iso)) : '');
  }, [lang]);
  const ago = (iso) => {
    if (!iso) return t('driverPanel.never_seen', 'App not seen yet');
    const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (min < 1) return t('driverPanel.seen_now', 'Seen just now');
    if (min < 60) return t('driverPanel.seen_min', { count: min, defaultValue: 'Seen {{count}} min ago' });
    const h = Math.round(min / 60);
    if (h < 24) return t('driverPanel.seen_h', { count: h, defaultValue: 'Seen {{count}} h ago' });
    return t('driverPanel.seen_days', { count: Math.round(h / 24), defaultValue: 'Seen {{count}} days ago' });
  };
  const handoverWhen = (iso) => {
    const d = new Date(iso);
    const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
    return days <= 0 ? t('driverPanel.today_at', { time: time(iso), defaultValue: 'today {{time}}' })
      : days === 1 ? t('driverPanel.yesterday_at', { time: time(iso), defaultValue: 'yesterday {{time}}' })
      : new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { day: 'numeric', month: 'short' }).format(d);
  };

  const d = data?.driver;
  const statusKey = !d ? '' : !d.is_active ? 'inactive' : d.status === 'available' ? 'online' : d.status === 'busy' ? 'busy' : 'offline';
  const statusText = {
    online: t('driverPanel.online', 'Online now'), busy: t('driverPanel.busy', 'On a delivery'),
    offline: t('driverPanel.offline', 'Off duty'), inactive: t('driverPanel.inactive', 'Switched off'),
  }[statusKey];
  const vehicle = d?.vehicle_type ? t(`drivers.vehicle.${d.vehicle_type}`, d.vehicle_type) : '';
  const sub = [vehicle, d?.vehicle_plate, d?.zone_name ? [t('driverPanel.zone', { zone: d.zone_name, defaultValue: '{{zone}} zone' }), zoneMore(d, t)].filter(Boolean).join(' ') : ''].filter(Boolean).join(' · ');
  const statusLabel = (s) => t(`orders.status.${s}`, t(`dispatch.status.${s}`, s));

  return (
    <>
      <div className="drp-backdrop" onClick={onClose} />
      <aside className="drp" role="dialog" aria-modal="true" aria-label={d?.full_name || t('driverPanel.title', 'Driver')}>
        <header className="drp-head sheet-head">
          <span className="drp-avatar" aria-hidden="true">{d ? initials(d.full_name) : ''}</span>
          <div className="drp-who">
            <h2>{d?.full_name || t('common.loading', 'Loading…')}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <button type="button" className="drp-x" onClick={onClose} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </header>

        {error && <div className="drp-error" role="alert">{error}</div>}
        {d && (
          <div className="drp-body">
            <div className="drp-chips">
              <span className={`drp-chip is-${statusKey}`}><i aria-hidden="true" />{statusText}</span>
              <span className="drp-chip">{ago(d.last_seen_at)}</span>
              {d.phone && <a className="drp-chip is-link" href={`tel:${d.phone}`}><Phone width={13} height={13} aria-hidden="true" /> <bdi dir="ltr">{d.phone}</bdi></a>}
            </div>

            {done && <div className="drp-done" role="status"><Check width={15} height={15} aria-hidden="true" /> {done}</div>}
            {data.cash.amount > 0 && canCollect && (
              <button type="button" className="drp-collect" onClick={() => setCollect(true)}>
                <Cash width={18} height={18} aria-hidden="true" /> {t('driverPanel.collect', { amount: money(data.cash.amount), defaultValue: 'Collect cash · {{amount}}' })}
              </button>
            )}

            <section className="drp-card">
              <h3>{t('driverPanel.today', 'Today')}</h3>
              <div className="drp-stats">
                <div><b>{data.today.jobs_now}</b><span>{t('driverPanel.jobs_now', 'jobs now')}</span></div>
                <div><b>{data.today.delivered}</b><span>{t('driverPanel.delivered', 'delivered')}</span></div>
                <div><b className={data.today.failed ? 'is-bad' : ''}>{data.today.failed}</b><span>{t('driverPanel.failed', 'failed')}</span></div>
                <div><b>{data.today.km == null ? '—' : `${amt0(data.today.km)} ${t('driverPanel.km', 'km')}`}</b><span>{t('driverPanel.driven', 'driven')}</span></div>
              </div>
            </section>

            <section className="drp-card">
              <h3>{t('driverPanel.route', 'Route now')}</h3>
              {!data.route.length ? <p className="drp-muted">{t('driverPanel.no_route', 'No open jobs.')}</p> : (
                <ol className="drp-route">
                  {data.route.map((o, i) => (
                    <li key={`${o.kind}-${o.id}`}>
                      <span className="drp-n">{i + 1}</span>
                      <button type="button" className="drp-stop" onClick={() => onOpenOrder?.(o.id)}>
                        <b>{o.kind === 'pickup'
                          ? t('driverPanel.pickup_from', { name: o.merchant || o.order_number, defaultValue: 'Pickup · {{name}}' })
                          : [o.order_number, o.area].filter(Boolean).join(' · ')}</b>
                        <span>{o.kind === 'pickup'
                          ? [o.order_number, o.picked_up_at ? t('driverPanel.picked_up_at', { time: time(o.picked_up_at), defaultValue: 'Picked up {{time}}' }) : statusLabel(o.status)].join(' · ')
                          : [statusLabel(o.status), o.due_at ? t('driverPanel.due', { time: time(o.due_at), defaultValue: 'due {{time}}' }) : '',
                            o.payment_method === 'cod' && o.cod_amount > 0 ? t('driverPanel.cod', { amount: money(o.cod_amount), defaultValue: 'COD {{amount}}' }) : t('driverPanel.prepaid', 'prepaid')].filter(Boolean).join(' · ')}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              <div className="drp-actions">
                <button type="button" className="drp-btn" onClick={() => onRunSheet?.(d.id)}><Notes width={15} height={15} aria-hidden="true" /> {t('runSheet.button', 'Run sheet')}</button>
              </div>
            </section>

            <section className="drp-card">
              <h3>{t('driverPanel.cash', 'Cash')}</h3>
              <div className="drp-cash">{money(data.cash.amount)}</div>
              <p className="drp-muted">{data.cash.orders.length
                ? t('driverPanel.cash_from', { count: data.cash.orders.length, defaultValue: 'from {{count}} delivered COD orders' })
                : t('driverPanel.no_cash', 'No cash to hand in.')}</p>
              {data.cash.last_handover && (
                <p className="drp-muted">{t('driverPanel.last_handover', {
                  when: handoverWhen(data.cash.last_handover.at), amount: money(data.cash.last_handover.amount), name: data.cash.last_handover.by || '—',
                  defaultValue: 'Last handover {{when}} · {{amount}} to {{name}}' })}</p>
              )}
            </section>
          </div>
        )}
      </aside>
      {collect && data && (
        <CollectCash t={t} driver={d} orders={data.cash.orders} money={money} onClose={() => setCollect(false)}
          onDone={(r) => {
            setCollect(false);
            setDone(t('driverPanel.collected', { amount: money(r.amount), defaultValue: '{{amount}} handed in' }));
            load();
            onChanged?.();
          }} />
      )}
    </>
  );
}

/** Collect cash (05b): tick the orders the cash was received for; settles them through COD settle */
function CollectCash({ t, driver, orders, money, onClose, onDone }) {
  const [picked, setPicked] = useState(() => new Set(orders.map(o => o.id)));
  const [hub, setHub] = useState(''); // the hub that receives it (release 2.1c, D93), asked with several hubs
  const hubNeeded = useHubNeeded();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ref = useModalA11y(true, onClose, { closeOnEsc: !saving });
  const total = orders.filter(o => picked.has(o.id)).reduce((a, o) => a + o.amount, 0);
  const flip = (id) => setPicked(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const first = String(driver.full_name || '').split(/\s+/)[0];
  const confirm = async () => {
    if (saving || !picked.size || (hubNeeded && !hub)) return;
    setSaving(true); setError('');
    const r = await api.post('/cod/settle', { driver_id: driver.id, order_ids: [...picked], ...(hub ? { warehouse_id: Number(hub) } : {}) }).catch(() => null);
    setSaving(false);
    if (!r?.success) { setError(r?.message || t('driverPanel.err_collect', 'Couldn’t record the cash. Try again.')); return; }
    onDone({ amount: r.settlement?.amount ?? total });
  };
  return (
    <div className="drp-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div ref={ref} className="drp-dialog" role="dialog" aria-modal="true" aria-labelledby="drp-cc-title">
        <h2 id="drp-cc-title">{t('driverPanel.collect_title', { name: first, defaultValue: 'Collect cash from {{name}}' })}</h2>
        <p className="drp-muted">{t('driverPanel.collect_sub', 'Tick the orders you received cash for')}</p>
        <ul className="drp-ticks">
          {orders.map(o => (
            <li key={o.id}>
              <label>
                <input type="checkbox" checked={picked.has(o.id)} onChange={() => flip(o.id)} />
                <span className="drp-tick-name">{[o.order_number, o.area].filter(Boolean).join(' · ')}</span>
                <b>{money(o.amount)}</b>
              </label>
            </li>
          ))}
        </ul>
        <div className="drp-total"><span>{t('driverPanel.received_now', 'Received now')}</span><b>{money(total)}</b></div>
        <HubPick t={t} value={hub} onChange={setHub} disabled={saving} className="drp-hub" />
        {/* The cash is the customers' money in full: the driver's own pay is settled in Driver pay (owner, Nov 21 2026) */}
        <p className="drp-muted small">{t('driverPanel.collect_note2', 'Merchants are paid from Cashflow › Merchant payouts and the driver’s pay from Cashflow › Driver pay. The cash goes into the cash box in full.')}</p>
        {error && <div className="drp-error" role="alert">{error}</div>}
        <footer>
          <button type="button" className="drp-btn" onClick={onClose} disabled={saving}>{t('common.cancel', 'Cancel')}</button>
          <button type="button" className="drp-btn primary" onClick={confirm} disabled={saving || !picked.size || (hubNeeded && !hub)} data-modal-primary>
            <Check width={15} height={15} aria-hidden="true" /> {saving ? t('common.saving', 'Saving…') : t('driverPanel.confirm', { amount: money(total), defaultValue: 'Confirm {{amount}}' })}
          </button>
        </footer>
      </div>
    </div>
  );
}
