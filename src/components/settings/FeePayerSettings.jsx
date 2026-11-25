/**
 * Settings › Cashflow rules › Who pays the delivery fee (owner, Nov 14 2026; docs/fee-payer-2026-11/SPEC.md).
 * The company's default for every order: the customer at the door (the default: the driver collects the cash, the fee and
 * its VAT together, and the merchant still gets their cash) or the merchant, from their cash. Every merchant without a
 * setting of their own follows it, and orders with no merchant. Picking the other one asks first, then applies at once
 * (PUT /settings/fee-payer), open orders not picked up yet included. An example with the company's VAT shows how it adds up.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { User, Shop, Calculator, CheckCircle, HandCard } from 'iconoir-react';
import api from '../../lib/api';
import { useConfirm } from '../ConfirmDialog';

const r2 = (v) => Math.round(v * 100) / 100;

export default function FeePayerSettings({ currency = 'AED', vatRate = 0 }) {
  const { t } = useTranslation();
  const { confirm, confirmDialog } = useConfirm();
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const load = useCallback(async () => {
    const x = await api.get('/settings/fee-payer').catch(() => null);
    if (!x?.success) { setErr(t('feePayer.err_load', 'Couldn’t load who pays the delivery fee. Try again.')); return; }
    setErr(''); setR(x.data);
  }, [t]);
  useEffect(() => { load(); }, [load]);

  const who = (v) => (v === 'receiver' ? t('feePayer.customer', 'The customer, at the door') : t('feePayer.merchant', 'The merchant, from their cash'));
  const choose = async (v) => {
    if (!r || busy || v === r.fee_payer) return;
    const ok = await confirm({
      title: t('feePayer.confirm_title', 'Change who pays the delivery fee?'),
      message: t('feePayer.confirm_msg', { who: who(v), n: r.open_not_picked || 0,
        defaultValue: 'From now on: {{who}}. Open orders not picked up yet that change too: {{n}}. Orders on the way keep their cash.' }),
      confirmLabel: t('feePayer.confirm_ok', 'Change'), tone: 'primary',
    });
    if (!ok) return;
    setBusy(true); setErr(''); setDone('');
    const x = await api.put('/settings/fee-payer', { fee_payer: v }).catch(() => null);
    setBusy(false);
    if (!x?.success) { setErr(t('feePayer.err_save', 'Couldn’t save. Try again.')); return; }
    setR((prev) => ({ ...prev, fee_payer: x.data.fee_payer }));
    setDone(t('feePayer.saved_n', { n: x.data.changed || 0, defaultValue: 'Saved. Open orders whose cash to collect changed: {{n}}' }));
  };

  // How it adds up, with the company's VAT: a 100 order and a 20 delivery fee
  const money = (v) => `${currency} ${r2(v).toFixed(2)}`;
  const goods = 100, fee = 20, vat = r2(fee * vatRate / 100);
  const customer = r?.fee_payer === 'receiver';

  const option = (v, Icon, label, hint) => {
    const on = r?.fee_payer === v;
    return (
      <button type="button" role="radio" aria-checked={on} className={`cfr-choice${on ? ' on' : ''}`} onClick={() => choose(v)} disabled={busy || !r}>
        <span className="cfr-choice-icon" aria-hidden="true"><Icon width={20} height={20} /></span>
        <span className="cfr-choice-text"><b>{label}</b><small>{hint}</small></span>
        {on && <CheckCircle className="cfr-choice-check" width={18} height={18} aria-hidden="true" />}
      </button>
    );
  };

  return (
    <section className="cfr-card cfr-feecard">
      <header className="cfr-card-head">
        <span className="cfr-card-icon" aria-hidden="true"><HandCard width={18} height={18} /></span>
        <div className="cfr-card-title">
          <h3>{t('feePayer.settings_title', 'Who pays the delivery fee')}</h3>
          <p>{t('feePayer.settings_sub', 'For every order. A merchant follows this unless their Settings tab says otherwise. The driver collects what the customer pays.')}</p>
        </div>
      </header>
      <div className="cfr-card-body">
        {!r ? (err ? <p className="cfr-error" role="alert">{err}</p> : <p className="cfr-muted">{t('common.loading', 'Loading…')}</p>) : (<>
          <div className="cfr-choices" role="radiogroup" aria-label={t('senders.who_pays', 'Who pays the delivery fee?')}>
            {option('receiver', User, t('feePayer.customer', 'The customer, at the door'), t('feePayer.customer_note', 'The driver collects the cash, the fee and its VAT together. The merchant gets their cash.'))}
            {option('sender', Shop, t('feePayer.merchant', 'The merchant, from their cash'), t('feePayer.merchant_note', 'The fee comes off the merchant’s cash when they are paid.'))}
          </div>
          <div className="cfr-example">
            <Calculator width={16} height={16} aria-hidden="true" />
            <span>
              <b>{t('cfr.example', 'Example')}</b>{' '}
              {customer
                ? (vat > 0
                  ? t('feePayer.ex_customer', { goods: money(goods), fee: money(fee), vat: money(vat), total: money(goods + fee + vat),
                    defaultValue: 'Order {{goods}}, delivery {{fee}}, VAT {{vat}}: the driver collects {{total}} and the merchant gets {{goods}}.' })
                  : t('feePayer.ex_customer_nv', { goods: money(goods), fee: money(fee), total: money(goods + fee),
                    defaultValue: 'Order {{goods}}, delivery {{fee}}: the driver collects {{total}} and the merchant gets {{goods}}.' }))
                : (vat > 0
                  ? t('feePayer.ex_merchant', { goods: money(goods), fee: money(fee + vat), net: money(goods - fee - vat),
                    defaultValue: 'Order {{goods}}: the driver collects {{goods}}, and the merchant gets {{net}} (the delivery {{fee}} with VAT comes off their cash).' })
                  : t('feePayer.ex_merchant_nv', { goods: money(goods), fee: money(fee), net: money(goods - fee),
                    defaultValue: 'Order {{goods}}: the driver collects {{goods}}, and the merchant gets {{net}} (the delivery {{fee}} comes off their cash).' }))}
            </span>
          </div>
          {r.merchants_own > 0 && (
            <p className="cfr-muted">{t('feePayer.merchants_own', { n: r.merchants_own, defaultValue: 'Merchants with their own setting, who keep it: {{n}}' })}</p>
          )}
          {err && <p className="cfr-error" role="alert">{err}</p>}
          {done && <p className="cfr-done" role="status">{done}</p>}
        </>)}
      </div>
      {confirmDialog}
    </section>
  );
}
