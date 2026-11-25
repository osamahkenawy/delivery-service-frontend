/**
 * Ad tracking on the dashboard: the Meta Pixel and Google Analytics (GA4), loaded by
 * index.html as window.tlTracking on the signup pages only.
 *
 * - Meta PageView for in-app route changes onto those pages (the pixel's own history
 *   tracking is off, so the app's other screens are never reported). GA4 counts route
 *   changes itself; index.html switches it off on every other page.
 * - Conversions with an ID that the API also receives (`meta` in the request body): the
 *   backend sends the same Meta event to the Conversions API (lib/meta-capi.js), and Meta
 *   counts the pair once; the GA4 event carries it as transaction_id.
 *
 * The signup conversion fires here on a successful signup (Meta CompleteRegistration, GA4
 * sign_up, and the Google Ads sign_up conversion once index.html's ADS is filled in), not
 * through a "button text" rule in Events Manager; that rule (1425027439807090) is paused, as
 * running both would double-count. GA4 trial_start (spec 2026-11-03) marks the account's
 * verification, which is when its trial starts: see trackTrialStart. Signup verifies first
 * since 2026-11-07, so on /signup both fire together.
 *
 * Every tag waits for the visitor's choice in the tr_consent cookie (banner:
 * components/CookieConsent.jsx). GA4 needs analytics, the pixel needs advertising, and the
 * visitor's details for enhanced conversions need advertising too. The API reads the same cookie
 * for the server copies.
 */
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const tracking = () => (typeof window !== 'undefined' ? window.tlTracking : undefined);
export const onTrackedPath = (pathname) => !!tracking()?.paths[pathname.replace(/\/+$/, '')];

/** The visitor's cookie choice, { analytics, ads }, or null until they make one. */
export const readConsent = () => tracking()?.consent() ?? null;

/** Deletes cookies of a tool the visitor switched off, on this host and on .traseallo.com. */
function deleteCookies(test) {
  const host = location.hostname;
  const domains = ['', host, `.${host}`, `.${host.split('.').slice(-2).join('.')}`];
  for (const part of document.cookie.split(';')) {
    const name = part.split('=')[0].trim();
    if (!test(name)) continue;
    for (const d of domains) document.cookie = `${name}=; path=/; max-age=0${d ? `; domain=${d}` : ''}`;
  }
}

/**
 * Saves a choice, 12 months, for .traseallo.com. `running` is what this page has already loaded.
 * A tool switched off loses its cookies; if it was running, the page reloads, as that is the only
 * way to stop its script. Same steps as the landing's lib/consent.ts.
 */
export function saveConsent(next, running) {
  const value = encodeURIComponent(JSON.stringify({ v: 1, a: next.analytics ? 1 : 0, m: next.ads ? 1 : 0, t: Date.now() }));
  const secure = location.protocol === 'https:' ? '; secure' : '';
  const domain = /(^|\.)traseallo\.com$/.test(location.hostname) ? '; domain=.traseallo.com' : '';
  document.cookie = `tr_consent=${value}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax${secure}${domain}`;

  const reload = (running?.analytics && !next.analytics) || (running?.ads && !next.ads);
  // Google's opt out flag first, or gtag rewrites _ga_<id> while the page unloads
  if (reload && !next.analytics) window['ga-disable-G-1HMHRTCNZP'] = true;
  if (!next.analytics) deleteCookies((n) => n === '_ga' || n.startsWith('_ga_') || n === '_gid');
  if (!next.ads) {
    deleteCookies((n) => n === '_fbp' || n === '_fbc' || n.startsWith('_gcl_'));
    try { ['_gcl_ls', 'lastExternalReferrer', 'lastExternalReferrerTime'].forEach((k) => localStorage.removeItem(k)); } catch { /* private mode */ }
  }
  if (reload) location.reload();
  else tracking()?.consentSaved();
}

/** Meta PageView on every route change onto a tracked page (index.html sends the first one). */
export function useTrackingPageViews() {
  const location = useLocation();
  const lastRef = useRef(location.pathname + location.search);
  useEffect(() => {
    const url = location.pathname + location.search;
    if (url === lastRef.current) return;
    lastRef.current = url;
    if (onTrackedPath(location.pathname) && tracking().load() && window.fbq) window.fbq('track', 'PageView');
  }, [location.pathname, location.search]);
}

