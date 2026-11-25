/**
 * Inbox (Figma "SA5 · Inbox" 380:1166): support tickets, website messages and driver applications in
 * one list, with a reading pane beside it (below it under 1180px). The tab and the open item live in the address
 * (?tab=support, ?item=website-12), so the bell and Home link straight to a message.
 * Website messages are finished here (Mark as done, Archive, Reopen); tickets and driver
 * applications open on their own pages. Opening a new website message marks it read.
 * Data: GET /api/super-admin/console/inbox?tab=, PATCH /api/super-admin/console/inbox/:kind/:id.
 */
import { useEffect, useRef, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import {
  Inbox as InboxIcon, Check, Archive, RotateCcw, Mail, MessageCircle, UserPlus, User, Building2, ArrowLeft,
  MessagesSquare, Truck, SearchX,
} from 'lucide-react';
import {
  api, useApi, PageHead, Card, Tabs, Chip, Btn, Empty, ErrorNote, LoadingRows, Skeleton,
  when, timeOf, dayOf, initials, waLink, useAction,
} from './kit';
import './inbox.css';

const TABS = [
  ['open', 'Open'], ['support', 'Support'], ['website', 'Website'],
  ['drivers', 'Driver applications'], ['done', 'Done'],
];
const EMPTY = {
  open: ['Nothing waiting', 'New messages show up here.'],
  support: ['No open tickets', 'Tickets from companies show up here.'],
  website: ['No website messages', 'Messages from the contact form show up here.'],
  trial: ['No trial requests', 'New trial requests show up here.'],
  drivers: ['No driver applications', 'Drivers who apply show up here.'],
  done: ['Nothing done yet', 'Messages you finish show up here.'],
};
const SOURCE = {
  support: { label: 'Support', long: 'Support ticket', tone: 'info' },
  website: { label: 'Website', long: 'Website message', tone: 'accent' },
  trial: { label: 'Trial request', tone: 'warning' },
  driver: { label: 'Driver application', tone: 'neutral' },
};
const PRIORITY = { critical: ['Urgent', 'danger'], high: ['High priority', 'warning'], medium: ['Normal priority', 'neutral'], low: ['Low priority', 'neutral'] };
const STATUS = {
  in_progress: ['In progress', 'info'], waiting: ['Waiting on customer', 'warning'], resolved: ['Resolved', 'success'],
  closed: ['Closed', 'neutral'], replied: ['Done', 'success'], contacted: ['Done', 'success'], done: ['Done', 'success'],
  archived: ['Archived', 'neutral'], converted: ['Converted', 'success'], approved: ['Approved', 'success'],
  rejected: ['Rejected', 'neutral'], email_sent: ['Email sent', 'info'], expired: ['Expired', 'neutral'],
};
// Website messages and trial requests: what puts them in Done, what this page sets, and what it can undo
const CLOSED = ['replied', 'archived', 'contacted', 'converted', 'rejected', 'done'];
const FINISH = { website: 'replied', trial: 'contacted' };
const REOPEN = { website: 'read', trial: 'new' };
const REOPENABLE = ['replied', 'archived', 'contacted'];
// Facts under the message, shown only when the item has them
const FACTS = [['country', 'Country'], ['drivers', 'Drivers'], ['page', 'Page'], ['language', 'Language']];
const NARROW = '(max-width: 1180px)'; // console.css stacks .sx-inbox at the same width
const PANE_ID = 'sx-inbox-pane';
const rowId = (key) => `sx-inbox-${key}`;

function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}

/** "9:12 AM" today, "Yesterday", then "Nov 11" */
function listTime(d) {
  const x = new Date(d);
  if (!d || Number.isNaN(x.getTime())) return '';
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (x.toDateString() === new Date().toDateString()) return timeOf(x);
  return x.toDateString() === y.toDateString() ? 'Yesterday' : dayOf(x);
}

