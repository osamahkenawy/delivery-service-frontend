/* ══════════════════════════════════════════════════════════════
 * ClientWallet.jsx — Wallet Balance + COD Summary
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useCallback, useContext } from 'react';
import { Wallet, DollarCircle, ArrowDown, ArrowUp, Calendar, Refresh, Download, FilterList } from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import './ClientPages.css';
import { StatCardSkeleton, TableSkeleton } from '../../components/Loader';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function ClientWallet() {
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
    } catch { /* ignore */ }
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const fmt = (n) => parseFloat(n || 0).toFixed(2);

  const filteredTxns = (wallet?.transactions || []).filter(tx => {
    const d = new Date(tx.created_at);
    if (dateFrom && d < new Date(dateFrom)) return false;
    if (dateTo   && d > new Date(dateTo + 'T23:59:59')) return false;
    return true;
  });

  const exportCSV = () => {
    if (!filteredTxns.length) return;
    const rows = [
      ['Date', 'Type', 'Description', 'Amount', 'Currency'],
      ...filteredTxns.map(tx => [
        new Date(tx.created_at).toLocaleDateString(),
        tx.type,
        tx.description || '',
        (tx.type === 'credit' ? '+' : '-') + fmt(tx.amount),
        cur,
      ]),
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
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
    </div>
  );

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title"><Wallet width={24} height={24} /> Wallet & COD</h1>
        <button className="cp-btn cp-btn-outline" onClick={fetchData}>
          <Refresh width={16} height={16} /> Refresh
        </button>
      </div>

      {/* Balance Cards */}
      <div className="cp-kpi-grid">
        <div className="cp-kpi-card cp-kpi-amber">
          <div className="cp-kpi-icon"><Wallet width={22} height={22} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-label">Wallet Balance</span>
            <span className="cp-kpi-value" style={{ fontSize: 24 }}>{cur} {fmt(wallet?.wallet_balance)}</span>
          </div>
        </div>

        <div className="cp-kpi-card cp-kpi-green">
          <div className="cp-kpi-icon"><ArrowDown width={22} height={22} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-label">Total COD Collected</span>
            <span className="cp-kpi-value" style={{ fontSize: 24 }}>{cur} {fmt(codData?.collected)}</span>
          </div>
        </div>

        <div className="cp-kpi-card cp-kpi-blue">
          <div className="cp-kpi-icon"><ArrowUp width={22} height={22} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-label">Total Settled</span>
            <span className="cp-kpi-value" style={{ fontSize: 24 }}>{cur} {fmt(wallet?.cod_balance?.cod_settled)}</span>
          </div>
        </div>

        <div className="cp-kpi-card cp-kpi-purple">
          <div className="cp-kpi-icon"><DollarCircle width={22} height={22} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-label">Pending Settlement</span>
            <span className="cp-kpi-value" style={{ fontSize: 24 }}>{cur} {fmt(codData?.outstanding)}</span>
          </div>
        </div>
      </div>

      {/* Transactions */}
      <div className="cp-card" style={{ marginTop: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
          <h3 className="cp-card-title" style={{ margin: 0 }}>
            <Calendar width={16} height={16} /> Transactions
            {filteredTxns.length !== (wallet?.transactions?.length || 0) && (
              <span className="cp-badge cp-badge-muted" style={{ marginLeft: 8 }}>
                {filteredTxns.length} of {wallet?.transactions?.length}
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
              placeholder="From"
            />
            <input
              type="date"
              className="cp-date-input"
              value={dateTo}
              onChange={e => setDateTo(e.target.value)}
              placeholder="To"
            />
            {(dateFrom || dateTo) && (
              <button
                className="cp-btn cp-btn-sm cp-btn-outline"
                onClick={() => { setDateFrom(''); setDateTo(''); }}
              >
                Clear
              </button>
            )}
            <button
              className="cp-btn cp-btn-sm cp-btn-outline"
              onClick={exportCSV}
              disabled={!filteredTxns.length}
              title="Export to CSV"
            >
              <Download width={14} height={14} /> Export CSV
            </button>
          </div>
        </div>

        {filteredTxns.length === 0 ? (
          <div className="cp-empty">
            <Wallet width={40} height={40} />
            <p>{wallet?.transactions?.length ? 'No transactions in this date range' : 'No transactions yet'}</p>
          </div>
        ) : (
          <div className="cp-table-wrap">
            <table className="cp-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Description</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {filteredTxns.map(tx => (
                  <tr key={tx.id}>
                    <td>
                      <div className="cp-cell-stack">
                        <span className="cp-cell-main">{new Date(tx.created_at).toLocaleDateString()}</span>
                        <span className="cp-cell-sub">{new Date(tx.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </td>
                    <td>
                      <span className={`cp-badge ${tx.type === 'credit' ? 'cp-badge-success' : 'cp-badge-error'}`}>
                        {tx.type}
                      </span>
                    </td>
                    <td className="cp-cell-sub">{tx.description || '—'}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700, color: tx.type === 'credit' ? '#22c55e' : '#ef4444', fontSize: 14 }}>
                      {tx.type === 'credit' ? '+' : '-'} {cur} {fmt(tx.amount)}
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
          <h3 className="cp-card-title"><DollarCircle width={16} height={16} /> COD Orders</h3>
          <div className="cp-table-wrap">
            <table className="cp-table">
              <thead>
                <tr>
                  <th>Order #</th>
                  <th>Recipient</th>
                  <th style={{ textAlign: 'right' }}>COD Amount</th>
                  <th>Status</th>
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
                        {o.status?.replace(/_/g, ' ')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
