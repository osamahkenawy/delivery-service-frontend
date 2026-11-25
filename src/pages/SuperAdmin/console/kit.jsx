/**
 * Small kit for the super admin console (console.css): data loading, formatting and the shared pieces of the
 * Figma frames (page header, card, tabs, chips, buttons, empty and error states, dialogs).
 */
import { useCallback, useEffect, useRef, useState, createContext, useContext } from 'react';
import { Link } from 'react-router-dom';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

/** fetch against /api/super-admin with the super admin token. Throws an Error with the server's message. */
export async function api(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(`${API_BASE_URL}/super-admin${path}`, {
    method,
    signal,
    headers: {
      Authorization: `Bearer ${localStorage.getItem('superAdminToken') || ''}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok || data?.success === false) {
    const err = new Error(data?.error || data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/** Load a path; reloads when the path changes. `keep` keeps the old data on screen while the new one loads. */
export function useApi(path, { keep = true } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: !!path });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!path) return undefined;
    const ctrl = new AbortController();
    setState((s) => ({ data: keep ? s.data : null, error: null, loading: true }));
    api(path, { signal: ctrl.signal })
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error) => { if (error.name !== 'AbortError') setState((s) => ({ data: keep ? s.data : null, error, loading: false })); });
    return () => ctrl.abort();
  }, [path, tick, keep]);
  return { ...state, reload };
}

// ─── Formatting (Western digits, as the rest of the dashboard) ─────────────

export const n0 = (v) => (Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
export const n2 = (v) => {
  const x = Number(v) || 0;
  return x.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(x) ? 0 : 2, maximumFractionDigits: 2 });
};
export const money = (amount, currency = 'AED') => `${currency || 'AED'} ${n2(amount)}`;

const toDate = (d) => (d ? new Date(d) : null);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function timeOf(d) {
  const x = toDate(d);
  if (!x || Number.isNaN(x.getTime())) return '';
  return x.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}
export function dayOf(d, { year = 'auto' } = {}) {
  const x = toDate(d);
  if (!x || Number.isNaN(x.getTime())) return '';
  const withYear = year === true || (year === 'auto' && x.getFullYear() !== new Date().getFullYear());
  return `${MONTHS[x.getMonth()]} ${x.getDate()}${withYear ? `, ${x.getFullYear()}` : ''}`;
}
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
/** "Today, 6:40 PM", "Yesterday, 4:05 PM", "Nov 10, 6:52 PM" */
export function when(d) {
  const x = toDate(d);
  if (!x || Number.isNaN(x.getTime())) return '';
  const now = new Date();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  const tm = new Date(now); tm.setDate(now.getDate() + 1);
  if (sameDay(x, now)) return `Today, ${timeOf(x)}`;
  if (sameDay(x, y)) return `Yesterday, ${timeOf(x)}`;
  if (sameDay(x, tm)) return `Tomorrow, ${timeOf(x)}`;
  return `${dayOf(x)}, ${timeOf(x)}`;
}
/** "Now", "12 min ago", "3 h ago", "Yesterday", "4 days ago", "Nov 2" */
export function ago(d) {
  const x = toDate(d);
  if (!x || Number.isNaN(x.getTime())) return 'Never';
  const s = (Date.now() - x.getTime()) / 1000;
  if (s < 0) return when(x);
  if (s < 90) return 'Now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 172800) return 'Yesterday';
  if (s < 30 * 86400) return `${Math.floor(s / 86400)} days ago`;
  return dayOf(x);
}
/** Hours or days until a date: "in 5 h", "in 2 days", or ago() if it passed */
export function until(d) {
  const x = toDate(d);
  if (!x) return '';
  const s = (x.getTime() - Date.now()) / 1000;
  if (s <= 0) return ago(x);
  if (s < 3600) return `in ${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `in ${Math.round(s / 3600)} h`;
  return `in ${Math.round(s / 86400)} days`;
}
export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';

const COUNTRY_CODES = {
  'united arab emirates': 'AE', uae: 'AE', 'saudi arabia': 'SA', ksa: 'SA', qatar: 'QA', kuwait: 'KW', bahrain: 'BH', oman: 'OM',
  egypt: 'EG', jordan: 'JO', spain: 'ES', 'united kingdom': 'GB', uk: 'GB', 'united states': 'US', usa: 'US', morocco: 'MA',
  india: 'IN', pakistan: 'PK', colombia: 'CO', mexico: 'MX', iraq: 'IQ', lebanon: 'LB', turkey: 'TR', france: 'FR', germany: 'DE',
};
/** Two letter code for the country box ("AE"); tenants.country holds codes or names */
export function cc(country) {
  const c = String(country || '').trim();
  if (!c) return '··';
  if (/^[A-Za-z]{2}$/.test(c)) return c.toUpperCase();
  return COUNTRY_CODES[c.toLowerCase()] || c.slice(0, 2).toUpperCase();
}
export const place = (city, country) => [city, country && (String(country).length === 2 ? String(country).toUpperCase() : country)].filter(Boolean).join(', ');

/** wa.me link for a phone number (digits only), or null */
export function waLink(phone, text) {
  const d = String(phone || '').replace(/\D/g, '');
  if (d.length < 8) return null;
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}
export const telLink = (phone) => (String(phone || '').replace(/[^\d+]/g, '').length >= 8 ? `tel:${String(phone).replace(/[^\d+]/g, '')}` : null);

// ─── Status of a company (backend BUCKET) ───────────────────────────────────

export const COMPANY_STATUS = {
  unverified: { label: 'Not verified', tone: 'warning' },
  trial: { label: 'Trial', tone: 'warning' },
  paying: { label: 'Paying', tone: 'success' },
  payment_issue: { label: 'Payment issue', tone: 'danger' },
  trial_ended: { label: 'Trial ended', tone: 'neutral' },
  blocked: { label: 'Blocked', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  active: { label: 'Active, no plan', tone: 'info' },
};
export const ORDER_STATUS = {
  pending: ['Pending', 'warning'], confirmed: ['Confirmed', 'warning'], assigned: ['Assigned', 'info'], accepted: ['Accepted', 'info'],
  pickup_assigned: ['Pickup assigned', 'info'], picked_up: ['Picked up', 'info'], at_warehouse: ['At the warehouse', 'brand'],
  in_transit: ['In transit', 'info'], delivery_assigned: ['Delivery assigned', 'info'], out_for_delivery: ['Out for delivery', 'info'],
  delivered: ['Delivered', 'success'], completed: ['Delivered', 'success'], failed: ['Failed', 'danger'], returned: ['Returned', 'neutral'],
  cancelled: ['Cancelled', 'neutral'],
};

// ─── Pieces ────────────────────────────────────────────────────────────────

export function PageHead({ title, sub, children, crumbs }) {
  return (
    <>
      {crumbs && (
        <nav className="sx-crumbs" aria-label="Breadcrumb">
          {crumbs.map((c, i) => (
            <span key={i} style={{ display: 'contents' }}>
              {i > 0 && <span aria-hidden="true">›</span>}
              {c.to ? <Link to={c.to}>{c.label}</Link> : <span>{c.label}</span>}
            </span>
          ))}
        </nav>
      )}
      <div className="sx-head">
        <div className="sx-head-t">
          <h1>{title}</h1>
          {sub && <p>{sub}</p>}
        </div>
        {children}
      </div>
    </>
  );
}

export function Card({ title, sub, right, flush = false, className = '', children, ...rest }) {
  return (
    <section className={`sx-card${flush ? ' is-flush' : ''}${className ? ` ${className}` : ''}`} {...rest}>
      {(title || right) && (
        <div className="sx-card-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <p>{sub}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/** Tabs. items: [{ key, label, count }]. */
export function Tabs({ items, value, onChange, label = 'Sections' }) {
  return (
    <div className="sx-tabs" role="tablist" aria-label={label}>
      {items.map((it) => (
        <button key={it.key} type="button" role="tab" aria-selected={value === it.key}
          className={`sx-tab${value === it.key ? ' is-active' : ''}`} onClick={() => onChange(it.key)}>
          {it.label}
          {it.count !== undefined && it.count !== null && <em>{n0(it.count)}</em>}
        </button>
      ))}
    </div>
  );
}

export function Chip({ tone = 'neutral', dot = false, children, title }) {
  return <span className={`sx-chip sx-tone-${tone}${dot ? ' has-dot' : ''}`} title={title}>{children}</span>;
}

export function Btn({ variant = 'secondary', size, icon: Icon, children, to, href, wide, className = '', ...rest }) {
  const cls = `sx-btn${variant !== 'secondary' ? ` is-${variant}` : ''}${size === 'sm' ? ' is-sm' : ''}${wide ? ' is-wide' : ''}${className ? ` ${className}` : ''}`;
  const inner = <>{Icon && <Icon size={size === 'sm' ? 16 : 18} strokeWidth={1.75} aria-hidden="true" />}{children}</>;
  if (to) return <Link to={to} className={cls} {...rest}>{inner}</Link>;
  if (href) return <a href={href} className={cls} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer" {...rest}>{inner}</a>;
  return <button type="button" className={cls} {...rest}>{inner}</button>;
}

export function IconBtn({ icon: Icon, label, href, plain = true, onClick, size = 16, ...rest }) {
  const cls = `sx-icon-btn${plain ? ' is-plain' : ''}`;
  if (href) return <a className={cls} href={href} title={label} aria-label={label} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer" {...rest}><Icon size={size} strokeWidth={1.75} /></a>;
  return <button type="button" className={cls} title={label} aria-label={label} onClick={onClick} {...rest}><Icon size={size} strokeWidth={1.75} /></button>;
}

export function Tile({ icon: Icon, tone = 'neutral', size = 18 }) {
  return <span className={`sx-tile sx-tone-${tone}`} aria-hidden="true"><Icon size={size} strokeWidth={1.75} /></span>;
}

export function Select({ label, value, onChange, options, icon: Icon }) {
  return (
    <label className="sx-select">
      {Icon && <Icon size={16} strokeWidth={1.75} aria-hidden="true" />}
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function SearchInput({ value, onChange, placeholder, icon: Icon, width = 240 }) {
  return (
    <label className="sx-input" style={{ width }}>
      {Icon && <Icon size={17} strokeWidth={1.75} aria-hidden="true" />}
      <input type="search" value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function Meter({ used, limit, wide = false }) {
  const share = limit ? Math.min(1, (Number(used) || 0) / limit) : 0;
  const cls = share >= 0.9 ? ' is-full' : share >= 0.75 ? ' is-warn' : '';
  return (
    <div className={`sx-meter${wide ? ' is-wide' : ''}`} role="meter" aria-valuemin={0} aria-valuemax={limit || 0} aria-valuenow={Number(used) || 0}>
      {share > 0 && <i className={cls} style={{ width: `${Math.max(3, share * 100)}%` }} />}
    </div>
  );
}

export const Empty = ({ icon: Icon, title, sub, children }) => (
  <div className="sx-empty">
    {Icon && <Icon size={28} strokeWidth={1.5} aria-hidden="true" />}
    <b>{title}</b>
    {sub && <small>{sub}</small>}
    {children}
  </div>
);

export const ErrorNote = ({ error, onRetry }) => (
  <div className="sx-error" role="alert">
    <span style={{ flex: 1 }}>{error?.message || 'Something went wrong.'}</span>
    {onRetry && <Btn size="sm" onClick={onRetry}>Try again</Btn>}
  </div>
);

export const Skeleton = ({ h = 16, w = '100%', style }) => <div className="sx-skel" style={{ height: h, width: w, ...style }} />;

export function LoadingRows({ rows = 4, h = 44 }) {
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} h={h} />)}</div>;
}

/** Close a popover on outside click and Escape */
export function useDismiss(open, setOpen) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open, setOpen]);
  return ref;
}

// ─── Toast + confirm ───────────────────────────────────────────────────────

const ConsoleCtx = createContext({ toast: () => {}, confirm: async () => false });
export const useConsole = () => useContext(ConsoleCtx);

export function ConsoleProvider({ children }) {
  const [toastMsg, setToast] = useState(null);
  const [dialog, setDialog] = useState(null);
  const timer = useRef(null);
  const toast = useCallback((text, kind = 'ok') => {
    clearTimeout(timer.current);
    setToast({ text, kind });
    timer.current = setTimeout(() => setToast(null), 3500);
  }, []);
  const confirm = useCallback((opts) => new Promise((resolve) => setDialog({ ...opts, resolve })), []);
  const close = (v) => { dialog?.resolve(v); setDialog(null); };
  return (
    <ConsoleCtx.Provider value={{ toast, confirm }}>
      {children}
      {toastMsg && <div className={`sx-toast${toastMsg.kind === 'error' ? ' is-error' : ''}`} role="status">{toastMsg.text}</div>}
      {dialog && (
        <div className="sx-dialog-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) close(false); }}>
          <div className="sx-dialog" role="dialog" aria-modal="true" aria-labelledby="sx-dialog-title">
            <h3 id="sx-dialog-title">{dialog.title}</h3>
            {dialog.body && <p>{dialog.body}</p>}
            <div className="sx-dialog-actions">
              <Btn onClick={() => close(false)}>{dialog.cancel || 'Cancel'}</Btn>
              <Btn variant={dialog.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>{dialog.ok || 'OK'}</Btn>
            </div>
          </div>
        </div>
      )}
    </ConsoleCtx.Provider>
  );
}

/** Run an action with a toast for the result; returns the response or null */
export function useAction() {
  const { toast } = useConsole();
  return useCallback(async (fn, okText) => {
    try {
      const r = await fn();
      if (okText) toast(okText);
      return r || true;
    } catch (e) {
      toast(e.message || 'That did not work', 'error');
      return null;
    }
  }, [toast]);
}
