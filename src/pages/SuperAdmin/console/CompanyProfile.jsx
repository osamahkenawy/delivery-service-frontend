/**
 * One company (Figma "SA3 · Company profile · Overview" 378:675). SA-D7: the one place to change a company.
 * Header with Log in as company, Add trial days, WhatsApp and call; a banner for its status; tabs Overview (new),
 * Orders (the platform Orders list for this company), Billing, Team, Features, Branding and Settings (the older
 * pages, embedded), Labels, Activity and Notes. Data: GET /api/super-admin/console/companies/:id (+ /notes).
 * A limited super admin (Nov 23 2026, server lib/super-admin-scope.js): no Orders, Billing or Settings tab, no Log in as
 * company, no plan, payment reminder or Start fresh; the Team tab is the list without adding logins.
 */
import { useMemo, useState } from 'react';
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import {
  MessageCircle, Phone, Clock, LogIn, Ellipsis, Check, ArrowUpRight, StickyNote, Ban, Mail, CreditCard, Trash2, RotateCcw,
} from 'lucide-react';
import NumberCard, { NumberCards } from '../../../components/ui/NumberCard';
import SuperAdminTenantDetail from '../SuperAdminTenantDetail';
import SuperAdminBarcodes from '../SuperAdminBarcodes';
import { OrdersList } from './Orders';
import {
  api, useApi, PageHead, Card, Tabs, Chip, Btn, IconBtn, Empty, ErrorNote, LoadingRows, Skeleton,
  n0, money, when, dayOf, ago, until, place, initials, waLink, telLink, COMPANY_STATUS, useConsole, useAction, useDismiss,
} from './kit';
import { loginAs, extendTrial, setBlocked, sendPaymentReminder } from './actions';
import StartFreshDialog from './StartFresh';

const TABS = [
  ['overview', 'Overview'], ['orders', 'Orders'], ['billing', 'Billing'], ['team', 'Team'], ['features', 'Features'],
  ['branding', 'Branding'], ['labels', 'Labels'], ['settings', 'Settings'], ['activity', 'Activity'], ['notes', 'Notes'],
];
const LEGACY_TAB = { billing: 'overview,billing', team: 'users', features: 'modules', branding: 'branding', settings: 'settings' };
// Not for a limited super admin: orders, billing, and Settings (Log in as and Delete live there)
const LIMITED_HIDDEN_TABS = new Set(['orders', 'billing', 'settings']);

