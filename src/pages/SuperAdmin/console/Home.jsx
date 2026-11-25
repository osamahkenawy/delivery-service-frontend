/**
 * Super admin Home (Figma "SA1 · Home" 374:83): what needs you today first, then the numbers, the signup funnel,
 * monthly revenue from Stripe (never the companies' order values), the newest signups and the system strip.
 * Data: GET /api/super-admin/console/home.
 */
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import {
  Plus, Clock, CreditCard, Phone, Inbox as InboxIcon, MessageCircle, Truck, ChevronRight, CircleCheck,
} from 'lucide-react';
import NumberCard, { NumberCards } from '../../../components/ui/NumberCard';
import {
  useApi, PageHead, Card, Btn, Chip, IconBtn, Tile, Empty, ErrorNote, LoadingRows, Skeleton,
  n0, n2, money, timeOf, when, ago, place, initials, waLink, COMPANY_STATUS,
} from './kit';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthShort = (key) => MONTH_NAMES[Number(key.slice(5, 7)) - 1]?.slice(0, 3) || key;

function greeting(name) {
  const h = new Date().getHours();
  const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const first = String(name || '').trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}

function needRow(need) {
  switch (need.kind) {
    case 'trials_ending':
      return {
        icon: Clock, tone: 'warning',
        title: `${need.count} ${need.count === 1 ? 'trial ends' : 'trials end'} in the next 24 hours`,
        sub: need.items.slice(0, 3).map((t) => `${t.name}${t.city ? `, ${t.city}` : ''} at ${timeOf(t.ends_at)}`).join(' · '),
        action: 'Open list', to: '/super-admin/companies?tab=trial',
      };
    case 'payment_failed': {
      const first = need.items[0];
      return {
        icon: CreditCard, tone: 'danger',
        title: need.count === 1 ? `Payment failed: ${first.name}` : `${need.count} payments failed`,
        sub: need.count === 1
          ? `${first.plan_name} plan, ${money(first.monthly, first.currency)} a month. Stripe tries again by itself`
          : need.items.slice(0, 3).map((p) => p.name).join(', '),
        action: need.count === 1 ? 'Open company' : 'Open list',
        to: need.count === 1 ? `/super-admin/companies/${first.id}` : '/super-admin/companies?tab=payment_issue',
      };
    }
    case 'unverified':
      return {
        icon: Phone, tone: 'info',
        title: `${need.count} ${need.count === 1 ? 'signup did' : 'signups did'} not verify yet`,
        sub: 'Signed up in the last 48 hours. A short message helps them finish',
        action: 'See them', to: '/super-admin/companies?tab=unverified',
      };
    case 'tickets':
      return {
        icon: InboxIcon, tone: 'brand',
        title: `${need.count} support ${need.count === 1 ? 'ticket is' : 'tickets are'} waiting`,
        sub: need.oldest ? `Oldest: ${need.oldest.tenant_name || 'a company'}, ${ago(need.oldest.created_at).toLowerCase()}` : '',
        action: 'Open Inbox', to: '/super-admin/inbox?tab=support',
      };
    case 'messages':
      return {
        icon: MessageCircle, tone: 'accent',
        title: `${need.count} new website ${need.count === 1 ? 'message' : 'messages'}`,
        sub: need.items.slice(0, 2).map((m) => `${m.subject || 'Message'} from ${[m.first_name, m.last_name].filter(Boolean).join(' ') || 'a visitor'}`).join(' · '),
        action: 'Reply', to: '/super-admin/inbox?tab=website',
      };
    case 'driver_applications':
      return {
        icon: Truck, tone: 'neutral',
        title: `${need.count} driver ${need.count === 1 ? 'application' : 'applications'} to review`,
        sub: 'People who want to drive for a company on Traseallo',
        action: 'Review', to: '/super-admin/inbox?tab=drivers',
      };
    default: return null;
  }
}

function Funnel({ f }) {
  const top = Math.max(1, f.signed_up);
  const steps = [
    ['Signed up', f.signed_up, 'All signups', 'var(--ad-chart-1)'],
    ['Verified', f.verified, null, '#3b5b8a'],
    ['First order', f.first_order, null, 'var(--ad-chart-2)'],
    ['Paying', f.paying, null, '#22c55e'],
  ];
  return (
    <div className="sx-list" style={{ gap: 14 }}>
      {steps.map(([label, value, sub, color]) => (
        <div key={label} style={{ border: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 500 }}>{label}</span>
            <b style={{ fontSize: 20, fontWeight: 600 }}>{n0(value)}</b>
          </div>
          <div className="sx-meter is-wide"><i style={{ width: `${Math.max(value ? 2 : 0, (value / top) * 100)}%`, background: color }} /></div>
          <small className="sx-c-muted" style={{ fontSize: 12 }}>{sub || `${Math.round((value / top) * 100)}% of signups`}</small>
        </div>
      ))}
    </div>
  );
}

