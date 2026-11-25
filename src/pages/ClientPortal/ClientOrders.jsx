/* ══════════════════════════════════════════════════════════════
 * ClientOrders.jsx — Merchant Orders List
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useContext } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '../../context/AuthContext';
import { Search, Plus, Download, Eye, Xmark } from 'iconoir-react';
import api from '../../lib/api';
import { downloadPdf } from '../../lib/downloadPdf';
import { Skeleton } from '../../components/Loader';
import Toast, { useToast } from '../../components/Toast';
import { useConfirm } from '../../components/ConfirmDialog';
import './ClientPages.css';

const STATUS_COLORS = {
  pending: '#f59e0b', confirmed: '#3b82f6', pickup_assigned: '#a855f7', assigned: '#8b5cf6', accepted: '#1565C0', picked_up: '#6366f1',
  in_transit: '#0ea5e9', delivery_assigned: '#4f46e5', out_for_delivery: '#ea580c', delivered: '#10b981', failed: '#ef4444', returned: '#f97316', cancelled: '#94a3b8',
};

export default function ClientOrders() {
  const { t, i18n } = useTranslation();
  // Dates follow the UI language but keep Latin digits
  const locale = `${String(i18n.language || 'en').split('-')[0]}-u-nu-latn`;
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const { tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState({ total: 0, page: 1, pages: 1 });
  const [filters, setFilters] = useState({ status: '', search: '', page: 1 });

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filters.status) params.set('status', filters.status);
      if (filters.search) params.set('search', filters.search);
      params.set('page', filters.page);
      params.set('limit', '20');

      const res = await api.get(`/client-portal/orders?${params}`);
      if (res.success) {
        setOrders(res.data);
        setPagination(res.pagination);
      } else {
        showToast(res.message || t('merchant.orders.load_failed', 'Couldn’t load your orders. Please try again.'), 'error');
      }
    } catch {
      showToast(t('merchant.orders.load_failed', 'Couldn’t load your orders. Please try again.'), 'error');
    }
    setLoading(false);
  };

  useEffect(() => { fetchOrders(); }, [filters.status, filters.page, filters.search]);

  const handleSearch = (e) => {
    e.preventDefault();
    setFilters(f => ({ ...f, page: 1 }));
  };

  const cancelOrder = async (o) => {
    const ok = await confirm({
      title: t('merchant.orders.cancel_title', 'Cancel this order?'),
      message: t('merchant.orders.cancel_confirm', 'Order {{number}} will be cancelled and won’t be picked up.', { number: o.order_number }),
      confirmLabel: t('merchant.orders.cancel_order', 'Cancel order'),
      cancelLabel: t('merchant.orders.keep_order', 'Keep order'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await api.delete(`/client-portal/orders/${o.id}`);
      if (res.success) {
        showToast(t('merchant.orders.cancelled', 'Order {{number}} cancelled', { number: o.order_number }));
        fetchOrders();
      } else {
        showToast(res.message || t('merchant.orders.cancel_failed', 'Couldn’t cancel the order.'), 'error');
      }
    } catch {
      showToast(t('merchant.orders.cancel_failed', 'Couldn’t cancel the order.'), 'error');
    }
  };

  const downloadLabel = async (id, orderNum) => {
    try {
      const r = await downloadPdf(`/client-portal/orders/${id}/label`, `label-${orderNum}.pdf`);
      if (!r.ok) showToast(r.message || t('merchant.orders.label_failed', 'Failed to generate label'), 'error');
    } catch { showToast(t('merchant.orders.label_failed', 'Failed to generate label'), 'error'); }
  };

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title">{t('merchant.nav.orders', 'My Orders')}</h1>
        <Link to="/merchant/create-order" className="cp-btn cp-btn-primary">
          <Plus width={16} height={16} /> {t('merchant.nav.newOrder', 'New Order')}
        </Link>
      </div>

      {/* Filters */}
      <div className="cp-filters-bar">
        <form className="cp-search-box" onSubmit={handleSearch}>
          <Search width={16} height={16} />
          <input
            className="cp-search-input"
            placeholder={t('merchant.orders.search_placeholder', 'Search by order #, recipient, tracking...')}
            value={filters.search}
            onChange={e => setFilters(f => ({ ...f, search: e.target.value }))}
          />
        </form>
        <select
          className="cp-filter-select"
          value={filters.status}
          onChange={e => setFilters(f => ({ ...f, status: e.target.value, page: 1 }))}
        >
          <option value="">{t('merchant.orders.allStatuses', 'All Statuses')}</option>
          {Object.keys(STATUS_COLORS).map(s => (
            <option key={s} value={s}>{t(`statuses.${s}`, s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()))}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="cp-table-wrap">
        <table className="cp-table">
          <thead>
            <tr>
              <th>{t('merchant.orders.orderNumber', 'Order #')}</th>
              <th>{t('merchant.orders.recipient', 'Recipient')}</th>
              <th>{t('merchant.orders.status', 'Status')}</th>
              <th>{t('common.type', 'Type')}</th>
              <th>{t('reports.col.cod', 'COD')}</th>
              <th>{t('common.fee', 'Fee')}</th>
              <th>{t('merchant.orders.date', 'Date')}</th>
              <th className="cp-col-actions">{t('merchant.orders.actions', 'Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 5 }, (_, i) => (
                <tr key={i}>{Array.from({ length: 8 }, (_, c) => <td key={c} className={c === 7 ? 'cp-col-actions' : undefined}><Skeleton height={14} radius={4} /></td>)}</tr>
              ))
            ) : orders.length === 0 ? (
              <tr><td colSpan={8} className="cp-empty-row">{t('barcode.link_no_orders', 'No orders found')}. <Link to="/merchant/create-order">{t('merchant.orders.createFirst', 'Create your first order')}</Link></td></tr>
            ) : orders.map(o => (
              <tr key={o.id}>
                <td><span className="cp-order-num">{o.order_number}</span></td>
                <td>
                  <div className="cp-cell-stack">
                    <span className="cp-cell-main">{o.recipient_name}</span>
                    <span className="cp-cell-sub"><bdi dir="ltr">{o.recipient_phone}</bdi></span>
                  </div>
                </td>
                <td>
                  <span className="cp-status-badge" style={{ background: STATUS_COLORS[o.status] + '18', color: STATUS_COLORS[o.status], borderColor: STATUS_COLORS[o.status] + '40' }}>
                    {o.status && t(`statuses.${o.status}`, o.status.replace(/_/g, ' '))}
                  </span>
                  {/* Over the credit limit, waiting for the courier's OK (release 1.8d-b2) */}
                  {/* Not delivered after its tries or kept too long: it goes back to them (release 1.8d-c) */}
                  {o.coming_back && <span className="cp-waiting-badge cp-back-badge">{t('deliveryTries.portal_coming_back', 'Coming back to you')}</span>}
                  {o.waiting_ok && <span className="cp-waiting-badge">{t('merchantCredit.portal_waiting', { company: tenant?.name || t('merchantPause.portal_your_courier', 'Your delivery company'), defaultValue: 'Waiting for {{company}}’s OK' })}</span>}
                </td>
                <td>{o.order_type && t(`pricing.types.${o.order_type}`, o.order_type)}</td>
                <td className="cp-nowrap">{o.payment_method === 'cod' ? `${cur} ${o.cod_amount}` : '—'}</td>
                <td className="cp-nowrap">{cur} {o.delivery_fee}</td>
                <td>
                  <div className="cp-cell-stack">
                    <span className="cp-cell-sub">{new Date(o.created_at).toLocaleDateString(locale)}</span>
                    {o.delivered_at && (
                      <span className="cp-cell-sub" style={{ color: '#10b981', fontWeight: 600 }}>
                        {t('driverDashboard.delivered_at', 'Delivered: {{time}}', { time: `${new Date(o.delivered_at).toLocaleDateString(locale)} ${new Date(o.delivered_at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}` })}
                      </span>
                    )}
                  </div>
                </td>
                <td className="cp-col-actions">
                  <div className="cp-actions">
                    <Link to={`/merchant/orders/${o.id}`} className="cp-action-btn"
                      title={t('merchant.orders.view', 'View order')}
                      aria-label={`${t('merchant.orders.view', 'View order')} ${o.order_number}`}>
                      <Eye width={16} height={16} aria-hidden="true" />
                    </Link>
                    <button type="button" className="cp-action-btn" onClick={() => downloadLabel(o.id, o.order_number)}
                      title={t('merchant.orders.download_label', 'Download label')}
                      aria-label={`${t('merchant.orders.download_label', 'Download label')} ${o.order_number}`}>
                      <Download width={16} height={16} aria-hidden="true" />
                    </button>
                    {['pending', 'confirmed'].includes(o.status) && (
                      <button type="button" className="cp-action-btn cp-action-danger" onClick={() => cancelOrder(o)}
                        title={t('merchant.orders.cancel_order', 'Cancel order')}
                        aria-label={`${t('merchant.orders.cancel_order', 'Cancel order')} ${o.order_number}`}>
                        <Xmark width={16} height={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {pagination.pages > 1 && (
        <div className="cp-pagination">
          <button disabled={filters.page <= 1} onClick={() => setFilters(f => ({ ...f, page: f.page - 1 }))}>{t('common.prev', 'Prev')}</button>
          <span>{t('merchant.common.page', 'Page {{current}} of {{total}}', { current: filters.page, total: pagination.pages })}</span>
          <button disabled={filters.page >= pagination.pages} onClick={() => setFilters(f => ({ ...f, page: f.page + 1 }))}>{t('merchant.common.next', 'Next')}</button>
        </div>
      )}
      <Toast toasts={toasts} />
      {confirmDialog}
    </div>
  );
}
