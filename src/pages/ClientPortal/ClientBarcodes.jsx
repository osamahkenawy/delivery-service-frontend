/* ══════════════════════════════════════════════════════════════
 * ClientBarcodes.jsx — Pre-Generate Barcodes + Package Barcodes
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Barcode, Plus, Copy, Check, Package, NavArrowDown, NavArrowRight, NavArrowLeft } from 'iconoir-react';
import Toast, { useToast } from '../../components/Toast';
import { isRtlLang } from '../../lib/rtl';
import './ClientPages.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

const STATUS_COLORS = {
  pending: '#94a3b8', confirmed: '#2563eb', assigned: '#7c3aed', created: '#94a3b8', pickup_assigned: '#7e22ce',
  picked_up: '#be185d', in_transit: '#0369a1', delivery_assigned: '#4338ca', out_for_delivery: '#c2410c', delivered: '#16a34a',
  failed: '#dc2626', returned: '#ea580c', cancelled: '#64748b',
};

export default function ClientBarcodes() {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const { toasts, showToast } = useToast();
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
    } catch {
      showToast(t('merchant.barcodes.load_failed', 'Couldn’t load your barcodes. Please refresh the page.'), 'error');
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      if (data.success) {
        showToast(t('merchant.barcodes.generated', '{{count}} barcodes generated', { count }));
        fetchBarcodes();
      } else {
        showToast(data.message || t('merchant.barcodes.generate_failed', 'Couldn’t generate barcodes. Please try again.'), 'error');
      }
    } catch {
      showToast(t('merchant.barcodes.generate_failed', 'Couldn’t generate barcodes. Please try again.'), 'error');
    }
    setGenerating(false);
  };

  const copyToClipboard = async (text, id) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      showToast(t('merchant.barcodes.copy_failed', 'Couldn’t copy — select the code and copy it manually.'), 'error');
    }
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

  if (loading) return <div className="cp-loading"><span className="cp-spinner" /><p>{t('merchant.barcodes.loading', 'Loading barcodes...')}</p><Toast toasts={toasts} /></div>;

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title"><Barcode width={24} height={24} /> {t('merchant.barcodes.page_title', 'Barcodes & Tokens')}</h1>
      </div>

      {/* Tab Switcher */}
      <div className="cp-tab-bar">
        <button
          className={`cp-btn ${tab === 'tokens' ? 'cp-btn-primary' : 'cp-btn-outline'}`}
          onClick={() => setTab('tokens')}
        >
          <Barcode width={16} height={16} /> {t('merchant.barcodes.tab_tokens', 'Pre-Generated Tokens')}
        </button>
        <button
          className={`cp-btn ${tab === 'packages' ? 'cp-btn-primary' : 'cp-btn-outline'}`}
          onClick={() => setTab('packages')}
        >
          <Package width={16} height={16} /> {t('merchant.barcodes.tab_packages', 'Package Barcodes')}
          {packages.length > 0 && (
            <span className="cp-badge cp-badge-muted" style={{ marginInlineStart: 6 }}>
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
            <h3 className="cp-card-title"><Barcode width={18} height={18} /> {t('merchant.barcodes.generate', 'Generate Barcodes')}</h3>
            <p className="cp-detail-sub" style={{ marginBottom: 16 }}>
              {t('merchant.barcodes.generateDesc', 'Pre-generate tracking tokens that you can print and attach to parcels before creating orders.')}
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
                  : <><Plus width={16} height={16} /> {t('common.generate', 'Generate')}</>
                }
              </button>
            </div>
          </div>

          {/* Available tokens */}
          <div className="cp-card" style={{ marginTop: 20 }}>
            <h3 className="cp-card-title">
              {t('merchant.barcodes.available', 'Available Tokens')}
              <span className="cp-badge cp-badge-success" style={{ marginInlineStart: 8 }}>{available.length}</span>
            </h3>
            {available.length === 0 ? (
              <p className="cp-detail-sub">{t('merchant.barcodes.no_available', 'No available tokens. Generate some above.')}</p>
            ) : (
              <div className="cp-barcode-grid">
                {available.map(b => (
                  <div key={b.id} className="cp-barcode-item">
                    <code className="cp-barcode-token">{b.tracking_token}</code>
                    <button type="button" className="cp-btn-icon"
                      title={copiedId === b.id ? t('common.copied', 'Copied!') : t('common.copy', 'Copy')}
                      aria-label={copiedId === b.id ? t('common.copied', 'Copied!') : `${t('common.copy', 'Copy')}: ${b.tracking_token}`}
                      onClick={() => copyToClipboard(b.tracking_token, b.id)}>
                      {copiedId === b.id
                        ? <Check width={14} height={14} aria-hidden="true" style={{ color: '#22c55e' }} />
                        : <Copy width={14} height={14} aria-hidden="true" />}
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
                {t('merchant.barcodes.used', 'Used Tokens')}
                <span className="cp-badge cp-badge-muted" style={{ marginInlineStart: 8 }}>{used.length}</span>
              </h3>
              <div className="cp-barcode-grid">
                {used.map(b => (
                  <div key={b.id} className="cp-barcode-item cp-barcode-used">
                    <code className="cp-barcode-token">{b.tracking_token}</code>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {b.order_number && (
                        <small className="cp-cell-sub">{isRTL ? '←' : '→'} {b.order_number}</small>
                      )}
                      {b.total_packages > 1 && (
                        <span className="cp-badge cp-badge-warning">{t('merchant.barcodes.packages_badge', '{{total}} pkgs', { total: b.total_packages })}</span>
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
              <p>{t('merchant.barcodes.no_packages', 'No package barcodes yet. Packages are created automatically when you create orders.')}</p>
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
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    style={{ cursor: 'pointer', background: isExpanded ? '#f8fafc' : 'transparent' }}
                    onClick={() => setExpandedOrder(isExpanded ? null : g.order_number)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedOrder(isExpanded ? null : g.order_number); }
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {isExpanded
                        ? <NavArrowDown width={16} height={16} aria-hidden="true" />
                        : isRTL
                          ? <NavArrowLeft width={16} height={16} aria-hidden="true" />
                          : <NavArrowRight width={16} height={16} aria-hidden="true" />}
                      <span className="cp-order-num">{g.order_number}</span>
                      <span className="cp-cell-sub">{g.order_tracking_token}</span>
                    </div>
                    <span className="cp-badge cp-badge-warning">
                      {t('orders.packages.delivered_count', '{{delivered}}/{{total}} delivered', { delivered: deliveredCount, total: g.packages.length })}
                    </span>
                  </div>

                  {isExpanded && (
                    <div style={{ padding: '0 18px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {g.packages.map(pkg => {
                        const copyKey = `pkg-${pkg.id}`;
                        const pkgColor = STATUS_COLORS[pkg.status] || '#94a3b8';
                        const pkgStatus = pkg.status || 'pending';
                        return (
                          <div key={pkg.id} className="cp-barcode-item" style={{ padding: '10px 14px', borderRadius: 10 }}>
                            <div style={{ flex: 1 }}>
                              <div className="cp-filters-bar" style={{ margin: 0, gap: 8 }}>
                                <code className="cp-order-num">{pkg.barcode}</code>
                                <button
                                  type="button"
                                  className="cp-btn-icon"
                                  title={copiedId === copyKey ? t('common.copied', 'Copied!') : t('merchant.barcodes.copy_barcode', 'Copy barcode')}
                                  aria-label={copiedId === copyKey ? t('common.copied', 'Copied!') : `${t('merchant.barcodes.copy_barcode', 'Copy barcode')}: ${pkg.barcode}`}
                                  onClick={() => copyToClipboard(pkg.barcode, copyKey)}
                                >
                                  {copiedId === copyKey
                                    ? <Check width={12} height={12} aria-hidden="true" style={{ color: '#22c55e' }} />
                                    : <Copy width={12} height={12} aria-hidden="true" />}
                                </button>
                              </div>
                              <p className="cp-cell-sub" style={{ marginTop: 2 }}>
                                {pkg.description || t('orders.packages.package_num', 'Package {{num}}', { num: pkg.sequence })}
                                {pkg.weight_kg ? ` · ${t('merchant.tracking.weight_kg', '{{weight}} kg', { weight: pkg.weight_kg })}` : ''}
                              </p>
                            </div>
                            <span
                              className="cp-status-badge"
                              style={{ background: pkgColor + '20', color: pkgColor, borderColor: pkgColor + '40' }}
                            >
                              {t(`statuses.${pkgStatus}`, pkgStatus.replace(/_/g, ' '))}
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
      <Toast toasts={toasts} />
    </div>
  );
}
