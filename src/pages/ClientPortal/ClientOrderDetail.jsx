/* ══════════════════════════════════════════════════════════════
 * ClientOrderDetail.jsx — Single Order View with Timeline
 * Route: /merchant/orders/:id
 * Layout: header (number, status, actions) → failure alert → summary (tracking number,
 * progress) → two columns: delivery details, shipment, packages | payment, driver, timeline.
 * Styles: the cpo-* block in ClientPages.css (direction-aware; phone numbers, codes and
 * amounts stay left-to-right inside Arabic text).
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useContext } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Download, Xmark, Copy, CheckCircle, WarningTriangle, MapPin, Package, CreditCard, Truck, Clock, Phone, Page } from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import api from '../../lib/api';
import { shareViaWhatsApp, buildOrderMessage } from '../../lib/whatsapp';
import { regionDisplayName } from '../../lib/regions';
import { downloadPdf } from '../../lib/downloadPdf';
import Toast, { useToast } from '../../components/Toast';
import { useConfirm } from '../../components/ConfirmDialog';
import './ClientPages.css';

/* ── WhatsApp SVG Icon ── */
const WhatsAppIcon = ({ width = 16, height = 16, color = 'currentColor' }) => (
  <svg width={width} height={height} viewBox="0 0 24 24" fill={color} aria-hidden="true" focusable="false">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
);

const STATUS_COLORS = {
  pending: '#f59e0b', confirmed: '#3b82f6', pickup_assigned: '#a855f7', assigned: '#8b5cf6', accepted: '#1565C0', picked_up: '#6366f1',
  in_transit: '#0ea5e9', delivery_assigned: '#4f46e5', out_for_delivery: '#f97316', delivered: '#10b981', failed: '#ef4444', returned: '#f97316', cancelled: '#94a3b8',
};

// Progress bar steps (labels from trackingPublic.status.*, the words the recipient sees on the tracking page)
const STEPS = ['pending', 'assigned', 'picked_up', 'in_transit', 'delivered'];
const STEP_OF = { pending: 0, confirmed: 0, assigned: 1, accepted: 1, pickup_assigned: 1, picked_up: 2, in_transit: 3, delivery_assigned: 3, out_for_delivery: 3, delivered: 4 };
const ENDED = ['failed', 'returned', 'cancelled'];

/* One person on the order: name, phone (tap to call) with a WhatsApp share, address */
function Party({ title, icon, name, phone, address, place, shareTitle, onShare }) {
  const tel = phone ? String(phone).replace(/[^\d+]/g, '') : '';
  return (
    <div className="cpo-party">
      {title && <div className="cpo-party__head">{icon}<span>{title}</span></div>}
      <p className={`cpo-party__name${name ? '' : ' cpo-muted'}`}>{name || '—'}</p>
      {phone && (
        <div className="cpo-party__phone">
          <a className="cpo-tel" href={`tel:${tel}`}><Phone width={14} height={14} aria-hidden="true" /><bdi dir="ltr">{phone}</bdi></a>
          <button type="button" className="cpo-wa" onClick={onShare} title={shareTitle} aria-label={shareTitle}>
            <WhatsAppIcon width={15} height={15} color="#fff" />
          </button>
        </div>
      )}
      {address && <p className="cpo-party__addr">{address}</p>}
      {place && <p className="cpo-party__area">{place}</p>}
    </div>
  );
}

