import { useState, useEffect, useCallback, useContext, useRef } from 'react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import { TableSkeleton } from '../components/Loader';
import Toast, { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { canMarkPaidToShipper, markPaidToShipper } from '../components/orders/paidToShipper';
import CityFilter from '../components/CityFilter';
import './Wallet.css';
import { useTranslation } from 'react-i18next';
import { isRtlLang } from '../lib/rtl';
import { fmtServerDay, fmtServerDateTime } from '../lib/dates';
import {
  CardWallet, HandCash, Coins, GraphUp, GraphDown,
  ReceiveDollars, WarningTriangle, CheckCircle, InfoCircle,
  Box3dCenter as Package
} from 'iconoir-react';

/* ── Type → badge map ─────────────────────────────────── */
const TX_BADGE = {
  topup:            { bg: '#dcfce7', color: '#16a34a', label: 'wallet.type_topup' },
  credit:           { bg: '#dcfce7', color: '#16a34a', label: 'wallet.type_credit' },
  debit:            { bg: '#fee2e2', color: '#dc2626', label: 'wallet.type_debit' },
  cod_collected:    { bg: '#dbeafe', color: '#1d4ed8', label: 'wallet.type_cod_collected' },
  cod_settled:      { bg: '#fef3c7', color: '#d97706', label: 'wallet.type_cod_settled' },
  charge:           { bg: '#fee2e2', color: '#dc2626', label: 'wallet.type_charge' },
  withdrawal:       { bg: '#fef3c7', color: '#d97706', label: 'wallet.type_withdrawal' },
  hold:             { bg: '#f3e8ff', color: '#7c3aed', label: 'wallet.type_hold' },
  release:          { bg: '#e0f2fe', color: '#0284c7', label: 'wallet.type_release' },
  prepaid_settled:  { bg: '#fef3c7', color: '#d97706', label: 'wallet.type_prepaid_settled' },
  cod_unsettled:    { bg: '#fee2e2', color: '#dc2626', label: 'wallet.type_cod_unsettled' },
  merchant_payout:  { bg: '#ede9fe', color: '#6d28d9', label: 'wallet.type_merchant_payout' },
  sender_payback:   { bg: '#ede9fe', color: '#6d28d9', label: 'wallet.type_sender_payback' },
  customer_refund:  { bg: '#fee2e2', color: '#b91c1c', label: 'wallet.type_customer_refund' },
  driver_settlement_in:  { bg: '#dcfce7', color: '#15803d', label: 'wallet.type_driver_settlement_in' },
  driver_settlement_out: { bg: '#fee2e2', color: '#b91c1c', label: 'wallet.type_driver_settlement_out' },
  driver_advance:        { bg: '#ffedd5', color: '#c2410c', label: 'wallet.type_driver_advance' },
  driver_advance_void:   { bg: '#e0f2fe', color: '#0284c7', label: 'wallet.type_driver_advance_void' },
  merchant_payout_void:  { bg: '#e0f2fe', color: '#0284c7', label: 'wallet.type_merchant_payout_void' }, // a payout undone (Nov 22 2026)
  cod_collected_void:    { bg: '#f1f5f9', color: '#64748b', label: 'wallet.type_cod_collected_void' }, // cash taken off by an edit after delivery (Nov 22 2026)
};
/* Credits / debits of the available balance; cod_collected adds to COD pending, not the balance */
const CREDIT_TYPES = ['topup','credit','cod_settled','release','prepaid_settled','driver_settlement_in','driver_advance_void','merchant_payout_void'];
const PENDING_TYPES = ['cod_collected'];

/* "Transactions ({{count}})" without the count: the badge next to the label shows it */
const withoutCount = (label) => String(label).replace(/\s*[(（]\s*[)）]\s*$/u, '').trim();

const PER_PAGE = 20;

export default function Wallet() {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const { tenant, user } = useContext(AuthContext);
  const { confirm, confirmDialog } = useConfirm();
  const cur = tenant?.currency || 'AED';

  const fmtAED = (v) => `${cur} ${parseFloat(v || 0).toFixed(2)}`;

  /* ── State ─────────────────────────────────────────── */
  const [transactions, setTransactions] = useState([]);
  const [codOrders,    setCodOrders]    = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [activeTab,    setActiveTab]    = useState('transactions');
  // The city filter on the COD tabs (Nov 16 2026): GET /wallet/cod-orders?city=
  const [city, setCity] = useState('');
  const cityRef = useRef('');
  cityRef.current = city;
  const codPath = () => (cityRef.current ? `/wallet/cod-orders?city=${encodeURIComponent(cityRef.current)}` : '/wallet/cod-orders');
  const [showTopup,    setShowTopup]    = useState(false);
  const [showSettle,   setShowSettle]   = useState(false);
  const [topupForm,    setTopupForm]    = useState({ amount: '', reference: '', description: '' });
  const [settleForm,   setSettleForm]   = useState({ driver_id: '', order_ids: [], reference: '', note: '' });
  const [holders,      setHolders]      = useState(null); // drivers holding COD cash (null = loading)
  const [modalError,   setModalError]   = useState(''); // shown inside the open dialog: the page's message sat behind it
  const [collectOrder, setCollectOrder] = useState(null);
  const [collectAmt,   setCollectAmt]   = useState('');
  const [saving,       setSaving]       = useState(false);
  const [page,         setPage]         = useState(1);
  /* ── Messages: a toast that stays on screen. The message used to sit at the top of the page, so
     after settling further down nothing seemed to happen. ── */
  const { toasts, showToast } = useToast(5000);
  const showFlash = (type, msg) => showToast(msg, type === 'error' ? 'error' : 'success');

  /* ── Data fetching ─────────────────────────────────── */
  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      // GET /wallet only fed the number cards, which moved to Pulse (docs/pulse-2026-11)
      const [tRes, cRes] = await Promise.all([
        api.get('/wallet/transactions'),
        api.get(codPath()),
      ]);
      if (tRes.success) setTransactions(tRes.data || []);
      if (cRes.success) setCodOrders(cRes.data || []);
      if (!tRes.success && !cRes.success) showFlash('error', t('wallet.load_failed', 'Couldn’t load wallet data. Please refresh and try again.'));
    } catch (e) {
      showFlash('error', t('wallet.load_failed', 'Couldn’t load wallet data. Please refresh and try again.'));
    }
    setLoading(false);
  }, [t]);

  useEffect(() => { fetchAll(); }, [fetchAll]);
  // A new city loads the COD lists again, without the page skeleton
  const firstCity = useRef(true);
  useEffect(() => {
    if (firstCity.current) { firstCity.current = false; return; }
    api.get(codPath()).then(r => { if (r?.success) setCodOrders(r.data || []); }).catch(() => {});
  }, [city]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Actions ───────────────────────────────────────── */
  const handleTopup = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      setModalError('');
      const res = await api.post('/wallet/topup', topupForm);
      if (res.success) {
        setShowTopup(false);
        setTopupForm({ amount: '', reference: '', description: '' });
        showFlash('success', t('wallet.topup_success'));
        fetchAll();
      } else {
        setModalError(res.message || t('wallet.topup_failed'));
      }
    } catch { setModalError(t('wallet.topup_failed')); }
    setSaving(false);
  };

  /* Settle COD = a driver handed in cash: pick the driver and the orders it covers. It used to take a
     typed amount, which moved money in the wallet without settling any order (Reports and COD
     Reconciliation kept showing the cash with the driver) and failed silently above COD pending. */
  const holderOf = (driverId) => (holders || []).find(h => String(h.driver_id) === String(driverId)) || null;
  const pickDriver = (driverId) => {
    const h = holderOf(driverId);
    setSettleForm(f => ({ ...f, driver_id: driverId, order_ids: h ? h.orders.map(o => o.id) : [] }));
  };
  const openSettle = async () => {
    setModalError('');
    setHolders(null);
    setSettleForm({ driver_id: '', order_ids: [], reference: '', note: '' });
    setShowSettle(true);
    try {
      const res = await api.get('/wallet/cod-holders');
      const list = res.success ? (res.data || []) : [];
      setHolders(list);
      if (!res.success) setModalError(res.message || t('wallet.settle_load_failed', 'Couldn’t load the cash drivers hold. Close this and try again.'));
      if (list.length === 1) setSettleForm(f => ({ ...f, driver_id: String(list[0].driver_id), order_ids: list[0].orders.map(o => o.id) }));
    } catch {
      setHolders([]);
      setModalError(t('wallet.settle_load_failed', 'Couldn’t load the cash drivers hold. Close this and try again.'));
    }
  };
  const settleHolder = holderOf(settleForm.driver_id);
  const settleOrders = settleHolder ? settleHolder.orders.filter(o => settleForm.order_ids.includes(o.id)) : [];
  const settleTotal = Math.round(settleOrders.reduce((sum, o) => sum + Number(o.amount || 0), 0) * 100) / 100;
  const SETTLE_ERRORS = {
    DRIVER_REQUIRED: () => t('wallet.settle_pick_driver', 'Choose the driver who handed in the cash.'),
    NOTHING_TO_SETTLE: () => t('wallet.settle_nothing', 'These orders are already settled. Reload the page to see the latest.'),
  };

  const handleSettle = async (e) => {
    e.preventDefault();
    if (!settleHolder) { setModalError(SETTLE_ERRORS.DRIVER_REQUIRED()); return; }
    if (!settleOrders.length) { setModalError(t('wallet.settle_pick_orders', 'Choose at least one order.')); return; }
    setSaving(true);
    setModalError('');
    try {
      const res = await api.post('/wallet/settle-cod', {
        driver_id: settleHolder.driver_id, order_ids: settleOrders.map(o => o.id),
        reference: settleForm.reference, note: settleForm.note,
      });
      if (res.success) {
        setShowSettle(false);
        showFlash('success', t('wallet.settle_done', { amount: fmtAED(res.data?.amount ?? settleTotal), count: res.data?.order_count ?? settleOrders.length, defaultValue: '{{amount}} settled for {{count}} orders' }));
        fetchAll();
      } else {
        setModalError(SETTLE_ERRORS[res.code]?.() || res.message || t('wallet.settle_failed'));
      }
    } catch { setModalError(t('wallet.settle_failed')); }
    setSaving(false);
  };

  const handleCollectCOD = async () => {
    if (!collectOrder || !collectAmt) return;
    setSaving(true);
    try {
      const res = await api.post('/wallet/collect-cod', {
        order_id: collectOrder.id,
        amount: collectAmt,
        note: t('wallet.cod_collected_note', { order_number: collectOrder.order_number }),
      });
      if (res.success) {
        setCollectOrder(null);
        setCollectAmt('');
        showFlash('success', t('wallet.collect_success'));
        fetchAll();
      } else {
        setModalError(res.message || t('wallet.collect_failed'));
      }
    } catch { setModalError(t('wallet.collect_failed')); }
    setSaving(false);
  };

  /* ── Derived ───────────────────────────────────────── */
  const paged      = transactions.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const totalPages = Math.ceil(transactions.length / PER_PAGE);
  // cod_collected is a DECIMAL column: "0.00" is a string, so truthiness put uncollected orders here too
  const pendingCOD   = codOrders.filter(o => !(Number(o.cod_collected) >= 1));
  const collectedCOD = codOrders.filter(o => Number(o.cod_collected) >= 1);

  /* ── Tabs config ───────────────────────────────────── */
  const tabs = [
    { key: 'transactions', label: withoutCount(t('wallet.tab_transactions_count', { count: '' })), badge: transactions.length },
    { key: 'cod-pending',  label: withoutCount(t('wallet.tab_cod_uncollected_count', { count: '' })), badge: pendingCOD.length },
    { key: 'cod-done',     label: withoutCount(t('wallet.tab_cod_collected_count', { count: '' })), badge: collectedCOD.length },
  ];

  /* ══════════════════════════════════════════════════════
     RENDER
     ══════════════════════════════════════════════════════ */
  return (
    <div className="wlt-page">
      {/* ── Hero ──────────────────────────────────────── */}
      <div className="module-hero">
        <div className="module-hero-left">
          <h1 className="module-hero-title">
            <CardWallet width={26} height={26} style={{ verticalAlign: 'middle', marginRight: isRTL ? 0 : 8, marginLeft: isRTL ? 8 : 0 }} />
            {t('wallet.title')}
          </h1>
          <p className="module-hero-sub">{t('wallet.subtitle')}</p>
        </div>
        <div className="module-hero-actions">
          <button className="module-btn module-btn-outline" onClick={openSettle}>
            <HandCash width={16} height={16} /> {t('wallet.settle_cod')}
          </button>
          <button className="module-btn module-btn-primary" onClick={() => { setModalError(''); setShowTopup(true); }}>
            <ReceiveDollars width={16} height={16} /> {t('wallet.top_up_btn')}
          </button>
        </div>
      </div>

      <Toast toasts={toasts} />
      {confirmDialog}

      {loading ? (
        <TableSkeleton rows={5} cols={5} />
      ) : (
        <>
          {/* ── Tabs ──────────────────────────────────── */}
          <div className="wlt-tabs">
            {tabs.map(tab => (
              <button
                key={tab.key}
                className={`wlt-tab ${activeTab === tab.key ? 'active' : ''}`}
                onClick={() => { setActiveTab(tab.key); setPage(1); }}
              >
                {tab.label}
                <span className="wlt-tab-badge">{tab.badge}</span>
              </button>
            ))}
          </div>
          {activeTab !== 'transactions' && <div className="wlt-cityf"><CityFilter value={city} onChange={v => { setCity(v); setPage(1); }} /></div>}

          {/* ── Transactions Tab ──────────────────────── */}
          {activeTab === 'transactions' && (
            <div className="wlt-table-card">
              <div className="wlt-table-wrap">
              <table className="wlt-table">
                <thead>
                  <tr>
                    <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_date')}</th>
                    <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_type')}</th>
                    <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_order')}</th>
                    <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_amount')}</th>
                    <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_balance_after')}</th>
                    <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_reference')}</th>
                    <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_description')}</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr>
                      <td colSpan={7}>
                        <div className="wlt-empty">
                          <div className="wlt-empty-icon"><Coins width={26} height={26} /></div>
                          <div className="wlt-empty-title">{t('wallet.no_transactions')}</div>
                        </div>
                      </td>
                    </tr>
                  ) : paged.map(tx => {
                    const badge = TX_BADGE[tx.type] || { bg: '#f1f5f9', color: '#64748b', label: tx.type };
                    const isCredit = CREDIT_TYPES.includes(tx.type);
                    const isPending = PENDING_TYPES.includes(tx.type);
                    return (
                      <tr key={tx.id}>
                        <td className="wlt-muted" style={{ whiteSpace: 'nowrap' }}>
                          {fmtServerDay(tx.created_at, i18n.language)}
                        </td>
                        <td>
                          <span className="wlt-badge" style={{ background: badge.bg, color: badge.color }}>
                            {t(badge.label)}
                          </span>
                        </td>
                        <td className="wlt-muted">{tx.order_number || '—'}</td>
                        <td className={isCredit ? 'wlt-amount-credit' : isPending ? 'wlt-amount-orange' : 'wlt-amount-debit'}>
                          {isCredit || isPending ? '+' : '-'}{fmtAED(Math.abs(parseFloat(tx.amount) || 0))}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{fmtAED(tx.balance_after)}</td>
                        <td className="wlt-muted">{tx.reference || '—'}</td>
                        <td className="wlt-muted">{tx.description || tx.notes || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>

              {totalPages > 1 && (
                <div className="wlt-pagination">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => (
                    <button
                      key={p}
                      className={`wlt-page-btn ${p === page ? 'active' : ''}`}
                      onClick={() => setPage(p)}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── COD Pending Tab ───────────────────────── */}
          {activeTab === 'cod-pending' && (
            <div className="wlt-table-card">
              {pendingCOD.length === 0 ? (
                <div className="wlt-empty">
                  <div className="wlt-empty-icon"><CheckCircle width={26} height={26} /></div>
                  <div className="wlt-empty-title">{t('wallet.all_cod_collected')}</div>
                </div>
              ) : (
                <div className="wlt-table-wrap">
                <table className="wlt-table">
                  <thead>
                    <tr>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_order')}</th>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_recipient')}</th>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_cod_amount')}</th>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_delivery_fee')}</th>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_driver')}</th>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_date')}</th>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_action')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingCOD.map(o => (
                      <tr key={o.id}>
                        <td className="wlt-bold">{o.order_number}</td>
                        <td>{o.recipient_name}</td>
                        <td className="wlt-amount-orange">{fmtAED(o.cod_amount)}</td>
                        <td>{fmtAED(o.delivery_fee)}</td>
                        <td className="wlt-muted">{o.driver_name || '—'}</td>
                        <td className="wlt-muted" style={{ whiteSpace: 'nowrap' }}>
                          {fmtServerDay(o.created_at, i18n.language)}
                        </td>
                        <td>
                          <div className="wlt-row-actions">
                          <button
                            className="wlt-btn-collect"
                            onClick={() => { setModalError(''); setCollectOrder(o); setCollectAmt(o.cod_amount || ''); }}
                          >
                            {t('wallet.mark_collected_btn')}
                          </button>
                          {/* The customer paid the shipper directly (docs/paid-to-shipper-2026-11-21) */}
                          {canMarkPaidToShipper({ ...o, status: 'delivered', payment_method: 'cod' }, user?.role) && (
                            <button className="wlt-btn-collect is-quiet" onClick={async () => {
                              const r = await markPaidToShipper(o, { confirm, t, money: fmtAED });
                              if (!r) return;
                              if (r.ok) { showFlash('success', t('paidToShipper.done', { fee: fmtAED(r.data.fee_owed), defaultValue: 'Marked paid to the shipper. The fee {{fee}} is on their account.' })); fetchAll(); }
                              else showFlash('error', r.error);
                            }}>{t('paidToShipper.button', 'The customer paid the shipper')}</button>
                          )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </div>
          )}

          {/* ── COD Collected Tab ─────────────────────── */}
          {activeTab === 'cod-done' && (
            <div className="wlt-table-card">
              {collectedCOD.length === 0 ? (
                <div className="wlt-empty">
                  <div className="wlt-empty-icon"><Package width={26} height={26} /></div>
                  <div className="wlt-empty-title">{t('wallet.no_cod_orders')}</div>
                </div>
              ) : (
                <div className="wlt-table-wrap">
                <table className="wlt-table">
                  <thead>
                    <tr>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_order')}</th>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_recipient')}</th>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_collected')}</th>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_collected_at')}</th>
                      <th style={{ textAlign: isRTL ? 'right' : 'left' }}>{t('wallet.col_driver')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {collectedCOD.map(o => (
                      <tr key={o.id}>
                        <td className="wlt-bold">{o.order_number}</td>
                        <td>{o.recipient_name}</td>
                        <td className="wlt-amount-credit">{fmtAED(o.collected_amount ?? o.cod_amount)}</td>
                        <td className="wlt-muted" style={{ whiteSpace: 'nowrap' }}>
                          {fmtServerDateTime(o.cod_collected_at || o.delivered_at, i18n.language) || '—'}
                        </td>
                        <td className="wlt-muted">{o.driver_name || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ══════════════════════════════════════════════════
         MODALS
         ══════════════════════════════════════════════════ */}

      {/* ── Top Up Modal ──────────────────────────────── */}
      {showTopup && (
        <div className="wlt-modal-overlay" onClick={() => setShowTopup(false)}>
          <div className="wlt-modal" onClick={e => e.stopPropagation()}>
            <div className="wlt-modal-header">
              <h3 className="wlt-modal-title">{t('wallet.top_up')}</h3>
              <p className="wlt-modal-sub">{t('wallet.topup_desc')}</p>
            </div>
            <div className="wlt-modal-body">
              <form onSubmit={handleTopup} id="topup-form">
                {modalError && <div className="wlt-modal-error" role="alert">{modalError}</div>}
                <div className="wlt-field">
                  <label className="wlt-field-label">{t('wallet.amount_required', { currency: cur, defaultValue: 'Amount ({{currency}}) *' })}</label>
                  <input
                    className="wlt-field-input"
                    type="number" min="1" step="0.01" required
                    value={topupForm.amount}
                    onChange={e => setTopupForm(p => ({ ...p, amount: e.target.value }))}
                  />
                </div>
                <div className="wlt-field">
                  <label className="wlt-field-label">{t('wallet.reference_label')}</label>
                  <input
                    className="wlt-field-input"
                    type="text"
                    value={topupForm.reference}
                    onChange={e => setTopupForm(p => ({ ...p, reference: e.target.value }))}
                  />
                </div>
                <div className="wlt-field">
                  <label className="wlt-field-label">{t('wallet.description_label')}</label>
                  <input
                    className="wlt-field-input"
                    type="text"
                    value={topupForm.description}
                    onChange={e => setTopupForm(p => ({ ...p, description: e.target.value }))}
                  />
                </div>
              </form>
            </div>
            <div className="wlt-modal-footer">
              <button type="button" className="wlt-btn-cancel" onClick={() => setShowTopup(false)}>
                {t('common.cancel')}
              </button>
              <button type="submit" form="topup-form" className="wlt-btn-primary" disabled={saving}>
                {saving ? t('wallet.processing') : t('wallet.add_funds')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Settle COD Modal: a driver's hand-in ──────── */}
      {showSettle && (
        <div className="wlt-modal-overlay" onClick={() => setShowSettle(false)}>
          <div className="wlt-modal wlt-modal-wide" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="wlt-settle-title">
            <div className="wlt-modal-header">
              <h3 className="wlt-modal-title" id="wlt-settle-title">{t('wallet.settle_cod_balance')}</h3>
              <p className="wlt-modal-sub">
                {t('wallet.settle_intro', 'Record the cash a driver handed in. Their orders are marked settled and the cash moves from COD pending to your balance.')}
              </p>
            </div>
            <div className="wlt-modal-body">
              <form onSubmit={handleSettle} id="settle-form">
                {modalError && <div className="wlt-modal-error" role="alert">{modalError}</div>}
                {holders === null ? (
                  <div className="wlt-settle-empty">{t('common.loading', 'Loading…')}</div>
                ) : !holders.length ? (
                  <div className="wlt-settle-empty">
                    {t('wallet.settle_none', 'No driver is holding COD cash right now.')}
                  </div>
                ) : (
                  <>
                    <div className="wlt-field">
                      <label className="wlt-field-label" htmlFor="wlt-settle-driver">{t('wallet.col_driver')}</label>
                      <select id="wlt-settle-driver" className="wlt-field-input" value={settleForm.driver_id}
                        onChange={e => pickDriver(e.target.value)}>
                        <option value="">{t('wallet.settle_choose_driver', 'Choose a driver')}</option>
                        {holders.map(h => (
                          <option key={h.driver_id} value={String(h.driver_id)}>
                            {t('wallet.settle_holder_option', { name: h.driver_name, amount: fmtAED(h.total), count: h.orders.length, defaultValue: '{{name}} · {{amount}} · {{count}} orders' })}
                          </option>
                        ))}
                      </select>
                    </div>
                    {settleHolder && (
                      <fieldset className="wlt-settle-orders">
                        <legend className="wlt-field-label">{t('wallet.settle_orders_label', 'Orders the cash is for')}</legend>
                        {settleHolder.orders.map(o => {
                          const on = settleForm.order_ids.includes(o.id);
                          return (
                            <label key={o.id} className={`wlt-settle-order${on ? ' on' : ''}`}>
                              <input type="checkbox" checked={on}
                                onChange={() => setSettleForm(f => ({ ...f, order_ids: on ? f.order_ids.filter(id => id !== o.id) : [...f.order_ids, o.id] }))} />
                              <span className="wlt-settle-order-no" dir="ltr">{o.order_number}</span>
                              <span className="wlt-settle-order-who">{o.recipient_name || ''}</span>
                              <span className="wlt-settle-order-amt">{fmtAED(o.amount)}</span>
                            </label>
                          );
                        })}
                        <div className="wlt-settle-total">
                          {t('wallet.settle_total', { amount: fmtAED(settleTotal), count: settleOrders.length, defaultValue: '{{amount}} for {{count}} orders' })}
                        </div>
                      </fieldset>
                    )}
                    <div className="wlt-field">
                      <label className="wlt-field-label" htmlFor="wlt-settle-ref">{t('wallet.reference_label')}</label>
                      <input id="wlt-settle-ref" className="wlt-field-input" type="text" maxLength={100}
                        value={settleForm.reference}
                        onChange={e => setSettleForm(p => ({ ...p, reference: e.target.value }))} />
                    </div>
                    <div className="wlt-field">
                      <label className="wlt-field-label" htmlFor="wlt-settle-note">{t('wallet.note_label')}</label>
                      <input id="wlt-settle-note" className="wlt-field-input" type="text" maxLength={500}
                        value={settleForm.note}
                        onChange={e => setSettleForm(p => ({ ...p, note: e.target.value }))} />
                    </div>
                  </>
                )}
              </form>
            </div>
            <div className="wlt-modal-footer">
              <button type="button" className="wlt-btn-cancel" onClick={() => setShowSettle(false)}>
                {t('common.cancel')}
              </button>
              {!!holders?.length && (
                <button type="submit" form="settle-form" className="wlt-btn-primary" disabled={saving || !settleOrders.length}>
                  {saving ? t('wallet.processing') : t('wallet.settle_btn_amount', { amount: fmtAED(settleTotal), defaultValue: 'Settle {{amount}}' })}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Collect COD Modal ─────────────────────────── */}
      {collectOrder && (
        <div className="wlt-modal-overlay" onClick={() => setCollectOrder(null)}>
          <div className="wlt-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <div className="wlt-modal-header">
              <h3 className="wlt-modal-title">{t('wallet.mark_collected')}</h3>
            </div>
            <div className="wlt-modal-body">
              <div className="wlt-modal-info">
                <div className="wlt-modal-info-icon">
                  <Package width={18} height={18} />
                </div>
                <div className="wlt-modal-info-text">
                  <strong>{collectOrder.order_number}</strong> — {collectOrder.recipient_name}
                </div>
              </div>
              {modalError && <div className="wlt-modal-error" role="alert">{modalError}</div>}
              <div className="wlt-field">
                <label className="wlt-field-label">{t('wallet.amount_collected_required', { currency: cur, defaultValue: 'Amount collected ({{currency}}) *' })}</label>
                <input
                  className="wlt-field-input"
                  type="number" step="0.01" min="0.01"
                  value={collectAmt}
                  onChange={e => setCollectAmt(e.target.value)}
                  style={{ fontSize: 16, fontWeight: 700 }}
                />
              </div>
            </div>
            <div className="wlt-modal-footer">
              <button type="button" className="wlt-btn-cancel" onClick={() => setCollectOrder(null)}>
                {t('common.cancel')}
              </button>
              <button
                className="wlt-btn-blue"
                disabled={saving || !collectAmt}
                onClick={handleCollectCOD}
              >
                {saving ? t('wallet.saving') : t('wallet.confirm_btn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
