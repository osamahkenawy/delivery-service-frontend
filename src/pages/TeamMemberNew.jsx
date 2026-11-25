/**
 * TeamMemberNew: Settings › Team and roles › Add a team member (/settings/team/new). Team decisions T1 to T5,
 * Nov 10 2026; Figma "Simplify · Team" A1 313:31, A2 315:280, A3 316:593; docs/simplify-2026-11/TEAM.md.
 *
 * One page instead of the popup:
 *  1. Who is joining: name, work email, phone (the company's country code first), username (made from the email).
 *  2. What they do: role cards with one plain line each. "New role" opens a role right here (name, start from a copy,
 *     the sidebar pages it opens); it is saved with the person (POST /settings/roles, then the person).
 *  3. Which warehouses (only when the company has warehouses; admins always see all, D14).
 *  4. How they sign in: a strong password made for them, and whether to email the sign in details (T5).
 * The right panel shows what the person will see: their real menu (navConfig.shellNavFor), hidden items locked, and
 * what they can and can't do in plain words. Since T4 the server holds a role's pages too (lib/role-areas.js).
 * Done: the sign in details to copy, whether the email went out, add another person.
 *
 * Edit (/settings/team/:id, Velora Nov 18 2026): the same page filled with the person (GET /settings/users), saved with
 * PUT /settings/users/:id. The username stays (they sign in with it); the password changes only when one is typed; the
 * account owner's role and your own can't change (the server refuses both). No sign in email: share a new password yourself.
 */
import { useState, useEffect, useMemo, useContext, useCallback } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, Xmark, Lock, Eye, EyeClosed, Copy, Refresh, NavArrowLeft, Plus, InfoCircle, WarningTriangle } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import Toast, { useToast } from '../components/Toast';
import PhoneInput, { getPhoneCodeForCountry } from '../components/PhoneInput';
import PasswordStrength from '../components/PasswordStrength';
import { checkPassword, passwordError } from '../lib/validation';
import usePlanUsage from '../hooks/usePlanUsage';
import { routeLabel } from '../components/shell/navConfig';
import RolePages, { listText } from '../components/team/RolePages';
import { AREAS, hasArea, cleanModules, parseModules, menuFor, abilities, isAdminRole, slugFor, areaCount } from '../components/team/roleAreas';
import { joinIntl, splitIntl } from '../components/orders/orderSheet';
import './TeamMemberNew.css';

const PW_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
function makePassword(len = 14) {
  for (;;) {
    const a = new Uint32Array(len);
    crypto.getRandomValues(a);
    const p = Array.from(a, n => PW_CHARS[n % PW_CHARS.length]).join('');
    if (/[A-Z]/.test(p) && /[a-z]/.test(p) && /[0-9]/.test(p)) return p;
  }
}
const userFromEmail = (email) => String(email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9._-]+/g, '').slice(0, 40);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const initialsOf = (name = '') => name.trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase();
const TEAM_URL = '/settings?tab=users';
// Dispatcher first (most people), then Admin, then the company's own roles by name
const rank = (r) => (r.slug === 'dispatcher' ? 0 : r.slug === 'admin' ? 1 : 2);

