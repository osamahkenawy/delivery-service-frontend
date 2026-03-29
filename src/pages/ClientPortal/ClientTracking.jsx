/* ══════════════════════════════════════════════════════════════
 * ClientTracking.jsx — Public-Style Tracking Page for Merchants
 * ══════════════════════════════════════════════════════════════ */
import { useState } from 'react';
import { Search, Package, MapPin, Calendar, Truck, Box } from 'iconoir-react';
import './ClientPages.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

const STATUS_STEPS = ['pending', 'confirmed', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered'];
const STATUS_LABELS = {
  pending:          'Pending',
  confirmed:        'Confirmed',
  accepted:         'Accepted',
  picked_up:        'Picked Up',
  in_transit:       'In Transit',
  out_for_delivery: 'Out for Delivery',
  delivered:        'Delivered',
  failed:           'Failed',
  returned:         'Returned',
  cancelled:        'Cancelled',
};

export default function ClientTracking() {
  const [query, setQuery]       = useState('');
  const [result, setResult]     = useState(null);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');

  const token = localStorage.getItem('crm_token');
  const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };

  const handleTrack = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    setError(''); setResult(null); setLoading(true);

    try {
      const res = await fetch(`${API_URL}/client-portal/tracking/${encodeURIComponent(query.trim())}`, {
        headers, credentials: 'include',
      });
      if (res.status === 401) { window.location.href = '/merchant/login'; return; }
      const data = await res.json();
      if (data.success) setResult(data.data);
      else setError(data.message || 'Order not found');
    } catch { setError('Tracking failed'); }
    setLoading(false);
  };

  const currentStep = result ? STATUS_STEPS.indexOf(result.status) : -1;

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title">Track Shipment</h1>
      </div>

      {/* Search */}
      <div className="cp-card" style={{ maxWidth: 600 }}>
        <form onSubmit={handleTrack} className="cp-tracking-form">
          <div className="cp-tracking-input-wrap">
            <Search width={18} height={18} />
            <input
              type="text"
              className="cp-form-input"
              placeholder="Enter order number, tracking token, or package barcode..."
              value={query}
              onChange={e => setQuery(e.target.value)}
              style={{ paddingLeft: 40 }}
            />
          </div>
          <button type="submit" className="cp-btn cp-btn-primary" disabled={loading}>
            {loading ? <span className="cp-spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> : 'Track'}
          </button>
        </form>
        {error && <p className="cp-error-text" style={{ marginTop: 12 }}>{error}</p>}
      </div>

      {/* Result */}
      {result && (
        <div className="cp-tracking-result" style={{ marginTop: 24 }}>
          {/* Header */}
          <div className="cp-card">
            <div className="cp-tracking-header">
              <div>
                <h3 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
                  <Package width={18} height={18} style={{ marginRight: 6, verticalAlign: -3 }} />
                  {result.order_number}
                </h3>
                <p className="cp-detail-sub" style={{ marginTop: 4 }}>
                  {result.tracking_token && `Tracking: ${result.tracking_token}`}
                </p>
              </div>
              <span className={`cp-status-badge status-${result.status}`}>
                {STATUS_LABELS[result.status] || result.status}
              </span>
            </div>
          </div>

          {/* Progress Steps */}
          {!['cancelled', 'returned', 'failed'].includes(result.status) && (
            <div className="cp-card" style={{ marginTop: 16 }}>
              <h4 className="cp-card-title">Shipment Progress</h4>
              <div className="cp-progress-track">
                {STATUS_STEPS.map((step, i) => (
                  <div key={step} className={`cp-progress-step ${i <= currentStep ? 'cp-step-active' : ''} ${i === currentStep ? 'cp-step-current' : ''}`}>
                    <div className="cp-step-dot" />
                    <span className="cp-step-label">{STATUS_LABELS[step]}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Details */}
          <div className="cp-detail-grid" style={{ marginTop: 16 }}>
            <div className="cp-card">
              <h4 className="cp-card-title"><MapPin width={16} height={16} /> Recipient</h4>
              <p style={{ fontWeight: 600 }}>{result.recipient_name}</p>
              <p className="cp-detail-sub">{result.recipient_phone}</p>
              <p className="cp-detail-sub">{result.recipient_address}</p>
              {result.recipient_emirate && <p className="cp-detail-sub">{result.recipient_area}, {result.recipient_emirate}</p>}
            </div>
            <div className="cp-card">
              <h4 className="cp-card-title"><Truck width={16} height={16} /> Shipment</h4>
              <p className="cp-detail-sub"><Calendar width={14} height={14} style={{ verticalAlign: -2 }} /> Created: {new Date(result.created_at).toLocaleDateString()}</p>
              {result.delivered_at && <p className="cp-detail-sub">Delivered: {new Date(result.delivered_at).toLocaleDateString()}</p>}
              <p className="cp-detail-sub"><Box width={14} height={14} style={{ verticalAlign: -2 }} /> {result.description || 'Package'}</p>
            </div>
          </div>

          {/* Packages */}
          {result.packages?.length > 0 && (
            <div className="cp-card" style={{ marginTop: 16 }}>
              <h4 className="cp-card-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span><Package width={16} height={16} /> Packages</span>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#f97316', background: '#fff7ed', padding: '2px 10px', borderRadius: 10 }}>
                  {result.packages.filter(p => p.status === 'delivered').length}/{result.packages.length}
                </span>
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
                {result.packages.map((pkg, idx) => {
                  const STATUS_COLORS_MAP = {
                    pending: '#94a3b8', confirmed: '#2563eb', assigned: '#7c3aed',
                    picked_up: '#be185d', in_transit: '#0369a1', delivered: '#16a34a',
                    failed: '#dc2626', returned: '#ea580c', cancelled: '#64748b', created: '#94a3b8',
                  };
                  const pkgColor = STATUS_COLORS_MAP[pkg.status] || '#94a3b8';
                  return (
                    <div key={pkg.id || idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: '#f8fafc', borderRadius: 10, border: '1px solid #f1f5f9' }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13, fontFamily: 'monospace', color: '#1e293b' }}>{pkg.barcode}</div>
                        <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                          {pkg.description || `Package #${pkg.sequence}`}
                          {pkg.weight ? ` · ${pkg.weight} kg` : ''}
                        </div>
                      </div>
                      <span style={{ padding: '3px 10px', borderRadius: 8, fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: '#fff', background: pkgColor }}>
                        {STATUS_LABELS[pkg.status] || pkg.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
