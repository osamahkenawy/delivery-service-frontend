import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Building, ArrowLeft, User, Package, Palette, Settings, Eye,
  CheckCircle, Xmark, Play, Pause, Key, Copy, EditPencil,
  WarningTriangle, Calendar, Mail, Globe, Phone, CreditCard
} from 'iconoir-react';
import './SuperAdmin.css';
import './SuperAdminModern.css';

const API = import.meta.env.VITE_API_URL || '/api';
const headers = () => ({ Authorization: `Bearer ${localStorage.getItem('superAdminToken')}`, 'Content-Type': 'application/json' });

const statusColors = { active: '#10b981', trial: '#f59e0b', suspended: '#ef4444', inactive: '#94a3b8' };

const SuperAdminTenantDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [tenant, setTenant] = useState(null);
  const [users, setUsers] = useState([]);
  const [modules, setModules] = useState([]);
  const [branding, setBranding] = useState(null);
  const [usage, setUsage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState('');

  useEffect(() => { fetchAll(); }, [id]);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [tRes, uRes, mRes] = await Promise.all([
        fetch(`${API}/super-admin/tenants/${id}`, { headers: headers() }),
        fetch(`${API}/super-admin/tenants/${id}/usage`, { headers: headers() }),
        fetch(`${API}/super-admin/modules`, { headers: headers() }),
      ]);
      if (tRes.ok) {
        const td = await tRes.json();
        const t = td.tenant || td;
        setTenant(t);
        setUsers(t.users || td.users || []);
      }
      if (uRes.ok) { const ud = await uRes.json(); setUsage(ud); }
      if (mRes.ok) { const md = await mRes.json(); setModules(Array.isArray(md) ? md : (md.modules || md.availableModules || [])); }
      // Try branding
      try {
        const bRes = await fetch(`${API}/super-admin/branding/${id}`, { headers: headers() });
        if (bRes.ok) { const bd = await bRes.json(); setBranding(bd.branding || bd); }
      } catch {}
    } catch (e) { console.error(e); }
    setLoading(false);
  };

  const showToast = (msg, type = 'success') => { setToast({ msg, type }); setTimeout(() => setToast(null), 3000); };
  const copyText = (text) => { navigator.clipboard.writeText(text); showToast('Copied!', 'info'); };

  const toggleStatus = async (newStatus) => {
    try {
      await fetch(`${API}/super-admin/tenants/${id}/toggle-status`, { method: 'POST', headers: headers(), body: JSON.stringify({ status: newStatus }) });
      showToast(`Tenant ${newStatus}`);
      fetchAll();
    } catch (e) { showToast('Failed', 'error'); }
  };

  const impersonate = async () => {
    try {
      const res = await fetch(`${API}/super-admin/tenants/${id}/impersonate`, { method: 'POST', headers: headers() });
      if (res.ok) {
        const d = await res.json();
        localStorage.setItem('crm_token', d.token);
        localStorage.setItem('crm_user', JSON.stringify(d.user));
        if (d.user?.tenant_id) localStorage.setItem('crm_tenant', JSON.stringify({ id: d.user.tenant_id }));
        window.open('/dashboard', '_blank');
      }
    } catch (e) { showToast('Failed', 'error'); }
  };

  const deleteTenant = async () => {
    try {
      const res = await fetch(`${API}/super-admin/tenants/${id}`, { method: 'DELETE', headers: headers() });
      if (res.ok) { showToast('Tenant deleted'); setTimeout(() => navigate('/super-admin/tenants'), 1000); }
      else { const d = await res.json(); showToast(d.error || 'Failed', 'error'); }
    } catch (e) { showToast('Failed', 'error'); }
  };

  if (loading) {
    return (
      <div className="sa-page">
        <div className="sa-loading-page">
          <div className="skeleton" style={{ height: 120, borderRadius: 18 }} />
          <div className="skeleton" style={{ height: 48, borderRadius: 12 }} />
          <div className="skeleton" style={{ height: 300, borderRadius: 16 }} />
        </div>
      </div>
    );
  }

  if (!tenant) {
    return (
      <div className="sa-page">
        <div className="sa-empty-page">
          <WarningTriangle size={48} />
          <h2>Tenant not found</h2>
          <button className="sa-primary-btn modern" onClick={() => navigate('/super-admin/tenants')}>Back to Tenants</button>
        </div>
      </div>
    );
  }

  const tenantSettings = typeof tenant.settings === 'string' ? JSON.parse(tenant.settings || '{}') : (tenant.settings || {});
  const allowedModules = (() => { try { const m = tenantSettings.allowed_modules; return Array.isArray(m) ? m : (typeof m === 'string' ? JSON.parse(m) : []); } catch { return []; } })();
  const usagePercent = tenant.max_users ? Math.min(100, Math.round(((tenant.user_count || users.length || 0) / tenant.max_users) * 100)) : 0;

  const TABS = [
    { key: 'overview', label: 'Overview', icon: <Eye size={15} /> },
    { key: 'users', label: 'Users', icon: <User size={15} />, count: users.length },
    { key: 'modules', label: 'Modules', icon: <Package size={15} />, count: allowedModules.length },
    { key: 'branding', label: 'Branding', icon: <Palette size={15} /> },
    { key: 'settings', label: 'Settings', icon: <Settings size={15} /> },
  ];

  return (
    <div className="sa-page">
      {toast && <div className={`sa-toast ${toast.type}`}>{toast.msg}</div>}

      <button className="sa-back-link" onClick={() => navigate('/super-admin/tenants')}>
        <ArrowLeft size={14} /> Back to Tenants
      </button>

      {/* Hero */}
      <div className="sa-detail-hero">
        <div className="sa-detail-avatar">{(tenant.name || '?')[0].toUpperCase()}</div>
        <div className="sa-detail-hero-content">
          <h1>{tenant.name}</h1>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 8 }}>
            <span className="sa-meta-chip" style={{ background: 'rgba(255,255,255,.15)', color: '#fff' }}>
              {tenant.status}
            </span>
            {tenant.slug && <span className="sa-meta-chip" style={{ background: 'rgba(255,255,255,.15)', color: '#fff' }}>{tenant.slug}</span>}
            {tenant.industry && <span className="sa-meta-chip" style={{ background: 'rgba(255,255,255,.15)', color: '#fff' }}>{tenant.industry}</span>}
          </div>
        </div>
        <div className="sa-detail-hero-actions">
          <button className="sa-btn-icon-modern" style={{ background: 'rgba(255,255,255,.15)', border: 'none', color: '#fff' }} onClick={impersonate} title="Login as Admin"><Key size={16} /></button>
          {tenant.status === 'active' ? (
            <button className="sa-btn-icon-modern" style={{ background: 'rgba(255,255,255,.15)', border: 'none', color: '#fff' }} onClick={() => toggleStatus('suspended')} title="Suspend"><Pause size={16} /></button>
          ) : (
            <button className="sa-btn-icon-modern" style={{ background: 'rgba(255,255,255,.15)', border: 'none', color: '#fff' }} onClick={() => toggleStatus('active')} title="Activate"><Play size={16} /></button>
          )}
        </div>
      </div>

      {/* Quick Stats */}
      <div className="sa-quick-stats">
        {[
          { label: 'Users', value: `${tenant.user_count || users.length || 0} / ${tenant.max_users || '\u221e'}`, pct: usagePercent, color: usagePercent > 80 ? '#ef4444' : '#3b82f6' },
          { label: 'Modules', value: allowedModules.length, pct: modules.length ? Math.round((allowedModules.length / modules.length) * 100) : 0, color: '#8b5cf6' },
          { label: 'Status', value: tenant.status, pct: tenant.status === 'active' ? 100 : tenant.status === 'trial' ? 50 : 10, color: statusColors[tenant.status] || '#94a3b8' },
          { label: 'Created', value: new Date(tenant.created_at).toLocaleDateString(), pct: 100, color: '#10b981' },
        ].map((s, i) => (
          <div key={i} className="sa-quick-stat">
            <label>{s.label}</label>
            <div className="value">{s.value}</div>
            <div className="sa-quick-stat-bar"><div className="sa-quick-stat-fill" style={{ width: `${s.pct}%`, background: s.color }} /></div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="sa-tabs-modern">
        {TABS.map(t => (
          <button key={t.key} className={`sa-tab-modern ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>
            {t.icon} {t.label}
            {t.count !== undefined && <span className="sa-tab-count">{t.count}</span>}
          </button>
        ))}
      </div>

      {/* Tab Content: Overview */}
      {tab === 'overview' && (
        <div className="sa-modern-card">
          <div className="sa-mc-header"><h3><Building size={18} /> Tenant Information</h3></div>
          <div className="sa-mc-body">
            <div className="sa-info-list modern">
              {[
                { icon: <Building size={14} />, label: 'Company', value: tenant.name },
                { icon: <Mail size={14} />, label: 'Email', value: tenant.email, copy: true },
                { icon: <Phone size={14} />, label: 'Phone', value: tenant.phone || '\u2014' },
                { icon: <Globe size={14} />, label: 'Domain', value: tenant.domain || tenant.slug || '\u2014', copy: !!tenant.domain },
                { icon: <CreditCard size={14} />, label: 'Plan', value: tenant.plan || tenantSettings.plan || 'Default' },
                { icon: <Calendar size={14} />, label: 'Created', value: new Date(tenant.created_at).toLocaleString() },
                { icon: <User size={14} />, label: 'Max Users', value: tenant.max_users || '\u221e' },
              ].map((row, i) => (
                <div key={i} className="sa-info-row modern">
                  <div className="sa-info-icon">{row.icon}</div>
                  <label>{row.label}</label>
                  <span style={{ flex: 1 }}>{row.value}</span>
                  {row.copy && <button className="sa-copy-btn" onClick={() => copyText(String(row.value))}><Copy size={14} /></button>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab Content: Users */}
      {tab === 'users' && (
        <div className="sa-modern-card">
          <div className="sa-mc-header">
            <h3><User size={18} /> Users ({users.length})</h3>
            <div className="sa-sub-meter" style={{ margin: 0, minWidth: 200 }}>
              <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>{users.length} / {tenant.max_users || '\u221e'} users ({usagePercent}%)</div>
              <div className="sa-sub-meter-bar"><div className="sa-sub-meter-fill" style={{ width: `${usagePercent}%`, background: usagePercent > 80 ? '#ef4444' : '#3b82f6' }} /></div>
            </div>
          </div>
          <div className="sa-mc-body" style={{ padding: 0 }}>
            {users.length > 0 ? (
              <table className="sa-table modern">
                <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
                <tbody>
                  {users.map((u, i) => (
                    <tr key={i}>
                      <td style={{ fontWeight: 600 }}>{u.name || u.username}</td>
                      <td style={{ color: '#64748b' }}>{u.email}</td>
                      <td><span className="sa-role-pill">{u.role || 'user'}</span></td>
                      <td>
                        <span className="sa-status-pill" style={{ background: u.status === 'active' || u.is_active ? '#ecfdf5' : '#fef2f2', color: u.status === 'active' || u.is_active ? '#10b981' : '#ef4444' }}>
                          <span className="sa-status-dot" style={{ background: u.status === 'active' || u.is_active ? '#10b981' : '#ef4444' }} />
                          {u.status === 'active' || u.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="sa-empty-state-inline"><User size={32} /><p>No users found</p></div>
            )}
          </div>
        </div>
      )}

      {/* Tab Content: Modules */}
      {tab === 'modules' && (
        <div className="sa-modern-card">
          <div className="sa-mc-header">
            <h3><Package size={18} /> Active Modules ({allowedModules.length})</h3>
          </div>
          <div className="sa-mc-body">
            {allowedModules.length > 0 ? (
              <div className="sa-modules-visual-grid">
                {allowedModules.map((modId, i) => {
                  const mod = modules.find(m => m.id === modId || m.key === modId);
                  return (
                    <div key={i} className="sa-module-visual-card">
                      <div className="icon" style={{ background: '#eef2ff', color: '#3b82f6' }}><Package size={16} /></div>
                      <span>{mod?.name || modId}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="sa-empty-state-inline"><Package size={32} /><p>No modules enabled</p></div>
            )}
          </div>
        </div>
      )}

      {/* Tab Content: Branding */}
      {tab === 'branding' && (
        <div className="sa-modern-card">
          <div className="sa-mc-header"><h3><Palette size={18} /> Branding</h3></div>
          <div className="sa-mc-body">
            {branding ? (
              <>
                <div className="sa-branding-preview" style={{
                  background: `linear-gradient(135deg, ${branding.primary_color || '#244066'} 0%, ${branding.secondary_color || '#1a2f4d'} 100%)`
                }}>
                  <span style={{ color: '#fff', fontWeight: 700, fontSize: 20, fontFamily: branding.font_family || 'Inter' }}>{tenant.name}</span>
                  {branding.accent_color && <div style={{ background: branding.accent_color, color: '#fff', padding: '6px 16px', borderRadius: 8, fontSize: 13 }}>Accent</div>}
                </div>
                <div className="sa-branding-colors">
                  {[
                    { label: 'Primary', color: branding.primary_color },
                    { label: 'Secondary', color: branding.secondary_color },
                    { label: 'Accent', color: branding.accent_color },
                    { label: 'Sidebar', color: branding.sidebar_color },
                  ].filter(c => c.color).map((c, i) => (
                    <div key={i} className="sa-branding-color-chip">
                      <div className="swatch" style={{ background: c.color }} />
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 600 }}>{c.label}</div>
                        <div style={{ fontSize: 11, color: '#94a3b8' }}>{c.color}</div>
                      </div>
                    </div>
                  ))}
                </div>
                {branding.font_family && <div style={{ marginTop: 12, fontSize: 13, color: '#64748b' }}>Font: <strong>{branding.font_family}</strong></div>}
              </>
            ) : (
              <div className="sa-empty-state-inline"><Palette size={32} /><p>No branding configured</p></div>
            )}
          </div>
        </div>
      )}

      {/* Tab Content: Settings */}
      {tab === 'settings' && (
        <>
          <div className="sa-modern-card">
            <div className="sa-mc-header"><h3><Settings size={18} /> Subscription</h3></div>
            <div className="sa-mc-body">
              <div className="sa-sub-plan-badge">{tenant.plan || tenantSettings.plan || 'Default Plan'}</div>
              <div className="sa-sub-meter" style={{ marginTop: 16 }}>
                <div style={{ fontSize: 13, color: '#64748b' }}>User capacity: {tenant.user_count || users.length || 0} / {tenant.max_users || '\u221e'}</div>
                <div className="sa-sub-meter-bar"><div className="sa-sub-meter-fill" style={{ width: `${usagePercent}%`, background: usagePercent > 80 ? '#ef4444' : '#3b82f6' }} /></div>
              </div>
            </div>
          </div>

          <div className="sa-danger-zone">
            <h3><WarningTriangle size={16} /> Danger Zone</h3>
            <div className="sa-danger-row">
              <div>
                <strong>Suspend Tenant</strong>
                <p>Temporarily disable access for all users</p>
              </div>
              {tenant.status === 'active' ? (
                <button className="sa-btn secondary modern" style={{ color: '#f59e0b', borderColor: '#fcd34d' }} onClick={() => toggleStatus('suspended')}>
                  <Pause size={14} /> Suspend
                </button>
              ) : (
                <button className="sa-btn secondary modern" style={{ color: '#10b981', borderColor: '#6ee7b7' }} onClick={() => toggleStatus('active')}>
                  <Play size={14} /> Activate
                </button>
              )}
            </div>
            <div className="sa-danger-row">
              <div>
                <strong>Delete Tenant</strong>
                <p>Permanently remove this tenant and all data</p>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
                <input
                  className="sa-input modern"
                  style={{ width: 200, fontSize: 13 }}
                  placeholder={`Type "${tenant.name}" to confirm`}
                  value={deleteConfirm}
                  onChange={e => setDeleteConfirm(e.target.value)}
                />
                <button
                  className="sa-btn secondary modern"
                  style={{ color: '#ef4444', borderColor: '#fca5a5' }}
                  disabled={deleteConfirm !== tenant.name}
                  onClick={deleteTenant}
                >
                  <WarningTriangle size={14} /> Delete Forever
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default SuperAdminTenantDetail;