/** A new ID that pairs a conversion's browser and server copies, e.g. reg_1b9d6bcd... */
export function newConversionId(prefix) {
  const random = crypto.randomUUID?.() || `${Date.now()}${Math.random().toString(16).slice(2)}`;
  return `${prefix}_${random.replace(/-/g, '')}`.slice(0, 64);
}

const readCookie = (name) => document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))?.[1];

/** What the API needs to send the Meta server copy: { event_id, fbp, fbc, page_url }. */
export function metaRequestFields(eventId) {
  return {
    event_id: eventId,
    fbp: readCookie('_fbp'),
    fbc: readCookie('_fbc'),
    page_url: `${location.origin}${location.pathname}`,
  };
}

async function sha256(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Google's rules: trimmed, lower case, and no dots before @ for gmail.com and googlemail.com. */
function normaliseEmail(email) {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf('@');
  const domain = e.slice(at + 1);
  return at > 0 && (domain === 'gmail.com' || domain === 'googlemail.com') ? `${e.slice(0, at).replace(/\./g, '')}@${domain}` : e;
}

/**
 * Enhanced conversions (GA4 user-provided data and Google Ads): each detail normalised and
 * SHA-256 hashed here, so no email, phone or name ever leaves the browser in plain text (same
 * rules as the landing's lib/googleAnalytics.ts). The phone is sent only in international form
 * (+971501234567). Null where the browser can't hash. Takes effect once "User-provided data
 * collection" is on in GA4 Admin and enhanced conversions for web are on in Google Ads.
 */
async function hashedUserData({ email, phone, fullName }) {
  if (!globalThis.crypto?.subtle) return null;
  const e164 = (phone || '').replace(/[^\d+]/g, '');
  const names = (fullName || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const address = {
    ...(names.length ? { sha256_first_name: await sha256(names[0]) } : {}),
    ...(names.length > 1 ? { sha256_last_name: await sha256(names[names.length - 1]) } : {}),
  };
  return {
    ...(email?.trim() ? { sha256_email_address: await sha256(normaliseEmail(email)) } : {}),
    ...(/^\+\d{8,15}$/.test(e164) ? { sha256_phone_number: await sha256(e164) } : {}),
    ...(Object.keys(address).length ? { address } : {}),
  };
}

/** The visitor's hashed details, set before the events that carry them; advertising only. */
async function setUserData(user) {
  if (!user || !readConsent()?.ads) return;
  const data = await hashedUserData(user).catch(() => null);
  if (data) window.gtag('set', 'user_data', data);
}

/**
 * A conversion in every tag the visitor allows; a no-op where none is loaded. Resolves once the
 * hits are queued, so a caller about to leave the page can wait for it.
 * `meta` / `ga` are the event names, e.g. ('CompleteRegistration', 'sign_up'); `ads` names the
 * Google Ads conversion in index.html's ADS (sent once its label is filled in); `user`
 * ({ email, phone, fullName }) goes, hashed, to GA4 and Ads for enhanced conversions.
 */
export async function trackConversion(eventId, { meta, ga, gaParams = {}, ads, user }) {
  const t = tracking();
  if (!onTrackedPath(location.pathname) || !t.load()) return;
  if (meta && window.fbq) window.fbq('track', meta, {}, { eventID: eventId });
  if (!window.gtag) return;
  await setUserData(user);
  if (ga) window.gtag('event', ga, { ...gaParams, transaction_id: eventId });
  const conversion = ads && t.ads.conversions[ads];
  if (conversion?.label && t.adsOn() && readConsent()?.ads) {
    window.gtag('event', 'conversion', {
      send_to: `${t.ads.id}/${conversion.label}`,
      ...(conversion.value ? { value: conversion.value, currency: 'AED' } : {}),
      transaction_id: eventId,
    });
  }
}

/**
 * GA4 trial_start: the new account's first verification, which starts its 3-day trial. On
 * /signup that is the account's creation (signup verifies first); older accounts still verify
 * by code (/signup-success) or email link (/verify-email). The API verifies an account once, so
 * a reload or a second click never sends it again. GA4 only: Google Ads counts sign_up, the
 * same moment on /signup (trackConversion), so a second Ads conversion would count it twice.
 */
export async function trackTrialStart({ email, verifiedBy }) {
  const t = tracking();
  if (!t || !(onTrackedPath(location.pathname) ? t.load() : t.loadGa()) || !window.gtag) return;
  if (email) await setUserData({ email });
  window.gtag('event', 'trial_start', { method: 'email', verified_by: verifiedBy, plan: 'free_trial_3d' });
}
