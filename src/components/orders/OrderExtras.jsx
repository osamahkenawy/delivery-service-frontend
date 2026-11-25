/**
 * The fee lines of the order panel with its extra charges (release 1.6c, Figma E2 panel 2).
 *
 * The delivery fee before extras, each extra with who added it and when, "Add an extra charge", and the fee with
 * them. Admins and dispatchers add or take one off while the order's invoice is unpaid and it isn't in a merchant
 * payout (order.extras_lock says why not). Rendered inside the panel's money card, in place of its fee row.
 *
 * Props: order (GET /orders/:id: delivery_fee, extras, extras_lock), money(v), canEdit, onChanged()
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'iconoir-react';
import api from '../../lib/api';
import { fmtServerDateTime } from '../../lib/dates';
import './OrderExtras.css';

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

export default function OrderExtras({ order, money, canEdit = false, onChanged }) {
  const { t, i18n } = useTranslation();
  const extras = Array.isArray(order?.extras) ? order.extras : [];
  const [picking, setPicking] = useState(false);
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const lock = order?.extras_lock || null;
  const editable = canEdit && !lock;
  const total = num(order?.delivery_fee);
  const extrasTotal = extras.reduce((a, x) => a + num(x.amount), 0);
  const base = Math.round((total - extrasTotal) * 100) / 100;

  useEffect(() => { setPicking(false); setError(''); }, [order?.id]);
  useEffect(() => {
    if (!picking || list) return undefined;
    let live = true;
    api.get('/orders/extra-charges').then(r => { if (live) setList(r?.success && Array.isArray(r.data) ? r.data : []); }).catch(() => live && setList([]));
    return () => { live = false; };
  }, [picking, list]);

  const failText = (r) => (r?.code === 'INVOICE_PAID' ? t('extras.lock.INVOICE_PAID', 'The invoice has a payment, so the fee can’t change')
    : r?.code === 'PAID_OUT' ? t('extras.lock.PAID_OUT', 'The order is in a merchant payout, so the fee can’t change')
    : r?.code === 'ALREADY_ADDED' ? t('extras.already', 'This extra charge is already on the order')
    : r?.code === 'DISCOUNT_ABOVE_FEE' ? t('extras.discount_above', 'The discount would be more than the fee. Lower the discount first')
    : r?.message || t('extras.failed', 'Couldn’t change the extra charges. Try again.'));

  const run = async (key, call) => {
    setBusy(key); setError('');
    try {
      const r = await call();
      if (!r?.success) { setError(failText(r)); return; }
      setPicking(false);
      onChanged?.();
    } catch (e) { setError(failText(e?.response?.data || e?.data)); }
    finally { setBusy(null); }
  };
  const add = (id) => run(`a${id}`, () => api.post(`/orders/${order.id}/extras`, { extra_charge_id: id }));
  const remove = (x) => run(`r${x.id}`, () => api.delete(`/orders/${order.id}/extras/${x.id}`));

  const onOrder = new Set(extras.map(x => x.extra_charge_id));
  const choices = (list || []).filter(c => !onOrder.has(c.id));

  if (!extras.length && !editable) {
    return <div className="od-fin-row"><span>{t('orderDetail.delivery_fee')}</span><span className="od-fin-amount">{money(total)}</span></div>;
  }
  return (
    <div className="oxc">
      <div className="od-fin-row"><span>{t('orderDetail.delivery_fee')}</span><span className="od-fin-amount">{money(extras.length && base >= 0 ? base : total)}</span></div>
      {extras.map(x => (
        <div key={x.id} className="oxc-row">
          <div className="oxc-main">
            <span className="oxc-name">{x.name}</span>
            <span className="oxc-amt"><bdi dir="ltr">+ {money(x.amount)}</bdi></span>
            {editable && (
              <button type="button" className="oxc-remove" onClick={() => remove(x)} disabled={!!busy}>
                {busy === `r${x.id}` ? t('common.saving', 'Saving…') : t('extras.remove', 'Remove')}
              </button>
            )}
          </div>
          {(x.added_by_name || x.created_at) && (
            <div className="oxc-by">
              {x.added_by_name
                ? t('extras.added_by', { name: x.added_by_name, when: fmtServerDateTime(x.created_at, i18n.language), defaultValue: 'Added by {{name}} · {{when}}' })
                : fmtServerDateTime(x.created_at, i18n.language)}
            </div>
          )}
        </div>
      ))}
      {editable && !picking && (
        <button type="button" className="oxc-add" onClick={() => setPicking(true)}>
          <Plus width={14} height={14} aria-hidden="true" /> {t('extras.add', 'Add an extra charge')}
        </button>
      )}
      {editable && picking && (
        <div className="oxc-pick" role="group" aria-label={t('extras.add', 'Add an extra charge')}>
          {list == null ? <span className="oxc-note">{t('common.loading', 'Loading…')}</span>
            : choices.length ? choices.map(c => (
              <button key={c.id} type="button" className="oxc-chip" title={c.description || undefined} onClick={() => add(c.id)} disabled={!!busy}>
                {c.name} <span><bdi dir="ltr">+{money(c.amount)}</bdi></span>
              </button>
            )) : <span className="oxc-note">{t('extras.none_to_add', 'No extra charge to add. Set them in Pricing.')}</span>}
          <button type="button" className="oxc-cancel" onClick={() => setPicking(false)}>{t('common.cancel', 'Cancel')}</button>
        </div>
      )}
      {error && <div className="oxc-error" role="alert">{error}</div>}
      {extras.length > 0 && (
        <div className="od-fin-row oxc-fee"><span>{t('extras.fee', 'Fee')}</span><span className="od-fin-amount">{money(total)}</span></div>
      )}
      {canEdit && lock && extras.length > 0 && <div className="oxc-note">{t(`extras.lock.${lock}`, '')}</div>}
    </div>
  );
}
