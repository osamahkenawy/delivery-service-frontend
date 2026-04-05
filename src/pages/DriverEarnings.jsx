import { useState, useEffect, useCallback } from 'react';
import api from '../lib/api';
import { useTranslation } from 'react-i18next';
import { CheckCircle, WarningTriangle } from 'iconoir-react';

const fmtAED = (v) => `AED ${parseFloat(v || 0).toFixed(2)}`;

export default function DriverEarnings() {
  const { t } = useTranslation();

  const [drivers, setDrivers] = useState([]);
  const [selectedDriver, setSelectedDriver] = useState('');
  const [earnings, setEarnings] = useState([]);
  const [summary, setSummary] = useState([]);
  const [loading, setLoading] = useState(true);
  const [payingId, setPayingId] = useState(null);
  const [bulkPaying, setBulkPaying] = useState(false);
  const [flash, setFlash] = useState(null);
  const [tab, setTab] = useState('summary');

  const showFlash = (type, msg) => { setFlash({ type, msg }); setTimeout(() => setFlash(null), 4000); };

  /* ── Fetch drivers ── */
  useEffect(() => {
    api.get('/drivers').then(r => {
      if (r.success) setDrivers(r.data || []);
    });
  }, []);

  /* ── Fetch earnings data ── */
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, earRes] = await Promise.all([
        api.get('/driver-earnings/summary'),
        api.get('/driver-earnings', { params: { limit: 100, ...(selectedDriver ? { driver_id: selectedDriver } : {}) } }),
      ]);
      if (sumRes.success) setSummary(sumRes.data || []);
      if (earRes.success) setEarnings(earRes.data || []);
    } catch (e) { /* ignore */ }
    setLoading(false);
  }, [selectedDriver]);

  useEffect(() => { fetchData(); }, [fetchData]);

  /* ── Pay single earning ── */
  const handlePay = async (id) => {
    setPayingId(id);
    try {
      const res = await api.patch(`/driver-earnings/${id}`, { status: 'paid' });
      if (res.success) {
        showFlash('success', 'Earning marked as paid');
        fetchData();
      } else {
        showFlash('error', res.message || 'Failed');
      }
    } catch (e) {
      showFlash('error', 'Failed to mark as paid');
    }
    setPayingId(null);
  };

  /* ── Bulk pay all pending for a driver ── */
  const handleBulkPay = async (driverId) => {
    if (!window.confirm(t('driverEarnings.confirmBulkPay', 'Mark all pending earnings as paid for this driver?'))) return;
    setBulkPaying(true);
    try {
      const res = await api.post('/driver-earnings/bulk-pay', { driver_id: driverId });
      if (res.success) {
        showFlash('success', res.message || 'All earnings marked as paid');
        fetchData();
      } else {
        showFlash('error', res.message || 'Failed');
      }
    } catch (e) {
      showFlash('error', 'Failed to bulk pay');
    }
    setBulkPaying(false);
  };

  /* ── Summary table ── */
  const renderSummary = () => (
    <div className="de-table-wrap">
      <table className="de-table">
        <thead>
          <tr>
            <th>{t('driverEarnings.driver', 'Driver')}</th>
            <th style={{ textAlign: 'right' }}>{t('driverEarnings.totalEarned', 'Total Earned')}</th>
            <th style={{ textAlign: 'right' }}>{t('driverEarnings.paid', 'Paid')}</th>
            <th style={{ textAlign: 'right' }}>{t('driverEarnings.pending', 'Pending')}</th>
            <th style={{ textAlign: 'right' }}>{t('driverEarnings.deliveries', 'Deliveries')}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {summary.length === 0 && (
            <tr><td colSpan={6} style={{ textAlign: 'center', padding: 40, color: '#94a3b8' }}>
              {t('driverEarnings.noData', 'No driver earnings recorded yet. Earnings are created when drivers deliver orders.')}
            </td></tr>
          )}
          {summary.map(s => (
            <tr key={s.driver_id}>
              <td>
                <div style={{ fontWeight: 600 }}>{s.driver_name || `Driver #${s.driver_id}`}</div>
              </td>
              <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtAED(s.total_net)}</td>
              <td style={{ textAlign: 'right', color: '#16a34a' }}>{fmtAED(s.total_paid)}</td>
              <td style={{ textAlign: 'right', color: '#d97706', fontWeight: 600 }}>{fmtAED(s.total_pending)}</td>
              <td style={{ textAlign: 'right' }}>{s.total_entries}</td>
              <td style={{ textAlign: 'right' }}>
                {Number(s.total_pending) > 0 && (
                  <button
                    className="de-btn de-btn-pay"
                    disabled={bulkPaying}
                    onClick={() => handleBulkPay(s.driver_id)}
                  >
                    {bulkPaying ? '...' : t('driverEarnings.payAll', 'Pay All')}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  /* ── Detailed transactions ── */
  const renderTransactions = () => (
    <div>
      <div style={{ marginBottom: 12 }}>
        <select
          value={selectedDriver}
          onChange={e => setSelectedDriver(e.target.value)}
          style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 14 }}
        >
          <option value="">{t('driverEarnings.allDrivers', 'All Drivers')}</option>
          {drivers.map(d => (
            <option key={d.id} value={d.id}>{d.full_name || d.name || `Driver #${d.id}`}</option>
          ))}
        </select>
      </div>
      <div className="de-table-wrap">
        <table className="de-table">
          <thead>
            <tr>
              <th>{t('driverEarnings.order', 'Order')}</th>
              <th>{t('driverEarnings.driver', 'Driver')}</th>
              <th style={{ textAlign: 'right' }}>{t('driverEarnings.amount', 'Amount')}</th>
              <th style={{ textAlign: 'right' }}>{t('driverEarnings.bonus', 'Bonus')}</th>
              <th style={{ textAlign: 'right' }}>{t('driverEarnings.net', 'Net')}</th>
              <th>{t('driverEarnings.status', 'Status')}</th>
              <th>{t('driverEarnings.date', 'Date')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {earnings.length === 0 && (
              <tr><td colSpan={8} style={{ textAlign: 'center', padding: 40, color: '#94a3b8' }}>
                {t('driverEarnings.noEarnings', 'No earnings found')}
              </td></tr>
            )}
            {earnings.map(e => (
              <tr key={e.id}>
                <td style={{ fontWeight: 500 }}>{e.order_number || `#${e.order_id || '—'}`}</td>
                <td>{e.driver_name || `Driver #${e.driver_id}`}</td>
                <td style={{ textAlign: 'right' }}>{fmtAED(e.base_amount)}</td>
                <td style={{ textAlign: 'right', color: '#16a34a' }}>{Number(e.bonus) > 0 ? `+${fmtAED(e.bonus)}` : '—'}</td>
                <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtAED(e.net_amount)}</td>
                <td>
                  <span className={`de-badge de-badge-${e.status}`}>
                    {e.status === 'paid' ? '✓ Paid' : e.status === 'cancelled' ? '✗ Cancelled' : '⏳ Pending'}
                  </span>
                </td>
                <td style={{ fontSize: 13, color: '#64748b' }}>
                  {e.created_at ? new Date(e.created_at).toLocaleDateString('en-AE', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                </td>
                <td style={{ textAlign: 'right' }}>
                  {e.status === 'pending' && (
                    <button
                      className="de-btn de-btn-sm"
                      disabled={payingId === e.id}
                      onClick={() => handlePay(e.id)}
                    >
                      {payingId === e.id ? '...' : t('driverEarnings.markPaid', 'Mark Paid')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  const totalPending = summary.reduce((s, d) => s + Number(d.total_pending || 0), 0);
  const totalPaid = summary.reduce((s, d) => s + Number(d.total_paid || 0), 0);
  const totalNet = summary.reduce((s, d) => s + Number(d.total_net || 0), 0);

  return (
    <div className="de-page">
      {flash && (
        <div className={`de-flash de-flash-${flash.type}`}>
          {flash.type === 'success' ? <CheckCircle width={16} /> : <WarningTriangle width={16} />}
          <span>{flash.msg}</span>
        </div>
      )}

      <div className="de-header">
        <h2>{t('driverEarnings.title', 'Driver Earnings')}</h2>
      </div>

      {/* Stat cards */}
      <div className="de-stats">
        <div className="de-stat-card">
          <div className="de-stat-label">{t('driverEarnings.totalEarned', 'Total Earned')}</div>
          <div className="de-stat-value">{fmtAED(totalNet)}</div>
        </div>
        <div className="de-stat-card">
          <div className="de-stat-label" style={{ color: '#d97706' }}>{t('driverEarnings.pendingPayout', 'Pending Payout')}</div>
          <div className="de-stat-value" style={{ color: '#d97706' }}>{fmtAED(totalPending)}</div>
        </div>
        <div className="de-stat-card">
          <div className="de-stat-label" style={{ color: '#16a34a' }}>{t('driverEarnings.totalPaid', 'Total Paid')}</div>
          <div className="de-stat-value" style={{ color: '#16a34a' }}>{fmtAED(totalPaid)}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="de-tabs">
        <button className={`de-tab ${tab === 'summary' ? 'active' : ''}`} onClick={() => setTab('summary')}>
          {t('driverEarnings.summaryTab', 'Per Driver')}
        </button>
        <button className={`de-tab ${tab === 'transactions' ? 'active' : ''}`} onClick={() => setTab('transactions')}>
          {t('driverEarnings.transactionsTab', 'All Transactions')}
        </button>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 60, color: '#94a3b8' }}>Loading...</div>
      ) : tab === 'summary' ? renderSummary() : renderTransactions()}

      <style>{`
        .de-page { padding: 0; }
        .de-header { margin-bottom: 20px; }
        .de-header h2 { font-size: 22px; font-weight: 700; color: #1e293b; margin: 0; }
        .de-flash { display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-radius: 8px; margin-bottom: 16px; font-size: 14px; font-weight: 500; }
        .de-flash-success { background: #dcfce7; color: #16a34a; }
        .de-flash-error { background: #fee2e2; color: #dc2626; }
        .de-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 20px; }
        .de-stat-card { background: #fff; border-radius: 12px; padding: 16px 20px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
        .de-stat-label { font-size: 13px; color: #64748b; margin-bottom: 4px; }
        .de-stat-value { font-size: 22px; font-weight: 700; color: #1e293b; }
        .de-tabs { display: flex; gap: 4px; margin-bottom: 16px; background: #f1f5f9; border-radius: 10px; padding: 4px; }
        .de-tab { flex: 1; padding: 8px 16px; border: none; background: transparent; border-radius: 8px; font-size: 14px; font-weight: 500; color: #64748b; cursor: pointer; transition: all 0.15s; }
        .de-tab.active { background: #fff; color: #1e293b; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
        .de-table-wrap { background: #fff; border-radius: 12px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
        .de-table { width: 100%; border-collapse: collapse; }
        .de-table th { padding: 12px 16px; font-size: 12px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; background: #f8fafc; border-bottom: 1px solid #e2e8f0; text-align: left; }
        .de-table td { padding: 12px 16px; font-size: 14px; color: #334155; border-bottom: 1px solid #f1f5f9; }
        .de-table tbody tr:hover { background: #f8fafc; }
        .de-badge { display: inline-block; padding: 3px 10px; border-radius: 20px; font-size: 12px; font-weight: 600; }
        .de-badge-pending { background: #fef3c7; color: #d97706; }
        .de-badge-paid { background: #dcfce7; color: #16a34a; }
        .de-badge-cancelled { background: #fee2e2; color: #dc2626; }
        .de-btn { padding: 6px 14px; border: none; border-radius: 6px; font-size: 13px; font-weight: 600; cursor: pointer; transition: all 0.15s; }
        .de-btn-pay { background: #1B2A4A; color: #fff; }
        .de-btn-pay:hover { background: #0f172a; }
        .de-btn-pay:disabled { opacity: 0.5; cursor: not-allowed; }
        .de-btn-sm { background: #16a34a; color: #fff; padding: 4px 10px; font-size: 12px; }
        .de-btn-sm:hover { background: #15803d; }
        .de-btn-sm:disabled { opacity: 0.5; cursor: not-allowed; }
        @media (max-width: 768px) { .de-stats { grid-template-columns: 1fr; } }
      `}</style>
    </div>
  );
}
