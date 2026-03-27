import { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Building, Search, Plus, Eye, EditPencil, User, Package,
  Refresh, Play, Pause, Key, Xmark, WarningTriangle,
  CheckCircle, ViewGrid, List, Calendar, ArrowUp, ArrowDown,
  StatsReport, Activity
} from 'iconoir-react';
import avatarPlaceholder from '../../assets/images/TrasealloLogos/avatar-placeholder.png';
import { useSAToast } from './SAToastContext';
import './SuperAdminModern.css';

const API = import.meta.env.VITE_API_URL || '/api';

const statusColors = { active: '#10b981', inactive: '#6b7280', suspended: '#ef4444', trial: '#f59e0b' };
const statusBg    = { active: '#ecfdf5', inactive: '#f3f4f6', suspended: '#fef2f2', trial: '#fffbeb' };

const avatarColor = (name = '') => {
  const colors = ['#244066','#f94c29','#2d5a8c','#3a7bc8','#1a2f4d','#e0380f','#4a7fa5','#c94420','#1e4d7a'];
  let h = 0; for (const c of name) h = c.charCodeAt(0) + ((h << 5) - h);
  return colors[Math.abs(h) % colors.length];
};

const SuperAdminTenants = () => {
  const showToast = useSAToast();
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState('desc');
  const [viewMode, setViewMode] = useState('grid');

  const fetchTenants = useCallback(async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem('superAdminToken');
      const r = await fetch(`${API}/super-admin/tenants`, { headers: { Authorization: `Bearer ${token}` } });
      const d = await r.json();
      setTenants(d.tenants || d.data || []);
    } catch { setTenants([]); showToast('Failed to load tenants', 'error'); }
    setLoading(false);
  }, []);

  useEffect(() => { fetchTenants(); }, [fetchTenants]);

  /* derived stats */
  const stats = useMemo(() => {
    const total = tenants.length;
    const active = tenants.filter(t => t.status === 'active').length;
    const trial  = tenants.filter(t => t.status === 'trial').length;
    const susp   = tenants.filter(t => t.status === 'suspended').length;
    return { total, active, trial, suspended: susp };
  }, [tenants]);

  /* filtered + sorted list */
  const filtered = useMemo(() => {
    let list = [...tenants];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(t => (t.name||t.company_name||'').toLowerCase().includes(q) || (t.domain||'').toLowerCase().includes(q) || (t.email||'').toLowerCase().includes(q));
    }
    if (statusFilter !== 'all') list = list.filter(t => t.status === statusFilter);
    list.sort((a, b) => {
      const av = a[sortBy] || '', bv = b[sortBy] || '';
      return sortDir === 'asc' ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1);
    });
    return list;
  }, [tenants, search, statusFilter, sortBy, sortDir]);

  const toggleSort = field => {
    if (sortBy === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortBy(field); setSortDir('asc'); }
  };

  const toggleStatus = async (id, current) => {
    const newStatus = current === 'active' ? 'suspended' : 'active';
    const action = newStatus === 'active' ? 'activate' : 'pause';
    if (newStatus === 'suspended' && !confirm('Pause this tenant? All their users will be deactivated.')) return;
    try {
      const token = localStorage.getItem('superAdminToken');
      const r = await fetch(`${API}/super-admin/tenants/${id}/toggle-status`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      });
      const d = await r.json();
      if (r.ok && d.success) {
        showToast(d.message || `Tenant ${action}d successfully`);
        fetchTenants();
      } else {
        showToast(d.error || d.message || `Failed to ${action} tenant`, 'error');
      }
    } catch (err) {
      showToast(`Failed to ${action} tenant`, 'error');
    }
  };

  /* ---- Render ---- */
  if (loading) return (
    <div className="sa-modern-page">
      <div className="sa-skeleton-grid">
        {[...Array(6)].map((_, i) => <div key={i} className="sa-skeleton-card" />)}
      </div>
    </div>
  );

  return (
    <div className="sa-modern-page">
      {/* Page Header */}
      <div className="sa-page-header-row">
        <div>
          <h1 className="sa-page-title">Tenants</h1>
          <p className="sa-page-subtitle">Manage all platform tenants and their subscriptions</p>
        </div>
        <div className="sa-header-actions">
          <button className="sa-btn sa-btn-outline" onClick={fetchTenants}><Refresh size={16} /> Refresh</button>
          <Link to="/super-admin/onboarding" className="sa-btn sa-btn-primary"><Plus size={16} /> New Tenant</Link>
        </div>
      </div>

      {/* Stats Bar */}
      <div className="sa-stats-bar">
        <button className={`sa-stat-chip ${statusFilter==='all'?'active':''}`} onClick={() => setStatusFilter('all')}>
          <Building size={18} /> <span className="sa-stat-number">{stats.total}</span> <span className="sa-stat-label">Total</span>
        </button>
        <button className={`sa-stat-chip green ${statusFilter==='active'?'active':''}`} onClick={() => setStatusFilter('active')}>
          <CheckCircle size={18} /> <span className="sa-stat-number">{stats.active}</span> <span className="sa-stat-label">Active</span>
        </button>
        <button className={`sa-stat-chip amber ${statusFilter==='trial'?'active':''}`} onClick={() => setStatusFilter('trial')}>
          <Activity size={18} /> <span className="sa-stat-number">{stats.trial}</span> <span className="sa-stat-label">Trial</span>
        </button>
        <button className={`sa-stat-chip red ${statusFilter==='suspended'?'active':''}`} onClick={() => setStatusFilter('suspended')}>
          <WarningTriangle size={18} /> <span className="sa-stat-number">{stats.suspended}</span> <span className="sa-stat-label">Suspended</span>
        </button>
      </div>

      {/* Toolbar */}
      <div className="sa-toolbar">
        <div className="sa-search-box">
          <Search size={18} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name, domain, email…" />
          {search && <button className="sa-search-clear" onClick={() => setSearch('')}><Xmark size={16} /></button>}
        </div>
        <div className="sa-toolbar-right">
          <select className="sa-select" value={sortBy} onChange={e => setSortBy(e.target.value)}>
            <option value="created_at">Date Created</option>
            <option value="company_name">Name</option>
            <option value="status">Status</option>
          </select>
          <button className="sa-sort-toggle" onClick={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')}>
            {sortDir === 'asc' ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
          </button>
          <div className="sa-view-toggle">
            <button className={viewMode==='grid'?'active':''} onClick={() => setViewMode('grid')}><ViewGrid size={18} /></button>
            <button className={viewMode==='table'?'active':''} onClick={() => setViewMode('table')}><List size={18} /></button>
          </div>
        </div>
      </div>

      {/* Content */}
      {filtered.length === 0 ? (
        <div className="sa-empty">
          <Building size={48} />
          <h3>No tenants found</h3>
          <p>{search || statusFilter !== 'all' ? 'Try adjusting your filters' : 'Onboard your first tenant to get started'}</p>
          {!search && statusFilter === 'all' && <Link to="/super-admin/onboarding" className="sa-btn sa-btn-primary"><Plus size={16} /> Onboard Tenant</Link>}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="sa-tenant-grid">
          {filtered.map(t => {
            const tName = t.name || t.company_name || '';
            const color = avatarColor(tName);
            const logoSrc = t.logo_url || avatarPlaceholder;
            return (
              <div key={t.id} className="sa-tenant-card">
                <div className="sa-card-header-strip" style={{ background: `linear-gradient(135deg, ${color}18, ${color}08)` }}>
                  <img className="sa-card-avatar-img" src={logoSrc} alt={tName || 'Tenant'} />
                  <span className="sa-status-pill" style={{ color: statusColors[t.status], background: statusBg[t.status] }}>{t.status}</span>
                </div>
                <div className="sa-card-body">
                  <h3 className="sa-card-name">{tName || 'Unnamed'}</h3>
                  <p className="sa-card-domain">{t.domain || '—'}</p>
                  <div className="sa-card-meta">
                    <span><User size={14} /> {t.user_count ?? 0} users</span>
                    <span><Package size={14} /> {t.module_count ?? 0} modules</span>
                  </div>
                  <div className="sa-card-date"><Calendar size={14} /> {t.created_at ? new Date(t.created_at).toLocaleDateString() : '—'}</div>
                </div>
                <div className="sa-card-actions">
                  <Link to={`/super-admin/tenants/${t.id}`} className="sa-btn-sm sa-btn-primary"><Eye size={14} /> View</Link>
                  <button className="sa-btn-sm sa-btn-outline" onClick={() => toggleStatus(t.id, t.status)}>
                    {t.status === 'active' ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Activate</>}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="sa-table-wrapper">
          <table className="sa-modern-table">
            <thead>
              <tr>
                <th onClick={() => toggleSort('company_name')} className="sortable">Company {sortBy==='company_name' && (sortDir==='asc'?'↑':'↓')}</th>
                <th>Domain</th>
                <th onClick={() => toggleSort('status')} className="sortable">Status {sortBy==='status' && (sortDir==='asc'?'↑':'↓')}</th>
                <th>Users</th>
                <th onClick={() => toggleSort('created_at')} className="sortable">Created {sortBy==='created_at' && (sortDir==='asc'?'↑':'↓')}</th>
                <th style={{textAlign:'right'}}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(t => (
                <tr key={t.id}>
                  <td>
                    <div className="sa-table-company">
                      <img className="sa-table-avatar-img" src={t.logo_url || avatarPlaceholder} alt={t.name || 'Tenant'} style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover' }} />
                      <span>{t.name || t.company_name || 'Unnamed'}</span>
                    </div>
                  </td>
                  <td>{t.domain || '—'}</td>
                  <td><span className="sa-status-pill" style={{ color: statusColors[t.status], background: statusBg[t.status] }}>{t.status}</span></td>
                  <td>{t.user_count ?? 0}</td>
                  <td>{t.created_at ? new Date(t.created_at).toLocaleDateString() : '—'}</td>
                  <td className="sa-table-actions">
                    <Link to={`/super-admin/tenants/${t.id}`} className="sa-btn-icon" title="View"><Eye size={16} /></Link>
                    <button className="sa-btn-icon" onClick={() => toggleStatus(t.id, t.status)} title={t.status==='active'?'Pause':'Activate'}>
                      {t.status==='active' ? <Pause size={16} /> : <Play size={16} />}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="sa-results-footer">
        Showing <strong>{filtered.length}</strong> of <strong>{tenants.length}</strong> tenants
      </div>
    </div>
  );
};

export default SuperAdminTenants;