/** The contact form puts "Company: ..." and "Service: ..." lines before the message: Service becomes a fact */
function readBody(it) {
  let body = it.body || '';
  const facts = [];
  const head = it.kind === 'website' ? /^((?:(?:company|service):[^\n]*\n)+)\n/i.exec(body) : null;
  if (head) {
    body = body.slice(head[0].length);
    const service = /^service:(.*)$/im.exec(head[1])?.[1].trim();
    if (service) facts.push(['Service', service]);
  }
  FACTS.forEach(([key, label]) => { if (it[key]) facts.push([label, String(it[key])]); });
  return { body: body.trim(), facts };
}

function Pane({ it, narrow, busy, onBack, onStatus }) {
  const src = SOURCE[it.kind] || SOURCE.website;
  const { body, facts } = readBody(it);
  const pr = it.kind === 'support' ? PRIORITY[it.priority] : null;
  const st = STATUS[it.status];
  const lead = it.kind === 'website' || it.kind === 'trial';
  const closed = CLOSED.includes(it.status);
  const reply = /^re:/i.test(it.subject || '') ? it.subject : `Re: ${it.subject || ''}`;
  const mail = lead && it.email ? `mailto:${it.email}?subject=${encodeURIComponent(reply)}` : null;
  const wa = lead ? waLink(it.phone) : null;
  const make = new URLSearchParams(Object.entries({ name: it.org || it.from, contact: it.from, email: it.email, phone: it.phone }).filter(([, v]) => v));

  const left = [
    it.kind === 'support' && <Btn key="ticket" size="sm" variant="primary" icon={MessagesSquare} to={`/super-admin/tickets/${it.id}`}>Open ticket</Btn>,
    it.kind === 'driver' && <Btn key="drivers" size="sm" variant="primary" icon={Truck} to="/super-admin/driver-applications">Open driver applications</Btn>,
    mail && <Btn key="mail" size="sm" icon={Mail} href={mail}>Reply by email</Btn>,
    wa && <Btn key="wa" size="sm" icon={MessageCircle} href={wa}>WhatsApp</Btn>,
  ].filter(Boolean);
  const right = !lead ? [] : [
    !closed && <Btn key="done" size="sm" variant="ghost" icon={Check} disabled={busy} onClick={() => onStatus(it, FINISH[it.kind], 'Marked as done')}>Mark as done</Btn>,
    !closed && <Btn key="archive" size="sm" variant="ghost" icon={Archive} disabled={busy} onClick={() => onStatus(it, 'archived', 'Archived')}>Archive</Btn>,
    REOPENABLE.includes(it.status) && <Btn key="reopen" size="sm" variant="ghost" icon={RotateCcw} disabled={busy} onClick={() => onStatus(it, REOPEN[it.kind], 'Moved back to Open')}>Reopen</Btn>,
  ].filter(Boolean);

  return (
    <Card id={PANE_ID} className="sx-inbox-pane" aria-labelledby="sx-inbox-subject">
      {narrow && <Btn variant="ghost" size="sm" icon={ArrowLeft} className="sx-inbox-back" onClick={onBack}>Back to the list</Btn>}
      <div className="sx-inbox-head">
        <div className="sx-inbox-chips">
          <Chip tone={src.tone}>{src.long || src.label}</Chip>
          {it.unread && <Chip tone="danger" dot>New</Chip>}
          {pr && <Chip tone={pr[1]}>{pr[0]}</Chip>}
          {st && <Chip tone={st[1]}>{st[0]}</Chip>}
        </div>
        <h2 id="sx-inbox-subject">{it.subject}</h2>
      </div>

      <div className="sx-row sx-inbox-from">
        <span className="sx-avatar" aria-hidden="true">{initials(it.from)}</span>
        <div className="sx-row-t">
          <b>{it.org && it.org !== it.from ? `${it.from}, ${it.org}` : it.from}</b>
          <small>{[it.email, it.phone, when(it.at)].filter(Boolean).join(' · ')}</small>
        </div>
        {it.assigned && (
          <span className="sx-inbox-assigned">
            Assigned to{' '}
            <span className="sx-avatar" title={it.assigned} aria-hidden="true">{initials(it.assigned)}</span>
            <span className="sx-inbox-sr">{it.assigned}</span>
          </span>
        )}
      </div>

      {body && <div className="sx-pane-body">{body}</div>}
      {facts.length > 0 && (
        <div className="sx-facts">
          {facts.map(([label, value]) => <div key={label} className="sx-mini"><span>{label}</span><b>{value}</b></div>)}
        </div>
      )}

      {it.company ? (
        <div className="sx-note sx-inbox-hint">
          <Building2 size={18} strokeWidth={1.75} aria-hidden="true" />
          <b>{it.company.name ? `Company: ${it.company.name}` : 'A company on Traseallo'}</b>
          <Btn size="sm" to={`/super-admin/companies/${it.company.id}`}>Open company</Btn>
        </div>
      ) : lead && (
        <div className="sx-note sx-inbox-hint">
          <UserPlus size={18} strokeWidth={1.75} aria-hidden="true" />
          <b>No company yet for this email</b>
          <Btn size="sm" variant="primary" icon={User} to={`/super-admin/companies/new?${make}`}>Make it a company</Btn>
        </div>
      )}

      {left.length + right.length > 0 && (
        <div className="sx-inbox-actions">
          {left}
          {right.length > 0 && <span className="sx-inbox-right">{right}</span>}
        </div>
      )}
    </Card>
  );
}

