/**
 * /connect: the Allow screen for Claude and other AI apps (Traseallo MCP, docs/mcp-2026-11-27). The owner picked option A
 * "Handshake card" (Nov 27 2026) on Figma RMbN page "Simplify · AI apps": desktop 904:15, phone 904:119.
 *
 * mcp.traseallo.com/oauth/authorize sends the person here with ?r=<request>. Signed out, they sign in first (the request
 * waits in this tab, lib/mcpConnect.js). Then: who is asking (the app and where it sends you back), which account, what it
 * may do (see: always; create and cancel; assign, staff only; each a switch), the money and privacy line, Cancel or Allow.
 * Allow and Cancel both send the browser back to the app (with a code, or access_denied).
 * Look (owner, Nov 27 2026, with a mockup and two backgrounds): the route picture behind the card (a tall one on phones), a
 * white rounded card, each permission on its own tinted row, an orange Allow with a tick and a plain Cancel.
 */
import { useCallback, useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Search, Plus, Truck, ShieldCheck, MapPin, Sparkles, Clock, Ban, Power, RotateCcw, Loader2, Pencil } from 'lucide-react';
import { AuthContext } from '../context/AuthContext';
import ClaudeMark from '../components/ai/ClaudeMark';
import LanguageSwitcher from '../components/LanguageSwitcher';
import { mcpConnect, stashConnect, pendingConnect, clearConnect, isClaudeApp } from '../lib/mcpConnect';
import './ConnectAi.css';

const initialsOf = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();

