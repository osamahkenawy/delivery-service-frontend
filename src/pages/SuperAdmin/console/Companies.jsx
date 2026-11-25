/**
 * Companies (Figma "SA2 · Companies" 376:340): one status per company (SA-D4), tabs, filters, number cards,
 * orders this month against the plan, last active, Log in, and a bulk bar for ticked rows.
 * Data: GET /api/super-admin/console/companies.
 * A limited super admin (Nov 23 2026) gets only the companies given to them, no prices or payment state (the server
 * leaves them out), and no export, new company, Log in or messages.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { Plus, Download, Search, Globe, Wallet, Calendar, ArrowDownUp, LogIn, X, Building2 } from 'lucide-react';
import NumberCard, { NumberCards } from '../../../components/ui/NumberCard';
import {
  useApi, PageHead, Card, Tabs, Chip, Btn, Select, SearchInput, Meter, Empty, ErrorNote, LoadingRows,
  n0, money, when, dayOf, ago, cc, COMPANY_STATUS, useConsole, useAction,
} from './kit';
import { loginAs, extendTrial, setBlocked, downloadCompaniesCsv } from './actions';

const TAB_ORDER = [
  ['all', 'All'], ['trial', 'On trial'], ['paying', 'Paying'], ['payment_issue', 'Payment issue'],
  ['trial_ended', 'Trial ended'], ['blocked', 'Blocked'], ['unverified', 'Not verified'], ['cancelled', 'Cancelled'], ['active', 'Active, no plan'],
];
const ALWAYS = new Set(['all', 'trial', 'paying', 'payment_issue', 'trial_ended', 'blocked']);
// A limited super admin: paying and payment issue are part of Active (no billing for them)
const LIMITED_HIDDEN = new Set(['paying', 'payment_issue']);
const LIMITED_ACTIVE = { label: 'Active', tone: 'info' };
const PLANS = [
  { value: '', label: 'All' }, { value: 'none', label: 'Trial or none' }, { value: 'starter', label: 'Starter' },
  { value: 'professional', label: 'Growth' }, { value: 'enterprise', label: 'Enterprise' },
];
const SIGNED = [{ value: '', label: 'Any time' }, { value: '7d', label: 'Last 7 days' }, { value: '30d', label: 'Last 30 days' }, { value: '90d', label: 'Last 90 days' }];
const SORTS = [{ value: 'created', label: 'Newest' }, { value: 'last_active', label: 'Last active' }, { value: 'orders', label: 'Most orders' }, { value: 'name', label: 'Name' }];

/** "Ends today, 6:40 PM" / "Renews Dec 2" / "Failed Nov 11" for the status of the row */
function whenLine(r) {
  const now = Date.now();
  switch (r.bucket) {
    case 'trial': {
      if (!r.trial_ends_at) return ['No end date', ''];
      const t = new Date(r.trial_ends_at).getTime();
      const soon = t - now < 24 * 3600 * 1000;
      return [`${t < now ? 'Ended' : 'Ends'} ${when(r.trial_ends_at).replace(/^Today/, 'today').replace(/^Tomorrow/, 'tomorrow').replace(/^Yesterday/, 'yesterday')}`, soon ? 'sx-c-danger' : ''];
    }
    case 'payment_issue':
      return [`Failed ${dayOf(r.past_due_since)}${r.lock_at ? `, locks ${dayOf(r.lock_at)}` : ''}`, 'sx-c-danger'];
    case 'paying':
      if (r.cancel_at_period_end) return [`Ends ${dayOf(r.current_period_end)}`, 'sx-c-warning'];
      return [r.current_period_end ? `Renews ${dayOf(r.current_period_end)}` : 'Paid', ''];
    case 'trial_ended':
      return [r.trial_ends_at ? `Ended ${dayOf(r.trial_ends_at)}` : 'Trial ended', 'sx-c-muted'];
    case 'unverified':
      return [`Signed up ${ago(r.created_at).toLowerCase()}`, 'sx-c-warning'];
    case 'blocked':
      return ['Blocked by the platform team', 'sx-c-muted'];
    default:
      return ['', ''];
  }
}

function planLine(r) {
  if (r.bucket === 'unverified') return 'Starts when they verify';
  if (r.plan_name === 'Trial') return `${n0(r.plan_limit)} orders`;
  if (!r.plan || r.plan === 'trial') return r.bucket === 'trial_ended' ? 'Trial ended' : 'No plan';
  const price = r.billing_cycle === 'yearly' ? r.price_yearly : r.price_monthly;
  return `${r.billing_cycle === 'yearly' ? 'Yearly' : 'Monthly'}${Number(price) ? `, ${money(price, r.sub_currency)}` : ''}`;
}

/** The plan line without money, for a limited super admin */
function limitedPlanLine(r) {
  if (r.bucket === 'unverified') return 'Starts when they verify';
  return r.plan_limit ? `${n0(r.plan_limit)} orders` : '';
}