export default function Inbox() {
  const { refreshCounts } = useOutletContext() || {};
  const act = useAction();
  const narrow = useNarrow();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'open';
  const itemKey = params.get('item') || '';
  const { data, error, loading, reload } = useApi(`/console/inbox?tab=${tab}`);
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState(() => new Set()); // website messages this page marked read
  const sent = useRef(new Set());

  // useApi keeps the last answer on screen while the next one loads: trust it only for the tab it was asked for
  const [answered, setAnswered] = useState({ data: null, tab: null });
  if (data && data !== answered.data) setAnswered({ data, tab });
  const ready = !!data && answered.tab === tab;

  const items = ready ? data.data || [] : [];
  const counts = data?.counts;
  const found = items.find((i) => i.key === itemKey) || null;
  const sel = found || (!narrow && !itemKey ? items[0] || null : null);
  const selKey = sel?.key;
  const missing = ready && !!itemKey && !found;
  const fresh = items.filter((i) => i.kind === 'website' && i.status === 'new' && !seen.has(i.key));
  // The open message keeps its dot until you move on
  const isUnread = (i) => i.unread && !(seen.has(i.key) && i.key !== selKey);

  const go = (patch, replace = true) => setParams((p) => {
    const n = new URLSearchParams(p);
    Object.entries(patch).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k)));
    return n;
  }, { replace });

  // The bell also links to messages that are done already: look for them in Done
  useEffect(() => {
    if (missing && tab === 'open') setParams((p) => { const n = new URLSearchParams(p); n.set('tab', 'done'); return n; }, { replace: true });
  }, [missing, tab, setParams]);

  // Opening a new website message marks it read, quietly
  useEffect(() => {
    if (!sel || sel.kind !== 'website' || sel.status !== 'new' || sent.current.has(sel.key)) return;
    sent.current.add(sel.key);
    setSeen((s) => new Set(s).add(sel.key));
    api(`/console/inbox/website/${sel.id}`, { method: 'PATCH', body: { status: 'read' } }).then(() => refreshCounts?.()).catch(() => {});
  }, [sel, refreshCounts]);

  // Phones: bring the reading pane into view. Wide screens: keep the open row visible in the list.
  useEffect(() => {
    if (!ready) return;
    if (narrow) { if (itemKey) document.getElementById(PANE_ID)?.scrollIntoView({ block: 'start' }); }
    else if (selKey) document.getElementById(rowId(selKey))?.scrollIntoView({ block: 'nearest' });
  }, [ready, narrow, itemKey, selKey]);

  const setStatus = async (it, status, okText) => {
    setBusy(true);
    const ok = await act(() => api(`/console/inbox/${it.kind}/${it.id}`, { method: 'PATCH', body: { status } }), okText);
    setBusy(false);
    if (!ok) return;
    if ((tab === 'done') !== CLOSED.includes(status)) { // it leaves this list: open the next one
      const i = items.findIndex((x) => x.key === it.key);
      const next = items[i + 1] || items[i - 1];
      go({ item: next?.key });
    }
    reload();
    refreshCounts?.();
  };

  const markAll = async () => {
    const list = fresh;
    setBusy(true);
    const ok = await act(
      () => Promise.all(list.map((i) => api(`/console/inbox/website/${i.id}`, { method: 'PATCH', body: { status: 'read' } }))),
      list.length === 1 ? 'Marked 1 message as read' : `Marked ${list.length} messages as read`,
    );
    setBusy(false);
    if (ok) {
      list.forEach((i) => sent.current.add(i.key));
      setSeen((s) => { const n = new Set(s); list.forEach((i) => n.add(i.key)); return n; });
    }
    reload();
    refreshCounts?.();
  };

  // Focus goes back to the row before the pane (and this button) goes away
  const back = () => {
    document.getElementById(rowId(selKey))?.focus();
    go({ item: null });
  };

  // Up and down arrows move between messages, Enter opens one
  const onListKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...e.currentTarget.querySelectorAll('.sx-msg')];
    const at = rows.indexOf(document.activeElement);
    const next = at < 0 ? null : rows[at + (e.key === 'ArrowDown' ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  const tabItems = TABS.map(([key, label]) => ({ key, label, count: key !== 'done' && counts ? counts[key] || 0 : undefined }));

  return (
    <>
      <PageHead title="Inbox" sub="Support tickets, website messages and driver applications in one list">
        {fresh.length > 0 && <Btn icon={Check} onClick={markAll} disabled={busy}>Mark all as read</Btn>}
      </PageHead>

      <Tabs items={tabItems} value={tab} onChange={(k) => go({ tab: k === 'open' ? null : k, item: null })} label="Inbox sections" />

      {error && <ErrorNote error={error} onRetry={reload} />}

      {(ready || !error) && (
        <div className="sx-inbox">
          <Card flush className="sx-inbox-list" aria-label="Messages" aria-busy={loading} onKeyDown={onListKey}>
            {!ready ? (
              <div className="sx-inbox-skel"><LoadingRows rows={6} h={64} /></div>
            ) : items.length === 0 ? (
              <Empty icon={InboxIcon} title={EMPTY[tab][0]} sub={EMPTY[tab][1]} />
            ) : items.map((it) => {
              const src = SOURCE[it.kind] || SOURCE.website;
              const on = it.key === selKey;
              const unread = isUnread(it);
              return (
                <button key={it.key} id={rowId(it.key)} type="button" aria-current={on ? 'true' : undefined}
                  className={`sx-msg${unread ? ' is-unread' : ''}${on ? ' is-selected' : ''}`} onClick={() => go({ item: it.key }, !!itemKey)}>
                  <span className="sx-msg-dot" aria-hidden="true" />
                  {unread && <span className="sx-inbox-sr">Unread</span>}
                  <div className="sx-msg-t">
                    <div>
                      <b className="sx-ellipsis">{it.from}</b>
                      <time dateTime={it.at || undefined} title={when(it.at)}>{listTime(it.at)}</time>
                    </div>
                    <p className="sx-ellipsis">{it.subject}</p>
                    <div>
                      <Chip tone={src.tone}>{src.label}</Chip>
                      {it.org && <small className="sx-ellipsis">{it.org}</small>}
                    </div>
                  </div>
                </button>
              );
            })}
          </Card>

          {!ready ? (
            (!narrow || !!itemKey) && (
              <Card className="sx-inbox-pane" aria-hidden="true">
                <Skeleton h={24} w={180} />
                <Skeleton h={26} w="70%" />
                <LoadingRows rows={3} h={18} />
              </Card>
            )
          ) : sel ? (
            <Pane it={sel} narrow={narrow} busy={busy} onBack={back} onStatus={setStatus} />
          ) : missing && (
            <Card id={PANE_ID} className="sx-inbox-pane">
              <Empty icon={SearchX} title="This message is not in this list" sub="It may be in another tab.">
                <Btn size="sm" onClick={() => go({ item: null })}>Back to the list</Btn>
              </Empty>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