export default function ClientOrderDetail() {
  const { t, i18n } = useTranslation();
  // Dates and amounts follow the UI language but keep Latin digits
  const lang = String(i18n.language || 'en').split('-')[0];
  const locale = `${lang}-u-nu-latn`;
  const when = (d) => new Date(d).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const statusLabel = (s) => s && t(`statuses.${s}`, s.replace(/_/g, ' '));
  // Package-only stages get their own labels; order statuses come from statuses.*
  const pkgStatusLabel = (s) => {
    switch (s) {
      case 'created': return t('merchant.orderDetail.pkg_status_created', 'Created');
      case 'warehouse_in': return t('merchant.orderDetail.pkg_status_warehouse_in', 'At warehouse');
      case 'out_for_delivery': return t('merchant.orderDetail.pkg_status_out_for_delivery', 'Out for delivery');
      default: return statusLabel(s);
    }
  };
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const { tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const money = (v) => (v === null || v === undefined || v === ''
    ? '—'
    : `${cur} ${Number(v).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const { id } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get(`/client-portal/orders/${id}`);
        if (res.success) setOrder(res.data);
      } catch (err) {
        console.error('Failed to fetch order:', err);
      }
      setLoading(false);
    })();
  }, [id]);

  const cancelOrder = async () => {
    const ok = await confirm({
      title: t('merchant.orders.cancel_title', 'Cancel this order?'),
      message: t('merchant.orders.cancel_confirm', 'Order {{number}} will be cancelled and won’t be picked up.', { number: order?.order_number }),
      confirmLabel: t('merchant.orders.cancel_order', 'Cancel order'),
      cancelLabel: t('merchant.orders.keep_order', 'Keep order'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await api.delete(`/client-portal/orders/${id}`);
      if (res.success) navigate('/merchant/orders');
      else showToast(res.message || t('merchant.orders.cancel_failed', 'Couldn’t cancel the order.'), 'error');
    } catch {
      showToast(t('merchant.orders.cancel_failed', 'Couldn’t cancel the order.'), 'error');
    }
  };

  const downloadLabel = async () => {
    try {
      const r = await downloadPdf(`/client-portal/orders/${id}/label`, `label-${order?.order_number}.pdf`);
      if (!r.ok) showToast(r.message || t('merchant.orders.label_failed', 'Failed to generate label'), 'error');
    } catch { showToast(t('merchant.orders.label_failed', 'Failed to generate label'), 'error'); }
  };

  const copyTracking = async () => {
    try {
      await navigator.clipboard.writeText(order?.tracking_token || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast(t('merchant.orders.copy_failed', 'Couldn’t copy — select the tracking number and copy it manually.'), 'error');
    }
  };

  if (loading) return <div className="cp-loading"><div className="cp-spinner" /></div>;
  if (!order) return <div className="cp-page"><p>{t('common.not_found', 'Order not found')}</p></div>;

  const o = order;
  const share = (phone) => shareViaWhatsApp(phone, buildOrderMessage(o, t, window.location.origin, { showFee: false }));
  const place = (area, region) => [area, region && regionDisplayName(region, lang)].filter(Boolean).join(' · ');

  // Progress: an order that ended early (failed / returned / cancelled) stops at the last step it reached
  const ended = ENDED.includes(o.status);
  const reached = Math.max(0, ...[o.status, ...(o.timeline || []).map((x) => x.status)].map((s) => STEP_OF[s] ?? -1));
  const steps = ended ? [...STEPS.slice(0, reached + 1), o.status] : STEPS;
  const current = ended ? steps.length - 1 : (STEP_OF[o.status] ?? 0);

  const facts = [
    { label: t('common.type', 'Type'), value: o.order_type && t(`pricing.types.${o.order_type}`, o.order_type.replace(/_/g, ' ')) },
    { label: t('orders.drawer.category', 'Category'), value: o.category },
    { label: t('common.weight', 'Weight'), value: o.weight_kg ? t('merchant.tracking.weight_kg', '{{weight}} kg', { weight: o.weight_kg }) : null },
    { label: t('common.description', 'Description'), value: o.description, wide: true },
    { label: t('orders.drawer.special_instructions', 'Special Instructions'), value: o.special_instructions, wide: true },
  ].filter((f) => f.value);

  const packages = o.packages || [];
  const deliveredPkgs = packages.filter((p) => p.status === 'delivered').length;
  const timeline = [...(o.timeline || [])].reverse(); // newest first

  return (
    <div className="cp-page cpo">
      <div className="cpo-head">
        <div className="cpo-head__main">
          <Link to="/merchant/orders" className="cp-back-btn"
            title={t('merchant.back_to_orders', 'Back to orders')} aria-label={t('merchant.back_to_orders', 'Back to orders')}>
            <ArrowLeft width={18} height={18} aria-hidden="true" />
          </Link>
          <div className="cpo-head__text">
            <div className="cpo-head__title">
              <h1 className="cp-page-title"><bdi dir="ltr">{o.order_number}</bdi></h1>
              <span className={`cp-status-badge status-${o.status}`}>{statusLabel(o.status)}</span>
              {/* Over the credit limit, waiting for the courier's OK (release 1.8d-b2) */}
              {/* Not delivered after its tries or kept too long: it goes back to them (release 1.8d-c) */}
              {o.coming_back && <span className="cp-waiting-badge cp-back-badge" title={t('deliveryTries.portal_coming_back_note', 'We couldn’t deliver it, so we bring it back to you.')}>{t('deliveryTries.portal_coming_back', 'Coming back to you')}</span>}
              {o.waiting_ok && <span className="cp-waiting-badge" title={t('merchantCredit.portal_waiting_note', { company: tenant?.name || t('merchantPause.portal_your_courier', 'Your delivery company'), defaultValue: 'It gets a driver once {{company}} OKs it.' })}>{t('merchantCredit.portal_waiting', { company: tenant?.name || t('merchantPause.portal_your_courier', 'Your delivery company'), defaultValue: 'Waiting for {{company}}’s OK' })}</span>}
            </div>
            <div className="cpo-head__meta">
              <span><Clock width={14} height={14} aria-hidden="true" />{t('merchant.orderDetail.created_at', 'Created {{date}}', { date: when(o.created_at) })}</span>
              {o.delivered_at && (
                <span className="cpo-ok"><CheckCircle width={14} height={14} aria-hidden="true" />{t('merchant.orderDetail.delivered_at', 'Delivered {{date}}', { date: when(o.delivered_at) })}</span>
              )}
            </div>
          </div>
        </div>
        <div className="cpo-head__actions">
          <button type="button" className="cp-btn cp-btn-outline" onClick={downloadLabel}>
            <Download width={16} height={16} aria-hidden="true" /> {t('merchant.orders.downloadLabel', 'Label')}
          </button>
          {o.recipient_phone && (
            <button type="button" className="wa-share-btn" onClick={() => share(o.recipient_phone)} title={t('whatsapp.share_via_whatsapp', 'Share via WhatsApp')}>
              <WhatsAppIcon width={15} height={15} color="#fff" /> {t('whatsapp.share', 'Share')}
            </button>
          )}
          {['pending', 'confirmed'].includes(o.status) && (
            <button type="button" className="cp-btn cp-btn-danger" onClick={cancelOrder}>
              <Xmark width={16} height={16} aria-hidden="true" /> {t('merchant.orders.cancel', 'Cancel')}
            </button>
          )}
        </div>
      </div>

      {['failed', 'returned'].includes(o.status) && o.failure_reason && (
        <div className="cpo-alert" role="status">
          <WarningTriangle width={18} height={18} aria-hidden="true" />
          <div>
            <strong>{t(`trackingPublic.status.${o.status}`, statusLabel(o.status))}</strong>
            <span>{t('merchant.orders.failure_reason', 'Reason')}: {o.failure_reason}</span>
          </div>
        </div>
      )}

      <section className="cp-card cpo-summary">
        <div className="cpo-summary__ids">
          {o.tracking_token && (
            <div className="cpo-id">
              <span className="cpo-label">{t('orders.tracking_number', 'Tracking Number')}</span>
              <span className="cpo-id__row">
                <button type="button" className="cpo-copy" onClick={copyTracking} title={t('merchant.orders.copy_tracking', 'Copy tracking number')}>
                  <bdi dir="ltr" className="cpo-mono">{o.tracking_token}</bdi>
                  {copied ? <CheckCircle width={15} height={15} aria-hidden="true" /> : <Copy width={15} height={15} aria-hidden="true" />}
                </button>
                {copied && <span className="cpo-copied" role="status">{t('common.copied', 'Copied!')}</span>}
              </span>
            </div>
          )}
          {o.awb_number && (
            <div className="cpo-id">
              <span className="cpo-awb"><Page width={14} height={14} aria-hidden="true" />{t('merchant.orderDetail.awb', 'AWB: {{number}}', { number: o.awb_number })}</span>
            </div>
          )}
        </div>
        <div className="cp-progress-track cpo-track">
          {steps.map((s, i) => (
            <div key={s} className={[
              'cp-progress-step',
              i <= current && 'cp-step-active',
              i === current && 'cp-step-current',
              ended && i === current && `cpo-step--${s}`,
            ].filter(Boolean).join(' ')}>
              <div className="cp-step-dot" />
              <span className="cp-step-label">{t(`trackingPublic.status.${s}`, statusLabel(s))}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="cpo-grid">
        <div className="cpo-col">
          <section className="cp-card cpo-card">
            <h2 className="cp-card-title cpo-card-title"><MapPin width={18} height={18} aria-hidden="true" />{t('orders.drawer.delivery_details', 'Delivery Details')}</h2>
            <div className="cpo-parties">
              <Party
                title={t('merchant.createOrder.pickup_sender', 'Pickup (Sender)')}
                name={o.sender_name} phone={o.sender_phone} address={o.sender_address}
                shareTitle={t('merchant.orders.share_whatsapp_sender', 'Share with sender via WhatsApp')}
                onShare={() => share(o.sender_phone)}
              />
              <Party
                title={t('merchant.createOrder.delivery_recipient', 'Delivery (Recipient)')}
                name={o.recipient_name} phone={o.recipient_phone} address={o.recipient_address}
                place={place(o.recipient_area, o.recipient_emirate)}
                shareTitle={t('merchant.orders.share_whatsapp_recipient', 'Share with recipient via WhatsApp')}
                onShare={() => share(o.recipient_phone)}
              />
            </div>
          </section>

          {facts.length > 0 && (
            <section className="cp-card cpo-card">
              <h2 className="cp-card-title cpo-card-title"><Package width={18} height={18} aria-hidden="true" />{t('merchant.createOrder.shipment', 'Shipment Details')}</h2>
              <dl className="cpo-facts">
                {facts.map((f) => (
                  <div key={f.label} className={`cpo-fact${f.wide ? ' cpo-fact--wide' : ''}`}>
                    <dt>{f.label}</dt>
                    <dd>{f.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {packages.length > 0 && (
            <section className="cp-card cpo-card">
              <h2 className="cp-card-title cpo-card-title">
                <Package width={18} height={18} aria-hidden="true" />{t('orders.drawer.packages', 'Packages')}
                <span className="cpo-count">{t('orders.packages.delivered_count', '{{delivered}}/{{total}} delivered', { delivered: deliveredPkgs, total: packages.length })}</span>
              </h2>
              <ul className="cpo-pkgs">
                {packages.map((pkg, idx) => {
                  const weight = pkg.weight_kg ?? pkg.weight;
                  return (
                    <li key={pkg.id || idx} className="cpo-pkg">
                      <div className="cpo-pkg__main">
                        <bdi dir="ltr" className="cpo-mono cpo-pkg__code">{pkg.barcode}</bdi>
                        <span className="cpo-pkg__sub">
                          {pkg.description || t('orders.drawer.package_num', 'Package {{num}}', { num: pkg.sequence })}
                          {weight ? ` · ${t('merchant.tracking.weight_kg', '{{weight}} kg', { weight })}` : ''}
                        </span>
                      </div>
                      <span className={`cp-status-badge status-${pkg.status}`}>{pkgStatusLabel(pkg.status)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <aside className="cpo-col">
          <section className="cp-card cpo-card">
            <h2 className="cp-card-title cpo-card-title"><CreditCard width={18} height={18} aria-hidden="true" />{t('merchant.createOrder.payment', 'Payment')}</h2>
            <dl className="cpo-rows">
              <div>
                <dt>{t('reports.col.method', 'Method')}</dt>
                <dd><span className="cp-badge cp-badge-muted cpo-method">{o.payment_method && t(`dispatch.payment.${o.payment_method}`, o.payment_method)}</span></dd>
              </div>
              <div>
                <dt>{t('orders.drawer.delivery_fee', 'Delivery Fee')}</dt>
                <dd><bdi dir="ltr" className="cpo-money">{money(o.delivery_fee)}</bdi></dd>
              </div>
              {o.discount > 0 && (
                <div>
                  <dt>{t('common.discount', 'Discount')}</dt>
                  <dd><bdi dir="ltr" className="cpo-money">-{money(o.discount)}</bdi></dd>
                </div>
              )}
            </dl>
            {o.payment_method === 'cod' && (
              <div className="cpo-cod">
                <span>{t('orderDetail.fin.collect_cod', 'Collect from recipient (COD)')}</span>
                <strong><bdi dir="ltr" className="cpo-money">{money(o.cod_amount)}</bdi></strong>
              </div>
            )}
          </section>

          {o.driver_name && (
            <section className="cp-card cpo-card">
              <h2 className="cp-card-title cpo-card-title"><Truck width={18} height={18} aria-hidden="true" />{t('common.driver', 'Driver')}</h2>
              <Party
                name={o.driver_name} phone={o.driver_phone}
                shareTitle={t('merchant.orders.share_whatsapp_driver', 'Share with driver via WhatsApp')}
                onShare={() => share(o.driver_phone)}
              />
            </section>
          )}

          <section className="cp-card cpo-card">
            <h2 className="cp-card-title cpo-card-title"><Clock width={18} height={18} aria-hidden="true" />{t('orders.drawer.status_timeline', 'Status Timeline')}</h2>
            {timeline.length === 0 ? (
              <p className="cp-detail-sub">{t('orderDetail.no_history', 'No status history yet.')}</p>
            ) : (
              <ol className="cp-timeline cpo-timeline">
                {timeline.map((tl, i) => {
                  const color = STATUS_COLORS[tl.status] || '#94a3b8';
                  return (
                    <li key={i} className={`cp-timeline-item${i === 0 ? ' active' : ''}`}>
                      <span className="cp-timeline-dot" style={{ background: color, boxShadow: `0 0 0 2px ${i === 0 ? color : '#e2e8f0'}` }} />
                      <div className="cp-timeline-status">{statusLabel(tl.status)}</div>
                      {/* order_status_logs.note: e.g. "Delivery failed: customer not available" */}
                      {(tl.note || tl.notes) && <div className="cpo-tl-note">{tl.note || tl.notes}</div>}
                      <div className="cp-timeline-date">{when(tl.created_at)}</div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </aside>
      </div>
      <Toast toasts={toasts} />
      {confirmDialog}
    </div>
  );
}
