/* ══════════════════════════════════════════════════════════════
 * ClientAnalytics.jsx — Merchant Analytics & Reports
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useContext } from 'react';
import Chart from 'react-apexcharts';
import { StatsUpSquare, CheckCircle, WarningTriangle, Refresh, Package, DollarCircle } from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import api from '../../lib/api';
import { StatCardSkeleton } from '../../components/Loader';
import './ClientPages.css';

const STATUS_PALETTE = {
  delivered:  '#10b981',
  in_transit: '#0ea5e9',
  pending:    '#f59e0b',
  failed:     '#ef4444',
  returned:   '#f97316',
  assigned:   '#8b5cf6',
  picked_up:  '#6366f1',
  cancelled:  '#94a3b8',
};

export default function ClientAnalytics() {
  const { tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const [stats, setStats]   = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [sRes, oRes] = await Promise.all([
        api.get('/client-portal/stats'),
        api.get('/client-portal/orders?limit=200&page=1'),
      ]);
      if (sRes.success) setStats(sRes.data);
      if (oRes.success) setOrders(oRes.data || []);
    } catch { /* ignore */ }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  if (loading) return <div className="cp-page"><StatCardSkeleton count={4} /></div>;

  const s = stats || {};
  const fmt = (n) => parseFloat(n || 0).toFixed(2);

  // Derived metrics
  const total = s.total_orders || 0;
  const successRate = total > 0
    ? Math.round(((s.delivered || 0) / total) * 100)
    : 0;
  const failRate = total > 0
    ? Math.round(((s.failed || 0) / total) * 100)
    : 0;

  // Donut: orders by status
  const statusKeys = ['delivered','in_transit','pending','assigned','picked_up','failed','returned','cancelled'];
  const donutSeries = statusKeys.map(k => s[k] || 0);
  const donutLabels = statusKeys.map(k => k.replace(/_/g, ' '));
  const donutColors = statusKeys.map(k => STATUS_PALETTE[k]);

  // Bar chart: orders by day (last 14 days from fetched orders)
  const dayMap = {};
  const today = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    dayMap[d.toLocaleDateString('en-CA')] = 0; // YYYY-MM-DD format
  }
  orders.forEach(o => {
    const day = new Date(o.created_at).toLocaleDateString('en-CA');
    if (day in dayMap) dayMap[day]++;
  });
  const barCategories = Object.keys(dayMap).map(d =>
    new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  );
  const barSeries = Object.values(dayMap);

  const donutOptions = {
    chart: { type: 'donut', background: 'transparent', fontFamily: 'Inter, sans-serif' },
    labels: donutLabels,
    colors: donutColors,
    legend: { position: 'bottom', fontSize: '12px' },
    dataLabels: { enabled: false },
    plotOptions: { pie: { donut: { size: '65%' } } },
    tooltip: { y: { formatter: (v) => `${v} orders` } },
  };

  const barOptions = {
    chart: { type: 'bar', background: 'transparent', fontFamily: 'Inter, sans-serif', toolbar: { show: false } },
    colors: ['#f97316'],
    xaxis: { categories: barCategories, labels: { style: { fontSize: '11px', colors: '#94a3b8' } } },
    yaxis: { labels: { style: { colors: '#94a3b8' } } },
    grid: { borderColor: '#f4f6fa', strokeDashArray: 4 },
    plotOptions: { bar: { borderRadius: 6, columnWidth: '55%' } },
    dataLabels: { enabled: false },
    tooltip: { y: { formatter: (v) => `${v} orders` } },
  };

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title"><StatsUpSquare width={24} height={24} /> Analytics</h1>
        <button className="cp-btn cp-btn-outline" onClick={load}>
          <Refresh width={16} height={16} /> Refresh
        </button>
      </div>

      {/* KPI Cards */}
      <div className="cp-kpi-grid">
        <div className="cp-kpi-card cp-kpi-blue">
          <div className="cp-kpi-icon"><Package width={24} height={24} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{total}</span>
            <span className="cp-kpi-label">Total Orders</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-green">
          <div className="cp-kpi-icon"><CheckCircle width={24} height={24} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{successRate}%</span>
            <span className="cp-kpi-label">Delivery Success Rate</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-red">
          <div className="cp-kpi-icon"><WarningTriangle width={24} height={24} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{failRate}%</span>
            <span className="cp-kpi-label">Failure Rate</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-amber">
          <div className="cp-kpi-icon"><DollarCircle width={24} height={24} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value" style={{ fontSize: 20 }}>{cur} {fmt(s.total_cod)}</span>
            <span className="cp-kpi-label">Total COD Collected</span>
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="cp-charts-grid">
        <div className="cp-chart-card">
          <p className="cp-chart-title">Orders Last 14 Days</p>
          <p className="cp-chart-sub">Daily order volume from your recent history</p>
          <Chart
            type="bar"
            series={[{ name: 'Orders', data: barSeries }]}
            options={barOptions}
            height={260}
          />
        </div>

        <div className="cp-chart-card">
          <p className="cp-chart-title">Orders by Status</p>
          <p className="cp-chart-sub">Breakdown of all-time order statuses</p>
          {donutSeries.every(v => v === 0) ? (
            <div className="cp-empty" style={{ padding: '40px 0' }}>
              <Package width={36} height={36} />
              <p>No orders to display</p>
            </div>
          ) : (
            <Chart
              type="donut"
              series={donutSeries}
              options={donutOptions}
              height={260}
            />
          )}
        </div>
      </div>

      {/* Status Breakdown Table */}
      <div className="cp-card">
        <h3 className="cp-card-title">Status Breakdown</h3>
        <ul className="cp-metric-list">
          {statusKeys.filter(k => (s[k] || 0) > 0).map(k => {
            const count = s[k] || 0;
            const pct   = total > 0 ? Math.round((count / total) * 100) : 0;
            return (
              <li key={k} className="cp-metric-item">
                <span className="cp-metric-label">
                  <span className="cp-metric-dot" style={{ background: STATUS_PALETTE[k] }} />
                  {k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 80, height: 6, background: '#e2e8f0', borderRadius: 4, overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: STATUS_PALETTE[k], borderRadius: 4 }} />
                  </div>
                  <span className="cp-metric-value">{count} <span style={{ fontWeight: 400, fontSize: 12, color: '#94a3b8' }}>({pct}%)</span></span>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Financial Summary */}
      <div className="cp-kpi-grid-3" style={{ marginTop: 20 }}>
        <div className="cp-stat-item" style={{ background: '#fff', border: '1px solid #eef2f7', borderRadius: 16, padding: 22 }}>
          <span className="cp-stat-lbl">Total Delivery Fees</span>
          <span className="cp-stat-num cp-stat-currency" style={{ marginTop: 8 }}>{cur} {fmt(s.total_delivery_fees)}</span>
        </div>
        <div className="cp-stat-item" style={{ background: '#fff', border: '1px solid #eef2f7', borderRadius: 16, padding: 22 }}>
          <span className="cp-stat-lbl">Spend This Month</span>
          <span className="cp-stat-num cp-stat-currency" style={{ marginTop: 8 }}>{cur} {fmt(s.spend_this_month)}</span>
        </div>
        <div className="cp-stat-item" style={{ background: '#fff', border: '1px solid #eef2f7', borderRadius: 16, padding: 22 }}>
          <span className="cp-stat-lbl">Orders This Month</span>
          <span className="cp-stat-num" style={{ marginTop: 8 }}>{s.orders_this_month || 0}</span>
        </div>
      </div>
    </div>
  );
}
