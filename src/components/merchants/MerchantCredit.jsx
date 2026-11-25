/**
 * The credit limit (release 1.8d-b2; docs/simplify-2026-11/RULES-1.8D.md D131 to D135; Figma Merchants M5 221:727).
 *  - CreditCard: the merchant's Settings tab. The limit, the switch "Hold new orders over the limit", and (for people who
 *    see money) what they owe now, the fees on the way, used and left; the orders waiting for an OK, OK all, Dispatch.
 *  - HoldBanner: the order panel of an order waiting over the limit: OK this order, OK all of theirs, Cancel order.
 *  - CreditWarning: the New order sheet and Many orders, when the merchant chosen is over (or this order takes them
 *    over): the numbers, and saving counts as your OK (D134).
 *  - holdErrorText: the words for an assignment refused because the order waits for an OK.
 * Data: GET and PUT /clients/:id/credit, POST /clients/:id/holds/ok, POST /orders/:id/hold-ok; the order's hold.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import api from '../../lib/api';
import { licenceErrorText } from '../orders/assignWindow';

const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;
const ltr = (s) => `${String.fromCharCode(0x2066)}${s ?? ''}${String.fromCharCode(0x2069)}`;
const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** An amount with the currency, kept left to right inside a sentence */
export const moneyText = (cur, v) => ltr(`${cur ? `${cur} ` : ''}${Number(v) < 0 ? '−' : ''}${amt(Math.abs(Number(v) || 0))}`);

/** An assignment refused because the order waits for an OK over the merchant's credit limit, or (release 1.9c-b) because
 *  the driver's licence has ended */
export const holdErrorText = (t, r) => (r?.code === 'ORDER_ON_HOLD'
  ? t('merchantCredit.err_on_hold', 'This order waits for your OK: it takes the merchant over their credit limit. OK it first.') : licenceErrorText(t, r));

