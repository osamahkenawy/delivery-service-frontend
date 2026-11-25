/**
 * System (Figma "SA6 · System · Health" 381:1370; docs/super-admin-2026-11). Is everything running, are we backed
 * up, and who changed what. Health: GET /api/super-admin/console/system (services, the nightly backups, sign in
 * safety) and the second sign in step for the signed in admin (SA-D9: POST /console/security/two-step/send, then
 * /confirm with the 6 digit code from the email). Backups, Audit log, Settings and Platform team show the older
 * pages inside the new frame. The tab is kept in ?tab=.
 * Super admins (Nov 23 2026): every super admin, and the limited ones who see only the companies given to them.
 */
import { useEffect, useId, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { Cpu, Database, DatabaseBackup, HardDrive, Plug, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import SuperAdminBackups from '../SuperAdminBackups';
import SuperAdminAuditLog from '../SuperAdminAuditLog';
import SuperAdminSettings from '../SuperAdminSettings';
import SuperAdminUsers from '../SuperAdminUsers';
import SuperAdmins from './SuperAdmins';
import {
  api, useApi, useConsole, PageHead, Card, Tabs, Chip, Btn, Tile, Empty, ErrorNote, LoadingRows, Skeleton,
  n0, when, ago,
} from './kit';
import './billing-system.css';

const TABS = [
  { key: 'health', label: 'Health' },
  { key: 'backups', label: 'Backups' },
  { key: 'audit', label: 'Audit log' },
  { key: 'settings', label: 'Settings' },
  { key: 'admins', label: 'Super admins' },
  { key: 'team', label: 'Platform team' },
];
const LEGACY = { backups: SuperAdminBackups, audit: SuperAdminAuditLog, settings: SuperAdminSettings, team: SuperAdminUsers };

const SAFETY_SUB = 'The super admin can open any company, so this account needs the most care';
const BACKUPS_SUB = 'Full database copy every night at 01:30 UTC';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Nov 13, 01:30 UTC": backups run on a UTC schedule, so their times are shown in UTC */
function utcStamp(d) {
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '';
  const hh = String(x.getUTCHours()).padStart(2, '0');
  const mm = String(x.getUTCMinutes()).padStart(2, '0');
  const year = x.getUTCFullYear() !== new Date().getUTCFullYear() ? ` ${x.getUTCFullYear()}` : '';
  return `${MON[x.getUTCMonth()]} ${x.getUTCDate()}${year}, ${hh}:${mm} UTC`;
}

/** when() inside a sentence: "today, 9:14 AM" */
const whenInline = (d) => when(d).replace(/^(Today|Yesterday|Tomorrow)/, (w) => w.toLowerCase());

/** "12 min", "5 h", "21 days" */
function duration(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  const days = Math.floor(s / 86400);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** "Osamah, Usama and 2 more" */
function joinNames(names, max = 3) {
  const list = names.filter(Boolean);
  return list.length <= max ? list.join(', ') : `${list.slice(0, max).join(', ')} and ${list.length - max} more`;
}

/** The five service cards: { key, icon, title, chip: [label, tone], lines } */
function services(d) {
  const up = Number(d.api?.uptime_s) || 0;
  const apiCard = {
    key: 'api', icon: Plug, title: 'API',
    chip: d.api?.ok === false ? ['Not answering', 'danger'] : ['Running', 'success'],
    lines: [`Up ${duration(up)}`, `Started ${whenInline(new Date(Date.now() - up * 1000))}`],
  };

  const database = {
    key: 'database', icon: Database, title: 'Database',
    chip: d.database?.ok ? ['Healthy', 'success'] : ['Not answering', 'danger'],
    lines: d.database?.ok ? [`Answered in ${n0(d.database.ping_ms)} ms`] : ['The API could not reach it'],
  };

  const b = d.backup || {};
  let backup;
  if (!d.backup_dir_found) {
    backup = { chip: ['Unknown', 'neutral'], lines: ['No backup folder found on this server'] };
  } else if (!b.at) {
    backup = { chip: ['Missing', 'danger'], lines: ['No backup files in the folder yet'] };
  } else {
    backup = {
      chip: b.ok ? ['On time', 'success'] : ['Late', 'danger'],
      lines: [utcStamp(b.at), `${n0(b.size_mb)} MB · ${ago(b.at)}`],
    };
  }

  // 85% is where the Home system strip turns red too
  const disk = d.disk;
  const pct = disk && disk.used_pct != null ? Number(disk.used_pct) : null;
  const diskCard = pct == null
    ? { chip: ['Unknown', 'neutral'], lines: ['Not available on this server'] }
    : {
      chip: pct >= 85 ? ['Almost full', 'danger'] : pct >= 75 ? ['Filling up', 'warning'] : ['Healthy', 'success'],
      lines: [`${n0(pct)}% used`, `${n0(disk.free_gb)} GB free`],
    };

  return [
    apiCard,
    database,
    { key: 'backup', icon: DatabaseBackup, title: 'Backups', ...backup },
    { key: 'disk', icon: HardDrive, title: 'Disk', ...diskCard },
    {
      key: 'server', icon: Cpu, title: 'Server', chip: ['Running', 'success'],
      lines: [d.node ? `Node ${d.node}` : 'Node version not known', `${n0(d.memory_mb)} MB memory in use`],
    },
  ];
}

function Service({ icon, title, chip, lines }) {
  return (
    <li className="sx-card sxs-svc">
      <div className="sxs-svc-head"><Tile icon={icon} size={16} /><h2>{title}</h2></div>
      <Chip tone={chip[1]} dot>{chip[0]}</Chip>
      <div className="sxs-svc-lines">
        {lines.map((line) => <span key={line}>{line}</span>)}
      </div>
    </li>
  );
}

function BackupsCard({ d }) {
  const list = Array.isArray(d.backups) ? d.backups : [];
  return (
    <Card title="Backups" sub={BACKUPS_SUB}>
      {!d.backup_dir_found ? (
        <Empty icon={DatabaseBackup} title="No backup folder found on this server" />
      ) : list.length === 0 ? (
        <Empty icon={DatabaseBackup} title="No backups in the folder yet" />
      ) : (
        <div className="sx-list">
          {list.map((b) => (
            <div className="sx-row" key={b.name || String(b.at)}>
              <Tile icon={Database} size={16} />
              <div className="sx-row-t">
                <b>{utcStamp(b.at)}</b>
                <small>{n0(b.size_mb)} MB · {ago(b.at)}</small>
              </div>
              <Chip tone="success" dot>Done</Chip>
            </div>
          ))}
        </div>
      )}
      <p className="sxs-foot">For safety, full database copies are not offered for download here.</p>
    </Card>
  );
}

/** Turn the second sign in step on or off: a code goes to the admin's own email first */
function TwoStep({ me, onChanged }) {
  const { toast } = useConsole();
  const inputId = useId();
  const serverOn = !!me.two_step;
  const [override, setOverride] = useState(null); // the new state until the reload shows it
  const [flow, setFlow] = useState(null); // { on, hint } while a code is waiting
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(null); // 'send' | 'confirm'
  const [err, setErr] = useState('');
  useEffect(() => { setOverride(null); }, [serverOn]);
  const isOn = override ?? serverOn;

  const send = async (wantOn) => {
    setBusy('send');
    setErr('');
    try {
      const r = await api('/console/security/two-step/send', { method: 'POST', body: { on: wantOn } });
      setFlow({ on: wantOn, hint: r?.email_hint || '' });
      setCode('');
      toast(r?.email_hint ? `Code sent to ${r.email_hint}` : 'Code sent to your email');
    } catch (e) {
      // 429: a code went out less than a minute ago and still works, so let them type it
      if (e.status === 429) setFlow((f) => f || { on: wantOn, hint: '' });
      toast(e.message || 'The code was not sent. Try again.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const confirmCode = async (e) => {
    e.preventDefault();
    if (!flow || code.length !== 6 || busy) return;
    setBusy('confirm');
    setErr('');
    try {
      await api('/console/security/two-step/confirm', { method: 'POST', body: { on: flow.on, code } });
      toast(flow.on ? 'Second step is on' : 'Second step is off');
      setOverride(flow.on);
      setFlow(null);
      setCode('');
      onChanged();
    } catch (e2) {
      setErr(e2.message || 'That code did not work.');
    } finally {
      setBusy(null);
    }
  };

  const cancel = () => { setFlow(null); setCode(''); setErr(''); };

  return (
    <>
      <div className={`sx-banner sxs-step sx-tone-${isOn ? 'success' : 'warning'}`}>
        {isOn ? <ShieldCheck size={20} strokeWidth={1.75} aria-hidden="true" /> : <ShieldAlert size={20} strokeWidth={1.75} aria-hidden="true" />}
        <div>
          <b>{isOn ? 'Second step is on' : 'Second step is off'}</b>
          <small>After your password, a 6 digit code goes to your email.</small>
        </div>
        {!flow && (
          <Btn size="sm" onClick={() => send(!isOn)} disabled={!!busy}>
            {busy === 'send' ? 'Sending…' : isOn ? 'Turn off' : 'Turn on'}
          </Btn>
        )}
      </div>
      {flow && (
        <form className="sxs-code" onSubmit={confirmCode} noValidate>
          <label className="sxs-code-label" htmlFor={inputId}>
            {flow.on ? 'To turn it on' : 'To turn it off'}, type the code sent to {flow.hint || 'your email'}
          </label>
          <div className="sxs-code-row">
            <input id={inputId} value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6 digit code"
              aria-invalid={err ? true : undefined} aria-describedby={err ? `${inputId}-err` : undefined} autoFocus
              onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); if (err) setErr(''); }} />
            <Btn type="submit" size="sm" variant="navy" disabled={!!busy || code.length !== 6}>
              {busy === 'confirm' ? 'Checking…' : 'Confirm'}
            </Btn>
          </div>
          {err && <p className="sxs-code-err" id={`${inputId}-err`} role="alert">{err}</p>}
          <div className="sxs-code-links">
            <button type="button" onClick={() => send(flow.on)} disabled={!!busy}>Send a new code</button>
            <button type="button" onClick={cancel} disabled={busy === 'confirm'}>Cancel</button>
          </div>
        </form>
      )}
    </>
  );
}

function SafetyCard({ safety, userId, onChanged }) {
  const s = safety || {};
  const admins = Array.isArray(s.admins) ? s.admins : [];
  const me = userId != null ? admins.find((a) => String(a.id) === String(userId)) : null;
  const last = s.last_login;
  const asCount = Number(s.impersonations_week) || 0;
  const failed = Number(s.failed_logins_week) || 0;
  return (
    <Card title="Sign in safety" sub={SAFETY_SUB}>
      {me && <TwoStep me={me} onChanged={onChanged} />}
      <div className="sx-list">
        <div className="sx-kv">
          <span>Super admins</span>
          <b>{admins.length ? `${n0(admins.length)} · ${joinNames(admins.map((a) => a.name))}` : 'None'}</b>
        </div>
        <div className="sx-kv">
          <span>Last sign in</span>
          <b>
            {last?.created_at ? when(last.created_at) : 'Not recorded yet'}
            {last?.created_at && (last.admin_name || last.ip_address) && (
              <small className="sxs-sub">{[last.admin_name, last.ip_address].filter(Boolean).join(' · ')}</small>
            )}
          </b>
        </div>
        <div className="sx-kv">
          <span>“Log in as” this week</span>
          <b>
            {asCount ? (
              <>{n0(asCount)} {asCount === 1 ? 'time' : 'times'}, <Link className="sxs-link" to="?tab=audit">all in the audit log</Link></>
            ) : 'None'}
          </b>
        </div>
        <div className="sx-kv">
          <span>Failed sign ins</span>
          <b className={failed ? 'sx-c-warning' : 'sx-c-success'}>{n0(failed)} in the last 7 days</b>
        </div>
      </div>
    </Card>
  );
}

function HealthSkeleton() {
  return (
    <div className="sxb-stack" aria-busy="true">
      <div className="sxs-svcs">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={150} style={{ borderRadius: 12 }} />)}</div>
      <div className="sx-grid-2">
        <Card title="Backups" sub={BACKUPS_SUB}><LoadingRows rows={5} h={40} /></Card>
        <Card title="Sign in safety" sub={SAFETY_SUB}><LoadingRows rows={4} h={36} /></Card>
      </div>
    </div>
  );
}

