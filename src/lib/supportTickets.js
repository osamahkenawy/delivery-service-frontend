/*
 * Support tickets, shared by the company's Support pages and the super admin Tickets pages.
 * Server: routes/support-tickets.js. Ticket text goes as multipart (kept as typed, the API's
 * global input cleaner would cut it after a "<"); files are fetched with the session token and
 * shown from blob URLs, never from public links.
 */
const API_URL = import.meta.env.VITE_API_URL || '/api';

export const TICKET_STATUSES = ['open', 'in_progress', 'waiting', 'resolved', 'closed'];
export const DONE_STATUSES = ['resolved', 'closed'];
export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'critical'];
export const TENANT_CATEGORIES = ['bug', 'order_issue', 'app_bug', 'billing', 'account', 'integrations', 'feature_request', 'question', 'other'];
export const ALL_CATEGORIES = [...TENANT_CATEGORIES, 'technical', 'payment', 'navigation'];
export const MAX_FILES = 5;
export const MAX_FILE_MB = 5;
export const FILE_ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.xlsx,.docx';
const FILE_EXT = /\.(png|jpe?g|gif|webp|pdf|txt|csv|xlsx|docx)$/i;
export const SUBJECT_MAX = 150;
export const MESSAGE_MAX = 10000;

/** English fallbacks; the pages read support.status.*, support.priority.* and support.category.* */
export const STATUS_EN = { open: 'Open', in_progress: 'In progress', waiting: 'Waiting for your reply', resolved: 'Resolved', closed: 'Closed' };
export const PRIORITY_EN = { low: 'Low', medium: 'Normal', high: 'High', critical: 'Urgent' };
export const CATEGORY_EN = {
  bug: 'Something is not working', order_issue: 'Orders and dispatch', app_bug: 'Driver app', billing: 'Billing and plan',
  account: 'Account and users', integrations: 'Integrations and API', feature_request: 'Feature request', question: 'Question',
  other: 'Something else', technical: 'Technical', payment: 'Payment', navigation: 'Navigation',
};
export const statusLabel = (t, s) => t(`support.status.${s}`, STATUS_EN[s] || s);
export const priorityLabel = (t, p) => t(`support.priority.${p}`, PRIORITY_EN[p] || p);
export const categoryLabel = (t, c) => t(`support.category.${c}`, CATEGORY_EN[c] || String(c || '').replace(/_/g, ' '));

export const tenantToken = () => { try { return localStorage.getItem('crm_token'); } catch { return null; } };
export const superAdminToken = () => { try { return localStorage.getItem('superAdminToken'); } catch { return null; } };

/** Files the server will take, checked before sending: { ok: File[], error: code | null, name } */
export function pickFiles(current, added) {
  const next = [...current];
  for (const f of added) {
    if (next.length >= MAX_FILES) return { ok: next, error: 'TOO_MANY_FILES' };
    if (!FILE_EXT.test(f.name)) return { ok: next, error: 'BAD_FILE_TYPE', name: f.name };
    if (f.size > MAX_FILE_MB * 1024 * 1024) return { ok: next, error: 'FILE_TOO_LARGE', name: f.name };
    if (!next.some(x => x.name === f.name && x.size === f.size)) next.push(f);
  }
  return { ok: next, error: null };
}

export const formatBytes = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const isImage = (mime) => /^image\//.test(mime || '');

/**
 * POST multipart (fields + files) with a session token. Always resolves to the API's JSON shape;
 * a body too large for the web server (413) comes back as FILE_TOO_LARGE, a dropped connection as
 * NETWORK. onUnauthorized runs on a 401 (the token expired).
 */
export async function postForm(path, fields, files, { token, onUnauthorized } = {}) {
  const fd = new FormData();
  Object.entries(fields || {}).forEach(([k, v]) => { if (v !== undefined && v !== null) fd.append(k, v); });
  (files || []).forEach(f => fd.append('files', f, f.name));
  try {
    const res = await fetch(`${API_URL}${path}`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: fd });
    if (res.status === 401) { onUnauthorized?.(); return { success: false, code: 'UNAUTHORIZED' }; }
    if (res.status === 413) return { success: false, code: 'FILE_TOO_LARGE' };
    const data = await res.json().catch(() => ({ success: false }));
    return res.ok ? data : { ...data, success: false, http: res.status };
  } catch {
    return { success: false, code: 'NETWORK' };
  }
}

/** JSON call for the super admin side (its token is not the dashboard's) */
export async function saFetch(path, { method = 'GET', body } = {}) {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${superAdminToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({ success: false }));
    return res.ok ? data : { ...data, success: false, http: res.status };
  } catch {
    return { success: false, code: 'NETWORK' };
  }
}

/** A ticket file as a blob URL (revoke it when done); null when it can't be fetched */
export async function fetchFileUrl(path, token) {
  try {
    const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  } catch {
    return null;
  }
}

/** Opens a PDF in a new tab, downloads the other files (images show in the page's own viewer) */
export async function openFile(path, token, att) {
  const url = await fetchFileUrl(path, token);
  if (!url) return false;
  const a = document.createElement('a');
  a.href = url;
  if (att.mime_type === 'application/pdf') { a.target = '_blank'; a.rel = 'noopener'; } else a.download = att.original_name || 'file';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

/** Messages, the first message (the description) included, and history in time order */
export function buildThread(ticket, replies, attachments, events) {
  const byReply = new Map();
  for (const a of attachments || []) {
    const key = a.reply_id || 0;
    if (!byReply.has(key)) byReply.set(key, []);
    byReply.get(key).push(a);
  }
  const first = {
    kind: 'message', id: 'first', sender_type: ticket.source === 'driver_app' ? 'driver' : (ticket.source === 'support' ? 'support' : 'tenant'),
    sender_name: ticket.user_name, message: ticket.description || '', created_at: ticket.created_at, attachments: byReply.get(0) || [], is_first: true,
  };
  const items = [
    first,
    ...(replies || []).map(r => ({ kind: 'message', ...r, attachments: byReply.get(r.id) || [] })),
    ...(events || []).filter(e => e.event !== 'created').map(e => ({ kind: 'event', ...e, id: `e${e.id}` })),
  ];
  const time = (v) => new Date(`${String(v).replace(' ', 'T')}Z`).getTime() || 0;
  return items.sort((a, b) => (a.is_first ? -1 : b.is_first ? 1 : time(a.created_at) - time(b.created_at)));
}
