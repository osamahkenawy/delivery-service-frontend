// API configuration
const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

import { idleSeconds, noteSignedOut } from './authSession';

// Get the auth token from localStorage
const getAuthToken = () => localStorage.getItem('crm_token');
// Seconds since the person last used the page: the server ends a session after its time without use (Nov 18 2026)
const idleHeader = () => { const s = idleSeconds(); return s == null ? {} : { 'X-Idle-Sec': String(s) }; };

// Set once a refused merchant session is being signed out, so the other requests the page had
// in flight don't redirect again (by then the stored session they'd read is already gone)
let merchantSignOutStarted = false;
// The portal refusals that end a merchant session, and the ?reason= the login page reads. The session doors (App's
// check on a page load) answer EMAIL_NOT_VERIFIED where the portal says MERCHANT_UNVERIFIED (release 1.8e)
const MERCHANT_SIGN_OUT = new Map([['MERCHANT_UNVERIFIED', 'unverified'], ['EMAIL_NOT_VERIFIED', 'unverified'], ['MERCHANT_INACTIVE', 'inactive'], ['MERCHANT_DECLINED', 'declined']]);

/**
 * Signs a refused merchant session out to the merchant login page, which says why (?reason=) in the company's look
 * (?tenant=): a merchant whose email isn't confirmed, whom the courier deactivated, or whose sign up the courier declined.
 * apiFetch uses it for the portal's answers and App for the session check on a page load. MERCHANT_PENDING (a sign up
 * waiting for the courier's OK) never signs anyone out. -> true when the page is leaving, false for any other answer.
 */
export function merchantSignOut(data) {
  const reason = MERCHANT_SIGN_OUT.get(data?.code);
  if (!reason) return false;
  let userData = null, tenantData = null;
  try {
    userData = JSON.parse(localStorage.getItem('crm_user') || 'null');
    tenantData = JSON.parse(localStorage.getItem('crm_tenant') || 'null');
  } catch { /* ignore */ }
  // The staff login answers EMAIL_NOT_VERIFIED to a company owner too: only a merchant session ends on it here
  if (data.code === 'EMAIL_NOT_VERIFIED' && userData?.role !== 'client') return false;
  if (merchantSignOutStarted) return true;
  merchantSignOutStarted = true;
  const slug = tenantData?.slug || userData?.tenant?.slug || '';
  try {
    // Lets the login page offer "Resend verification email" without asking for the address again
    if (reason === 'unverified' && userData?.email) sessionStorage.setItem('merchant_reauth_email', userData.email);
    // The company and its phone for the login page's words (kept out of the address bar)
    if (reason === 'declined') sessionStorage.setItem('merchant_declined', JSON.stringify({ company: data.company || null, phone: data.phone || null }));
  } catch { /* ignore */ }
  ['crm_token', 'crm_user', 'crm_tenant'].forEach(k => localStorage.removeItem(k));
  fetch(`${API_BASE_URL}/auth/logout`, { method: 'POST', credentials: 'include', keepalive: true }).catch(() => {});
  window.location.replace(`/merchant/login?reason=${reason}${slug ? `&tenant=${encodeURIComponent(slug)}` : ''}`);
  return true;
}

// Generic fetch wrapper with auth
export async function apiFetch(endpoint, options = {}) {
  const token = getAuthToken();
  
  const config = {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...idleHeader(),
      ...options.headers,
    },
    ...options,
  };

  const response = await fetch(`${API_BASE_URL}${endpoint}`, config);
  
  // Handle 401 unauthorized - redirect to login
  if (response.status === 401) {
    // A session the server ended (logout elsewhere, a new password, time without use): the login page says so
    const body = await response.clone().json().catch(() => null);
    if (body?.code === 'SESSION_EXPIRED') noteSignedOut(body.reason);
    const userData = localStorage.getItem('crm_user');
    const isClient = userData && JSON.parse(userData).role === 'client';
    localStorage.removeItem('crm_token');
    localStorage.removeItem('crm_user');
    window.location.href = isClient ? '/merchant/login' : '/login';
    return { success: false, message: 'Session expired' };
  }

  const data = await response.json();

  // A merchant whose email isn't confirmed (sign-up used to sign merchants straight in), whom
  // the courier deactivated, or whose sign up the courier declined (release 1.8e) is signed out to
  // the merchant login page, which says why. MERCHANT_PENDING (a sign up waiting for the courier's
  // OK) never signs anyone out: the portal shows the waiting page and keeps Addresses and Settings.
  if (response.status === 403 && merchantSignOut(data)) return { ...data, success: false };

  // A password the courier set (or reset) for this merchant: they choose their own first. The page
  // reloads into that screen (MerchantRoute); already on it, nothing more happens. Never more than
  // one reload every 30 s, so a session answer without the flag can't make it loop.
  if (response.status === 403 && data?.code === 'PASSWORD_CHANGE_REQUIRED') {
    try {
      const userData = JSON.parse(localStorage.getItem('crm_user') || 'null');
      const last = Number(sessionStorage.getItem('pw_change_reload_at') || 0);
      if (userData && !userData.must_change_password && Date.now() - last > 30000) {
        sessionStorage.setItem('pw_change_reload_at', String(Date.now()));
        localStorage.setItem('crm_user', JSON.stringify({ ...userData, must_change_password: true }));
        window.location.reload();
      }
    } catch { /* ignore */ }
    return { ...data, success: false };
  }

  // D.6 — Handle plan limit / feature gate responses
  // Return the data with success: false so each page can handle it locally.
  // (Global UpgradeListener is kept as a fallback for pages without local handling.)
  if (response.status === 403 && data?.upgrade_required) {
    return { ...data, success: false };
  }

  return data;
}

// Query values for GET: api.get('/x', { params: { a: 1 } }) → /x?a=1 (empty values left out)
const withQuery = (endpoint, params) => {
  const qs = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
  return qs ? `${endpoint}${endpoint.includes('?') ? '&' : '?'}${qs}` : endpoint;
};

// Convenience methods
export const api = {
  get: (endpoint, { params } = {}) => apiFetch(withQuery(endpoint, params), { method: 'GET' }),
  
  post: (endpoint, data) => apiFetch(endpoint, {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  
  put: (endpoint, data) => apiFetch(endpoint, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  
  patch: (endpoint, data) => apiFetch(endpoint, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }),
  
  delete: (endpoint) => apiFetch(endpoint, { method: 'DELETE' }),

  // multipart/form-data upload (no Content-Type header: the browser adds it with the boundary)
  // extra: more form fields sent with the file (release 1.9b: a driver's paper with its type and end date)
  upload: async (endpoint, file, field = 'file', extra = {}) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(extra || {})) if (v != null) form.append(k, String(v));
    form.append(field, file);
    const token = getAuthToken();
    try {
      const r = await fetch(`${API_BASE_URL}${endpoint}`, { method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...idleHeader() }, body: form });
      return await r.json().catch(() => ({ success: false }));
    } catch {
      return { success: false };
    }
  },
};

export default api;