function RevenueChart({ months }) {
  const max = Math.max(1, ...months.map((m) => m.total_aed));
  // Four even steps of a round size (1, 2, 2.5 or 5 times a power of ten) that hold the highest month
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const quarter = [1, 2, 2.5, 5, 10].map((f) => f * pow).find((v) => v >= raw) || raw;
  const top = quarter * 4;
  const ticks = [4, 3, 2, 1, 0].map((i) => quarter * i);
  const label = (v) => (v >= 1000 ? `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 })}k` : n0(v));
  const nowKey = months[months.length - 1]?.month;
  return (
    <>
      <div className="sx-legend">
        <span><i style={{ background: 'var(--ad-chart-1)' }} />Renewals</span>
        <span><i style={{ background: 'var(--ad-chart-2)' }} />New companies</span>
      </div>
      <div className="sx-chart" role="img" aria-label={`Monthly revenue in AED: ${months.map((m) => `${monthShort(m.month)} ${n0(m.total_aed)}`).join(', ')}`}>
        <div className="sx-chart-y">{ticks.map((t) => <span key={t}>{label(t)}</span>)}</div>
        <div className="sx-chart-plot">
          {months.map((m) => (
            <div key={m.month} className={`sx-chart-col${m.month === nowKey ? ' is-now' : ''}`}>
              <span>{m.total_aed ? n0(m.total_aed) : ''}</span>
              <div className="sx-chart-bar" style={{ height: `${(m.total_aed / top) * 170}px` }}>
                {m.new_aed > 0 && <i style={{ height: `${(m.new_aed / m.total_aed) * 100}%`, background: 'var(--ad-chart-2)' }} />}
                {m.renewals_aed > 0 && <i style={{ height: `${(m.renewals_aed / m.total_aed) * 100}%`, background: 'var(--ad-chart-1)' }} />}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="sx-chart-x">{months.map((m) => <span key={m.month}>{monthShort(m.month)}{m.month === nowKey ? ' (so far)' : ''}</span>)}</div>
    </>
  );
}

export default function Home() {
  const { user } = useOutletContext() || {};
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi('/console/home');
  const d = data?.data;
  const nums = d?.numbers;
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' });
  const needs = (d?.needs || []).map(needRow).filter(Boolean);
  const prev = nums?.revenue_prev_month_aed || 0;
  const change = prev > 0 ? Math.round(((nums.revenue_month_aed - prev) / prev) * 100) : null;

  return (
    <>
      <PageHead title={greeting(user?.full_name || user?.username)}
        sub={d ? `${today} · ${needs.length ? `${needs.length} ${needs.length === 1 ? 'thing needs' : 'things need'} you today` : 'Nothing needs you right now'}` : today}>
        <Btn to="/super-admin/messages">Send a message</Btn>
        <Btn variant="primary" icon={Plus} to="/super-admin/companies/new">New company</Btn>
      </PageHead>

      {error && <ErrorNote error={error} onRetry={reload} />}

      <NumberCards label="Platform numbers">
        <NumberCard label="Paying companies" icon="store" value={nums ? n0(nums.paying) : '—'} muted={!nums}
          sub={nums ? (nums.paying_new_month ? `+${nums.paying_new_month} this month` : 'None new this month') : ' '} onClick={nums ? () => navigate('/super-admin/companies?tab=paying') : undefined} />
        <NumberCard label="Revenue this month" icon="money-in" currency="AED" value={nums ? n2(nums.revenue_month_aed) : '—'} muted={!nums}
          sub={nums ? (change === null ? 'Paid through Stripe so far' : `${change >= 0 ? 'Up' : 'Down'} ${Math.abs(change)}% on last month`) : ' '} />
        <NumberCard label="On trial" icon="hourglass" value={nums ? n0(nums.on_trial) : '—'} muted={!nums}
          tone={nums?.trials_end_today ? 'attention' : 'default'}
          sub={nums ? (nums.trials_end_today ? `${nums.trials_end_today} end in 24 hours` : 'None end today') : ' '} />
        <NumberCard label="New signups" icon="lightning" value={nums ? n0(nums.signups_week) : '—'} muted={!nums}
          sub={nums ? `This week, ${n0(nums.signups_week_verified)} verified` : ' '} />
        <NumberCard label="Orders today" icon="parcel" value={nums ? n0(nums.orders_today) : '—'} muted={!nums}
          sub={nums ? `On the platform, ${n0(nums.orders_today_companies)} ${nums.orders_today_companies === 1 ? 'company' : 'companies'}` : ' '} />
      </NumberCards>

      <div className="sx-grid-2">
        <Card title="What needs you today" sub="Act on these first. The list clears itself when they are done"
          right={<Btn variant="ghost" size="sm" to="/super-admin/companies">All companies</Btn>}>
          {loading && !d ? <LoadingRows rows={4} h={52} /> : needs.length === 0 ? (
            <Empty icon={CircleCheck} title="All clear" sub="No trials ending, no failed payments and no messages waiting." />
          ) : (
            <div className="sx-list">
              {needs.map((n) => (
                <div className="sx-row" key={n.title}>
                  <Tile icon={n.icon} tone={n.tone} />
                  <div className="sx-row-t"><b>{n.title}</b>{n.sub && <small>{n.sub}</small>}</div>
                  <Btn size="sm" to={n.to}>{n.action}</Btn>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Signups, last 30 days" sub="From sign up to paying">
          {d ? <Funnel f={d.funnel} /> : <LoadingRows rows={4} h={36} />}
          {d?.funnel?.median_days_to_first_order != null && (
            <div className="sx-note"><Clock size={16} aria-hidden="true" />
              Half of new companies place their first order within {Number(d.funnel.median_days_to_first_order).toLocaleString('en-US', { maximumFractionDigits: 1 })} {d.funnel.median_days_to_first_order === 1 ? 'day' : 'days'}
            </div>
          )}
        </Card>
      </div>

      <div className="sx-grid-2">
        <Card title="Monthly revenue" sub="Paid invoices from Stripe, in AED. Not the value of the companies' orders"
          right={<Btn variant="ghost" size="sm" to="/super-admin/billing">Billing</Btn>}>
          {d ? <RevenueChart months={d.revenue.months} /> : <Skeleton h={230} />}
          {d && (
            <div className="sx-minis">
              <div className="sx-mini"><span>New this month</span><b className="sx-c-success">{money(d.revenue.new_month_aed)}</b><small>{n0(d.revenue.new_month_companies)} {d.revenue.new_month_companies === 1 ? 'company' : 'companies'}</small></div>
              <div className="sx-mini"><span>Cancelled this month</span><b className={d.revenue.lost_month_aed ? 'sx-c-danger' : ''}>{money(d.revenue.lost_month_aed)}</b><small>{n0(d.revenue.lost_month_companies)} {d.revenue.lost_month_companies === 1 ? 'company' : 'companies'} a month</small></div>
              <div className="sx-mini"><span>Average per paying company</span><b>{money(d.revenue.avg_per_company_aed)}</b><small>A month, {n0(d.numbers.paying)} paying</small></div>
            </div>
          )}
        </Card>
        <Card title="Newest signups" sub="Say hello while they are setting up"
          right={<Btn variant="ghost" size="sm" to="/super-admin/companies">All</Btn>}>
          {!d ? <LoadingRows rows={5} h={40} /> : d.signups.length === 0 ? <Empty title="No signups yet" /> : (
            <div className="sx-list">
              {d.signups.map((s) => {
                const st = s.bucket === 'trial' && s.first_order_at ? { label: 'First order', tone: 'success' } : COMPANY_STATUS[s.bucket] || COMPANY_STATUS.active;
                const phone = s.owner_phone || s.company_phone;
                const wa = waLink(phone, `Hello from Traseallo! Thanks for signing up ${s.name ? `with ${s.name}` : ''}. Can we help you set up?`);
                return (
                  <div className="sx-row" key={s.id}>
                    <span className="sx-avatar">{initials(s.name)}</span>
                    <div className="sx-row-t">
                      <Link to={`/super-admin/companies/${s.id}`} style={{ textDecoration: 'none', color: 'inherit' }}><b className="sx-ellipsis" style={{ display: 'block' }}>{s.name}</b></Link>
                      <span className="sx-meta"><Chip tone={st.tone}>{st.label}</Chip><span>{[place(s.city, s.country), ago(s.created_at)].filter(Boolean).join(' · ')}</span></span>
                    </div>
                    {wa && <IconBtn icon={MessageCircle} label={`WhatsApp ${s.name}`} href={wa} />}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {d && (
        <Card className="sx-sys-card">
          <div className="sx-sys">
            <b>System</b>
            <span className="sx-sys-item"><b>API</b>Up {d.system.api.uptime_s >= 86400 ? `${Math.floor(d.system.api.uptime_s / 86400)} days` : `${Math.max(1, Math.round(d.system.api.uptime_s / 3600))} h`}</span>
            <span className={`sx-sys-item${d.system.database.ok ? '' : ' is-bad'}`}><b>Database</b>{d.system.database.ok ? `${d.system.database.ping_ms} ms` : 'Not answering'}</span>
            <span className={`sx-sys-item${d.system.backup.ok === false ? ' is-bad' : d.system.backup.ok == null ? ' is-unknown' : ''}`}>
              <b>Backup</b>{d.system.backup.at ? `${when(d.system.backup.at)}, ${d.system.backup.size_mb >= 1 ? `${n0(d.system.backup.size_mb)} MB` : 'under 1 MB'}` : 'Not found on this server'}
            </span>
            {d.system.disk && <span className={`sx-sys-item${d.system.disk.used_pct >= 85 ? ' is-bad' : ''}`}><b>Disk</b>{d.system.disk.used_pct}% used</span>}
            <span className="sx-top-sp" />
            <Link to="/super-admin/system" className="sx-icon-btn is-plain" aria-label="Open System"><ChevronRight size={16} /></Link>
          </div>
        </Card>
      )}
    </>
  );
}
