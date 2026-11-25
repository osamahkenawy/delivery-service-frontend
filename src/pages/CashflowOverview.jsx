/**
 * Cashflow · Overview (release 2.1a, Figma C0 181:6556 and C1 182:137): Cashflow's header (title, Export, Pay
 * merchants, the tabs with their counts) and the overview:
 * - where the money is now: with drivers → in your hubs → owed to merchants → paid to merchants;
 * - your earnings in the last 30 days (taken from COD at payouts, paid on invoices, still unpaid), invoices, driver
 *   pay (admins);
 * - what needs you now, and the cash in and out of the last 7 days.
 * Data: GET /wallet/overview and /wallet/tab-counts (lib/cashflow-overview.js). The cash limit, closing a hub's day,
 * the driver pay day, invoice reminders and Refunds and claims come with their own tabs (C2, C3, C6, C7, C8).
 */
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Download, ArrowRight } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import { shellNavFor, routeLabel } from '../components/shell/navConfig';
import './CashflowOverview.css';

const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const COUNT_OF = { '/cod': 'driver_cash', '/wallet': 'hub_cash', '/payouts': 'payouts', '/invoices': 'invoices', '/driver-earnings': 'driver_pay' };

/** Cashflow's header (C0): title, actions and the tabs with their counts */
export function CashflowHeader({ actions = null, current = '/cashflow/overview' }) {
  const { t } = useTranslation();
  const { user } = useContext(AuthContext) || {};
  const [counts, setCounts] = useState({});
  const tabs = useMemo(() => shellNavFor(user).flatMap(g => g.items).find(i => i.key === 'cashflow')?.routes || [], [user]);
  useEffect(() => {
    api.get('/wallet/tab-counts').then(r => { if (r?.success) setCounts(r.data || {}); }).catch(() => {});
  }, []);
  return (
    <div className="cfh">
      <div className="cfh-top">
        <div>
          <h1>{t('cashflowOverview.title', 'Cashflow')}</h1>
          <p>{t('cashflowOverview.subtitle', 'Every payment, from the customer’s door to the merchant’s bank')}</p>
        </div>
        {actions && <div className="cfh-actions">{actions}</div>}
      </div>
      <nav className="cfh-tabs" aria-label={t('cashflowOverview.title', 'Cashflow')}>
        {tabs.map(path => {
          const n = counts[COUNT_OF[path]];
          const on = path === current;
          return (
            <Link key={path} to={path} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>
              {routeLabel(t, path)}{n > 0 && <span className="cfh-count">{n}</span>}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

// A name in another script keeps its own direction inside the sentence (Unicode first strong isolate)
const iso = (v) => `${String.fromCharCode(0x2068)}${v ?? ''}${String.fromCharCode(0x2069)}`;

export default function CashflowOverview() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const r = await api.get('/wallet/overview').catch(() => null);
    if (r?.success) { setData(r.data); setError(''); } else setError(r?.message || t('cashflowOverview.err_load', 'Couldn’t load Cashflow. Try again.'));
  }, [t]);
  useEffect(() => { load(); }, [load]);

  const cur = data?.currency || '';
  const money = (v) => `${cur} ${amt(v)}`.trim();
  const fmt = useMemo(() => {
    // English as in the design ("Thu 12 Nov"): day before month
    const loc = String(lang).startsWith('en') ? 'en-GB' : lang;
    const make = (o) => { try { return new Intl.DateTimeFormat(`${loc}-u-nu-latn`, o); } catch { return new Intl.DateTimeFormat('en-GB', o); } };
    return { loc, wd: make({ weekday: 'short' }), wdLong: make({ weekday: 'long' }), dayMonth: make({ weekday: 'short', day: 'numeric', month: 'short' }),
      dayMonthLong: make({ weekday: 'long', day: 'numeric', month: 'short' }) };
  }, [lang]);
  const atNoon = (key) => new Date(`${key}T12:00:00`);

  // The next payout day from the company's payout days (0 = Sunday)
  const payoutDays = data?.where?.owed?.payout_days || [];
  const nextPayout = useMemo(() => {
    if (!payoutDays.length) return null;
    const now = new Date();
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      if (payoutDays.includes(d.getDay())) return d;
    }
    return null;
  }, [payoutDays]);
  const dayNames = useMemo(() => {
    const names = [...payoutDays].sort().map(d => fmt.wdLong.format(new Date(2026, 10, 1 + d))); // Nov 1 2026 is a Sunday
    try { return new Intl.ListFormat(fmt.loc, { style: 'long', type: 'conjunction' }).format(names); } catch { /* older browsers */ }
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} ${t('cashflowOverview.and', 'and')} ${names[names.length - 1]}` : names[0] || '';
  }, [payoutDays, fmt, t]);

  const exportCsv = () => {
    if (!data) return;
    const w = data.where, e = data.earnings, inv = data.invoices, dp = data.driver_pay;
    const rows = [
      ['Section', 'Item', 'Amount', 'Count'],
      ['Where the money is now', 'With drivers', w.with_drivers.amount, w.with_drivers.drivers],
      ['Where the money is now', 'In your hubs', w.in_hubs.amount, ''],
      ['Where the money is now', 'Owed to merchants', w.owed.merchants_amount ?? w.owed.amount, w.owed.merchants],
      ...(w.owed.senders?.count ? [['Where the money is now', 'Owed to senders', w.owed.senders.amount, w.owed.senders.count]] : []),
      ['Where the money is now', 'Paid to merchants, last 30 days', w.paid.amount, w.paid.payouts],
      ['Your earnings, last 30 days', 'Delivery fees', e.total, ''],
      ['Your earnings, last 30 days', 'Taken from COD before payouts', e.taken_from_cod, ''],
      ['Your earnings, last 30 days', 'Paid on invoices', e.paid_on_invoices, ''],
      ['Your earnings, last 30 days', 'Still unpaid', e.unpaid, ''],
      ['Invoices', 'Unpaid', inv.unpaid, inv.count],
      ['Invoices', 'Overdue', inv.overdue, inv.overdue_count],
      ['Invoices', 'Due in the next 7 days', inv.due_7d, ''],
      ...(dp ? [['Driver pay', 'To pay', dp.amount, dp.drivers], ['Driver pay', 'Expenses not closed yet', dp.expenses.amount, dp.expenses.count],
        ['Driver pay', 'Taken from pay', dp.deductions, '']] : []),
      ...data.last_7_days.flatMap(d => [['Collected at the door', d.day, d.collected, ''], ['Paid to merchants', d.day, d.paid, '']]),
    ];
    const csv = String.fromCharCode(0xFEFF) + rows.map(r => r.map(v => (typeof v === 'number' ? String(v) : `"${String(v).replace(/"/g, '""')}"`)).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `cashflow-overview-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const actions = (
    <>
      <button type="button" className="cfo-btn" onClick={exportCsv} disabled={!data}><Download width={16} height={16} aria-hidden="true" /> {t('cashflowOverview.export', 'Export')}</button>
      <button type="button" className="cfo-btn primary" onClick={() => navigate('/payouts')}>{t('cashflowOverview.pay_merchants', 'Pay merchants')}</button>
    </>
  );

  const w = data?.where;
  const maxBar = data ? Math.max(1, ...data.last_7_days.flatMap(d => [d.collected, d.paid])) : 1;
  const e = data?.earnings;
  const trendLine = !e ? '' : e.trend == null ? t('cashflowOverview.fees', 'Delivery fees')
    : e.trend > 0 ? t('cashflowOverview.fees_up', { pct: e.trend, defaultValue: 'Delivery fees · {{pct}}% more than the 30 days before' })
      : e.trend < 0 ? t('cashflowOverview.fees_down', { pct: Math.abs(e.trend), defaultValue: 'Delivery fees · {{pct}}% less than the 30 days before' })
        : t('cashflowOverview.fees_same', 'Delivery fees · the same as the 30 days before');

  return (
    <div className="cfo">
      <CashflowHeader actions={actions} />
      {error && <div className="cfo-error" role="alert">{error}</div>}
      {data && (
        <>
          <section className="cfo-card cfo-where">
            <header>
              <h2>{t('cashflowOverview.where', 'Where the money is now')}</h2>
              <p>{w.owed.senders?.count > 0
                ? t('cashflowOverview.where_note_senders', 'Delivery fees come out before merchants and senders are paid.')
                : t('cashflowOverview.where_note', 'Delivery fees come out before merchants are paid.')}</p>
            </header>
            <div className="cfo-flow">
              <div className="cfo-step is-drivers">
                <i aria-hidden="true" />
                <h3>{t('cashflowOverview.with_drivers', 'With drivers')}</h3>
                <b>{money(w.with_drivers.amount)}</b>
                <p>{w.with_drivers.drivers
                  ? [t('cashflowOverview.drivers', { count: w.with_drivers.drivers, defaultValue: '{{count}} drivers' }),
                    w.with_drivers.oldest_days > 0 ? t('cashflowOverview.oldest_days', { count: w.with_drivers.oldest_days, defaultValue: 'oldest cash {{count}} days' }) : t('cashflowOverview.oldest_today', 'oldest cash today')].join(' · ')
                  : t('cashflowOverview.no_cash_drivers', 'No cash with drivers')}</p>
                <Link className="cfo-btn" to="/cod">{t('cashflowOverview.collect', 'Collect cash')}</Link>
              </div>
              <ArrowRight className="cfo-arrow" width={18} height={18} aria-hidden="true" />
              <div className="cfo-step is-hubs">
                <i aria-hidden="true" />
                <h3>{t('cashflowOverview.in_hubs', 'In your hubs')}</h3>
                <b>{money(w.in_hubs.amount)}</b>
                <p>{!w.in_hubs.started ? t('cashflowOverview.box_not_started', 'Start the cash box to count it')
                  : w.in_hubs.hubs > 1 ? t('cashflowOverview.hubs_not_banked', { count: w.in_hubs.hubs, defaultValue: '{{count}} hubs · not in the bank yet' })
                    : t('cashflowOverview.not_banked', 'Not in the bank yet')}</p>
                <Link className="cfo-btn" to="/wallet">{w.in_hubs.started ? t('cashflowOverview.open_hub_cash', 'Open hub cash') : t('cashflowOverview.start_box', 'Start the cash box')}</Link>
              </div>
              <ArrowRight className="cfo-arrow" width={18} height={18} aria-hidden="true" />
              <div className="cfo-step is-owed">
                <i aria-hidden="true" />
                <h3>{w.owed.senders?.count > 0 ? t('cashflowOverview.owed_senders', 'Owed to merchants and senders') : t('cashflowOverview.owed', 'Owed to merchants')}</h3>
                <b>{money(w.owed.amount)}</b>
                <p>{[t('cashflowOverview.merchants', { count: w.owed.merchants, defaultValue: '{{count}} merchants' }),
                  nextPayout ? t('cashflowOverview.next_payout', { date: fmt.dayMonth.format(nextPayout), defaultValue: 'next payout {{date}}' }) : ''].filter(Boolean).join(' · ')}
                  {w.owed.senders?.count > 0 && <> {t('cashflowOverview.and_senders', { amount: money(w.owed.senders.amount), count: w.owed.senders.count, defaultValue: 'and {{amount}} to {{count}} senders' })}</>}</p>
                <Link className="cfo-btn primary" to="/payouts">{t('cashflowOverview.pay_merchants', 'Pay merchants')}</Link>
              </div>
              <ArrowRight className="cfo-arrow" width={18} height={18} aria-hidden="true" />
              <div className="cfo-step is-paid">
                <i aria-hidden="true" />
                <h3>{t('cashflowOverview.paid', 'Paid to merchants')}</h3>
                <b>{money(w.paid.amount)}</b>
                <p>{t('cashflowOverview.paid_sub', { count: w.paid.payouts, defaultValue: 'Last 30 days · {{count}} payouts' })}</p>
                <Link className="cfo-btn" to="/payouts">{t('cashflowOverview.statements', 'Statements')}</Link>
              </div>
            </div>
          </section>

          <div className={`cfo-row3${data.driver_pay ? '' : ' is-two'}`}>
            <section className="cfo-card">
              <h2>{t('cashflowOverview.earnings', 'Your earnings · last 30 days')}</h2>
              <b className="cfo-big">{money(e.total)}</b>
              <p className={`cfo-trend${e.trend > 0 ? ' is-up' : e.trend < 0 ? ' is-down' : ''}`}>{trendLine}</p>
              <dl className="cfo-rows">
                <div><dt>{t('cashflowOverview.taken_cod', 'Taken from COD before payouts')}</dt><dd>{money(e.taken_from_cod)}</dd></div>
                <div><dt>{t('cashflowOverview.paid_invoices', 'Paid on invoices')}</dt><dd>{money(e.paid_on_invoices)}</dd></div>
                <div><dt>{t('cashflowOverview.still_unpaid', 'Still unpaid')}</dt><dd>{money(e.unpaid)}</dd></div>
              </dl>
            </section>
            <section className="cfo-card">
              <h2>{t('cashflowOverview.invoices', 'Invoices')}</h2>
              <b className="cfo-big">{money(data.invoices.unpaid)} <small>{t('cashflowOverview.unpaid', 'unpaid')}</small></b>
              <dl className="cfo-rows">
                <div className={data.invoices.overdue_count ? 'is-bad' : ''}><dt>{t('cashflowOverview.overdue', { count: data.invoices.overdue_count, defaultValue: '{{count}} overdue' })}</dt><dd>{money(data.invoices.overdue)}</dd></div>
                <div><dt>{t('cashflowOverview.due_7d', 'Due in the next 7 days')}</dt><dd>{money(data.invoices.due_7d)}</dd></div>
              </dl>
              <div className="cfo-acts"><Link className="cfo-btn" to="/invoices">{t('cashflowOverview.open_invoices', 'Open invoices')}</Link></div>
            </section>
            {data.driver_pay && (
              <section className="cfo-card">
                <h2>{t('cashflowOverview.driver_pay', 'Driver pay')}</h2>
                <b className="cfo-big">{money(data.driver_pay.amount)} <small>{t('cashflowOverview.drivers', { count: data.driver_pay.drivers, defaultValue: '{{count}} drivers' })}</small></b>
                <dl className="cfo-rows">
                  <div><dt>{t('cashflowOverview.expenses', 'Expenses not closed yet')}</dt>
                    <dd>{data.driver_pay.expenses.count ? `${data.driver_pay.expenses.count} · ${money(data.driver_pay.expenses.amount)}` : money(0)}</dd></div>
                  <div><dt>{t('cashflowOverview.taken_pay', 'Taken from pay (short cash, fines, advances)')}</dt><dd>{money(data.driver_pay.deductions)}</dd></div>
                </dl>
                <div className="cfo-acts"><Link className="cfo-btn" to="/driver-earnings">{t('cashflowOverview.review_week', 'Review the week')}</Link></div>
              </section>
            )}
          </div>

          <div className="cfo-row2">
            <section className="cfo-card">
              <h2>{t('cashflowOverview.needs', 'Needs you now')}</h2>
              {!data.needs.length ? <p className="cfo-muted">{t('cashflowOverview.nothing_needed', 'Nothing needs you now.')}</p> : (
                <ul className="cfo-needs">
                  {data.needs.map(n => (
                    <li key={`${n.kind}-${n.id || n.order_id || n.driver_id || n.hub_id}`} className={`is-${n.kind}`}>
                      <i aria-hidden="true" />
                      <span>{n.kind === 'not_closed'
                        ? t(n.yesterday ? 'cashflowOverview.need_not_closed_yesterday' : 'cashflowOverview.need_not_closed', { hub: iso(n.hub || t('hubCash.main_office', 'Main office')), day: fmt.dayMonth.format(new Date(`${n.day}T12:00:00Z`)), amount: money(n.amount),
                          defaultValue: n.yesterday ? '{{hub}} did not close yesterday · {{amount}}' : '{{hub}} has a day not closed ({{day}}) · {{amount}}' })
                        : n.kind === 'limit'
                        ? t('cashflowOverview.need_limit', { name: iso(n.name), amount: money(n.amount), limit: money(n.limit), defaultValue: '{{name}} holds {{amount}}, over the {{limit}} limit' })
                        : n.kind === 'short'
                        ? t('cashflowOverview.need_short', { amount: money(n.amount), order: n.order_number, defaultValue: '{{amount}} short at the door on {{order}}' })
                        : n.kind === 'sender'
                          ? t('cashflowOverview.need_sender', { name: iso(n.name), amount: money(n.amount), order: n.order_number, defaultValue: '{{name}} (a sender) is owed {{amount}} for {{order}}' })
                        : n.order_number
                          ? t('cashflowOverview.need_refund', { amount: money(n.amount), order: n.order_number, defaultValue: 'Customer refund waiting on {{order}} · {{amount}}' })
                          : t('cashflowOverview.need_refund_plain', { amount: money(n.amount), defaultValue: 'Customer refund waiting · {{amount}}' })}</span>
                      {n.kind === 'not_closed' ? (
                        <button type="button" onClick={() => navigate(`/wallet?close=${n.hub_id}&day=${n.day}`)}>{t('cashflowOverview.close', 'Close')}</button>
                      ) : n.kind === 'limit' ? (
                        <button type="button" onClick={() => navigate(`/cod?driver=${n.driver_id}`)}>{t('cashflowOverview.collect_one', 'Collect')}</button>
                      ) : n.kind === 'sender' ? (
                        <button type="button" onClick={() => navigate(`/payouts?payback=${n.order_id}`)}>{t('cashflowOverview.pay_back', 'Pay back')}</button>
                      ) : n.order_id && (
                        <button type="button" onClick={() => navigate(`/dispatch?order=${n.order_id}`)}>
                          {n.kind === 'short' ? t('cashflowOverview.review', 'Review') : t('cashflowOverview.refund', 'Refund')}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="cfo-card">
              <header className="cfo-chart-head">
                <h2>{t('cashflowOverview.cash_7d', 'Cash in and out · last 7 days')}</h2>
                <div className="cfo-legend">
                  <span className="is-in">{t('cashflowOverview.collected', 'Collected at the door')}</span>
                  <span className="is-out">{t('cashflowOverview.paid_merchants', 'Paid to merchants')}</span>
                </div>
              </header>
              <div className="cfo-chart" role="img" aria-label={t('cashflowOverview.cash_7d', 'Cash in and out · last 7 days')}>
                {data.last_7_days.map(d => (
                  <div key={d.day} className="cfo-day" title={`${fmt.dayMonth.format(atNoon(d.day))}: ${money(d.collected)} · ${money(d.paid)}`}>
                    <div className="cfo-bars">
                      <span className="is-in" style={{ height: `${(d.collected / maxBar) * 100}%` }} />
                      <span className="is-out" style={{ height: `${(d.paid / maxBar) * 100}%` }} />
                    </div>
                    <small>{fmt.wd.format(atNoon(d.day))}</small>
                  </div>
                ))}
              </div>
              {dayNames && (
                <p className="cfo-muted small">
                  {t('cashflowOverview.payout_days', { days: dayNames, defaultValue: 'Payouts go out every {{days}}.' })}
                  {nextPayout && (w.owed.merchants_amount ?? w.owed.amount) > 0 && ` ${t('cashflowOverview.next_payout_line', { date: fmt.dayMonthLong.format(nextPayout), amount: money(w.owed.merchants_amount ?? w.owed.amount), count: w.owed.merchants,
                    defaultValue: '{{date}}: {{amount}} to {{count}} merchants.' })}`}
                </p>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
