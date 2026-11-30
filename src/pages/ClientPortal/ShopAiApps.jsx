/**
 * My shop › AI apps (/shop/ai-apps): a shop connects Claude to its courier (Traseallo MCP, docs/mcp-2026-11-27/mcp2s).
 * The owner picked option B "Its own menu item, with a chat preview" (Nov 27 2026) on Figma RMbN "Simplify · AI apps":
 * desktop 913:780, phone 914:872.
 *
 * Left: three steps with the address to paste (Copy), the shop's own connections with Disconnect, and the safety line.
 * Right (first on a phone): a still preview of a chat with Claude, with the courier's name and the company's currency.
 * When the courier has switched AI apps off for shops (or for everyone), the steps give way to a note that says so.
 */
import { useCallback, useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Check, ShieldCheck, Package, Wallet, ArrowUp, Sparks, WarningTriangle, OpenNewWindow } from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import { iso } from '../../lib/merchantPause';
import { formatMoney } from '../../lib/money';
import ClaudeMark from '../../components/ai/ClaudeMark';
import Toast, { useToast } from '../../components/Toast';
import { useConfirm } from '../../components/ConfirmDialog';
import { mcpConnect, isClaudeApp, MCP_URL, claudeAddLink } from '../../lib/mcpConnect';
import './ShopAiApps.css';

const parseAt = (v) => (v ? new Date(String(v).includes('T') ? v : `${String(v).replace(' ', 'T')}Z`) : null);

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

