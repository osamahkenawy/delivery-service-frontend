/* ══════════════════════════════════════════════════════════════
 * ClientWallet.jsx — Wallet Balance + COD Summary
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useCallback, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import Toast, { useToast } from '../../components/Toast';
import { Wallet, DollarCircle, ArrowDown, ArrowUp, Calendar, Refresh, Download, FilterList } from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import './ClientPages.css';
import { StatCardSkeleton, TableSkeleton } from '../../components/Loader';
import { parseServerDate } from '../../lib/dates';

const API_URL = import.meta.env.VITE_API_URL || '/api';

// Money coming in for the merchant (COD collected, refunds, top-ups); everything else is money out
const CREDIT_TYPES = ['credit', 'cod_credit', 'cod_collected', 'topup', 'refund'];
const isCreditTx = (tx) => CREDIT_TYPES.includes(tx.type) || (tx.type === 'adjustment' && Number(tx.amount) > 0);

export default function ClientWallet() {
  const { t, i18n } = useTranslation();
  const dateLocale = `${String(i18n.language || 'en').split('-')[0]}-u-nu-latn`;
  const { toasts, showToast } = useToast();
  const { tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const [wallet, setWallet]     = useState(null);
  const [codData, setCodData]   = useState(null);
  const [loading, setLoading]   = useState(true);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo]     = useState('');

  const token = localStorage.getItem('crm_token');
  const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [walletRes, codRes] = await Promise.all([
        fetch(`${API_URL}/client-portal/wallet`, { headers, credentials: 'include' }),
        fetch(`${API_URL}/client-portal/cod-summary`, { headers, credentials: 'include' }),
      ]);
      if (walletRes.status === 401) { window.location.href = '/merchant/login'; return; }
      const walletData = await walletRes.json();
      const codDataJson = await codRes.json();
      if (walletData.success) setWallet(walletData.data);
      if (codDataJson.success) setCodData(codDataJson.data);
      if (!walletData.success && !codDataJson.success) showToast(t('merchant.wallet.load_failed', 'Couldn’t load your wallet. Please try again.'), 'error');
    } catch {
      showToast(t('merchant.wallet.load_failed', 'Couldn’t load your wallet. Please try again.'), 'error');
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const fmt = (n) => parseFloat(n || 0).toFixed(2);

  // Labels for wallet_transactions.type; an unknown type falls back to its raw name
  const txTypeLabels = {
    credit:          t('merchant.wallet.type_credit', 'Credit'),
    debit:           t('merchant.wallet.type_debit', 'Debit'),
    topup:           t('merchant.wallet.type_topup', 'Top-up'),
    charge:          t('merchant.wallet.type_charge', 'Charge'),
    refund:          t('merchant.wallet.type_refund', 'Refund'),
    adjustment:      t('merchant.wallet.type_adjustment', 'Adjustment'),
    cod_credit:      t('merchant.wallet.type_cod_credit', 'COD Credit'),
    cod_debit:       t('merchant.wallet.type_cod_debit', 'COD Debit'),
    cod_collected:   t('merchant.wallet.type_cod_collected', 'COD Collected'),  // cash collected from your customer
    cod_settled:     t('merchant.wallet.type_cod_settled', 'COD Settled'),
    withdrawal:      t('merchant.wallet.type_withdrawal', 'Withdrawal'),
    hold:            t('merchant.wallet.type_hold', 'Hold'),
    release:         t('merchant.wallet.type_release', 'Release'),
    prepaid_settled: t('merchant.wallet.type_prepaid_settled', 'Prepaid Settled'),
  };

  const filteredTxns = (wallet?.transactions || []).filter(tx => {
    const d = new Date(tx.created_at);
    if (dateFrom && d < new Date(dateFrom)) return false;
    if (dateTo   && d > new Date(dateTo + 'T23:59:59')) return false;
    return true;
  });

  const exportCSV = () => {
    if (!filteredTxns.length) return;
    const rows = [
      [t('common.date', 'Date'), t('common.type', 'Type'), t('common.description', 'Description'), t('common.amount', 'Amount'), t('merchant.wallet.currency', 'Currency')],
      ...filteredTxns.map(tx => [
        new Date(tx.created_at).toLocaleDateString(dateLocale),
        tx.type,
        tx.description || '',
        (['credit', 'cod_collected'].includes(tx.type) ? '+' : '-') + fmt(tx.amount),
        cur,
      ]),
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    // BOM so Excel reads the file as UTF-8 (translated headers, Arabic dates)
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = `wallet-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return (
    <div className="cp-page">
      <StatCardSkeleton count={4} />
      <TableSkeleton rows={4} cols={4} />
      <Toast toasts={toasts} />
    </div>
  );

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title"><Wallet width={24} height={24} /> {t('merchant.wallet.title', 'Wallet & COD')}</h1>
        <button className="cp-btn cp-btn-outline" onClick={fetchData}>
          <Refresh width={16} height={16} /> {t('merchant.common.refresh', 'Refresh')}
        </button>
      </div>

      {/* Balance Cards */}
      <div className="cp-kpi-grid">
        <div className="cp-kpi-card cp-kpi-green">
          <div className="cp-kpi-icon"><ArrowDown width={22} height={22} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-label">{t('merchant.wallet.totalCollected', 'Total COD Collected')}</span>
            <span className="cp-kpi-value" style={{ fontSize: 24 }}>{cur} {fmt(codData?.collected)}</span>
          </div>
        </div>

        <div className="cp-kpi-card cp-kpi-blue">
          <div className="cp-kpi-icon"><ArrowUp width={22} height={22} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-label">{t('merchant.wallet.cod_with_courier', 'COD Received by Courier')}</span>
            <span className="cp-kpi-value" style={{ fontSize: 24 }}>{cur} {fmt(wallet?.cod_balance?.cod_with_courier)}</span>
          </div>
        </div>

        <div className="cp-kpi-card cp-kpi-purple">
          <div className="cp-kpi-icon"><DollarCircle width={22} height={22} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-label">{t('merchant.wallet.cod_awaiting_delivery', 'COD Awaiting Delivery')}</span>
            <span className="cp-kpi-value" style={{ fontSize: 24 }}>{cur} {fmt(codData?.outstanding)}</span>
          </div>
        </div>
      </div>

      {/* Payouts: what the courier owes the merchant (COD handed in, less the delivery fees settled from it) */}
      {wallet?.statement && (
        <div className="cp-card" style={{ marginTop: 8 }}>
          <h3 className="cp-card-title"><DollarCircle width={16} height={16} /> {t('merchant.wallet.payouts_title', 'Your payouts')}</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 12 }}>
            {[
              { key: 'due', label: t('merchant.wallet.due_to_you', 'Due to you'), value: wallet.statement.due_to_you, color: '#15803d', big: true },
              { key: 'fees', label: t('merchant.wallet.fees_to_deduct', 'Delivery fees to deduct'), value: wallet.statement.fees_to_deduct, color: '#c2410c', minus: true },
              // Refunds the courier paid your returning customers, taken back from your payout
              ...(Number(wallet.statement.refunds_due) > 0 ? [{ key: 'refunds', label: t('merchant.wallet.refunds_to_deduct', 'Customer refunds to deduct'), value: wallet.statement.refunds_due, color: '#b91c1c', minus: true }] : []),
              { key: 'paid', label: t('merchant.wallet.paid_to_you', 'Paid to you so far'), value: wallet.statement.paid_total, color: '#1e293b' },
              { key: 'drivers', label: t('merchant.wallet.with_drivers', 'Collected, still with drivers'), value: wallet.statement.cod_with_drivers, color: '#d97706' },
            ].map(f => (
              <div key={f.key} style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '12px 14px' }}>
                <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>{f.label}</div>
                <div style={{ fontSize: f.big ? 22 : 18, fontWeight: 800, color: f.color, marginTop: 4 }}>
                  {f.minus && Number(f.value) > 0 ? '− ' : ''}{cur} {fmt(f.value)}
                </div>
              </div>
            ))}
          </div>
          <p style={{ fontSize: 13, color: '#64748b', margin: '0 0 6px', lineHeight: 1.5 }}>
            {t('merchant.wallet.payouts_explainer', 'When your courier pays you, your open delivery fee invoices are settled from the cash collected first, and you receive the rest.')}
          </p>
          {Number(wallet.statement.fees_outstanding) > 0 && (
            <p style={{ fontSize: 13, color: '#b45309', margin: '0 0 6px', fontWeight: 600 }}>
              {t('merchant.wallet.fees_outstanding', 'Delivery fees of {{amount}} are more than the cash collected and stay open in your Invoices.', { amount: `${cur} ${fmt(wallet.statement.fees_outstanding)}` })}
            </p>
          )}
          {wallet.payouts?.length > 0 && (
            <div className="cp-table-wrap" style={{ marginTop: 10 }}>
              <table className="cp-table">
                <thead>
                  <tr>
                    <th>{t('common.date', 'Date')}</th>
                    <th>{t('merchant.wallet.payout_cod', 'Cash collected')}</th>
                    <th>{t('merchant.wallet.payout_fees', 'Delivery fees')}</th>
                    <th style={{ textAlign: 'end' }}>{t('merchant.wallet.payout_paid', 'Paid to you')}</th>
                  </tr>
                </thead>
                <tbody>
                  {wallet.payouts.map(p => (
                    <tr key={p.id}>
                      <td>
                        <div className="cp-cell-stack">
                          <span className="cp-cell-main">{(parseServerDate(p.created_at) || new Date()).toLocaleDateString(dateLocale)}</span>
                          {p.reference && <span className="cp-cell-sub">{p.reference}</span>}
                        </div>
                      </td>
                      {/* A part payment (Nov 22 2026): part of what you are owed, paid ahead; the next payout takes it off */}
                      {p.part ? (
                        <td colSpan={2}><span className="cp-cell-main">{t('merchant.wallet.payout_part', 'Part payment, paid ahead of the rest')}</span></td>
                      ) : (<>
                      <td>{cur} {fmt(p.cod_total)} <span className="cp-cell-sub">· {t('merchant.wallet.n_orders', '{{count}} orders', { count: p.order_count || 0 })}</span></td>
                      <td style={{ color: '#c2410c' }}>
                        {Number(p.fees_applied) > 0 ? `− ${cur} ${fmt(p.fees_applied)}` : '—'}
                        {Number(p.refunds_applied) > 0 && (
                          <div className="cp-cell-sub" style={{ color: '#b91c1c' }}>{t('merchant.wallet.payout_refunds', 'Customer refunds − {{amount}}', { amount: `${cur} ${fmt(p.refunds_applied)}` })}</div>
                        )}
                        {Number(p.part_paid_applied) > 0 && (
                          <div className="cp-cell-sub">{t('merchant.wallet.payout_part_taken', 'Paid ahead before − {{amount}}', { amount: `${cur} ${fmt(p.part_paid_applied)}` })}</div>
                        )}
                      </td>
                      </>)}
                      <td style={{ textAlign: 'end', fontWeight: 700, color: '#15803d' }}>{cur} {fmt(p.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Transactions */}
      <div className="cp-card" style={{ marginTop: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
          <h3 className="cp-card-title" style={{ margin: 0 }}>
            <Calendar width={16} height={16} /> {t('merchant.wallet.transactions', 'Transactions')}
            {filteredTxns.length !== (wallet?.transactions?.length || 0) && (
              <span className="cp-badge cp-badge-muted" style={{ marginLeft: 8 }}>
                {t('merchant.wallet.filtered_count', '{{shown}} of {{total}}', { shown: filteredTxns.length, total: wallet?.transactions?.length })}
              </span>
            )}
          </h3>
          <div className="cp-wallet-toolbar" style={{ margin: 0 }}>
            <FilterList width={14} height={14} style={{ color: '#94a3b8' }} />
            <input
              type="date"
              className="cp-date-input"
              value={dateFrom}
              onChange={e => setDateFrom(e.target.value)}
              placeholder={t('merchant.wallet.date_from', 'From')}
            />
            <input
              type="date"
              className="cp-date-input"
              value={dateTo}
              onChange={e => setDateTo(e.target.value)}
              placeholder={t('merchant.wallet.date_to', 'To')}
            />
            {(dateFrom || dateTo) && (
              <button
                className="cp-btn cp-btn-sm cp-btn-outline"
                onClick={() => { setDateFrom(''); setDateTo(''); }}
              >
                {t('common.clear', 'Clear')}
              </button>
            )}
            <button
              className="cp-btn cp-btn-sm cp-btn-outline"
              onClick={exportCSV}
              disabled={!filteredTxns.length}
              title={t('merchant.wallet.export_csv_title', 'Export to CSV')}
            >
              <Download width={14} height={14} /> {t('common.export_csv', 'Export CSV')}
            </button>
          </div>
        </div>

        {filteredTxns.length === 0 ? (
          <div className="cp-empty">
            <Wallet width={40} height={40} />
            <p>{wallet?.transactions?.length
              ? t('merchant.wallet.no_transactions_in_range', 'No transactions in this date range')
              : t('merchant.wallet.no_transactions', 'No transactions yet')}</p>
          </div>
        ) : (
          <div className="cp-table-wrap">
            <table className="cp-table">
              <thead>
                <tr>
                  <th>{t('common.date', 'Date')}</th>
                  <th>{t('common.type', 'Type')}</th>
                  <th>{t('common.description', 'Description')}</th>
                  <th style={{ textAlign: 'right' }}>{t('common.amount', 'Amount')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredTxns.map(tx => (
                  <tr key={tx.id}>
                    <td>
                      <div className="cp-cell-stack">
                        <span className="cp-cell-main">{(parseServerDate(tx.created_at) || new Date()).toLocaleDateString(dateLocale)}</span>
                        <span className="cp-cell-sub">{(parseServerDate(tx.created_at) || new Date()).toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </td>
                    <td>
                      <span className={`cp-badge ${isCreditTx(tx) ? 'cp-badge-success' : 'cp-badge-error'}`}>
                        {txTypeLabels[tx.type] || String(tx.type || '').replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="cp-cell-sub">{tx.description || '—'}</td>
                    <td style={{ textAlign: 'end', fontWeight: 700, color: isCreditTx(tx) ? '#22c55e' : '#ef4444', fontSize: 14 }}>
                      {isCreditTx(tx) ? '+' : '−'} {cur} {fmt(Math.abs(Number(tx.amount) || 0))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* COD Orders Breakdown */}
      {codData?.recent_orders?.length > 0 && (
        <div className="cp-card" style={{ marginTop: 20 }}>
          <h3 className="cp-card-title"><DollarCircle width={16} height={16} /> {t('merchant.wallet.codOrders', 'COD Orders')}</h3>
          <div className="cp-table-wrap">
            <table className="cp-table">
              <thead>
                <tr>
                  <th>{t('merchant.orders.orderNumber', 'Order #')}</th>
                  <th>{t('merchant.orders.recipient', 'Recipient')}</th>
                  <th style={{ textAlign: 'right' }}>{t('merchant.wallet.cod_amount', 'COD Amount')}</th>
                  <th>{t('merchant.orders.status', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {codData.recent_orders.map(o => (
                  <tr key={o.id}>
                    <td><span className="cp-order-num">{o.order_number}</span></td>
                    <td>{o.recipient_name}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>{cur} {fmt(o.cod_amount)}</td>
                    <td>
                      <span className={`cp-status-badge status-${o.status?.replace(/_/g, '-')}`}>
                        {o.status && t(`statuses.${o.status}`, o.status.replace(/_/g, ' '))}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Toast toasts={toasts} />
    </div>
  );
}
