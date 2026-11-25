/**
 * Tries and days kept after a failed try (release 1.8d-c; docs/simplify-2026-11/RULES-1.8D.md D136 to D140; Figma Merchants M5
 * 221:727).
 *  - TriesCard: the merchant's Settings tab. Their tries before an order goes back and the days a failed order is kept,
 *    "Company default" until changed (GET and PUT /clients/:id/delivery-rules).
 *  - TriesBanner: the order panel. To return (used its tries, or kept too long): Mark as Returned, and for admins Allow one
 *    more try (POST /orders/:id/one-more-try). Tries used up before the rules: the team decides. Otherwise the try it is on.
 *  - triesChip: the List view and the merchant panel. triesErrorText: the words for a refused try.
 * The order's state comes from the server (order.tries; lib/delivery-tries.js).
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../lib/api';

const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;

/** A refused try: the order goes back to the merchant */
export const triesErrorText = (t, r) => (r?.code === 'TRIES_USED_UP'
  ? (r.reason === 'hub_days'
    ? t('deliveryTries.err_kept', 'This order was kept too long after its last try, so it goes back to the merchant. An admin can allow one more try.')
    : t('deliveryTries.err_used', 'This order used its tries, so it goes back to the merchant. An admin can allow one more try.'))
  : null);

/** A short chip for lists: { text, tone } or null */
export function triesChip(t, s) {
  if (!s) return null;
  if (s.state === 'to_return') return { text: t('deliveryTries.chip_to_return', 'To return'), tone: 'red' };
  if (s.state === 'used_up') return { text: t('deliveryTries.chip_used_up', 'Tries used up'), tone: 'amber' };
  if (s.state === 'on_try' && s.last_try) return { text: t('deliveryTries.chip_last_try', 'Last try'), tone: 'amber' };
  return null;
}

