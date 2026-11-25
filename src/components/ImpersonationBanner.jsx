/**
 * SA-D10 (docs/super-admin-2026-11): while the platform team uses "Log in as" from the super admin, the company's
 * dashboard shows this strip, so nobody forgets whose account they are in. The token from
 * POST /api/super-admin/tenants/:id/impersonate carries `impersonated_by`; the strip reads it from crm_token.
 * "End" signs out of the company and closes the tab.
 */
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

function readImpersonation() {
  try {
    const token = localStorage.getItem('crm_token');
    if (!token) return null;
    const part = token.split('.')[1];
    if (!part) return null;
    const json = JSON.parse(decodeURIComponent(escape(atob(part.replace(/-/g, '+').replace(/_/g, '/')))));
    if (!json?.impersonated_by) return null;
    if (json.exp && json.exp * 1000 < Date.now()) return null;
    let company = '';
    try {
      // The name the super admin clicked (console/actions.js loginAs), else the dashboard's cached company
      const picked = JSON.parse(localStorage.getItem('sx_impersonating') || 'null');
      company = (picked && Number(picked.tenantId) === Number(json.tenant_id) && picked.name)
        || JSON.parse(localStorage.getItem('crm_tenant') || 'null')?.name || '';
    } catch { /* no cached company */ }
    return { company, until: json.exp ? new Date(json.exp * 1000) : null };
  } catch {
    return null;
  }
}

export default function ImpersonationBanner() {
  const location = useLocation();
  const [info, setInfo] = useState(readImpersonation);

  useEffect(() => { setInfo(readImpersonation()); }, [location.pathname]);
  useEffect(() => {
    const onStorage = () => setInfo(readImpersonation());
    window.addEventListener('storage', onStorage);
    const id = setInterval(onStorage, 30000);
    return () => { window.removeEventListener('storage', onStorage); clearInterval(id); };
  }, []);

  if (!info || location.pathname.startsWith('/super-admin')) return null;

  const end = async () => {
    try {
      const API_URL = import.meta.env.VITE_API_URL || '/api';
      await fetch(`${API_URL}/auth/logout`, {
        method: 'POST', credentials: 'include',
        headers: { Authorization: `Bearer ${localStorage.getItem('crm_token') || ''}` },
      });
    } catch { /* signing out locally is enough */ }
    ['crm_token', 'crm_user', 'crm_tenant', 'sx_impersonating'].forEach((k) => localStorage.removeItem(k));
    window.close();
    window.location.assign('/super-admin/companies');
  };

  const time = info.until ? info.until.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : null;
  return (
    <div role="status" style={{
      position: 'fixed', left: '50%', bottom: 16, transform: 'translateX(-50%)', zIndex: 2147483000,
      width: 'max-content', maxWidth: 'calc(100vw - 24px)', boxSizing: 'border-box',
      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, flexWrap: 'wrap',
      padding: '10px 14px 10px 18px', borderRadius: 12, background: '#cf3f26', color: '#fff',
      boxShadow: '0 12px 32px rgba(11,21,51,.28)', font: "500 14px/20px 'Poppins', system-ui, sans-serif", direction: 'ltr',
    }}>
      <span>
        You are in {info.company ? <b>{info.company}</b> : 'this company'} from the super admin
        {time ? `, until ${time}` : ''}. Everything you do here is real.
      </span>
      <button type="button" onClick={end} style={{
        border: '1px solid rgba(255,255,255,.7)', background: 'transparent', color: '#fff', borderRadius: 8,
        padding: '4px 12px', font: 'inherit', cursor: 'pointer',
      }}>End</button>
    </div>
  );
}
