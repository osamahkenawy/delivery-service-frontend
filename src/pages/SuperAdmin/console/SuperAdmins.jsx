/**
 * System › Super admins (Nov 23 2026, owner: "create a superadmin user this superadmin user can see only the companies
 * that [the owner] will assign it to him"). Every super admin, and limited ones: added here with a password the owner
 * chooses (shown once, shared by the owner; nothing is emailed), the companies they see ticked, switched off, removed.
 * A limited login sees only its companies, never orders or billing, and cannot log in as a company.
 * Data: GET/POST /console/team, PUT /console/team/:id (/companies), DELETE /console/team/:id (routes/super-admin-team.js).
 */
import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, UserPlus, Building2, KeyRound, Power, Trash2, Search, Copy, Eye, EyeOff, Wand2 } from 'lucide-react';
import {
  api, useApi, useConsole, useAction, Card, Chip, Btn, IconBtn, Empty, ErrorNote, LoadingRows, ago, n0, place,
} from './kit';
import './super-admins.css';

const LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ';
const DIGITS = '23456789';
/** A strong password with letters and numbers, no look alike characters */
function makePassword(len = 14) {
  const all = LETTERS + DIGITS;
  const r = new Uint32Array(len);
  crypto.getRandomValues(r);
  const chars = Array.from(r, (x) => all[x % all.length]);
  chars[r[0] % len] = DIGITS[r[1] % DIGITS.length];
  if (!chars.some((ch) => LETTERS.includes(ch))) chars[(r[0] + 1) % len] = LETTERS[r[2] % LETTERS.length];
  return chars.join('');
}

function PasswordField({ value, onChange, label = 'Password' }) {
  const [show, setShow] = useState(false);
  const { toast } = useConsole();
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); toast('Password copied'); } catch { toast('Copy did not work: select it and copy', 'error'); }
  };
  return (
    <div className="sx-field">
      <span>{label}</span>
      <div className="sxa-pw">
        <input type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="new-password"
          placeholder="At least 8, with a letter and a number" aria-label={label} />
        <IconBtn icon={show ? EyeOff : Eye} label={show ? 'Hide the password' : 'Show the password'} onClick={() => setShow((v) => !v)} />
        <IconBtn icon={Copy} label="Copy the password" onClick={copy} disabled={!value} />
        <Btn size="sm" icon={Wand2} onClick={() => { onChange(makePassword()); setShow(true); }}>Make one</Btn>
      </div>
    </div>
  );
}

