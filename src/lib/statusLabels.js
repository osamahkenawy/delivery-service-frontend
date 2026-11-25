/**
 * The company's own names for the order statuses (Settings › Order statuses, GET /api/status-labels),
 * laid over the built-in translations, so every page that names a status by its translation key
 * (Orders, Order page, Dispatch, Shipment tracking, Home, driver pages, merchant portal) shows them.
 * labels: { "<lang>": { "<status>": "<name>" } }; a status without a name keeps the default.
 * The customer tracking page keeps its own customer wording.
 */
import { useEffect } from 'react';
import i18n from '../i18n';
import api from './api';

export const STATUS_ORDER = ['pending', 'confirmed', 'pickup_assigned', 'assigned', 'accepted', 'picked_up', 'in_transit',
  'delivery_assigned', 'out_for_delivery', 'delivered', 'failed', 'returned', 'cancelled'];

// Every translation key that names an order status as such
const keysFor = (s) => [`orders.status.${s}`, `orderDetail.status.${s}`, `dispatch.status.${s}`, `statuses.${s}`,
  `shipmentTracking.status.${s}`, `home.status.${s}`, `driverDashboard.status_${s}`];
const cacheKey = (company) => `status_labels_${company}`;
let currentCompany = null;

let originals = {}; // { lang: { key: built-in text } } for the keys replaced now

/** The built-in name of a status in a language (what a cleared name goes back to) */
export function defaultStatusLabel(lang, status) {
  const key = `orders.status.${status}`;
  return originals[lang]?.[key] ?? i18n.getResource(lang, 'translation', key) ?? status;
}

// A key the language had no text for before: removed again (the page then shows its fallback)
function removeKey(lang, key) {
  const parts = key.split('.');
  let node = i18n.store?.data?.[lang]?.translation;
  for (const p of parts.slice(0, -1)) { if (!node || typeof node !== 'object') return; node = node[p]; }
  if (node && typeof node === 'object') delete node[parts[parts.length - 1]];
}

/** Puts the company's names in place (and the built-in ones back where a name was removed) */
export function applyStatusLabels(labels) {
  for (const [lang, keys] of Object.entries(originals)) {
    for (const [key, text] of Object.entries(keys)) {
      if (text === undefined) removeKey(lang, key);
      else i18n.addResource(lang, 'translation', key, text);
    }
  }
  originals = {};
  for (const [lang, map] of Object.entries(labels || {})) {
    for (const [status, raw] of Object.entries(map || {})) {
      const name = String(raw || '').trim();
      if (!name || !STATUS_ORDER.includes(status)) continue;
      for (const key of keysFor(status)) {
        (originals[lang] ||= {});
        if (!(key in originals[lang])) originals[lang][key] = i18n.getResource(lang, 'translation', key);
        i18n.addResource(lang, 'translation', key, name);
      }
    }
  }
  // Pages re-render on a language change: the same language, so only the names change
  i18n.changeLanguage(i18n.resolvedLanguage || i18n.language);
}

const remember = (labels) => {
  if (!currentCompany) return;
  try { localStorage.setItem(cacheKey(currentCompany), JSON.stringify(labels || {})); } catch { /* storage off */ }
};

/** Saves the names (admin) and shows them at once */
export async function saveStatusLabels(labels) {
  const res = await api.put('/status-labels', { labels });
  if (res?.success) {
    remember(res.data.labels);
    applyStatusLabels(res.data.labels || {});
  }
  return res;
}

/**
 * Loads the company's names once a user of it is signed in (company: its id; the names last seen
 * for that company show first, then the current ones)
 */
export function useStatusLabels(company) {
  useEffect(() => {
    if (!company) return undefined;
    let alive = true;
    currentCompany = company;
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey(company)) || 'null');
      if (cached && Object.keys(cached).length) applyStatusLabels(cached);
    } catch { /* none */ }
    api.get('/status-labels').then((res) => {
      if (!alive || !res?.success) return;
      remember(res.data?.labels);
      applyStatusLabels(res.data?.labels || {});
    }).catch(() => {});
    return () => { alive = false; };
  }, [company]);
}
