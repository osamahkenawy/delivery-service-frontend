/**
 * The Merchants list with health (release 1.8a, Figma M1 217:166, decision D34).
 * Tabs (All merchants, Needs attention, New this month, Not active) with their counts, the filters (type, price
 * list, search), up to three health alerts, and the table: orders in 30 days with the trend, delivered, returns,
 * money, price list, portal and status. A row opens the merchant (onOpen). Data: GET /clients/health (money only for
 * people who can open Cashflow; the money column is left out for the rest). The four numbers (active merchants,
 * orders in 30 days, what you owe merchants, what they owe you) moved to Pulse (docs/pulse-2026-11), which links
 * here with ?tab=attention.
 * Release 1.8e (R10): sign ups waiting for your OK come first in the alerts, with OK right there (MerchantApproval.jsx);
 * their chips; what they sell under the name; ?tab= picks the first tab; onData(data) hands each answer to the page
 * (the Add merchant sheet's box reads its signups).
 * Release 1.8f-f (D34, R24): an open money case gives the health kind 'claim' (people with Merchants or Cashflow): the
 * "Claim open" status word, its own alert after Over credit limit with Open case on the oldest one, and in the money
 * cell (Cashflow roles) "on hold · claim open" or "on hold" in place of when the payout is due.
 * Send statements (Velora, Nov 19 2026): people who see the money choose shippers with the boxes, then Send statements
 * (SendStatementsSheet: a link to each one's statement PDF, sent from the company's WhatsApp).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { Search } from 'iconoir-react';
import api from '../../lib/api';
import { kindLabel } from '../../lib/merchantSignup';
import { caseTitle, ageText } from '../../lib/merchantCases';
import { formatServerDate } from '../../lib/dates';
import { OkDialog, DeclineDialog, approvalState } from './MerchantApproval';
import SendStatementsSheet from './SendStatementsSheet';
import './MerchantsList.css';

const TABS = ['all', 'attention', 'new', 'inactive'];
const TYPES = ['ecommerce', 'restaurant', 'corporate', 'business', 'individual', 'other'];
const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
// A name or reason in another script keeps its own direction inside the sentence (Unicode first strong isolate)
const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;

export default function MerchantsList({ onOpen, reloadKey = 0, seedSearch = '', onQuery, onData }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const urlTab = new URLSearchParams(location.search).get('tab');
  const [tab, setTab] = useState(TABS.includes(urlTab) ? urlTab : 'all');
  // ?tab= again while the list is open (the sheet's "and 2 more" opens Needs attention): each visit picks it again
  useEffect(() => { if (TABS.includes(urlTab)) setTab(urlTab); }, [location.key, urlTab]);
  const onDataRef = useRef(onData);
  onDataRef.current = onData;
  const [okFor, setOkFor] = useState(null); // the sign up whose OK dialog is open
  const [declineFor, setDeclineFor] = useState(null); // the sign up whose Decline dialog is open
  const [type, setType] = useState('');
  const [price, setPrice] = useState('');
  const [search, setSearch] = useState(seedSearch || '');
  const [typed, setTyped] = useState(seedSearch || '');
  const [limit, setLimit] = useState(25);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [chosen, setChosen] = useState(() => new Map()); // shippers chosen for Send statements: id → { id, name }
  const [sending, setSending] = useState(false);

  useEffect(() => { if (seedSearch) { setTyped(seedSearch); setSearch(seedSearch); } }, [seedSearch]);
  useEffect(() => { const id = setTimeout(() => setSearch(typed.trim()), 300); return () => clearTimeout(id); }, [typed]);
  useEffect(() => { setLimit(25); }, [tab, type, price, search]);
  useEffect(() => { onQuery?.({ tab, type, price, search }); }, [tab, type, price, search, onQuery]);

  const load = useCallback(async () => {
    setLoading(true);
    const p = new URLSearchParams({ tab, limit: String(limit) });
    if (type) p.set('type', type);
    if (price) p.set('price', price);
    if (search) p.set('search', search);
    const r = await api.get(`/clients/health?${p}`).catch(() => null);
    setLoading(false);
    // onData through a ref: a new function from the page on each render must not reload the list
    if (r?.success) { setData(r.data); setError(''); onDataRef.current?.(r.data); } else setError(r?.message || t('merchantsList.err_load', 'Couldn’t load the merchants. Try again.'));
  }, [tab, type, price, search, limit, t]);
  useEffect(() => { load(); }, [load, reloadKey]);

  const cur = data?.currency || '';
  const money = (v) => `${cur} ${amt(v)}`.trim();
  // The sign up card's dialogs get the company's name and phone the profile gives them (its pause block), so an OK or a
  // Decline from here writes the same message to the merchant ("Questions? Call us on {phone}.")
  const withCompany = (a) => ({ ...a, pause: { company: data?.signups?.company?.name || null, company_phone: data?.signups?.company?.phone || null } });
  const fmtDay = useMemo(() => {
    let f;
    try { f = new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { day: 'numeric', month: 'short' }); } catch { f = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' }); }
    return (iso) => (iso ? f.format(new Date(`${String(iso).slice(0, 10)}T12:00:00`)) : '');
  }, [lang]);
  // The next payout day's short name ("Thu"), from the company's payout days (0 = Sunday)
  const nextPayout = useMemo(() => {
    const days = data?.summary?.payout_days;
    if (!Array.isArray(days) || !days.length) return '';
    const now = new Date();
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      if (days.includes(d.getDay())) {
        try { return new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { weekday: 'short' }).format(d); } catch { return ''; }
      }
    }
    return '';
  }, [data, lang]);

  const typeLabel = (k) => (k === 'other' ? t('merchantsList.type_other', 'Other') : t(`pricing.client_types.${k}`, k));
  const tabLabel = {
    all: t('merchantsList.tab_all', 'All merchants'),
    attention: t('merchantsList.tab_attention', 'Needs attention'),
    new: t('merchantsList.tab_new', 'New this month'),
    inactive: t('merchantsList.tab_inactive', 'Not active'),
  };
  const healthLabel = {
    dropping: t('merchantsList.h_dropping', 'Orders dropping'),
    returns: t('merchantsList.h_returns', 'High returns'),
    quiet: t('merchantsList.h_quiet', 'Quiet'),
    overdue: t('merchantsList.h_overdue', 'Overdue'),
    over_limit: t('merchantCredit.h_over_limit', 'Over credit limit'),
    claim: t('merchantCases.h_claim', 'Claim open'),
  };
  const seeReturns = (id) => navigate(`/dispatch?view=list&client_id=${id}&status=returned`);
  const whatsapp = (phone) => `https://wa.me/${String(phone || '').replace(/\D/g, '')}`;

  const s = data?.summary;
  const showMoney = s && s.you_owe != null;
  // Choosing shippers for Send statements (people who see the money: the statement is Finance's)
  const rows = data?.rows || [];
  const allChosen = rows.length > 0 && rows.every(r => chosen.has(r.id));
  const toggle = (r) => setChosen(m => { const n = new Map(m); if (n.has(r.id)) n.delete(r.id); else n.set(r.id, { id: r.id, name: r.name }); return n; });
  const toggleAll = () => setChosen(m => {
    const n = new Map(m);
    if (allChosen) rows.forEach(r => n.delete(r.id)); else rows.forEach(r => n.set(r.id, { id: r.id, name: r.name }));
    return n;
  });
  const stop = (e) => e.stopPropagation();

  return (
    <div className="mrl">
      <div className="mrl-bar">
        <div className="mrl-tabs" role="tablist" aria-label={t('merchantsList.tabs', 'Merchants')}>
          {TABS.map(k => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {tabLabel[k]} <span className="mrl-count">{data?.counts?.[k] ?? ''}</span>
            </button>
          ))}
        </div>
        <div className="mrl-filters">
          <label className="mrl-search">
            <Search width={15} height={15} aria-hidden="true" />
            <input value={typed} onChange={e => setTyped(e.target.value)} placeholder={t('merchantsList.search', 'Name, phone or area')}
              aria-label={t('merchantsList.search', 'Name, phone or area')} />
          </label>
          <select value={type} onChange={e => setType(e.target.value)} aria-label={t('merchantsList.type', 'Type')}>
            <option value="">{t('merchantsList.type_all', 'Type: all')}</option>
            {TYPES.map(k => <option key={k} value={k}>{typeLabel(k)}</option>)}
          </select>
          <select value={price} onChange={e => setPrice(e.target.value)} aria-label={t('merchantsList.price', 'Price list')}>
            <option value="">{t('merchantsList.price_all', 'Price list: all')}</option>
            <option value="custom">{t('merchantsList.price_custom', 'Their own prices')}</option>
            <option value="standard">{t('merchantsList.price_standard', 'Standard')}</option>
            <option value="discount">{t('merchantsList.price_discount', 'With a discount')}</option>
          </select>
        </div>
      </div>

      {data?.alerts?.length > 0 && (
        <div className="mrl-alerts">
          {data.alerts.map(a => {
            let title, sub, action;
            if (a.kind === 'signup') {
              // Sign ups through your link that confirmed their email (release 1.8e, R10): the one waiting longest, first
              const names = (a.names || []).map(x => iso(x.name)).join(['ar', 'ur'].includes(lang) ? '، ' : ['ja', 'zh'].includes(lang) ? '、' : ', ');
              const more = (Number(a.count) || 0) - (a.names || []).length;
              // OK and Decline for the one waiting longest (the card carries its row), whatever the count (D145)
              if (Number(a.count) > 1) {
                title = t('signupOk.a_many', { count: Number(a.count), defaultValue: '{{count}} sign ups wait for your OK' });
                sub = more > 0 ? t('signupOk.a_names_more', { names, count: more, defaultValue: '{{names}} and {{count}} more' }) : names;
                action = (<>
                  <button type="button" onClick={() => setOkFor(withCompany(a))}>{t('signupOk.ok_name', { name: iso(a.name), defaultValue: 'OK {{name}}' })}</button>
                  <button type="button" onClick={() => setDeclineFor(withCompany(a))}>{t('signupOk.decline', 'Decline')}</button>
                  <button type="button" onClick={() => setTab('attention')}>{t('signupOk.see_them', 'See them')}</button>
                </>);
              } else {
                title = t('signupOk.a_one', { name: iso(a.name), defaultValue: '{{name}} signed up and waits for your OK' });
                // The sign up's day in the company's time zone, as on its profile (not the UTC day)
                sub = t('signupOk.a_one_sub', { date: formatServerDate(a.signed_up_at || a.created_at, { day: 'numeric', month: 'short' }, lang), defaultValue: 'Through your link, {{date}}' });
                action = (<>
                  <button type="button" onClick={() => setOkFor(withCompany(a))}>{t('signupOk.ok', 'OK')}</button>
                  <button type="button" onClick={() => setDeclineFor(withCompany(a))}>{t('signupOk.decline', 'Decline')}</button>
                  <button type="button" onClick={() => onOpen?.(a)}>{t('merchantsList.open', 'Open')}</button>
                </>);
              }
            } else if (a.kind === 'dropping') {
              title = t('merchantsList.a_drop', { name: iso(a.name), pct: Math.abs(a.trend || 0), defaultValue: '{{name}} orders are down {{pct}}%' });
              sub = t('merchantsList.a_drop_sub', { before: a.orders_prev, now: a.orders_30d, defaultValue: 'Was {{before}} the 30 days before, {{now}} now. Call them?' });
              action = <button type="button" onClick={() => onOpen?.(a)}>{t('merchantsList.open', 'Open')}</button>;
            } else if (a.kind === 'returns') {
              title = t('merchantsList.a_returns', { name: iso(a.name), pct: Math.round(a.returns_pct || 0), defaultValue: '{{name}}: {{pct}}% of orders come back' });
              sub = a.return_reason ? t('merchantsList.a_returns_sub', { reason: iso(a.return_reason), defaultValue: 'Most say “{{reason}}”.' }) : '';
              action = <button type="button" onClick={() => seeReturns(a.id)}>{t('merchantsList.see_returns', 'See returns')}</button>;
            } else if (a.kind === 'quiet') {
              title = t('merchantsList.a_quiet', { name: iso(a.name), count: a.quiet_days, defaultValue: '{{name}}: no orders for {{count}} days' });
              sub = a.money?.overdue
                ? t('merchantsList.a_quiet_overdue', { amount: money(a.money.overdue.amount), date: fmtDay(a.money.overdue.since), defaultValue: 'And {{amount}} overdue since {{date}}' })
                : t('merchantsList.a_quiet_sub', { date: fmtDay(a.last_order_at), defaultValue: 'Last order {{date}}' });
              action = a.phone
                ? <a href={whatsapp(a.phone)} target="_blank" rel="noopener noreferrer">{t('merchantsList.remind', 'Remind')}</a>
                : <button type="button" onClick={() => onOpen?.(a)}>{t('merchantsList.open', 'Open')}</button>;
            } else if (a.kind === 'over_limit') {
              // Over the credit limit (release 1.8d-b2, D135)
              title = t('merchantCredit.a_over', { name: iso(a.name), defaultValue: '{{name}} is over their credit limit' });
              sub = a.credit ? t('merchantCredit.a_over_sub', { used: money(a.credit.used), limit: money(a.credit.limit), defaultValue: '{{used}} against {{limit}}. Call them?' }) : '';
              action = <button type="button" onClick={() => navigate(`/clients/${a.id}?tab=settings`)}>{t('merchantsList.open', 'Open')}</button>;
            } else if (a.kind === 'claim') {
              // An open money case (release 1.8f-f, D34): the oldest one, opened at its thread
              const open = Number(a.claim?.open) || 1;
              const oldest = a.claim?.oldest;
              title = open > 1
                ? t('merchantCases.a_claims', { name: iso(a.name), count: open, n: open.toLocaleString('en-US'), defaultValue: '{{name}} has {{n}} open claims' })
                : t('merchantCases.a_claim', { name: iso(a.name), defaultValue: '{{name}} has an open claim' });
              sub = oldest ? t('merchantCases.a_claim_sub', { title: caseTitle(t, oldest), age: ageText(t, oldest.age_days), defaultValue: '{{title}} · open {{age}}' }) : '';
              action = <button type="button" onClick={() => navigate(`/clients/${a.id}?tab=cases${oldest?.id ? `&case=${oldest.id}` : ''}`)}>{t('merchantCases.open_case_btn', 'Open case')}</button>;
            } else {
              title = t('merchantsList.a_overdue', { name: iso(a.name), amount: money(a.money?.overdue?.amount), defaultValue: '{{name}}: {{amount}} overdue' });
              sub = t('merchantsList.a_overdue_sub', { date: fmtDay(a.money?.overdue?.since), defaultValue: 'Since {{date}}' });
              action = <button type="button" onClick={() => navigate(`/clients/${a.id}/statement`)}>{t('merchantsList.statement', 'Statement')}</button>;
            }
            return (
              <div key={`${a.kind}-${a.id}`} className={`mrl-alert is-${a.kind}`}>
                <div><b>{title}</b>{sub && <span>{sub}</span>}</div>
                <div className="mrl-alert-act">{action}</div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mrl-card">
        {error && <div className="mrl-error" role="alert">{error}</div>}
        {showMoney && chosen.size > 0 && (
          <div className="mrl-bulk" role="region" aria-label={t('sendStatements.title', 'Send statements')}>
            <span>{t('sendStatements.chosen', { n: chosen.size.toLocaleString('en-US'), count: chosen.size, defaultValue: '{{n}} chosen' })}</span>
            <button type="button" className="primary" onClick={() => setSending(true)}>{t('sendStatements.title', 'Send statements')}</button>
            <button type="button" onClick={() => setChosen(new Map())}>{t('sendStatements.clear', 'Clear')}</button>
          </div>
        )}
        <div className="mrl-scroll">
          <table className="mrl-table">
            <thead>
              <tr>
                {showMoney && (
                  <th className="mrl-pick">
                    <input type="checkbox" checked={allChosen} onChange={toggleAll} disabled={!rows.length}
                      aria-label={t('sendStatements.choose_all', 'Choose all shown')} />
                  </th>
                )}
                <th>{t('merchantsList.c_merchant', 'Merchant')}</th>
                <th>{t('merchantsList.c_orders', 'Orders 30 days')}</th>
                <th>{t('merchantsList.c_delivered', 'Delivered')}</th>
                <th>{t('merchantsList.c_returns', 'Returns')}</th>
                {showMoney && <th>{t('merchantsList.c_money', 'Money')}</th>}
                <th>{t('merchantsList.c_price', 'Price list')}</th>
                <th>{t('merchantsList.c_portal', 'Portal')}</th>
                <th>{t('merchantsList.c_status', 'Status')}</th>
              </tr>
            </thead>
            <tbody>
              {(data?.rows || []).map(r => {
                // What they sell (release 1.8e), else the price type
                const sub = [r.business_kind ? kindLabel(t, r.business_kind) : r.type ? typeLabel(r.type) : '', r.area || r.city].filter(Boolean).join(' · ');
                const tr = r.trend;
                const ordersLine = r.orders_30d === 0
                  ? (r.quiet_days != null ? t('merchantsList.none_in', { count: r.quiet_days, defaultValue: 'none in {{count}} days' }) : t('merchantsList.no_orders_yet', 'no orders yet'))
                  : tr == null ? (r.orders_prev === 0 ? t('merchantsList.new_orders', 'new') : '')
                    : tr > 0 ? t('merchantsList.up', { pct: tr, defaultValue: 'up {{pct}}%' })
                      : tr < 0 ? t('merchantsList.down', { pct: Math.abs(tr), defaultValue: 'down {{pct}}%' }) : t('merchantsList.same', 'same');
                const ordersTone = r.orders_30d === 0 ? (r.health.includes('quiet') ? 'bad' : 'muted') : tr > 0 ? 'good' : tr < 0 ? 'bad' : 'muted';
                const m = r.money;
                // New orders paused (release 1.8d-b1) comes first, then the health alerts
                const alerts = [...(r.paused ? [t('merchantPause.chip', 'New orders paused')] : []), ...r.health.filter(k => healthLabel[k]).map(k => healthLabel[k]),
                  // Orders waiting for an OK over the credit limit (release 1.8d-b2), for everyone
                  ...(r.waiting_ok > 0 ? [t('merchantCredit.list_waiting', { count: r.waiting_ok, defaultValue: '{{count}} wait for your OK' })] : [])];
                // A sign up waiting for your OK, or declined (release 1.8e), before anything else
                const approval = approvalState(r);
                const status = approval === 'pending' ? { text: t('signupOk.chip_pending', 'Waiting for your OK'), tone: 'warn' }
                  : approval === 'declined' ? { text: t('signupOk.chip_declined', 'Sign up declined'), tone: 'off' }
                    : !r.is_active ? { text: t('merchantsList.s_inactive', 'Not active'), tone: 'off' }
                      : alerts.length ? { text: alerts.join(', '), tone: 'warn' }
                        : { text: t('merchantsList.s_active', 'Active'), tone: 'ok' };
                return (
                  <tr key={r.id} tabIndex={0} onClick={() => onOpen?.(r)} onKeyDown={e => { if (e.key === 'Enter') onOpen?.(r); }}
                    className={`${r.is_active ? '' : 'is-off'}${chosen.has(r.id) ? ' is-chosen' : ''}`}>
                    {showMoney && (
                      <td className="mrl-pick" onClick={stop} onKeyDown={stop}>
                        <input type="checkbox" checked={chosen.has(r.id)} onChange={() => toggle(r)}
                          aria-label={t('sendStatements.choose_one', { name: r.name, defaultValue: 'Choose {{name}}' })} />
                      </td>
                    )}
                    <td><b className="mrl-name">{r.name}</b>{sub && <span className="mrl-sub">{sub}</span>}</td>
                    <td><b>{r.orders_30d.toLocaleString('en-US')}</b>{ordersLine && <span className={`mrl-sub is-${ordersTone}`}>{ordersLine}</span>}</td>
                    <td className={r.delivered_pct != null && r.delivered_pct < 90 ? 'is-warn' : ''}>{r.delivered_pct == null ? <span className="mrl-sub">{t('merchantsList.none', 'none')}</span> : `${Math.round(r.delivered_pct)}%`}</td>
                    <td className={r.returns_pct != null && r.returns_pct > 10 ? 'is-bad' : ''}>{r.returns_pct == null ? <span className="mrl-sub">{t('merchantsList.none', 'none')}</span> : `${Math.round(r.returns_pct)}%`}</td>
                    {showMoney && (
                      <td>
                        {/* Held payouts (release 1.8f-f): "on hold · claim open", or "on hold" without a claim, in place of the payout day */}
                        {m.you_owe > 0.004 ? (<><b>{money(m.you_owe)}</b>{m.hold
                          ? <span className="mrl-sub is-warn">{r.claim ? t('merchantCases.on_hold_claim', 'on hold · claim open') : t('merchantCases.on_hold', 'on hold')}</span>
                          : <span className="mrl-sub">{nextPayout ? t('merchantsList.you_owe_day', { day: nextPayout, defaultValue: 'you owe · {{day}}' }) : t('merchantsList.you_owe', 'you owe')}</span>}</>)
                          : m.they_owe > 0.004 ? (<><b>{money(m.they_owe)}</b><span className="mrl-sub is-warn">{m.overdue ? t('merchantsList.they_owe_overdue', 'they owe · overdue') : t('merchantsList.they_owe', 'they owe')}</span></>)
                            : <span className="mrl-sub">{t('merchantsList.nothing_due', 'nothing due')}</span>}
                      </td>
                    )}
                    {/* Their price list, and the standing discount that comes off it (Prices tab › Discount) */}
                    <td>{r.price_list.custom ? (r.price_list.name || t('merchantsList.price_custom_short', 'Their own')) : t('merchantsList.price_standard', 'Standard')}
                      {r.price_list.discount && <span className="mrl-sub mrl-off"><bdi dir="ltr">{r.price_list.discount.type === 'percent'
                        ? t('merchantsList.off_pct', { pct: r.price_list.discount.value, defaultValue: '{{pct}}% off' })
                        : t('merchantsList.off_amt', { amount: money(r.price_list.discount.value), defaultValue: '{{amount}} off' })}</bdi></span>}</td>
                    {/* A declined sign up's login is off; an old sign up that never confirmed its email isn't "Portal on" (release 1.8e, D155) */}
                    <td className={r.portal === 'none' || (approval === 'approved' && r.portal === 'active' && r.email_confirmed === false) ? 'is-warn' : ''}>{approval === 'declined' ? t('clients.portal.none', 'No Access')
                      : r.portal === 'active' && r.email_confirmed === false ? t('signupOk.portal_unconfirmed', 'Email not confirmed')
                        : r.portal === 'active' ? t('merchantsList.portal_on', 'Portal on')
                          : r.portal === 'invited' ? t('merchantsList.portal_invited', 'Invited') : t('merchantsList.portal_none', 'Not invited')}</td>
                    <td><span className={`mrl-chip is-${status.tone}`}>{status.text}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!loading && data && !data.rows.length && (
          <p className="mrl-empty">{tab === 'attention'
            ? t('merchantsList.empty_attention', 'Nothing needs attention. Every merchant looks healthy.')
            : search || type || price ? t('merchantsList.empty_filtered', 'No merchant matches these filters.') : t('merchantsList.empty', 'No merchants here yet.')}</p>
        )}
        {data && data.pagination.total > data.rows.length && (
          <div className="mrl-more">
            <span>{t('merchantsList.more', { count: data.pagination.total - data.rows.length, defaultValue: '{{count}} more merchants' })}</span>
            <button type="button" onClick={() => setLimit(1000)} disabled={loading}>{t('merchantsList.show_all', 'Show all')}</button>
          </div>
        )}
      </div>

      {/* The signup card's OK: the same dialog as the profile; it stays on its done state while the list reloads */}
      {okFor && <OkDialog merchant={okFor} onClose={() => setOkFor(null)} onDone={() => load()} />}
      {declineFor && <DeclineDialog merchant={declineFor} onClose={() => setDeclineFor(null)} onDone={() => load()} />}
      {sending && <SendStatementsSheet shippers={[...chosen.values()]} onClose={() => setSending(false)} />}
    </div>
  );
}
