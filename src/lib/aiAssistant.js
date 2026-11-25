/**
 * Traseallo AI assistant (AI-6a): POST /api/ai/chat answers as a stream of server sent events
 * (chat, text, reset, done, error). lib/api.js can't stream, so this reads the response body itself.
 */
const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

export async function streamChat({ chatId, message, lang, signal, onEvent }) {
  const token = localStorage.getItem('crm_token');
  const res = await fetch(`${API_BASE_URL}/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ chat_id: chatId || null, message, lang }),
    signal,
  });
  const type = res.headers.get('content-type') || '';
  if (!type.includes('text/event-stream')) {
    // Refused before any answer (switched off, monthly limit, busy, bad input): a plain JSON error
    let data = {};
    try { data = await res.json(); } catch { /* empty */ }
    onEvent({ type: 'error', code: data.code || `http_${res.status}`, message: data.message });
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const line = chunk.split('\n').find((l) => l.startsWith('data: '));
      if (!line) continue;
      try { onEvent(JSON.parse(line.slice(6))); } catch { /* a broken piece: skip it */ }
    }
  }
}

/* ── AI-3 and AI-4 (Figma RMbN "AI-3 and AI-4 · attachments") ── */
const authHeader = () => { const token = localStorage.getItem('crm_token'); return token ? { Authorization: `Bearer ${token}` } : {}; };

// GET /ai/status, kept for a minute: the New order sheet and the import windows ask whether their AI button shows
let statusCache = null;
export function aiStatus() {
  if (statusCache && Date.now() - statusCache.at < 60000) return statusCache.promise;
  const promise = fetch(`${API_BASE_URL}/ai/status`, { headers: authHeader() })
    .then((r) => r.json()).then((r) => (r?.success ? r.data : null)).catch(() => null);
  statusCache = { at: Date.now(), promise };
  return promise;
}
export const aiFeatureOn = (s, feature) => !!(s?.available && s.enabled && s.features?.[feature]);

/**
 * A screenshot made small enough to send (Claude reads up to about 1,600 px on the long side): JPEG, at most 1,600 px.
 * PNG and WEBP under 1.5 MB that fit already go as they are. Returns a Blob (or the file).
 */
export async function shrinkImage(file, max = 1600) {
  if (!file || !/^image\//.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024 && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { bmp.close?.(); return file; }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.86));
    return blob || file;
  } catch { return file; }
}

/** AI-3: POST /ai/order-fill with a pasted chat and/or a screenshot → { success, data | code, message } */
export async function readOrderMessage({ text = '', image = null, signal } = {}) {
  const form = new FormData();
  if (text) form.append('text', text);
  if (image) form.append('image', image, image.name || 'screenshot.jpg');
  try {
    const r = await fetch(`${API_BASE_URL}/ai/order-fill`, { method: 'POST', headers: authHeader(), body: form, signal });
    return await r.json().catch(() => ({ success: false, code: `http_${r.status}` }));
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    return { success: false, code: 'network' };
  }
}

// The panel hands a read message to the New order sheet through the session (the sheet opens on Dispatch with ?new=1)
const FILL_KEY = 'tr_ai_order_fill';
export function stashOrderFill(result) {
  try { sessionStorage.setItem(FILL_KEY, JSON.stringify({ at: Date.now(), result })); } catch { /* private window */ }
}
export function takeOrderFill() {
  try {
    const raw = sessionStorage.getItem(FILL_KEY);
    sessionStorage.removeItem(FILL_KEY);
    const v = raw ? JSON.parse(raw) : null;
    return v && Date.now() - v.at < 5 * 60000 ? v.result : null;
  } catch { return null; }
}

/** AI-4: POST /ai/import-columns → { success, data: { mapping, unsure } | code, message } */
export async function aiMatchColumns({ headers, rows = [], fields }) {
  const cut = (v) => String(v ?? '').slice(0, 120);
  const samples = rows.slice(0, 5).map((r) => (Array.isArray(r) ? r.map(cut) : headers.map((h) => cut(r?.[h]))));
  try {
    const r = await fetch(`${API_BASE_URL}/ai/import-columns`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() },
      body: JSON.stringify({ headers: headers.slice(0, 80).map((h) => String(h).slice(0, 120)), samples, fields }),
    });
    return await r.json().catch(() => ({ success: false, code: `http_${r.status}` }));
  } catch { return { success: false, code: 'network' }; }
}
