/**
 * One merchant's profile (release 1.8b, Figma Merchants M0 215:1857 and M2 218:354). It replaces the old drawer.
 * Header: the merchant, its status and health, who they are, and WhatsApp, Statement, Open in Dispatch and New order
 * for them. Tabs (?tab=): Overview (as M2), Orders, Customers (M7, release 1.8f-a: their customers, only for people who
 * can open Merchants, the overview's can_merchants), Prices, Pickups (M4, release 1.8d-a), Money (the statement, only for
 * people who can open Cashflow), Performance (M8, release 1.8f-d: on time to their promise, first try, came back, on time
 * by week and why orders were late, only with the overview's can_merchants), Cases (M9, release 1.8f-f: the merchant's
 * cases and their threads, only with the overview's can_cases: Merchants or Cashflow) and Settings (details, portal, active,
 * and the Delivery promise card for the same people). The editing dialogs stay on the Merchants page (pages/Clients.jsx), which
 * passes them in.
 * Data: GET /clients/:id (the record), GET /clients/:id/overview (numbers, per day, areas, recent, reasons, money) and
 * GET /dispatch/merchants/:id/panel (pickups still to collect today).
 * A sign up through the company link (release 1.8e, R15): the chip and the banner with OK and Decline
 * (MerchantApproval.jsx) on every tab; New order, Statement, Pause, Credit, Activate and the portal buttons wait for the OK.
 */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { NavArrowLeft, NavArrowRight } from 'iconoir-react';
import api from '../../lib/api';
import { buildClientMessage, shareViaWhatsApp } from '../../lib/whatsapp';
import { formatServerDate } from '../../lib/dates';
import { isRtlLang } from '../../lib/rtl';
import NumberCard, { NumberCards } from '../ui/NumberCard';
import MerchantStatement from '../merchant-statement/MerchantStatement';
import MerchantPrices from './MerchantPrices';
import MerchantPickups from './MerchantPickups';
import MerchantCustomers from './MerchantCustomers';
import PauseCard, { PausedChip } from './MerchantPause';
import CreditCard from './MerchantCredit';
import TriesCard from './DeliveryTries';
import FeePayerCard from './FeePayerCard';
import MerchantPerformance, { PromiseCard } from './MerchantPerformance';
import MerchantCases from './MerchantCases';
import { ApprovalBanner, ApprovalChip, approvalState } from './MerchantApproval';
import { kindLabel, payoutLabel, pickupPlanText } from '../../lib/merchantSignup';
import './MerchantProfile.css';

const TABS = ['overview', 'orders', 'customers', 'prices', 'pickups', 'money', 'performance', 'cases', 'settings'];
const OPEN = ['pending', 'confirmed', 'pickup_assigned', 'assigned', 'accepted', 'picked_up', 'in_transit', 'delivery_assigned', 'out_for_delivery'];
const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const initials = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '·';
// A name or reason in another script keeps its own direction inside the sentence (first strong isolate)
const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;