function Toggle({ on, onChange, label }) {
  return <button type="button" className={`aic-switch${on ? ' is-on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

function Hands({ app }) {
  return (
    <div className="aic-hands" aria-hidden="true">
      <span className="aic-tile is-app">{isClaudeApp(app) ? <ClaudeMark size={32} /> : <Sparkles size={28} />}</span>
      <i className="aic-dash" />
      <span className="aic-linked"><Check size={14} strokeWidth={3} /></span>
      <i className="aic-dash" />
      <span className="aic-tile is-tr"><MapPin size={34} strokeWidth={2.2} /></span>
    </div>
  );
}

export default function ConnectAi() {
  const { t } = useTranslation();
  const { user, logout } = useContext(AuthContext);
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const r = sp.get('r') || pendingConnect()?.r || '';
  const [state, setState] = useState({ step: 'loading' });
  const [write, setWrite] = useState(true);
  const [assign, setAssign] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!/^[0-9a-f]{32}$/.test(r)) { clearConnect(); setState({ step: 'problem', code: 'REQUEST_GONE' }); return; }
    // Kept in the tab only while it loads: a session that ended (401) sends the person to sign in, and they come back here
    stashConnect(r);
    setState({ step: 'loading' });
    const res = await mcpConnect.request(r).catch(() => null);
    if (res?.success) { clearConnect(); setState({ step: 'ready', data: res.data }); return; }
    const code = res?.code || 'FAILED';
    if (code !== 'FAILED') clearConnect();
    setState({ step: 'problem', code, admin: !!res?.admin });
  }, [r]);
  useEffect(() => { load(); }, [load]);

  const leave = (url, kind) => {
    clearConnect();
    let host = '';
    try { host = new URL(url).host; } catch { /* ignore */ }
    setState((s) => ({ ...s, step: 'leaving', kind, host }));
    window.setTimeout(() => window.location.assign(url), 700);
  };
  const decide = async (allow) => {
    if (busy) return;
    setBusy(true);
    const res = await mcpConnect.decide(r, allow ? { allow: true, write, assign } : { allow: false }).catch(() => null);
    setBusy(false);
    if (res?.success && res.data?.redirect) return leave(res.data.redirect, allow ? 'allowed' : 'cancelled');
    clearConnect();
    setState({ step: 'problem', code: res?.code || 'FAILED', admin: !!res?.admin });
  };
  const switchAccount = async () => {
    stashConnect(r);
    await logout();
    navigate('/login', { replace: true });
  };
  const turnOn = async () => {
    setBusy(true);
    const res = await mcpConnect.setEnabled(true).catch(() => null);
    setBusy(false);
    if (res?.success) load();
  };

  const d = state.data;
  const app = d?.app?.name || t('aiConnect.your_app', 'Your AI app');
  const host = d?.app?.return_host || '';
  const shop = d?.account?.kind === 'shipper';
  const role = shop ? t('aiConnect.role_shop', 'Shop')
    : d?.account?.role === 'admin' ? t('aiConnect.role_admin', 'Admin') : t('aiConnect.role_dispatcher', 'Dispatcher');

  return (
    <div className="aic-page">
      {/* The language pill, as on the sign in page: it also sets the page direction (Arabic and Urdu right to left) */}
      <div className="aic-lang"><LanguageSwitcher /></div>
      <img className="aic-logo" src="/assets/images/logos/logo-full-color@3x.png" alt="Traseallo" />
      <main className="aic-card" aria-live="polite">
        {state.step === 'loading' && (
          <div className="aic-loading" aria-busy="true"><i /><i /><i className="short" /><i /><i /></div>
        )}

        {state.step === 'problem' && (
          <div className="aic-problem">
            <span className={`aic-problem-icon ${['AI_APPS_OFF', 'SHOPS_OFF'].includes(state.code) ? 'is-amber' : 'is-rose'}`} aria-hidden="true">
              {state.code === 'REQUEST_GONE' ? <Clock size={26} /> : ['AI_APPS_OFF', 'SHOPS_OFF'].includes(state.code) ? <Power size={26} /> : state.code === 'FAILED' ? <RotateCcw size={26} /> : <Ban size={26} />}
            </span>
            <h1>{t(`aiConnect.problem.${state.code}.title`, t('aiConnect.problem.FAILED.title', 'Something went wrong'))}</h1>
            <p>{state.code === 'AI_APPS_OFF' && !state.admin
              ? t('aiConnect.problem.AI_APPS_OFF.ask_admin', 'AI apps are switched off for your company. Ask an admin to switch them on in Integrations › AI apps.')
              : t(`aiConnect.problem.${state.code}.text`, t('aiConnect.problem.FAILED.text', 'Try again in a minute.'))}</p>
            <div className="aic-buttons">
              {state.code === 'AI_APPS_OFF' && state.admin && (
                <button type="button" className="aic-btn primary" onClick={turnOn} disabled={busy}>{t('aiConnect.turn_on', 'Switch AI apps on')}</button>
              )}
              {state.code === 'FAILED' && <button type="button" className="aic-btn primary" onClick={load}>{t('aiConnect.try_again', 'Try again')}</button>}
              {['ROLE_CANNOT_CONNECT', 'SHIPPER_OFF', 'SHOPS_OFF', 'IMPERSONATING'].includes(state.code) && user && (
                <button type="button" className="aic-btn ghost" onClick={switchAccount}>{t('aiConnect.switch_account', 'Sign in with another account')}</button>
              )}
            </div>
          </div>
        )}

        {state.step === 'ready' && d && (
          <>
            <Hands app={app} />
            <h1 className="aic-title">{t('aiConnect.title', { app, defaultValue: '{{app}} wants to connect to your Traseallo' })}</h1>
            <p className="aic-sub">{t('aiConnect.sub', { app, defaultValue: 'Then you can ask {{app}} about your orders, in your own words.' })}</p>

            <div className="aic-account">
              <span className="aic-avatar" aria-hidden="true">{initialsOf(d.account.name)}</span>
              <span className="aic-who">
                <b dir="auto">{d.account.name}</b>
                <small dir="auto">{d.account.company ? `${d.account.company} · ${role}` : role}</small>
              </span>
              <button type="button" className="aic-link" onClick={switchAccount}>{t('aiConnect.switch', 'Switch')}<Pencil size={15} aria-hidden="true" /></button>
            </div>

            <div className="aic-label">{t('aiConnect.able', { app, defaultValue: '{{app}} will be able to' })}</div>
            <ul className="aic-perms">
              <li className="is-on">
                <span className="aic-ptile is-sky" aria-hidden="true"><Search size={20} /></span>
                <span className="aic-ptext">
                  <b>{shop ? t('aiConnect.perm_see_shop', 'See your orders and where they are') : t('aiConnect.perm_see', 'See orders, drivers and today’s numbers')}</b>
                  <small>{t('aiConnect.always_on', 'Always on')}</small>
                </span>
                <span className="aic-check" role="img" aria-label={t('aiConnect.always_on', 'Always on')}><Check size={18} strokeWidth={3} /></span>
              </li>
              {d.can_write && (
                <li>
                  <span className="aic-ptile is-green" aria-hidden="true"><Plus size={20} /></span>
                  <span className="aic-ptext">
                    <b>{t('aiConnect.perm_write', 'Create and cancel orders')}</b>
                    <small>{t('aiConnect.asks_first', { app, defaultValue: '{{app}} asks you first, every time' })}</small>
                  </span>
                  <Toggle on={write} onChange={setWrite} label={t('aiConnect.perm_write', 'Create and cancel orders')} />
                </li>
              )}
              {d.can_assign && (
                <li>
                  <span className="aic-ptile is-violet" aria-hidden="true"><Truck size={20} /></span>
                  <span className="aic-ptext">
                    <b>{t('aiConnect.perm_assign', 'Assign orders to drivers')}</b>
                    <small>{t('aiConnect.role_allows', 'Only what your role allows')}</small>
                  </span>
                  <Toggle on={assign} onChange={setAssign} label={t('aiConnect.perm_assign', 'Assign orders to drivers')} />
                </li>
              )}
            </ul>

            <div className="aic-safe"><ShieldCheck size={18} aria-hidden="true" />
              <span>{t('aiConnect.safe', 'Money stays read only. Customer names, phones and addresses are never sent.')}</span>
            </div>

            <div className="aic-buttons">
              <button type="button" className="aic-btn ghost" onClick={() => decide(false)} disabled={busy}>{t('aiConnect.cancel', 'Cancel')}</button>
              <button type="button" className="aic-btn primary" onClick={() => decide(true)} disabled={busy}>
                {busy ? <Loader2 size={18} className="aic-spin" aria-hidden="true" /> : <Check size={18} strokeWidth={2.6} aria-hidden="true" />}{t('aiConnect.allow', 'Allow')}
              </button>
            </div>
            <p className="aic-foot">{shop
              ? t('aiConnect.foot_shop', { host, defaultValue: 'You’ll go back to {{host}}. You can remove it any time in your AI app’s settings.' })
              : t('aiConnect.foot', { host, defaultValue: 'You’ll go back to {{host}}. Disconnect any time in Integrations › AI apps.' })}</p>
          </>
        )}

        {state.step === 'leaving' && (
          <div className="aic-problem">
            <span className={`aic-problem-icon ${state.kind === 'allowed' ? 'is-green' : 'is-slate'}`} aria-hidden="true">
              {state.kind === 'allowed' ? <Check size={26} strokeWidth={3} /> : <RotateCcw size={26} />}
            </span>
            <h1>{state.kind === 'allowed' ? t('aiConnect.done', 'Connected') : t('aiConnect.cancelled', 'Not connected')}</h1>
            <p>{t('aiConnect.going_back', { host: state.host, defaultValue: 'Taking you back to {{host}}…' })}</p>
          </div>
        )}
      </main>
    </div>
  );
}
