/* ══════════════════════════════════════════════════════════════
 * ClientInvoices.jsx — Invoice List with PDF Download
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useCallback, useContext } from 'react';
import { Page, Download, Calendar, DollarCircle, CheckCircle, Clock } from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import './ClientPages.css';
import { StatCardSkeleton, CardListSkeleton } from '../../components/Loader';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function ClientInvoices() {
  const { tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const [invoices, setInvoices]     = useState([]);
  const [loading, setLoading]       = useState(true);
  const [page, setPage]             = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');

  const token = localStorage.getItem('crm_token');
  const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/client-portal/invoices`, { headers, credentials: 'include' });
      if (res.status === 401) { window.location.href = '/merchant/login'; return; }
      const data = await res.json();
      if (data.success) {
        const all = data.data || [];
        setTotalPages(Math.ceil(all.length / 20) || 1);
        setInvoices(all);
      }
    } catch { /* ignore */ }
    setLoading(false);
  }, []);

  useEffect(() => { fetchInvoices(); }, [fetchInvoices]);

  const downloadPdf = async (invoiceId) => {
    try {
      const res = await fetch(`${API_URL}/client-portal/invoices/${invoiceId}/pdf`, {
        headers, credentials: 'include', redirect: 'follow',
      });
      if (res.status === 401) { window.location.href = '/merchant/login'; return; }
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `invoice-${invoiceId}.pdf`; a.click();
      URL.revokeObjectURL(url);
    } catch { /* ignore */ }
  };

  const statusBadge = (status) => {
    const map = { paid: 'success', unpaid: 'warning', overdue: 'error', partially_paid: 'warning' };
    return <span className={`cp-status-badge status-${map[status] || 'muted'}`}>{status?.replace(/_/g, ' ')}</span>;
  };

  const fmt = (n) => parseFloat(n || 0).toFixed(2);

  if (loading) return <div className="cp-page"><StatCardSkeleton count={3} /><CardListSkeleton count={5} /></div>;

  const filtered = invoices.filter(inv => !statusFilter || inv.status === statusFilter);
  const paged    = filtered.slice((page - 1) * 20, page * 20);
  const pages    = Math.ceil(filtered.length / 20) || 1;

  // Summary stats
  const totalAmount  = invoices.reduce((a, inv) => a + parseFloat(inv.total_amount || 0), 0);
  const paidAmount   = invoices.filter(i => i.status === 'paid').reduce((a, inv) => a + parseFloat(inv.total_amount || 0), 0);
  const unpaidCount  = invoices.filter(i => i.status === 'unpaid' || i.status === 'overdue').length;
  const unpaidAmount = invoices.filter(i => i.status === 'unpaid' || i.status === 'overdue').reduce((a, inv) => a + parseFloat(inv.total_amount || 0), 0);

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title"><Page width={24} height={24} /> Invoices</h1>
      </div>

      {/* Summary Cards */}
      {invoices.length > 0 && (
        <div className="cp-kpi-grid-3" style={{ marginBottom: 24 }}>
          <div className="cp-kpi-card cp-kpi-blue">
            <div className="cp-kpi-icon"><DollarCircle width={22} height={22} /></div>
            <div className="cp-kpi-data">
              <span className="cp-kpi-label">Total Invoiced</span>
              <span className="cp-kpi-value" style={{ fontSize: 22 }}>{cur} {fmt(totalAmount)}</span>
            </div>
          </div>
          <div className="cp-kpi-card cp-kpi-green">
            <div className="cp-kpi-icon"><CheckCircle width={22} height={22} /></div>
            <div className="cp-kpi-data">
              <span className="cp-kpi-label">Total Paid</span>
              <span className="cp-kpi-value" style={{ fontSize: 22 }}>{cur} {fmt(paidAmount)}</span>
            </div>
          </div>
          <div className="cp-kpi-card cp-kpi-amber">
            <div className="cp-kpi-icon"><Clock width={22} height={22} /></div>
            <div className="cp-kpi-data">
              <span className="cp-kpi-label">Outstanding ({unpaidCount})</span>
              <span className="cp-kpi-value" style={{ fontSize: 22 }}>{cur} {fmt(unpaidAmount)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Filter */}
      {invoices.length > 0 && (
        <div className="cp-filters-bar" style={{ marginBottom: 16 }}>
          <select
            className="cp-filter-select"
            value={statusFilter}
            onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
          >
            <option value="">All Statuses</option>
            <option value="paid">Paid</option>
            <option value="unpaid">Unpaid</option>
            <option value="overdue">Overdue</option>
            <option value="partially_paid">Partially Paid</option>
          </select>
          <span className="cp-cell-sub">{filtered.length} invoice{filtered.length !== 1 ? 's' : ''}</span>
        </div>
      )}

      {invoices.length === 0 ? (
        <div className="cp-empty">
          <Page width={48} height={48} />
          <p>No invoices yet</p>
        </div>
      ) : paged.length === 0 ? (
        <div className="cp-empty">
          <Page width={40} height={40} />
          <p>No invoices match this filter</p>
        </div>
      ) : (
        <>
          <div className="cp-table-wrap">
            <table className="cp-table">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Date</th>
                  <th>Period</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.map(inv => (
                  <tr key={inv.id}>
                    <td><span className="cp-order-num">{inv.invoice_number}</span></td>
                    <td>
                      <div className="cp-cell-stack">
                        <span className="cp-cell-main">{new Date(inv.created_at).toLocaleDateString()}</span>
                        <Calendar width={11} height={11} style={{ color: '#94a3b8' }} />
                      </div>
                    </td>
                    <td className="cp-cell-sub">
                      {inv.period_start
                        ? `${new Date(inv.period_start).toLocaleDateString()} – ${new Date(inv.period_end).toLocaleDateString()}`
                        : '—'}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>
                      {cur} {fmt(inv.total_amount)}
                    </td>
                    <td>{statusBadge(inv.status)}</td>
                    <td>
                      <button className="cp-btn cp-btn-sm cp-btn-outline" onClick={() => downloadPdf(inv.id)}>
                        <Download width={14} height={14} /> PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <div className="cp-pagination">
              <button className="cp-btn cp-btn-sm cp-btn-outline" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Previous</button>
              <span className="cp-pagination-info">Page {page} of {pages}</span>
              <button className="cp-btn cp-btn-sm cp-btn-outline" disabled={page === pages} onClick={() => setPage(p => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
