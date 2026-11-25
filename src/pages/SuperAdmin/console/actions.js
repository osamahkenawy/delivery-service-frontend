/** Company actions shared by the Companies list and the company profile (existing super admin endpoints). */
import { api } from './kit';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

/**
 * "Log in as" (SA-D10): a 2 hour token for the company's admin, written where the company dashboard reads it
 * (crm_token; the server also sets the auth_token cookie), then the dashboard opens in a new tab with the banner.
 * The open tab is made first, so the browser does not block it as a popup.
 */
export async function loginAs(tenantId, name = '') {
  const tab = window.open('about:blank', '_blank');
  try {
    const r = await api(`/tenants/${tenantId}/impersonate`, { method: 'POST', body: {} });
    if (!r?.token) throw new Error(r?.error || 'Could not log in as this company');
    localStorage.setItem('crm_token', r.token);
    if (r.user) localStorage.setItem('crm_user', JSON.stringify(r.user));
    localStorage.removeItem('crm_tenant');
    localStorage.setItem('sx_impersonating', JSON.stringify({ tenantId, name }));
    if (tab) tab.location.href = '/dispatch';
    else window.open('/dispatch', '_blank');
    return true;
  } catch (e) {
    if (tab) tab.close();
    throw e;
  }
}

export const extendTrial = (tenantId, days = 3) => api(`/tenants/${tenantId}/extend-trial`, { method: 'POST', body: { days } });
export const setBlocked = (tenantId, blocked) => api(`/tenants/${tenantId}/toggle-status`, { method: 'POST', body: { status: blocked ? 'suspended' : 'active' } });
export const sendPaymentReminder = (tenantId) => api(`/tenants/${tenantId}/send-payment-reminder`, { method: 'POST', body: {} });

/** Download the companies CSV (the export needs the token, so it is fetched, then saved) */
export async function downloadCompaniesCsv() {
  const res = await fetch(`${API_BASE_URL}/super-admin/export/tenants-csv`, {
    headers: { Authorization: `Bearer ${localStorage.getItem('superAdminToken') || ''}` },
  });
  if (!res.ok) throw new Error('The export did not work');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `traseallo-companies-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
