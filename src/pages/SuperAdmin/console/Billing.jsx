/**
 * Billing (Figma "SA4 · Billing · Overview" 379:926; docs/super-admin-2026-11). What Traseallo earns.
 * Overview: GET /api/super-admin/console/billing?month=YYYY-MM. Revenue is what was paid on platform invoices
 * (Stripe), in AED at the fixed report rates, never the value of the companies' own orders.
 * The Subscriptions, Invoices and Plans tabs show the older SuperAdminSubscriptions page inside the new frame.
 * The tab and the month are kept in the address (?tab=, ?month=).
 */
import { Fragment, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Calendar, CircleCheck, Coins, Info, Receipt, Send } from 'lucide-react';
import NumberCard, { NumberCards } from '../../../components/ui/NumberCard';
import SuperAdminSubscriptions from '../SuperAdminSubscriptions';
import {
  useApi, useConsole, useAction, PageHead, Card, Tabs, Chip, Btn, Select, Empty, ErrorNote, LoadingRows,
  n0, n2, money, when, ago, dayOf, until, place,
} from './kit';
import { sendPaymentReminder } from './actions';
import './billing-system.css';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'subscriptions', label: 'Subscriptions' },
  { key: 'invoices', label: 'Invoices' },
  { key: 'plans', label: 'Plans' },
];

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-11" for a UTC year and month (0 based), the same month keys as the backend */
const monthKey = (y, m) => {
  const d = new Date(Date.UTC(y, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const splitKey = (key) => ({ y: Number(key.slice(0, 4)), m: Number(key.slice(5, 7)) - 1 });
/** "November 2026" */
const monthLabel = (key) => { const { y, m } = splitKey(key); return `${MONTH_NAMES[m]} ${y}`; };
/** The month before, as "October", or "December 2025" when the year changes */
function prevMonthName(key) {
  const { y, m } = splitKey(key);
  const d = new Date(Date.UTC(y, m - 1, 1));
  return d.getUTCFullYear() === y ? MONTH_NAMES[d.getUTCMonth()] : `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
/** This month and the 11 before it, newest first */
function lastTwelveMonths() {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const key = monthKey(now.getUTCFullYear(), now.getUTCMonth() - i);
    return { value: key, label: monthLabel(key) };
  });
}

/** "Rapido, Gulf Hub, Zad Logistics and 4 more" */
function joinNames(names, max = 4) {
  const list = (names || []).filter(Boolean);
  if (!list.length) return 'None';
  return list.length <= max ? list.join(', ') : `${list.slice(0, max).join(', ')} and ${list.length - max} more`;
}

const INVOICE_STATUS = {
  paid: ['Paid', 'success'], sent: ['Sent', 'info'], overdue: ['Overdue', 'danger'],
  draft: ['Draft', 'neutral'], cancelled: ['Cancelled', 'neutral'],
};
const invoiceStatus = (s) => INVOICE_STATUS[s] || [s ? String(s).charAt(0).toUpperCase() + String(s).slice(1) : 'Unknown', 'neutral'];

/** Share of revenue: the meter look without the "almost full" colours of Meter */
function ShareBar({ share, label }) {
  const pct = Math.round(Math.max(0, Math.min(1, share || 0)) * 100);
  return (
    <div className="sx-meter is-wide" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      {pct > 0 && <i style={{ width: `${Math.max(3, pct)}%` }} />}
    </div>
  );
}

function MoveRow({ label, count, names, sub, amount, prefix = '', suffix = '', tone }) {
  const text = sub || joinNames(names);
  return (
    <div className="sx-row">
      <div className="sx-row-t">
        <b>{label}{count != null && <span className="sxb-count"> · {n0(count)}</span>}</b>
        <small title={names && names.length > 4 ? names.join(', ') : undefined}>{text}</small>
      </div>
      {amount != null && (
        <b className={`sxb-amount${tone && amount > 0 ? ` sx-c-${tone}` : ''}`}>{amount > 0 ? prefix : ''}{money(amount)}{suffix}</b>
      )}
    </div>
  );
}

function Movements({ d, isCur, shownKey }) {
  const mv = d.movements || {};
  const monthName = MONTH_NAMES[splitKey(shownKey).m];
  return (
    <div className="sx-list">
      <MoveRow label="New companies" count={mv.new?.count ?? 0} names={mv.new?.names} amount={mv.new?.aed ?? 0} prefix="+ " tone="success" />
      <MoveRow label="Renewals" sub="From companies that paid before" amount={mv.renewals?.aed ?? 0} />
      <MoveRow label="Upgrades" count={mv.upgrades?.count ?? 0} names={mv.upgrades?.names} />
      <MoveRow label="Downgrades" count={mv.downgrades?.count ?? 0} names={mv.downgrades?.names} />
      <MoveRow label="Cancelled" count={mv.cancelled?.count ?? 0} names={mv.cancelled?.names}
        amount={mv.cancelled?.count ? mv.cancelled.aed ?? 0 : null} suffix=" a month" tone="danger" />
      <div className="sx-row sxb-total">
        <div className="sx-row-t">
          <b>{isCur ? 'Paid this month' : `Paid in ${monthName}`}</b>
          <small>New companies and renewals together</small>
        </div>
        <b className="sxb-amount">{money(d.numbers?.revenue_aed)}</b>
      </div>
    </div>
  );
}

function ByCurrency({ d, isCur, shownKey }) {
  const list = Array.isArray(d.by_currency) ? d.by_currency : [];
  const total = list.reduce((s, c) => s + (Number(c.aed) || 0), 0);
  const rates = Object.entries(d.rates || {}).filter(([c]) => c !== 'AED');
  return (
    <>
      {list.length === 0 ? (
        <Empty icon={Coins} title={isCur ? 'No payments this month yet' : `No payments in ${monthLabel(shownKey)}`} />
      ) : (
        <div className="sx-list">
          {list.map((c) => {
            const share = total > 0 ? (Number(c.aed) || 0) / total : 0;
            return (
              <div className="sxb-cur" key={c.currency}>
                <div className="sxb-cur-top">
                  <b>{money(c.amount, c.currency)}</b>
                  <span>{c.currency === 'AED' ? 'Reporting currency' : money(c.aed, 'AED')}</span>
                </div>
                <ShareBar share={share} label={`${c.currency} share of the month's revenue`} />
                <small>{n0(c.companies)} {Number(c.companies) === 1 ? 'company' : 'companies'} · {Math.round(share * 100)}%</small>
              </div>
            );
          })}
        </div>
      )}
      {rates.length > 0 && (
        <p className="sxb-rates">
          Totals in AED use fixed report rates:{' '}
          {rates.map(([c, r], i) => <Fragment key={c}>{i > 0 && ', '}<span>{`1 ${c} = ${r} AED`}</span></Fragment>)}.
        </p>
      )}
    </>
  );
}