function AppTile({ name, size = 38 }) {
  const claude = isClaudeApp(name);
  return (
    <span className={`sai-tile${claude ? ' is-claude' : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      {claude ? <ClaudeMark size={Math.round(size * 0.5)} /> : <Sparks width={Math.round(size * 0.5)} height={Math.round(size * 0.5)} />}
    </span>
  );
}

function Preview({ courier, currency }) {
  const { t } = useTranslation();
  const amount = formatMoney(2340, currency || 'AED');
  return (
    <section className="sai-chat" aria-label={t('shopAi.preview_label', 'What it looks like in Claude')}>
      <div className="sai-chat-top">
        <AppTile name="Claude" size={32} />
        <b>Claude</b>
        <span className="sai-pill is-green" dir="auto">{t('shopAi.preview_connected', { name: courier, defaultValue: '{{name}} connected' })}</span>
      </div>
      <div className="sai-you"><span dir="auto">{t('shopAi.preview_q1', 'Which of my orders are late today?')}</span></div>
      <div className="sai-answer">
        <p>{t('shopAi.preview_a1', 'Two orders are late:')}</p>
        {[['#4851', t('shopAi.preview_o1', 'With the driver · due 14:00')], ['#4839', t('shopAi.preview_o2', 'Waiting for pickup · due 13:30')]].map(([no, line]) => (
          <div key={no} className="sai-order">
            <span className="sai-otile" aria-hidden="true"><Package width={15} height={15} /></span>
            <span className="sai-otext"><b dir="ltr">{no}</b><small>{line}</small></span>
          </div>
        ))}
      </div>
      <div className="sai-you"><span dir="auto">{t('shopAi.preview_q2', 'How much cash is on its way to me?')}</span></div>
      <div className="sai-answer is-row">
        <span className="sai-otile is-amber" aria-hidden="true"><Wallet width={15} height={15} /></span>
        <p>{t('shopAi.preview_a2', { amount, defaultValue: '{{amount}} is collected. It comes with your next payout.' })}</p>
      </div>
      <div className="sai-ask" aria-hidden="true">
        <span>{t('shopAi.preview_ask', 'Ask about your orders…')}</span>
        <i><ArrowUp width={16} height={16} /></i>
      </div>
      <p className="sai-chat-foot">{t('shopAi.preview_foot', 'A preview. Claude answers from your own orders only.')}</p>
    </section>
  );
}

export default function ShopAiApps() {
  const { t } = useTranslation();
  const { tenant } = useContext(AuthContext);
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const ago = useAgo();
  const [grants, setGrants] = useState(null);
  const [settings, setSettings] = useState(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const courier = tenant?.name ? iso(tenant.name) : t('portalSignup.your_company', 'your delivery company');

  const load = useCallback(async () => {
    const [g, s] = await Promise.all([mcpConnect.grants().catch(() => null), mcpConnect.settings().catch(() => null)]);
    setFailed(!g?.success);
    setGrants(g?.success ? g.data : []);
    setSettings(s?.success ? s.data : { enabled: true, shops: true });
  }, []);
  useEffect(() => { load(); }, [load]);

  const off = settings && (!settings.enabled || !settings.shops);
  const copy = async () => {
    try { await navigator.clipboard.writeText(MCP_URL); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch {
      showToast(t('aiApps.copy_failed', 'Could not copy. Select the address and copy it.'), 'error');
    }
  };
  const disconnect = async (g) => {
    if (!(await confirm({
      title: t('shopAi.disc_title', { app: g.app || 'AI app', defaultValue: 'Disconnect {{app}}?' }),
      message: t('shopAi.disc_text', { app: g.app || 'AI app', defaultValue: '{{app}} stops reaching your orders now. You can connect it again any time.' }),
      confirmLabel: t('aiApps.disconnect', 'Disconnect'), tone: 'danger',
    }))) return;
    const r = await mcpConnect.disconnect(g.id).catch(() => null);
    if (r?.success) { showToast(t('aiApps.disc_done', 'Disconnected')); load(); }
    else showToast(t('aiApps.failed', 'That did not work. Try again.'), 'error');
  };

  return (
    <div className="sai">
      <header className="sai-head">
        <h1>{t('shopAi.title', 'AI apps')}</h1>
        <p>{t('shopAi.sub', 'Ask Claude about your orders, in your own words.')}</p>
      </header>

      <div className={`sai-grid${off ? ' is-off' : ''}`}>
        <div className="sai-main">
          {off ? (
            <section className="sai-card sai-off" role="status">
              <span className="sai-off-icon" aria-hidden="true"><WarningTriangle width={22} height={22} /></span>
              <div>
                <h2>{t('shopAi.off_title', 'AI apps are off for shops')}</h2>
                <p>{t('shopAi.off_text', { company: courier, defaultValue: '{{company}} has switched off AI apps for shops. Ask them if you want to use Claude.' })}</p>
              </div>
            </section>
          ) : (
            <section className="sai-card sai-connect">
              <div className="sai-connect-head">
                <AppTile name="Claude" size={44} />
                <div>
                  <h2>{t('shopAi.connect_title', 'Connect Claude in three steps')}</h2>
                  <small>{t('shopAi.connect_sub', 'Takes about a minute')}</small>
                </div>
              </div>
              {/* One click (Nov 29 2026): Claude opens with the connector named after the courier, as step 2 says, and its link */}
              <a className="sai-oneclick" href={claudeAddLink(tenant?.name || 'Traseallo')} target="_blank" rel="noopener noreferrer">
                <span className="sai-oneclick-mark"><ClaudeMark size={20} /></span>
                <span>{t('shopAi.oneclick', 'Connect to Claude')}</span>
                <OpenNewWindow width={17} height={17} aria-hidden="true" />
              </a>
              <small className="sai-oneclick-note" dir="auto">{t('shopAi.oneclick_note', { name: courier, defaultValue: 'Claude opens with {{name}} filled in. Check it, add it, then sign in with your My shop account.' })}</small>
              <p className="sai-or"><span>{t('shopAi.or_hand', 'Or by hand')}</span></p>
              <ol className="sai-steps">
                <li>
                  <i aria-hidden="true">1</i>
                  {/* Claude's own words stay in English, isolated and kept on one line so they keep their order inside Arabic and Urdu */}
                  <div>
                    <b>{t('shopAi.step1', { path: iso('Settings\u00a0›\u00a0Connectors'), defaultValue: 'In Claude, open {{path}}' })}</b>
                    <small>{t('shopAi.step1_sub', { button: iso('Add\u00a0custom\u00a0connector'), defaultValue: 'Press {{button}}' })}</small>
                  </div>
                </li>
                <li>
                  <i aria-hidden="true">2</i>
                  <div>
                    <b dir="auto">{t('shopAi.step2', { name: courier, defaultValue: 'Paste this link and name it {{name}}' })}</b>
                    <div className="sai-link">
                      <span className="sai-url" dir="ltr">{MCP_URL}</span>
                      <button type="button" className="sai-copy" onClick={copy}>
                        {copied ? <Check width={16} height={16} /> : <Copy width={16} height={16} />}
                        {copied ? t('aiApps.copied', 'Copied') : t('aiApps.copy', 'Copy')}
                      </button>
                    </div>
                  </div>
                </li>
                <li>
                  <i aria-hidden="true">3</i>
                  <div><b>{t('shopAi.step3', 'Sign in with your My shop account and press Allow')}</b><small>{t('shopAi.step3_sub', 'Claude comes back ready to answer')}</small></div>
                </li>
              </ol>
            </section>
          )}

          <section className="sai-card sai-conn">
            <h2>{t('aiApps.connected', { n: grants?.length || 0, defaultValue: 'Connected ({{n}})' })}</h2>
            {failed && <p className="sai-empty">{t('aiApps.load_failed', 'This page did not load. Try again in a minute.')}</p>}
            {!failed && grants && grants.length === 0 && <p className="sai-empty">{t('shopAi.none', 'Nothing connected yet. Follow the three steps to start.')}</p>}
            {!grants && !failed && <div className="sai-loading" aria-busy="true"><i /><i /></div>}
            {grants && grants.length > 0 && (
              <ul className="sai-rows">
                {grants.map((g) => (
                  <li key={g.id}>
                    <AppTile name={g.app} />
                    <span className="sai-who">
                      <b dir="auto">{g.app || t('aiApps.unknown_app', 'AI app')}</b>
                      <small>{t('shopAi.since', { when: ago(g.since), defaultValue: 'Connected {{when}}' })}</small>
                    </span>
                    <span className="sai-access">
                      <i className="sai-pill is-look">{t('aiApps.look', 'Look')}</i>
                      {g.can_write && <i className="sai-pill is-act">{t('aiApps.act', 'Act')}</i>}
                    </span>
                    <span className="sai-last">{t('shopAi.last_used', { when: ago(g.last_used), defaultValue: 'Used {{when}}' })}</span>
                    <button type="button" className="sai-disc" onClick={() => disconnect(g)}>{t('aiApps.disconnect', 'Disconnect')}</button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="sai-safe">
            <ShieldCheck width={20} height={20} aria-hidden="true" />
            <span>{t('shopAi.safe', { company: courier, defaultValue: 'Money is read only. Your customers’ names, phones and addresses are never sent. {{company}} can see and end these connections.' })}</span>
          </p>
        </div>

        <Preview courier={courier} currency={tenant?.currency} />
      </div>
      {confirmDialog}
      <Toast toasts={toasts} />
    </div>
  );
}