/** Readable words for audit actions ("order_created" → "Order created") */
const ACTION_WORDS = {
  impersonate_tenant: 'Logged in as this company from the super admin',
  company_note_added: 'Added a note', company_note_deleted: 'Deleted a note',
  tenant_updated: 'Changed the company details', trial_extended: 'Added trial days', plan_activated: 'Turned on a plan',
};
const actionText = (a) => ACTION_WORDS[a] || String(a || '').replace(/[_.]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** The status banner under the header: { tone, icon, title, sub } or null */
function bannerFor(c) {
  const b = c.bucket;
  const usage = `${n0(c.orders_month)} of ${n0(c.plan_limit || 0)} orders used this month`;
  if (b === 'trial') {
    const ends = c.trial_ends_at ? `Trial ends ${when(c.trial_ends_at).replace(/^Today/, 'today').replace(/^Tomorrow/, 'tomorrow')} (${until(c.trial_ends_at)})` : 'On trial';
    return { tone: 'warning', icon: Clock, title: ends, sub: `${usage}. ${c.has_card ? 'A payment card is on file.' : 'No payment card yet.'}` };
  }
  if (b === 'payment_issue') return { tone: 'danger', icon: CreditCard, title: `Payment failed ${c.past_due_since ? dayOf(c.past_due_since) : ''}`.trim(), sub: `Stripe tries again by itself.${c.lock_at ? ` Their dashboard locks on ${dayOf(c.lock_at)} if it is still not paid.` : ''}` };
  if (b === 'trial_ended') return { tone: 'neutral', icon: Clock, title: `Trial ended${c.trial_ends_at ? ` ${dayOf(c.trial_ends_at)}` : ''}`, sub: 'They have not chosen a plan. Their data is kept. Add trial days or send them a plan.' };
  if (b === 'blocked') return { tone: 'danger', icon: Ban, title: 'Blocked by the platform team', sub: 'Nobody in this company can sign in until you unblock it. Their data is kept.' };
  if (b === 'unverified') return { tone: 'info', icon: Mail, title: 'Signed up, not verified yet', sub: 'Their trial starts when they confirm the code we sent them.' };
  if (b === 'cancelled') return { tone: 'neutral', icon: Ban, title: 'Plan cancelled', sub: 'Their data is kept.' };
  return null;
}

function Overview({ d, notes, onNote, limited }) {
  const c = d.company;
  const u = d.usage;
  const done = d.setup.filter((s) => s.done).length;
  return (
    <div className="sx-grid-2">
      <div className="sx-col">
        <NumberCards label="This company's numbers">
          <NumberCard label="Orders" icon="parcel" value={n0(u.orders_month)} sub={c.plan_limit ? `This month, ${n0(c.plan_limit)} on the plan` : 'This month'} />
          <NumberCard label="Delivered" icon="check" value={n0(u.delivered_month)} sub={`${n0(u.failed_month)} failed or returned, ${n0(u.in_progress)} on the way`} />
          <NumberCard label="Drivers" icon="rider" value={n0(u.drivers)} sub={`${n0(u.drivers_online)} online now`} />
          <NumberCard label="Merchants" icon="store" value={n0(u.merchants)} sub={u.merchants_week ? `${n0(u.merchants_week)} added this week` : 'None added this week'} />
        </NumberCards>
        <Card title="Setup progress" sub={`${done} of ${d.setup.length} steps done. The same steps they see in their checklist`}
          right={<Chip tone={done === d.setup.length ? 'success' : 'info'}>{Math.round((done / d.setup.length) * 100)}%</Chip>}>
          <div className="sx-list">
            {d.setup.map((s, i) => (
              <div className="sx-row" key={s.key}>
                <span className={`sx-step-mark ${s.done ? 'sx-tone-success' : 'sx-tone-neutral'}`} aria-hidden="true">{s.done ? <Check size={14} strokeWidth={2.5} /> : i + 1}</span>
                <div className="sx-row-t"><b>{s.label}</b><small className={s.done ? '' : 'sx-c-warning'}>{s.detail}</small></div>
                <span className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{s.done ? 'Done' : 'Not done yet'}</span>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Recent activity" sub="What they and the platform team did">
          {d.activity.length === 0 ? <Empty title="Nothing yet" sub="Activity shows up here as they use Traseallo." /> : (
            <div className="sx-list">
              {d.activity.slice(0, 8).map((a) => (
                <div className="sx-row" key={a.id} style={{ alignItems: 'flex-start' }}>
                  <small className="sx-c-muted" style={{ width: 130, flex: '0 0 auto', fontSize: 12 }}>{when(a.at)}</small>
                  <div className="sx-row-t"><b style={{ fontSize: 13 }}>{actionText(a.what)}</b><small style={{ fontSize: 12 }}>{a.by}{a.platform ? ' · platform team' : ''}</small></div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      <div className="sx-col">
        {limited ? (
          <Card title="Plan">
            <div className="sx-list">
              <div className="sx-kv"><span>Plan</span><b>{c.plan_name}{c.plan_limit ? ` (${n0(c.plan_limit)} orders)` : ''}</b></div>
              {c.bucket === 'trial' && <div className="sx-kv"><span>Trial ends</span><b className="sx-c-danger">{when(c.trial_ends_at)}</b></div>}
            </div>
          </Card>
        ) : (
        <Card title="Plan and billing"
          right={c.stripe_customer_id ? <Btn variant="ghost" size="sm" icon={ArrowUpRight} href={`https://dashboard.stripe.com/customers/${c.stripe_customer_id}`}>Stripe</Btn> : null}>
          <div className="sx-list">
            <div className="sx-kv"><span>Plan</span><b>{c.plan_name}{c.plan_limit ? ` (${n0(c.plan_limit)} orders)` : ''}</b></div>
            {c.bucket === 'trial' && <div className="sx-kv"><span>Trial ends</span><b className="sx-c-danger">{when(c.trial_ends_at)}</b></div>}
            {c.bucket === 'paying' && <div className="sx-kv"><span>{c.cancel_at_period_end ? 'Ends' : 'Renews'}</span><b>{dayOf(c.current_period_end, { year: true })}</b></div>}
            {c.plan && c.plan !== 'trial' && (
              <div className="sx-kv"><span>Price</span><b>{money(c.billing_cycle === 'yearly' ? c.price_yearly : c.price_monthly, c.sub_currency)} {c.billing_cycle === 'yearly' ? 'a year' : 'a month'}</b></div>
            )}
            <div className="sx-kv"><span>Billing currency</span><b>{c.sub_currency || c.currency || 'AED'}</b></div>
            <div className="sx-kv"><span>Payment card</span><b className={c.has_card ? 'sx-c-success' : 'sx-c-warning'}>{c.has_card ? 'On file in Stripe' : 'None yet'}</b></div>
            {c.offer_ends_at && <div className="sx-kv"><span>Launch offer until</span><b>{dayOf(c.offer_ends_at, { year: true })}</b></div>}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn size="sm" wide to={`/super-admin/companies/${c.id}?tab=billing`}>Change plan</Btn>
          </div>
        </Card>
        )}
        <Card title="Team" sub={`${n0(d.team.filter((m) => m.is_active).length)} people can sign in`}
          right={<Btn variant="ghost" size="sm" to={`/super-admin/companies/${c.id}?tab=team`}>All</Btn>}>
          <div className="sx-list">
            {d.team.slice(0, 5).map((m) => (
              <div className="sx-row" key={m.id}>
                <span className="sx-avatar">{initials(m.full_name || m.username)}</span>
                <div className="sx-row-t"><b className="sx-ellipsis">{m.full_name || m.username}</b><small>{m.is_owner ? 'Owner' : String(m.role || '').replace(/^\w/, (ch) => ch.toUpperCase())}{m.is_active ? '' : ', turned off'}</small></div>
                <small className={m.last_login_at ? 'sx-c-muted' : 'sx-c-warning'} style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{m.last_login_at ? ago(m.last_login_at) : 'Never signed in'}</small>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Notes" sub="Only the platform team sees these">
          {notes.slice(0, 2).map((nt) => (
            <div className="sx-mini" key={nt.id} style={{ flex: 'none' }}>
              <b style={{ fontSize: 13, fontWeight: 400, whiteSpace: 'pre-wrap' }}>{nt.body}</b>
              <small>{nt.admin_name} · {when(nt.created_at)}</small>
            </div>
          ))}
          <NoteBox onSave={onNote} />
        </Card>
      </div>
    </div>
  );
}

/** The company's logins, read only (a limited super admin's Team tab: no adding logins) */
function TeamList({ team }) {
  return (
    <Card title="Team" sub={`${n0(team.filter((m) => m.is_active).length)} people can sign in`} flush>
      {team.length === 0 ? <Empty title="No logins yet" /> : (
        <div className="sx-table-wrap">
          <table className="sx-table">
            <thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Last signed in</th></tr></thead>
            <tbody>
              {team.map((m) => (
                <tr key={m.id}>
                  <td><b>{m.full_name || m.username}</b></td>
                  <td style={{ fontSize: 13 }}>{m.is_owner ? 'Owner' : String(m.role || '').replace(/^\w/, (ch) => ch.toUpperCase())}{m.is_active ? '' : ', turned off'}</td>
                  <td style={{ fontSize: 13 }}>{m.email || ''}</td>
                  <td style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{m.last_login_at ? ago(m.last_login_at) : 'Never'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function NoteBox({ onSave }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const ok = await onSave(text.trim());
    setBusy(false);
    if (ok) setText('');
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <label className="sx-input sx-textarea">
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a note…" aria-label="Add a note" maxLength={4000}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); }} />
      </label>
      {text.trim() && <Btn size="sm" variant="navy" icon={StickyNote} onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save note'}</Btn>}
    </div>
  );
}

export default function CompanyProfile() {
  const { id } = useParams();
  const { refreshCounts, user } = useOutletContext() || {};
  const limited = !!user?.limited;
  const shownTabs = limited ? TABS.filter(([k]) => !LIMITED_HIDDEN_TABS.has(k)) : TABS;
  const [params, setParams] = useSearchParams();
  const tab = shownTabs.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'overview';
  const { confirm } = useConsole();
  const act = useAction();
  const [menu, setMenu] = useState(false);
  const [fresh, setFresh] = useState(false);
  const menuRef = useDismiss(menu, setMenu);
  const { data, error, loading, reload } = useApi(`/console/companies/${id}`, { keep: false });
  const notesApi = useApi(`/console/companies/${id}/notes`);
  const notes = notesApi.data?.data || [];
  const d = data?.data;
  const c = d?.company;
  const banner = useMemo(() => (c ? bannerFor({ ...c, orders_month: d.usage.orders_month }) : null), [c, d]);

  const setTab = (k) => { const n = new URLSearchParams(params); if (k === 'overview') n.delete('tab'); else n.set('tab', k); setParams(n, { replace: true }); };
  const done = () => { reload(); refreshCounts?.(); };

  const addNote = async (body) => {
    const r = await act(() => api(`/console/companies/${id}/notes`, { method: 'POST', body: { body } }), 'Note saved');
    if (r) notesApi.reload();
    return !!r;
  };
  const delNote = async (noteId) => {
    if (!(await confirm({ title: 'Delete this note?', ok: 'Delete', danger: true }))) return;
    if (await act(() => api(`/console/companies/${id}/notes/${noteId}`, { method: 'DELETE' }), 'Note deleted')) notesApi.reload();
  };
  const addDays = async (days) => {
    if (!(await confirm({ title: `Add ${days} trial days for ${c.name}?`, body: 'Their trial goes on from its end, or from now if it already ended. Their dashboard opens again if it was locked by the trial.', ok: `Add ${days} days` }))) return;
    if (await act(() => extendTrial(c.id, days), `${days} trial days added`)) done();
  };
  const block = async (on) => {
    if (on && !(await confirm({ title: `Block ${c.name}?`, body: 'Nobody in this company can sign in until you unblock it. Their data stays as it is.', ok: 'Block', danger: true }))) return;
    if (await act(() => setBlocked(c.id, on), on ? 'Company blocked' : 'Company unblocked')) done();
  };
  const remind = async () => {
    if (!(await confirm({ title: `Email ${c.name} about the payment?`, body: 'They get an email with a link to update their card.', ok: 'Send' }))) return;
    await act(() => sendPaymentReminder(c.id), 'Reminder sent');
  };

  if (error && !d) {
    return (
      <>
        <PageHead title="Company" crumbs={[{ label: 'Companies', to: '/super-admin/companies' }, { label: 'Not found' }]} />
        <ErrorNote error={error} onRetry={error.status === 404 ? undefined : reload} />
      </>
    );
  }
  if (!d) {
    return (
      <>
        <Skeleton h={18} w={220} />
        <Card><LoadingRows rows={3} h={40} /></Card>
        <LoadingRows rows={4} h={90} />
      </>
    );
  }

  const st = limited && c.bucket === 'active' ? { label: 'Active', tone: 'info' } : COMPANY_STATUS[c.bucket] || COMPANY_STATUS.active;
  const phone = d.owner?.phone || c.phone;
  const wa = waLink(phone, `Hello ${d.owner?.full_name?.split(' ')[0] || ''}, this is Traseallo.`);
  const tel = telLink(phone);
  const canLogin = !limited && c.bucket !== 'unverified' && c.bucket !== 'blocked';

  return (
    <>
      <nav className="sx-crumbs" aria-label="Breadcrumb"><Link to="/super-admin/companies">Companies</Link><span aria-hidden="true">›</span><span>{c.name}</span></nav>
      <Card>
        <div className="sx-co-head">
          <span className="sx-co-logo">{c.logo_url ? <img src={c.logo_url} alt="" /> : initials(c.name)}</span>
          <div className="sx-co-id">
            <div><h1>{c.name}</h1><Chip tone={st.tone} dot>{st.label}</Chip>{(c.city || c.country) && <Chip>{place(c.city, c.country)}</Chip>}</div>
            <small>
              {[d.owner ? `${d.owner.full_name || d.owner.username} (owner)` : null, d.owner?.email || c.email, phone, `Signed up ${dayOf(c.created_at, { year: true })}`].filter(Boolean).join(' · ')}
            </small>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {wa && <IconBtn icon={MessageCircle} label="WhatsApp the owner" href={wa} />}
            {tel && <IconBtn icon={Phone} label="Call the owner" href={tel} />}
            {['trial', 'trial_ended'].includes(c.bucket) && <Btn icon={Clock} onClick={() => addDays(3)}>Add 3 trial days</Btn>}
            {canLogin && <Btn variant="primary" icon={LogIn} onClick={() => act(() => loginAs(c.id, c.name))}>Log in as company</Btn>}
            <div style={{ position: 'relative' }} ref={menuRef}>
              <IconBtn icon={Ellipsis} label="More actions" onClick={() => setMenu((v) => !v)} aria-expanded={menu} />
              {menu && (
                <div className="sx-menu" role="menu" style={{ right: 0, top: 40 }}>
                  {['trial', 'trial_ended'].includes(c.bucket) && <button type="button" role="menuitem" onClick={() => { setMenu(false); addDays(7); }}><Clock size={16} /> Add 7 trial days</button>}
                  {!limited && c.bucket === 'payment_issue' && <button type="button" role="menuitem" onClick={() => { setMenu(false); remind(); }}><Mail size={16} /> Email a payment reminder</button>}
                  {!limited && <button type="button" role="menuitem" onClick={() => { setMenu(false); setTab('billing'); }}><CreditCard size={16} /> Change plan</button>}
                  {!limited && <hr />}
                  {!limited && <button type="button" role="menuitem" className="is-danger" onClick={() => { setMenu(false); setFresh(true); }}><RotateCcw size={16} /> Start fresh…</button>}
                  {c.bucket === 'blocked'
                    ? <button type="button" role="menuitem" onClick={() => { setMenu(false); block(false); }}><Check size={16} /> Unblock</button>
                    : <button type="button" role="menuitem" className="is-danger" onClick={() => { setMenu(false); block(true); }}><Ban size={16} /> Block</button>}
                </div>
              )}
            </div>
          </div>
        </div>
        {banner && (
          <div className={`sx-banner sx-tone-${banner.tone}`}>
            <banner.icon size={18} aria-hidden="true" />
            <div><b>{banner.title}</b><small>{banner.sub}</small></div>
            {c.bucket === 'trial' && wa && <Btn size="sm" icon={MessageCircle} href={wa}>WhatsApp</Btn>}
            {!limited && c.bucket === 'payment_issue' && <Btn size="sm" onClick={remind}>Email a reminder</Btn>}
            {c.bucket === 'trial_ended' && <Btn size="sm" onClick={() => addDays(3)}>Add 3 trial days</Btn>}
            {c.bucket === 'blocked' && <Btn size="sm" onClick={() => block(false)}>Unblock</Btn>}
          </div>
        )}
        <Tabs items={shownTabs.map(([key, label]) => ({ key, label, count: key === 'notes' ? notes.length || undefined : key === 'team' ? d.team.length : undefined }))}
          value={tab} onChange={setTab} label="Company sections" />
      </Card>

      {tab === 'overview' && <Overview d={d} notes={notes} onNote={addNote} limited={limited} />}
      {tab === 'orders' && !limited && <OrdersList companyId={c.id} embedded />}
      {tab === 'team' && limited && <TeamList team={d.team} />}
      {LEGACY_TAB[tab] && !(limited && tab === 'team') && <div className="sx-legacy"><SuperAdminTenantDetail key={`${c.id}-${tab}`} tenantId={c.id} embeddedTab={LEGACY_TAB[tab]} /></div>}
      {tab === 'labels' && <div className="sx-legacy"><SuperAdminBarcodes tenantId={c.id} tenantName={c.name} /></div>}
      {tab === 'activity' && (
        <Card title="Activity" sub="The latest things done in this company and by the platform team" flush>
          {d.activity.length === 0 ? <Empty title="Nothing yet" /> : (
            <div className="sx-table-wrap">
              <table className="sx-table">
                <thead><tr><th>When</th><th>What</th><th>Who</th></tr></thead>
                <tbody>
                  {d.activity.map((a) => (
                    <tr key={a.id}>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 13 }}>{when(a.at)}</td>
                      <td>{actionText(a.what)}</td>
                      <td style={{ fontSize: 13 }}>{a.by}{a.platform ? <Chip tone="brand"> Platform team</Chip> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      {tab === 'notes' && (
        <Card title="Notes" sub="Only the platform team sees these">
          <NoteBox onSave={addNote} />
          {notesApi.loading && !notesApi.data ? <LoadingRows rows={2} /> : notes.length === 0 ? <Empty icon={StickyNote} title="No notes yet" sub="Write what you agreed on a call, so the next person knows." /> : (
            <div className="sx-list">
              {notes.map((nt) => (
                <div className="sx-row" key={nt.id} style={{ alignItems: 'flex-start' }}>
                  <div className="sx-row-t"><b style={{ fontWeight: 400, whiteSpace: 'pre-wrap' }}>{nt.body}</b><small>{nt.admin_name} · {when(nt.created_at)}</small></div>
                  {(!limited || Number(nt.admin_id) === Number(user?.id)) && <IconBtn icon={Trash2} label="Delete note" onClick={() => delNote(nt.id)} />}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
      {fresh && !limited && <StartFreshDialog company={c} onClose={() => setFresh(false)} onDone={done} />}
      {loading && <span className="sx-c-muted" style={{ fontSize: 12 }} aria-live="polite">Updating…</span>}
      {error && d && <ErrorNote error={error} onRetry={reload} />}
    </>
  );
}
