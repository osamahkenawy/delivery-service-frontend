import { useState, useEffect, useCallback } from 'react';
import {
  User, Search, CheckCircle, Xmark, Trash, Eye,
  Building, Car, Refresh,
  WarningTriangle, NavArrowLeft, NavArrowRight,
} from 'iconoir-react';
import { useSAToast } from './SAToastContext';
import { useConfirm } from './components';
import './SuperAdminModern.css';

const API = import.meta.env.VITE_API_URL || '/api';
const hdrs = () => ({
  Authorization: `Bearer ${localStorage.getItem('superAdminToken')}`,
  'Content-Type': 'application/json',
});

const STATUS_CFG = {
  pending:  { color: '#f59e0b', bg: '#fffbeb', label: 'Pending'  },
  approved: { color: '#10b981', bg: '#ecfdf5', label: 'Approved' },
  rejected: { color: '#ef4444', bg: '#fef2f2', label: 'Rejected' },
};

const StatusPill = ({ status }) => {
  const cfg = STATUS_CFG[status] || { color: '#6b7280', bg: '#f3f4f6', label: status };
  return (
    <span className="sa-status-pill" style={{ color: cfg.color, background: cfg.bg }}>
      {cfg.label}
    </span>
  );
};

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

const iconBtn = (bg = '#f3f4f6', color = '#374151') => ({
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  width: 30, height: 30, borderRadius: 7, border: 'none', cursor: 'pointer',
  background: bg, color, flexShrink: 0, transition: 'opacity 0.12s',
});

const avatarColor = (name = '') => {
  const colors = ['#244066','#f94c29','#2d5a8c','#3a7bc8','#1a2f4d','#e0380f','#4a7fa5','#c94420'];
  let h = 0;
  for (const c of name) h = c.charCodeAt(0) + ((h << 5) - h);
  return colors[Math.abs(h) % colors.length];
};

