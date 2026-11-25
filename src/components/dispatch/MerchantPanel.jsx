/**
 * The merchant in Dispatch (release 1.7d, Figma 01h 226:7040).
 * - MerchantBar: while Dispatch is filtered to one merchant, "Showing Layla Boutique · 14 orders today", what waits on
 *   them, and Open (the panel).
 * - MerchantPanel slides in like the driver panel (and uses its look, DriverPanel.css):
 *   today on the company's calendar (orders, delivered, waiting on the merchant, cash collected);
 *   what waits on the merchant: failed orders (Try again puts one back in the queue, Return marks it returned) and
 *   open orders whose address has no pin (opens the order to fix it); the dispatcher decides for the merchant;
 *   pickups still to collect from them and the drivers on them;
 *   New order for them, WhatsApp, Statement, the full profile.
 * Data: GET /dispatch/merchants/:id/panel.
 */
import { useCallback, useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Xmark, Plus, Shop, Refresh, ArrowLeft, Check } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { useConfirm } from '../ConfirmDialog';
import './DriverPanel.css';
import './MerchantPanel.css';
import '../../styles/sheetHead.css';
import { triesChip, triesErrorText } from '../merchants/DeliveryTries';

const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

function useMerchant(clientId, reloadKey) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!clientId) { setData(null); return; }
    const r = await api.get(`/dispatch/merchants/${clientId}/panel`).catch(() => null);
    if (r?.success) { setData(r.data); setError(''); } else setError(r?.message || t('merchantPanel.err_load', 'Couldn’t load the merchant. Try again.'));
  }, [clientId, t]);
  useEffect(() => { load(); }, [load, reloadKey]);
  return { data, error, load };
}

const waitingOf = (data) => (data ? data.waiting.failed.length + data.waiting.no_pin.length : 0);

/** The bar above the board while Dispatch shows one merchant's orders */
export function MerchantBar({ clientId, reloadKey, onOpen, onClear }) {
  const { t } = useTranslation();
  const { data } = useMerchant(clientId, reloadKey);
  if (!clientId || !data || String(data.merchant.id) !== String(clientId)) return null;
  const name = data.merchant.name;
  const waiting = waitingOf(data);
  return (
    <div className="mrp-bar" role="region" aria-label={t('merchantPanel.title', 'Merchant')}>
      <Shop width={18} height={18} aria-hidden="true" />
      <span className="mrp-bar-text">
        <b>{t('merchantPanel.showing', { name, defaultValue: 'Showing {{name}}' })}</b>
        <span> · {t('merchantPanel.orders_today', { count: data.today.made, defaultValue: '{{count}} orders today' })}</span>
      </span>
      {waiting > 0 && <span className="mrp-chip">{t('merchantPanel.waiting_count', { count: waiting, name, defaultValue: '{{count}} waiting on {{name}}' })}</span>}
      <span className="mrp-grow" />
      <button type="button" className="mrp-link" onClick={onClear}>{t('merchantPanel.show_all', 'Show every merchant')}</button>
      <button type="button" className="drp-btn" onClick={onOpen}>{t('merchantPanel.open', { name, defaultValue: 'Open {{name}}' })}</button>
    </div>
  );
}