export default function Companies() {
  const navigate = useNavigate();
  const { refreshCounts, user } = useOutletContext() || {};
  const limited = !!user?.limited;
  const { confirm, toast } = useConsole();
  const act = useAction();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'all';
  const country = params.get('country') || '';
  const plan = params.get('plan') || '';
  const signed = params.get('signed') || '';
  const sort = params.get('sort') || 'created';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [q, setQ] = useState(params.get('q') || '');
  const [picked, setPicked] = useState(() => new Set());

  const set = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  useEffect(() => {
    const id = setTimeout(() => { if ((params.get('q') || '') !== q.trim()) set('q', q.trim()); }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  useEffect(() => { setPicked(new Set()); }, [tab, country, plan, signed, page, params.get('q')]); // eslint-disable-line react-hooks/exhaustive-deps

  const path = useMemo(() => {
    const p = new URLSearchParams({ tab, sort, page: String(page), limit: '25' });
    if (country) p.set('country', country);
    if (plan) p.set('plan', plan);
    if (signed) p.set('signed', signed);
    if (params.get('q')) p.set('q', params.get('q'));
    return `/console/companies?${p}`;
  }, [tab, sort, page, country, plan, signed, params]);
  const { data, error, loading, reload } = useApi(path);
  const rows = data?.data || [];
  const counts = data?.counts || {};
  const nums = data?.numbers;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  const tabs = TAB_ORDER.filter(([k]) => (limited ? !LIMITED_HIDDEN.has(k) && (ALWAYS.has(k) || counts[k] > 0 || tab === k) : ALWAYS.has(k) || counts[k] > 0 || tab === k))
    .map(([key, label]) => ({ key, label: limited && key === 'active' ? 'Active' : label, count: data ? counts[key] || 0 : undefined }));
  const countryOptions = [{ value: '', label: 'All' }, ...(data?.countries || []).map((c) => ({ value: c.country, label: `${c.country} (${c.count})` }))];

  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOn = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const toggleAll = () => setPicked(allOn ? new Set() : new Set(rows.map((r) => r.id)));
  const chosen = rows.filter((r) => picked.has(r.id));

  const bulk = async (kind) => {
    if (!chosen.length) return;
    const names = chosen.length === 1 ? chosen[0].name : `${chosen.length} companies`;
    if (kind === 'block' && !(await confirm({ title: `Block ${names}?`, body: 'Their team can no longer sign in until you unblock them. Their data stays as it is.', ok: 'Block', danger: true }))) return;
    if (kind === 'extend' && !(await confirm({ title: `Add 3 trial days for ${names}?`, body: 'Their trial goes on for 3 more days from its end, or from now if it already ended.', ok: 'Add 3 days' }))) return;
    let ok = 0;
    for (const r of chosen) {
      // eslint-disable-next-line no-await-in-loop
      const res = await act(() => (kind === 'block' ? setBlocked(r.id, true) : kind === 'unblock' ? setBlocked(r.id, false) : extendTrial(r.id, 3)));
      if (res) ok += 1;
    }
    if (ok) toast(ok === chosen.length ? 'Done' : `${ok} of ${chosen.length} done`);
    setPicked(new Set());
    reload();
    refreshCounts?.();
  };

  return (
    <>
      <PageHead title="Companies" sub={limited ? 'The companies given to you: who is on trial and who needs a hand' : 'Every company on Traseallo: who is on trial, who pays and who needs a hand'}>
        <SearchInput value={q} onChange={setQ} placeholder="Search companies" icon={Search} />
        {!limited && <Btn icon={Download} onClick={() => act(downloadCompaniesCsv)}>Export CSV</Btn>}
        {!limited && <Btn variant="primary" icon={Plus} to="/super-admin/companies/new">New company</Btn>}
      </PageHead>

      <div className="sx-bar">
        <Tabs items={tabs} value={tab} onChange={(k) => set('tab', k === 'all' ? '' : k)} label="Company status" />
        <span className="sx-bar-sp" />
        <Select label="Country" icon={Globe} value={country} onChange={(v) => set('country', v)} options={countryOptions} />
        <Select label="Plan" icon={Wallet} value={plan} onChange={(v) => set('plan', v)} options={PLANS} />
        <Select label="Signed up" icon={Calendar} value={signed} onChange={(v) => set('signed', v)} options={SIGNED} />
        <Select label="Sort" icon={ArrowDownUp} value={sort} onChange={(v) => set('sort', v === 'created' ? '' : v)} options={SORTS} />
      </div>

      <NumberCards label="Companies that need you">
        <NumberCard label="Trials ending today" icon="hourglass" value={nums ? n0(nums.trials_end_today) : '—'} muted={!nums}
          tone={nums?.trials_end_today ? 'attention' : 'default'} sub={nums?.trials_end_today ? 'Call them before it ends' : 'None in the next 24 hours'}
          onClick={() => set('tab', 'trial')} selected={tab === 'trial'} />
        {!limited && (
          <NumberCard label="Payment issue" icon="warning" value={nums ? n0(nums.payment_issue) : '—'} muted={!nums}
            sub={nums?.payment_issue ? `${money(nums.at_risk_aed)} a month at risk` : 'Everyone paid'}
            onClick={() => set('tab', 'payment_issue')} selected={tab === 'payment_issue'} />
        )}
        <NumberCard label="Signed up this week" icon="lightning" value={nums ? n0(nums.signed_week) : '—'} muted={!nums}
          sub={nums ? `${n0(nums.signed_week_verified)} verified` : ' '} onClick={() => set('signed', '7d')} selected={signed === '7d'} />
        <NumberCard label="Active today" icon="chart" value={nums ? n0(nums.active_today) : '—'} muted={!nums} sub="Placed orders today" />
      </NumberCards>

      {error && <ErrorNote error={error} onRetry={reload} />}

      {chosen.length > 0 && (
        <div className="sx-bulk" role="region" aria-label="Selected companies">
          <b>{chosen.length} {chosen.length === 1 ? 'company' : 'companies'} selected</b>
          <Btn size="sm" onClick={() => bulk('extend')}>Add 3 trial days</Btn>
          {!limited && <Btn size="sm" to="/super-admin/messages?tab=emails">Send a message</Btn>}
          {chosen.every((r) => r.bucket === 'blocked')
            ? <Btn size="sm" onClick={() => bulk('unblock')}>Unblock</Btn>
            : <Btn size="sm" variant="danger" onClick={() => bulk('block')}>Block</Btn>}
          <button type="button" className="sx-icon-btn" style={{ background: 'transparent', color: '#fff' }} aria-label="Clear the selection" onClick={() => setPicked(new Set())}><X size={18} /></button>
        </div>
      )}

      <Card flush>
        {loading && !data ? <div style={{ padding: 16 }}><LoadingRows rows={8} /></div> : rows.length === 0 ? (
          <Empty icon={Building2} title="No companies here" sub={params.get('q') ? `Nothing matches “${params.get('q')}”.` : 'Try another tab or filter.'} />
        ) : (
          <div className="sx-table-wrap">
            <table className="sx-table">
              <thead>
                <tr>
                  <th style={{ width: 40 }}><input type="checkbox" className="sx-check" checked={allOn} onChange={toggleAll} aria-label="Select all on this page" /></th>
                  <th>Company</th><th>Plan</th><th>Status</th><th>Trial ends or renews</th><th>Orders this month</th><th>Last active</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const st = limited && r.bucket === 'active' ? LIMITED_ACTIVE : COMPANY_STATUS[r.bucket] || COMPANY_STATUS.active;
                  const [line, cls] = whenLine(r);
                  return (
                    <tr key={r.id} className={`is-link${picked.has(r.id) ? ' is-selected' : ''}`} onClick={() => navigate(`/super-admin/companies/${r.id}`)}>
                      <td onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" className="sx-check" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} />
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 220 }}>
                          <span className="sx-cc" title={r.country || ''}>{cc(r.country)}</span>
                          <span className="sx-cell" style={{ minWidth: 0 }}>
                            <b className="sx-ellipsis">{r.name}</b>
                            <small className="sx-ellipsis">{[r.city, r.owner_name || r.owner_email || r.email].filter(Boolean).join(' · ')}</small>
                          </span>
                        </div>
                      </td>
                      <td><span className="sx-cell"><b>{r.bucket === 'unverified' ? 'Trial' : r.plan_name}</b><small>{limited ? limitedPlanLine(r) : planLine(r)}</small></span></td>
                      <td><Chip tone={st.tone} dot>{st.label}</Chip></td>
                      <td><span className={cls} style={{ fontSize: 13 }}>{line}</span></td>
                      <td>
                        <span className="sx-cell" style={{ gap: 5 }}>
                          <small>{n0(r.orders_month)}{r.plan_limit ? ` of ${n0(r.plan_limit)}` : ''}</small>
                          {r.plan_limit ? <Meter used={r.orders_month} limit={r.plan_limit} /> : null}
                        </span>
                      </td>
                      <td style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{r.last_active ? ago(r.last_active) : 'Never'}</td>
                      <td className="is-right" onClick={(e) => e.stopPropagation()}>
                        {!limited && r.bucket !== 'unverified' && (
                          <Btn variant="ghost" size="sm" icon={LogIn} onClick={() => act(() => loginAs(r.id, r.name))} title={`Open the dashboard of ${r.name} as its admin`}>Log in</Btn>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && (
          <div className="sx-table-foot">
            <span>Showing {n0((page - 1) * data.limit + 1)} to {n0(Math.min(page * data.limit, data.total))} of {n0(data.total)} companies</span>
            <Btn size="sm" disabled={page <= 1} onClick={() => set('page', String(page - 1))}>Previous</Btn>
            <Btn size="sm" disabled={page >= pages} onClick={() => set('page', String(page + 1))}>Next</Btn>
          </div>
        )}
      </Card>
    </>
  );
}