export default function SuperAdminDriverApplications() {
  const { toast } = useSAToast();
  const askConfirm = useConfirm();

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ all: 0, pending: 0, approved: 0, rejected: 0 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const LIMIT = 20;

  // tenants for approve dropdown
  const [tenants, setTenants] = useState([]);

  // detail drawer
  const [detail, setDetail] = useState(null);

  // approve modal state
  const [approveTarget, setApproveTarget] = useState(null); // { id, name }
  const [assignTenantId, setAssignTenantId] = useState('');
  const [saving, setSaving] = useState(false);

  // standalone assign-only modal
  const [assignTarget, setAssignTarget] = useState(null); // { id, name, currentTenantId }
  const [assignOnlyTenantId, setAssignOnlyTenantId] = useState('');

  const fetchTenants = useCallback(async () => {
    try {
      const r = await fetch(`${API}/super-admin/tenants?limit=200`, { headers: hdrs() });
      if (r.ok) {
        const d = await r.json();
        setTenants(d.tenants || d.data || []);
      }
    } catch (_) {}
  }, []);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({
        status: statusFilter,
        search,
        page,
        limit: LIMIT,
      });
      const r = await fetch(`${API}/super-admin/driver-applications?${p}`, { headers: hdrs() });
      if (r.ok) {
        const d = await r.json();
        setRows(d.data || []);
        setTotal(d.total || 0);
      } else {
        toast('Failed to load applications', 'error');
      }
    } catch (_) {
      toast('Network error', 'error');
    }
    setLoading(false);
  }, [statusFilter, search, page]);

  const fetchCounts = useCallback(async () => {
    try {
      const statuses = ['all', 'pending', 'approved', 'rejected'];
      const results = await Promise.all(
        statuses.map(s =>
          fetch(`${API}/super-admin/driver-applications?status=${s}&limit=1`, { headers: hdrs() })
            .then(r => r.ok ? r.json() : { total: 0 })
            .then(d => ({ status: s, count: d.total || 0 }))
        )
      );
      const map = {};
      results.forEach(({ status, count }) => { map[status] = count; });
      setCounts(map);
    } catch (_) {}
  }, []);

  useEffect(() => { fetchRows(); }, [fetchRows]);
  useEffect(() => { fetchCounts(); }, [fetchCounts]);
  useEffect(() => { fetchTenants(); }, [fetchTenants]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    fetchRows();
  };

  const updateStatus = async (id, status, tenantId = null) => {
    setSaving(true);
    try {
      const body = { status };
      if (tenantId) body.assigned_tenant_id = parseInt(tenantId);
      const r = await fetch(`${API}/super-admin/driver-applications/${id}`, {
        method: 'PUT',
        headers: hdrs(),
        body: JSON.stringify(body),
      });
      if (r.ok) {
        toast(`Application ${status}`, 'success');
        fetchRows();
        fetchCounts();
        if (detail?.id === id) setDetail(null);
      } else {
        const d = await r.json();
        toast(d.error || 'Update failed', 'error');
      }
    } catch (_) {
      toast('Network error', 'error');
    }
    setSaving(false);
  };

  const handleApprove = async () => {
    if (!approveTarget) return;
    await updateStatus(approveTarget.id, 'approved', assignTenantId || null);
    setApproveTarget(null);
    setAssignTenantId('');
  };

  const handleAssignOnly = async () => {
    if (!assignTarget) return;
    setSaving(true);
    try {
      const r = await fetch(`${API}/super-admin/driver-applications/${assignTarget.id}`, {
        method: 'PUT',
        headers: hdrs(),
        body: JSON.stringify({ assigned_tenant_id: assignOnlyTenantId ? parseInt(assignOnlyTenantId) : null }),
      });
      if (r.ok) {
        toast('Company assigned successfully', 'success');
        fetchRows();
        fetchCounts();
        if (detail?.id === assignTarget.id) setDetail(null);
      } else {
        const d = await r.json();
        toast(d.error || 'Assignment failed', 'error');
      }
    } catch (_) {
      toast('Network error', 'error');
    }
    setSaving(false);
    setAssignTarget(null);
    setAssignOnlyTenantId('');
  };

  const handleReject = async (id, name) => {
    const ok = await askConfirm({
      title: 'Reject application?',
      message: `Reject driver application from "${name}"?`,
      danger: true,
      confirmLabel: 'Reject',
    });
    if (ok) await updateStatus(id, 'rejected');
  };

  const handleDelete = async (id, name) => {
    const ok = await askConfirm({
      title: 'Delete application?',
      message: `Permanently delete the application from "${name}"? This cannot be undone.`,
      danger: true,
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    try {
      const r = await fetch(`${API}/super-admin/driver-applications/${id}`, {
        method: 'DELETE',
        headers: hdrs(),
      });
        if (r.ok) { toast('Application deleted', 'success'); fetchRows(); fetchCounts(); }
      else toast('Delete failed', 'error');
    } catch (_) {
      toast('Network error', 'error');
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  const FILTER_CHIPS = [
    { key: 'all',      label: 'All' },
    { key: 'pending',  label: 'Pending' },
    { key: 'approved', label: 'Approved' },
    { key: 'rejected', label: 'Rejected' },
  ];

  return (
    <div className="sa-modern-page">
      {/* ── Header ───────────────────────────────────────────── */}
      <div className="sa-page-header-row">
        <div>
          <h1 className="sa-page-title">Driver Applications</h1>
          <p className="sa-page-subtitle">
            Review self-registered driver applications and assign them to companies.
          </p>
        </div>
        <button className="sa-btn sa-btn-outline sa-btn-sm" onClick={() => { setPage(1); fetchRows(); fetchCounts(); }}>
          <Refresh size={15} />
          Refresh
        </button>
      </div>

      {/* ── Filter bar ───────────────────────────────────────── */}
      <div className="sa-toolbar">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {FILTER_CHIPS.map(c => (
            <button
              key={c.key}
              className={`sa-stat-chip ${statusFilter === c.key ? 'active' : ''}`}
              onClick={() => { setStatusFilter(c.key); setPage(1); }}
            >
              {c.label}
            </button>
          ))}
        </div>
        <form className="sa-search-box" style={{ flex: 1, maxWidth: 340 }} onSubmit={handleSearchSubmit}>
          <Search size={15} />
          <input
            type="text"
            placeholder="Search name, email, phone, company…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </form>
      </div>

      {/* ── Stats strip ──────────────────────────────────────── */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: '1.25rem' }}>
        {[
          { label: 'Total',    count: counts.all,      color: '#244066' },
          { label: 'Pending',  count: counts.pending,  color: '#f59e0b' },
          { label: 'Approved', count: counts.approved, color: '#10b981' },
          { label: 'Rejected', count: counts.rejected, color: '#ef4444' },
        ].map(s => (
          <div key={s.label} style={{
            background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10,
            padding: '10px 18px', display: 'flex', flexDirection: 'column', gap: 2,
            minWidth: 90,
          }}>
            <span style={{ fontSize: 22, fontWeight: 700, color: s.color, lineHeight: 1 }}>{s.count}</span>
            <span style={{ fontSize: 12, color: '#6b7280' }}>{s.label}</span>
          </div>
        ))}
      </div>

      {/* ── Table ────────────────────────────────────────────── */}
      <div className="sa-card" style={{ overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: '48px 20px', textAlign: 'center', color: '#9ca3af', fontSize: 14 }}>
            Loading applications…
          </div>
        ) : rows.length === 0 ? (
          <div className="sa-empty">
            <User size={40} style={{ opacity: 0.3 }} />
            <h3>No driver applications found.</h3>
            <p>{search || statusFilter !== 'all' ? 'Try adjusting your filters' : 'No applications submitted yet'}</p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: 180 }} />
                <col style={{ width: 220 }} />
                <col style={{ width: 160 }} />
                <col style={{ width: 90  }} />
                <col style={{ width: 160 }} />
                <col style={{ width: 88  }} />
                <col style={{ width: 118 }} />
              </colgroup>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e5e7eb' }}>
                  {['Driver','Contact','Vehicle & Company','Status','Assigned To','Applied','Actions'].map(h => (
                    <th key={h} style={{
                      padding: '10px 14px', textAlign: 'left',
                      fontSize: 11, fontWeight: 600, color: '#6b7280',
                      textTransform: 'uppercase', letterSpacing: '0.04em',
                      whiteSpace: 'nowrap',
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={row.id} style={{
                    borderBottom: i < rows.length - 1 ? '1px solid #f3f4f6' : 'none',
                    transition: 'background 0.12s',
                  }}
                    onMouseEnter={e => e.currentTarget.style.background = '#fafbff'}
                    onMouseLeave={e => e.currentTarget.style.background = ''}
                  >
                    {/* Driver */}
                    <td style={{ padding: '12px 14px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                        <div style={{
                          width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
                          background: avatarColor(row.full_name),
                          color: '#fff', fontWeight: 700, fontSize: 13,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}>
                          {row.full_name?.charAt(0).toUpperCase()}
                        </div>
                        <span style={{ fontWeight: 600, color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.full_name}
                        </span>
                      </div>
                    </td>

                    {/* Contact */}
                    <td style={{ padding: '12px 14px' }}>
                      <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#374151' }}>
                        {row.email}
                      </div>
                      {row.phone && (
                        <div style={{ color: '#9ca3af', marginTop: 2, whiteSpace: 'nowrap' }}>{row.phone}</div>
                      )}
                    </td>

                    {/* Vehicle & Company */}
                    <td style={{ padding: '12px 14px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#374151', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        <Car size={13} style={{ opacity: 0.5, flexShrink: 0 }} />
                        {row.vehicle_type || <span style={{ color: '#9ca3af' }}>—</span>}
                      </div>
                      {row.preferred_company && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#6b7280', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          <Building size={12} style={{ opacity: 0.5, flexShrink: 0 }} />
                          {row.preferred_company}
                        </div>
                      )}
                    </td>

                    {/* Status */}
                    <td style={{ padding: '12px 14px' }}>
                      <StatusPill status={row.status} />
                    </td>

                    {/* Assigned To */}
                    <td style={{ padding: '12px 14px' }}>
                      {row.assigned_tenant_name ? (
                        <button
                          title="Click to re-assign"
                          onClick={() => {
                            setAssignTarget({ id: row.id, name: row.full_name, currentTenantId: row.assigned_tenant_id });
                            setAssignOnlyTenantId(String(row.assigned_tenant_id || ''));
                          }}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 5,
                            background: '#eef2ff', color: '#3730a3', border: 'none',
                            borderRadius: 6, padding: '4px 9px', fontSize: 12,
                            fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
                            maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis',
                          }}
                        >
                          <Building size={12} /> {row.assigned_tenant_name}
                        </button>
                      ) : (
                        <button
                          title="Assign to a company"
                          onClick={() => {
                            setAssignTarget({ id: row.id, name: row.full_name, currentTenantId: null });
                            setAssignOnlyTenantId('');
                          }}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 5,
                            background: '#fffbeb', color: '#b45309', border: '1px dashed #fcd34d',
                            borderRadius: 6, padding: '4px 9px', fontSize: 12,
                            fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap',
                          }}
                        >
                          <Building size={12} /> Assign
                        </button>
                      )}
                    </td>

                    {/* Applied */}
                    <td style={{ padding: '12px 14px', color: '#9ca3af', fontSize: 12, whiteSpace: 'nowrap' }}>
                      {fmtDate(row.created_at)}
                    </td>

                    {/* Actions — icon-only, no wrap */}
                    <td style={{ padding: '12px 14px' }}>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'nowrap' }}>
                        {/* View */}
                        <button
                          title="View details"
                          onClick={() => setDetail(row)}
                          style={iconBtn()}
                        >
                          <Eye size={15} />
                        </button>

                        {/* Approve — pending only */}
                        {row.status === 'pending' && (
                          <button
                            title="Approve application"
                            onClick={() => { setApproveTarget({ id: row.id, name: row.full_name }); setAssignTenantId(String(row.assigned_tenant_id || '')); }}
                            style={iconBtn('#dcfce7','#15803d')}
                          >
                            <CheckCircle size={15} />
                          </button>
                        )}

                        {/* Reject — pending only */}
                        {row.status === 'pending' && (
                          <button
                            title="Reject application"
                            onClick={() => handleReject(row.id, row.full_name)}
                            style={iconBtn('#fee2e2','#dc2626')}
                          >
                            <Xmark size={15} />
                          </button>
                        )}

                        {/* Re-approve — rejected only */}
                        {row.status === 'rejected' && (
                          <button
                            title="Re-approve application"
                            onClick={() => { setApproveTarget({ id: row.id, name: row.full_name }); setAssignTenantId(String(row.assigned_tenant_id || '')); }}
                            style={iconBtn('#dcfce7','#15803d')}
                          >
                            <CheckCircle size={15} />
                          </button>
                        )}

                        {/* Delete */}
                        <button
                          title="Delete permanently"
                          onClick={() => handleDelete(row.id, row.full_name)}
                          style={iconBtn('#fff1f2','#dc2626')}
                        >
                          <Trash size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 20px', borderTop: '1px solid #f3f4f6' }}>
            <button
              className="sa-btn sa-btn-outline sa-btn-sm"
              disabled={page <= 1}
              onClick={() => setPage(p => p - 1)}
            >
              <NavArrowLeft size={14} /> Prev
            </button>
            <span style={{ fontSize: 13, color: '#6b7280' }}>
              Page {page} of {totalPages} &nbsp;&middot;&nbsp; {total} total
            </span>
            <button
              className="sa-btn sa-btn-outline sa-btn-sm"
              disabled={page >= totalPages}
              onClick={() => setPage(p => p + 1)}
            >
              Next <NavArrowRight size={14} />
            </button>
          </div>
        )}
      </div>

      {/* ── Standalone Assign to Company modal ───────────────── */}
      {assignTarget && (
        <div className="sa-modal-overlay" onClick={e => e.target === e.currentTarget && !saving && setAssignTarget(null)}>
          <div className="sa-modal-card" role="dialog" aria-modal="true" aria-labelledby="assign-modal-title">
            <div className="sa-modal-head">
              <h3 id="assign-modal-title">
                <Building size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                Assign to Company
              </h3>
              <button className="sa-modal-close" onClick={() => setAssignTarget(null)} disabled={saving} aria-label="Close">
                <Xmark size={18} />
              </button>
            </div>
            <div className="sa-modal-body">
              <p style={{ marginBottom: '1rem' }}>
                Assign <strong>{assignTarget.name}</strong> to a delivery company:
              </p>
              <div className="sa-form-group">
                <label>Select Company</label>
                <select
                  value={assignOnlyTenantId}
                  onChange={e => setAssignOnlyTenantId(e.target.value)}
                >
                  <option value="">— No assignment —</option>
                  {tenants.map(t => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              {assignTarget.currentTenantId && (
                <p style={{ marginTop: '0.5rem', fontSize: 13, color: '#6b7280' }}>
                  Currently assigned — selecting a new company will override the existing assignment.
                </p>
              )}
            </div>
            <div className="sa-modal-foot">
              <button className="sa-btn sa-btn-outline" onClick={() => setAssignTarget(null)} disabled={saving}>
                Cancel
              </button>
              <button className="sa-btn sa-btn-primary" onClick={handleAssignOnly} disabled={saving}>
                {saving ? 'Saving…' : 'Save Assignment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Approve / Assign modal ────────────────────────────── */}
      {approveTarget && (
        <div className="sa-modal-overlay" onClick={e => e.target === e.currentTarget && !saving && setApproveTarget(null)}>
          <div className="sa-modal-card" role="dialog" aria-modal="true" aria-labelledby="approve-modal-title">
            <div className="sa-modal-head">
              <h3 id="approve-modal-title">
                <CheckCircle size={18} style={{ verticalAlign: 'middle', marginRight: 6, color: '#10b981' }} />
                Approve Application
              </h3>
              <button className="sa-modal-close" onClick={() => setApproveTarget(null)} disabled={saving} aria-label="Close">
                <Xmark size={18} />
              </button>
            </div>
            <div className="sa-modal-body">
              <p style={{ marginBottom: '1rem' }}>
                Approving <strong>{approveTarget.name}</strong>. Optionally assign them to a company now:
              </p>
              <div className="sa-form-group">
                <label>Assign to Company (optional)</label>
                <select
                  value={assignTenantId}
                  onChange={e => setAssignTenantId(e.target.value)}
                >
                  <option value="">— No assignment yet —</option>
                  {tenants.map(t => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <p style={{ marginTop: '0.75rem', fontSize: 13, color: '#6b7280' }}>
                You can assign them to a company later from the Assigned To column.
              </p>
            </div>
            <div className="sa-modal-foot">
              <button className="sa-btn sa-btn-outline" onClick={() => setApproveTarget(null)} disabled={saving}>
                Cancel
              </button>
              <button className="sa-btn sa-btn-primary" onClick={handleApprove} disabled={saving}>
                {saving ? 'Approving…' : 'Approve'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Detail drawer ─────────────────────────────────────── */}
      {detail && (
        <div className="sa-modal-overlay" onClick={e => e.target === e.currentTarget && setDetail(null)}>
          <div className="sa-modal-card" style={{ maxWidth: 540 }} role="dialog" aria-modal="true" aria-labelledby="detail-modal-title">
            <div className="sa-modal-head">
              <h3 id="detail-modal-title">Application Detail</h3>
              <button className="sa-modal-close" onClick={() => setDetail(null)} aria-label="Close">
                <Xmark size={18} />
              </button>
            </div>
            <div className="sa-modal-body">
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: '1.5rem' }}>
                <div
                  style={{
                    width: 54, height: 54, borderRadius: '50%',
                    background: avatarColor(detail.full_name), color: '#fff',
                    fontWeight: 700, fontSize: 22,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {detail.full_name?.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 18 }}>{detail.full_name}</div>
                  <StatusPill status={detail.status} />
                </div>
              </div>

              <div className="sa-detail-grid">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 12, color: '#6b7280', display: 'flex', alignItems: 'center', gap: 4 }}><Mail size={13} /> Email</span>
                  <span style={{ fontWeight: 500 }}>{detail.email}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 12, color: '#6b7280', display: 'flex', alignItems: 'center', gap: 4 }}><Phone size={13} /> Phone</span>
                  <span style={{ fontWeight: 500 }}>{detail.phone || '—'}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 12, color: '#6b7280', display: 'flex', alignItems: 'center', gap: 4 }}><Car size={13} /> Vehicle Type</span>
                  <span style={{ fontWeight: 500 }}>{detail.vehicle_type || '—'}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 12, color: '#6b7280', display: 'flex', alignItems: 'center', gap: 4 }}><Building size={13} /> Preferred Company</span>
                  <span style={{ fontWeight: 500 }}>{detail.preferred_company || 'Not specified'}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 12, color: '#6b7280', display: 'flex', alignItems: 'center', gap: 4 }}><Building size={13} /> Assigned To</span>
                  <span style={{ fontWeight: 500 }}>{detail.assigned_tenant_name || 'Not assigned'}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 12, color: '#6b7280', display: 'flex', alignItems: 'center', gap: 4 }}><Clock size={13} /> Applied</span>
                  <span style={{ fontWeight: 500 }}>{fmtDate(detail.created_at)}</span>
                </div>
              </div>

              {detail.notes && (
                <div style={{ marginTop: '1rem' }}>
                  <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Notes</div>
                  <div style={{ marginTop: 6, padding: '10px 14px', background: '#f8fafc', borderRadius: 8, fontSize: 14 }}>
                    {detail.notes}
                  </div>
                </div>
              )}
            </div>
            <div className="sa-modal-foot">
              <button
                className="sa-btn sa-btn-outline"
                onClick={() => {
                  setAssignTarget({ id: detail.id, name: detail.full_name, currentTenantId: detail.assigned_tenant_id });
                  setAssignOnlyTenantId(String(detail.assigned_tenant_id || ''));
                  setDetail(null);
                }}
              >
                <Building size={15} /> {detail.assigned_tenant_name ? 'Re-assign' : 'Assign Company'}
              </button>
              {detail.status === 'pending' && (
                <>
                  <button
                    className="sa-btn sa-btn-danger"
                    onClick={() => { handleReject(detail.id, detail.full_name); setDetail(null); }}
                    disabled={saving}
                  >
                    <WarningTriangle size={15} /> Reject
                  </button>
                  <button
                    className="sa-btn sa-btn-primary"
                    onClick={() => { setApproveTarget({ id: detail.id, name: detail.full_name }); setAssignTenantId(String(detail.assigned_tenant_id || '')); setDetail(null); }}
                    disabled={saving}
                  >
                    <CheckCircle size={15} /> Approve
                  </button>
                </>
              )}
              {detail.status === 'rejected' && (
                <button
                  className="sa-btn sa-btn-primary"
                  onClick={() => { setApproveTarget({ id: detail.id, name: detail.full_name }); setAssignTenantId(String(detail.assigned_tenant_id || '')); setDetail(null); }}
                  disabled={saving}
                >
                  <CheckCircle size={15} /> Re-approve
                </button>
              )}
              {detail.status === 'approved' && (
                <button className="sa-btn sa-btn-outline" onClick={() => setDetail(null)}>
                  Close
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
