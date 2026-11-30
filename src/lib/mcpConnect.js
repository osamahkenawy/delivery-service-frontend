/**
 * Traseallo MCP (docs/mcp-2026-11-27): Claude and other AI apps. The calls behind /connect (the Allow screen, Figma A
 * 904:15) and Integrations › AI apps (Figma B 907:401). A sign in waiting on the Allow screen is kept in this tab
 * (sessionStorage, 45 minutes: long enough to sign up and type the code, Nov 29 2026) so a person who has to sign in or sign up first
 * comes back to it afterwards (App.jsx ConnectResume).
 */
import api from './api';

const KEY = 'tr_mcp_connect';
const TTL_MS = 45 * 60 * 1000;
// This browser has signed in to Traseallo before (set whenever someone is signed in): the Allow screen sends a signed out person to
// sign in; a browser that never has goes to sign up instead, where a banner keeps the way to sign in one tap away (Nov 29 2026)
const KNOWN_KEY = 'tr_known_account';
export const MCP_URL = 'https://mcp.traseallo.com/mcp';
/** One click connect (Nov 29 2026, claude.com/docs/connectors/custom/add-unlisted): Claude's Add custom connector dialog opens with the
 *  name and address filled in, the person checks and confirms there; org = a Team or Enterprise owner adds it for everyone. Neither
 *  grants anything by itself: the Traseallo sign in and the Allow screen still follow. */
export const claudeAddLink = (name = 'Traseallo', url = MCP_URL, org = false) =>
  `https://claude.ai/${org ? 'admin-settings' : 'customize'}/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(String(name || 'Traseallo').slice(0, 60))}&connectorUrl=${encodeURIComponent(url)}`;

export function stashConnect(r) {
  if (!/^[0-9a-f]{32}$/.test(String(r || ''))) return;
  try { sessionStorage.setItem(KEY, JSON.stringify({ r, at: Date.now() })); } catch { /* private window */ }
}
export function pendingConnect() {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (v && /^[0-9a-f]{32}$/.test(v.r) && Date.now() - Number(v.at) < TTL_MS) return v;
  } catch { /* ignore */ }
  return null;
}
export function markKnownBrowser() {
  try { localStorage.setItem(KNOWN_KEY, '1'); } catch { /* storage blocked */ }
}
export function knownBrowser() {
  try { return localStorage.getItem(KNOWN_KEY) === '1'; } catch { return true; }
}
export function clearConnect() {
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}

export const mcpConnect = {
  request: (r) => api.get(`/mcp-connect/requests/${r}`),
  decide: (r, body) => api.post(`/mcp-connect/requests/${r}/decide`, body),
  summary: () => api.get('/mcp-connect/summary'),
  grants: () => api.get('/mcp-connect/grants'),
  disconnect: (id) => api.delete(`/mcp-connect/grants/${id}`),
  setEnabled: (enabled) => api.put('/mcp-connect/settings', { enabled }),
  // The two switches (MCP2 shops, Nov 27 2026): { enabled, shops }; a shop reads them to know if its courier allows it
  settings: () => api.get('/mcp-connect/settings'),
  setShops: (shops) => api.put('/mcp-connect/settings', { shops }),
};

/** Claude's own apps (claude.ai, Desktop, phones, Claude Code) show the Claude mark; any other app a plain tile */
export const isClaudeApp = (name) => /claude/i.test(String(name || ''));
