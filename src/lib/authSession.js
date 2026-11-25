/**
 * authSession.js — "Remember me" for both sign-in pages (dispatch /login, merchant /merchant/login).
 *
 * Both portals keep the JWT in localStorage (crm_token / crm_user / crm_tenant — read by
 * App.jsx, lib/api.js and the merchant pages), which survives a browser restart. When a user
 * signs in with "Remember me" unchecked, rememberSession(false) tags that token as
 * session-only:
 *   • localStorage.crm_session_only = the tail of the token it belongs to
 *   • a cookie with no expiry (crm_session_alive), which the browser drops when it closes
 * On the next app start, enforceSessionOnlyLogin() (called from main.jsx before the first
 * render) finds the tag without the cookie, so the browser was closed since that sign-in: it
 * clears the stored session and asks the API to drop its auth cookie. Tabs share both the
 * tag and the cookie, so new tabs stay signed in while the browser is open.
 *
 * The tag names one token, so a later sign-in by any other route (register, super admin, a
 * remembered login) is never affected by a leftover tag.
 */
// Signup finished but its automatic sign-in failed: the address, for /login to fill in. In storage,
// not router state, because the signup page reloads into /login to shed its ad tags.
export const SIGNUP_READY_KEY = 'traseallo.signupReady';

const SESSION_KEYS = ['crm_token', 'crm_user', 'crm_tenant'];
const FLAG_KEY = 'crm_session_only';
const COOKIE_NAME = 'crm_session_alive';

const tokenTag = (token) => (token ? String(token).slice(-24) : '');

const hasSessionCookie = () =>
  document.cookie.split(';').some(c => c.trim().startsWith(`${COOKIE_NAME}=`));

/** Call right after a successful sign-in has stored crm_token. */
export function rememberSession(remember) {
  try {
    const token = localStorage.getItem('crm_token');
    markActive(true); // a sign in is use
    if (remember || !token) {
      localStorage.removeItem(FLAG_KEY);
      return;
    }
    localStorage.setItem(FLAG_KEY, tokenTag(token));
    markActive(true);
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${COOKIE_NAME}=1; path=/; SameSite=Lax${secure}`;
  } catch { /* storage/cookies blocked — the session just behaves as remembered */ }
}

/** Drops a session-only sign-in once the browser has been closed. Safe to call on every load. */
export function enforceSessionOnlyLogin() {
  try {
    const tag = localStorage.getItem(FLAG_KEY);
    if (!tag) return;
    const token = localStorage.getItem('crm_token');
    if (!token || tokenTag(token) !== tag) {
      localStorage.removeItem(FLAG_KEY); // left over from an older sign-in
      return;
    }
    // 30 minutes without use (any tab) ends a session-only sign in too, even when the browser kept it (phones,
    // "continue where you left off"); the server ends it as well (lib/auth-sessions.js on the API)
    const idle = idleSeconds();
    if (hasSessionCookie() && !(idle != null && idle * 1000 > IDLE_LIMIT_MS)) return; // same browser session, in use
    if (idle != null && idle * 1000 > IDLE_LIMIT_MS) noteSignedOut('idle');

    SESSION_KEYS.forEach(k => localStorage.removeItem(k));
    localStorage.removeItem(FLAG_KEY);
    // The API also set an httpOnly auth cookie at sign-in; ask it to clear that too
    const API_URL = import.meta.env.VITE_API_URL || '/api';
    fetch(`${API_URL}/auth/logout`, { method: 'POST', credentials: 'include', keepalive: true }).catch(() => {});
  } catch { /* ignore */ }
}

/*
 * Use and time without use (Nov 18 2026, owner: sessions never ended). Any click, key, touch, scroll or pointer move in
 * any tab is use (crm_last_active, shared by the tabs). A sign in without "Remember me" ends after 30 minutes without
 * use: checked every 20 seconds, on the first use after a gap (a phone or laptop that slept) and on page load. Each API
 * call says how long ago the last use was (X-Idle-Sec, lib/api.js), so the server ends it too, and so a remembered one
 * after 30 days without use.
 */
const ACTIVE_KEY = 'crm_last_active';
const IDLE_LIMIT_MS = 30 * 60 * 1000;
const SIGNED_OUT_KEY = 'traseallo.signedOut';
let lastWrite = 0;

/** Records use (written at most every 15 seconds unless forced) */
export function markActive(force = false) {
  const now = Date.now();
  if (!force && now - lastWrite < 15000) return;
  lastWrite = now;
  try { localStorage.setItem(ACTIVE_KEY, String(now)); } catch { /* storage blocked */ }
}

/** Seconds since the last use in any tab, or null when none is recorded */
export function idleSeconds() {
  try {
    const v = Number(localStorage.getItem(ACTIVE_KEY));
    return v > 0 ? Math.max(0, Math.floor((Date.now() - v) / 1000)) : null;
  } catch { return null; }
}

/** Why the last session ended ('idle' | 'ended'), for the login pages to say once */
export function noteSignedOut(reason) {
  try {
    // A request still on its way when the page signed out for time without use answers "ended": the reason stays idle
    if (sessionStorage.getItem(SIGNED_OUT_KEY) === 'idle') return;
    sessionStorage.setItem(SIGNED_OUT_KEY, reason === 'idle' ? 'idle' : 'ended');
  } catch { /* ignore */ }
}
export function peekSignedOutReason() {
  try { return sessionStorage.getItem(SIGNED_OUT_KEY); } catch { return null; }
}
export function clearSignedOutReason() {
  try { sessionStorage.removeItem(SIGNED_OUT_KEY); } catch { /* ignore */ }
}

function isSessionOnly() {
  try {
    const tag = localStorage.getItem(FLAG_KEY);
    const token = localStorage.getItem('crm_token');
    return !!tag && !!token && tokenTag(token) === tag;
  } catch { return false; }
}

function signOutIdle() {
  let role = null;
  let token = null;
  try {
    role = JSON.parse(localStorage.getItem('crm_user') || 'null')?.role || null;
    token = localStorage.getItem('crm_token');
    SESSION_KEYS.forEach(k => localStorage.removeItem(k));
    localStorage.removeItem(FLAG_KEY);
  } catch { /* ignore */ }
  noteSignedOut('idle');
  const API_URL = import.meta.env.VITE_API_URL || '/api';
  fetch(`${API_URL}/${role === 'client' ? 'client-portal/auth' : 'auth'}/logout`, {
    method: 'POST', credentials: 'include', keepalive: true, headers: token ? { Authorization: `Bearer ${token}` } : {},
  }).catch(() => {});
  window.location.replace(role === 'client' ? '/merchant/login' : '/login');
}

const idleTooLong = () => { const idle = idleSeconds(); return idle != null && idle * 1000 > IDLE_LIMIT_MS; };

let watching = false;
/** Starts the use tracking and the 30 minute sign out (main.jsx, once) */
export function startIdleWatch() {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  const onUse = () => {
    // The first use after a long gap (the device slept): the gap ends a session-only sign in before it counts
    if (isSessionOnly() && idleTooLong()) { signOutIdle(); return; }
    markActive();
  };
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(ev =>
    window.addEventListener(ev, onUse, { passive: true, capture: true }));
  setInterval(() => { if (isSessionOnly() && idleTooLong()) signOutIdle(); }, 20000);
}
