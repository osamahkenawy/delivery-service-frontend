/*
 * Home — the redesigned tenant dashboard (Figma "Traseallo Admin Dashboard —
 * Redesign", Dashboard page). One screen: setup strip, page header with the
 * period switch, five KPI tiles, then an 8/4 grid — trend and orders on the
 * left, live operations down the right. Data: GET /api/stats/home?range=…
 */
import { useState, useEffect, useContext, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, TriangleAlert } from 'lucide-react';
import { AuthContext } from '../context/AuthContext';
import api from '../lib/api';
import { markSynced, markSyncFailed } from '../lib/syncStatus';
import { SettingsIcon } from '../components/shell/icons';
import { shellNavFor } from '../components/shell/navConfig';
import useSetupStatus from '../components/onboarding/useSetupStatus';
import {
  isChecklistDismissed, setChecklistDismissed, isSetupComplete, cachedBusinessType,
} from '../components/onboarding/SetupChecklist';
import { HomeButton } from '../components/home/HomeKit';
import {
  SetupStrip, KpiRow, ChartCard, RecentOrdersCard, FleetCard, CashCard, TopZonesCard, HomeSkeleton, NEW_ORDER_PATH,
} from '../components/home/HomeCards';
import { fmtClock, fmtLongDate, hourIn, firstName } from '../components/home/format';
// The previous Home's stylesheet stays loaded: a few of its class names are used on other pages
import './Dashboard.css';
import './Home.css';

const REFRESH_MS = 30000;
const NBSP = String.fromCharCode(160); // keeps "24 drivers" on one line
const RANGES = ['today', '7d', '30d'];
const RANGE_KEY = 'home_range';
const CARDS_KEY = 'home_cards';
const CARD_KEYS = ['setup', 'kpis', 'chart', 'recent', 'fleet', 'cash', 'zones'];
const CARD_LABELS = {
  setup: 'Setup guide', kpis: 'Key numbers', chart: 'Orders chart', recent: 'Recent orders',
  fleet: 'Fleet right now', cash: 'Cash & revenue', zones: 'Top zones',
};

const readRange = () => {
  try { const r = localStorage.getItem(RANGE_KEY); return RANGES.includes(r) ? r : 'today'; } catch { return 'today'; }
};
const readCards = () => {
  const cards = Object.fromEntries(CARD_KEYS.map(k => [k, true]));
  try {
    const saved = JSON.parse(localStorage.getItem(CARDS_KEY));
    if (saved && typeof saved === 'object') CARD_KEYS.forEach(k => { if (typeof saved[k] === 'boolean') cards[k] = saved[k]; });
  } catch { /* defaults */ }
  return cards;
};

