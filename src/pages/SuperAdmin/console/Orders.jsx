/**
 * Orders on the platform (owner, Nov 13 2026: "list all orders as well along with each company").
 * Every company's orders in one list with the company on each row; tabs by state, a date range, a company filter
 * and search. The company profile's Orders tab uses the same list for one company (`companyId`).
 * Data: GET /api/super-admin/console/orders. Money is in each company's own currency.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Calendar, Building2, ArrowUpRight, Package } from 'lucide-react';
import {
  useApi, PageHead, Card, Tabs, Chip, Select, SearchInput, Empty, ErrorNote, LoadingRows, Btn,
  n0, money, when, ORDER_STATUS,
} from './kit';

const GROUPS = [['all', 'All'], ['open', 'In progress'], ['delivered', 'Delivered'], ['failed', 'Failed or returned'], ['cancelled', 'Cancelled']];
const RANGES = [
  { value: 'today', label: 'Today' }, { value: '7d', label: 'Last 7 days' }, { value: '30d', label: 'Last 30 days' },
  { value: 'month', label: 'This month' }, { value: 'all', label: 'All time' },
];

/** URL backed state on the Orders page, plain state inside a company profile */
function useOrderFilters(embedded) {
  const [params, setParams] = useSearchParams();
  const [local, setLocal] = useState({ group: 'all', range: '30d', q: '', page: 1, company: '' });
  if (embedded) {
    return [local, (key, value) => setLocal((s) => ({ ...s, [key]: value, ...(key !== 'page' ? { page: 1 } : {}) }))];
  }
  const state = {
    group: params.get('group') || 'all', range: params.get('range') || '30d', q: params.get('q') || '',
    page: Math.max(1, Number(params.get('page')) || 1), company: params.get('company') || '',
  };
  const set = (key, value) => {
    const next = new URLSearchParams(params);
    const dflt = { group: 'all', range: '30d', page: 1 }[key];
    if (value && String(value) !== String(dflt)) next.set(key, String(value)); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  return [state, set];
}

export function OrdersList({ companyId = null, embedded = false }) {
  const [f, set] = useOrderFilters(embedded);
  const [q, setQ] = useState(f.q);
  useEffect(() => {
    const id = setTimeout(() => { if (q.trim() !== f.q) set('q', q.trim()); }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const company = companyId || f.company;
  const path = useMemo(() => {
    const p = new URLSearchParams({ group: f.group, range: f.range, page: String(f.page), limit: '50' });
    if (company) p.set('company', String(company));
    if (f.q) p.set('q', f.q);
    return `/console/orders?${p}`;
  }, [f.group, f.range, f.page, f.q, company]);
  const { data, error, loading, reload } = useApi(path);
  const rows = data?.data || [];
  const counts = data?.counts || {};
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  const companyOptions = useMemo(() => {
    const list = [{ value: '', label: 'All companies' }, ...(data?.companies || []).map((c) => ({ value: String(c.id), label: `${c.name} (${n0(c.count)})` }))];
    if (f.company && !list.some((o) => o.value === String(f.company))) list.push({ value: String(f.company), label: `Company ${f.company}` });
    return list;
  }, [data, f.company]);

  return (
    <>
      <div className="sx-bar">
        <Tabs items={GROUPS.map(([key, label]) => ({ key, label, count: data ? counts[key] || 0 : undefined }))}
          value={f.group} onChange={(k) => set('group', k)} label="Order state" />
        <span className="sx-bar-sp" />
        <SearchInput value={q} onChange={setQ} placeholder={companyId ? 'Order, customer or phone' : 'Order, customer or company'} icon={Search} width={260} />
        {!companyId && <Select label="Company" icon={Building2} value={String(f.company || '')} onChange={(v) => set('company', v)} options={companyOptions} />}
        <Select label="Placed" icon={Calendar} value={f.range} onChange={(v) => set('range', v)} options={RANGES} />
      </div>

      {error && <ErrorNote error={error} onRetry={reload} />}

      <Card flush>
        {loading && !data ? <div style={{ padding: 16 }}><LoadingRows rows={8} /></div> : rows.length === 0 ? (
          <Empty icon={Package} title="No orders here" sub={f.q ? `Nothing matches “${f.q}”.` : 'Try another tab or a longer date range.'} />
        ) : (
          <div className="sx-table-wrap">
            <table className="sx-table">
              <thead>
                <tr>
                  <th>Order</th>
                  {!companyId && <th>Company</th>}
                  <th>Customer</th><th>Area</th><th>Amount</th><th>Placed</th><th>Driver</th><th>Status</th><th aria-label="Track" />
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => {
                  const [label, tone] = ORDER_STATUS[o.status] || [o.status, 'neutral'];
                  const cod = Number(o.cod_amount) > 0;
                  return (
                    <tr key={o.id}>
                      <td><span className="sx-cell"><b style={{ whiteSpace: 'nowrap' }}>{o.order_number || `#${o.id}`}</b><small className="sx-ellipsis" style={{ maxWidth: 180 }}>{o.merchant || 'No merchant'}</small></span></td>
                      {!companyId && (
                        <td>
                          <Link to={`/super-admin/companies/${o.tenant_id}`} className="sx-cell" style={{ textDecoration: 'none' }}>
                            <b className="sx-ellipsis" style={{ maxWidth: 200, color: 'var(--ad-text-link)' }}>{o.company}</b>
                            <small>{o.company_country || ''}</small>
                          </Link>
                        </td>
                      )}
                      <td><span className="sx-cell"><b className="sx-ellipsis" style={{ maxWidth: 180 }}>{o.recipient_name || 'No name'}</b><small style={{ direction: 'ltr', unicodeBidi: 'embed' }}>{o.recipient_phone || ''}</small></span></td>
                      <td style={{ fontSize: 13 }}>{o.recipient_area || ''}</td>
                      <td className="is-num">
                        <span className="sx-cell">
                          <b>{cod ? money(o.cod_amount, o.currency) : ['prepaid', 'card', 'payment_link', 'bank_transfer'].includes(o.payment_method) ? 'Paid' : money(o.total_amount || o.delivery_fee, o.currency)}</b>
                          <small>{cod ? 'Cash to collect' : `Fee ${money(o.delivery_fee, o.currency)}`}</small>
                        </span>
                      </td>
                      <td style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{when(o.created_at)}</td>
                      <td style={{ fontSize: 13 }}>{o.driver_name || <span className="sx-c-muted">No driver</span>}</td>
                      <td><Chip tone={tone} dot>{label}</Chip></td>
                      <td className="is-right">
                        {o.tracking_token && (
                          <a className="sx-icon-btn is-plain" href={`/track/${o.tracking_token}`} target="_blank" rel="noreferrer" title="Open the customer's tracking page" aria-label={`Track ${o.order_number}`}>
                            <ArrowUpRight size={15} />
                          </a>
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
            <span>Showing {n0((f.page - 1) * data.limit + 1)} to {n0(Math.min(f.page * data.limit, data.total))} of {n0(data.total)} orders</span>
            <Btn size="sm" disabled={f.page <= 1} onClick={() => set('page', f.page - 1)}>Previous</Btn>
            <Btn size="sm" disabled={f.page >= pages} onClick={() => set('page', f.page + 1)}>Next</Btn>
          </div>
        )}
      </Card>
    </>
  );
}

export default function Orders() {
  return (
    <>
      <PageHead title="Orders" sub="Every order on Traseallo, with the company it belongs to" />
      <OrdersList />
    </>
  );
}
