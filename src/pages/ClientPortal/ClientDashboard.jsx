/* ══════════════════════════════════════════════════════════════
 * ClientDashboard.jsx — Merchant Dashboard
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useContext } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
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
  pending: '#f59e0b', confirmed: '#3b82f6', pickup_assigned: '#a855f7', assigned: '#8b5cf6', accepted: '#1565C0',
  picked_up: '#6366f1', in_transit: '#0ea5e9', delivery_assigned: '#4f46e5', out_for_delivery: '#ea580c', delivered: '#10b981',
  failed: '#ef4444', returned: '#f97316', cancelled: '#94a3b8',
};

export default function ClientDashboard() {
  const { user, tenant } = useContext(AuthContext);
  const { t, i18n } = useTranslation();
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
        else setError(t('merchant.dashboard.load_failed', 'Failed to load dashboard data'));

        if (walletRes.ok) {
          const wData = await walletRes.json();
          if (wData.success) setWallet(wData.data);
        }

        if (ordersRes.success) setRecentOrders(ordersRes.data || []);
      } catch {
        setError(t('merchant.dashboard.connection_error', 'Connection error'));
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
  const greeting = hour < 12
    ? t('dashboard.good_morning', 'Good morning')
    : hour < 18 ? t('dashboard.good_afternoon', 'Good afternoon') : t('dashboard.good_evening', 'Good evening');
  /* UI language, always Latin digits (Arabic/Urdu included). */
  const locale = `${String(i18n.language || 'en').split('-')[0]}-u-nu-latn`;
  const fmt = (n) => parseFloat(n || 0).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
          <h1 className="cp-welcome-title">{user?.full_name || user?.company_name || t('merchant.layout.role', 'Merchant')}</h1>
          <p className="cp-welcome-sub">{t('merchant.dashboard.subtitle', "Here's your delivery overview")}</p>
        </div>
        <Link to="/merchant/create-order" className="cp-btn-white">
          <Plus width={18} height={18} /> {t('merchant.nav.newOrder', 'New Order')}
        </Link>
      </div>

      {/* KPI Cards — row 1: shipment counts */}
      <div className="cp-kpi-grid" style={{ marginBottom: 16 }}>
        <div className="cp-kpi-card cp-kpi-blue">
          <div className="cp-kpi-icon"><Package width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{s.orders_today ?? 0}</span>
            <span className="cp-kpi-label">{t('merchant.dashboard.todayOrders', "Today's Orders")}</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-orange">
          <div className="cp-kpi-icon"><DeliveryTruck width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{(Number(s.in_transit) || 0) + (Number(s.delivery_assigned) || 0) + (Number(s.out_for_delivery) || 0)}</span>
            <span className="cp-kpi-label">{t('merchant.dashboard.inTransit', 'In Transit')}</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-green">
          <div className="cp-kpi-icon"><CheckCircle width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{s.delivered ?? 0}</span>
            <span className="cp-kpi-label">{t('merchant.dashboard.delivered', 'Delivered')}</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-red">
          <div className="cp-kpi-icon"><WarningTriangle width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{s.failed ?? 0}</span>
            <span className="cp-kpi-label">{t('merchant.dashboard.failed', 'Failed')}</span>
          </div>
        </div>
      </div>

      {/* KPI Cards — row 2: financial */}
      <div className="cp-kpi-grid" style={{ marginBottom: 28 }}>
        {/* COD by stage, from this merchant's own orders (the courier's company wallet is not shown) */}
        <div className="cp-kpi-card cp-kpi-amber">
          <div className="cp-kpi-icon"><Wallet width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value" style={{ fontSize: 22 }}>{cur} {fmt(codBalance.total_cod_collected)}</span>
            <span className="cp-kpi-label">{t('merchant.dashboard.codCollected', 'COD Collected')}</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-purple">
          <div className="cp-kpi-icon"><DollarCircle width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value" style={{ fontSize: 22 }}>{cur} {fmt(codBalance.cod_pending)}</span>
            <span className="cp-kpi-label">{t('merchant.dashboard.cod_awaiting_delivery', 'COD Awaiting Delivery')}</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-green">
          <div className="cp-kpi-icon"><CheckCircle width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value" style={{ fontSize: 22 }}>{cur} {fmt(codBalance.cod_with_courier)}</span>
            <span className="cp-kpi-label">{t('merchant.dashboard.cod_received_by_courier', 'COD Received by Courier')}</span>
          </div>
        </div>
        <div className="cp-kpi-card cp-kpi-blue">
          <div className="cp-kpi-icon"><StatsUpSquare width={26} height={26} /></div>
          <div className="cp-kpi-data">
            <span className="cp-kpi-value">{s.orders_this_month ?? 0}</span>
            <span className="cp-kpi-label">{t('common.this_month', 'This Month')}</span>
          </div>
        </div>
      </div>

      {/* Stats Row */}
      <div className="cp-stats-row">
        <div className="cp-stat-card">
          <div className="cp-stat-card-header">
            <h3 className="cp-stat-title">{t('merchant.dashboard.orderSummary', 'Order Summary')}</h3>
            <Link to="/merchant/orders" className="cp-stat-link">{t('dashboard.view_all', 'View all')} <ArrowRight width={14} height={14} /></Link>
          </div>
          <div className="cp-stat-grid">
            {[
              { key: 'total_orders', label: t('common.total', 'Total') },
              { key: 'pending', label: t('statuses.pending', 'Pending') },
              { key: 'assigned', label: t('statuses.assigned', 'Assigned') },
              { key: 'picked_up', label: t('statuses.picked_up', 'Picked Up') },
              { key: 'returned', label: t('statuses.returned', 'Returned') },
              { key: 'cancelled', label: t('statuses.cancelled', 'Cancelled') },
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
            <h3 className="cp-stat-title">{t('merchant.dashboard.financialOverview', 'Financial Overview')}</h3>
            <Link to="/merchant/wallet" className="cp-stat-link">{t('common.wallet', 'Wallet')} <ArrowRight width={14} height={14} /></Link>
          </div>
          <div className="cp-stat-grid">
            <div className="cp-stat-item">
              <span className="cp-stat-num cp-stat-currency">{cur} {fmt(s.total_delivery_fees)}</span>
              <span className="cp-stat-lbl">{t('merchant.dashboard.deliveryFees', 'Delivery Fees')}</span>
            </div>
            <div className="cp-stat-item">
              <span className="cp-stat-num cp-stat-currency">{cur} {fmt(s.total_cod)}</span>
              <span className="cp-stat-lbl">{t('orders.review.total_cod', 'Total COD')}</span>
            </div>
            <div className="cp-stat-item">
              <span className="cp-stat-num cp-stat-currency">{cur} {fmt(s.spend_this_month)}</span>
              <span className="cp-stat-lbl">{t('merchant.dashboard.spend_this_month', 'Spend This Month')}</span>
            </div>
            <div className="cp-stat-item">
              <span className="cp-stat-num">{s.orders_this_month ?? 0}</span>
              <span className="cp-stat-lbl">{t('merchant.dashboard.orders_this_month', 'Orders This Month')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="cp-quick-actions">
        <h3 className="cp-section-title">{t('merchant.dashboard.quickActions', 'Quick Actions')}</h3>
        <div className="cp-action-grid">
          <Link to="/merchant/create-order" className="cp-action-card">
            <div className="cp-action-icon-wrap cp-action-orange"><Plus width={24} height={24} /></div>
            <div>
              <span className="cp-action-title">{t('merchant.orders.createNew', 'Create Order')}</span>
              <span className="cp-action-desc">{t('merchant.dashboard.single_shipment', 'Single shipment')}</span>
            </div>
          </Link>
          <Link to="/merchant/bulk-import" className="cp-action-card">
            <div className="cp-action-icon-wrap cp-action-blue"><Upload width={24} height={24} /></div>
            <div>
              <span className="cp-action-title">{t('merchant.nav.bulkImport', 'Bulk Import')}</span>
              <span className="cp-action-desc">{t('merchant.bulkImport.uploadCsv', 'Upload CSV File')}</span>
            </div>
          </Link>
          <Link to="/merchant/barcodes" className="cp-action-card">
            <div className="cp-action-icon-wrap cp-action-purple"><QrCode width={24} height={24} /></div>
            <div>
              <span className="cp-action-title">{t('merchant.nav.barcodes', 'Barcodes')}</span>
              <span className="cp-action-desc">{t('merchant.dashboard.preprint_labels', 'Pre-print labels')}</span>
            </div>
          </Link>
          <Link to="/merchant/tracking" className="cp-action-card">
            <div className="cp-action-icon-wrap cp-action-green"><Search width={24} height={24} /></div>
            <div>
              <span className="cp-action-title">{t('merchant.tracking.title', 'Track Shipment')}</span>
              <span className="cp-action-desc">{t('merchant.dashboard.realtime_status', 'Real-time status')}</span>
            </div>
          </Link>
        </div>
      </div>

      {/* Recent Orders */}
      <div className="cp-recent-orders">
        <div className="cp-recent-header">
          <h3 className="cp-recent-title">{t('dashboard.recent_orders', 'Recent Orders')}</h3>
          <Link to="/merchant/orders" className="cp-stat-link">
            {t('dashboard.view_all', 'View all')} <ArrowRight width={14} height={14} />
          </Link>
        </div>
        <div className="cp-table-wrap" style={{ border: 'none', borderRadius: 0 }}>
          <table className="cp-table">
            <thead>
              <tr>
                <th>{t('merchant.orders.orderNumber', 'Order #')}</th>
                <th>{t('merchant.orders.recipient', 'Recipient')}</th>
                <th>{t('merchant.orders.status', 'Status')}</th>
                <th>{t('common.type', 'Type')}</th>
                <th>{t('reports.col.cod', 'COD')}</th>
                <th>{t('merchant.orders.date', 'Date')}</th>
              </tr>
            </thead>
            <tbody>
              {recentOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="cp-empty-row">
                    {t('merchant.dashboard.no_orders', 'No orders yet.')} <Link to="/merchant/create-order">{t('merchant.dashboard.create_first_order', 'Create your first order →')}</Link>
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
                      <span className="cp-cell-sub"><bdi dir="ltr">{o.recipient_phone}</bdi></span>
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
                      {o.status && t(`statuses.${o.status}`, o.status.replace(/_/g, ' '))}
                    </span>
                  </td>
                  <td className="cp-cell-sub">{o.order_type ? t(`pricing.types.${o.order_type}`, o.order_type.replace(/_/g, ' ')) : '—'}</td>
                  <td>{o.payment_method === 'cod' ? `${cur} ${o.cod_amount}` : '—'}</td>
                  <td className="cp-cell-sub">{new Date(o.created_at).toLocaleDateString(locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