export default function MerchantPanel({ clientId, reloadKey, onClose, onChanged, onOpenOrder, onNewOrder, onPickups }) {
  const { t } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const { confirm, confirmDialog } = useConfirm();
  const { data, error, load } = useMerchant(clientId, reloadKey);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  useEffect(() => { setNote(null); }, [clientId]);

  const m = data && String(data.merchant.id) === String(clientId) ? data.merchant : null;
  const cur = data?.currency || tenant?.currency || '';
  const money = (v) => `${cur} ${amt(v)}`.trim();
  const name = m?.name || '';
  const waiting = waitingOf(data);
  const reason = (o) => o.reason || t('merchantPanel.no_reason', 'no reason given');

  const move = async (o, status) => {
    const back = status === 'confirmed';
    const ok = await confirm(back
      ? { title: t('merchantPanel.retry_title', { number: o.order_number, defaultValue: 'Try {{number}} again?' }),
        message: t('merchantPanel.retry_msg', 'It goes back to the queue, ready for a driver.'),
        confirmLabel: t('merchantPanel.retry', 'Try again'), tone: 'primary' }
      : { title: t('merchantPanel.return_title', { number: o.order_number, defaultValue: 'Return {{number}}?' }),
        message: t('merchantPanel.return_msg', { name, defaultValue: 'It is marked Returned and goes back to {{name}}. This can’t be undone.' }),
        confirmLabel: t('merchantPanel.return', 'Return'), tone: 'danger' });
    if (!ok) return;
    setBusy(true); setNote(null);
    const r = await api.patch(`/orders/${o.id}/status`, {
      status, note: back ? 'Tried again from the merchant panel in Dispatch' : 'Returned from the merchant panel in Dispatch',
    }).catch(() => null);
    setBusy(false);
    if (!r?.success) { setNote({ bad: true, text: triesErrorText(t, r) || r?.message || t('merchantPanel.err_move', 'Couldn’t change the order. Try again.') }); return; }
    setNote({ text: back
      ? t('merchantPanel.retried', { number: o.order_number, defaultValue: '{{number}} is back in the queue' })
      : t('merchantPanel.returned', { number: o.order_number, defaultValue: '{{number}} is returned' }) });
    load();
    onChanged?.();
  };

  const typeLabel = m?.type ? t(`pricing.client_types.${m.type}`, '') : '';
  const sub = [m?.contact, m?.place, typeLabel].filter(Boolean).join(' · ');
  const phone = String(m?.phone || '').replace(/\D/g, '');

  return (
    <>
      <div className="drp-backdrop" onClick={onClose} />
      <aside className="drp mrp" role="dialog" aria-modal="true" aria-label={m?.name || t('merchantPanel.title', 'Merchant')}>
        <header className="drp-head sheet-head">
          <span className="drp-avatar mrp-avatar" aria-hidden="true">{m ? initials(m.name) : ''}</span>
          <div className="drp-who">
            <h2>{m?.name || t('common.loading', 'Loading…')}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <button type="button" className="drp-x" onClick={onClose} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </header>
        {error && <div className="drp-error" role="alert">{error}</div>}
        {m && (
          <div className="drp-body">
            {note && (note.bad
              ? <div className="drp-error mrp-note" role="alert">{note.text}</div>
              : <div className="drp-done" role="status"><Check width={15} height={15} aria-hidden="true" /> {note.text}</div>)}

            <section className="drp-card">
              <h3>{t('merchantPanel.today', 'Today')}</h3>
              <div className="drp-stats mrp-stats">
                <div><b>{data.today.made}</b><span>{t('merchantPanel.made', { count: data.today.made, defaultValue: 'orders' })}</span></div>
                <div><b>{data.today.delivered}</b><span>{t('merchantPanel.delivered', 'delivered')}</span></div>
                <div><b className={waiting ? 'mrp-warn' : ''}>{waiting}</b><span>{t('merchantPanel.waiting_on', { name, defaultValue: 'waiting on {{name}}' })}</span></div>
                <div><b>{money(data.today.cash)}</b><span>{t('merchantPanel.cash_today', 'cash collected')}</span></div>
              </div>
            </section>

            <section className={`drp-card${waiting ? ' mrp-attn' : ''}`}>
              <h3>{t('merchantPanel.waiting_title', { name, defaultValue: 'Waiting on {{name}}' })}</h3>
              {!waiting ? <p className="drp-muted">{t('merchantPanel.nothing_waiting', { name, defaultValue: 'Nothing waits on {{name}}.' })}</p> : (
                <ul className="mrp-list">
                  {data.waiting.failed.map(o => (
                    <li key={`f${o.id}`}>
                      <button type="button" className="mrp-order" onClick={() => onOpenOrder?.(o.id)}>
                        <b><bdi>{o.order_number}</bdi></b>
                        <span>{o.tries > 1
                          ? t('merchantPanel.failed_times', { count: o.tries, reason: reason(o), defaultValue: 'Failed {{count}} times: {{reason}}' })
                          : t('merchantPanel.failed_once', { reason: reason(o), defaultValue: 'Failed: {{reason}}' })}</span>
                      </button>
                      {/* Tries and days (release 1.8d-c): an order that goes back gets no "Try again" */}
                      {triesChip(t, o.try_state) && <span className={`mrp-tries is-${triesChip(t, o.try_state).tone}`}>{triesChip(t, o.try_state).text}</span>}
                      <div className="mrp-acts">
                        {o.try_state?.state !== 'to_return' && <button type="button" className="drp-btn" disabled={busy} onClick={() => move(o, 'confirmed')}><Refresh width={14} height={14} aria-hidden="true" /> {t('merchantPanel.retry', 'Try again')}</button>}
                        <button type="button" className="drp-btn mrp-quiet" disabled={busy} onClick={() => move(o, 'returned')}><ArrowLeft width={14} height={14} aria-hidden="true" className="mrp-flip" /> {t('merchantPanel.return', 'Return')}</button>
                      </div>
                    </li>
                  ))}
                  {data.waiting.no_pin.map(o => (
                    <li key={`p${o.id}`}>
                      <button type="button" className="mrp-order" onClick={() => onOpenOrder?.(o.id)}>
                        <b><bdi>{o.order_number}</bdi></b>
                        <span>{o.area ? t('merchantPanel.no_pin_in', { area: o.area, defaultValue: 'No pin on the address · {{area}}' }) : t('merchantPanel.no_pin', 'No pin on the address')}</span>
                      </button>
                      <div className="mrp-acts"><button type="button" className="drp-btn" onClick={() => onOpenOrder?.(o.id)}>{t('merchantPanel.fix', 'Open to add the pin')}</button></div>
                    </li>
                  ))}
                </ul>
              )}
              {waiting > 0 && <p className="drp-muted small">{t('merchantPanel.decide', { name, defaultValue: 'You can decide for {{name}}.' })}</p>}
            </section>

            <section className="drp-card">
              <h3>{t('merchantPanel.pickups', 'Pickups')}</h3>
              <div className="mrp-pick">
                <p>
                  <b>{data.pickup.parcels
                    ? t('merchantPanel.to_collect', { count: data.pickup.parcels, defaultValue: '{{count}} parcels to collect' })
                    : t('merchantPanel.none_to_collect', 'Nothing to collect')}</b>
                  {data.pickup.parcels > 0 && (
                    <span>{data.pickup.drivers.length ? data.pickup.drivers.join(', ') : t('merchantPanel.no_driver', 'No pickup driver yet')}</span>
                  )}
                </p>
                {data.pickup.parcels > 0 && <button type="button" className="mrp-link" onClick={() => onPickups?.(m.id)}>{t('merchantPanel.open_pickups', 'Open in Pickups')}</button>}
              </div>
            </section>

            <div className="mrp-buttons">
              <button type="button" className="drp-btn primary" onClick={() => onNewOrder?.(m.id)}><Plus width={15} height={15} aria-hidden="true" /> {t('merchantPanel.new_order', { name, defaultValue: 'New order for {{name}}' })}</button>
              {phone && <a className="drp-btn" href={`https://wa.me/${phone}`} target="_blank" rel="noopener noreferrer">{t('merchantPanel.whatsapp', 'WhatsApp')}</a>}
              {/* The statement is Cashflow's (release 1.8f-f, D189 bug 4): only when the panel answer says can_money */}
              {data.can_money && <Link className="drp-btn" to={`/clients/${m.id}/statement`}>{t('merchantPanel.statement', 'Statement')}</Link>}
            </div>
            <Link className="mrp-link mrp-profile" to={`/clients/${m.id}`}>{t('merchantPanel.profile', 'Open full profile')}</Link>
          </div>
        )}
      </aside>
      {confirmDialog}
    </>
  );
}