export default function TeamMemberNew() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const navigate = useNavigate();
  const { id: editId } = useParams();
  const editing = !!editId;
  const { tenant, user: me } = useContext(AuthContext) || {};
  const { toasts, showToast } = useToast();
  const { usage } = usePlanUsage();
  const homeCode = getPhoneCodeForCountry(tenant?.country);

  const blank = useCallback(() => ({
    full_name: '', email: '', phone_code: homeCode, phone: '', username: '', usernameTouched: false,
    password: makePassword(), send_email: true,
  }), [homeCode]);
  const [form, setForm] = useState(blank);
  const [showPw, setShowPw] = useState(false);
  const [roles, setRoles] = useState([]);
  const [choice, setChoice] = useState(null);            // a role id, or 'new'
  const [newRole, setNewRole] = useState({ name: '', description: '', modules: [], from: '' });
  const [madeRoleId, setMadeRoleId] = useState(null);    // the new role once saved (a retry doesn't save it twice)
  const [warehouses, setWarehouses] = useState([]);
  const [whSome, setWhSome] = useState(false);
  const [whIds, setWhIds] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [bad, setBad] = useState('');                    // the field the error is about
  const [done, setDone] = useState(null);
  const [member, setMember] = useState(null);             // Edit: the person as loaded
  const [missing, setMissing] = useState(false);          // Edit: no such person in this company

  const set = (patch) => setForm(f => ({ ...f, ...patch }));
  // Edit: the owner's role and your own are fixed (PUT /settings/users/:id refuses both)
  const roleLocked = editing && !!member && (Number(member.is_owner) === 1 || String(member.id) === String(me?.id));

  const loadRoles = useCallback(async () => {
    const res = await api.get('/settings/roles').catch(() => null);
    const list = (res?.success ? res.data : [])
      .filter(r => !['driver', 'client', 'superadmin', 'super_admin'].includes(r.slug) && (r.is_active === undefined || r.is_active === null || Number(r.is_active) !== 0))
      .map(r => ({ ...r, modules: parseModules(r.modules) }))
      .sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name)));
    setRoles(list);
    return list;
  }, []);

  useEffect(() => {
    (async () => {
      const [list, wh, people] = await Promise.all([
        loadRoles(), api.get('/dispatch/warehouses').catch(() => null),
        editing ? api.get('/settings/users').catch(() => null) : null,
      ]);
      const disp = list.find(r => r.slug === 'dispatcher') || list.find(r => r.slug !== 'admin') || list[0];
      setChoice(disp ? disp.id : 'new');
      setWarehouses((wh?.success ? wh.data?.warehouses || [] : []).filter(w => w.is_active === undefined || Number(w.is_active) !== 0));
      if (editing) {
        const u = (people?.success ? people.data : []).find(p => String(p.id) === String(editId));
        if (!u || ['driver', 'client', 'superadmin', 'super_admin'].includes(u.role)) setMissing(true);
        else {
          setMember(u);
          const ph = splitIntl(u.phone || '', homeCode);
          setForm({ full_name: u.full_name || '', email: u.email || '', phone_code: ph.code || homeCode, phone: ph.local || '',
            username: u.username || '', usernameTouched: true, password: '', send_email: false });
          const r = (u.role_id && list.find(x => x.id === u.role_id)) || list.find(x => x.slug === u.role);
          setChoice(r ? r.id : null);
          const ids = (u.warehouse_ids || []).map(Number);
          setWhSome(ids.length > 0); setWhIds(new Set(ids));
        }
      }
      setLoading(false);
    })();
  }, [loadRoles, editing, editId, homeCode]);

  const first = form.full_name.trim().split(/\s+/)[0] || '';
  const named = (key, fallback, fallbackNone, extra = {}) => (first
    ? t(key, { name: first, defaultValue: fallback, ...extra })
    : t(`${key}_none`, { defaultValue: fallbackNone, ...extra }));

  const roleName = useCallback((r) => {
    if (!r) return '';
    if (r === 'new' || r.slug === 'new') return newRole.name.trim() || t('team.role.new', 'New role');
    if (r.slug === 'admin') return t('team.role.admin', 'Admin');
    if (r.slug === 'dispatcher') return t('team.role.dispatcher', 'Dispatcher');
    return (lang?.startsWith('ar') && r.name_ar) || r.name;
  }, [lang, newRole.name, t]);
  const areaNames = (modules) => listText(AREAS.filter(a => hasArea(modules, a)).map(a => routeLabel(t, a.path)), lang);
  const roleDesc = (r) => {
    if (r.slug === 'admin') return t('team.role.admin_desc', 'Everything, including Settings, the team, plan and billing, and paying merchants.');
    if (r.slug === 'dispatcher') return t('team.role.dispatcher_desc', 'Runs the day: orders, drivers, merchants and driver cash. No company settings and no billing.');
    if (r.description) return r.description;
    const pages = areaNames(r.modules);
    return pages ? t('team.role.opens', { pages, defaultValue: 'Opens {{pages}}.' }) : t('team.role.opens_nothing', 'Opens no pages yet.');
  };
  const roleMeta = (r) => `${r.is_system ? t('team.role.ready_made', 'Ready made') : t('team.role.yours', 'Made by you')} · ${t('team.role.people', { count: Number(r.user_count) || 0, defaultValue: '{{count}} people' })}`;

  const selected = useMemo(() => {
    if (choice === 'new') return { slug: 'new', modules: newRole.modules };
    return roles.find(r => r.id === choice) || null;
  }, [choice, roles, newRole.modules]);
  const adminChosen = isAdminRole(selected);
  const showWarehouses = warehouses.length > 0;
  const whText = adminChosen || !whSome || !whIds.size
    ? t('team.wh_all', 'All warehouses')
    : t('team.wh_count', { count: whIds.size, defaultValue: '{{count}} warehouses' });

  const onEmail = (email) => setForm(f => ({ ...f, email, username: f.usernameTouched ? f.username : userFromEmail(email) }));
  const pickRole = (id) => { if (roleLocked) return; setChoice(id); if (bad === 'role') { setBad(''); setError(''); } };
  const startFrom = (id) => {
    const src = roles.find(r => r.id === id);
    setNewRole(n => ({ ...n, from: id || '', modules: src ? cleanModules(src.modules) : [] }));
  };
  const toggleWh = (id) => setWhIds(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const fail = (field, msg) => { setBad(field); setError(msg); document.getElementById(`tmn-${field}`)?.focus(); return false; };
  function check() {
    if (!form.full_name.trim()) return fail('name', t('team.err.name', 'Type the person’s full name.'));
    if (!EMAIL_RE.test(form.email.trim())) return fail('email', t('team.err.email', 'Type a work email we can send to.'));
    if (!editing && !form.username.trim()) return fail('username', t('team.err.username', 'Choose a username.'));
    // Edit: an empty password keeps the current one
    if ((!editing || form.password) && checkPassword(form.password)) return fail('password', passwordError(form.password, t));
    if (!selected) return fail('role', t('team.err.role', 'Pick a role.'));
    if (choice === 'new' && !madeRoleId) {
      if (!newRole.name.trim()) return fail('rolename', t('team.err.role_name', 'Give the new role a name.'));
      if (!areaCount(newRole.modules)) return fail('role', t('team.err.role_pages', 'Switch on at least one page for the new role.'));
    }
    if (showWarehouses && !adminChosen && whSome && !whIds.size) return fail('wh', t('team.err.wh', 'Pick at least one warehouse, or All warehouses.'));
    return true;
  }

  async function submit(e) {
    e?.preventDefault();
    if (saving) return;
    setError(''); setBad('');
    if (!check()) return;
    setSaving(true);
    try {
      let role = selected;
      if (choice === 'new') {
        let id = madeRoleId;
        if (!id) {
          const body = { name: newRole.name.trim(), description: newRole.description.trim() || null, modules: cleanModules(newRole.modules) };
          let res = await api.post('/settings/roles', { ...body, slug: slugFor(body.name, roles.map(r => r.slug)) });
          if (!res?.success && /slug|exists/i.test(res?.message || '')) res = await api.post('/settings/roles', { ...body, slug: slugFor('', []) });
          if (!res?.success) { fail('rolename', res?.message || t('team.err.role_save', 'The new role couldn’t be saved. Try again.')); return; }
          id = res.data.id;
          setMadeRoleId(id);
        }
        role = { id, slug: 'custom', modules: cleanModules(newRole.modules), name: newRole.name.trim() };
      }
      if (editing) {
        const body = {
          full_name: form.full_name.trim(), email: form.email.trim(),
          phone: form.phone.trim() ? joinIntl(form.phone_code, form.phone) : '',
          ...(form.password ? { password: form.password } : {}),
          ...(showWarehouses && !isAdminRole(role) ? { warehouse_ids: whSome ? [...whIds] : [] } : {}),
          ...(roleLocked ? {} : role.slug === 'admin' || role.slug === 'dispatcher' ? { role: role.slug } : { role_id: role.id }),
        };
        const res = await api.put(`/settings/users/${member.id}`, body);
        if (!res?.success) {
          if (res?.code === 'EMAIL_TAKEN') { fail('email', t('team.err.email_taken', 'That email is already used by another login.')); return; }
          if (res?.code === 'WAREHOUSE_NOT_FOUND') { fail('wh', res.message); return; }
          setError(res?.message || t('team.err.edit_save', 'The changes couldn’t be saved. Try again.'));
          return;
        }
        if (choice === 'new') loadRoles();
        showToast(t('team.saved', 'Changes saved'), 'success');
        setTimeout(() => navigate(TEAM_URL), 700);
        return;
      }
      const payload = {
        full_name: form.full_name.trim(), email: form.email.trim(), username: form.username.trim(),
        phone: form.phone.trim() ? joinIntl(form.phone_code, form.phone) : '', password: form.password,
        send_email: form.send_email,
        warehouse_ids: showWarehouses && !isAdminRole(role) && whSome ? [...whIds] : [],
        ...(role.slug === 'admin' || role.slug === 'dispatcher' ? { role: role.slug } : { role_id: role.id }),
      };
      const res = await api.post('/settings/users', payload);
      if (!res?.success) {
        if (res?.upgrade_required) { setBad('seats'); setError(t('team.err.limit', { used: res.current_usage, max: res.limit, defaultValue: 'Your plan has {{max}} users and all are taken ({{used}}). Upgrade the plan or deactivate someone first.' })); return; }
        if (res?.code === 'WAREHOUSE_NOT_FOUND') { fail('wh', res.message); return; }
        if (/username|email/i.test(res?.message || '')) { fail('username', t('team.err.taken', 'That username or email is already in use. Choose another one.')); return; }
        setError(res?.message || t('team.err.save', 'The person couldn’t be added. Try again.'));
        return;
      }
      window.dispatchEvent(new Event('plan-usage-changed'));
      if (choice === 'new') loadRoles();
      setDone({
        name: form.full_name.trim(), username: form.username.trim(), password: form.password, email: form.email.trim(),
        emailSent: !!res.email_sent, emailSkipped: !!res.email_skipped,
        role: { ...role, name: roleName(role.slug === 'custom' ? 'new' : role) }, whText,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  }

  const again = () => {
    setForm(blank()); setDone(null); setMadeRoleId(null); setNewRole({ name: '', description: '', modules: [], from: '' });
    setWhSome(false); setWhIds(new Set()); setShowPw(false); setError(''); setBad('');
    const disp = roles.find(r => r.slug === 'dispatcher'); setChoice(disp ? disp.id : 'new');
    window.scrollTo({ top: 0 });
  };

  if (loading) return <div className="tmn"><div className="tmn-loading">{t('team.loading', 'Loading…')}</div></div>;
  if (editing && missing) {
    return (
      <div className="tmn">
        <Link to={TEAM_URL} className="tmn-back"><NavArrowLeft width={16} height={16} aria-hidden="true" /> {t('team.back', 'Settings › Team and roles')}</Link>
        <div className="tmn-loading" role="alert">{t('team.not_found', 'This person isn’t on your team.')}</div>
      </div>
    );
  }

  const stepWh = showWarehouses ? 3 : null;
  const stepSign = showWarehouses ? 4 : 3;
  const used = Number(usage?.active_users) || 0, max = Number(usage?.users_limit) || 0;

  return (
    <div className="tmn">
      <Toast toasts={toasts} />
      <Link to={TEAM_URL} className="tmn-back"><NavArrowLeft width={16} height={16} aria-hidden="true" /> {t('team.back', 'Settings › Team and roles')}</Link>
      <header className="tmn-head">
        <h1>{done ? t('team.done_title', { name: done.name.split(/\s+/)[0], defaultValue: '{{name}} is on the team' })
          : editing ? t('team.edit_title', { name: member?.full_name || member?.username || '', defaultValue: 'Edit {{name}}' })
          : t('team.title', 'Add a team member')}</h1>
        <p>{done ? t('team.done_sub', 'Share the sign in details yourself if the email doesn’t arrive.')
          : editing ? t('team.edit_sub', 'Change their details, role, warehouses or password. Nothing else changes.')
          : t('team.sub', 'Who they are, what they can see and how they sign in, all on one page.')}</p>
      </header>

      {done ? (
        <div className="tmn-grid">
          <Done done={done} t={t} showToast={showToast} onAgain={again} onBack={() => navigate(TEAM_URL)} />
          <Preview t={t} lang={lang} role={done.role} roleLabel={done.role.name} whText={done.whText} name={done.name}
            title={t('team.preview_done', { name: done.name.split(/\s+/)[0], defaultValue: 'What {{name}} sees' })} sub={t('team.preview_done_sub', 'The menu after signing in, and what this role can do.')} />
        </div>
      ) : (
        <>
          <div className="tmn-grid">
            <form id="tmn-form" className="tmn-form" onSubmit={submit} noValidate>
              <section className="tmn-card">
                <StepHead n={1} title={t('team.who_title', 'Who is joining')} sub={t('team.who_sub', 'Their name and how to reach them.')} />
                <div className="tmn-fields">
                  <Field id="tmn-name" label={t('team.f.name', 'Full name')} bad={bad === 'name'}>
                    <input id="tmn-name" value={form.full_name} onChange={e => set({ full_name: e.target.value })} autoComplete="off" placeholder={t('team.f.name_ph', 'First and last name')} />
                  </Field>
                  <Field id="tmn-email" label={t('team.f.email', 'Work email')} bad={bad === 'email'}>
                    <input id="tmn-email" type="email" value={form.email} onChange={e => onEmail(e.target.value)} autoComplete="off" dir="ltr" placeholder="name@company.com" />
                  </Field>
                  <Field label={t('team.f.phone', 'Phone (optional)')} hint={t('team.f.phone_hint', 'For calls from Dispatch')}>
                    <PhoneInput value={form.phone} onChange={v => set({ phone: v })} phoneCode={form.phone_code} onPhoneCodeChange={c => set({ phone_code: c })} />
                  </Field>
                  <Field id="tmn-username" label={t('team.f.username', 'Username')} bad={bad === 'username'}
                    hint={editing ? t('team.f.username_fixed', 'They sign in with this or their email. It doesn’t change.')
                      : named('team.f.username_hint', 'Made from the email. {{name}} signs in with this.', 'Made from the email. They sign in with this.')}>
                    <input id="tmn-username" value={form.username} dir="ltr" autoComplete="off" readOnly={editing} aria-readonly={editing || undefined}
                      onChange={e => { if (!editing) set({ username: e.target.value.replace(/\s+/g, ''), usernameTouched: true }); }} />
                  </Field>
                </div>
              </section>

              <section className={`tmn-card${bad === 'role' || bad === 'rolename' ? ' is-bad' : ''}`}>
                <StepHead n={2} title={named('team.role_title', 'What {{name}} does', 'What they do')}
                  sub={named('team.role_sub', 'Pick a role. The panel shows exactly what {{name}} will see.', 'Pick a role. The panel shows exactly what they will see.')} />
                {roleLocked && (
                  <p className="tmn-note" role="note">
                    <Lock width={14} height={14} aria-hidden="true" /> {Number(member?.is_owner) === 1
                      ? t('team.role_locked_owner', 'The account owner’s role can’t change.')
                      : t('team.role_locked_self', 'You can’t change your own role.')}
                  </p>
                )}
                <div className="tmn-roles" role="radiogroup" aria-label={t('team.role_title_none', 'What they do')}>
                  {roles.filter(r => !roleLocked || r.id === choice).map(r => (
                    <RoleCard key={r.id} on={choice === r.id} onPick={() => pickRole(r.id)} title={roleName(r)} desc={roleDesc(r)} meta={roleMeta(r)} />
                  ))}
                  {!roleLocked && <RoleCard isNew on={choice === 'new'} onPick={() => pickRole('new')}
                    title={choice === 'new' && newRole.name.trim() ? newRole.name.trim() : t('team.role.new', 'New role')}
                    desc={choice === 'new' ? t('team.role.new_on', 'Pick the pages below. The role is saved with this person, ready for the next one.') : t('team.role.new_desc', 'None of these fit? Pick the pages yourself, right here.')}
                    meta={madeRoleId ? t('team.role.new_saved', 'Saved') : t('team.role.new_meta', 'Saved for the next person too')} />}
                </div>
                {choice === 'new' && (
                  <div className="tmn-builder">
                    <div className="tmn-fields">
                      <Field id="tmn-rolename" label={t('team.f.role_name', 'Role name')} bad={bad === 'rolename'}>
                        <input id="tmn-rolename" value={newRole.name} disabled={!!madeRoleId} placeholder={t('team.f.role_name_ph', 'For example: Customer service')}
                          onChange={e => setNewRole(n => ({ ...n, name: e.target.value }))} />
                      </Field>
                      <Field label={t('team.f.role_desc', 'What it is for (optional)')}>
                        <input value={newRole.description} disabled={!!madeRoleId} onChange={e => setNewRole(n => ({ ...n, description: e.target.value }))} />
                      </Field>
                    </div>
                    <div className="tmn-from">
                      <span>{t('team.start_from', 'Start from')}</span>
                      <button type="button" className={`tmn-pill${!newRole.from ? ' is-on' : ''}`} disabled={!!madeRoleId} onClick={() => startFrom('')}>{t('team.start_nothing', 'Nothing')}</button>
                      {roles.filter(r => r.slug !== 'admin').map(r => (
                        <button key={r.id} type="button" className={`tmn-pill${newRole.from === r.id ? ' is-on' : ''}`} disabled={!!madeRoleId} onClick={() => startFrom(r.id)}>
                          {t('team.start_copy', { role: roleName(r), defaultValue: 'A copy of {{role}}' })}
                        </button>
                      ))}
                    </div>
                    <div className="tmn-label">{t('team.can_open', 'What this role can open')}</div>
                    <RolePages modules={newRole.modules} disabled={!!madeRoleId} onChange={m => { setNewRole(n => ({ ...n, modules: m })); if (bad === 'role') { setBad(''); setError(''); } }} />
                    <div className="tmn-builder-foot">
                      <span>{madeRoleId ? t('team.role.saved_note', 'The role is saved. Change it later in Team and roles.') : named('team.role.save_note', 'The role is saved when you add {{name}}, and shows with the other roles next time.', 'The role is saved when you add this person, and shows with the other roles next time.')}</span>
                      {!madeRoleId && (
                        <button type="button" className="tmn-btn ghost small" onClick={() => { const d = roles.find(r => r.slug === 'dispatcher'); pickRole(d ? d.id : roles[0]?.id); }}>
                          {t('team.role.cancel_new', 'Don’t make a new role')}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>

              {showWarehouses && (
                <section className={`tmn-card${bad === 'wh' ? ' is-bad' : ''}`}>
                  <StepHead n={stepWh} title={t('team.wh_title', 'Which warehouses')}
                    sub={adminChosen ? t('team.wh_admin', 'Admins see every warehouse.') : named('team.wh_sub', 'Dispatch shows {{name}} the orders of these warehouses, and orders that have no warehouse.', 'Dispatch shows them the orders of these warehouses, and orders that have no warehouse.')} />
                  {!adminChosen && (
                    <>
                      <div className="tmn-seg" role="radiogroup" aria-label={t('team.wh_title', 'Which warehouses')}>
                        <button type="button" role="radio" aria-checked={!whSome} className={!whSome ? 'is-on' : ''} onClick={() => setWhSome(false)}>{t('team.wh_all', 'All warehouses')}</button>
                        <button type="button" role="radio" aria-checked={whSome} className={whSome ? 'is-on' : ''} onClick={() => setWhSome(true)}>{t('team.wh_some', 'Only some')}</button>
                      </div>
                      {whSome && (
                        <div className="tmn-chips" id="tmn-wh" tabIndex={-1}>
                          {warehouses.map(w => {
                            const on = whIds.has(w.id);
                            return (
                              <button key={w.id} type="button" aria-pressed={on} className={`tmn-chip${on ? ' is-on' : ''}`} onClick={() => toggleWh(w.id)}>
                                {on && <Check width={14} height={14} aria-hidden="true" />} {w.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <p className="tmn-note">{t('team.wh_note', 'Never another warehouse’s orders. Pick All warehouses to show everything.')}</p>
                    </>
                  )}
                </section>
              )}

              <section className="tmn-card">
                <StepHead n={stepSign} title={named('team.sign_title', 'How {{name}} signs in', 'How they sign in')}
                  sub={t('team.sign_sub', 'A username and a password. Nothing to install: the dashboard opens in a browser.')} />
                <Field id="tmn-password" label={t('team.f.password', 'Password')} bad={bad === 'password'}>
                  <div className="tmn-pw">
                    <input id="tmn-password" type={showPw ? 'text' : 'password'} value={form.password} dir="ltr" autoComplete="new-password"
                      placeholder={editing ? t('team.pw_keep_ph', 'Empty keeps the current password') : undefined}
                      onChange={e => set({ password: e.target.value })} />
                    <button type="button" className="tmn-btn" onClick={() => setShowPw(s => !s)}>
                      {showPw ? <EyeClosed width={16} height={16} aria-hidden="true" /> : <Eye width={16} height={16} aria-hidden="true" />}
                      {showPw ? t('team.hide', 'Hide') : t('team.show', 'Show')}
                    </button>
                    <button type="button" className="tmn-btn" onClick={() => { set({ password: makePassword() }); setShowPw(true); }}>
                      <Refresh width={16} height={16} aria-hidden="true" /> {t('team.new_password', 'Make a new one')}
                    </button>
                  </div>
                </Field>
                {(!editing || form.password) && <PasswordStrength password={form.password} />}
                <p className="tmn-note">{editing
                  ? t('team.pw_keep_note', 'Only to change it: type one or make a new one, then share it with them yourself.')
                  : t('team.pw_note', 'We made a strong one. Type your own if you prefer.')}</p>
                {!editing && <label className="tmn-toggle">
                  <span className="tmn-toggle-text">
                    <b>{named('team.email_toggle', 'Email {{name}} the sign in details', 'Email the sign in details')}</b>
                    <small>{form.email.trim() ? t('team.email_to', { email: form.email.trim(), defaultValue: 'To {{email}}, with the sign in link. You can also copy them on the next screen.' }) : t('team.email_to_none', 'To their work email, with the sign in link. You can also copy them on the next screen.')}</small>
                  </span>
                  <button type="button" role="switch" aria-checked={form.send_email} className={`tm-switch${form.send_email ? ' is-on' : ''}`} onClick={() => set({ send_email: !form.send_email })}><span aria-hidden="true" /></button>
                </label>}
              </section>
            </form>

            <Preview t={t} lang={lang} role={selected} roleLabel={roleName(choice === 'new' ? 'new' : selected)} whText={whText} name={form.full_name.trim()}
              title={named('team.preview_title', 'What {{name}} will see', 'What they will see')} sub={t('team.preview_sub', 'Changes as you pick the role and warehouses.')} />
          </div>

          <div className="tmn-foot">
            <div className="tmn-foot-text">
              {error ? (
                <span className="tmn-error" role="alert"><WarningTriangle width={16} height={16} aria-hidden="true" /> {error}{bad === 'seats' && <> <Link to="/settings?tab=subscription">{t('team.see_plans', 'See plans')}</Link></>}</span>
              ) : !editing && max > 0 ? (
                <>
                  <b>{t('team.seats', { used, max, defaultValue: '{{used}} of {{max}} users on your plan, drivers included' })}</b>
                  <small>{used >= max ? t('team.seats_full', 'All users are taken. Upgrade the plan or deactivate someone first.') : named('team.seats_next', '{{name}} will be number {{n}}.', 'This person will be number {{n}}.', { n: used + 1 })}</small>
                </>
              ) : null}
            </div>
            <Link to={TEAM_URL} className="tmn-btn">{t('common.cancel', 'Cancel')}</Link>
            <button type="submit" form="tmn-form" className="tmn-btn primary" disabled={saving}>
              {editing ? (saving ? t('team.saving_edit', 'Saving…') : t('team.save', 'Save changes'))
                : saving ? t('team.saving', 'Adding…') : choice === 'new' && !madeRoleId
                ? named('team.add_with_role', 'Save the role and add {{name}}', 'Save the role and add this person')
                : named('team.add', 'Add {{name}} to the team', 'Add to the team')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function StepHead({ n, title, sub }) {
  return (
    <div className="tmn-step">
      {n ? <span className="tmn-step-n" aria-hidden="true">{n}</span> : null}
      <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
    </div>
  );
}

function Field({ id, label, hint, bad, children }) {
  return (
    <div className={`tmn-field${bad ? ' is-bad' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <small>{hint}</small>}
    </div>
  );
}

function RoleCard({ on, isNew, onPick, title, desc, meta }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} className={`tmn-role${on ? ' is-on' : ''}${isNew ? ' is-new' : ''}`}>
      <span className="tmn-role-top">
        <b>{title}</b>
        <span className="tmn-role-mark" aria-hidden="true">{on ? <Check width={14} height={14} /> : isNew ? <Plus width={16} height={16} /> : null}</span>
      </span>
      <span className="tmn-role-desc">{desc}</span>
      <span className="tmn-role-meta">{meta}</span>
    </button>
  );
}

/** What the person will see: their real menu, the Cashflow pages inside, can and can't */
function Preview({ t, lang, role, roleLabel, whText, name, title, sub }) {
  const menu = useMemo(() => menuFor(role || { modules: [] }), [role]);
  const ab = useMemo(() => abilities(role || { modules: [] }), [role]);
  const subLabel = (p) => (p === '/settings' ? t('team.company_settings', 'Company settings') : routeLabel(t, p));
  // Items only partly open (a dispatcher's Settings is just Warehouses): say which pages are inside
  const partly = menu.filter(i => i.visible && i.children?.length && i.routes.length < i.full);
  const CAN = {
    dispatch: 'See every order on the map, board and list, and assign drivers',
    drivers: 'Add and edit drivers',
    merchants: 'Add and edit shippers',
    cashflow: 'Take cash from drivers and see what each shipper is owed',
    reports: 'Open and download reports',
    admin_everything: 'Open every page, including company settings, areas, prices and messages',
    admin_pay: 'Pay shippers',
    admin_team: 'Add people, and see the plan and bills',
  };
  const CANT = {
    pay: 'Pay shippers: an admin records each payout',
    dispatch: 'Open Dispatch or change orders',
    drivers: 'Open Drivers or add drivers',
    merchants: 'Open Shippers or add shippers',
    cashflow: 'Open Finance',
    reports: 'Open Reports',
    settings: 'Change company settings, areas, prices or customer messages',
    team: 'Add people, or see the plan and bills',
  };
  return (
    <aside className="tmn-card tmn-preview" aria-live="polite">
      <div className="tmn-step"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div></div>
      <div className="tmn-person">
        <span className="tmn-avatar" aria-hidden="true">{initialsOf(name) || '?'}</span>
        <span>
          <b>{name || t('team.new_person', 'New team member')}</b>
          <small>{[roleLabel, whText].filter(Boolean).join(' · ')}</small>
        </span>
      </div>
      <div className="tmn-label">{t('team.menu_label', 'Their menu')}</div>
      <ul className="tmn-menu">
        {menu.map(item => {
          const Icon = item.Icon;
          return (
            <li key={item.path} className={item.visible ? '' : 'is-off'}>
              <Icon size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
              <span>{routeLabel(t, item.path)}</span>
              {item.visible
                ? <Check className="tmn-ok" width={16} height={16} aria-label={t('team.shown', 'Shown')} />
                : <em><Lock width={13} height={13} aria-hidden="true" /> {t('team.hidden', 'Hidden')}</em>}
            </li>
          );
        })}
      </ul>
      {partly.map(i => (
        <p key={i.path} className="tmn-note">{t('team.inside', { item: routeLabel(t, i.path), pages: listText(i.routes.map(subLabel), lang), defaultValue: 'Inside {{item}}: only {{pages}}.' })}</p>
      ))}
      <div className="tmn-label">{t('team.can_label', 'Can')}</div>
      <ul className="tmn-lines">
        {ab.can.length ? ab.can.map(k => <li key={k}><Check width={16} height={16} className="tmn-ok" aria-hidden="true" /> {t(`team.can.${k}`, CAN[k])}</li>)
          : <li className="is-off"><InfoCircle width={16} height={16} aria-hidden="true" /> {t('team.can.nothing', 'Only Support, until you switch on a page')}</li>}
      </ul>
      {ab.cant.length > 0 && (
        <>
          <div className="tmn-label">{t('team.cant_label', 'Can’t')}</div>
          <ul className="tmn-lines">
            {ab.cant.map(k => <li key={k} className="is-off"><Xmark width={16} height={16} aria-hidden="true" /> {t(`team.cant.${k}`, CANT[k])}</li>)}
          </ul>
        </>
      )}
      {ab.cashOnDispatch && <p className="tmn-note">{t('team.cash_on_dispatch', 'Dispatch still shows each order’s cash amount.')}</p>}
      <p className="tmn-info">{t('team.change_later', 'Change a role any time in Team and roles. Everyone with that role gets the change.')}</p>
    </aside>
  );
}

function Done({ done, t, showToast, onAgain, onBack }) {
  const [show, setShow] = useState(false);
  const loginUrl = `${window.location.origin}/login`;
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); showToast(t('common.copied', 'Copied')); }
    catch { showToast(t('team.copy_failed', 'Couldn’t copy. Select the text and copy it.'), 'error'); }
  };
  const all = [
    `${t('team.d.sign_in_at', 'Sign in at')}: ${loginUrl}`,
    `${t('team.f.username', 'Username')}: ${done.username}`,
    `${t('team.f.password', 'Password')}: ${done.password}`,
  ].join('\n');
  const rows = [
    ['url', t('team.d.sign_in_at', 'Sign in at'), loginUrl.replace(/^https?:\/\//, ''), loginUrl],
    ['user', t('team.f.username', 'Username'), done.username, done.username],
    ['pw', t('team.f.password', 'Password'), show ? done.password : '••••••••••••', done.password],
  ];
  const firstName = done.name.split(/\s+/)[0];
  return (
    <section className="tmn-card tmn-done">
      <div className="tmn-done-top">
        <span className="tmn-done-ok" aria-hidden="true"><Check width={26} height={26} /></span>
        <div>
          <h2>{t('team.d.title', { name: done.name, defaultValue: '{{name}} can sign in now' })}</h2>
          <p>{done.emailSkipped
            ? t('team.d.no_email', 'No email was sent. Share the details below yourself.')
            : done.emailSent ? t('team.d.emailed', { email: done.email, defaultValue: 'We emailed the sign in details to {{email}}.' })
              : t('team.d.email_failed', { email: done.email, defaultValue: 'The email to {{email}} didn’t go out. Share the details below yourself.' })}</p>
        </div>
        {done.emailSent && <span className="tmn-tag ok">{t('team.d.email_sent', 'Email sent')}</span>}
        {!done.emailSent && !done.emailSkipped && <span className="tmn-tag warn">{t('team.d.email_not_sent', 'Email not sent')}</span>}
      </div>
      <dl className="tmn-details">
        {rows.map(([k, label, shown, value]) => (
          <div key={k}>
            <dt>{label}</dt>
            <dd dir="ltr">{shown}</dd>
            {k === 'pw' && <button type="button" className="tmn-btn ghost small" onClick={() => setShow(s => !s)}>{show ? t('team.hide', 'Hide') : t('team.show', 'Show')}</button>}
            <button type="button" className="tmn-icon-btn" onClick={() => copy(value)} aria-label={t('team.d.copy_one', { what: label, defaultValue: 'Copy {{what}}' })} title={t('team.d.copy_one', { what: label, defaultValue: 'Copy {{what}}' })}>
              <Copy width={16} height={16} aria-hidden="true" />
            </button>
          </div>
        ))}
      </dl>
      <div className="tmn-actions">
        <button type="button" className="tmn-btn primary" onClick={() => copy(all)}><Copy width={16} height={16} aria-hidden="true" /> {t('team.d.copy_all', 'Copy all sign in details')}</button>
        <button type="button" className="tmn-btn" onClick={onAgain}>{t('team.d.another', 'Add another person')}</button>
        <button type="button" className="tmn-btn ghost" onClick={onBack}>{t('team.d.back', 'Back to Team and roles')}</button>
      </div>
      <p className="tmn-warn">{t('team.d.once', { name: firstName, defaultValue: 'The password shows only on this screen. If {{name}} loses it, set a new one from Team and roles.' })}</p>
    </section>
  );
}
