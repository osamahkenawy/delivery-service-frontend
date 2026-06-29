/* ══════════════════════════════════════════════════════════════
 * ClientDashboard.jsx — Merchant Dashboard
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useContext } from 'react';
import { Link } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import {
  Package, DeliveryTruck, CheckCircle, Clock, Plus, WarningTriangle,
  ArrowRight, Upload, QrCode, Search, Wallet, DollarCircle, StatsUpSquare,
} from 'iconoir-react';
import api from '../../lib/api';
import { StatCardSkeleton, Skeleton } from '../../components/Loader';
import './ClientPages.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

const STATUS_COLORS = {
  pending: '#f59e0b', confirmed: '#3b82f6', assigned: '#8b5cf6', accepted: '#1565C0',
  picked_up: '#6366f1', in_transit: '#0ea5e9', delivered: '#10b981',
  failed: '#ef4444', returned: '#f97316', cancelled: '#94a3b8',
};

export default function ClientDashboard() {
  const { user, tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const [stats, setStats] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [recentOrders, setRecentOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const token = localStorage.getItem('crm_token');
        const headers = { 'Authorization': `Bearer ${token}` };

        const [statsRes, walletRes, ordersRes] = await Promise.all([
          api.get('/client-portal/stats'),
          fetch(`${API_URL}/client-portal/wallet`, { headers, credentials: 'include' }),
          api.get('/client-portal/orders?limit=6&page=1'),
        ]);

        if (statsRes.success) setStats(statsRes.data);
        else setError('Failed to load dashboard data');

        if (walletRes.ok) {
          const wData = await walletRes.json();
          if (wData.success) setWallet(wData.data);
        }

        if (ordersRes.success) setRecentOrders(ordersRes.data || []);
      } catch {
        setError('Connection error');
      }
      setLoading(false);
    })();
  }, []);

  if (loading) {
    return (
      <div className="cp-page">
        <StatCardSkeleton count={6} />
      </div>
    );
  }

  const s = stats || {};
  const w = wallet || {};
  const codBalance = w.cod_balance || {};
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const fmt = (n) => parseFloat(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="cp-page">
      {error && (
        <div className="ca-alert ca-alert-error" style={{ marginBottom: 16 }}>
          <WarningTriangle width={16} height={16} /> {error}
        </div>
      )}

      {/* Welcome banner */}
      <div className="cp-welcome-banner">
        <div className="cp-welcome-content">
          <p className="cp-welcome-greeting">{greeting},</p>
          <h1 className="cp-welcome-title">{user?.full_name || user?.company_name || 'Merchant'}</h1>
          <p className="cp-welcome-sub">Here's your shipping overview for today</p>
        </div>
        <Link to="/merchant/create-order" className="cp-btn-white">
          <Plus width={18} height={18} /> New Order
        </Link>
      </div>

      {/* KPI Cards — row 1: shipment counts */}
      <div className="cp-kpi-grid" style={{ marginBottom: 16 }}>
        <div className="cp-kpi-card cp-kpi-blue">
          <div className="cp-kpi-icon"><Package width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{s.orders_today ?? 0}</span>
            <span className="cp-kpi-label">Orders Today</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-orange">
          <div className="cp-kpi-icon"><DeliveryTruck width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{s.in_transit ?? 0}</span>
            <span className="cp-kpi-label">In Transit</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-green">
          <div className="cp-kpi-icon"><CheckCircle width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{s.delivered ?? 0}</span>
            <span className="cp-kpi-label">Delivered</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-red">
          <div className="cp-kpi-icon"><WarningTriangle width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{s.failed ?? 0}</span>
            <span className="cp-kpi-label">Failed</span>
          </div>
        </div>
      </div>

      {/* KPI Cards — row 2: financial */}
      <div className="cp-kpi-grid" style={{ marginBottom: 28 }}>
        <div className="cp-kpi-card cp-kpi-amber">
          <div className="cp-kpi-icon"><Wallet width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value" style={{ fontSize: 22 }}>{cur} {fmt(w.wallet_balance)}</span>
            <span className="cp-kpi-label">Wallet Balance</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-purple">
          <div className="cp-kpi-icon"><DollarCircle width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value" style={{ fontSize: 22 }}>{cur} {fmt(codBalance.cod_pending)}</span>
            <span className="cp-kpi-label">Pending COD</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-green">
          <div className="cp-kpi-icon"><CheckCircle width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value" style={{ fontSize: 22 }}>{cur} {fmt(codBalance.cod_settled)}</span>
            <span className="cp-kpi-label">COD Settled</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-blue">
          <div className="cp-kpi-icon"><StatsUpSquare width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{s.orders_this_month ?? 0}</span>
            <span className="cp-kpi-label">This Month</span>
          </div>
        </div>
      </div>

      {/* Stats Row */}
      <div className="cp-stats-row">
        <div className="cp-stat-card">
          <div className="cp-stat-card-header">
            <h3 className="cp-stat-title">Order Summary</h3>
            <Link to="/merchant/orders" className="cp-stat-link">View all <ArrowRight width={14} height={14} /></Link>
          </div>
          <div className="cp-stat-grid">
            {[
              { key: 'total_orders', label: 'Total' },
              { key: 'pending', label: 'Pending' },
              { key: 'assigned', label: 'Assigned' },
              { key: 'picked_up', label: 'Picked Up' },
              { key: 'returned', label: 'Returned' },
              { key: 'cancelled', label: 'Cancelled' },
            ].map(({ key, label }) => (
              <div key={key} className="cp-stat-item">
                <span className="cp-stat-num">{s[key] ?? 0}</span>
                <span className="cp-stat-lbl">{label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="cp-stat-card">
          <div className="cp-stat-card-header">
            <h3 className="cp-stat-title">Financial Overview</h3>
            <Link to="/merchant/wallet" className="cp-stat-link">Wallet <ArrowRight width={14} height={14} /></Link>
          </div>
          <div className="cp-stat-grid">
            <div className="cp-stat-item">
              <span className="cp-stat-num cp-stat-currency">{cur} {fmt(s.total_delivery_fees)}</span>
              <span className="cp-stat-lbl">Total Fees</span>
            </div>
            <div className="cp-stat-item">
              <span className="cp-stat-num cp-stat-currency">{cur} {fmt(s.total_cod)}</span>
              <span className="cp-stat-lbl">Total COD</span>
            </div>
            <div className="cp-stat-item">
              <span className="cp-stat-num cp-stat-currency">{cur} {fmt(s.spend_this_month)}</span>
              <span className="cp-stat-lbl">Spend This Month</span>
            </div>
            <div className="cp-stat-item">
              <span className="cp-stat-num">{s.orders_this_month ?? 0}</span>
              <span className="cp-stat-lbl">Orders This Month</span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="cp-quick-actions">
        <h3 className="cp-section-title">Quick Actions</h3>
        <div className="cp-action-grid">
          <Link to="/merchant/create-order" className="cp-action-card">
            <div className="cp-action-icon-wrap cp-action-orange"><Plus width={24} height={24} /></div>
            <div>
              <span className="cp-action-title">Create Order</span>
              <span className="cp-action-desc">Single shipment</span>
            </div>
          </Link>
          <Link to="/merchant/bulk-import" className="cp-action-card">
            <div className="cp-action-icon-wrap cp-action-blue"><Upload width={24} height={24} /></div>
            <div>
              <span className="cp-action-title">Bulk Import</span>
              <span className="cp-action-desc">Upload CSV file</span>
            </div>
          </Link>
          <Link to="/merchant/barcodes" className="cp-action-card">
            <div className="cp-action-icon-wrap cp-action-purple"><QrCode width={24} height={24} /></div>
            <div>
              <span className="cp-action-title">Barcodes</span>
              <span className="cp-action-desc">Pre-print labels</span>
            </div>
          </Link>
          <Link to="/merchant/tracking" className="cp-action-card">
            <div className="cp-action-icon-wrap cp-action-green"><Search width={24} height={24} /></div>
            <div>
              <span className="cp-action-title">Track Shipment</span>
              <span className="cp-action-desc">Real-time status</span>
            </div>
          </Link>
        </div>
      </div>

      {/* Recent Orders */}
      <div className="cp-recent-orders">
        <div className="cp-recent-header">
          <h3 className="cp-recent-title">Recent Orders</h3>
          <Link to="/merchant/orders" className="cp-stat-link">
            View all <ArrowRight width={14} height={14} />
          </Link>
        </div>
        <div className="cp-table-wrap" style={{ border: 'none', borderRadius: 0 }}>
          <table className="cp-table">
            <thead>
              <tr>
                <th>Order #</th>
                <th>Recipient</th>
                <th>Status</th>
                <th>Type</th>
                <th>COD</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {recentOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="cp-empty-row">
                    No orders yet. <Link to="/merchant/create-order">Create your first order →</Link>
                  </td>
                </tr>
              ) : recentOrders.map(o => (
                <tr
                  key={o.id}
                  className="cp-table-row-click"
                  onClick={() => window.location.href = `/merchant/orders/${o.id}`}
                >
                  <td><span className="cp-order-num">{o.order_number}</span></td>
                  <td>
                    <div className="cp-cell-stack">
                      <span className="cp-cell-main">{o.recipient_name}</span>
                      <span className="cp-cell-sub">{o.recipient_phone}</span>
                    </div>
                  </td>
                  <td>
                    <span
                      className="cp-status-badge"
                      style={{
                        background: (STATUS_COLORS[o.status] || '#94a3b8') + '18',
                        color: STATUS_COLORS[o.status] || '#64748b',
                        borderColor: (STATUS_COLORS[o.status] || '#94a3b8') + '40',
                      }}
                    >
                      {o.status?.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="cp-cell-sub">{o.order_type || '—'}</td>
                  <td>{o.payment_method === 'cod' ? `${cur} ${o.cod_amount}` : '—'}</td>
                  <td className="cp-cell-sub">{new Date(o.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