export default function TriesCard({ id, onToast }) {
  const { t } = useTranslation();
  const [r, setR] = useState(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [tries, setTries] = useState('');
  const [days, setDays] = useState('');
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState('');
  const load = useCallback(async () => {
    const x = await api.get(`/clients/${id}/delivery-rules`).catch(() => null);
    if (!x?.success) { setErr(t('deliveryTries.err_load', 'Couldn’t load the delivery tries. Try again.')); return; }
    setErr(''); setR(x.data);
  }, [id, t]);
  useEffect(() => { load(); }, [load]);

  const start = () => { setTries(r?.own_tries != null ? String(r.own_tries) : ''); setDays(r?.own_hub_days != null ? String(r.own_hub_days) : ''); setFormErr(''); setEditing(true); };
  const save = async () => {
    setBusy(true);
    const x = await api.put(`/clients/${id}/delivery-rules`, { tries: tries.trim() === '' ? null : Number(tries), hub_days: days.trim() === '' ? null : Number(days) }).catch(() => null);
    setBusy(false);
    if (!x?.success) {
      setFormErr(x?.code === 'BAD_TRIES' ? t('deliveryTries.bad_tries', 'Tries: a whole number from 1 to 10, or empty for the company’s.')
        : x?.code === 'BAD_DAYS' ? t('deliveryTries.bad_days', 'Days: a whole number from 1 to 60, or empty for the company’s.')
          : t('deliveryTries.err_save', 'Couldn’t save. Try again.'));
      return;
    }
    setR(x.data); setEditing(false); onToast?.(t('deliveryTries.saved', 'Delivery tries saved'));
  };

  const title = t('deliveryTries.title', 'Failed deliveries');
  if (err) return <section className="mpf-card"><h2>{title}</h2><div className="mpf-error" role="alert">{err}</div></section>;
  if (!r) return <section className="mpf-card"><h2>{title}</h2><div className="mpf-muted">{t('common.loading', 'Loading…')}</div></section>;
  const src = (own) => (own != null ? t('deliveryTries.their_own', 'their own') : t('deliveryTries.company_default', 'company default'));

  return (
    <section className="mpf-card dtr-card">
      <div className="mpf-card-head">
        <h2>{title}</h2>
        {!editing && <button type="button" className="mpf-link dtr-change" onClick={start}>{t('deliveryTries.change', 'Change')}</button>}
      </div>
      {editing ? (
        <div className="dtr-form">
          <label className="mpr-field dtr-field"><span>{t('deliveryTries.f_tries', 'Tries before it goes back')}</span>
            <input className="mpr-input dtr-input" dir="ltr" inputMode="numeric" value={tries} placeholder={String(r.company.tries)} onChange={e => { setFormErr(''); setTries(e.target.value); }} /></label>
          <label className="mpr-field dtr-field"><span>{t('deliveryTries.f_days', 'Days kept after a failed try')}</span>
            <input className="mpr-input dtr-input" dir="ltr" inputMode="numeric" value={days} placeholder={String(r.company.hub_days)} onChange={e => { setFormErr(''); setDays(e.target.value); }} /></label>
          <p className="mpf-muted">{t('deliveryTries.form_hint', { tries: r.company.tries, days: r.company.hub_days, defaultValue: 'Leave empty for the company’s: {{tries}} tries and {{days}} days.' })}</p>
          {formErr && <div className="mpf-error" role="alert">{formErr}</div>}
          <div className="mpf-btns">
            <button type="button" className="mpf-btn" onClick={() => setEditing(false)}>{t('common.cancel', 'Cancel')}</button>
            <button type="button" className="mpf-btn primary" disabled={busy} onClick={save}>{busy ? t('common.saving', 'Saving…') : t('common.save', 'Save')}</button>
          </div>
        </div>
      ) : (<>
        <dl className="mpf-dl">
          <dt>{t('deliveryTries.f_tries', 'Tries before it goes back')}</dt><dd>{r.tries} <span className="mpf-muted">({src(r.own_tries)})</span></dd>
          <dt>{t('deliveryTries.f_days', 'Days kept after a failed try')}</dt><dd>{r.hub_days} <span className="mpf-muted">({src(r.own_hub_days)})</span></dd>
        </dl>
        <p className="mpf-muted">{t('deliveryTries.card_hint', 'After that the order goes back to them. They see these numbers in their portal.')}</p>
      </>)}
    </section>
  );
}

/** The order panel: where the order stands with its tries */
export function TriesBanner({ order, isAdmin, onReturn, onDone, onToast }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const s = order?.tries;
  if (!s || s.state === 'can_retry' && !s.tries) return null;
  const name = order.company_name || order.client_name || '';
  const oneMore = async () => {
    setBusy(true);
    const r = await api.post(`/orders/${order.id}/one-more-try`, {}).catch(() => null);
    setBusy(false);
    if (!r?.success) { onToast?.(t('deliveryTries.err_save', 'Couldn’t save. Try again.'), 'error'); return; }
    onToast?.(t('deliveryTries.one_more_done', 'One more try allowed. Put it back in the queue when it’s ready.'));
    onDone?.();
  };
  if (s.state === 'can_retry' || s.state === 'on_try') {
    const line = s.state === 'on_try'
      ? (s.last_try ? t('deliveryTries.on_last_try', { n: s.try_no, total: s.allowed, defaultValue: 'Try {{n}} of {{total}}: the last one. If it fails, it goes back to the merchant.' })
        : t('deliveryTries.on_try', { n: s.try_no, total: s.allowed, defaultValue: 'Try {{n}} of {{total}}' }))
      : t('deliveryTries.can_retry', { n: s.tries, total: s.allowed, count: s.days_left, defaultValue: '{{n}} of {{total}} tries failed. {{count}} days left to try again before it goes back.' });
    return <p className={`od-tries-line${s.state === 'on_try' && s.last_try ? ' is-last' : ''}`}>{line}</p>;
  }
  const back = s.state === 'to_return';
  const returned = t('orderDetail.status.returned', 'Returned');
  return (
    <section className={`od-tries${back ? ' is-back' : ''}`} role="status" aria-labelledby="od-tries-title">
      <h2 id="od-tries-title">{back
        ? (name ? t('deliveryTries.back_title', { name: iso(name), defaultValue: 'Goes back to {{name}}' }) : t('deliveryTries.back_title_plain', 'Goes back to the merchant'))
        : t('deliveryTries.used_up_title', 'Tries used up')}</h2>
      <p>{back
        ? (s.reason === 'hub_days'
          ? t('deliveryTries.back_kept', { count: s.days_kept, status: returned, defaultValue: 'It was kept {{count}} days after its last try. Give it to a driver to take back, then mark it {{status}}.' })
          : t('deliveryTries.back_tries', { count: s.allowed, status: returned, defaultValue: 'It used its {{count}} tries. Give it to a driver to take back, then mark it {{status}}.' }))
        : t('deliveryTries.used_up_text', { n: s.tries, total: s.allowed, defaultValue: '{{n}} of {{total}} tries failed before these rules started. You decide: try again or return it.' })}</p>
      <div className="od-tries-btns">
        <button type="button" className="od-tries-btn primary" disabled={busy} onClick={onReturn}>{t('orderDetail.next.mark', { status: returned, defaultValue: 'Mark as {{status}}' })}</button>
        {isAdmin && back && <button type="button" className="od-tries-btn" disabled={busy} onClick={oneMore}>{t('deliveryTries.one_more', 'Allow one more try')}</button>}
      </div>
    </section>
  );
}
