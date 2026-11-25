/**
 * downloadPdf.js — saves a PDF the API generates (shipping labels, invoices).
 *
 * Only a real PDF is saved: an error reply, a proxy's HTML page or a cut-off response would
 * otherwise land on disk as a ".pdf" the merchant can't open. Resolves to
 *   { ok: true }                      — the browser received the file
 *   { ok: false, message?: string }   — nothing saved; `message` is the API's reason, when it sent one
 */
const API_URL = import.meta.env.VITE_API_URL || '/api';

export async function downloadPdf(path, filename, { loginPath = '/merchant/login' } = {}) {
  const token = localStorage.getItem('crm_token');
  const res = await fetch(`${API_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'include',
    redirect: 'follow',
  });
  if (res.status === 401) {
    window.location.href = loginPath;
    return { ok: false };
  }
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.includes('application/pdf')) {
    let message;
    if (type.includes('application/json')) {
      try { message = (await res.json())?.message; } catch { /* no reason given */ }
    }
    return { ok: false, message };
  }
  const blob = await res.blob();
  // Every PDF starts with "%PDF-"; anything else is not a file a PDF reader can open
  if ((await blob.slice(0, 5).text()) !== '%PDF-') return { ok: false };

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a); // Firefox only follows clicks on links that are in the page
  a.click();
  a.remove();
  // Revoking at once can cancel the download in Safari/Firefox; give the browser time to save it
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return { ok: true };
}
