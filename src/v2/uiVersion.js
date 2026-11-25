/*
 * Dashboard 2.0 preview switch.
 *
 * The 2.0 UI is built next to the current one and stays hidden from tenants
 * until launch. Opening any dashboard URL with ?ui=v2 turns it on for this
 * browser and ?ui=v1 turns it off again; the choice is kept in localStorage.
 * Only staff pages (admin, dispatcher) switch; the driver web portal, the
 * merchant portal and Super Admin always use their own layouts.
 */
const KEY = 'traseallo_ui';

/** Read ?ui=v2 / ?ui=v1 once at startup, remember it, and drop it from the URL. */
export function applyUiVersionFromUrl() {
  try {
    const url = new URL(window.location.href);
    const wanted = url.searchParams.get('ui');
    if (wanted !== 'v2' && wanted !== 'v1') return;
    if (wanted === 'v2') localStorage.setItem(KEY, 'v2');
    else localStorage.removeItem(KEY);
    url.searchParams.delete('ui');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  } catch { /* storage blocked: stay on the current UI */ }
}

export function isV2Enabled() {
  try { return localStorage.getItem(KEY) === 'v2'; } catch { return false; }
}

/** "Back to the current dashboard" from the 2.0 user menu. */
export function leaveV2() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  window.location.reload();
}