function IssueRow({ row, busy, onRemind }) {
  const lock = row.lock_at ? new Date(row.lock_at) : null;
  const locked = lock && lock.getTime() <= Date.now();
  const where = place(row.city, row.country);
  return (
    <tr>
      <td>
        <div className="sx-cell">
          <Link className="sxb-link" to={`/super-admin/companies/${row.id}`}>{row.name}</Link>
          {where && <small>{where}</small>}
        </div>
      </td>
      <td>
        <div className="sx-cell">
          <b>{row.plan_name}</b>
          <small>{money(row.monthly, row.currency)} a month{row.billing_cycle === 'yearly' ? ', paid yearly' : ''}</small>
        </div>
      </td>
      <td>
        {row.past_due_since ? (
          <div className="sx-cell"><b>{when(row.past_due_since)}</b><small>{ago(row.past_due_since)}</small></div>
        ) : <span className="sx-c-muted">Not recorded</span>}
      </td>
      <td>
        {lock ? (
          <div className="sx-cell">
            <b className={locked ? 'sx-c-danger' : undefined}>{dayOf(lock)}</b>
            <small>{until(lock)}</small>
          </div>
        ) : <span className="sx-c-muted">Not recorded</span>}
      </td>
      <td>
        <div className="sxb-actions">
          <Btn size="sm" icon={Send} onClick={() => onRemind(row)} disabled={busy}>{busy ? 'Sending…' : 'Send reminder'}</Btn>
          <Btn size="sm" variant="ghost" to={`/super-admin/companies/${row.id}`}>Open company</Btn>
        </div>
      </td>
    </tr>
  );
}

