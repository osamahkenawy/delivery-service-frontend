/**
 * Who pays the delivery fee on this merchant's orders (owner, Nov 14 2026; docs/fee-payer-2026-11/SPEC.md). The merchant's
 * Settings tab. GET and PUT /clients/:id/fee-payer.
 *  - Same as the company (default): Settings › Who pays the delivery fee decides.
 *  - The merchant, from their cash: the fee comes off what they are paid.
 *  - The customer, at the door: the driver collects the merchant's cash, the fee and its VAT together; the merchant still
 *    gets their cash. It applies to their new orders and to open ones not picked up yet; admins change it.
 * The New order sheet starts each new order of theirs from it, and the order can still be set either way.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../lib/api';

export default function FeePayerCard({ id, onToast }) {
  const { t } = useTranslation();
  const [r, setR] = useState(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState('company');
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState('');
  const load = useCallback(async () => {
    const x = await api.get(`/clients/${id}/fee-payer`).catch(() => null);
    if (!x?.success) { setErr(t('feePayer.err_load', 'Couldn’t load who pays the delivery fee. Try again.')); return; }
    setErr(''); setR(x.data);
  }, [id, t]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setBusy(true); setFormErr('');
    const x = await api.put(`/clients/${id}/fee-payer`, { fee_payer: pick }).catch(() => null);
    setBusy(false);
    if (!x?.success) { setFormErr(t('feePayer.err_save', 'Couldn’t save. Try again.')); return; }
    setR((prev) => ({ ...prev, ...x.data, setting: x.data.setting || pick }));
    setEditing(false);
    onToast?.(x.data.changed > 0
      ? t('feePayer.saved_n', { n: x.data.changed, defaultValue: 'Saved. Open orders whose cash to collect changed: {{n}}' })
      : t('feePayer.saved', 'Saved'));
  };

  const title = t('feePayer.title', 'Delivery fee');
  if (err) return <section className="mpf-card"><h2>{title}</h2><div className="mpf-error" role="alert">{err}</div></section>;
  if (!r) return <section className="mpf-card"><h2>{title}</h2><div className="mpf-muted">{t('common.loading', 'Loading…')}</div></section>;
  const customer = r.fee_payer === 'receiver';
  const who = (v) => (v === 'receiver' ? t('feePayer.customer', 'The customer, at the door') : t('feePayer.merchant', 'The merchant, from their cash'));
  const setting = r.setting || 'company';
  const option = (v, label, hint) => (
    <label className={`fpc-option${pick === v ? ' on' : ''}`}>
      <input type="radio" name={`fpc-${id}`} value={v} checked={pick === v} onChange={() => { setFormErr(''); setPick(v); }} />
      <span><b>{label}</b><small>{hint}</small></span>
    </label>
  );

  return (
    <section className="mpf-card">
      <div className="mpf-card-head">
        <h2>{title}</h2>
        {!editing && r.can_edit && (
          <button type="button" className="mpf-link" onClick={() => { setPick(setting); setFormErr(''); setEditing(true); }}>{t('deliveryTries.change', 'Change')}</button>
        )}
      </div>
      {editing ? (
        <div className="fpc-form">
          <div role="radiogroup" aria-label={t('senders.who_pays', 'Who pays the delivery fee?')} className="fpc-options">
            {option('company', t('feePayer.follow_company', 'Same as the company'), t('feePayer.follow_company_now', { who: who(r.company), defaultValue: 'Settings decides. Now: {{who}}' }))}
            {option('sender', t('feePayer.merchant', 'The merchant, from their cash'), t('feePayer.merchant_note', 'The fee comes off the merchant’s cash when they are paid.'))}
            {option('receiver', t('feePayer.customer', 'The customer, at the door'), t('feePayer.customer_note', 'The driver collects the cash, the fee and its VAT together. The merchant gets their cash.'))}
          </div>
          {pick !== setting && r.open_not_picked > 0 && (
            <p className="mpf-muted">{t('feePayer.open_hint', { n: r.open_not_picked, defaultValue: 'Open orders not picked up yet that change too: {{n}}. Orders on the way keep their cash.' })}</p>
          )}
          {formErr && <div className="mpf-error" role="alert">{formErr}</div>}
          <div className="mpf-btns">
            <button type="button" className="mpf-btn" onClick={() => setEditing(false)}>{t('common.cancel', 'Cancel')}</button>
            <button type="button" className="mpf-btn primary" disabled={busy || pick === setting} onClick={save}>{busy ? t('common.saving', 'Saving…') : t('common.save', 'Save')}</button>
          </div>
        </div>
      ) : (<>
        <dl className="mpf-dl">
          <dt>{t('senders.who_pays', 'Who pays the delivery fee?')}</dt>
          <dd>{who(r.fee_payer)}{setting === 'company' && <span className="mpf-muted"> ({t('feePayer.follow_company', 'Same as the company')})</span>}</dd>
        </dl>
        <p className="mpf-muted">{customer
          ? t('feePayer.customer_note', 'The driver collects the cash, the fee and its VAT together. The merchant gets their cash.')
          : t('feePayer.merchant_note', 'The fee comes off the merchant’s cash when they are paid.')}</p>
      </>)}
    </section>
  );
}
