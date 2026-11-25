/**
 * MerchantPayouts — COD Reconciliation › Merchants.
 *
 * What each merchant is owed: the cash on delivery handed in for their orders, less their open
 * delivery-fee invoices, which a payout settles first (GET /api/cod/merchants). "Pay" records the
 * payout (POST /api/cod/merchants/:id/payout, admins only): the invoices are marked paid from the
 * COD, the fees stay in the wallet as revenue and the rest leaves the balance as paid to the merchant.
 */
import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Check, Xmark, Wallet, User, Clock } from 'iconoir-react';
import { api } from '../../lib/api';
import { formatServerDate } from '../../lib/dates';
import useModalA11y from '../../hooks/useModalA11y';

const money = (v, cur) => `${cur} ${parseFloat(v || 0).toFixed(2)}`;
const when = (d) => formatServerDate(d, { day: '2-digit', month: 'short', year: 'numeric' }) || '—';

export default function MerchantPayouts({ currency = 'AED', canPay = false, showToast }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState([]);
  const [payouts, setPayouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(null);   // the merchant row being paid
  const [form, setForm] = useState({ method: 'bank_transfer', reference: '', notes: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [b, p] = await Promise.all([api.get('/cod/merchants'), api.get('/cod/merchant-payouts?limit=30')]);
      if (b.success) setRows(b.data || []);
      else showToast?.(b.message || t('cod.merchants.load_failed', 'Couldn’t load merchant balances.'), 'error');
      if (p.success) setPayouts(p.data || []);
    } catch {
      showToast?.(t('cod.merchants.load_failed', 'Couldn’t load merchant balances.'), 'error');
    }
    setLoading(false);
  }, [t, showToast]);

  useEffect(() => { load(); }, [load]);

  const close = () => { if (!saving) setPaying(null); };
  const modalRef = useModalA11y(!!paying, close, { closeOnEsc: !saving });

  const openPay = (row) => { setForm({ method: 'bank_transfer', reference: '', notes: '' }); setPaying(row); };

  const pay = async () => {
    if (!paying) return;
    setSaving(true);
    try {
      const res = await api.post(`/cod/merchants/${paying.client_id}/payout`, form);
      if (res.success) {
        const d = res.data || {};
        showToast?.(t('cod.merchants.paid_toast', 'Paid {{amount}} to {{name}} ({{fees}} in delivery fees settled)', {
          amount: money(d.amount, currency), name: paying.company_name || paying.name || '', fees: money(d.fees_applied, currency),
        }), 'success');
        setPaying(null);
        load();
      } else {
        showToast?.(res.message || t('cod.merchants.pay_failed', 'The payout could not be recorded.'), 'error');
      }
    } catch {
      showToast?.(t('cod.merchants.pay_failed', 'The payout could not be recorded.'), 'error');
    }
    setSaving(false);
  };

  if (loading) return <div className="cod-spinner" />;

  return (
    <div>
      <p style={{ fontSize: 13, color: '#64748b', margin: '0 0 12px', lineHeight: 1.5 }}>
        {t('cod.merchants.intro', 'Cash on delivery handed in for each merchant, less their open delivery fee invoices. Paying a merchant settles those invoices from the cash first and pays out the rest.')}
      </p>

      {rows.length === 0 ? (
        <div className="cod-empty">
          <div className="cod-empty-icon"><User size={28} /></div>
          <h3>{t('cod.merchants.none_title', 'Nothing owed to merchants')}</h3>
          <p>{t('cod.merchants.none_sub', 'When drivers hand in cash for a merchant’s orders, it shows here ready to pay out.')}</p>
        </div>
      ) : (
        <div className="cod-table-wrap">
          <table className="cod-table">
            <thead>
              <tr>
                <th>{t('cod.merchants.col_merchant', 'Merchant')}</th>
                <th>{t('cod.merchants.col_received', 'COD handed in')}</th>
                <th>{t('cod.merchants.col_fees', 'Delivery fees settled')}</th>
                <th>{t('cod.merchants.col_payable', 'To pay')}</th>
                <th>{t('cod.merchants.col_with_drivers', 'Still with drivers')}</th>
                <th>{t('cod.merchants.col_last', 'Last payout')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.client_id}>
                  <td>
                    <div style={{ fontWeight: 700, color: '#1e293b' }}>{r.company_name || r.name || `#${r.client_id}`}</div>
                    {r.company_name && r.name && <div style={{ fontSize: 12, color: '#64748b' }}>{r.name}</div>}
                    <Link to={`/clients/${r.client_id}/statement`} style={{ fontSize: 12, fontWeight: 600, color: '#1B2A4A' }}>{t('cod.merchants.statement', 'Statement')}</Link>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{money(r.cod_received, currency)}</div>
                    <div style={{ fontSize: 12, color: '#94a3b8' }}>{t('cod.merchants.n_orders', '{{count}} orders', { count: r.received_orders })}</div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600, color: r.fees_settled > 0 ? '#c2410c' : '#94a3b8' }}>{r.fees_settled > 0 ? `− ${money(r.fees_settled, currency)}` : '—'}</div>
                    {/* Customer refunds the courier paid, taken back from this payout */}
                    {r.refunds_applied > 0 && (
                      <div style={{ fontSize: 12, color: '#b91c1c', fontWeight: 600 }}>
                        {t('cod.merchants.refunds_line', 'Customer refunds − {{amount}}', { amount: money(r.refunds_applied, currency) })}
                      </div>
                    )}
                    {r.credits_due > 0 && (
                      <div style={{ fontSize: 12, color: '#15803d', fontWeight: 600 }}>
                        {t('cod.merchants.credits_line', 'Credit owed + {{amount}}', { amount: money(r.credits_due, currency) })}
                      </div>
                    )}
                    {/* Opening balance brought from the previous system (Import), settled by payouts */}
                    {Math.abs(r.adjustments_applied || 0) > 0.004 && (
                      <div style={{ fontSize: 12, color: r.adjustments_applied > 0 ? '#15803d' : '#b91c1c', fontWeight: 600 }}>
                        {r.adjustments_applied > 0
                          ? t('cod.merchants.previous_plus_line', 'Previous system balance + {{amount}}', { amount: money(r.adjustments_applied, currency) })
                          : t('cod.merchants.previous_less_line', 'Previous system balance − {{amount}}', { amount: money(-r.adjustments_applied, currency) })}
                      </div>
                    )}
                    {r.owes > 0 && (
                      <div style={{ fontSize: 12, color: '#dc2626', fontWeight: 600 }}>
                        {t('cod.merchants.owes', 'Still owes {{amount}}', { amount: money(r.owes, currency) })}
                      </div>
                    )}
                  </td>
                  <td style={{ fontWeight: 800, color: r.payable > 0 ? '#15803d' : '#94a3b8', fontSize: 15 }}>{money(r.payable, currency)}</td>
                  <td>
                    {r.cod_with_drivers > 0 ? (
                      <>
                        <div style={{ fontWeight: 600, color: '#d97706' }}>{money(r.cod_with_drivers, currency)}</div>
                        <div style={{ fontSize: 12, color: '#94a3b8' }}>{t('cod.merchants.n_orders', '{{count}} orders', { count: r.with_driver_orders })}</div>
                      </>
                    ) : <span style={{ color: '#94a3b8' }}>—</span>}
                  </td>
                  <td style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap' }}>{r.last_payout_at ? when(r.last_payout_at) : '—'}</td>
                  <td style={{ textAlign: 'end' }}>
                    {canPay && (r.cod_received > 0 || r.credits_due > 0 || r.adjustments_owed > 0) && (
                      <button className="cod-driver-btn settle" onClick={() => openPay(r)} style={{ whiteSpace: 'nowrap' }}>
                        <Wallet size={14} /> {t('cod.merchants.pay', 'Pay')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Payout history */}
      {payouts.length > 0 && (
        <div style={{ marginTop: 24 }}>
          <h3 style={{ fontSize: 15, fontWeight: 700, color: '#0f172a', margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Clock size={16} /> {t('cod.merchants.history', 'Recent payouts')}
          </h3>
          <div className="cod-table-wrap">
            <table className="cod-table">
              <thead>
                <tr>
                  <th>{t('cod.merchants.col_date', 'Date')}</th>
                  <th>{t('cod.merchants.col_merchant', 'Merchant')}</th>
                  <th>{t('cod.merchants.col_received', 'COD handed in')}</th>
                  <th>{t('cod.merchants.col_fees', 'Delivery fees settled')}</th>
                  <th>{t('cod.merchants.col_paid', 'Paid')}</th>
                  <th>{t('cod.merchants.col_reference', 'Reference')}</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map(p => (
                  <tr key={p.id}>
                    <td style={{ whiteSpace: 'nowrap', fontSize: 12, color: '#64748b' }}>{when(p.created_at)}</td>
                    <td style={{ fontWeight: 600 }}>{p.company_name || p.full_name || `#${p.client_id}`}</td>
                    <td>{money(p.cod_total, currency)} <span style={{ fontSize: 12, color: '#94a3b8' }}>· {t('cod.merchants.n_orders', '{{count}} orders', { count: p.order_count || 0 })}</span></td>
                    <td style={{ color: '#c2410c' }}>
                      {parseFloat(p.fees_applied) > 0 ? `− ${money(p.fees_applied, currency)}` : '—'}
                      {parseFloat(p.refunds_applied) > 0 && (
                        <div style={{ fontSize: 12, color: '#b91c1c' }}>{t('cod.merchants.refunds_line', 'Customer refunds − {{amount}}', { amount: money(p.refunds_applied, currency) })}</div>
                      )}
                      {Math.abs(parseFloat(p.adjustments_applied) || 0) > 0.004 && (
                        <div style={{ fontSize: 12, color: parseFloat(p.adjustments_applied) > 0 ? '#15803d' : '#b91c1c' }}>
                          {parseFloat(p.adjustments_applied) > 0
                            ? t('cod.merchants.previous_plus_line', 'Previous system balance + {{amount}}', { amount: money(p.adjustments_applied, currency) })
                            : t('cod.merchants.previous_less_line', 'Previous system balance − {{amount}}', { amount: money(-parseFloat(p.adjustments_applied), currency) })}
                        </div>
                      )}
                    </td>
                    <td style={{ fontWeight: 700, color: '#15803d' }}>{money(p.amount, currency)}</td>
                    <td style={{ fontSize: 12, color: '#64748b' }}>{[p.method && t(`cod.merchants.method_${p.method}`, p.method), p.reference].filter(Boolean).join(' · ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pay confirmation */}
      {paying && (
        <div className="cod-modal-overlay" onClick={close}>
          <div ref={modalRef} className="cod-modal" role="dialog" aria-modal="true" aria-labelledby="mp-title" onClick={e => e.stopPropagation()}>
            <div className="cod-modal-header">
              <h3 id="mp-title"><Wallet size={18} /> {t('cod.merchants.pay_title', 'Pay {{name}}', { name: paying.company_name || paying.name || '' })}</h3>
              <button className="cod-modal-close" onClick={close} aria-label={t('common.close', 'Close')}><Xmark size={16} /></button>
            </div>
            <div className="cod-modal-body">
              <div className="cod-summary-row">
                <span className="cod-summary-label">{t('cod.merchants.sum_received', 'COD handed in ({{count}} orders)', { count: paying.received_orders })}</span>
                <span className="cod-summary-value">{money(paying.cod_received, currency)}</span>
              </div>
              <div className="cod-summary-row">
                <span className="cod-summary-label">{t('cod.merchants.sum_fees', 'Delivery fees settled from it ({{count}} invoices)', { count: paying.open_invoices })}</span>
                <span className="cod-summary-value" style={{ color: '#c2410c' }}>− {money(paying.fees_settled, currency)}</span>
              </div>
              {paying.credits_due > 0 && (
                <div className="cod-summary-row">
                  <span className="cod-summary-label">{t('cod.merchants.sum_credits', 'Credit owed back to the merchant')}</span>
                  <span className="cod-summary-value" style={{ color: '#15803d' }}>+ {money(paying.credits_due, currency)}</span>
                </div>
              )}
              {paying.refunds_due > 0 && (
                <div className="cod-summary-row">
                  <span className="cod-summary-label">{t('cod.merchants.sum_refunds', 'Customer refunds you paid ({{count}})', { count: paying.open_refunds })}</span>
                  <span className="cod-summary-value" style={{ color: '#b91c1c' }}>− {money(paying.refunds_applied, currency)}</span>
                </div>
              )}
              {/* Invoices paid from the balance (Velora, Nov 19 2026) are adjustments too: named apart from the previous system */}
              {(paying.balance_paid_applied || 0) > 0.004 && (
                <div className="cod-summary-row">
                  <span className="cod-summary-label">{t('cod.merchants.sum_balance_paid', 'Invoices paid from the balance')}</span>
                  <span className="cod-summary-value" style={{ color: '#b91c1c' }}>− {money(paying.balance_paid_applied, currency)}</span>
                </div>
              )}
              {Math.abs((paying.adjustments_applied || 0) + (paying.balance_paid_applied || 0)) > 0.004 && (() => {
                const prev = (paying.adjustments_applied || 0) + (paying.balance_paid_applied || 0);
                return (
                  <div className="cod-summary-row">
                    <span className="cod-summary-label">{t('cod.merchants.sum_previous', 'Balance from the previous system')}</span>
                    <span className="cod-summary-value" style={{ color: prev > 0 ? '#15803d' : '#b91c1c' }}>
                      {prev > 0 ? '+' : '−'} {money(Math.abs(prev), currency)}
                    </span>
                  </div>
                );
              })()}
              <div className="cod-summary-row" style={{ background: '#f0fdf4', borderColor: '#bbf7d0' }}>
                <span className="cod-summary-label" style={{ fontWeight: 700, color: '#1e293b' }}>{t('cod.merchants.sum_pay', 'Pay to the merchant')}</span>
                <span className="cod-summary-value" style={{ color: '#15803d', fontSize: 22 }}>{money(paying.payable, currency)}</span>
              </div>
              {(() => {
                const feesOwed = Math.max(0, (paying.fees_due || 0) - (paying.cod_received || 0) - (paying.credits_due || 0) - (paying.adjustments_owed || 0));
                const refundsWaiting = Math.max(0, (paying.refunds_due || 0) - (paying.refunds_applied || 0));
                // What the merchant owed in the previous system and this payout can't cover yet
                const balanceWaiting = Math.max(0, (paying.balance_paid_due || 0) - (paying.balance_paid_applied || 0));
                const previousWaiting = Math.max(0, (paying.adjustments_due || 0) - ((paying.adjustments_owed || 0) - (paying.adjustments_applied || 0)) - balanceWaiting);
                return (
                  <>
                    {feesOwed > 0.004 && (
                      <p style={{ fontSize: 12, color: '#b45309', margin: '8px 0 0' }}>
                        {t('cod.merchants.owes_note', 'Fees of {{amount}} stay open in Invoices: the cash handed in doesn’t cover them.', { amount: money(feesOwed, currency) })}
                      </p>
                    )}
                    {refundsWaiting > 0.004 && (
                      <p style={{ fontSize: 12, color: '#b45309', margin: '8px 0 0' }}>
                        {t('cod.merchants.refunds_wait_note', 'Refunds of {{amount}} wait for the next payout: what is left doesn’t cover them.', { amount: money(refundsWaiting, currency) })}
                      </p>
                    )}
                    {balanceWaiting > 0.004 && (
                      <p style={{ fontSize: 12, color: '#b45309', margin: '8px 0 0' }}>
                        {t('cod.merchants.balance_wait_note', '{{amount}} of invoices paid from the balance waits for the next payout: what is left doesn’t cover it.', { amount: money(balanceWaiting, currency) })}
                      </p>
                    )}
                    {previousWaiting > 0.004 && (
                      <p style={{ fontSize: 12, color: '#b45309', margin: '8px 0 0' }}>
                        {t('cod.merchants.previous_wait_note', '{{amount}} the merchant owed in your previous system waits for the next payout: what is left doesn’t cover it.', { amount: money(previousWaiting, currency) })}
                      </p>
                    )}
                  </>
                );
              })()}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 14 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
                  {t('cod.merchants.method', 'Paid by')}
                  <select value={form.method} onChange={e => setForm(f => ({ ...f, method: e.target.value }))} disabled={saving}
                    style={{ width: '100%', marginTop: 4, padding: '9px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 14 }}>
                    <option value="bank_transfer">{t('cod.merchants.method_bank_transfer', 'Bank transfer')}</option>
                    <option value="cash">{t('cod.merchants.method_cash', 'Cash')}</option>
                    <option value="other">{t('cod.merchants.method_other', 'Other')}</option>
                  </select>
                </label>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
                  {t('cod.merchants.reference', 'Reference, optional')}
                  <input value={form.reference} onChange={e => setForm(f => ({ ...f, reference: e.target.value }))} disabled={saving} maxLength={100}
                    style={{ width: '100%', marginTop: 4, padding: '9px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 14, boxSizing: 'border-box' }} />
                </label>
              </div>
              <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 12, textAlign: 'center' }}>
                {t('cod.merchants.confirm_text', 'This records the payout; it doesn’t send money. Make the transfer yourself.')}
              </p>
            </div>
            <div className="cod-modal-footer">
              <button className="cod-btn-secondary" onClick={close} disabled={saving}>{t('cod.cancel')}</button>
              <button className="cod-btn-success" onClick={pay} disabled={saving} data-modal-primary>
                {saving ? t('cod.merchants.paying', 'Recording…') : <><Check size={14} /> {t('cod.merchants.record', 'Record payout of {{amount}}', { amount: money(paying.payable, currency) })}</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