/** Tick the companies a limited login sees, with a search */
function CompanyPicker({ companies, chosen, setChosen }) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return k ? companies.filter((c) => [c.name, c.city, c.country].some((v) => String(v || '').toLowerCase().includes(k))) : companies;
  }, [companies, q]);
  const toggle = (id) => setChosen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div className="sxa-pick">
      <div className="sxa-pick-head">
        <b>Companies they see</b>
        <small aria-live="polite">{chosen.size === 0 ? 'None ticked yet' : `${n0(chosen.size)} ticked`}</small>
      </div>
      <label className="sx-input sxa-pick-search">
        <Search size={16} strokeWidth={1.75} aria-hidden="true" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies" aria-label="Search companies" />
      </label>
      <ul className="sxa-pick-list" aria-label="Companies">
        {list.length === 0 && <li className="sxa-pick-empty">No company matches “{q.trim()}”</li>}
        {list.map((c) => (
          <li key={c.id}>
            <label className={chosen.has(c.id) ? 'is-on' : ''}>
              <input type="checkbox" checked={chosen.has(c.id)} onChange={() => toggle(c.id)} />
              <span><b>{c.name}</b>{(c.city || c.country) && <small>{place(c.city, c.country)}</small>}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

const loginLink = () => `${window.location.origin}/super-admin/login`;

/** Escape closes a dialog (not while it is saving) */
function useEscape(close) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
}

function AddDialog({ companies, onClose, onDone }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [chosen, setChosen] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [made, setMade] = useState(null);
  const ready = name.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) && password.length >= 8 && chosen.size > 0;
  const save = async () => {
    if (!ready || busy) return;
    setBusy(true); setError('');
    try {
      await api('/console/team', { method: 'POST', body: { full_name: name.trim(), email: email.trim(), password, company_ids: [...chosen] } });
      setMade({ name: name.trim(), email: email.trim().toLowerCase(), companies: chosen.size, password });
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const close = () => { if (busy) return; if (made) onDone(); onClose(); };
  useEscape(close);
  const { toast } = useConsole();
  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(`Sign in page: ${loginLink()}\nEmail: ${made.email}\nPassword: ${made.password}`);
      toast('Copied');
    } catch { toast('Copy did not work: select the text and copy', 'error'); }
  };
  return (
    <div className="sx-dialog-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="sx-dialog sxa-dialog" role="dialog" aria-modal="true" aria-labelledby="sxa-add-title">
        {made ? (<>
          <h3 id="sxa-add-title"><ShieldCheck size={20} aria-hidden="true" /> {made.name} can sign in</h3>
          <p>They see {made.companies === 1 ? '1 company' : `${n0(made.companies)} companies`}: no orders, no billing, no Log in as company.</p>
          <div className="sxa-box">
            <b>Send them these yourself</b>
            <small>Sign in page: <code>{loginLink()}</code></small>
            <small>Email: <code>{made.email}</code></small>
            <small>Password: <code>{made.password}</code></small>
          </div>
          <p className="sxa-note">The password is not shown again, and nothing is emailed to them.</p>
          <div className="sx-dialog-actions">
            <Btn icon={Copy} onClick={copyAll}>Copy all three</Btn>
            <Btn variant="primary" onClick={close} autoFocus>Done</Btn>
          </div>
        </>) : (<>
          <h3 id="sxa-add-title"><UserPlus size={20} aria-hidden="true" /> Add a limited super admin</h3>
          <p>They see only the companies you tick. No orders, no billing, and no Log in as company.</p>
          <label className="sx-field">Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={255} autoComplete="off" /></label>
          <label className="sx-field">Email (they sign in with it)<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={100} autoComplete="off" /></label>
          <PasswordField value={password} onChange={setPassword} />
          <CompanyPicker companies={companies} chosen={chosen} setChosen={setChosen} />
          {error && <p className="sxa-error" role="alert">{error}</p>}
          <div className="sx-dialog-actions">
            <Btn onClick={close} disabled={busy}>Cancel</Btn>
            <Btn variant="primary" onClick={save} disabled={!ready || busy}>{busy ? 'Adding…' : 'Add'}</Btn>
          </div>
        </>)}
      </div>
    </div>
  );
}

function CompaniesDialog({ admin, companies, onClose, onDone }) {
  const [chosen, setChosen] = useState(() => new Set((admin.companies || []).map((c) => c.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEscape(() => { if (!busy) onClose(); });
  const save = async () => {
    setBusy(true); setError('');
    try {
      await api(`/console/team/${admin.id}/companies`, { method: 'PUT', body: { company_ids: [...chosen] } });
      onDone(); onClose();
    } catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <div className="sx-dialog-bg" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="sx-dialog sxa-dialog" role="dialog" aria-modal="true" aria-labelledby="sxa-co-title">
        <h3 id="sxa-co-title"><Building2 size={20} aria-hidden="true" /> Companies for {admin.full_name || admin.email}</h3>
        <p>A company you untick closes for them at once.</p>
        <CompanyPicker companies={companies} chosen={chosen} setChosen={setChosen} />
        {error && <p className="sxa-error" role="alert">{error}</p>}
        <div className="sx-dialog-actions">
          <Btn onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn variant="primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn>
        </div>
      </div>
    </div>
  );
}

function PasswordDialog({ admin, onClose }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { toast } = useConsole();
  useEscape(() => { if (!busy) onClose(); });
  const save = async () => {
    setBusy(true); setError('');
    try {
      await api(`/console/team/${admin.id}`, { method: 'PUT', body: { password } });
      toast('New password saved. Send it to them yourself.');
      onClose();
    } catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <div className="sx-dialog-bg" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="sx-dialog sxa-dialog" role="dialog" aria-modal="true" aria-labelledby="sxa-pw-title">
        <h3 id="sxa-pw-title"><KeyRound size={20} aria-hidden="true" /> New password for {admin.full_name || admin.email}</h3>
        <p>Their old password stops working. Nothing is emailed to them.</p>
        <PasswordField value={password} onChange={setPassword} label="New password" />
        {error && <p className="sxa-error" role="alert">{error}</p>}
        <div className="sx-dialog-actions">
          <Btn onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn variant="primary" onClick={save} disabled={busy || password.length < 8}>{busy ? 'Saving…' : 'Save'}</Btn>
        </div>
      </div>
    </div>
  );
}

export default function SuperAdmins() {
  const team = useApi('/console/team');
  const [want, setWant] = useState(false);
  const companies = useApi(want ? '/console/team/companies' : null);
  const { confirm } = useConsole();
  const act = useAction();
  const [dialog, setDialog] = useState(null); // { kind: 'add' | 'companies' | 'password', admin }
  const admins = team.data?.data || [];
  const allCompanies = companies.data?.data || [];
  const open = (kind, admin = null) => { setWant(true); setDialog({ kind, admin }); };

  const switchOn = async (a, on) => {
    if (!on && !(await confirm({ title: `Switch off ${a.full_name || a.email}?`, body: 'They are signed out at once and cannot sign in until you switch them on again.', ok: 'Switch off', danger: true }))) return;
    if (await act(() => api(`/console/team/${a.id}`, { method: 'PUT', body: { is_active: on } }), on ? 'Switched on' : 'Switched off')) team.reload();
  };
  const remove = async (a) => {
    if (!(await confirm({ title: `Remove ${a.full_name || a.email}?`, body: 'Their login goes for good. What they did stays in the audit log.', ok: 'Remove', danger: true }))) return;
    if (await act(() => api(`/console/team/${a.id}`, { method: 'DELETE' }), 'Removed')) team.reload();
  };

  return (
    <Card title="Super admins" sub="Who can open this console. A limited one sees only the companies you give them: no orders, no billing, no Log in as company."
      right={<Btn variant="primary" icon={UserPlus} onClick={() => open('add')}>Add a limited super admin</Btn>} className="sxa-card" flush>
      {team.error && <div style={{ padding: 16 }}><ErrorNote error={team.error} onRetry={team.reload} /></div>}
      {team.loading && !team.data ? <div style={{ padding: 16 }}><LoadingRows rows={3} /></div> : admins.length === 0 ? (
        <Empty icon={ShieldCheck} title="No super admins found" />
      ) : (
        <div className="sx-table-wrap">
          <table className="sx-table sxa-table">
            <thead><tr><th>Name</th><th>Sees</th><th>Last signed in</th><th>Status</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {admins.map((a) => (
                <tr key={a.id}>
                  <td>
                    <span className="sx-cell">
                      <b>{a.full_name || a.username}{a.id === team.data.me ? ' (you)' : ''}</b>
                      <small>{a.email}</small>
                    </span>
                  </td>
                  <td>
                    {a.limited ? (
                      <span className="sx-cell">
                        <b>{a.companies.length === 1 ? '1 company' : `${n0(a.companies.length)} companies`}</b>
                        <small className="sxa-names">{a.companies.map((c) => c.name).join(', ') || 'None yet'}</small>
                      </span>
                    ) : <Chip tone="brand">Every company</Chip>}
                  </td>
                  <td style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{a.last_login ? ago(a.last_login) : 'Never'}</td>
                  <td>{a.is_active ? <Chip tone="success" dot>On</Chip> : <Chip tone="neutral" dot>Switched off</Chip>}</td>
                  <td className="is-right">
                    {a.limited && (
                      <span className="sxa-acts">
                        <Btn size="sm" icon={Building2} onClick={() => open('companies', a)}>Companies</Btn>
                        <IconBtn icon={KeyRound} label={`New password for ${a.full_name || a.email}`} onClick={() => open('password', a)} />
                        <IconBtn icon={Power} label={a.is_active ? `Switch off ${a.full_name || a.email}` : `Switch on ${a.full_name || a.email}`} onClick={() => switchOn(a, !a.is_active)} />
                        <IconBtn icon={Trash2} label={`Remove ${a.full_name || a.email}`} onClick={() => remove(a)} />
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dialog && dialog.kind !== 'password' && companies.loading && !companies.data && (
        <div className="sx-dialog-bg"><div className="sx-dialog"><LoadingRows rows={4} /></div></div>
      )}
      {dialog && dialog.kind !== 'password' && companies.error && (
        <div className="sx-dialog-bg"><div className="sx-dialog"><ErrorNote error={companies.error} onRetry={companies.reload} /><div className="sx-dialog-actions"><Btn onClick={() => setDialog(null)}>Close</Btn></div></div></div>
      )}
      {dialog?.kind === 'add' && companies.data && <AddDialog companies={allCompanies} onClose={() => setDialog(null)} onDone={team.reload} />}
      {dialog?.kind === 'companies' && companies.data && <CompaniesDialog admin={dialog.admin} companies={allCompanies} onClose={() => setDialog(null)} onDone={team.reload} />}
      {dialog?.kind === 'password' && <PasswordDialog admin={dialog.admin} onClose={() => setDialog(null)} />}
    </Card>
  );
}
