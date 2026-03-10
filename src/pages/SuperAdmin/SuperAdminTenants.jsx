import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building, Search, Plus, Eye, EditPencil, User, Package,
  Refresh, Play, Pause, Key, ViewGrid, List, Xmark, WarningTriangle, CheckCircle
} from 'iconoir-react';
import './SuperAdmin.css';
import './SuperAdminModern.css';

const API = import.meta.env.VITE_API_URL || '/api';
const headers = () => ({ Authorization: `Bearer ${localStorage.getItem('superAdminToken')}`, 'Content-Type': 'application/json' });

const statusColors = { active: '#10b981', trial: '#f59e0b', suspended: '#ef4444', inactive: '#94a3b8' };
const statusBg = { active: '#ecfdf5', trial: '#fffbeb', suspended: '#fef2f2', inactive: '#f8fafc' };

const SuperAdminTenants = () => {
  const navigate = useNavigate();
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const [view, setView] = useState('grid');
  const [statFilter, setStatFilter] = useState('');

  useEffect(() => { fetchTenants(); }, []);

  const fetchTenants = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/super-admin/tenants`, { headers: headers() });
      if (res.ok) { const d = await res.json(); setTenants(d.tenants || d || []); }
    } catch (e) { console.error(e); }
    setLoading(false);
  };

  const toggleStatus = async (tenant, newStatus) => {
    try {
      await fetch(`${API}/super-admin/tenants/${tenant.id}/toggle-status`, { method: 'POST', headers: headers(), body: JSON.stringify({ status: newStatus }) });
      fetchTenants();
    } catch (e) { console.error(e); }
  };

  const impersonate = async (tenantId) => {
    try {
      const res = await fetch(`${API}/super-admin/tenants/${tenantId}/impersonate`, { method: 'POST', headers: headers() });
      if (res.ok) {
        const d = await res.json();
        localStorage.setItem('crm_token', d.token);
        localStorage.setItem('crm_user', JSON.stringify(d.user));
        if (d.user?.tenant_id) localStorage.setItem('crm_tenant', JSON.stringify({ id: d.user.tenant_id }));
        window.open('/dashboard', '_blank');
      }
    } catch (e) { console.error(e); }
  };

  const stats = useMemo(() => {
    const s = { total: tenants.length, active: 0, trial: 0, suspended: 0, users: 0 };
    tenants.forEach(t => { if (t.status === 'active') s.active++; else if (t.status === 'trial') s.trial++; else if (t.status === 'suspended') s.suspended++; s.users += (t.user_count || 0); });
    return s;
  }, [tenants]);

  const filtered = useMemo(() => {
    let list = [...tenants];
    const effectiveStatus = statFilter || statusFilter;
    if (effectiveStatus) list = list.filter(t => t.status === effectiveStatus);
    if (search) { const q = search.toLowerCase(); list = list.filter(t => t.name?.toLowerCase().includes(q) || t.email?.toLowerCase().includes(q) || t.slug?.toLowerCase().includes(q)); }
    if (sortBy === 'newest') list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    else if (sortBy === 'oldest') list.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    else if (sortBy === 'name') list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    else if (sortBy === 'users') list.sort((a, b) => (b.user_count || 0) - (a.user_count || 0));
    return list;
  }, [tenants, search, statusFilter, statFilter, sortBy]);

  const avatarColor = (name) => { const colors = ['#3b82f6','#8b5cf6','#10b981','#f59e0b','#ef4444','#ec4899','#06b6d4','#f97316']; let h = 0; for (let i = 0; i < (name||'').length; i++) h = name.charCodeAt(i) + ((h << 5) - h); return colors[Math.abs(h) % colors.length]; };

  return (
    <div className="sa-page">
      <div className="sa-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>Tenant Management</h1>
          <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: 14 }}>Manage all CRM client accounts</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="sa-primary-btn modern" onClick={() => navigate('/super-admin/onboarding')}>
            <Plus size={16} /> Onboard Tenant
          </button>
          <button className="sa-btn-icon-modern" onClick={fetchTenants} title="Refresh">
            <Refresh size={16} />
          </button>
        </div>
      </div>

      <div className="sa-hero-stats">
        {[
          { label: 'Total', value: stats.total, bg: '#3b82f6', icon: <Building size={20} />, filter: '' },
          { label: 'Active', value: stats.active, bg: '#10b981', icon: <CheckCircle size={20} />, filter: 'active' },
          { label: 'Trial', value: stats.trial, bg: '#f59e0b', icon: <WarningTriangle size={20} />, filter: 'trial' },
          { label: 'Suspended', value: stats.suspended, bg: '#ef4444', icon: <Pause size={20} />, filter: 'suspended' },
          { label: 'Total Users', value: stats.users, bg: '#8b5cf6', icon: <User size={20} />, filter: '' },
        ].map((s, i) => (
          <div key={i} className={`sa-hero-stat ${statFilter === s.filter && s.filter ? 'active' : ''}`} onClick={() => s.filter !== undefined && setStatFilter(statFilter === s.filter ? '' : s.filter)}>
            <div className="sa-hero-stat-icon" style={{ background: s.bg }}>{s.icon}</div>
            <div className="sa-hero-stat-info">
              <div className="sa-hero-stat-value">{s.value}</div>
              <div className="sa-hero-stat-label">{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="sa-toolbar">
        <div className="sa-toolbar-left">
          <div className="sa-search-box modern">
            <Search size={16} />
            <input placeholder="Search by name, email, slug..." value={search} onChange={e => setSearch(e.target.value)} />
            {search && <button className="sa-search-clear" onClick={() => setSearch('')}><Xmark size={14} /></button>}
          </div>
          <select className="sa-filter-select modern" value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setStatFilter(''); }}>
            <option value="">All Status</option>
            <option value="active">Active</option>
            <option value="trial">Trial</option>
            <option value="suspended">Suspended</option>
          </select>
          <select className="sa-filter-select modern" value={sortBy} onChange={e => setSortBy(e.target.value)}>
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="name">Name A-Z</option>
            <option value="users">Most Users</option>
          </select>
        </div>
        <div className="sa-toolbar-right">
          <div className="sa-view-toggle">
            <button className={view === 'grid' ? 'active' : ''} onClick={() => setView('grid')}><ViewGrid size={16} /></button>
            <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}><List size={16} /></button>
          </div>
        </div>
      </div>

      {(statFilter || statusFilter || search) && (
        <div className="sa-results-bar">
          <span>{filtered.length} result{filtered.length !== 1 ? 's' : ''}</span>
          {(statFilter || statusFilter) && (
            <span className="sa-active-filter-chip">{statFilter || statusFilter} <button onClick={() => { setStatFilter(''); setStatusFilter(''); }}><Xmark size={10} /></button></span>
          )}
        </div>
      )}

      {loading ? (
        <div className="sa-loading-page">
          {[1,2,3].map(i => <div key={i} className="skeleton" style={{ height: view === 'grid' ? 200 : 56, borderRadius: 16 }} />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="sa-empty-state-modern">
          <Building size={48} />
          <p>{search || statusFilter ? 'No tenants match your filters' : 'No tenants yet'}</p>
          {!search && !statusFilter && <button className="sa-primary-btn modern" style={{ marginTop: 16 }} onClick={() => navigate('/super-admin/onboarding')}><Plus size={16} /> Create First Tenant</button>}
        </div>
      ) : view === 'grid' ? (
        <div className="sa-tenant-grid">
          {filtered.map(t => {
            const moduleCount = (() => { try { const s = typeof t.settings === 'string' ? JSON.parse(t.settings || '{}') : (t.settings || {}); const m = s.allowed_modules; return Array.isArray(m) ? m.length : (typeof m === 'string' ? JSON.parse(m).length : 0); } catch { return 0; } })();
            return (
              <div key={t.id} className="sa-tenant-card" onClick={() => navigate(`/super-admin/tenants/${t.id}`)}>
                <div className="sa-tc-header">
                  <div className="sa-tc-avatar" style={{ background: avatarColor(t.name) }}>{(t.name || '?')[0].toUpperCase()}</div>
                  <div>
                    <div className="sa-tc-name">{t.name}</div>
                    <div className="sa-tc-slug">{t.slug || '\u2014'}</div>
                  </div>
                  <div className="sa-tc-status" style={{ background: statusBg[t.status] || '#f8fafc', color: statusColors[t.status] || '#94a3b8' }}>
                    <span className="sa-status-dot" style={{ background: statusColors[t.status] || '#94a3b8' }} />
                    {t.status}
                  </div>
                </div>
                <div className="sa-tc-body">
                  {t.email && <div className="sa-tc-email">{t.email}</div>}
                  <div className="sa-tc-metrics">
                    <div className="sa-tc-metric"><User size={14} /> <strong>{t.user_count || 0}</strong> users</div>
                    <div className="sa-tc-metric"><Package size={14} /> <strong>{moduleCount}</strong> modules</div>
                  </div>
                </div>
                <div className="sa-tc-footer" onClick={e => e.stopPropagation()}>
                  <button className="sa-tc-action primary" onClick={() => navigate(`/super-admin/tenants/${t.id}`)}><Eye size={14} /> View</button>
                  <button className="sa-tc-action" onClick={() => impersonate(t.id)}><Key size={14} /> Login</button>
                  {t.status === 'active' ? (
                    <button className="sa-tc-action" onClick={() => toggleStatus(t, 'suspended')}><Pause size={14} /></button>
                  ) : (
                    <button className="sa-tc-action" onClick={() => toggleStatus(t, 'active')}><Play size={14} /></button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="sa-card" style={{ borderRadius: 16, overflow: 'hidden', border: '1.5px solid #e2e8f0' }}>
          <table className="sa-table modern">
            <thead>
              <tr>
                <th>Company</th>
                <th>Status</th>
                <th>Users</th>
                <th>Modules</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(t => {
                const moduleCount = (() => { try { const s = typeof t.settings === 'string' ? JSON.parse(t.settings || '{}') : (t.settings || {}); const m = s.allowed_modules; return Array.isArray(m) ? m.length : (typeof m === 'string' ? JSON.parse(m).length : 0); } catch { return 0; } })();
                return (
                  <tr key={t.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/super-admin/tenants/${t.id}`)}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div className="sa-tc-avatar" style={{ background: avatarColor(t.name), width: 36, height: 36, fontSize: 14, borderRadius: 10 }}>{(t.name || '?')[0].toUpperCase()}</div>
                        <div>
                          <div style={{ fontWeight: 600 }}>{t.name}</div>
                          <div className="sa-slug">{t.slug}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="sa-status-pill" style={{ background: statusBg[t.status], color: statusColors[t.status] }}>
                        <span className="sa-status-dot" style={{ background: statusColors[t.status] }} />
                        {t.status}
                      </span>
                    </td>
                    <td><span className="sa-user-pill"><User size={12} /> {t.user_count || 0}/{t.max_users || '\u221e'}</span></td>
                    <td><span className="sa-module-count"><Package size={12} /> {moduleCount}</span></td>
                    <td style={{ fontSize: 13, color: '#64748b' }}>{new Date(t.created_at).toLocaleDateString()}</td>
                    <td onClick={e => e.stopPropagation()}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="sa-btn-icon-modern" style={{ width: 32, height: 32 }} onClick={() => navigate(`/super-admin/tenants/${t.id}`)} title="View"><Eye size={14} /></button>
                        <button className="sa-btn-icon-modern" style={{ width: 32, height: 32 }} onClick={() => impersonate(t.id)} title="Login as Admin"><Key size={14} /></button>
                        {t.status === 'active' ? (
                          <button className="sa-btn-icon-modern" style={{ width: 32, height: 32, color: '#ef4444' }} onClick={() => toggleStatus(t, 'suspended')} title="Suspend"><Pause size={14} /></button>
                        ) : (
                          <button className="sa-btn-icon-modern" style={{ width: 32, height: 32, color: '#10b981' }} onClick={() => toggleStatus(t, 'active')} title="Activate"><Play size={14} /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default SuperAdminTenants;
