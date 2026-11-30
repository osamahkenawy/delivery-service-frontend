/**
 * Integrations › AI apps (Traseallo MCP, docs/mcp-2026-11-27). The owner picked option B "Numbers, chart and actions"
 * (Nov 27 2026) on Figma RMbN page "Simplify · AI apps": desktop 907:401, phone 907:1220. Admins only (Integrations).
 *
 * The address to paste into Claude (copy, how to connect), the header cards (people connected, questions this week,
 * orders made by AI apps, the company switch), questions per day for 14 company days (look and act), the latest actions,
 * and everyone connected with Disconnect. Switching AI apps off disconnects everyone (asked first).
 * MCP2 shops (Nov 27 2026): a fifth card switches AI apps for shops on and off; off disconnects the shops only (asked first).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  ChevronRight, Copy, Check, Users, MessageCircle, Package, Power, Search, Plus, Truck, Ban, ListOrdered, Sparkles, HelpCircle, Store, Wallet, ExternalLink,
} from 'lucide-react';
import HeaderCards from '../components/ui/HeaderCards';
import Toast, { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import ClaudeMark from '../components/ai/ClaudeMark';
import { mcpConnect, isClaudeApp, MCP_URL, claudeAddLink } from '../lib/mcpConnect';
import '../components/integrations/Integrations.css';
import './AiApps.css';

const parseAt = (v) => (v ? new Date(String(v).includes('T') ? v : `${String(v).replace(' ', 'T')}Z`) : null);
const TOOL_ICON = { create_order: Plus, cancel_order: Ban, assign_orders: Truck, list_orders: ListOrdered, list_my_orders: ListOrdered, my_money: Wallet };
const TOOL_TONE = { create_order: 'green', cancel_order: 'rose', assign_orders: 'violet' };

function useAgo() {
  const { i18n, t } = useTranslation();
  return useCallback((v) => {
    const d = parseAt(v);
    if (!d || Number.isNaN(d.getTime())) return t('aiApps.never', 'Not yet');
    const s = Math.round((Date.now() - d.getTime()) / 1000);
    const rtf = new Intl.RelativeTimeFormat(i18n.language || 'en', { numeric: 'auto' });
    if (s < 60) return rtf.format(0, 'second');
    if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
    if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
    return rtf.format(-Math.round(s / 86400), 'day');
  }, [i18n.language, t]);
}

function AppTile({ name, size = 24 }) {
  return (
    <span className={`aa-app-tile${isClaudeApp(name) ? ' is-claude' : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      {isClaudeApp(name) ? <ClaudeMark size={Math.round(size * 0.58)} /> : <Sparkles size={Math.round(size * 0.55)} />}
    </span>
  );
}

function Chart({ days }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...days.map((d) => d.look + d.act));
  return (
    <section className="aa-card aa-chart" aria-label={t('aiApps.chart_title', 'Questions per day · last 14 days')}>
      <div className="aa-card-head">
        <h2>{t('aiApps.chart_title', 'Questions per day · last 14 days')}</h2>
        <div className="aa-legend">
          <span><i className="is-look" />{t('aiApps.look', 'Look')}</span>
          <span><i className="is-act" />{t('aiApps.act', 'Act')}</span>
        </div>
      </div>
      <div className="aa-bars">
        {days.map((d) => (
          <div key={d.day} className="aa-bar" title={`${d.day}: ${d.look + d.act}`}>
            <div className="aa-stack" style={{ height: `${Math.round(((d.look + d.act) / max) * 100)}%` }}>
              {d.act > 0 && <i className="is-act" style={{ flexGrow: d.act }} />}
              {d.look > 0 && <i className="is-look" style={{ flexGrow: d.look }} />}
            </div>
            <small>{Number(d.day.slice(8, 10))}</small>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function AiApps() {
  const { t } = useTranslation();
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const ago = useAgo();
  const [sum, setSum] = useState(null);
  const [grants, setGrants] = useState(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [how, setHow] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [s, g] = await Promise.all([mcpConnect.summary().catch(() => null), mcpConnect.grants().catch(() => null)]);
    if (s?.success) setSum(s.data); else setFailed(true);
    setGrants(g?.success ? g.data : []);
  }, []);
  useEffect(() => { load(); }, [load]);

  const url = sum?.url || MCP_URL;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch {
      showToast(t('aiApps.copy_failed', 'Could not copy. Select the address and copy it.'), 'error');
    }
  };
  const toggleSwitch = async () => {
    if (!sum || busy) return;
    const next = !sum.enabled;
    if (!next && !(await confirm({
      title: t('aiApps.off_title', 'Switch AI apps off?'),
      message: t('aiApps.off_text', 'Everyone connected is disconnected now, and nobody can connect until you switch it on again.'),
      confirmLabel: t('aiApps.off_confirm', 'Switch off'), tone: 'danger',
    }))) return;
    setBusy(true);
    const r = await mcpConnect.setEnabled(next).catch(() => null);
    setBusy(false);
    if (r?.success) { showToast(next ? t('aiApps.on_done', 'AI apps are on') : t('aiApps.off_done', 'AI apps are off. Everyone was disconnected.')); load(); }
    else showToast(t('aiApps.failed', 'That did not work. Try again.'), 'error');
  };
  const toggleShops = async () => {
    if (!sum || busy || !sum.enabled) return;
    const next = sum.shops === false;
    if (!next && !(await confirm({
      title: t('aiApps.shops_off_title', 'Switch AI apps off for shops?'),
      message: t('aiApps.shops_off_text', 'Every shop connected is disconnected now, and no shop can connect until you switch it on again. Your team stays connected.'),
      confirmLabel: t('aiApps.off_confirm', 'Switch off'), tone: 'danger',
    }))) return;
    setBusy(true);
    const r = await mcpConnect.setShops(next).catch(() => null);
    setBusy(false);
    if (r?.success) { showToast(next ? t('aiApps.shops_on_done', 'Shops can connect AI apps') : t('aiApps.shops_off_done', 'AI apps are off for shops. Every shop was disconnected.')); load(); }
    else showToast(t('aiApps.failed', 'That did not work. Try again.'), 'error');
  };
  const disconnect = async (g) => {
    if (!(await confirm({
      title: t('aiApps.disc_title', { name: g.person, defaultValue: 'Disconnect {{name}}?' }),
      message: t('aiApps.disc_text', { app: g.app || 'AI app', defaultValue: '{{app}} stops reaching Traseallo for this person now. They can connect again later.' }),
      confirmLabel: t('aiApps.disconnect', 'Disconnect'), tone: 'danger',
    }))) return;
    const r = await mcpConnect.disconnect(g.id).catch(() => null);
    if (r?.success) { showToast(t('aiApps.disc_done', 'Disconnected')); load(); }
    else showToast(t('aiApps.failed', 'That did not work. Try again.'), 'error');
  };

  const roleWord = (g) => (g.kind === 'shipper' ? t('aiApps.role_shop', 'Shop')
    : g.role === 'admin' ? t('aiApps.role_admin', 'Admin') : t('aiApps.role_dispatcher', 'Dispatcher'));
  const roleTone = (g) => (g.kind === 'shipper' ? 'is-accent' : g.role === 'admin' ? 'is-brand' : 'is-info');

  const cards = useMemo(() => (sum ? [
    { key: 'people', label: t('aiApps.card_people', 'Connected people'), value: String(sum.people), tone: 'violet', Icon: Users,
      sub: t('aiApps.card_people_sub', 'staff and shops'), onClick: () => document.getElementById('aa-table')?.scrollIntoView({ behavior: 'smooth' }) },
    { key: 'questions', label: t('aiApps.card_questions', 'Questions this week'), value: String(sum.questions_7d), tone: 'blue', Icon: MessageCircle,
      sub: sum.last_used ? t('aiApps.card_last', { when: ago(sum.last_used), defaultValue: 'last {{when}}' }) : t('aiApps.never', 'Not yet'),
      onClick: () => document.getElementById('aa-chart')?.scrollIntoView({ behavior: 'smooth' }) },
    { key: 'orders', label: t('aiApps.card_orders', 'Orders made by AI apps'), value: String(sum.orders_7d), tone: 'green', Icon: Package,
      sub: t('aiApps.card_orders_sub', 'this week'), to: '/orders' },
    { key: 'switch', label: t('aiApps.card_switch', 'AI apps'), value: sum.enabled ? t('aiApps.on', 'On') : t('aiApps.off', 'Off'),
      tone: sum.enabled ? 'green' : 'coral', Icon: Power, onClick: toggleSwitch,
      sub: sum.enabled ? t('aiApps.card_switch_on', 'Press to switch off') : t('aiApps.card_switch_off', 'Press to switch on'),
      title: sum.enabled ? t('aiApps.off_title', 'Switch AI apps off?') : t('aiApps.on_title', 'Switch AI apps on') },
    // Shops: only while AI apps are on for the company (off for everyone covers the shops too)
    { key: 'shops', label: t('aiApps.card_shops', 'AI apps for shops'),
      value: sum.enabled && sum.shops !== false ? t('aiApps.on', 'On') : t('aiApps.off', 'Off'),
      tone: sum.enabled && sum.shops !== false ? 'green' : 'coral', Icon: Store,
      onClick: sum.enabled ? toggleShops : undefined,
      sub: !sum.enabled ? t('aiApps.card_shops_company_off', 'Off with AI apps')
        : sum.shops !== false ? t('aiApps.card_switch_on', 'Press to switch off') : t('aiApps.card_switch_off', 'Press to switch on'),
      title: sum.enabled ? (sum.shops !== false ? t('aiApps.shops_off_title', 'Switch AI apps off for shops?') : t('aiApps.shops_on_title', 'Let shops connect AI apps')) : undefined },
  ] : []), [sum, t, ago]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page-container aa">
      <nav className="aa-crumb" aria-label="breadcrumb">
        <Link to="/integrations">{t('integ.hub.title', 'Integrations')}</Link><ChevronRight size={14} aria-hidden="true" /><b>{t('aiApps.title', 'AI apps')}</b>
      </nav>
      <header className="aa-head">
        <h1>{t('aiApps.title', 'AI apps')}</h1>
        <p>{t('aiApps.sub', 'Ask Claude or another AI app about your orders, in your own words.')}</p>
      </header>

      <section className="aa-connect">
        <div className="aa-connect-row">
          <span className="aa-connect-title"><AppTile name="Claude" size={32} /><b>{t('aiApps.connect_title', 'Connect Claude or any AI app')}</b></span>
          <span className="aa-url" dir="ltr">{url}</span>
          <span className="aa-connect-btns">
            {/* One click: Claude opens with Traseallo filled in (Nov 29 2026) */}
            <a className="ig-btn small aa-claude-btn" href={claudeAddLink('Traseallo', url)} target="_blank" rel="noopener noreferrer">
              <span className="aa-claude-chip"><ClaudeMark size={12} /></span>{t('aiApps.connect_claude', 'Connect to Claude')}<ExternalLink size={13} aria-hidden="true" />
            </a>
            <button type="button" className="ig-btn small" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? t('aiApps.copied', 'Copied') : t('aiApps.copy', 'Copy')}</button>
            <button type="button" className="ig-btn small quiet" onClick={() => setHow((v) => !v)} aria-expanded={how}><HelpCircle size={14} />{t('aiApps.how', 'How to connect')}</button>
          </span>
        </div>
        {how && (
          <ol className="aa-steps">
            <li><b>1</b>{t('aiApps.step1', 'In Claude, open Settings › Connectors')}</li>
            <li><b>2</b>{t('aiApps.step2', 'Choose Add custom connector and paste the address')}</li>
            <li><b>3</b>{t('aiApps.step3', 'Press Connect, sign in to Traseallo and Allow')}</li>
            <li className="aa-team-link"><a href={claudeAddLink('Traseallo', url, true)} target="_blank" rel="noopener noreferrer">{t('aiApps.team_link', 'Claude Team or Enterprise owner? Add it for everyone')}</a></li>
          </ol>
        )}
      </section>

      {failed && <div className="aa-alert" role="alert">{t('aiApps.load_failed', 'This page did not load. Try again in a minute.')}</div>}
      <HeaderCards label={t('aiApps.cards_label', 'AI apps in short')} loading={!sum && !failed} count={5} items={cards} />

      {sum && (
        <div className="aa-row">
          <div id="aa-chart" className="aa-grow"><Chart days={sum.days || []} /></div>
          <section className="aa-card aa-recent">
            <h2>{t('aiApps.recent', 'Recent actions')}</h2>
            {(sum.recent || []).length === 0
              ? <p className="aa-empty">{t('aiApps.recent_none', 'Nothing yet. Questions and actions show here as people use their AI app.')}</p>
              : (
                <ul>
                  {sum.recent.map((r, i) => {
                    const Icon = TOOL_ICON[r.tool] || Search;
                    return (
                      <li key={i}>
                        <span className={`aa-rtile is-${TOOL_TONE[r.tool] || 'sky'}`} aria-hidden="true"><Icon size={16} /></span>
                        <span className="aa-rtext">
                          <b>{t(`aiApps.tool.${r.tool}`, r.tool)}{!r.ok && <em className="aa-not">{t('aiApps.not_done', 'not done')}</em>}</b>
                          <small dir="auto">{[r.person, r.app, ago(r.at)].filter(Boolean).join(' · ')}</small>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
          </section>
        </div>
      )}

      <section id="aa-table" className="aa-card aa-table">
        <h2>{t('aiApps.connected', { n: grants?.length || 0, defaultValue: 'Connected ({{n}})' })}</h2>
        {grants && grants.length === 0 && <p className="aa-empty">{t('aiApps.none', 'Nobody has connected yet. Copy the address above into Claude to start.')}</p>}
        {grants && grants.length > 0 && (
          <div className="aa-grid" role="table">
            <div className="aa-tr is-head" role="row">
              <span role="columnheader">{t('aiApps.th_person', 'Person')}</span>
              <span role="columnheader">{t('aiApps.th_app', 'App')}</span>
              <span role="columnheader">{t('aiApps.th_access', 'Access')}</span>
              <span role="columnheader">{t('aiApps.th_last', 'Last used')}</span>
              <span role="columnheader" aria-label={t('aiApps.disconnect', 'Disconnect')} />
            </div>
            {grants.map((g) => (
              <div key={g.id} className="aa-tr" role="row">
                <span role="cell" className="aa-person"><b dir="auto">{g.person}</b><i className={`aa-chip ${roleTone(g)}`}>{roleWord(g)}</i></span>
                <span role="cell" className="aa-appcell"><AppTile name={g.app} />{g.app || t('aiApps.unknown_app', 'AI app')}</span>
                <span role="cell" className="aa-access">
                  <i className="aa-chip is-info">{t('aiApps.look', 'Look')}</i>
                  {(g.can_write || g.can_assign) && <i className="aa-chip is-warn">{t('aiApps.act', 'Act')}</i>}
                </span>
                <span role="cell" className="aa-last">{ago(g.last_used)}</span>
                <span role="cell" className="aa-actions"><button type="button" className="aa-disc" onClick={() => disconnect(g)}>{t('aiApps.disconnect', 'Disconnect')}</button></span>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="aa-foot">{t('aiApps.foot', 'Every question and action is recorded. Money is read only, and customer names, phones and addresses are never sent.')}</p>
      {confirmDialog}
      <Toast toasts={toasts} />
    </div>
  );
}
