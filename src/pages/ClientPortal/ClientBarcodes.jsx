/* ══════════════════════════════════════════════════════════════
 * ClientBarcodes.jsx — Pre-Generate Barcodes + Package Barcodes
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useCallback } from 'react';
import { Barcode, Plus, Copy, Check, Package, NavArrowDown, NavArrowRight } from 'iconoir-react';
import './ClientPages.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

const STATUS_COLORS = {
  pending: '#94a3b8', confirmed: '#2563eb', assigned: '#7c3aed', created: '#94a3b8',
  picked_up: '#be185d', in_transit: '#0369a1', delivered: '#16a34a',
  failed: '#dc2626', returned: '#ea580c', cancelled: '#64748b',
};

export default function ClientBarcodes() {
  const [barcodes, setBarcodes]           = useState([]);
  const [packages, setPackages]           = useState([]);
  const [loading, setLoading]             = useState(true);
  const [generating, setGenerating]       = useState(false);
  const [count, setCount]                 = useState(10);
  const [copiedId, setCopiedId]           = useState(null);
  const [tab, setTab]                     = useState('tokens');
  const [expandedOrder, setExpandedOrder] = useState(null);

  const token = localStorage.getItem('crm_token');
  const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };

  const fetchBarcodes = useCallback(async () => {
    setLoading(true);
    try {
      const [tokRes, pkgRes] = await Promise.all([
        fetch(`${API_URL}/client-portal/pre-generated`, { headers, credentials: 'include' }),
        fetch(`${API_URL}/client-portal/my-packages`, { headers, credentials: 'include' }),
      ]);
      if (tokRes.status === 401) { window.location.href = '/merchant/login'; return; }
      const tokData = await tokRes.json();
      if (tokData.success) setBarcodes(tokData.data || []);
      const pkgData = await pkgRes.json();
      if (pkgData.success) setPackages(pkgData.data || []);
    } catch { /* ignore */ }
    setLoading(false);
  }, []);

  useEffect(() => { fetchBarcodes(); }, [fetchBarcodes]);

  const generate = async () => {
    setGenerating(true);
    try {
      const res = await fetch(`${API_URL}/client-portal/pre-generate`, {
        method: 'POST', headers, credentials: 'include',
        body: JSON.stringify({ count }),
      });
      if (res.status === 401) { window.location.href = '/merchant/login'; return; }
      const data = await res.json();
      if (data.success) fetchBarcodes();
    } catch { /* ignore */ }
    setGenerating(false);
  };

  const copyToClipboard = (text, id) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const available = barcodes.filter(b => !b.is_used);
  const used      = barcodes.filter(b => b.is_used);

  const packagesByOrder = packages.reduce((acc, pkg) => {
    const key = pkg.order_number || 'unknown';
    if (!acc[key]) acc[key] = { order_number: key, order_tracking_token: pkg.order_tracking_token, packages: [] };
    acc[key].packages.push(pkg);
    return acc;
  }, {});
  const orderGroups = Object.values(packagesByOrder);

  if (loading) return <div className="cp-loading"><span className="cp-spinner" /><p>Loading barcodes...</p></div>;

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title"><Barcode width={24} height={24} /> Barcodes & Tokens</h1>
      </div>

      {/* Tab Switcher */}
      <div className="cp-tab-bar">
        <button
          className={`cp-btn ${tab === 'tokens' ? 'cp-btn-primary' : 'cp-btn-outline'}`}
          onClick={() => setTab('tokens')}
        >
          <Barcode width={16} height={16} /> Pre-Generated Tokens
        </button>
        <button
          className={`cp-btn ${tab === 'packages' ? 'cp-btn-primary' : 'cp-btn-outline'}`}
          onClick={() => setTab('packages')}
        >
          <Package width={16} height={16} /> Package Barcodes
          {packages.length > 0 && (
            <span className="cp-badge cp-badge-muted" style={{ marginLeft: 6 }}>
              {packages.length}
            </span>
          )}
        </button>
      </div>

      {/* ─── TAB: Pre-Generated Tokens ─── */}
      {tab === 'tokens' && (
        <>
          {/* Generator Card */}
          <div className="cp-card" style={{ maxWidth: 520 }}>
            <h3 className="cp-card-title"><Barcode width={18} height={18} /> Generate Barcodes</h3>
            <p className="cp-detail-sub" style={{ marginBottom: 16 }}>
              Pre-generate tracking tokens you can print and attach to parcels before creating orders.
            </p>
            <div className="cp-filters-bar" style={{ marginBottom: 0 }}>
              <input
                type="number"
                min="1"
                max="100"
                value={count}
                onChange={e => setCount(+e.target.value)}
                className="cp-form-input"
                style={{ width: 100 }}
              />
              <button className="cp-btn cp-btn-primary" onClick={generate} disabled={generating}>
                {generating
                  ? <span className="cp-spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />
                  : <><Plus width={16} height={16} /> Generate</>
                }
              </button>
            </div>
          </div>

          {/* Available tokens */}
          <div className="cp-card" style={{ marginTop: 20 }}>
            <h3 className="cp-card-title">
              Available Tokens
              <span className="cp-badge cp-badge-success" style={{ marginLeft: 8 }}>{available.length}</span>
            </h3>
            {available.length === 0 ? (
              <p className="cp-detail-sub">No available tokens. Generate some above.</p>
            ) : (
              <div className="cp-barcode-grid">
                {available.map(b => (
                  <div key={b.id} className="cp-barcode-item">
                    <code className="cp-barcode-token">{b.tracking_token}</code>
                    <button className="cp-btn-icon" title="Copy" onClick={() => copyToClipboard(b.tracking_token, b.id)}>
                      {copiedId === b.id
                        ? <Check width={14} height={14} style={{ color: '#22c55e' }} />
                        : <Copy width={14} height={14} />}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Used tokens */}
          {used.length > 0 && (
            <div className="cp-card" style={{ marginTop: 20 }}>
              <h3 className="cp-card-title">
                Used Tokens
                <span className="cp-badge cp-badge-muted" style={{ marginLeft: 8 }}>{used.length}</span>
              </h3>
              <div className="cp-barcode-grid">
                {used.map(b => (
                  <div key={b.id} className="cp-barcode-item cp-barcode-used">
                    <code className="cp-barcode-token">{b.tracking_token}</code>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {b.order_number && (
                        <small className="cp-cell-sub">→ {b.order_number}</small>
                      )}
                      {b.total_packages > 1 && (
                        <span className="cp-badge cp-badge-warning">{b.total_packages} pkgs</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* ─── TAB: Package Barcodes ─── */}
      {tab === 'packages' && (
        orderGroups.length === 0 ? (
          <div className="cp-card">
            <div className="cp-empty">
              <Package width={40} height={40} />
              <p>No package barcodes yet. Packages are created automatically when you create orders.</p>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {orderGroups.map(g => {
              const isExpanded    = expandedOrder === g.order_number;
              const deliveredCount = g.packages.filter(p => p.status === 'delivered').length;
              return (
                <div key={g.order_number} className="cp-card" style={{ padding: 0, overflow: 'hidden' }}>
                  <div
                    className="cp-recent-header"
                    style={{ cursor: 'pointer', background: isExpanded ? '#f8fafc' : 'transparent' }}
                    onClick={() => setExpandedOrder(isExpanded ? null : g.order_number)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {isExpanded
                        ? <NavArrowDown width={16} height={16} />
                        : <NavArrowRight width={16} height={16} />}
                      <span className="cp-order-num">{g.order_number}</span>
                      <span className="cp-cell-sub">{g.order_tracking_token}</span>
                    </div>
                    <span className="cp-badge cp-badge-warning">
                      {deliveredCount}/{g.packages.length} delivered
                    </span>
                  </div>

                  {isExpanded && (
                    <div style={{ padding: '0 18px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {g.packages.map(pkg => {
                        const copyKey = `pkg-${pkg.id}`;
                        const pkgColor = STATUS_COLORS[pkg.status] || '#94a3b8';
                        return (
                          <div key={pkg.id} className="cp-barcode-item" style={{ padding: '10px 14px', borderRadius: 10 }}>
                            <div style={{ flex: 1 }}>
                              <div className="cp-filters-bar" style={{ margin: 0, gap: 8 }}>
                                <code className="cp-order-num">{pkg.barcode}</code>
                                <button
                                  className="cp-btn-icon"
                                  title="Copy barcode"
                                  onClick={() => copyToClipboard(pkg.barcode, copyKey)}
                                >
                                  {copiedId === copyKey
                                    ? <Check width={12} height={12} style={{ color: '#22c55e' }} />
                                    : <Copy width={12} height={12} />}
                                </button>
                              </div>
                              <p className="cp-cell-sub" style={{ marginTop: 2 }}>
                                {pkg.description || `Package #${pkg.sequence}`}
                                {pkg.weight_kg ? ` · ${pkg.weight_kg} kg` : ''}
                              </p>
                            </div>
                            <span
                              className="cp-status-badge"
                              style={{ background: pkgColor + '20', color: pkgColor, borderColor: pkgColor + '40' }}
                            >
                              {(pkg.status || 'pending').replace(/_/g, ' ')}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}
