/* ══════════════════════════════════════════════════════════════
 * ClientInvoices.jsx — Invoice List with PDF Download
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useCallback, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { Page, Download, Calendar, DollarCircle, CheckCircle, Clock } from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import Toast, { useToast } from '../../components/Toast';
import { downloadPdf as savePdf } from '../../lib/downloadPdf';
import './ClientPages.css';
import { StatCardSkeleton, CardListSkeleton } from '../../components/Loader';
import { parseServerDate } from '../../lib/dates';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function ClientInvoices() {
  const { t, i18n } = useTranslation();
  const dateLocale = `${String(i18n.language || 'en').split('-')[0]}-u-nu-latn`;
  const { toasts, showToast } = useToast();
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
      } else {
        showToast(data.message || t('merchant.invoices.load_failed', 'Couldn’t load your invoices. Please refresh the page.'), 'error');
      }
    } catch {
      showToast(t('merchant.invoices.load_failed', 'Couldn’t load your invoices. Please refresh the page.'), 'error');
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchInvoices(); }, [fetchInvoices]);

  const downloadPdf = async (invoiceId) => {
    try {
      const r = await savePdf(`/client-portal/invoices/${invoiceId}/pdf`, `invoice-${invoiceId}.pdf`);
      if (!r.ok) showToast(r.message || t('merchant.invoices.pdf_failed', 'Couldn’t download the invoice PDF. Please try again.'), 'error');
    } catch {
      showToast(t('merchant.invoices.pdf_failed', 'Couldn’t download the invoice PDF. Please try again.'), 'error');
    }
  };

  const statusLabels = {
    paid:           t('common.paid', 'Paid'),
    unpaid:         t('common.unpaid', 'Unpaid'),
    overdue:        t('common.overdue', 'Overdue'),
    partially_paid: t('merchant.invoices.status_partially_paid', 'Partially Paid'),
  };

  const statusBadge = (status, inv) => {
    if (inv?.invoice_type === 'credit_note') return <span className="cp-status-badge status-success">{t('merchant.invoices.credit_note', 'Credit note')}</span>;
    const map = { paid: 'success', unpaid: 'warning', sent: 'warning', overdue: 'error', partially_paid: 'warning' };
    // 'sent' means "sent to the merchant", which for them is simply unpaid
    const label = status === 'sent' ? 'unpaid' : status;
    return <span className={`cp-status-badge status-${map[status] || 'muted'}`}>{statusLabels[label] || label?.replace(/_/g, ' ')}</span>;
  };

  const fmt = (n) => parseFloat(n || 0).toFixed(2);

  if (loading) return <div className="cp-page"><StatCardSkeleton count={3} /><CardListSkeleton count={5} /><Toast toasts={toasts} /></div>;

  // Invoices are created as 'sent'; 'unpaid' is the merchant-facing name for sent + overdue + partly paid
  const OPEN = ['sent', 'unpaid', 'overdue', 'partially_paid'];
  const filtered = invoices.filter(inv => !statusFilter
    || (statusFilter === 'unpaid' ? OPEN.includes(inv.status) : inv.status === statusFilter));
  const paged    = filtered.slice((page - 1) * 20, page * 20);
  const pages    = Math.ceil(filtered.length / 20) || 1;

  // Summary stats
  const charges      = invoices.filter(i => i.invoice_type !== 'credit_note');
  const totalAmount  = charges.reduce((a, inv) => a + parseFloat(inv.total_amount || 0), 0);
  const paidAmount   = charges.filter(i => i.status === 'paid').reduce((a, inv) => a + parseFloat(inv.total_amount || 0), 0);
  const openInvoices = invoices.filter(i => OPEN.includes(i.status));
  const unpaidCount  = openInvoices.length;
  // What is still owed: the total minus any part payment
  const unpaidAmount = openInvoices.reduce((a, inv) => a + Math.max(0, parseFloat(inv.total_amount || 0) - parseFloat(inv.amount_paid || 0)), 0);

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title"><Page width={24} height={24} /> {t('merchant.invoices.title', 'Invoices')}</h1>
      </div>

      {/* Summary Cards */}
      {invoices.length > 0 && (
        <div className="cp-kpi-grid-3" style={{ marginBottom: 24 }}>
          <div className="cp-kpi-card cp-kpi-blue">
            <div className="cp-kpi-icon"><DollarCircle width={22} height={22} /></div>
            <div className="cp-kpi-data">
              <span className="cp-kpi-label">{t('merchant.invoices.total_invoiced', 'Total Invoiced')}</span>
              <span className="cp-kpi-value" style={{ fontSize: 22 }}>{cur} {fmt(totalAmount)}</span>
            </div>
          </div>
          <div className="cp-kpi-card cp-kpi-green">
            <div className="cp-kpi-icon"><CheckCircle width={22} height={22} /></div>
            <div className="cp-kpi-data">
              <span className="cp-kpi-label">{t('merchant.invoices.total_paid', 'Total Paid')}</span>
              <span className="cp-kpi-value" style={{ fontSize: 22 }}>{cur} {fmt(paidAmount)}</span>
            </div>
          </div>
          <div className="cp-kpi-card cp-kpi-amber">
            <div className="cp-kpi-icon"><Clock width={22} height={22} /></div>
            <div className="cp-kpi-data">
              <span className="cp-kpi-label">{t('merchant.invoices.outstanding_count', 'Outstanding ({{count}})', { count: unpaidCount })}</span>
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
            <option value="">{t('merchant.orders.allStatuses', 'All Statuses')}</option>
            <option value="paid">{statusLabels.paid}</option>
            <option value="unpaid">{statusLabels.unpaid}</option>
            <option value="overdue">{statusLabels.overdue}</option>
            <option value="partially_paid">{statusLabels.partially_paid}</option>
          </select>
          <span className="cp-cell-sub">{t('merchant.invoices.count', 'Invoices: {{count}}', { count: filtered.length })}</span>
        </div>
      )}

      {invoices.length === 0 ? (
        <div className="cp-empty">
          <Page width={48} height={48} />
          <p>{t('merchant.invoices.noInvoices', 'No invoices yet')}</p>
        </div>
      ) : paged.length === 0 ? (
        <div className="cp-empty">
          <Page width={40} height={40} />
          <p>{t('merchant.invoices.no_match', 'No invoices match this filter')}</p>
        </div>
      ) : (
        <>
          <div className="cp-table-wrap">
            <table className="cp-table">
              <thead>
                <tr>
                  <th>{t('merchant.invoices.invoiceNumber', 'Invoice #')}</th>
                  <th>{t('merchant.invoices.date', 'Date')}</th>
                  <th>{t('merchant.invoices.due', 'Due')}</th>
                  <th style={{ textAlign: 'end' }}>{t('merchant.invoices.amount', 'Amount')}</th>
                  <th>{t('merchant.invoices.status', 'Status')}</th>
                  <th className="cp-col-actions">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {paged.map(inv => (
                  <tr key={inv.id}>
                    <td>
                      <span className="cp-order-num">{inv.invoice_number}</span>
                      {inv.invoice_type === 'credit_note' && inv.original_number && <div className="cp-cell-sub">{t('merchant.invoices.credit_for', 'For {{number}}', { number: inv.original_number })}</div>}
                      {inv.invoice_type === 'failed_charge' && <div className="cp-cell-sub">{t('merchant.invoices.failed_charge', 'Failed delivery charge')}</div>}
                    </td>
                    <td>
                      <div className="cp-cell-stack">
                        <span className="cp-cell-main">{(parseServerDate(inv.created_at) || new Date(inv.created_at)).toLocaleDateString(dateLocale)}</span>
                        <Calendar width={11} height={11} style={{ color: '#94a3b8' }} />
                      </div>
                    </td>
                    {/* The due date (the "Period" column was never filled: invoices have no period) */}
                    <td className={inv.status === 'overdue' ? 'cp-nowrap' : 'cp-cell-sub cp-nowrap'} style={inv.status === 'overdue' ? { color: '#dc2626', fontWeight: 700 } : undefined}>
                      {inv.due_date
                        ? new Date(`${String(inv.due_date).slice(0, 10)}T00:00:00Z`).toLocaleDateString(dateLocale, { timeZone: 'UTC' })
                        : '—'}
                    </td>
                    <td className="cp-nowrap" style={{ textAlign: 'end', fontWeight: 700 }}>
                      {cur} {fmt(inv.total_amount)}
                    </td>
                    <td>{statusBadge(inv.status, inv)}</td>
                    <td className="cp-col-actions">
                      <button className="cp-btn cp-btn-sm cp-btn-outline" onClick={() => downloadPdf(inv.id)}>
                        <Download width={14} height={14} /> {t('merchant.invoices.downloadPdf', 'PDF')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <div className="cp-pagination">
              <button className="cp-btn cp-btn-sm cp-btn-outline" disabled={page === 1} onClick={() => setPage(p => p - 1)}>{t('merchant.common.previous', 'Previous')}</button>
              <span className="cp-pagination-info">{t('merchant.common.page', 'Page {{current}} of {{total}}', { current: page, total: pages })}</span>
              <button className="cp-btn cp-btn-sm cp-btn-outline" disabled={page === pages} onClick={() => setPage(p => p + 1)}>{t('merchant.common.next', 'Next')}</button>
            </div>
          )}
        </>
      )}
      <Toast toasts={toasts} />
    </div>
  );
}