function CustomisePanel({ cards, onToggle, onReset, showSetup, onClose }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  useEffect(() => {
    const onDown = (e) => { if (ref.current && !ref.current.parentElement.contains(e.target)) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [onClose]);
  return (
    <div className="hm-custom" ref={ref} role="group" aria-label={t('home.customise_title', 'Show on Home')}>
      <p className="hm-custom-title">{t('home.customise_title', 'Show on Home')}</p>
      {CARD_KEYS.filter(k => k !== 'setup' || showSetup).map(k => (
        <label key={k} className="hm-check">
          <input type="checkbox" checked={!!cards[k]} onChange={() => onToggle(k)} />
          <span>{t(`home.cards.${k}`, CARD_LABELS[k])}</span>
        </label>
      ))}
      <button type="button" className="hm-custom-reset" onClick={onReset}>{t('home.customise_reset', 'Reset to default')}</button>
    </div>
  );
}

export default function Dashboard() {
  const { t, i18n } = useTranslation();
  const { user, tenant } = useContext(AuthContext);
  const [range, setRange] = useState(readRange);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [cards, setCards] = useState(readCards);
  const [customOpen, setCustomOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const requestRef = useRef(0);

  const canConfigure = ['admin', 'super_admin'].includes(user?.role);
  const tenantKey = user?.tenant_id || tenant?.id;
  const { status: setup, refresh: refreshSetup } = useSetupStatus();
  const [checklistHidden, setChecklistHidden] = useState(() => isChecklistDismissed(tenantKey));

  const load = useCallback(async (which, { silent = false } = {}) => {
    const id = ++requestRef.current;
    if (!silent) setLoading(true);
    try {
      const res = await api.get(`/stats/home?range=${which}`);
      if (id !== requestRef.current) return;
      if (res?.success && res.data) {
        setData(res.data);
        setFailed(false);
        markSynced();
      } else {
        setFailed(true);
        markSyncFailed();
      }
    } catch {
      if (id !== requestRef.current) return;
      setFailed(true);
      markSyncFailed();
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => { load(range); }, [range, load]);

  // Quiet refresh every 30 s while the tab is visible, and straight away on coming back
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'hidden') return;
      load(range, { silent: true });
      refreshSetup();
    };
    const id = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [range, load, refreshSetup]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const chooseRange = (r) => {
    setRange(r);
    try { localStorage.setItem(RANGE_KEY, r); } catch { /* not remembered */ }
  };
  const saveCards = (next) => {
    setCards(next);
    try { localStorage.setItem(CARDS_KEY, JSON.stringify(next)); } catch { /* not remembered */ }
  };
  const toggleCard = (key) => {
    if (key === 'setup') {
      const hide = !checklistHidden;
      setChecklistDismissed(tenantKey, hide);
      setChecklistHidden(hide);
      return;
    }
    saveCards({ ...cards, [key]: !cards[key] });
  };
  const resetCards = () => {
    saveCards(Object.fromEntries(CARD_KEYS.map(k => [k, true])));
    setChecklistDismissed(tenantKey, false);
    setChecklistHidden(false);
  };

  const timeZone = data?.timezone || tenant?.timezone || user?.tenant?.timezone || 'Asia/Dubai';
  const currency = data?.currency || tenant?.currency || 'AED';
  const lang = i18n.resolvedLanguage || i18n.language;

  // What this user can open (cards hide their links otherwise)
  const reachable = new Set(shellNavFor(user).flatMap(g => g.items.flatMap(i => i.routes)));
  // Business type (first-run popup on the live map): this browser's copy, else the company setting once
  const [businessType, setBusinessType] = useState(() => cachedBusinessType(tenant?.id));
  useEffect(() => {
    if (!canConfigure || businessType || !setup || isSetupComplete(setup)) return undefined;
    let alive = true;
    api.get('/settings').then(res => {
      const type = res?.data?.settings?.business_type;
      if (!alive || !['logistics', 'merchant'].includes(type)) return;
      try { localStorage.setItem(`traseallo.businessType:${tenant?.id || 'default'}`, type); } catch { /* storage blocked */ }
      setBusinessType(type);
    }).catch(() => {});
    return () => { alive = false; };
  }, [canConfigure, businessType, setup, tenant?.id]);
  const setupIncomplete = canConfigure && !!setup && !isSetupComplete(setup, businessType);
  const showSetup = setupIncomplete && !checklistHidden;
  const neverOrdered = setup ? setup.orders === 0 : (data ? data.kpis.orders === 0 && !(data.recent?.total) : false);
  const hasOrders = setup ? setup.orders > 0 : false;

  const hour = hourIn(now, timeZone);
  const greetKey = hour >= 5 && hour < 12 ? 'good_morning' : hour >= 12 && hour < 17 ? 'good_afternoon' : 'good_evening';
  const name = firstName(user?.full_name || user?.username);
  const counts = data?.counts;
  const subMeta = setupIncomplete && neverOrdered
    ? t('home.subtitle_setup', 'Finish setup to dispatch your first delivery')
    : counts
      ? [
        t('home.counts.zones', '{{count}} zones', { count: counts.zones }),
        t('home.counts.drivers', '{{count}} drivers', { count: counts.drivers }),
        t('home.counts.merchants', '{{count}} merchants', { count: counts.merchants }),
      ].map(text => text.replace(/ /g, NBSP)).join(' · ')
      : '';

  const left = ['chart', 'recent'].filter(k => cards[k]);
  const right = ['fleet', 'cash', 'zones'].filter(k => cards[k]);

  return (
    <div className="hm-root">
      {showSetup && <SetupStrip setup={setup} hasOrders={hasOrders} businessType={businessType} />}

      {loading && !data ? (
        <HomeSkeleton />
      ) : (
        <>
          <header className="hm-head">
            <div className="hm-head-titles">
              <h1 className="hm-title">
                {name ? t('home.greeting', '{{greeting}}, {{name}}', { greeting: t(`dashboard.${greetKey}`), name }) : t(`dashboard.${greetKey}`)}
              </h1>
              <p className="hm-sub">
                <span className="hm-sub-date">{fmtLongDate(now, timeZone, lang)} · {fmtClock(now, timeZone)}</span>
                {subMeta && (
                  <>
                    <span className="hm-sub-sep" aria-hidden="true">·</span>
                    <span className="hm-sub-meta">{subMeta}</span>
                  </>
                )}
              </p>
            </div>
            <div className="hm-head-actions">
              <div className="hm-segmented" role="group" aria-label={t('home.range.label', 'Period')}>
                {RANGES.map(r => (
                  <button key={r} type="button" className={`hm-segment${range === r ? ' is-active' : ''}`}
                    aria-pressed={range === r} onClick={() => chooseRange(r)}>
                    {t(`home.range.${r}`, r === 'today' ? 'Today' : r === '7d' ? '7 days' : '30 days')}
                  </button>
                ))}
              </div>
              <div className="hm-custom-anchor">
                <HomeButton variant="secondary" LeadingIcon={SettingsIcon} onClick={() => setCustomOpen(o => !o)}
                  aria-expanded={customOpen} aria-haspopup="true">
                  {t('home.customise', 'Customise')}
                </HomeButton>
                {customOpen && (
                  <CustomisePanel
                    cards={{ ...cards, setup: !checklistHidden }}
                    onToggle={toggleCard}
                    onReset={resetCards}
                    showSetup={setupIncomplete}
                    onClose={() => setCustomOpen(false)}
                  />
                )}
              </div>
              {reachable.has('/orders') && (
                <HomeButton to={NEW_ORDER_PATH} LeadingIcon={Plus}>{t('home.new_order', 'New order')}</HomeButton>
              )}
            </div>
          </header>

          {failed && (
            <div className="hm-alert" role="alert">
              <TriangleAlert size={17} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
              <span>{data
                ? t('dashboard.refresh_failed', "Couldn't refresh the dashboard. Showing the last loaded data.")
                : t('dashboard.load_failed', "Couldn't load dashboard data. Check your connection and try again.")}</span>
              <button type="button" onClick={() => load(range)}>{t('common.retry', 'Retry')}</button>
            </div>
          )}

          {data && (
            <div className={`hm-body${loading ? ' is-busy' : ''}`} aria-busy={loading}>
              {cards.kpis && <KpiRow data={data} range={range} />}
              {(left.length > 0 || right.length > 0) && (
                <div className={`hm-grid${left.length && right.length ? '' : ' is-single'}`}>
                  {left.length > 0 && (
                    <div className="hm-col-main">
                      {cards.chart && (
                        <ChartCard data={data} range={range} timeZone={timeZone} neverOrdered={neverOrdered}
                          canReports={reachable.has('/reports')} />
                      )}
                      {cards.recent && (
                        <RecentOrdersCard data={data} range={range} timeZone={timeZone} currency={currency} neverOrdered={neverOrdered} />
                      )}
                    </div>
                  )}
                  {right.length > 0 && (
                    <div className="hm-col-side">
                      {cards.fleet && <FleetCard data={data} timeZone={timeZone} canLiveMap={reachable.has('/live-map')} />}
                      {cards.cash && <CashCard data={data} range={range} currency={currency} canReconcile={reachable.has('/cod')} />}
                      {cards.zones && (
                        <TopZonesCard data={data} range={range} canZones={reachable.has('/zones')} canConfigure={canConfigure} />
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