function Health({ state, userId }) {
  const { data: res, error, loading, reload } = state;
  const d = res?.data;
  if (!d) return error ? <ErrorNote error={error} onRetry={reload} /> : <HealthSkeleton />;
  return (
    <div className={`sxb-stack${loading ? ' is-loading' : ''}`} aria-busy={loading || undefined}>
      {error && <ErrorNote error={error} onRetry={reload} />}
      <ul className="sxs-svcs" aria-label="Services">
        {services(d).map(({ key, ...s }) => <Service key={key} {...s} />)}
      </ul>
      <div className="sx-grid-2">
        <BackupsCard d={d} />
        <SafetyCard safety={d.safety} userId={userId} onChanged={reload} />
      </div>
    </div>
  );
}

export default function SystemPage() {
  const [params, setParams] = useSearchParams();
  const { user } = useOutletContext() || {};
  const asked = params.get('tab');
  const tab = TABS.some((t) => t.key === asked) ? asked : 'health';
  const health = useApi(tab === 'health' ? '/console/system' : null);
  const Legacy = LEGACY[tab];

  const pick = (key) => setParams(key === 'health' ? {} : { tab: key }, { replace: true });

  return (
    <>
      <PageHead title="System" sub="Is everything running, are we backed up, and who changed what">
        {tab === 'health' && (
          <Btn icon={RefreshCw} onClick={health.reload} disabled={health.loading}>{health.loading ? 'Checking…' : 'Check again'}</Btn>
        )}
      </PageHead>
      <Tabs items={TABS} value={tab} onChange={pick} label="System sections" />
      {tab === 'admins' ? (
        <div role="tabpanel" aria-label="Super admins"><SuperAdmins /></div>
      ) : Legacy ? (
        <div className="sx-legacy" role="tabpanel" aria-label={TABS.find((t) => t.key === tab).label}>
          <Legacy />
        </div>
      ) : (
        <Health state={health} userId={user?.id} />
      )}
    </>
  );
}