export default function CreditCard({ id, currency, onToast, onChanged }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [s, setS] = useState(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [limit, setLimit] = useState('');
  const [hold, setHold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState('');
  const load = useCallback(async () => {
    const r = await api.get(`/clients/${id}/credit`).catch(() => null);
    if (!r?.success) { setErr(t('merchantCredit.err_load', 'Couldn’t load the credit limit. Try again.')); return; }
    setErr(''); setS(r.data);
  }, [id, t]);
  useEffect(() => { load(); }, [load]);

  const startEdit = () => { setLimit(s?.limit ? String(s.limit) : ''); setHold(!!s?.hold_on); setFormErr(''); setEditing(true); };
  const save = async () => {
    const n = limit.trim() === '' ? 0 : Number(limit.replace(/,/g, ''));
    if (!Number.isFinite(n) || n < 0) { setFormErr(t('merchantCredit.bad_limit', 'Type an amount of 0 or more.')); return; }
    setBusy(true);
    const r = await api.put(`/clients/${id}/credit`, { limit: n, hold }).catch(() => null);
    setBusy(false);
    if (!r?.success) { setFormErr(r?.code === 'BAD_LIMIT' ? t('merchantCredit.bad_limit', 'Type an amount of 0 or more.') : t('merchantCredit.err_save', 'Couldn’t save. Try again.')); return; }
    setS(r.data); setEditing(false); onToast?.(t('merchantCredit.saved', 'Credit limit saved')); onChanged?.();
  };
  const okAll = async () => {
    setBusy(true);
    const r = await api.post(`/clients/${id}/holds/ok`, {}).catch(() => null);
    setBusy(false);
    if (!r?.success) { onToast?.(t('merchantCredit.err_save', 'Couldn’t save. Try again.')); return; }
    onToast?.(t('merchantCredit.ok_done', { count: r.data.ok, defaultValue: '{{count}} orders OK’d. They can get drivers now.' }));
    load(); onChanged?.();
  };

  if (err) return <section className="mpf-card"><h2>{t('merchantCredit.title', 'Credit limit')}</h2><div className="mpf-error" role="alert">{err}</div></section>;
  if (!s) return <section className="mpf-card"><h2>{t('merchantCredit.title', 'Credit limit')}</h2><div className="mpf-muted">{t('common.loading', 'Loading…')}</div></section>;
  const m = (v) => moneyText(currency, v);

  return (
    <section className={`mpf-card mcr-card${s.over ? ' is-over' : ''}`}>
      <div className="mpf-card-head">
        <h2>{t('merchantCredit.title', 'Credit limit')}</h2>
        {!editing && <button type="button" className="mpf-link mcr-change" onClick={startEdit}>{t('merchantCredit.change', 'Change')}</button>}
      </div>
      {editing ? (
        <div className="mcr-form">
          <label className="mpr-field mcr-field"><span>{t('merchantCredit.f_limit', 'Credit limit')}{currency ? ` (${currency})` : ''}</span>
            <input className="mpr-input mcr-input" dir="ltr" inputMode="decimal" value={limit} placeholder="0" onChange={e => { setFormErr(''); setLimit(e.target.value); }} /></label>
          <label className="mpr-check mcr-check"><input type="checkbox" checked={hold} onChange={e => setHold(e.target.checked)} /> {t('merchantCredit.f_hold', 'Hold new orders over the limit')}</label>
          <p className="mpf-muted">{hold
            ? (Number(limit || 0) === 0 ? t('merchantCredit.prepaid_hint', 'A limit of 0 means prepaid: any order that leaves them owing you waits for your OK.')
              : t('merchantCredit.hold_hint', 'Orders they send from their portal or the API that take them over the limit wait for your OK. Orders your team makes don’t.'))
            : t('merchantCredit.off_hint', 'Off: the limit is only a note, nothing waits.')}</p>
          {formErr && <div className="mpf-error" role="alert">{formErr}</div>}
          <div className="mpf-btns">
            <button type="button" className="mpf-btn" onClick={() => setEditing(false)}>{t('common.cancel', 'Cancel')}</button>
            <button type="button" className="mpf-btn primary" disabled={busy} onClick={save}>{busy ? t('common.saving', 'Saving…') : t('common.save', 'Save')}</button>
          </div>
        </div>
      ) : (<>
        <p className={`mpf-big${s.over ? ' is-bad' : ''}`}>
          {s.limit > 0 ? m(s.limit) : s.hold_on ? t('merchantCredit.prepaid', 'Prepaid') : t('merchantCredit.no_limit', 'No limit')}
        </p>
        <p className="mpf-muted">{s.hold_on ? t('merchantCredit.on', 'New orders over the limit wait for your OK.') : t('merchantCredit.off', 'Not checked: nothing waits.')}</p>
        {s.can_money && s.hold_on && (
          <dl className="mpf-dl mcr-dl">
            <dt>{s.owed < 0 ? t('merchantCredit.you_hold', 'You hold for them') : t('merchantCredit.owed', 'They owe you now')}</dt><dd><bdi dir="ltr">{m(Math.abs(s.owed))}</bdi></dd>
            <dt>{t('merchantCredit.on_the_way', { count: s.orders_on_the_way, defaultValue: 'Fees on the way ({{count}} orders)' })}</dt><dd><bdi dir="ltr">{m(s.on_the_way)}</bdi></dd>
            <dt>{t('merchantCredit.used', 'Used')}</dt><dd><bdi dir="ltr">{m(s.used)}</bdi></dd>
            <dt>{s.left < 0 ? t('merchantCredit.over_by', 'Over by') : t('merchantCredit.left', 'Left')}</dt>
            <dd className={s.left < 0 ? 'is-bad' : 'is-ok'}><bdi dir="ltr">{m(Math.abs(s.left))}</bdi></dd>
          </dl>
        )}
        {s.hold_on && !s.can_money && s.over && <p className="mcr-over">{t('merchantCredit.over_now', 'Over the limit now.')}</p>}
        {s.waiting > 0 && (
          <div className="mcr-waiting">
            <b>{t('merchantCredit.waiting', { count: s.waiting, defaultValue: '{{count}} orders wait for your OK' })}</b>
            <div className="mpf-btns">
              <button type="button" className="mpf-btn primary" disabled={busy} onClick={okAll}>{t('merchantCredit.ok_all', 'OK all')}</button>
              <button type="button" className="mpf-btn" onClick={() => navigate(`/dispatch?client_id=${id}`)}>{t('merchantProfile.open_dispatch', 'Open in Dispatch')}</button>
            </div>
          </div>
        )}
      </>)}
    </section>
  );
}

/** The order panel: this order waits for an OK over the merchant's credit limit */
export function HoldBanner({ order, currency, onDone, onCancel, onToast }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const h = order?.hold;
  if (!h?.waiting) return null;
  const name = order.client_company_name || order.client_name || order.company_name || '';
  const m = (v) => moneyText(currency, v);
  const fee = Number(order.delivery_fee) || 0;
  const ok = async (all) => {
    setBusy(true);
    const r = all ? await api.post(`/clients/${order.client_id}/holds/ok`, {}).catch(() => null) : await api.post(`/orders/${order.id}/hold-ok`, {}).catch(() => null);
    setBusy(false);
    if (!r?.success) { onToast?.(t('merchantCredit.err_save', 'Couldn’t save. Try again.'), 'error'); return; }
    onToast?.(all ? t('merchantCredit.ok_done', { count: r.data.ok, defaultValue: '{{count}} orders OK’d. They can get drivers now.' })
      : t('merchantCredit.ok_single', 'Order OK’d. It can get a driver now.'));
    onDone?.();
  };
  return (
    <section className="od-hold" role="status" aria-labelledby="od-hold-title">
      <h2 id="od-hold-title">{t('merchantCredit.banner_title', 'Waiting for your OK')}</h2>
      <p>{name ? t('merchantCredit.banner_text', { name: iso(name), defaultValue: 'This order takes {{name}} over their credit limit. No driver gets it until you OK it.' })
        : t('merchantCredit.banner_text_plain', 'This order takes the merchant over their credit limit. No driver gets it until you OK it.')}</p>
      {h.limit !== undefined && (
        <p className="od-hold-nums">{t('merchantCredit.banner_nums', {
          owed: m(h.owed), way: m(Math.max(0, h.on_the_way - fee)), fee: m(fee), limit: m(h.limit), over: m(h.over_by),
          defaultValue: 'They owe {{owed}}, {{way}} on the way and this order {{fee}}: over a limit of {{limit}} by {{over}}.',
        })}</p>
      )}
      <div className="od-hold-btns">
        <button type="button" className="od-hold-btn primary" disabled={busy} onClick={() => ok(false)}>{t('merchantCredit.ok_this', 'OK this order')}</button>
        {order.client_id && <button type="button" className="od-hold-btn" disabled={busy} onClick={() => ok(true)}>{t('merchantCredit.ok_all_of', { name: iso(name), defaultValue: 'OK all of {{name}}' })}</button>}
        <button type="button" className="od-hold-btn danger" disabled={busy} onClick={onCancel}>{t('merchantCredit.cancel_order', 'Cancel order')}</button>
      </div>
    </section>
  );
}

/** The New order sheet and Many orders: the merchant chosen is (or this order takes them) over the limit */
export function CreditWarning({ clientId, fee = 0, name, currency }) {
  const { t } = useTranslation();
  const [s, setS] = useState(null);
  useEffect(() => {
    if (!clientId) { setS(null); return undefined; }
    let live = true;
    const tm = setTimeout(() => {
      api.get(`/clients/${clientId}/credit${Number(fee) > 0 ? `?fee=${encodeURIComponent(Number(fee))}` : ''}`)
        .then(r => { if (live) setS(r?.success ? r.data : null); }).catch(() => { if (live) setS(null); });
    }, 350);
    return () => { live = false; clearTimeout(tm); };
  }, [clientId, fee]);
  if (!s?.hold_on || !s.over) return null;
  const m = (v) => moneyText(currency, v);
  return (
    <div className="nos-warn nos-credit" role="status">
      <span>{s.can_money
        ? t('merchantCredit.sheet_over', { name: iso(name), used: m(s.used), limit: m(s.limit), defaultValue: '{{name}} goes over their credit limit: {{used}} against {{limit}}. Saving counts as your OK.' })
        : t('merchantCredit.sheet_over_plain', { name: iso(name), defaultValue: '{{name}} goes over their credit limit. Saving counts as your OK.' })}</span>
    </div>
  );
}
