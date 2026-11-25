/**
 * Connect a shipper's own system (docs/shipper-api-2026-11-23; owner, Nov 23: the company "wants to connect its system
 * with the shippers' systems and doesn't know what to send and what not to send, there's no one file to send").
 *
 * The Shippers tab of Integrations: who is connected, and "Connect a shipper": pick the shipper, what their key may do,
 * their status updates address (optional), then one ready file (English or Arabic) with their key inside, plus a message
 * to send with it. A shipper key sees and makes only that shipper's orders (backend lib/shipper-keys.js).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Shop, Plus, Xmark, Check, Copy, Download, EditPencil, Eye, Network, Lock, CheckCircle, RefreshDouble,
  Page, Book, WarningTriangle, ArrowRight,
} from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';
import ClientSearchSelect from '../ClientSearchSelect';
import Toast, { useToast } from '../Toast';
import { useConfirm } from '../ConfirmDialog';
import { buildShipperGuide, guideFileName, downloadGuide, guideMessage, DEFAULT_SHIPPER_EVENTS } from '../../lib/shipperGuide';
import './ShipperConnect.css';

export const API_BASE = window.location.origin + '/api/v1';
const TRACK_BASE = window.location.origin + '/track/';
const ACCESS = ['write', 'read'];

const permLevel = (perms) => {
  const raw = typeof perms === 'string' ? perms : JSON.stringify(perms || []);
  return raw.includes('orders:write') || raw.includes('"write"') || raw === 'write' ? 'write' : 'read';
};

/** The company's name, phone, email, logo and country for the guide (GET /settings) */
export function useCompanyInfo() {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let live = true;
    api.get('/settings').then((r) => {
      if (!live || !r?.success) return;
      const d = r.data || {};
      const logo = d.logo_url ? (/^https?:/i.test(d.logo_url) ? d.logo_url : window.location.origin + (d.logo_url.startsWith('/') ? '' : '/') + d.logo_url) : '';
      setInfo({ name: d.name || '', phone: d.phone || '', email: d.email || '', logo, country: d.country || '' });
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  return info;
}

/** Builds and saves the guide file */
export function saveGuide({ lang, info, shipper, key = '', access = 'write', webhook = null }) {
  const html = buildShipperGuide({
    lang, company: info?.name, companyPhone: info?.phone, companyEmail: info?.email, logoUrl: info?.logo, country: info?.country,
    shipper, apiBase: API_BASE, trackBase: TRACK_BASE, key, access, webhook,
  });
  downloadGuide(html, guideFileName(shipper, lang));
}

/** Two buttons: the guide in English and in Arabic */
export function GuideButtons({ onSave, primary = 'en', size = 'md' }) {
  const { t } = useTranslation();
  const order = primary === 'ar' ? ['ar', 'en'] : ['en', 'ar'];
  return (
    <div className={`sc-guide-btns is-${size}`}>
      {order.map((lang, i) => (
        <button key={lang} type="button" className={`module-btn ${i === 0 ? 'module-btn-primary' : 'module-btn-outline on-light'}${size === 'sm' ? ' intg-btn-sm' : ''}`} onClick={() => onSave(lang)}>
          <Download width={size === 'sm' ? 13 : 15} height={size === 'sm' ? 13 : 15} aria-hidden="true" />
          {lang === 'ar' ? t('shipperApi.guide_ar', 'Guide in Arabic') : t('shipperApi.guide_en', 'Guide in English')}
        </button>
      ))}
    </div>
  );
}

/* ═══════════════════════════ The ready panel ═══════════════════════════ */
/** After a key is made: the key once, the file, the message to send with it */
export function ReadyPanel({ shipper, apiKey, access, webhook, info, onDone, compact = false }) {
  const { t, i18n } = useTranslation();
  const uiLang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const [copied, setCopied] = useState('');
  const [saved, setSaved] = useState('');
  const copy = async (text, id) => {
    try { await navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied((c) => (c === id ? '' : c)), 2000); } catch { /* the text stays selectable */ }
  };
  const save = (lang) => { saveGuide({ lang, info, shipper, key: apiKey, access, webhook }); setSaved(lang); };
  const message = guideMessage({ lang: uiLang, company: info?.name || '', shipper, phone: info?.phone || '' });
  return (
    <div className={`sc-ready${compact ? ' is-compact' : ''}`}>
      <div className="sc-ready-head">
        <span className="sc-ready-icon"><CheckCircle width={22} height={22} aria-hidden="true" /></span>
        <div>
          <h4>{t('shipperApi.ready_title', '{{name}} is ready to connect', { name: shipper })}</h4>
          <p>{t('shipperApi.ready_sub', 'Send them the guide file. Their developer needs nothing else.')}</p>
        </div>
      </div>

      <ol className="sc-ready-steps">
        <li>
          <span className="sc-n" aria-hidden="true">1</span>
          <div className="sc-ready-step-body">
            <strong>{t('shipperApi.ready_step1', 'Download the guide')}</strong>
            <span>{t('shipperApi.ready_step1_hint', 'One file with everything: the API address, their key, what to send and examples.')}</span>
            <GuideButtons onSave={save} primary={uiLang} />
            {saved && <span className="sc-saved" role="status"><Check width={13} height={13} aria-hidden="true" /> {t('shipperApi.saved', 'Saved in your downloads')}</span>}
          </div>
        </li>
        <li>
          <span className="sc-n" aria-hidden="true">2</span>
          <div className="sc-ready-step-body">
            <strong>{t('shipperApi.ready_step2', 'Send it to {{name}} on WhatsApp or email', { name: shipper })}</strong>
            <span>{t('shipperApi.ready_step2_hint', 'With this message:')}</span>
            <div className="sc-message">
              <p dir="auto">{message}</p>
              <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={() => copy(message, 'msg')}>
                {copied === 'msg' ? <Check width={13} height={13} aria-hidden="true" /> : <Copy width={13} height={13} aria-hidden="true" />}
                {copied === 'msg' ? t('common.copied', 'Copied') : t('shipperApi.copy_message', 'Copy message')}
              </button>
            </div>
          </div>
        </li>
        <li>
          <span className="sc-n" aria-hidden="true">3</span>
          <div className="sc-ready-step-body">
            <strong>{t('shipperApi.ready_step3', 'Their orders arrive in Orders')}</strong>
            <span>{t('shipperApi.ready_step3_hint', 'Under {{name}}, priced with their prices, picked up from their address.', { name: shipper })}</span>
          </div>
        </li>
      </ol>

      {apiKey && (
        <div className="sc-key">
          <div className="sc-key-label"><Lock width={13} height={13} aria-hidden="true" /> {t('shipperApi.key_once', 'Their key, shown only now. It is already inside the guide.')}</div>
          <div className="sc-key-row">
            <code dir="ltr">{apiKey}</code>
            <button type="button" className="intg-icon-btn" onClick={() => copy(apiKey, 'key')}
              title={copied === 'key' ? t('common.copied', 'Copied') : t('common.copy', 'Copy')} aria-label={t('shipperApi.copy_key', 'Copy the key')}>
              {copied === 'key' ? <Check width={14} height={14} aria-hidden="true" /> : <Copy width={14} height={14} aria-hidden="true" />}
            </button>
          </div>
        </div>
      )}
      {onDone && (
        <div className="sc-ready-foot">
          <button type="button" className="module-btn module-btn-primary" onClick={onDone} data-modal-primary>{t('shipperApi.done', 'Done')}</button>
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════ Connect a shipper ═══════════════════════════ */
export function ConnectShipperDialog({ info, keys = [], onClose, onDone }) {
  const { t } = useTranslation();
  const [clientId, setClientId] = useState('');
  const [client, setClient] = useState(null);
  const [access, setAccess] = useState('write');
  const [hookUrl, setHookUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(null); // { shipper, apiKey, access, webhook }
  const close = useCallback(() => { if (ready) onDone?.(); onClose(); }, [ready, onDone, onClose]);
  const dialogRef = useModalA11y(true, close, { closeOnEsc: !busy });
  const name = client ? (client.company_name || client.full_name || '') : '';
  const existing = clientId ? keys.filter((k) => Number(k.client_id) === Number(clientId) && k.is_active) : [];
  const urlBad = hookUrl.trim() !== '' && !/^https?:\/\/[^\s/]+\.[^\s]+/i.test(hookUrl.trim());

  const create = async (e) => {
    e.preventDefault();
    if (!clientId || busy || urlBad) return;
    setBusy(true); setError('');
    try {
      const res = await api.post('/integrations', { name: `${name} API`.slice(0, 100), permissions: access, client_id: Number(clientId),
        description: t('shipperApi.key_description', 'Their own system sends and follows their orders') });
      if (!res?.success) { setError(res?.message || t('shipperApi.create_failed', 'Couldn’t make the key. Please try again.')); setBusy(false); return; }
      let webhook = null;
      if (hookUrl.trim()) {
        const h = await api.post('/webhooks', { name: `${name} updates`.slice(0, 100), url: hookUrl.trim(), client_id: Number(clientId), events: DEFAULT_SHIPPER_EVENTS }).catch(() => null);
        if (h?.success) webhook = { url: hookUrl.trim(), secret: h.data?.secret, events: DEFAULT_SHIPPER_EVENTS };
        else setError(t('shipperApi.hook_failed', 'The key is made, but the status address was not saved: {{msg}}. Add it later from this tab.', { msg: h?.message || '' }));
      }
      setReady({ shipper: res.data?.client_name || name, apiKey: res.data?.api_key, access, webhook });
    } catch {
      setError(t('shipperApi.create_failed', 'Couldn’t make the key. Please try again.'));
    }
    setBusy(false);
  };

  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && !busy && close()}>
      <div ref={dialogRef} className="modal-box sc-modal" role="dialog" aria-modal="true" aria-labelledby="sc-connect-title">
        <div className="intg-mhead">
          <span className="intg-mhead-icon"><Shop width={20} height={20} aria-hidden="true" /></span>
          <div className="intg-mhead-text">
            <h3 id="sc-connect-title">{ready ? t('shipperApi.ready_heading', 'Ready to send') : t('shipperApi.connect_title', 'Connect a shipper\'s system')}</h3>
            <p>{ready ? t('shipperApi.ready_heading_sub', 'Three quick steps and they can send orders') : t('shipperApi.connect_sub', 'Their store or system sends you orders by itself, and sees only their own orders.')}</p>
          </div>
          <button type="button" className="intg-icon-btn intg-mclose" onClick={close} disabled={busy} title={t('common.close', 'Close')} aria-label={t('common.close', 'Close')}>
            <Xmark width={18} height={18} aria-hidden="true" />
          </button>
        </div>

        {ready ? (
          <div className="sc-mbody">
            {error && <div className="sc-error" role="alert"><WarningTriangle width={15} height={15} aria-hidden="true" /> {error}</div>}
            <ReadyPanel {...ready} info={info} onDone={() => { onDone?.(); onClose(); }} />
          </div>
        ) : (
          <form onSubmit={create} className="sc-mbody">
            <div className="sc-field">
              <label htmlFor="sc-shipper">{t('shipperApi.which_shipper', 'Which shipper?')}</label>
              <ClientSearchSelect id="sc-shipper" value={clientId} activeOnly autoFocus
                onChange={(id, c) => { setClientId(id || ''); setClient(c || null); setError(''); }}
                placeholder={t('shipperApi.search_shipper', 'Search by name, company or phone')} />
              {existing.length > 0 && (
                <p className="sc-hint is-warn"><WarningTriangle width={13} height={13} aria-hidden="true" />
                  {t('shipperApi.has_key', '{{name}} already has a key ({{key}}). A new one does not stop it: stop the old one in the list when they move to the new one.', { name, key: existing[0].name })}
                </p>
              )}
            </div>

            <fieldset className="sc-field sc-fieldset">
              <legend>{t('shipperApi.what_can', 'What can their system do?')}</legend>
              <div className="intg-perms">
                {ACCESS.map((a) => (
                  <label key={a} className={`intg-perm${access === a ? ' is-on' : ''}`}>
                    <input type="radio" name="sc-access" value={a} checked={access === a} onChange={() => setAccess(a)} />
                    <span className={`intg-perm-icon sc-acc-${a}`}>{a === 'write' ? <EditPencil width={17} height={17} aria-hidden="true" /> : <Eye width={17} height={17} aria-hidden="true" />}</span>
                    <span className="intg-perm-text">
                      <strong>{a === 'write' ? t('shipperApi.access_write', 'Send and track orders') : t('shipperApi.access_read', 'Track only')}</strong>
                      <span>{a === 'write'
                        ? t('shipperApi.access_write_hint', 'Sends new orders, follows them, cancels before pickup. The usual choice')
                        : t('shipperApi.access_read_hint', 'Follows their orders and statuses, sends nothing')}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="sc-field">
              <label htmlFor="sc-hook">{t('shipperApi.hook_label', 'Their address for status updates (optional)')}</label>
              <div className="intg-input-icon" dir="ltr">
                <Network width={15} height={15} aria-hidden="true" />
                <input id="sc-hook" type="url" dir="ltr" inputMode="url" className="intg-input intg-mono" maxLength={500}
                  value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} placeholder="https://shop.example.com/courier-updates" aria-invalid={urlBad || undefined} />
              </div>
              <p className={`sc-hint${urlBad ? ' is-bad' : ''}`}>{urlBad
                ? t('shipperApi.hook_bad', 'Type a full address that starts with https://')
                : t('shipperApi.hook_hint', 'If they gave you one, every step of their orders goes there by itself. Leave it empty if not: they can still ask for the status any time.')}</p>
            </div>

            {error && <div className="sc-error" role="alert"><WarningTriangle width={15} height={15} aria-hidden="true" /> {error}</div>}

            <div className="sc-mfoot">
              <button type="button" className="module-btn module-btn-outline on-light" onClick={close} disabled={busy}>{t('common.cancel', 'Cancel')}</button>
              <button type="submit" className="module-btn module-btn-primary" disabled={!clientId || busy || urlBad}>
                {busy ? t('shipperApi.making', 'Making…') : <><Page width={15} height={15} aria-hidden="true" /> {t('shipperApi.make', 'Make the key and the guide')}</>}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════ Status address for one shipper ═══════════════════════════ */
function HookDialog({ shipper, clientId, hook, onClose, onSaved }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState(hook?.url || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useModalA11y(true, onClose, { closeOnEsc: !busy });
  const bad = url.trim() !== '' && !/^https?:\/\/[^\s/]+\.[^\s]+/i.test(url.trim());
  const save = async (e) => {
    e.preventDefault();
    if (!url.trim() || bad) return;
    setBusy(true); setError('');
    const res = hook
      ? await api.put(`/webhooks/${hook.id}`, { url: url.trim() }).catch(() => null)
      : await api.post('/webhooks', { name: `${shipper} updates`.slice(0, 100), url: url.trim(), client_id: Number(clientId), events: DEFAULT_SHIPPER_EVENTS }).catch(() => null);
    setBusy(false);
    if (res?.success) onSaved(); else setError(res?.message || t('shipperApi.hook_save_failed', 'Couldn’t save the address. Check it and try again.'));
  };
  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div ref={dialogRef} className="modal-box sc-modal is-small" role="dialog" aria-modal="true" aria-labelledby="sc-hook-title">
        <div className="intg-mhead">
          <span className="intg-mhead-icon"><Network width={20} height={20} aria-hidden="true" /></span>
          <div className="intg-mhead-text">
            <h3 id="sc-hook-title">{t('shipperApi.hook_title', 'Status updates for {{name}}', { name: shipper })}</h3>
            <p>{t('shipperApi.hook_title_sub', 'Every step of their orders goes to this address, and only their orders.')}</p>
          </div>
          <button type="button" className="intg-icon-btn intg-mclose" onClick={onClose} disabled={busy} title={t('common.close', 'Close')} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} aria-hidden="true" /></button>
        </div>
        <form className="sc-mbody" onSubmit={save}>
          <div className="sc-field">
            <label htmlFor="sc-hook-url">{t('shipperApi.hook_address', 'Their address')}</label>
            <div className="intg-input-icon" dir="ltr">
              <Network width={15} height={15} aria-hidden="true" />
              <input id="sc-hook-url" required type="url" dir="ltr" className="intg-input intg-mono" maxLength={500} value={url}
                onChange={(e) => setUrl(e.target.value)} placeholder="https://shop.example.com/courier-updates" aria-invalid={bad || undefined} data-autofocus />
            </div>
            {bad && <p className="sc-hint is-bad">{t('shipperApi.hook_bad', 'Type a full address that starts with https://')}</p>}
          </div>
          {!hook && <p className="sc-hint">{t('shipperApi.hook_after', 'Then download the guide again: it will have this address and its signing secret.')}</p>}
          {error && <div className="sc-error" role="alert"><WarningTriangle width={15} height={15} aria-hidden="true" /> {error}</div>}
          <div className="sc-mfoot">
            <button type="button" className="module-btn module-btn-outline on-light" onClick={onClose} disabled={busy}>{t('common.cancel', 'Cancel')}</button>
            <button type="submit" className="module-btn module-btn-primary" disabled={busy || bad || !url.trim()}>{busy ? t('integrations.saving', 'Saving…') : t('common.save', 'Save')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ═══════════════════════════ The Shippers tab ═══════════════════════════ */
export function ShippersTab({ isAdmin, onOpenDocs, timeAgo, connectOpen = false, onConnectClosed }) {
  const { t, i18n } = useTranslation();
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const info = useCompanyInfo();
  const uiLang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const [keys, setKeys] = useState([]);
  const [hooks, setHooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [connectState, setConnect] = useState(false);
  const connect = isAdmin && (connectState || connectOpen);
  const [hookFor, setHookFor] = useState(null); // { clientId, shipper, hook }
  const [fresh, setFresh] = useState(null);     // after New key: { shipper, apiKey, access, webhook }

  const load = useCallback(async () => {
    setLoading(true);
    const [k, h] = await Promise.all([api.get('/integrations').catch(() => null), api.get('/webhooks').catch(() => null)]);
    if (k?.success) setKeys(k.data || []); else showToast(k?.message || t('integrations.load_keys_failed', 'Couldn’t load API keys. Please try again.'), 'error');
    if (h?.success) setHooks((h.data || []).map((w) => ({ ...w, events: typeof w.events === 'string' ? JSON.parse(w.events) : (w.events || []) })));
    setLoading(false);
  }, [showToast, t]);
  useEffect(() => { load(); }, [load]);

  // One row per shipper: their keys (newest first) and their status address
  const rows = useMemo(() => {
    const by = new Map();
    keys.filter((k) => k.client_id).forEach((k) => {
      const r = by.get(k.client_id) || { clientId: k.client_id, name: k.client_name || `#${k.client_id}`, keys: [], hook: null };
      r.keys.push(k);
      by.set(k.client_id, r);
    });
    hooks.filter((w) => w.client_id).forEach((w) => {
      const r = by.get(w.client_id) || { clientId: w.client_id, name: w.client_name || `#${w.client_id}`, keys: [], hook: null };
      if (!r.hook || w.is_active) r.hook = w;
      by.set(w.client_id, r);
    });
    // Newest key first (by id: two keys made in the same second share created_at)
    by.forEach((r) => r.keys.sort((a, b) => b.id - a.id));
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [keys, hooks]);

  const hookOf = async (row) => {
    if (!row.hook) return null;
    const s = await api.get(`/webhooks/${row.hook.id}/secret`).catch(() => null);
    return { url: row.hook.url, secret: s?.success ? s.data.secret : '', events: row.hook.events };
  };
  const guide = async (row, lang) => {
    const key = row.keys.find((k) => k.is_active) || row.keys[0];
    saveGuide({ lang, info, shipper: row.name, key: '', access: key ? permLevel(key.permissions) : 'write', webhook: await hookOf(row) });
  };
  const newKey = async (row) => {
    const key = row.keys.find((k) => k.is_active) || row.keys[0];
    if (!key) return;
    const ok = await confirm({
      title: t('shipperApi.new_key_title', 'New key for {{name}}?', { name: row.name }),
      message: t('shipperApi.new_key_desc', 'Their current key stops working at once. Use it when the key was lost or leaked, then send them the new guide.'),
      confirmLabel: t('shipperApi.new_key', 'New key'),
      tone: 'danger',
    });
    if (!ok) return;
    const res = await api.post(`/integrations/${key.id}/regenerate`).catch(() => null);
    if (!res?.success) { showToast(res?.message || t('integrations.regenerate_failed', 'Couldn’t regenerate the API key.'), 'error'); return; }
    // Any other key this shipper still has stops too: a lost or leaked key is never left working
    await Promise.all(row.keys.filter((k) => k.id !== key.id && k.is_active).map((k) => api.patch(`/integrations/${k.id}/toggle`).catch(() => null)));
    setFresh({ shipper: row.name, apiKey: res.data.api_key, access: permLevel(key.permissions), webhook: await hookOf(row) });
    load();
  };
  const toggleKey = async (row) => {
    const key = row.keys.find((k) => k.is_active) || row.keys[0];
    if (!key) return;
    if (key.is_active) {
      const ok = await confirm({
        title: t('shipperApi.stop_title', 'Stop {{name}}\'s access?', { name: row.name }),
        message: t('shipperApi.stop_desc', 'Their system can no longer send or read orders until you switch it on again.'),
        confirmLabel: t('shipperApi.stop', 'Stop access'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    // Stop: every key of this shipper and their status updates. Switch on: their newest key and the updates again
    const stopping = !!key.is_active;
    const targets = stopping ? row.keys.filter((k) => k.is_active) : [key];
    const results = await Promise.all(targets.map((k) => api.patch(`/integrations/${k.id}/toggle`).catch(() => null)));
    if (row.hook && !!row.hook.is_active === stopping) await api.patch(`/webhooks/${row.hook.id}/toggle`).catch(() => null);
    if (results.some((r) => !r || r.success === false)) showToast(results.find((r) => r?.message)?.message || t('integrations.toggle_failed', 'Couldn’t update the API key.'), 'error');
    else showToast(stopping ? t('shipperApi.stopped', 'Access stopped') : t('shipperApi.started', 'Access switched on'));
    load();
  };

  return (
    <div className="intg-pane sc-pane">
      <section className="sc-hero" aria-labelledby="sc-hero-title">
        <div className="sc-hero-text">
          <span className="sc-hero-kicker">{t('shipperApi.kicker', 'For shippers with their own store or system')}</span>
          <h3 id="sc-hero-title">{t('shipperApi.hero_title', 'Let a shipper\'s system send you orders')}</h3>
          <p>{t('shipperApi.hero_sub', 'No typing, no files to upload. Their orders arrive in your Orders by themselves, and they follow every step from their side.')}</p>
          {isAdmin && (
            <button type="button" className="module-btn module-btn-primary sc-hero-btn" onClick={() => setConnect(true)}>
              <Plus width={16} height={16} aria-hidden="true" /> {t('shipperApi.connect', 'Connect a shipper')}
            </button>
          )}
        </div>
        <ol className="sc-flow" aria-label={t('shipperApi.how', 'How it works')}>
          <li><span className="sc-flow-n">1</span><Shop width={20} height={20} aria-hidden="true" /><strong>{t('shipperApi.flow1', 'Pick the shipper')}</strong><span>{t('shipperApi.flow1_hint', 'They get a key of their own')}</span></li>
          <li><span className="sc-flow-n">2</span><Page width={20} height={20} aria-hidden="true" /><strong>{t('shipperApi.flow2', 'Send one file')}</strong><span>{t('shipperApi.flow2_hint', 'The guide has everything their developer needs')}</span></li>
          <li><span className="sc-flow-n">3</span><CheckCircle width={20} height={20} aria-hidden="true" /><strong>{t('shipperApi.flow3', 'Orders arrive')}</strong><span>{t('shipperApi.flow3_hint', 'Under their name, with their prices')}</span></li>
        </ol>
      </section>

      <div className="sc-safe">
        <Lock width={16} height={16} aria-hidden="true" />
        <span>{t('shipperApi.safe', 'A shipper\'s key sees only that shipper\'s orders. It never sees your other shippers or their orders, and it cannot set its own delivery fee.')}</span>
      </div>

      {fresh && (
        <div className="intg-card sc-fresh">
          <button type="button" className="intg-icon-btn sc-fresh-close" onClick={() => setFresh(null)} title={t('integrations.dismiss', 'Dismiss')} aria-label={t('integrations.dismiss', 'Dismiss')}><Xmark width={16} height={16} aria-hidden="true" /></button>
          <ReadyPanel {...fresh} info={info} compact />
        </div>
      )}

      <div className="intg-head sc-list-head">
        <div>
          <h3 className="intg-head-title">{t('shipperApi.connected', 'Connected shippers')}</h3>
          <p className="intg-head-sub">{t('shipperApi.connected_sub', 'Download a shipper\'s guide again at any time. Their key is not in it then: they keep the one they have.')}</p>
        </div>
      </div>

      {loading ? <div className="intg-loading">{t('common.loading', 'Loading…')}</div> : rows.length === 0 ? (
        <div className="intg-empty">
          <span className="intg-empty-icon"><Shop width={26} height={26} aria-hidden="true" /></span>
          <div className="intg-empty-title">{t('shipperApi.empty', 'No shipper is connected yet')}</div>
          <div className="intg-empty-sub">{t('shipperApi.empty_hint', 'Connect the first one in a minute. You only need to know which shipper.')}</div>
          {isAdmin && <button type="button" className="module-btn module-btn-primary" onClick={() => setConnect(true)}><Plus width={15} height={15} aria-hidden="true" /> {t('shipperApi.connect', 'Connect a shipper')}</button>}
        </div>
      ) : (
        <div className="sc-rows">
          {rows.map((row) => {
            const key = row.keys.find((k) => k.is_active) || row.keys[0];
            const on = !!key?.is_active;
            const level = key ? permLevel(key.permissions) : null;
            return (
              <article key={row.clientId} className={`intg-card sc-row${on ? '' : ' is-off'}`} aria-labelledby={`sc-row-${row.clientId}`}>
                <div className="sc-row-main">
                  <span className="sc-row-icon"><Shop width={19} height={19} aria-hidden="true" /></span>
                  <div className="sc-row-titles">
                    <h4 id={`sc-row-${row.clientId}`}>{row.name}</h4>
                    <div className="sc-row-meta">
                      {key ? (
                        <>
                          <span className={`intg-pill ${on ? 'tone-green' : 'tone-red'}`}>{on ? t('shipperApi.on', 'Connected') : t('shipperApi.off', 'Stopped')}</span>
                          <span className="intg-pill tone-blue">{level === 'write' ? t('shipperApi.access_write', 'Send and track orders') : t('shipperApi.access_read', 'Track only')}</span>
                          <code className="intg-mono intg-chip-code" dir="ltr">{key.key_preview}</code>
                        </>
                      ) : <span className="intg-pill tone-gray">{t('shipperApi.no_key', 'No key yet')}</span>}
                    </div>
                  </div>
                  <div className="sc-row-nums">
                    <span className="intg-num"><span className="intg-num-value">{(key?.request_count || 0).toLocaleString()}</span><span className="intg-num-label">{t('integrations.requests', 'Requests')}</span></span>
                    <span className="intg-num"><span className="intg-num-value">{(key && timeAgo(key.last_used_at)) || t('integrations.never_used', 'Never')}</span><span className="intg-num-label">{t('integrations.last_used', 'Last used')}</span></span>
                  </div>
                </div>
                <div className="sc-row-hook">
                  <Network width={14} height={14} aria-hidden="true" />
                  {row.hook
                    ? <><span>{t('shipperApi.updates_to', 'Status updates go to')}</span> <code className="intg-mono" dir="ltr" title={row.hook.url}>{row.hook.url}</code>{!row.hook.is_active && <span className="intg-pill tone-gray">{t('integrations.paused', 'Paused')}</span>}</>
                    : <span className="intg-muted">{t('shipperApi.no_updates', 'No status updates address. Their system asks for the status itself.')}</span>}
                  {isAdmin && (
                    <button type="button" className="intg-link-btn" onClick={() => setHookFor({ clientId: row.clientId, shipper: row.name, hook: row.hook })}>
                      {row.hook ? t('shipperApi.change', 'Change') : t('shipperApi.add_address', 'Add an address')}
                    </button>
                  )}
                </div>
                <div className="sc-row-actions">
                  <GuideButtons size="sm" primary={uiLang} onSave={(lang) => guide(row, lang)} />
                  {isAdmin && key && (
                    <>
                      <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={() => newKey(row)}>
                        <RefreshDouble width={13} height={13} aria-hidden="true" /> {t('shipperApi.new_key', 'New key')}
                      </button>
                      <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={() => toggleKey(row)}>
                        {on ? <Lock width={13} height={13} aria-hidden="true" /> : <CheckCircle width={13} height={13} aria-hidden="true" />}
                        {on ? t('shipperApi.stop', 'Stop access') : t('shipperApi.start', 'Switch on')}
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="sc-more">
        <Book width={16} height={16} aria-hidden="true" />
        <span>{t('shipperApi.more', 'Want to read the guide yourself first, or connect your own systems (ERP, Zoho)?')}</span>
        <button type="button" className="intg-link-btn" onClick={onOpenDocs}>{t('shipperApi.open_docs', 'Open the API guide')} <ArrowRight width={13} height={13} className="sc-flip" aria-hidden="true" /></button>
      </div>

      {connect && <ConnectShipperDialog info={info} keys={keys} onClose={() => { setConnect(false); onConnectClosed?.(); }} onDone={load} />}
      {hookFor && <HookDialog {...hookFor} onClose={() => setHookFor(null)} onSaved={() => { setHookFor(null); load(); showToast(t('shipperApi.hook_saved', 'Address saved')); }} />}
      <Toast toasts={toasts} />
      {confirmDialog}
    </div>
  );
}
