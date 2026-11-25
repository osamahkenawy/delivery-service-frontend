/**
 * orderCities.js: the choices of the city filter (owner, Nov 16 2026: "filter the city everywhere"). One list for every
 * page (components/CityFilter.jsx, the Reports filter menus): the cities on the company's orders (GET /orders/cities, the
 * order's region field: the emirate in the UAE, the country's own division where Traseallo lists them, else the city), plus
 * the regions listed for the company's country, sorted by the name shown. The label follows the order form's
 * (orderRegionLabel: Emirate in the UAE, Province, State..., else City). Pages send the value as ?city= (one API parameter).
 */
import { useContext, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from './api';
import { AuthContext } from '../context/AuthContext';
import { getRegions, orderRegionLabel, regionDisplayName } from './regions';

/** The value for orders without a city (the server's NO_CITY) */
export const NO_CITY = '__none';
const TTL_MS = 60000;
let cache = null; // { at, data } or { promise }

function loadCities() {
  if (cache?.data && Date.now() - cache.at < TTL_MS) return Promise.resolve(cache.data);
  if (cache?.promise) return cache.promise;
  const promise = api.get('/orders/cities')
    .then((r) => {
      const data = r?.success && r.data ? { cities: r.data.cities || [], none: Number(r.data.none) || 0 } : { cities: [], none: 0 };
      cache = { at: Date.now(), data };
      return data;
    })
    .catch(() => { cache = null; return { cities: [], none: 0 }; });
  cache = { promise };
  return promise;
}

/** { options: [{ value, label }], label, hasNone, loaded, nameOf(value) } */
export function useOrderCities() {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const [data, setData] = useState(() => (cache?.data ? cache.data : null));
  useEffect(() => {
    let alive = true;
    loadCities().then((d) => { if (alive) setData(d); });
    return () => { alive = false; };
  }, []);
  const country = tenant?.country;
  const label = orderRegionLabel(country, t, lang);
  const options = useMemo(() => {
    const byKey = new Map();
    // The country's listed regions keep their own spelling; a city on the orders in another case is the same city
    for (const name of getRegions(country)) byKey.set(name.toLowerCase(), name);
    for (const c of data?.cities || []) { const k = String(c.name).toLowerCase(); if (!byKey.has(k)) byKey.set(k, c.name); }
    let collator;
    try { collator = new Intl.Collator(lang); } catch { collator = new Intl.Collator('en'); }
    return [...byKey.values()]
      .map(name => ({ value: name, label: regionDisplayName(name, lang) }))
      .sort((a, b) => collator.compare(a.label, b.label));
  }, [data, country, lang]);
  const noneLabel = t('cityFilter.none', 'Not set');
  const nameOf = (value) => (value === NO_CITY ? noneLabel : options.find(o => o.value.toLowerCase() === String(value || '').toLowerCase())?.label || regionDisplayName(value, lang));
  return { options, label, noneLabel, hasNone: (data?.none || 0) > 0, loaded: !!data, nameOf };
}