/** The reminder endpoint still says "tenant" in its errors; the console says company (SA-D2) */
async function remindCompany(id) {
  try {
    return await sendPaymentReminder(id);
  } catch (e) {
    if (e.status === 400) e.message = 'This company has no email address on file.';
    else if (e.status === 404) e.message = 'This company was not found.';
    else if (e.status >= 500) e.message = 'The reminder was not sent. Try again in a minute.';
    throw e;
  }
}

function PaymentIssues({ d }) {
  const { confirm, toast } = useConsole();
  const act = useAction();
  const [sending, setSending] = useState(null);
  const issues = Array.isArray(d?.payment_issues) ? d.payment_issues : [];

  const remind = async (row) => {
    const ok = await confirm({
      title: `Email ${row.name} about the payment?`,
      body: 'They get an email with a link to update their card.',
      ok: 'Send reminder',
    });
    if (!ok) return;
    setSending(row.id);
    // The server says where the email went ("Reminder email sent to owner@…"); errors are toasted by useAction
    const r = await act(() => remindCompany(row.id));
    if (r) toast(r.message || `Reminder sent to ${row.name}`);
    setSending(null);
  };

  return (
    <Card flush title="Payment issues" sub="Stripe tries again by itself. A reminder from you often fixes it sooner"
      right={issues.length > 0 ? <Btn variant="ghost" size="sm" to="/super-admin/companies?tab=payment_issue">All issues</Btn> : undefined}>
      {!d ? <div className="sxb-pad"><LoadingRows rows={2} h={48} /></div> : issues.length === 0 ? (
        <Empty icon={CircleCheck} title="No payment issues. Everyone paid." />
      ) : (
        <div className="sx-table-wrap">
          <table className="sx-table sxb-table">
            <thead>
              <tr>
                <th scope="col">Company</th>
                <th scope="col">Plan</th>
                <th scope="col">Failed since</th>
                <th scope="col">Dashboard locks</th>
                <th scope="col"><span className="sxb-sr">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {issues.map((row) => <IssueRow key={row.id} row={row} busy={sending === row.id} onRemind={remind} />)}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function RecentInvoices({ d }) {
  const list = Array.isArray(d?.invoices) ? d.invoices : [];
  return (
    <Card flush title="Recent invoices" sub="The latest 10, newest first"
      right={<Btn variant="ghost" size="sm" to="?tab=invoices">All invoices</Btn>}>
      {!d ? <div className="sxb-pad"><LoadingRows rows={4} h={40} /></div> : list.length === 0 ? (
        <Empty icon={Receipt} title="No invoices yet" />
      ) : (
        <div className="sx-table-wrap">
          <table className="sx-table sxb-table">
            <thead>
              <tr>
                <th scope="col">Invoice</th>
                <th scope="col">Company</th>
                <th scope="col">Amount</th>
                <th scope="col">Status</th>
                <th scope="col">Date</th>
              </tr>
            </thead>
            <tbody>
              {list.map((inv) => {
                const [label, tone] = invoiceStatus(inv.status);
                const unpaid = inv.status !== 'paid' && inv.due_date;
                return (
                  <tr key={inv.id}>
                    <td className="is-num sxb-nowrap">{inv.invoice_number || `#${inv.id}`}</td>
                    <td><Link className="sxb-link" to={`/super-admin/companies/${inv.tenant_id}`}>{inv.name}</Link></td>
                    <td className="is-num">{money(inv.amount, inv.currency)}</td>
                    <td><Chip tone={tone} dot>{label}</Chip></td>
                    <td>
                      <div className="sx-cell">
                        <b>{dayOf(inv.paid_at || inv.created_at)}</b>
                        {unpaid && <small>Due {dayOf(inv.due_date)}</small>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Overview({ month, currentKey }) {
  const { data: res, error, loading, reload } = useApi(`/console/billing?month=${month}`);
  const fresh = res?.data && res.data.month === month ? res.data : null;
  // While another month loads, the last one stays on screen, faded
  const d = fresh || (loading ? res?.data || null : null);

  if (error && !fresh) return <ErrorNote error={error} onRetry={reload} />;

  const shownKey = d?.month || month;
  const isCur = shownKey === currentKey;
  const nums = d?.numbers || {};
  const newCount = Number(d?.movements?.new?.count) || 0;
  const prev = prevMonthName(shownKey);
  const monthName = MONTH_NAMES[splitKey(shownKey).m];

  let revenueSub = ' ';
  if (d) {
    if (nums.change_pct == null) revenueSub = Number(nums.revenue_aed) > 0 ? `Nothing paid in ${prev}` : (isCur ? 'Nothing paid yet' : 'Nothing paid');
    else if (nums.change_pct > 0) revenueSub = `Up ${n0(nums.change_pct)}% on ${prev}`;
    else if (nums.change_pct < 0) revenueSub = `Down ${n0(Math.abs(nums.change_pct))}% on ${prev}`;
    else revenueSub = `Same as ${prev}`;
  }
  const issues = Number(nums.payment_issues) || 0;

  return (
    <div className={`sxb-stack${loading && d ? ' is-loading' : ''}`} aria-busy={loading || undefined}>
      {error && <ErrorNote error={error} onRetry={reload} />}

      <NumberCards label="Billing numbers">
        <NumberCard label="Monthly revenue" icon="wallet" currency={d ? 'AED' : undefined} value={d ? n2(nums.revenue_aed) : '…'} muted={!d}
          sub={revenueSub} title="Paid platform invoices in the month, in AED at fixed report rates" />
        <NumberCard label="Paying companies" icon="store" value={d ? n0(nums.paying) : '…'} muted={!d}
          sub={d ? `${newCount ? n0(newCount) : 'None'} new ${isCur ? 'this month' : `in ${monthName}`}` : ' '} />
        <NumberCard label="Average per company" icon="coins" currency={d ? 'AED' : undefined} value={d ? n2(nums.avg_per_company_aed) : '…'} muted={!d}
          sub={d ? 'Each month' : ' '} />
        <NumberCard label="Payment issues" icon="warning" value={d ? n0(issues) : '…'} muted={!d}
          tone={issues > 0 ? 'attention' : 'default'}
          sub={d ? (issues > 0 ? `${money(nums.at_risk_aed)} a month at risk` : 'Everyone paid') : ' '} />
      </NumberCards>

      {d && !isCur && (
        <div className="sx-note"><Info size={16} aria-hidden="true" />Paying companies, average per company and payment issues are today’s numbers.</div>
      )}

      <div className="sx-grid-2">
        <Card title={isCur ? 'Movements this month' : `Movements in ${monthLabel(shownKey)}`} sub="Who started paying, renewed, changed plan or cancelled">
          {d ? <Movements d={d} isCur={isCur} shownKey={shownKey} /> : <LoadingRows rows={6} h={40} />}
        </Card>
        <Card title="Revenue by currency" sub="Companies pay in their own currency">
          {d ? <ByCurrency d={d} isCur={isCur} shownKey={shownKey} /> : <LoadingRows rows={3} h={56} />}
        </Card>
      </div>

      <PaymentIssues d={d} />
      <RecentInvoices d={d} />
    </div>
  );
}

export default function Billing() {
  const [params, setParams] = useSearchParams();
  const months = useMemo(lastTwelveMonths, []);
  const currentKey = months[0].value;
  const askedTab = params.get('tab');
  const tab = TABS.some((t) => t.key === askedTab) ? askedTab : 'overview';
  const askedMonth = params.get('month');
  const month = months.some((o) => o.value === askedMonth) ? askedMonth : currentKey;

  const setParam = (name, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value); else next.delete(name);
    setParams(next, { replace: true });
  };

  return (
    <>
      <PageHead title="Billing" sub="What Traseallo earns: subscriptions, invoices and payments from Stripe">
        <Btn href="https://dashboard.stripe.com" icon={ArrowUpRight}>Open Stripe</Btn>
      </PageHead>

      <div className="sx-bar sxb-tabs-bar">
        <Tabs items={TABS} value={tab} label="Billing sections" onChange={(k) => setParam('tab', k === 'overview' ? null : k)} />
        {tab === 'overview' && (
          <>
            <span className="sx-bar-sp" />
            <Select label="Month" icon={Calendar} value={month} options={months}
              onChange={(v) => setParam('month', v === currentKey ? null : v)} />
          </>
        )}
      </div>

      {tab === 'overview' ? (
        <Overview month={month} currentKey={currentKey} />
      ) : (
        <div className="sx-legacy" role="tabpanel" aria-label={TABS.find((t) => t.key === tab).label}>
          <SuperAdminSubscriptions embedded initialTab={tab} />
        </div>
      )}
    </>
  );
}