export default function MerchantProfile({ id, reloadKey = 0, isAdmin = false, invitingId = null, onEdit, onToggle, onInvite, onPortal, onFees, onToast }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const rtl = isRtlLang(lang);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [client, setClient] = useState(null);
  const [ov, setOv] = useState(null);
  const [pickups, setPickups] = useState(null);
  const [placeCount, setPlaceCount] = useState(null);
  const [custCount, setCustCount] = useState(null); // the Customers tab's own count (release 1.8f-a)
  const [caseCount, setCaseCount] = useState(null); // the Cases tab's own open count (release 1.8f-f)
  const [error, setError] = useState('');
  const tabsRef = useRef(null);

  const load = useCallback(async () => {
    setError('');
    const [c, o, p] = await Promise.all([
      api.get(`/clients/${id}`).catch(() => null),
      api.get(`/clients/${id}/overview`).catch(() => null),
      api.get(`/dispatch/merchants/${id}/panel`).catch(() => null),
    ]);
    if (!c?.success || !o?.success) { setError(c?.message || o?.message || t('merchantProfile.err_load', 'Couldn’t load this merchant. Try again.')); return; }
    setClient(c.data); setOv(o.data); setPickups(p?.success ? p.data?.pickup || null : null);
  }, [id, t]);
  useEffect(() => { setClient(null); setOv(null); setPlaceCount(null); setCustCount(null); setCaseCount(null); load(); }, [load, reloadKey]);
  // After a case action (release 1.8f-f, review Nov 13): the header's claim and numbers again, quietly. A failed read keeps
  // what is shown, so the Cases tab and a half written reply never give way to the error screen
  const refreshQuiet = useCallback(async () => {
    const [c, o] = await Promise.all([api.get(`/clients/${id}`).catch(() => null), api.get(`/clients/${id}/overview`).catch(() => null)]);
    if (c?.success) setClient(c.data);
    if (o?.success) setOv(o.data);
  }, [id]);

  const canMoney = !!ov?.can_money;
  // Customers and Performance only for people who can open Merchants, checked on the server (releases 1.8f-a and 1.8f-d,
  // D159): without it ?tab=customers and ?tab=performance open Overview and nothing asks for them
  const canMerchants = !!ov?.can_merchants;
  // Cases for people with Merchants or Cashflow, checked on the server (release 1.8f-f, R25): without it ?tab=cases opens Overview
  const canCases = !!ov?.can_cases;
  const tabs = TABS.filter(k => (k !== 'money' || canMoney) && ((k !== 'customers' && k !== 'performance') || canMerchants) && (k !== 'cases' || canCases));
  const tab = tabs.includes(params.get('tab')) ? params.get('tab') : 'overview';
  // A tab switch drops the open customer card (?customer=) and the open case (?case=)
  const goTab = (k) => setParams(prev => { const n = new URLSearchParams(prev); n.delete('customer'); n.delete('case'); if (k === 'overview') n.delete('tab'); else n.set('tab', k); return n; }, { replace: true });
  // The open tab stays in sight when the tab bar scrolls sideways (phones): the bar scrolls to it, never the page
  useEffect(() => {
    const bar = tabsRef.current;
    const on = bar?.querySelector('button.on');
    if (!bar || !on) return;
    const b = bar.getBoundingClientRect();
    const r = on.getBoundingClientRect();
    if (r.left < b.left) bar.scrollLeft -= b.left - r.left + 12;
    else if (r.right > b.right) bar.scrollLeft += r.right - b.right + 12;
  }, [tab, ov, client]);

  const cur = ov?.currency || '';
  const money = (v) => `${cur} ${amt(v)}`.trim();
  const m = ov?.merchant;
  const name = m?.name || client?.company_name || client?.full_name || '';
  const typeLabel = (k) => (!k ? '' : k === 'other' ? t('merchantsList.type_other', 'Other') : t(`pricing.client_types.${k}`, k));
  const weekday = (d) => new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 1 + d))); // Nov 1 2026 is a Sunday
  const dayName = (key, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => {
    if (!key) return '';
    const [y, mo, d] = key.split('-').map(Number);
    return new Intl.DateTimeFormat(lang, { ...opts, timeZone: 'UTC' }).format(new Date(Date.UTC(y, mo - 1, d)));
  };
  const since = m?.since ? new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(new Date(m.since)) : '';
  const statusLabel = (s) => t(`orderDetail.status.${s}`, s);
  const healthLabel = {
    dropping: t('merchantsList.h_dropping', 'Orders dropping'),
    returns: t('merchantsList.h_returns', 'High returns'),
    quiet: t('merchantsList.h_quiet', 'Quiet'),
    overdue: t('merchantsList.h_overdue', 'Overdue'),
    over_limit: t('merchantCredit.h_over_limit', 'Over credit limit'),
    claim: t('merchantCases.h_claim', 'Claim open'), // an open money case (release 1.8f-f, D34)
  };
  const openDispatch = () => navigate(`/dispatch?view=list&client_id=${id}`);
  const openOrder = (orderId) => navigate(`/dispatch?view=list&order=${orderId}`);
  const newOrder = () => navigate(`/dispatch?new=1&merchant=${id}`);
  const whatsapp = () => { if (m?.phone) window.open(`https://wa.me/${String(m.phone).replace(/\D/g, '')}`, '_blank', 'noopener,noreferrer'); };

  if (error) {
    return (
      <div className="mpf">
        <Link className="mpf-back" to="/clients">{rtl ? <NavArrowRight width={16} height={16} /> : <NavArrowLeft width={16} height={16} />} {t('merchantStatement.back', 'All merchants')}</Link>
        <div className="mpf-error" role="alert">{error} <button type="button" className="mpf-btn" onClick={load}>{t('common.retry', 'Try again')}</button></div>
      </div>
    );
  }
  if (!ov || !client) return <div className="mpf"><div className="mpf-loading">{t('common.loading', 'Loading…')}</div></div>;

  // A sign up waits for OK or Decline (release 1.8e); the record fills in what the overview leaves out for the dialogs
  const who = { ...client, ...m };
  const approval = approvalState(who);
  const approved = approval === 'approved';
  const n = ov.numbers;
  const trendChip = n.trend == null ? null : n.trend > 0
    ? { text: t('merchantsList.up', { pct: n.trend, defaultValue: 'up {{pct}}%' }), tone: 'success' }
    : n.trend < 0 ? { text: t('merchantsList.down', { pct: Math.abs(n.trend), defaultValue: 'down {{pct}}%' }), tone: 'danger' }
      : { text: t('merchantsList.same', 'same'), tone: 'info' };
  const avg = n.avg_delivery_min == null ? null : n.avg_delivery_min >= 60
    ? t('merchantProfile.h_min', { h: Math.floor(n.avg_delivery_min / 60), m: n.avg_delivery_min % 60, defaultValue: '{{h}} h {{m}} min' })
    : t('merchantProfile.min', { m: n.avg_delivery_min, defaultValue: '{{m}} min' });
  const mo = ov.money;
  const payDay = mo?.next_payout?.day ? dayName(mo.next_payout.day, { weekday: 'short' }) : '';
  const pct = (v) => (v == null ? t('merchantsList.none', 'none') : `${Math.round(v)}%`);

  const maxDay = Math.max(1, ...ov.per_day.map(d => d.n));
  const ordersPerDay = ov.per_day.reduce((s, d) => s + d.n, 0);

  const header = (
    <header className="mpf-head">
      <Link className="mpf-back" to="/clients">{rtl ? <NavArrowRight width={16} height={16} /> : <NavArrowLeft width={16} height={16} />} {t('merchantStatement.back', 'All merchants')}</Link>
      <div className="mpf-id">
        <span className="mpf-logo" aria-hidden="true">{initials(name)}</span>
        <div className="mpf-who">
          <div className="mpf-name-row">
            <h1>{name}</h1>
            {approved
              ? <span className={`mpf-chip ${m.is_active ? 'is-ok' : 'is-off'}`}>{m.is_active ? t('merchantsList.s_active', 'Active') : t('merchantsList.s_inactive', 'Not active')}</span>
              : <ApprovalChip approval={who.approval} />}
            <PausedChip pause={m.pause} />
            {m.health.filter(h => healthLabel[h]).map(h => <span key={h} className="mpf-chip is-warn">{healthLabel[h]}</span>)}
          </div>
          <p className="mpf-sub">
            {/* What they sell (release 1.8e), else the price type */}
            {[who.business_kind ? kindLabel(t, who.business_kind) : typeLabel(m.type), since && t('merchantProfile.since', { date: since, defaultValue: 'with you since {{date}}' }), m.contact].filter(Boolean).join(' · ')}
            {m.phone && <>{' · '}<bdi dir="ltr">{m.phone}</bdi></>}
          </p>
        </div>
        <div className="mpf-actions">
          <button type="button" className="mpf-btn" onClick={openDispatch}>{t('merchantProfile.open_dispatch', 'Open in Dispatch')}</button>
          {m.phone && <button type="button" className="mpf-btn" onClick={whatsapp}>{t('merchantPanel.whatsapp', 'WhatsApp')}</button>}
          {canMoney && approved && <button type="button" className="mpf-btn" onClick={() => goTab('money')}>{t('merchantsList.statement', 'Statement')}</button>}
          {approved && <button type="button" className="mpf-btn primary" onClick={newOrder}>{t('merchantProfile.new_order', { name: iso(name), defaultValue: 'New order for {{name}}' })}</button>}
        </div>
      </div>
      <nav ref={tabsRef} className="mpf-tabs" role="tablist" aria-label={t('merchantProfile.tabs', 'Merchant')}>
        {tabs.map(k => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => goTab(k)}>
            {t(`merchantProfile.tab_${k}`, k)}
            {k === 'orders' && <span className="mpf-count">{n.orders_total.toLocaleString('en-US')}</span>}
            {/* Their customers: the tab's own count once it loads, else the overview's; none at 0 or unknown (R20) */}
            {k === 'customers' && (custCount ?? n.customers) > 0 && <span className="mpf-count">{(custCount ?? n.customers).toLocaleString('en-US')}</span>}
            {k === 'pickups' && (placeCount ?? ov.saved_pickups.length) > 0 && <span className="mpf-count">{placeCount ?? ov.saved_pickups.length}</span>}
            {/* Open cases of every kind: the tab's own count once it loads, else the overview's; none at 0 or unknown (D157) */}
            {k === 'cases' && (caseCount ?? n.cases_open) > 0 && <span className="mpf-count">{Number(caseCount ?? n.cases_open).toLocaleString('en-US')}</span>}
          </button>
        ))}
      </nav>
    </header>
  );

  return (
    <div className="mpf">
      {header}
      <ApprovalBanner merchant={who} onChanged={load} />

      {tab === 'overview' && (<>
        <NumberCards label={t('merchantProfile.numbers', 'This merchant in numbers')}>
          <NumberCard label={t('merchantsList.n_orders', 'Orders in 30 days')} icon="parcel" value={n.orders_30d.toLocaleString('en-US')} chip={trendChip} />
          <NumberCard label={t('merchantProfile.first_try', 'Delivered first try')} icon="check" value={pct(n.first_try_pct)} />
          <NumberCard label={t('merchantProfile.came_back', 'Came back')} icon="return-box" value={pct(n.returns_pct)}
            tone={n.returns_pct > 10 ? 'attention' : 'default'} />
          <NumberCard label={t('merchantProfile.avg_delivery', 'Average delivery')} icon="stopwatch" value={avg || t('merchantsList.none', 'none')} />
          {mo && (mo.they_owe > 0.004
            ? <NumberCard label={t('merchantProfile.they_owe', 'They owe you')} icon="money-in" value={money(mo.they_owe)} tone={mo.overdue ? 'attention' : 'default'}
                sub={mo.overdue ? t('merchantsList.they_owe_overdue', 'they owe · overdue') : undefined} />
            : <NumberCard label={t('merchantProfile.you_owe', 'You owe them')} icon="money-out" value={money(mo.you_owe)}
                sub={mo.you_owe > 0.004 && payDay ? t('merchantProfile.payout_on', { day: payDay, defaultValue: 'payout {{day}}' }) : undefined} />)}
        </NumberCards>

        <div className="mpf-grid">
          <div className="mpf-main">
            <section className="mpf-card">
              <div className="mpf-card-head">
                <h2>{t('merchantProfile.per_day', 'Orders per day · last 30 days')}</h2>
                {ov.busiest_weekday != null && <span className="mpf-muted">{t('merchantProfile.busiest', { day: weekday(ov.busiest_weekday), defaultValue: 'Busiest: {{day}}' })}</span>}
              </div>
              {ordersPerDay === 0 ? <p className="mpf-empty">{t('merchantProfile.no_orders_30', 'No orders in the last 30 days.')}</p> : (
                <div className="mpf-bars" role="img"
                  aria-label={t('merchantProfile.per_day_aria', { count: ordersPerDay, defaultValue: '{{count}} orders in the last 30 days, one bar per day' })}>
                  {ov.per_day.map(d => {
                    const tip = t('merchantProfile.day_tip', { day: dayName(d.day), count: d.n, defaultValue: '{{day}}: {{count}} orders' });
                    return (
                      <span key={d.day} className="mpf-bar" title={tip} aria-hidden="true">
                        <i style={{ height: `${d.n ? Math.max(4, Math.round((d.n / maxDay) * 100)) : 0}%` }} />
                        <em className="mpf-tip">{tip}</em>
                      </span>
                    );
                  })}
                </div>
              )}
            </section>

            <div className="mpf-two">
              <section className="mpf-card">
                <h2>{t('merchantProfile.areas', 'Where their orders go')}</h2>
                {ov.areas.length === 0 ? <p className="mpf-empty">{t('merchantProfile.no_orders_30', 'No orders in the last 30 days.')}</p> : (
                  <ul className="mpf-rows">
                    {ov.areas.map((a, i) => (
                      <li key={i}>
                        <span>{a.name ? iso(a.name) : t('merchantProfile.no_area', 'No area given')}
                          {a.outside && <span className="mpf-note is-warn">{' · '}{t('merchantProfile.outside', 'outside your areas')}</span>}</span>
                        <b className={a.outside ? 'is-warn' : ''}>{a.n}</b>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="mpf-card">
                <h2>{t('merchantProfile.recent', 'Recent orders')}</h2>
                {ov.recent.length === 0 ? <p className="mpf-empty">{t('merchantsList.no_orders_yet', 'no orders yet')}</p> : (
                  <ul className="mpf-rows">
                    {ov.recent.map(o => {
                      const tone = o.status === 'delivered' ? 'is-ok' : ['failed', 'returned'].includes(o.status) ? 'is-bad' : o.status === 'cancelled' ? '' : 'is-warn';
                      return (
                        <li key={o.id}>
                          <button type="button" className="mpf-link" onClick={() => openOrder(o.id)}>
                            <bdi dir="ltr">{o.order_number}</bdi>{o.area && <span className="mpf-muted">{' · '}{iso(o.area)}</span>}
                          </button>
                          <span className={`mpf-status ${tone}`}>{statusLabel(o.status)}{o.failure_reason && ['failed', 'returned'].includes(o.status) ? ` · ${iso(o.failure_reason)}` : ''}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>

            {ov.not_first_time.total > 0 && (
              <section className="mpf-card">
                <h2>{t('merchantProfile.not_first', { count: ov.not_first_time.total, defaultValue: 'Why {{count}} orders did not arrive first time' })}</h2>
                <ul className="mpf-rows">
                  {ov.not_first_time.reasons.map((r, i) => (
                    <li key={i}><span>{r.reason ? iso(r.reason) : t('merchantPanel.no_reason', 'no reason given')}</span><b>{r.n}</b></li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <aside className="mpf-side">
            <section className="mpf-card">
              <h2>{t('merchantProfile.contact', 'Contact')}</h2>
              <dl className="mpf-dl">
                {m.contact && <><dt>{t('merchantProfile.owner', 'Owner')}</dt><dd>{m.contact}</dd></>}
                {m.phone && <><dt>{t('merchantProfile.phone', 'Phone and WhatsApp')}</dt><dd><bdi dir="ltr">{m.phone}</bdi></dd></>}
                {m.phone_alt && <><dt>{t('clients.profile.alt_phone', 'Alt Phone')}</dt><dd><bdi dir="ltr">{m.phone_alt}</bdi></dd></>}
                {m.email && <><dt>{t('clients.profile.email', 'Email')}</dt><dd><bdi dir="ltr">{m.email}</bdi></dd></>}
                {m.address && <><dt>{t('clients.profile.address', 'Address')}</dt><dd>{m.address}</dd></>}
              </dl>
            </section>
            <section className="mpf-card">
              <h2>{t('merchantPanel.pickups', 'Pickups')}</h2>
              <dl className="mpf-dl">
                {ov.saved_pickups.length > 0
                  ? ov.saved_pickups.slice(0, 2).map((a, i) => <Fragment key={i}><dt>{a.label || t('merchantProfile.pickup_place', 'Pickup place')}</dt><dd>{a.address}</dd></Fragment>)
                  : <><dt>{t('merchantProfile.pickup_place', 'Pickup place')}</dt><dd>{m.address || t('merchantsList.none', 'none')}</dd></>}
                {/* Every open pickup, any day (the Dispatch panel's count); the Pickups tab splits them by day */}
                <dt>{t('merchantPickups.next', 'Next pickups')}</dt>
                <dd className={pickups?.parcels > 0 ? 'is-ok' : ''}>{pickups?.parcels > 0
                  ? t('merchantProfile.to_collect', { count: pickups.parcels, defaultValue: '{{count}} parcels to collect' })
                  : t('merchantProfile.nothing_collect', 'Nothing to collect')}</dd>
              </dl>
              <button type="button" className="mpf-link mpf-more" onClick={() => goTab('pickups')}>{t('merchantProfile.open_pickups', 'Open pickups')}</button>
            </section>
            {mo && (
              <section className="mpf-card">
                <h2>{t('merchantProfile.money', 'Money')}</h2>
                <dl className="mpf-dl">
                  <dt>{payDay ? t('merchantProfile.next_payout_day', { day: dayName(mo.next_payout.day), defaultValue: 'Next payout, {{day}}' }) : t('merchantProfile.next_payout', 'Next payout')}</dt>
                  <dd><bdi dir="ltr">{money(mo.next_payout.amount)}</bdi></dd>
                  {mo.they_owe > 0.004 && <><dt>{t('merchantProfile.they_owe', 'They owe you')}</dt><dd className={mo.overdue ? 'is-bad' : ''}><bdi dir="ltr">{money(mo.they_owe)}</bdi></dd></>}
                  <dt>{t('merchantProfile.paid_month', 'Paid this month')}</dt><dd><bdi dir="ltr">{money(mo.paid_this_month)}</bdi></dd>
                  <dt>{t('merchantProfile.fees_month', 'Fees this month')}</dt><dd><bdi dir="ltr">{money(mo.fees_this_month)}</bdi></dd>
                </dl>
                <button type="button" className="mpf-link mpf-more" onClick={() => goTab('money')}>{t('merchantProfile.open_statement', 'Open statement')}</button>
              </section>
            )}
          </aside>
        </div>
      </>)}

      {tab === 'orders' && <OrdersTab id={id} total={n.orders_total} money={money} statusLabel={statusLabel} onOpen={openOrder} onDispatch={openDispatch} />}

      {/* Their customers as M7 (release 1.8f-a): the book, the search, one customer's card, read only */}
      {tab === 'customers' && canMerchants && <MerchantCustomers id={id} name={name} reloadKey={reloadKey} onCount={setCustCount} onOpenOrder={openOrder} />}

      {/* Prices as M3 (release 1.8c-a): the list against your standard, their own charges, extras, profit */}
      {tab === 'prices' && <MerchantPrices id={id} reloadKey={reloadKey} onFees={() => onFees?.(client)} onToast={onToast} />}

      {/* Pickups as M4 (release 1.8d-a): their pickup places, the next pickups and the last 14 days */}
      {tab === 'pickups' && <MerchantPickups id={id} name={name} reloadKey={reloadKey} onCount={setPlaceCount} onChanged={load} onEdit={() => onEdit?.(client)} onToast={onToast} />}

      {tab === 'money' && canMoney && <div className="mpf-money"><MerchantStatement base={`/clients/${id}`} /></div>}

      {/* Performance as M8 (release 1.8f-d): on time to their promise, first try, came back, the weeks and why late */}
      {tab === 'performance' && canMerchants && <MerchantPerformance id={id} name={name} reloadKey={reloadKey} onToast={onToast} />}

      {/* Cases as M9 (release 1.8f-f): the cases card and the thread; the header's health follows each action */}
      {tab === 'cases' && canCases && <MerchantCases key={`${id}-${reloadKey}`} id={id} name={name} approved={approved} onCount={setCaseCount} onChanged={refreshQuiet} onToast={onToast} />}

      {tab === 'settings' && (
        <div className="mpf-settings">
          {/* Two columns (release 1.8d-b1): details and status, then the portal and new orders */}
          <div className="mpf-col">
            <section className="mpf-card">
              <div className="mpf-card-head">
                <h2>{t('merchantProfile.details', 'Details')}</h2>
                <button type="button" className="mpf-btn" onClick={() => onEdit?.(client)}>{t('clients.button.edit', 'Edit')}</button>
              </div>
              <dl className="mpf-dl">
                {/* The overview's one rule, as the header: with no contact person the business name is the full name */}
                <dt>{t('merchantProfile.business', 'Business name')}</dt><dd>{m.name || name || t('settings.not_set', 'Not set')}</dd>
                <dt>{t('signupOk.contact_person', 'Contact person')}</dt><dd>{m.contact || t('settings.not_set', 'Not set')}</dd>
                {/* What they sell, their pickup days and Paid by (release 1.8e, R19 to R21; changed in Edit) */}
                <dt>{t('signupOk.business_type', 'Business type')}</dt><dd>{who.business_kind ? kindLabel(t, who.business_kind) : typeLabel(who.type) || t('settings.not_set', 'Not set')}</dd>
                <dt>{t('clients.profile.phone', 'Phone')}</dt><dd>{client.phone ? <bdi dir="ltr">{client.phone}</bdi> : '—'}</dd>
                <dt>{t('clients.profile.email', 'Email')}</dt><dd>{client.email ? <bdi dir="ltr">{client.email}</bdi> : '—'}</dd>
                <dt>{t('clients.profile.address', 'Address')}</dt><dd>{m.address || '—'}</dd>
                <dt>{t('signupOk.pickup_times', 'Pickup times')}</dt><dd>{pickupPlanText(t, who.pickup_plan) || t('settings.not_set', 'Not set')}</dd>
                <dt>{t('clients.profile.zone', 'Zone')}</dt><dd>{m.zone || '—'}</dd>
                <dt>{t('clients.drawer.credit_limit', 'Credit limit')}</dt><dd>{m.credit_limit ? <bdi dir="ltr">{money(m.credit_limit)}</bdi> : t('clients.drawer.no_limit', 'No limit')}</dd>
                <dt>{t('signupOk.paid_by', 'Paid by')}</dt><dd>{who.payout_method ? payoutLabel(t, who.payout_method) : t('settings.not_set', 'Not set')}</dd>
                {client.notes && <><dt>{t('clients.profile.notes', 'Notes')}</dt><dd>{client.notes}</dd></>}
              </dl>
            </section>
            <section className="mpf-card">
              <h2>{t('merchantProfile.status', 'Status')}</h2>
              {/* Activate and Deactivate wait for OK or Decline on a sign up (release 1.8e, R14) */}
              {!approved ? (<>
                <p className="mpf-big">{approval === 'pending' ? t('signupOk.chip_pending', 'Waiting for your OK') : t('signupOk.chip_declined', 'Sign up declined')}</p>
                <p className="mpf-muted">{approval === 'pending'
                  ? t('signupOk.decide_first', 'OK or decline this sign up first.')
                  : t('signupOk.declined_hint', 'They can’t sign in. OK them instead to open their account.')}</p>
              </>) : (<>
              <p className="mpf-big">{m.is_active ? t('merchantsList.s_active', 'Active') : t('merchantsList.s_inactive', 'Not active')}</p>
              {(!m.is_active || ['active', 'temporary'].includes(client.portal_status)) && (
                <p className="mpf-muted">{m.is_active
                  ? t('merchantProfile.active_hint', 'They can sign in to their portal.')
                  : t('merchantProfile.inactive_hint', 'They can’t sign in to their portal. Their orders and money stay as they are.')}</p>
              )}
              <button type="button" className={`mpf-btn${m.is_active ? ' danger' : ''}`} onClick={() => onToggle?.(client)}>
                {m.is_active ? t('clients.button.deactivate', 'Deactivate') : t('clients.button.activate', 'Activate')}
              </button>
              </>)}
            </section>
            {/* Who pays the delivery fee: the merchant from their cash, or the customer at the door (docs/fee-payer-2026-11) */}
            {canMerchants && <FeePayerCard id={id} onToast={onToast} />}
            {/* Tries and days after a failed try (release 1.8d-c, D137) */}
            <TriesCard id={id} onToast={onToast} />
            {/* The delivery promise their Performance tab measures on time against (release 1.8f-d, D170) */}
            {canMerchants && <PromiseCard id={id} name={name} onToast={onToast} />}
          </div>
          <div className="mpf-col">
            <section className="mpf-card">
              <h2>{t('merchantProfile.portal', 'Merchant portal')}</h2>
              {/* A declined sign up's login is off; the invite and password buttons wait for the OK (release 1.8e, R14) */}
              <p className="mpf-big">{approval === 'declined' ? t('clients.portal.none', 'No Access') : t(`clients.portal.${client.portal_status || 'none'}`, client.portal_status || 'none')}</p>
              {approved && <div className="mpf-btns">
                {client.email && ['none', 'invited'].includes(client.portal_status) && (
                  <button type="button" className="mpf-btn" disabled={invitingId === client.id} onClick={() => onInvite?.(client)}>
                    {client.portal_status === 'invited' ? t('clients.button.resend_invite_full') : t('clients.button.send_invite_full')}
                  </button>
                )}
                {(client.email || client.phone) && (
                  <button type="button" className="mpf-btn" onClick={() => onPortal?.(client)}>
                    {['active', 'temporary'].includes(client.portal_status) ? t('clients.portal_pw.reset_button', 'Reset portal password') : t('clients.portal_pw.set_button', 'Set portal password')}
                  </button>
                )}
                {client.phone && (
                  <button type="button" className="mpf-btn" onClick={() => shareViaWhatsApp(client.phone, buildClientMessage(client, t, `${window.location.origin}/merchant/login`))}>
                    {t('whatsapp.share_portal_access', 'Share Portal Access via WhatsApp')}
                  </button>
                )}
              </div>}
            </section>
            {/* Pause new orders (release 1.8d-b1, D126 to D130) */}
            {approved && <PauseCard id={id} name={name} phone={client.phone} pause={m.pause} onChanged={load} onToast={onToast} />}
            {/* The credit limit (release 1.8d-b2, D131 to D135) */}
            {approved && <CreditCard id={id} currency={ov.currency} onChanged={load} onToast={onToast} />}
          </div>
        </div>
      )}
    </div>
  );
}

/** Orders tab: this merchant's orders, newest first; a row opens the order in Dispatch */
function OrdersTab({ id, total, money, statusLabel, onOpen, onDispatch }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    setLoading(true); setErr('');
    api.get('/orders', { params: { client_id: id, page, limit: 25 } }).then((r) => {
      if (!live) return;
      if (!r?.success) { setErr(t('merchantProfile.err_orders', 'Couldn’t load the orders. Try again.')); return; }
      const list = r.data || [];
      setRows(prev => (page === 1 ? list : [...prev, ...list]));
      const pg = r.pagination || {};
      setMore(pg.total != null ? page * 25 < Number(pg.total) : list.length === 25);
    }).catch(() => live && setErr(t('merchantProfile.err_orders', 'Couldn’t load the orders. Try again.'))).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [id, page, t]);
  const tone = (s) => (s === 'delivered' ? 'is-ok' : ['failed', 'returned'].includes(s) ? 'is-bad' : s === 'cancelled' ? '' : OPEN.includes(s) ? 'is-warn' : '');
  return (
    <section className="mpf-card">
      <div className="mpf-card-head">
        <h2>{t('merchantProfile.orders_count', { count: total, defaultValue: '{{count}} orders' })}</h2>
        <button type="button" className="mpf-btn" onClick={onDispatch}>{t('merchantProfile.open_dispatch', 'Open in Dispatch')}</button>
      </div>
      {err && <div className="mpf-error" role="alert">{err}</div>}
      <div className="mpf-scroll">
        <table className="mpf-table">
          <thead><tr>
            <th>{t('merchantProfile.c_order', 'Order')}</th>
            <th>{t('merchantProfile.c_customer', 'Customer')}</th>
            <th>{t('merchantsList.c_status', 'Status')}</th>
            <th>{t('merchantProfile.c_cod', 'Cash to collect')}</th>
            <th>{t('merchantProfile.c_fee', 'Fee')}</th>
            <th>{t('merchantProfile.c_date', 'Date')}</th>
          </tr></thead>
          <tbody>
            {rows.map(o => (
              <tr key={o.id} tabIndex={0} onClick={() => onOpen(o.id)} onKeyDown={e => { if (e.key === 'Enter') onOpen(o.id); }}>
                <td><b><bdi dir="ltr">{o.order_number}</bdi></b>{o.reference_id && <span className="mpf-cell-sub"><bdi dir="ltr">{o.reference_id}</bdi></span>}</td>
                <td>{o.recipient_name || '—'}<span className="mpf-cell-sub">{o.recipient_area || o.zone_name || ''}</span></td>
                <td><span className={`mpf-status ${tone(o.status)}`}>{statusLabel(o.status)}</span></td>
                <td><bdi dir="ltr">{Number(o.cod_amount) > 0 ? money(o.cod_amount) : '—'}</bdi></td>
                <td><bdi dir="ltr">{money(o.delivery_fee)}</bdi></td>
                <td>{formatServerDate(o.created_at, { dateStyle: 'medium' })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!loading && rows.length === 0 && !err && <p className="mpf-empty">{t('merchantsList.no_orders_yet', 'no orders yet')}</p>}
      {more && <button type="button" className="mpf-btn mpf-more" disabled={loading} onClick={() => setPage(p => p + 1)}>{loading ? t('common.loading', 'Loading…') : t('merchantProfile.more', 'Show more')}</button>}
    </section>
  );
}
