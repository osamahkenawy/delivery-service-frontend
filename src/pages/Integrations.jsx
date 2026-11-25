import { useState, useEffect, useCallback, useMemo, useContext } from 'react';
import {
  Key, Network, DataTransferBoth, Plus, Trash, RefreshDouble,
  Copy, Check, Lock, CheckCircle, Clock, Book, Xmark,
  Search, EditPencil, WarningTriangle, Shield, Eye, EyeClosed, Activity,
  Package, DeliveryTruck, Undo, Cash, SendDiagonal, NavArrowDown, Pause, Play,
  CodeBrackets, InfoCircle, Puzzle, ShieldCheck, Shop, Building,
} from 'iconoir-react';
import { useSearchParams } from 'react-router-dom';
import api from '../lib/api';
import Toast, { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import './Integrations.css';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '../context/AuthContext';
import ClientSearchSelect from '../components/ClientSearchSelect';
import { ShippersTab, GuideButtons, saveGuide, useCompanyInfo } from '../components/integrations/ShipperConnect';
import { SHIPPER_EVENTS } from '../lib/shipperGuide';

const fmtDate = d => d ? new Date(d).toLocaleDateString('en-AE', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const fmtTime = d => d ? new Date(d).toLocaleString('en-AE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const trunc   = (s, n = 50) => s?.length > n ? s.slice(0, n) + '…' : s;
const API_BASE = window.location.origin + '/api/v1';

/** "12 minutes ago" in the page language (Intl, so every locale reads naturally) */
function useTimeAgo() {
  const { i18n } = useTranslation();
  return useCallback((d) => {
    if (!d) return null;
    const secs = (new Date(d).getTime() - Date.now()) / 1000;
    let rtf;
    try { rtf = new Intl.RelativeTimeFormat(i18n.language || 'en', { numeric: 'auto' }); } catch { rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' }); }
    const abs = Math.abs(secs);
    if (abs < 60) return rtf.format(0, 'second');
    if (abs < 3600) return rtf.format(Math.round(secs / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(secs / 3600), 'hour');
    if (abs < 86400 * 30) return rtf.format(Math.round(secs / 86400), 'day');
    return fmtDate(d);
  }, [i18n.language]);
}

/** Copy to the clipboard; `copied` holds the id of what was copied last for two seconds */
function useCopy(onFail) {
  const [copied, setCopied] = useState(null);
  const copy = useCallback(async (text, id = 'x') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(c => (c === id ? null : c)), 2000);
    } catch {
      onFail?.();
    }
  }, [onFail]);
  return { copied, copy };
}

const PERM_META = {
  read:  { label: 'integrations.read_only',  desc: 'integrations.perm_read_desc',  descDefault: 'Look up orders and tracking',
           color: '#15803d', bg: '#dcfce7', icon: Eye },
  write: { label: 'integrations.read_write', desc: 'integrations.perm_write_desc', descDefault: 'Also create and cancel orders',
           color: '#1d4ed8', bg: '#dbeafe', icon: EditPencil },
  full:  { label: 'integrations.full_access', desc: 'integrations.perm_full_desc', descDefault: 'Everything, including clients and webhooks',
           color: '#7e22ce', bg: '#f3e8ff', icon: Shield },
};

/* Every event the backend sends (routes/webhooks.js WEBHOOK_EVENTS), grouped, with a plain
   one-line description. The picker shows only the ones GET /webhooks/events still lists. */
const EVENT_GROUPS = [
  { id: 'orders', icon: Package, title: 'Orders', events: [
    ['order.created',    'New order',     'An order was created in the dashboard, the API, the shipper portal or a bulk import.'],
    ['order.confirmed',  'Confirmed',     'The order was confirmed and is ready to dispatch.'],
    ['order.pickup_assigned', 'Assigned pickup', 'A pickup driver of its own was given the order to collect (pickup_date is the day).'],
    ['order.assigned',   'Assigned',      'A driver was assigned and the order moved to Assigned.'],
    ['order.picked_up',  'Picked up',     'The driver collected the parcel.'],
    ['order.in_transit', 'In transit',    'The order is on its way, or waits in one of your warehouses (warehouse_name).'],
    ['order.delivery_assigned', 'Assigned delivery', 'A collected order was given its delivery driver (delivery_date is the day).'],
    ['order.out_for_delivery', 'Out for delivery', 'The driver set off to the recipient with it.'],
    ['order.delivered',  'Delivered',     'The order reached the recipient.'],
    ['order.failed',     'Failed',        'The delivery attempt failed. The reason, when given, is in failure_reason.'],
    ['order.returned',   'Returned',      'The order was marked as returned to the sender.'],
    ['order.cancelled',  'Cancelled',     'The order was cancelled.'],
  ] },
  { id: 'drivers', icon: DeliveryTruck, title: 'Drivers', events: [
    ['driver.assigned',  'Driver assigned', 'The order got a driver, or a different one. Carries driver_name and driver_phone.'],
  ] },
  { id: 'returns', icon: Undo, title: 'Returns', events: [
    ['return.created',   'Return requested', 'A return request was opened for an order.'],
    ['return.approved',  'Return approved',  'The return request was approved.'],
    ['return.picked_up', 'Return collected', 'The returned item was collected.'],
    ['return.refunded',  'Refunded',         'The return was refunded and closed.'],
  ] },
  { id: 'cod', icon: Cash, title: 'Cash on delivery', events: [
    ['cod.settled',      'Cash settled',  'A driver handed in the cash they collected. Lists the orders it covers.'],
  ] },
];
const evKey = code => code.replace('.', '_');
const ALL_EVENTS = EVENT_GROUPS.flatMap(g => g.events.map(([code]) => code));

function useEventText() {
  const { t } = useTranslation();
  return useMemo(() => {
    const byCode = {};
    EVENT_GROUPS.forEach(g => g.events.forEach(([code, label, desc]) => {
      byCode[code] = {
        label: t(`integrations.ev.${evKey(code)}.label`, label),
        desc: t(`integrations.ev.${evKey(code)}.desc`, desc),
      };
    }));
    return byCode;
  }, [t]);
}

/* ═════════════════════════════════════════════════════════════
   API KEYS
   ═════════════════════════════════════════════════════════════ */
function APIKeysTab({ autoCreate, onAutoCreateDone }) {
  const { t, i18n } = useTranslation();
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const timeAgo = useTimeAgo();
  const { user } = useContext(AuthContext);
  const isAdmin = ['admin', 'superadmin'].includes(user?.role);
  const [keys,       setKeys]       = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form,       setForm]       = useState({ name: '', description: '', permissions: 'read', expires_at: '', client_id: '' });
  const [forShipper, setForShipper] = useState(false);
  const [saving,     setSaving]     = useState(false);
  const [newKey,     setNewKey]     = useState(null);
  const [newKeyFor,  setNewKeyFor]  = useState(null); // { name, access } when the new key belongs to one shipper
  const info = useCompanyInfo();
  const [search,     setSearch]     = useState('');
  const [editKey,    setEditKey]    = useState(null);
  const [editForm,   setEditForm]   = useState({ name: '', description: '' });
  const [expandedId, setExpandedId] = useState(null);
  const copyFailed = useCallback(() => showToast(t('integrations.copy_failed', 'Couldn’t copy. Select the text and copy it manually.'), 'error'), [showToast, t]);
  const { copied, copy } = useCopy(copyFailed);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/integrations');
      if (res.success) setKeys(res.data || []);
      else showToast(res.message || t('integrations.load_keys_failed', 'Couldn’t load API keys. Please try again.'), 'error');
    } catch {
      showToast(t('integrations.load_keys_failed', 'Couldn’t load API keys. Please try again.'), 'error');
    }
    setLoading(false);
  }, [showToast, t]);

  useEffect(() => { load(); }, [load]);
  // Opened from the Zoho guide: a Read and write key for the CRM
  useEffect(() => {
    if (!autoCreate) return;
    if (isAdmin) { setForm({ name: 'Zoho CRM', description: '', permissions: 'write', expires_at: '', client_id: '' }); setForShipper(false); setShowCreate(true); }
    onAutoCreateDone?.();
  }, [autoCreate, isAdmin, onAutoCreateDone]);

  const filtered = useMemo(() => {
    if (!search.trim()) return keys;
    const q = search.toLowerCase();
    return keys.filter(k => k.name?.toLowerCase().includes(q) || k.description?.toLowerCase().includes(q) || k.key_preview?.toLowerCase().includes(q));
  }, [keys, search]);

  const openCreate = () => { setForm({ name: '', description: '', permissions: 'read', expires_at: '', client_id: '' }); setForShipper(false); setShowCreate(true); };
  const handleCreate = async e => {
    e.preventDefault();
    if (forShipper && !form.client_id) return;
    setSaving(true);
    try {
      const body = { ...form, client_id: forShipper ? Number(form.client_id) : undefined };
      const res = await api.post('/integrations', body);
      if (res.success) {
        setNewKey(res.data?.api_key);
        setNewKeyFor(res.data?.client_id ? { name: res.data.client_name, access: form.permissions === 'read' ? 'read' : 'write' } : null);
        setForm({ name: '', description: '', permissions: 'read', expires_at: '', client_id: '' });
        setShowCreate(false);
        load();
      } else {
        showToast(res.message || t('integrations.create_key_failed', 'Couldn’t create the API key.'), 'error');
      }
    } catch {
      showToast(t('integrations.create_key_failed', 'Couldn’t create the API key.'), 'error');
    }
    setSaving(false);
  };

  const handleEdit = async e => {
    e.preventDefault(); setSaving(true);
    try {
      const res = await api.put(`/integrations/${editKey.id}`, editForm);
      if (res.success) { setEditKey(null); load(); showToast(t('integrations.key_updated', 'API key updated')); }
      else showToast(res.message || t('integrations.update_key_failed', 'Couldn’t update the API key.'), 'error');
    } catch {
      showToast(t('integrations.update_key_failed', 'Couldn’t update the API key.'), 'error');
    }
    setSaving(false);
  };

  const handleRegenerate = async (k) => {
    const ok = await confirm({
      title: t('integrations.regenerate_confirm_title', 'Regenerate API Key?'),
      message: t('integrations.regenerate_confirm_desc', 'The current key will stop working immediately. Any integrations using this key will break until they are updated with the new key.'),
      confirmLabel: t('integrations.regenerate', 'Regenerate'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await api.post(`/integrations/${k.id}/regenerate`);
      if (res.success) {
        setNewKey(res.data?.api_key);
        setNewKeyFor(k.client_id ? { name: k.client_name, access: permLevel(k.permissions) === 'read' ? 'read' : 'write' } : null);
        showToast(t('integrations.key_regenerated', 'API key regenerated. Copy the new key now.'));
        load();
      } else {
        showToast(res.message || t('integrations.regenerate_failed', 'Couldn’t regenerate the API key.'), 'error');
      }
    } catch {
      showToast(t('integrations.regenerate_failed', 'Couldn’t regenerate the API key.'), 'error');
    }
  };

  const handleToggleKey = async (k) => {
    if (k.is_active) {
      const ok = await confirm({
        title: t('integrations.revoke_confirm_title', 'Revoke API key?'),
        message: t('integrations.revoke_confirm_desc', 'Requests using “{{name}}” will be rejected until you enable it again.', { name: k.name }),
        confirmLabel: t('integrations.revoke'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    try {
      const res = await api.patch(`/integrations/${k.id}/toggle`);
      if (res.success === false) showToast(res.message || t('integrations.toggle_failed', 'Couldn’t update the API key.'), 'error');
      else showToast(k.is_active ? t('integrations.key_revoked', 'API key revoked') : t('integrations.key_enabled', 'API key enabled'));
    } catch {
      showToast(t('integrations.toggle_failed', 'Couldn’t update the API key.'), 'error');
    }
    load();
  };

  const handleDeleteKey = async (k) => {
    const ok = await confirm({
      title: t('integrations.delete_key_title', 'Delete API key?'),
      message: t('integrations.delete_key_confirm'),
      confirmLabel: t('common.delete', 'Delete'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await api.delete(`/integrations/${k.id}`);
      if (res.success) { showToast(t('integrations.key_deleted', 'API key deleted')); load(); }
      else showToast(res.message || t('integrations.delete_key_failed', 'Failed to delete API key'), 'error');
    } catch {
      showToast(t('integrations.delete_key_failed', 'Failed to delete API key'), 'error');
    }
  };

  const permLevel = (perms) => {
    if (!perms) return 'read';
    const raw = typeof perms === 'string' ? perms.replace(/[[\]"]/g, '') : perms;
    if (raw === 'full') return 'full';
    if (raw === 'write' || (typeof raw === 'string' && raw.includes('write'))) return 'write';
    return 'read';
  };

  const activeCount = keys.filter(k => k.is_active).length;
  const totalRequests = keys.reduce((s, k) => s + (k.request_count || 0), 0);
  const STATS = [
    { icon: Key,         tone: 'navy',  value: keys.length,                    label: t('integrations.total_keys', 'Total Keys') },
    { icon: CheckCircle, tone: 'green', value: activeCount,                    label: t('integrations.active', 'Active') },
    { icon: Lock,        tone: 'red',   value: keys.length - activeCount,      label: t('integrations.revoked', 'Revoked') },
    { icon: Activity,    tone: 'blue',  value: totalRequests.toLocaleString(), label: t('integrations.total_requests', 'Total Requests') },
  ];

  return (
    <div className="intg-pane">
      {keys.length > 0 && (
        <div className="intg-stats">
          {STATS.map(s => (
            <div key={s.label} className="intg-stat">
              <span className={`intg-stat-icon tone-${s.tone}`}><s.icon width={18} height={18} aria-hidden="true" /></span>
              <span className="intg-stat-body">
                <span className="intg-stat-value">{s.value}</span>
                <span className="intg-stat-label">{s.label}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="intg-head">
        <div>
          <h3 className="intg-head-title">{t('integrations.api_keys')}</h3>
          <p className="intg-head-sub">{t('integrations.api_keys_intro', 'Let your own systems create and track orders. Each key has its own access level and you can revoke it at any time.')}</p>
        </div>
        <div className="intg-head-actions">
          {keys.length > 0 && (
            <label className="intg-search">
              <Search width={14} height={14} aria-hidden="true" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('integrations.search_keys', 'Search keys…')}
                aria-label={t('integrations.search_keys', 'Search keys…')} />
            </label>
          )}
          {isAdmin && (
            <button type="button" className="module-btn module-btn-primary" onClick={openCreate}>
              <Plus width={16} height={16} aria-hidden="true" /> {t('integrations.generate_key_btn')}
            </button>
          )}
        </div>
      </div>

      {newKey && (
        <div className="intg-newkey" role="status">
          <span className="intg-newkey-icon"><CheckCircle width={20} height={20} aria-hidden="true" /></span>
          <div className="intg-newkey-body">
            <div className="intg-newkey-title">{t('integrations.key_created_title', 'Your new API key')}</div>
            <div className="intg-newkey-hint">{t('integrations.key_created_hint', 'Copy it now. For your security it will not be shown again.')}</div>
            <div className="intg-newkey-row">
              <code className="intg-mono intg-newkey-code" dir="ltr">{newKey}</code>
              <button type="button" className={`module-btn module-btn-outline on-light intg-btn-sm${copied === 'newkey' ? ' is-done' : ''}`} onClick={() => copy(newKey, 'newkey')}>
                {copied === 'newkey' ? <Check width={14} height={14} aria-hidden="true" /> : <Copy width={14} height={14} aria-hidden="true" />}
                {copied === 'newkey' ? t('common.copied') : t('common.copy')}
              </button>
            </div>
            {newKeyFor && (
              <div className="intg-newkey-guide">
                <span>{t('shipperApi.newkey_guide', 'For {{name}}: download their guide now, with this key inside, and send it to them.', { name: newKeyFor.name })}</span>
                <GuideButtons size="sm" primary={i18n.language?.startsWith('ar') ? 'ar' : 'en'}
                  onSave={(lang) => saveGuide({ lang, info, shipper: newKeyFor.name, key: newKey, access: newKeyFor.access })} />
              </div>
            )}
          </div>
          <button type="button" className="intg-icon-btn" onClick={() => { setNewKey(null); setNewKeyFor(null); }} title={t('integrations.dismiss')} aria-label={t('integrations.dismiss')}>
            <Xmark width={16} height={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {loading ? <div className="intg-loading">{t('common.loading')}</div>
       : keys.length === 0 ? (
        <div className="intg-empty">
          <span className="intg-empty-icon"><Key width={26} height={26} aria-hidden="true" /></span>
          <div className="intg-empty-title">{t('integrations.no_keys')}</div>
          <div className="intg-empty-sub">{t('integrations.no_keys_hint', 'Create a key to let your own systems send and track orders.')}</div>
          {isAdmin && (
            <button type="button" className="module-btn module-btn-primary" onClick={openCreate}>
              <Plus width={15} height={15} aria-hidden="true" /> {t('integrations.generate_key_btn')}
            </button>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="intg-empty">
          <span className="intg-empty-icon"><Search width={24} height={24} aria-hidden="true" /></span>
          <div className="intg-empty-title">{t('integrations.no_search_results', 'No matching keys')}</div>
          <div className="intg-empty-sub">{t('integrations.try_different_search', 'Try a different search term')}</div>
        </div>
      ) : (
        <div className="intg-list">
          {filtered.map(k => {
            const level = permLevel(k.permissions);
            const perm = PERM_META[level];
            const PermIcon = perm.icon;
            const isExpired = k.expires_at && new Date(k.expires_at) < new Date();
            const isExpanded = expandedId === k.id;
            const detailsId = `intg-key-details-${k.id}`;
            return (
              <div key={k.id} className={`intg-card intg-key${!k.is_active ? ' is-off' : ''}`}>
                <button type="button" className="intg-key-top" onClick={() => setExpandedId(isExpanded ? null : k.id)}
                  aria-expanded={isExpanded} aria-controls={detailsId}>
                  <span className="intg-key-icon" style={k.is_active ? { background: perm.bg, color: perm.color } : undefined}>
                    <PermIcon width={19} height={19} aria-hidden="true" />
                  </span>
                  <span className="intg-key-main">
                    <span className="intg-key-name">
                      {k.name}
                      {!k.is_active && <span className="intg-pill tone-red">{t('integrations.revoked')}</span>}
                      {isExpired && k.is_active && <span className="intg-pill tone-amber">{t('integrations.expired', 'Expired')}</span>}
                      {k.client_id
                        ? <span className="intg-pill tone-coral"><Shop width={12} height={12} aria-hidden="true" /> {t('shipperApi.only_for', 'Only {{name}}\'s orders', { name: k.client_name || `#${k.client_id}` })}</span>
                        : <span className="intg-pill tone-gray"><Building width={12} height={12} aria-hidden="true" /> {t('shipperApi.company_wide', 'All your orders')}</span>}
                    </span>
                    {k.description && <span className="intg-key-desc">{k.description}</span>}
                    <span className="intg-key-meta">
                      <code className="intg-mono intg-chip-code" dir="ltr">{k.key_preview || '••••••'}</code>
                      <span className="intg-pill" style={{ background: perm.bg, color: perm.color }}>{t(perm.label)}</span>
                      {k.expires_at && (
                        <span className={`intg-key-exp${isExpired ? ' is-expired' : ''}`}>
                          <Clock width={12} height={12} aria-hidden="true" /> {isExpired ? t('integrations.expired', 'Expired') : t('integrations.expires_on', 'Expires')} {fmtDate(k.expires_at)}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="intg-key-nums">
                    <span className="intg-num">
                      <span className="intg-num-value">{(k.request_count || 0).toLocaleString()}</span>
                      <span className="intg-num-label">{t('integrations.requests', 'Requests')}</span>
                    </span>
                    <span className="intg-num">
                      <span className="intg-num-value">{timeAgo(k.last_used_at) || t('integrations.never_used', 'Never')}</span>
                      <span className="intg-num-label">{t('integrations.last_used', 'Last Used')}</span>
                    </span>
                    <NavArrowDown width={18} height={18} className={`intg-chevron${isExpanded ? ' is-open' : ''}`} aria-hidden="true" />
                  </span>
                </button>

                {isExpanded && (
                  <div className="intg-key-more" id={detailsId}>
                    <dl className="intg-facts">
                      <div><dt>{t('integrations.col.created', 'Created')}</dt><dd>{fmtDate(k.created_at)}</dd></div>
                      <div><dt>{t('integrations.col.permissions', 'Permissions')}</dt><dd>{t(perm.desc, perm.descDefault)}</dd></div>
                      <div><dt>{t('integrations.last_ip', 'Last IP')}</dt><dd dir="ltr" className="intg-mono">{k.last_used_ip || t('integrations.never_used', 'Never')}</dd></div>
                      <div><dt>{t('integrations.col.expires', 'Expires')}</dt><dd>{k.expires_at ? fmtDate(k.expires_at) : t('integrations.expires_never')}</dd></div>
                    </dl>
                    {isAdmin && (
                      <div className="intg-actions">
                        <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={() => { setEditKey(k); setEditForm({ name: k.name, description: k.description || '' }); }}>
                          <EditPencil width={13} height={13} aria-hidden="true" /> {t('common.edit', 'Edit')}
                        </button>
                        <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={() => handleToggleKey(k)}>
                          {k.is_active ? <Lock width={13} height={13} aria-hidden="true" /> : <CheckCircle width={13} height={13} aria-hidden="true" />}
                          {k.is_active ? t('integrations.revoke') : t('integrations.enable')}
                        </button>
                        <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={() => handleRegenerate(k)}>
                          <RefreshDouble width={13} height={13} aria-hidden="true" /> {t('integrations.regenerate', 'Regenerate')}
                        </button>
                        <button type="button" className="module-btn intg-btn-danger intg-btn-sm" onClick={() => handleDeleteKey(k)}>
                          <Trash width={13} height={13} aria-hidden="true" /> {t('common.delete', 'Delete')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {showCreate && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setShowCreate(false)}>
          <div className="modal-box intg-modal" role="dialog" aria-modal="true" aria-labelledby="intg-create-key-title">
            <div className="modal-header">
              <div>
                <h3 id="intg-create-key-title">{t('integrations.generate_key')}</h3>
                <p className="modal-header-sub">{t('integrations.generate_key_subtitle', 'Create a new API key for external integrations')}</p>
              </div>
              <button type="button" className="modal-close" onClick={() => setShowCreate(false)} title={t('common.close')} aria-label={t('common.close')}><Xmark width={16} height={16} aria-hidden="true" /></button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="form-group">
                <label htmlFor="intg-key-name">{t('integrations.form.key_name')}</label>
                <input id="intg-key-name" required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder={t('integrations.form.key_name_placeholder')} className="form-input" maxLength={100} />
              </div>
              <div className="form-group">
                <label htmlFor="intg-key-desc">{t('integrations.form.description', 'Description (optional)')}</label>
                <input id="intg-key-desc" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  placeholder={t('integrations.description_placeholder_key')} className="form-input" maxLength={500} />
              </div>
              <fieldset className="form-group intg-fieldset">
                <legend>{t('shipperApi.who_uses', 'Who uses this key?')}</legend>
                <div className="intg-perms intg-perms-row">
                  {[['company', Building, t('shipperApi.who_company', 'Your own system'), t('shipperApi.who_company_hint', 'Sees all your orders')],
                    ['shipper', Shop, t('shipperApi.who_shipper', 'One shipper\'s system'), t('shipperApi.who_shipper_hint', 'Sees and sends only their orders')]].map(([id, Icon, label, hint]) => (
                    <label key={id} className={`intg-perm${(id === 'shipper') === forShipper ? ' is-on' : ''}`}>
                      <input type="radio" name="key-scope" value={id} checked={(id === 'shipper') === forShipper}
                        onChange={() => { setForShipper(id === 'shipper'); if (id === 'shipper') setForm(f => ({ ...f, permissions: f.permissions === 'full' ? 'write' : f.permissions })); }} />
                      <span className="intg-perm-icon" style={id === 'shipper' ? { background: '#fff1ee', color: '#eb5238' } : { background: '#e8eef7', color: '#244066' }}><Icon width={17} height={17} aria-hidden="true" /></span>
                      <span className="intg-perm-text"><strong>{label}</strong><span>{hint}</span></span>
                    </label>
                  ))}
                </div>
                {forShipper && (
                  <div className="intg-shipper-pick">
                    <ClientSearchSelect value={form.client_id} activeOnly ariaLabel={t('shipperApi.which_shipper', 'Which shipper?')}
                      onChange={(id, c) => setForm(f => ({ ...f, client_id: id || '', name: f.name || (c ? `${c.company_name || c.full_name} API` : '') }))}
                      placeholder={t('shipperApi.search_shipper', 'Search by name, company or phone')} />
                  </div>
                )}
              </fieldset>
              <fieldset className="form-group intg-fieldset">
                <legend>{t('integrations.form.permissions')}</legend>
                <div className="intg-perms">
                  {Object.entries(PERM_META).filter(([key]) => !(forShipper && key === 'full')).map(([key, meta]) => {
                    const Icon = meta.icon;
                    return (
                      <label key={key} className={`intg-perm${form.permissions === key ? ' is-on' : ''}`}>
                        <input type="radio" name="permissions" value={key} checked={form.permissions === key}
                          onChange={() => setForm(f => ({ ...f, permissions: key }))} />
                        <span className="intg-perm-icon" style={{ background: meta.bg, color: meta.color }}><Icon width={17} height={17} aria-hidden="true" /></span>
                        <span className="intg-perm-text">
                          <strong>{t(meta.label)}</strong>
                          <span>{t(meta.desc, meta.descDefault)}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <div className="form-group">
                <label htmlFor="intg-key-exp">{t('integrations.form.expires_at')}</label>
                <input id="intg-key-exp" type="date" value={form.expires_at} onChange={e => setForm(f => ({ ...f, expires_at: e.target.value }))}
                  className="form-input" min={new Date().toISOString().split('T')[0]} />
                <span className="form-hint">{t('integrations.expires_hint')}</span>
              </div>
              <div className="modal-footer">
                <button type="button" className="module-btn module-btn-outline on-light" onClick={() => setShowCreate(false)}>{t('common.cancel')}</button>
                <button type="submit" className="module-btn module-btn-primary" disabled={saving || (forShipper && !form.client_id)}>
                  {saving ? t('integrations.generating') : <><Key width={14} height={14} aria-hidden="true" /> {t('integrations.generate_key_btn')}</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editKey && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setEditKey(null)}>
          <div className="modal-box intg-modal" role="dialog" aria-modal="true" aria-labelledby="intg-edit-key-title">
            <div className="modal-header">
              <h3 id="intg-edit-key-title">{t('integrations.edit_key', 'Edit API Key')}</h3>
              <button type="button" className="modal-close" onClick={() => setEditKey(null)} title={t('common.close')} aria-label={t('common.close')}><Xmark width={16} height={16} aria-hidden="true" /></button>
            </div>
            <form onSubmit={handleEdit}>
              <div className="form-group">
                <label htmlFor="intg-edit-name">{t('integrations.form.key_name')}</label>
                <input id="intg-edit-name" required value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} className="form-input" maxLength={100} />
              </div>
              <div className="form-group">
                <label htmlFor="intg-edit-desc">{t('integrations.form.description', 'Description (optional)')}</label>
                <input id="intg-edit-desc" value={editForm.description} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} className="form-input" maxLength={500}
                  placeholder={t('integrations.description_placeholder_key')} />
              </div>
              <div className="modal-footer">
                <button type="button" className="module-btn module-btn-outline on-light" onClick={() => setEditKey(null)}>{t('common.cancel')}</button>
                <button type="submit" className="module-btn module-btn-primary" disabled={saving}>{saving ? t('integrations.saving') : t('common.save', 'Save')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <Toast toasts={toasts} />
      {confirmDialog}
    </div>
  );
}

/* ═════════════════════════════════════════════════════════════
   WEBHOOKS
   ═════════════════════════════════════════════════════════════ */

/** The signature note, with the header name kept on one line */
function SignatureHint() {
  const { t } = useTranslation();
  const text = t('integrations.signature_hint', 'Every request carries an X-Traseallo-Signature header: an HMAC SHA256 of the body, keyed with this endpoint’s signing secret.');
  const [before, ...rest] = text.split('X-Traseallo-Signature');
  if (!rest.length) return <span>{text}</span>;
  return <span>{before}<code className="intg-nowrap" dir="ltr">X-Traseallo-Signature</code>{rest.join('X-Traseallo-Signature')}</span>;
}

/** Copyable value row used by the Zoho guide */
function CopyField({ label, value, id, copied, onCopy }) {
  const { t } = useTranslation();
  return (
    <div className="intg-copyfield">
      <span className="intg-copyfield-label">{label}</span>
      <code className="intg-mono" dir="ltr">{value}</code>
      <button type="button" className="intg-icon-btn" onClick={() => onCopy(value, id)}
        title={copied === id ? t('common.copied') : t('common.copy')} aria-label={`${t('common.copy')}: ${label}`}>
        {copied === id ? <Check width={14} height={14} aria-hidden="true" /> : <Copy width={14} height={14} aria-hidden="true" />}
      </button>
    </div>
  );
}

function ZohoGuide({ onGenerateKey, onOpenDocs, copied, onCopy }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('intg_zoho_guide') !== 'closed'; } catch { return true; } });
  const toggle = () => setOpen(o => {
    try { localStorage.setItem('intg_zoho_guide', o ? 'closed' : 'open'); } catch { /* private mode */ }
    return !o;
  });
  const steps = [
    t('integrations.zoho.step1', 'In Zoho Flow, create a flow that starts with a Webhook trigger and copy its URL.'),
    t('integrations.zoho.step2', 'Add an endpoint here with that URL and pick the events you need, such as order.delivered.'),
    t('integrations.zoho.step3', 'Choose an event beside Send test and press it so Zoho Flow receives a real order, then map fields like data.order_number and data.status to your CRM record.'),
    t('integrations.zoho.step4', 'To create orders from Zoho CRM, generate an API key with Read and write access and call POST /orders from a Deluge function.'),
  ];
  return (
    <section className={`intg-guide${open ? '' : ' is-closed'}`} aria-labelledby="intg-zoho-title">
      <div className="intg-guide-head">
        <span className="intg-guide-icon"><Puzzle width={20} height={20} aria-hidden="true" /></span>
        <div className="intg-guide-titles">
          <h4 id="intg-zoho-title">{t('integrations.zoho.title', 'Connect Zoho CRM')}</h4>
          <p>{t('integrations.zoho.intro', 'Traseallo has no Zoho connector of its own. Zoho Flow and the Traseallo API do the job in four steps.')}</p>
        </div>
        <button type="button" className="intg-icon-btn" onClick={toggle} aria-expanded={open}
          title={open ? t('integrations.zoho.hide', 'Hide guide') : t('integrations.zoho.show', 'Show guide')}
          aria-label={open ? t('integrations.zoho.hide', 'Hide guide') : t('integrations.zoho.show', 'Show guide')}>
          <NavArrowDown width={16} height={16} className={`intg-chevron${open ? ' is-open' : ''}`} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="intg-guide-body">
          <ol className="intg-steps">
            {steps.map((s, i) => <li key={i}><span className="intg-step-n" aria-hidden="true">{i + 1}</span><span>{s}</span></li>)}
          </ol>
          <div className="intg-guide-side">
            <CopyField label={t('integrations.zoho.base_url', 'API base URL')} value={API_BASE} id="z-base" copied={copied} onCopy={onCopy} />
            <CopyField label={t('integrations.zoho.auth_header', 'Auth header')} value="X-API-Key: td_…" id="z-auth" copied={copied} onCopy={onCopy} />
            <CopyField label={t('integrations.zoho.signature_header', 'Signature header')} value="X-Traseallo-Signature" id="z-sig" copied={copied} onCopy={onCopy} />
          </div>
          <div className="intg-guide-actions">
            <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={onGenerateKey}>
              <Key width={14} height={14} aria-hidden="true" /> {t('integrations.zoho.generate_key', 'Generate API key')}
            </button>
            <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={onOpenDocs}>
              <Book width={14} height={14} aria-hidden="true" /> {t('integrations.zoho.open_docs', 'Open API docs')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Events with their descriptions and a copyable sample POST body for each */
function EventReference({ available, copied, onCopy }) {
  const { t } = useTranslation();
  const text = useEventText();
  const [openCode, setOpenCode] = useState(null);
  const [samples, setSamples] = useState({});

  const toggle = async (code) => {
    if (openCode === code) { setOpenCode(null); return; }
    setOpenCode(code);
    if (samples[code]) return;
    setSamples(s => ({ ...s, [code]: { loading: true } }));
    try {
      const res = await api.get(`/webhooks/sample/${encodeURIComponent(code)}`);
      setSamples(s => ({ ...s, [code]: res.success ? { json: JSON.stringify(res.data, null, 2), source: res.source } : { error: true } }));
    } catch {
      setSamples(s => ({ ...s, [code]: { error: true } }));
    }
  };

  return (
    <section className="intg-card intg-ref" aria-labelledby="intg-ref-title">
      <div className="intg-ref-head">
        <span className="intg-guide-icon tone-navy"><CodeBrackets width={19} height={19} aria-hidden="true" /></span>
        <div>
          <h4 id="intg-ref-title">{t('integrations.events_title', 'Events and sample payloads')}</h4>
          <p>{t('integrations.events_intro', 'Every POST has the same envelope: event, timestamp, tenant_id and data. Order events carry the full order.')}</p>
        </div>
      </div>
      <div className="intg-ref-groups">
        {EVENT_GROUPS.map(g => {
          const events = g.events.filter(([code]) => available.includes(code));
          if (!events.length) return null;
          return (
            <div key={g.id} className="intg-ref-group">
              <div className="intg-group-title"><g.icon width={15} height={15} aria-hidden="true" /> {t(`integrations.group.${g.id}`, g.title)}</div>
              {events.map(([code]) => {
                const sample = samples[code];
                const isOpen = openCode === code;
                return (
                  <div key={code} className={`intg-ref-row${isOpen ? ' is-open' : ''}`}>
                    <div className="intg-ref-line">
                      <div className="intg-ref-text">
                        <span className="intg-ev-label">{text[code].label}</span>
                        <code className="intg-mono intg-chip-code" dir="ltr">{code}</code>
                        <span className="intg-ev-desc">{text[code].desc}</span>
                      </div>
                      <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={() => toggle(code)} aria-expanded={isOpen}>
                        <CodeBrackets width={13} height={13} aria-hidden="true" />
                        {isOpen ? t('integrations.hide_sample', 'Hide sample') : t('integrations.view_sample', 'View sample')}
                      </button>
                    </div>
                    {isOpen && (
                      <div className="intg-code-wrap">
                        {sample?.loading && <div className="intg-code-note">{t('common.loading')}</div>}
                        {sample?.error && <div className="intg-code-note is-error">{t('integrations.sample_failed', 'Couldn’t load the sample.')}</div>}
                        {sample?.json && (
                          <>
                            <div className="intg-code-bar">
                              <span className="intg-code-note">
                                <InfoCircle width={13} height={13} aria-hidden="true" />
                                {sample.source === 'example'
                                  ? t('integrations.sample_example', 'Example values. Your real events carry the same fields with your data.')
                                  : t('integrations.sample_latest', 'Built from your latest matching record.')}
                              </span>
                              <button type="button" className="intg-code-copy" onClick={() => onCopy(sample.json, `s-${code}`)}>
                                {copied === `s-${code}` ? <Check width={13} height={13} aria-hidden="true" /> : <Copy width={13} height={13} aria-hidden="true" />}
                                {copied === `s-${code}` ? t('common.copied') : t('integrations.copy_json', 'Copy JSON')}
                              </button>
                            </div>
                            <pre className="intg-code" dir="ltr">{sample.json}</pre>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function WebhooksTab({ onOpenDocs, onGenerateKey }) {
  const { t } = useTranslation();
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const timeAgo = useTimeAgo();
  const text = useEventText();
  const [webhooks,   setWebhooks]   = useState([]);
  const [available,  setAvailable]  = useState(ALL_EVENTS);
  const [loading,    setLoading]    = useState(true);
  const [showModal,  setShowModal]  = useState(false);
  const [editId,     setEditId]     = useState(null);
  const [form,       setForm]       = useState({ name: '', url: '', description: '', events: [], client_id: '' });
  const [saving,     setSaving]     = useState(false);
  const [testing,    setTesting]    = useState(null);
  const [testEvent,  setTestEvent]  = useState({});
  const [testResult, setTestResult] = useState({});
  const [secrets,    setSecrets]    = useState({});
  const [pickerGroup, setPickerGroup] = useState('orders');
  const [revealed,   setRevealed]   = useState({});
  const copyFailed = useCallback(() => showToast(t('integrations.copy_failed', 'Couldn’t copy. Select the text and copy it manually.'), 'error'), [showToast, t]);
  const { copied, copy } = useCopy(copyFailed);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/webhooks');
      setWebhooks(res.success ? (res.data || []).map(w => ({ ...w, events: typeof w.events === 'string' ? JSON.parse(w.events) : (w.events || []) })) : []);
      if (!res.success) showToast(res.message || t('integrations.webhooks_load_failed', 'Couldn’t load webhooks. Please try again.'), 'error');
    } catch {
      setWebhooks([]);
      showToast(t('integrations.webhooks_load_failed', 'Couldn’t load webhooks. Please try again.'), 'error');
    }
    setLoading(false);
  }, [showToast, t]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    // Offer only what the backend still sends
    api.get('/webhooks/events').then(res => {
      if (res.success && Array.isArray(res.data)) setAvailable(ALL_EVENTS.filter(code => res.data.includes(code)));
    }).catch(() => {});
  }, []);

  const openCreate = () => { setForm({ name: '', url: '', description: '', events: [], client_id: '' }); setEditId(null); setPickerGroup('orders'); setShowModal(true); };
  const openEdit   = wh => { setForm({ name: wh.name, url: wh.url, description: wh.description || '', events: wh.events || [], client_id: wh.client_id || '' }); setEditId(wh.id); setPickerGroup('orders'); setShowModal(true); };
  // One shipper's endpoint (docs/shipper-api-2026-11-23): their order events only
  const forShipper = !!form.client_id;
  const setShipper = (id) => setForm(f => ({ ...f, client_id: id || '', events: id ? f.events.filter(e => SHIPPER_EVENTS.includes(e)) : f.events }));

  const handleSave = async e => {
    e.preventDefault();
    if (form.client_id === 'pick') { showToast(t('shipperApi.pick_shipper', 'Choose the shipper first'), 'error'); return; }
    setSaving(true);
    try {
      const body = { ...form, client_id: form.client_id ? Number(form.client_id) : null };
      const res = editId ? await api.put(`/webhooks/${editId}`, body) : await api.post('/webhooks', body);
      if (res.success) {
        setShowModal(false); load();
        showToast(editId ? t('integrations.webhook_updated', 'Webhook updated') : t('integrations.webhook_created', 'Webhook created'));
      } else {
        showToast(res.message || t('integrations.webhook_save_failed', 'Couldn’t save the webhook. Check the URL and try again.'), 'error');
      }
    } catch {
      showToast(t('integrations.webhook_save_failed', 'Couldn’t save the webhook. Check the URL and try again.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async wh => {
    try {
      const res = await api.patch(`/webhooks/${wh.id}/toggle`);
      if (res.success === false) showToast(res.message || t('integrations.webhook_toggle_failed', 'Couldn’t update the webhook.'), 'error');
      else showToast(wh.is_active ? t('integrations.webhook_paused', 'Webhook paused') : t('integrations.webhook_activated', 'Webhook activated'));
    } catch {
      showToast(t('integrations.webhook_toggle_failed', 'Couldn’t update the webhook.'), 'error');
    }
    load();
  };

  const del = async wh => {
    const ok = await confirm({
      title: t('integrations.delete_webhook_title', 'Delete webhook?'),
      message: t('integrations.delete_webhook_confirm'),
      confirmLabel: t('common.delete', 'Delete'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await api.delete(`/webhooks/${wh.id}`);
      if (res.success === false) showToast(res.message || t('integrations.webhook_delete_failed', 'Couldn’t delete the webhook.'), 'error');
      else showToast(t('integrations.webhook_deleted', 'Webhook deleted'));
    } catch {
      showToast(t('integrations.webhook_delete_failed', 'Couldn’t delete the webhook.'), 'error');
    }
    load();
  };

  const sendTest = async wh => {
    setTesting(wh.id);
    const event = testEvent[wh.id] || '';
    try {
      const res = await api.post(`/webhooks/${wh.id}/test`, event ? { event } : {});
      setTestResult(r => ({ ...r, [wh.id]: res.result || { status: 'failed', response: res.message } }));
    } catch {
      setTestResult(r => ({ ...r, [wh.id]: { status: 'failed', response: t('integrations.no_response') } }));
    } finally {
      setTesting(null);
      load();
    }
  };

  const fetchSecret = async wh => {
    if (secrets[wh.id]) return secrets[wh.id];
    try {
      const res = await api.get(`/webhooks/${wh.id}/secret`);
      if (res.success) { setSecrets(s => ({ ...s, [wh.id]: res.data.secret })); return res.data.secret; }
    } catch { /* below */ }
    showToast(t('integrations.secret_failed', 'Couldn’t load the signing secret.'), 'error');
    return null;
  };
  const toggleReveal = async wh => {
    if (revealed[wh.id]) { setRevealed(r => ({ ...r, [wh.id]: false })); return; }
    if (await fetchSecret(wh)) setRevealed(r => ({ ...r, [wh.id]: true }));
  };
  const copySecret = async wh => {
    const s = await fetchSecret(wh);
    if (s) copy(s, `sec-${wh.id}`);
  };

  const toggleEvent = ev => setForm(f => ({ ...f, events: f.events.includes(ev) ? f.events.filter(e => e !== ev) : [...f.events, ev] }));
  const toggleGroup = evts => setForm(f => {
    const all = evts.every(e => f.events.includes(e));
    return { ...f, events: all ? f.events.filter(e => !evts.includes(e)) : [...new Set([...f.events, ...evts])] };
  });

  const groupsInPicker = EVENT_GROUPS
    .map(g => ({ ...g, events: g.events.filter(([code]) => available.includes(code) && (!forShipper || SHIPPER_EVENTS.includes(code))) }))
    .filter(g => g.events.length);

  return (
    <div className="intg-pane">
      <div className="intg-head">
        <div>
          <h3 className="intg-head-title">{t('integrations.webhooks_title')}</h3>
          <p className="intg-head-sub">{t('integrations.webhooks_intro', 'Get a signed POST at your URL for each order status change, driver assignment, return update and cash settlement.')}</p>
        </div>
        <div className="intg-head-actions">
          <button type="button" className="module-btn module-btn-primary" onClick={openCreate}><Plus width={16} height={16} aria-hidden="true" /> {t('integrations.add_endpoint')}</button>
        </div>
      </div>

      <div className={`intg-split${!loading && webhooks.length === 0 ? ' is-setup' : ''}`}>
      <div className="intg-split-main">
      {loading ? <div className="intg-loading">{t('common.loading')}</div>
       : webhooks.length === 0 ? (
        <div className="intg-empty">
          <span className="intg-empty-icon"><Network width={26} height={26} aria-hidden="true" /></span>
          <div className="intg-empty-title">{t('integrations.no_webhooks')}</div>
          <div className="intg-empty-sub">{t('integrations.no_webhooks_hint')}</div>
          <button type="button" className="module-btn module-btn-primary" onClick={openCreate}><Plus width={15} height={15} aria-hidden="true" /> {t('integrations.add_first_endpoint')}</button>
        </div>
      ) : (
        <div className="intg-list">
          {webhooks.map(wh => {
            const result = testResult[wh.id];
            const lastOk = wh.last_status === 'sent';
            const secret = revealed[wh.id] ? secrets[wh.id] : null;
            return (
              <article key={wh.id} className={`intg-card intg-hook${!wh.is_active ? ' is-off' : ''}`} aria-labelledby={`intg-hook-${wh.id}`}>
                <div className="intg-hook-top">
                  <div className="intg-hook-titles">
                    <div className="intg-hook-name">
                      <span className={`intg-dot${wh.is_active ? (wh.failure_count > 0 ? ' tone-red' : ' tone-green') : ''}`} aria-hidden="true" />
                      <h4 id={`intg-hook-${wh.id}`}>{wh.name}</h4>
                      <span className={`intg-pill ${wh.is_active ? 'tone-green' : 'tone-gray'}`}>{wh.is_active ? t('integrations.active') : t('integrations.paused')}</span>
                      {wh.client_id ? <span className="intg-pill tone-coral"><Shop width={12} height={12} aria-hidden="true" /> {t('shipperApi.only_for', 'Only {{name}}\'s orders', { name: wh.client_name || `#${wh.client_id}` })}</span> : null}
                    </div>
                    <div className="intg-hook-url">
                      <code className="intg-mono" dir="ltr" title={wh.url}>{trunc(wh.url, 72)}</code>
                      <button type="button" className="intg-icon-btn" onClick={() => copy(wh.url, `url-${wh.id}`)}
                        title={copied === `url-${wh.id}` ? t('common.copied') : t('integrations.copy_url', 'Copy URL')} aria-label={`${t('integrations.copy_url', 'Copy URL')}: ${wh.name}`}>
                        {copied === `url-${wh.id}` ? <Check width={13} height={13} aria-hidden="true" /> : <Copy width={13} height={13} aria-hidden="true" />}
                      </button>
                    </div>
                    {wh.description && <p className="intg-hook-desc">{wh.description}</p>}
                  </div>
                  <div className="intg-actions">
                    <div className="intg-test">
                      <select value={testEvent[wh.id] || ''} onChange={e => setTestEvent(s => ({ ...s, [wh.id]: e.target.value }))}
                        aria-label={t('integrations.test_event_label', 'Event to send')} className="intg-test-select">
                        <option value="">{t('integrations.test_ping_option', 'Ping')}</option>
                        {(wh.events || []).filter(code => text[code]).map(code => <option key={code} value={code}>{code}</option>)}
                      </select>
                      <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={() => sendTest(wh)} disabled={testing === wh.id}>
                        <SendDiagonal width={13} height={13} aria-hidden="true" /> {testing === wh.id ? t('integrations.testing') : t('integrations.send_test', 'Send test')}
                      </button>
                    </div>
                    <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={() => openEdit(wh)}>
                      <EditPencil width={13} height={13} aria-hidden="true" /> {t('common.edit')}
                    </button>
                    <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={() => toggle(wh)}>
                      {wh.is_active ? <Pause width={13} height={13} aria-hidden="true" /> : <Play width={13} height={13} aria-hidden="true" />}
                      {wh.is_active ? t('integrations.pause') : t('integrations.activate')}
                    </button>
                    <button type="button" className="module-btn intg-btn-danger intg-btn-sm intg-btn-icon" onClick={() => del(wh)}
                      title={t('common.delete', 'Delete')} aria-label={`${t('common.delete', 'Delete')}: ${wh.name}`}><Trash width={14} height={14} aria-hidden="true" /></button>
                  </div>
                </div>

                <div className="intg-hook-facts">
                  <div className="intg-fact">
                    <span className="intg-fact-label">{t('integrations.last_delivery', 'Last delivery')}</span>
                    {wh.last_status ? (
                      <span className="intg-fact-value">
                        <span className={`intg-pill ${lastOk ? 'tone-green' : 'tone-red'}`}>
                          {lastOk ? <CheckCircle width={12} height={12} aria-hidden="true" /> : <WarningTriangle width={12} height={12} aria-hidden="true" />}
                          {lastOk ? t('integrations.sent') : t('integrations.failed')}
                        </span>
                        {wh.last_http_status && <span className="intg-fact-sub" dir="ltr">HTTP {wh.last_http_status}</span>}
                        <span className="intg-fact-sub" title={fmtTime(wh.last_delivery_at)}>{timeAgo(wh.last_delivery_at)}</span>
                      </span>
                    ) : <span className="intg-fact-value intg-muted">{t('integrations.no_deliveries_yet', 'Nothing sent yet')}</span>}
                  </div>
                  <div className="intg-fact">
                    <span className="intg-fact-label">{t('integrations.failures_in_row', 'Failures in a row')}</span>
                    <span className={`intg-fact-value intg-fact-num${wh.failure_count > 0 ? ' is-bad' : ''}`}>{wh.failure_count || 0}</span>
                  </div>
                  <div className="intg-fact intg-fact-secret">
                    <span className="intg-fact-label"><ShieldCheck width={13} height={13} aria-hidden="true" /> {t('integrations.signing_secret', 'Signing secret')}</span>
                    <span className="intg-fact-value">
                      <code className="intg-mono intg-secret" dir="ltr">{secret || `${'•'.repeat(12)}${wh.secret_last4 || ''}`}</code>
                      <button type="button" className="intg-icon-btn" onClick={() => toggleReveal(wh)}
                        title={secret ? t('integrations.hide', 'Hide') : t('integrations.reveal', 'Reveal')}
                        aria-label={`${secret ? t('integrations.hide', 'Hide') : t('integrations.reveal', 'Reveal')}: ${t('integrations.signing_secret', 'Signing secret')}`}>
                        {secret ? <EyeClosed width={14} height={14} aria-hidden="true" /> : <Eye width={14} height={14} aria-hidden="true" />}
                      </button>
                      <button type="button" className="intg-icon-btn" onClick={() => copySecret(wh)}
                        title={copied === `sec-${wh.id}` ? t('common.copied') : t('common.copy')} aria-label={`${t('common.copy')}: ${t('integrations.signing_secret', 'Signing secret')}`}>
                        {copied === `sec-${wh.id}` ? <Check width={14} height={14} aria-hidden="true" /> : <Copy width={14} height={14} aria-hidden="true" />}
                      </button>
                    </span>
                  </div>
                </div>

                <div className="intg-hook-events">
                  {(wh.events || []).length
                    ? wh.events.map(ev => <span key={ev} className="intg-chip" title={text[ev]?.desc} dir="ltr">{ev}</span>)
                    : <span className="intg-muted">{t('integrations.no_events')}</span>}
                </div>

                {result && (
                  <div className={`intg-result ${result.status === 'sent' ? 'is-ok' : 'is-bad'}`} role="status">
                    {result.status === 'sent' ? <CheckCircle width={15} height={15} aria-hidden="true" /> : <WarningTriangle width={15} height={15} aria-hidden="true" />}
                    {result.status === 'sent'
                      ? t('integrations.test_ok', 'Delivered: HTTP {{status}} in {{ms}} ms', { status: result.httpStatus, ms: result.durationMs })
                      : t('integrations.test_failed', 'Not delivered: {{response}}', { response: result.response || t('integrations.no_response') })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <EventReference available={available} copied={copied} onCopy={copy} />
      </div>
      <aside className="intg-split-side">
        <ZohoGuide onGenerateKey={onGenerateKey} onOpenDocs={onOpenDocs} copied={copied} onCopy={copy} />
      </aside>
      </div>

      {showModal && (() => {
        const group = groupsInPicker.find(g => g.id === pickerGroup) || groupsInPicker[0];
        const codes = group ? group.events.map(([code]) => code) : [];
        const allOn = codes.length > 0 && codes.every(c => form.events.includes(c));
        return (
          <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setShowModal(false)}>
            <div className="modal-box intg-hookmodal" role="dialog" aria-modal="true" aria-labelledby="intg-hook-modal-title">
              <div className="intg-mhead">
                <span className="intg-mhead-icon"><Network width={20} height={20} aria-hidden="true" /></span>
                <div className="intg-mhead-text">
                  <h3 id="intg-hook-modal-title">{editId ? t('integrations.modal.edit_webhook') : t('integrations.modal.add_webhook')}</h3>
                  <p>{t('integrations.modal.webhook_sub', 'Choose the address and the events it should receive.')}</p>
                </div>
                <button type="button" className="intg-icon-btn intg-mclose" onClick={() => setShowModal(false)} title={t('common.close')} aria-label={t('common.close')}>
                  <Xmark width={18} height={18} aria-hidden="true" />
                </button>
              </div>
              <form onSubmit={handleSave} className="intg-mform">
                <div className="intg-mbody">
                  <section className="intg-mpane intg-mdetails" aria-labelledby="intg-msec-endpoint">
                    <h4 className="intg-msection" id="intg-msec-endpoint">{t('integrations.modal.endpoint_section', 'Endpoint')}</h4>
                    <div className="intg-field">
                      <label htmlFor="intg-hook-name">{t('integrations.form.endpoint_name')}</label>
                      <input id="intg-hook-name" required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder={t('integrations.endpoint_name_placeholder')} className="intg-input" maxLength={100} />
                    </div>
                    <div className="intg-field">
                      <label htmlFor="intg-hook-url">{t('integrations.form.endpoint_url')}</label>
                      <div className="intg-input-icon" dir="ltr">
                        <Network width={15} height={15} aria-hidden="true" />
                        <input id="intg-hook-url" required type="url" dir="ltr" value={form.url} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} placeholder={t('integrations.endpoint_url_placeholder')} className="intg-input intg-mono" maxLength={500} />
                      </div>
                    </div>
                    <div className="intg-field">
                      <span className="intg-field-label" id="intg-hook-whose">{t('shipperApi.whose', 'Whose orders?')}</span>
                      <div className="intg-whose" role="radiogroup" aria-labelledby="intg-hook-whose">
                        <button type="button" role="radio" aria-checked={!forShipper} className={`intg-whose-opt${!forShipper ? ' is-on' : ''}`} onClick={() => setShipper('')}>
                          <Building width={14} height={14} aria-hidden="true" /> {t('shipperApi.company_wide', 'All your orders')}
                        </button>
                        <button type="button" role="radio" aria-checked={forShipper} className={`intg-whose-opt${forShipper ? ' is-on' : ''}`}
                          onClick={() => { if (!forShipper) setShipper('pick'); }}>
                          <Shop width={14} height={14} aria-hidden="true" /> {t('shipperApi.one_shipper', 'One shipper')}
                        </button>
                      </div>
                      {forShipper && (
                        <ClientSearchSelect value={form.client_id === 'pick' ? '' : form.client_id} activeOnly size="sm"
                          ariaLabel={t('shipperApi.which_shipper', 'Which shipper?')} placeholder={t('shipperApi.search_shipper', 'Search by name, company or phone')}
                          onChange={(id) => setShipper(id || 'pick')} />
                      )}
                      {forShipper && <span className="intg-field-hint">{t('shipperApi.whose_hint', 'Only this shipper\'s order steps go to this address. Cash and returns never do.')}</span>}
                    </div>
                    <div className="intg-field">
                      <label htmlFor="intg-hook-desc">{t('integrations.form.description')}</label>
                      <textarea id="intg-hook-desc" rows={3} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder={t('integrations.description_placeholder')} className="intg-input" maxLength={255} />
                    </div>
                    <div className="intg-mnote">
                      <ShieldCheck width={16} height={16} aria-hidden="true" />
                      <SignatureHint />
                    </div>
                  </section>

                  <section className="intg-mpane intg-mevents" aria-labelledby="intg-msec-events">
                    <div className="intg-mevents-head">
                      <h4 className="intg-msection" id="intg-msec-events">{t('integrations.subscribe_events')}</h4>
                      <span className="intg-msel">{t('integrations.events_selected', 'Selected: {{count}}', { count: form.events.filter(e => available.includes(e)).length })}</span>
                    </div>
                    <div className="intg-gtabs" role="tablist" aria-label={t('integrations.subscribe_events')}>
                      {groupsInPicker.map(g => {
                        const gc = g.events.map(([code]) => code);
                        const on = gc.filter(c => form.events.includes(c)).length;
                        return (
                          <button key={g.id} type="button" role="tab" aria-selected={group?.id === g.id} className={`intg-gtab${group?.id === g.id ? ' is-on' : ''}`} onClick={() => setPickerGroup(g.id)}>
                            <g.icon width={15} height={15} aria-hidden="true" />
                            <span>{t(`integrations.group.${g.id}`, g.title)}</span>
                            <span className={`intg-gtab-count${on ? ' has-on' : ''}`}>{on}/{gc.length}</span>
                          </button>
                        );
                      })}
                    </div>
                    {group && (
                      <div className="intg-glist" role="tabpanel">
                        <div className="intg-glist-head">
                          <span>{t(`integrations.group.${group.id}`, group.title)}</span>
                          <button type="button" className="intg-link-btn" onClick={() => toggleGroup(codes)}>
                            {allOn ? t('integrations.clear_all', 'Clear') : t('integrations.select_all', 'Select all')}
                          </button>
                        </div>
                        {group.events.map(([code]) => {
                          const checked = form.events.includes(code);
                          return (
                            <label key={code} className={`intg-erow${checked ? ' is-on' : ''}`}>
                              <span className="intg-erow-text">
                                <span className="intg-erow-top">
                                  <span className="intg-ev-label">{text[code].label}</span>
                                  <code className="intg-erow-code" dir="ltr">{code}</code>
                                </span>
                                <span className="intg-ev-desc">{text[code].desc}</span>
                              </span>
                              <input type="checkbox" role="switch" checked={checked} onChange={() => toggleEvent(code)} />
                              <span className="intg-switch" aria-hidden="true" />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </div>
                <div className="intg-mfoot">
                  <div className="intg-mfoot-chips" aria-hidden="true">
                    {form.events.filter(e => available.includes(e)).slice(0, 4).map(e => <span key={e} className="intg-chip" dir="ltr">{e}</span>)}
                    {form.events.filter(e => available.includes(e)).length > 4 && <span className="intg-chip intg-chip-more">+{form.events.filter(e => available.includes(e)).length - 4}</span>}
                  </div>
                  <div className="intg-mfoot-actions">
                    <button type="button" className="module-btn module-btn-outline on-light" onClick={() => setShowModal(false)}>{t('common.cancel')}</button>
                    <button type="submit" className="module-btn module-btn-primary" disabled={saving}>
                      <Check width={15} height={15} aria-hidden="true" />
                      {saving ? t('integrations.saving') : editId ? t('integrations.update_webhook') : t('integrations.create_webhook')}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
      <Toast toasts={toasts} />
      {confirmDialog}
    </div>
  );
}

/* ═════════════════════════════════════════════════════════════
   DELIVERY LOG
   ═════════════════════════════════════════════════════════════ */
function DeliveryLogTab() {
  const { t } = useTranslation();
  const { toasts, showToast } = useToast();
  const timeAgo = useTimeAgo();
  const text = useEventText();
  const [rows,      setRows]      = useState([]);
  const [summary,   setSummary]   = useState(null);
  const [endpoints, setEndpoints] = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [total,     setTotal]     = useState(0);
  const [page,      setPage]      = useState(1);
  const [fStatus,   setFStatus]   = useState('');
  const [fEvent,    setFEvent]    = useState('');
  const [fEndpoint, setFEndpoint] = useState('');
  const [retrying,  setRetrying]  = useState(null);
  const [openId,    setOpenId]    = useState(null);
  const copyFailed = useCallback(() => showToast(t('integrations.copy_failed', 'Couldn’t copy. Select the text and copy it manually.'), 'error'), [showToast, t]);
  const { copied, copy } = useCopy(copyFailed);

  const load = useCallback(async () => {
    setLoading(true);
    const p = new URLSearchParams({ page, limit: 50 });
    if (fStatus)   p.set('status', fStatus);
    if (fEvent)    p.set('event', fEvent);
    if (fEndpoint) p.set('endpoint_id', fEndpoint);
    try {
      const res = await api.get(`/webhooks/deliveries?${p}`);
      if (res.success) { setRows(res.data || []); setTotal(res.total || 0); if (res.summary) setSummary(res.summary); }
      else { setRows([]); showToast(res.message || t('integrations.load_log_failed', 'Couldn’t load the delivery log.'), 'error'); }
    } catch {
      setRows([]);
      showToast(t('integrations.load_log_failed', 'Couldn’t load the delivery log.'), 'error');
    }
    setLoading(false);
  }, [page, fStatus, fEvent, fEndpoint, showToast, t]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.get('/webhooks').then(res => { if (res.success) setEndpoints(res.data || []); }).catch(() => {}); }, []);

  const retry = async id => {
    setRetrying(id);
    try {
      const res = await api.post(`/webhooks/retry/${id}`);
      if (res.success === false) showToast(res.message || t('integrations.retry_failed', 'Retry failed. Please try again.'), 'error');
      else if (res.result?.status === 'failed') showToast(t('integrations.test_failed', 'Not delivered: {{response}}', { response: res.result.response || t('integrations.no_response') }), 'error');
      else showToast(t('integrations.retry_queued', 'Delivery retried'));
    } catch {
      showToast(t('integrations.retry_failed', 'Retry failed. Please try again.'), 'error');
    } finally {
      setRetrying(null);
    }
    load();
  };

  // The log's JSON column comes back with its keys sorted; show the envelope in the order it was sent
  const asJson = (payload) => {
    try {
      const obj = typeof payload === 'string' ? JSON.parse(payload) : payload;
      const lead = ['event', 'timestamp', 'tenant_id', 'test'].filter(k => obj && k in obj);
      const ordered = obj && typeof obj === 'object' ? Object.fromEntries([...lead, ...Object.keys(obj).filter(k => !lead.includes(k))].map(k => [k, obj[k]])) : obj;
      return JSON.stringify(ordered, null, 2);
    } catch { return String(payload || ''); }
  };
  const isTest = (payload) => {
    try { return !!(typeof payload === 'string' ? JSON.parse(payload) : payload)?.test; } catch { return false; }
  };
  const statusChips = [
    { value: '',       label: t('integrations.filter_all', 'All'), count: summary ? summary.sent + summary.failed + (summary.pending || 0) : null },
    { value: 'sent',   label: t('integrations.sent'),   count: summary?.sent ?? null,   tone: 'green' },
    { value: 'failed', label: t('integrations.failed'), count: summary?.failed ?? null, tone: 'red' },
  ];

  return (
    <div className="intg-pane">
      <div className="intg-head">
        <div>
          <h3 className="intg-head-title">{t('integrations.delivery_log_title')}</h3>
          <p className="intg-head-sub">{t('integrations.log_intro', 'Every POST we sent and the answer your server gave. Failed ones are retried twice on their own, and you can retry them here.')}</p>
        </div>
      </div>

      <div className="intg-filters">
        <div className="intg-seg" role="group" aria-label={t('integrations.col.status')}>
          {statusChips.map(c => (
            <button key={c.value || 'all'} type="button" className={`intg-seg-btn${fStatus === c.value ? ' is-on' : ''}`} aria-pressed={fStatus === c.value}
              onClick={() => { setFStatus(c.value); setPage(1); }}>
              {c.tone && <span className={`intg-dot tone-${c.tone}`} aria-hidden="true" />}
              {c.label}
              {c.count != null && <span className="intg-seg-count">{c.count.toLocaleString()}</span>}
            </button>
          ))}
        </div>
        <select value={fEvent} onChange={e => { setFEvent(e.target.value); setPage(1); }} className="intg-select" aria-label={t('integrations.col.event')}>
          <option value="">{t('integrations.all_events', 'All events')}</option>
          {ALL_EVENTS.map(code => <option key={code} value={code}>{text[code].label} ({code})</option>)}
        </select>
        <select value={fEndpoint} onChange={e => { setFEndpoint(e.target.value); setPage(1); }} className="intg-select" aria-label={t('integrations.col.endpoint')}>
          <option value="">{t('integrations.all_endpoints', 'All endpoints')}</option>
          {endpoints.map(ep => <option key={ep.id} value={ep.id}>{ep.name}</option>)}
        </select>
      </div>

      {loading ? <div className="intg-loading">{t('common.loading')}</div>
       : rows.length === 0 ? (
        <div className="intg-empty">
          <span className="intg-empty-icon"><DataTransferBoth width={26} height={26} aria-hidden="true" /></span>
          <div className="intg-empty-title">{t('integrations.no_deliveries')}</div>
          <div className="intg-empty-sub">{t('integrations.no_deliveries_hint')}</div>
        </div>
      ) : (
        <div className="intg-card intg-table-card">
          <div className="intg-table-scroll">
            <table className="intg-table">
              <thead>
                <tr>
                  <th>{t('integrations.col.event')}</th>
                  <th>{t('integrations.col.endpoint')}</th>
                  <th>{t('integrations.col.status')}</th>
                  <th>{t('integrations.col.duration')}</th>
                  <th>{t('integrations.col.attempt')}</th>
                  <th>{t('integrations.col.time')}</th>
                  <th><span className="sr-only">{t('integrations.col.actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const ok = r.status === 'sent';
                  const isOpen = openId === r.id;
                  const payload = isOpen ? asJson(r.payload) : '';
                  return [
                    <tr key={r.id} className={isOpen ? 'is-open' : ''}>
                      <td>
                        <div className="intg-cell-main">{text[r.event]?.label || r.event}{isTest(r.payload) && <span className="intg-pill tone-gray intg-pill-xs">{t('integrations.test_tag', 'Test')}</span>}</div>
                        <code className="intg-mono intg-cell-sub" dir="ltr">{r.event}</code>
                      </td>
                      <td>
                        <div className="intg-cell-main">{r.endpoint_name || ''}</div>
                        <div className="intg-cell-sub intg-mono" dir="ltr" title={r.url}>{trunc(r.url, 40)}</div>
                      </td>
                      <td className="intg-cell-status">
                        <span className={`intg-pill ${ok ? 'tone-green' : r.status === 'failed' ? 'tone-red' : 'tone-amber'}`}>
                          {ok ? t('integrations.status_sent', 'Sent') : r.status === 'failed' ? t('integrations.status_failed', 'Failed') : t('integrations.status_pending', 'Pending')}
                        </span>
                        {r.http_status ? <code className="intg-http" dir="ltr">{r.http_status}</code> : null}
                      </td>
                      <td className="intg-cell-num" dir="ltr">{r.duration_ms != null ? `${r.duration_ms.toLocaleString()} ms` : ''}</td>
                      <td className="intg-cell-num">{r.attempt}</td>
                      <td className="intg-cell-time"><span title={fmtTime(r.delivered_at || r.created_at)}>{timeAgo(r.delivered_at || r.created_at)}</span></td>
                      <td className="intg-cell-actions">
                        {r.status === 'failed' && (
                          <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" disabled={retrying === r.id} onClick={() => retry(r.id)}>
                            <RefreshDouble width={13} height={13} aria-hidden="true" /> {retrying === r.id ? t('integrations.testing') : t('common.retry')}
                          </button>
                        )}
                        <button type="button" className="intg-icon-btn" onClick={() => setOpenId(isOpen ? null : r.id)} aria-expanded={isOpen}
                          title={isOpen ? t('integrations.hide_details', 'Hide details') : t('integrations.show_details', 'Show details')}
                          aria-label={isOpen ? t('integrations.hide_details', 'Hide details') : t('integrations.show_details', 'Show details')}>
                          <NavArrowDown width={16} height={16} className={`intg-chevron${isOpen ? ' is-open' : ''}`} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>,
                    isOpen && (
                      <tr key={`${r.id}-more`} className="intg-row-more">
                        <td colSpan={7}>
                          <div className="intg-io">
                            <div className="intg-io-pane">
                              <div className="intg-code-bar">
                                <span className="intg-io-title">{t('integrations.request_body', 'Request body')}</span>
                                <button type="button" className="intg-code-copy" onClick={() => copy(payload, `p-${r.id}`)}>
                                  {copied === `p-${r.id}` ? <Check width={13} height={13} aria-hidden="true" /> : <Copy width={13} height={13} aria-hidden="true" />}
                                  {copied === `p-${r.id}` ? t('common.copied') : t('integrations.copy_json', 'Copy JSON')}
                                </button>
                              </div>
                              <pre className="intg-code" dir="ltr">{payload}</pre>
                            </div>
                            <div className="intg-io-pane">
                              <div className="intg-code-bar"><span className="intg-io-title">{t('integrations.response_body', 'Response')}{r.http_status ? ` (HTTP ${r.http_status})` : ''}</span></div>
                              <pre className="intg-code intg-code-light" dir="ltr">{r.response || t('integrations.empty_response', 'No response body')}</pre>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ),
                  ];
                })}
              </tbody>
            </table>
          </div>
          {total > 50 && (
            <div className="intg-pager">
              <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" disabled={page === 1} onClick={() => setPage(p => p - 1)}>{t('integrations.prev')}</button>
              <span className="intg-muted">{t('integrations.page_info', { page, total: Math.ceil(total / 50) })}</span>
              <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" disabled={rows.length < 50} onClick={() => setPage(p => p + 1)}>{t('common.next')}</button>
            </div>
          )}
        </div>
      )}
      <Toast toasts={toasts} />
    </div>
  );
}

/* ═════════════════════════════════════════════════════════════
   API DOCS
   ═════════════════════════════════════════════════════════════ */
function APIDocsTab({ onConnectShipper, onOpenKeys }) {
  const { t, i18n } = useTranslation();
  const { toasts, showToast } = useToast();
  const copyFailed = useCallback(() => showToast(t('integrations.copy_failed', 'Couldn’t copy. Select the text and copy it manually.'), 'error'), [showToast, t]);
  const { copied, copy } = useCopy(copyFailed);
  const info = useCompanyInfo();
  const selectedKey = 'YOUR_API_KEY';
  const uiLang = i18n.language?.startsWith('ar') ? 'ar' : 'en';

  // Who can call each one: every key, a key that can send, or a company key with Full access
  const WHO = {
    any:   { label: t('shipperApi.docs_who_any', 'Every key'), tone: 'tone-green' },
    read:  { label: t('shipperApi.docs_who_read', 'Every key, own orders'), tone: 'tone-green' },
    write: { label: t('shipperApi.docs_who_write', 'Keys that can send'), tone: 'tone-blue' },
    full:  { label: t('shipperApi.docs_who_full', 'Company key, Full access'), tone: 'tone-purple' },
  };
  const ENDPOINTS = [
    { method: 'GET', path: '/me', who: 'any', title: t('shipperApi.docs_me', 'Check a key'),
      desc: t('shipperApi.docs_me_desc', 'The first call to try: says which company, and for a shipper key which shipper, the key belongs to and what it may do.'),
      curl: `curl -s "${API_BASE}/me" \\\n  -H "X-API-Key: ${selectedKey}"` },
    { method: 'POST', path: '/orders', who: 'write', title: t('integrations.docs.create_order', 'Create Order'),
      desc: t('shipperApi.docs_create_desc', 'Makes a new delivery order. Three fields are enough; the more you send, the more exact the delivery and the price.'),
      fields: true,
      curl: `curl -s "${API_BASE}/orders" \\\n  -X POST \\\n  -H "X-API-Key: ${selectedKey}" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "recipient_name": "Sara Ali",\n    "recipient_phone": "+971501234567",\n    "recipient_address": "Villa 12, Street 4, Al Barsha 1",\n    "recipient_emirate": "Dubai",\n    "recipient_lat": 25.1124,\n    "recipient_lng": 55.2003,\n    "payment_method": "cod",\n    "cod_amount": 150,\n    "reference_id": "SHOP-1001"\n  }'` },
    { method: 'GET', path: '/orders/:id', who: 'read', title: t('integrations.docs.get_order', 'Get Order'),
      desc: t('shipperApi.docs_get_desc', 'One order by its id, its order number or its tracking code, with every status and its time.'),
      curl: `curl -s "${API_BASE}/orders/123" \\\n  -H "X-API-Key: ${selectedKey}"` },
    { method: 'GET', path: '/orders', who: 'read', title: t('integrations.docs.list_orders', 'List Orders'),
      desc: t('shipperApi.docs_list_desc', 'Orders, newest first. A shipper key lists only that shipper\'s orders.'),
      params: 'page, limit, status, from, to, reference_id, tracking_token',
      curl: `curl -s "${API_BASE}/orders?limit=10&status=pending" \\\n  -H "X-API-Key: ${selectedKey}"` },
    { method: 'PATCH', path: '/orders/:id/cancel', who: 'write', title: t('integrations.docs.cancel_order', 'Cancel Order'),
      desc: t('shipperApi.docs_cancel_desc', 'Cancels an order while it is pending or confirmed. After the driver collects it, it can only be cancelled from the dashboard.'),
      curl: `curl -s "${API_BASE}/orders/123/cancel" \\\n  -X PATCH \\\n  -H "X-API-Key: ${selectedKey}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"reason": "Customer changed their mind"}'` },
    { method: 'GET', path: '/tracking/:token', who: 'read', title: t('integrations.docs.track_order', 'Track Order'),
      desc: t('integrations.docs.track_order_desc', 'Track an order by its tracking token. Returns current status and full status history.'),
      curl: `curl -s "${API_BASE}/tracking/TR0B64E7E75FBF" \\\n  -H "X-API-Key: ${selectedKey}"` },
    { method: 'GET', path: '/clients', who: 'full', title: t('integrations.docs.list_clients', 'List Clients'),
      desc: t('shipperApi.docs_clients_desc', 'Your shippers and their client_id, for your own systems that send orders for many shippers. Never for a shipper key.'),
      curl: `curl -s "${API_BASE}/clients" \\\n  -H "X-API-Key: ${selectedKey}"` },
  ];
  const FIELD_GROUPS = [
    { id: 'must', tone: 'is-must', label: t('shipperApi.f_must', 'Must send'), fields: ['recipient_name', 'recipient_phone', 'recipient_address'] },
    { id: 'good', tone: 'is-good', label: t('shipperApi.f_good', 'Good to send'), fields: ['recipient_area', 'recipient_emirate', 'recipient_lat', 'recipient_lng', 'payment_method', 'cod_amount', 'reference_id', 'description', 'special_instructions'] },
    { id: 'opt', tone: 'is-opt', label: t('shipperApi.f_opt', 'Optional'), fields: ['order_type', 'category', 'weight_kg', 'scheduled_at', 'items[]', 'packages_count', 'packages[]', 'notes', 'recipient_language', 'sender_name', 'sender_phone', 'sender_address', 'sender_lat', 'sender_lng'] },
    { id: 'never', tone: 'is-never', label: t('shipperApi.f_never', 'Never from a shipper key'), fields: ['client_id', 'delivery_fee', 'discount', 'zone_id', 'fee_payer', 'pickup_warehouse_id', 'pickup_warehouse_code'] },
  ];

  return (
    <div className="intg-pane intg-docs">
      <div className="intg-head">
        <div>
          <h3 className="intg-head-title">{t('shipperApi.docs_title', 'API guide')}</h3>
          <p className="intg-head-sub">{t('shipperApi.docs_intro', 'What each request does, what to send and what not to send. A shipper gets all of this in one file when you connect them.')}</p>
        </div>
      </div>

      <div className="intg-docs-ways">
        <section className="intg-card intg-docs-way is-shipper">
          <span className="intg-docs-way-icon"><Shop width={20} height={20} aria-hidden="true" /></span>
          <h4>{t('shipperApi.way_shipper', 'A shipper\'s own store or system')}</h4>
          <p>{t('shipperApi.way_shipper_desc', 'They send their orders and follow them. Their key sees only their orders and can\'t set its own fee.')}</p>
          <div className="intg-docs-way-actions">
            <button type="button" className="module-btn module-btn-primary intg-btn-sm" onClick={onConnectShipper}><Shop width={14} height={14} aria-hidden="true" /> {t('shipperApi.connect', 'Connect a shipper')}</button>
            <GuideButtons size="sm" primary={uiLang}
              onSave={(lang) => saveGuide({ lang, info, shipper: t('shipperApi.sample_name', 'Your shipper') })} />
          </div>
          <span className="intg-docs-way-note">{t('shipperApi.sample_note', 'The guide buttons save a sample, without a key, so you can read it first.')}</span>
        </section>
        <section className="intg-card intg-docs-way">
          <span className="intg-docs-way-icon is-navy"><Building width={20} height={20} aria-hidden="true" /></span>
          <h4>{t('shipperApi.way_company', 'Your own systems')}</h4>
          <p>{t('shipperApi.way_company_desc', 'Your ERP, Zoho or a website you run. A company key works with all your orders and can send them for any shipper with client_id.')}</p>
          <div className="intg-docs-way-actions">
            <button type="button" className="module-btn module-btn-outline on-light intg-btn-sm" onClick={onOpenKeys}><Key width={14} height={14} aria-hidden="true" /> {t('shipperApi.go_keys', 'Make a company key')}</button>
          </div>
        </section>
      </div>

      <div className="intg-docs-top">
        <section className="intg-card intg-docs-card">
          <h4>{t('integrations.docs.authentication', 'Authentication')}</h4>
          <p className="intg-muted">{t('integrations.docs.auth_desc', 'Include your API key in every request using one of these headers:')}</p>
          <div className="intg-docs-headers" dir="ltr">
            <code className="intg-mono intg-chip-code">X-API-Key: td_XXXXXXXXXXXX</code>
            <span className="intg-muted">{t('common.or', 'or')}</span>
            <code className="intg-mono intg-chip-code">Authorization: Bearer td_XXXXXXXXXXXX</code>
          </div>
          <div className="intg-docs-perms">
            {Object.entries(PERM_META).map(([key, meta]) => (
              <div key={key} className="intg-docs-perm">
                <span className="intg-pill" style={{ background: meta.bg, color: meta.color }}>{t(meta.label)}</span>
                <span>{t(meta.desc, meta.descDefault)}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="intg-card intg-docs-card">
          <h4>{t('integrations.docs.base_url', 'Base URL')}</h4>
          <div className="intg-docs-base" dir="ltr">
            <code className="intg-mono">{API_BASE}</code>
            <button type="button" className="intg-icon-btn" onClick={() => copy(API_BASE, 'base')}
              title={copied === 'base' ? t('common.copied') : t('integrations.docs.copy_base_url', 'Copy base URL')}
              aria-label={copied === 'base' ? t('common.copied') : t('integrations.docs.copy_base_url', 'Copy base URL')}>
              {copied === 'base' ? <Check width={14} height={14} aria-hidden="true" /> : <Copy width={14} height={14} aria-hidden="true" />}
            </button>
          </div>
          <h4 className="intg-docs-h4-gap">{t('integrations.docs.rate_limits', 'Rate Limits')}</h4>
          <p className="intg-muted">{t('integrations.docs.rate_limit_value', '{{count}} requests every {{minutes}} minutes from each IP address', { count: 500, minutes: 15 })}</p>
        </section>
      </div>

      <div className="intg-docs-list">
        {ENDPOINTS.map((ep, idx) => (
          <section key={idx} className="intg-card intg-endpoint">
            <div className="intg-endpoint-head">
              <div className="intg-endpoint-route" dir="ltr">
                <span className={`intg-method m-${ep.method.toLowerCase()}`}>{ep.method}</span>
                <code className="intg-mono">{ep.path}</code>
              </div>
              <span className={`intg-pill ${WHO[ep.who].tone}`}>{WHO[ep.who].label}</span>
            </div>
            <h4>{ep.title}</h4>
            <p className="intg-muted">{ep.desc}</p>
            {ep.params && <p className="intg-endpoint-fields">{t('integrations.docs.params', 'Parameters')}: <span className="intg-mono" dir="ltr">{ep.params}</span></p>}
            {ep.fields && (
              <div className="intg-fgroups">
                {FIELD_GROUPS.map(g => (
                  <div key={g.id} className={`intg-fgroup ${g.tone}`}>
                    <span className="intg-fgroup-label">{g.label}</span>
                    <span className="intg-fgroup-chips" dir="ltr">{g.fields.map(f => <code key={f}>{f}</code>)}</span>
                  </div>
                ))}
                <p className="intg-muted intg-fgroups-note">{t('shipperApi.docs_fee_note', 'A shipper key: the delivery fee comes from your prices for that shipper, and the pickup is their address unless they send another. Your own key: leave delivery_fee out to price from your rules, or send it to set it.')}</p>
              </div>
            )}
            <div className="intg-code-wrap is-dark" dir="ltr">
              <button type="button" className="intg-code-copy is-floating" onClick={() => copy(ep.curl, idx)}
                title={copied === idx ? t('common.copied') : t('integrations.docs.copy_example', 'Copy example')}
                aria-label={copied === idx ? t('common.copied') : `${t('integrations.docs.copy_example', 'Copy example')}: ${ep.method} ${ep.path}`}>
                {copied === idx ? <Check width={13} height={13} aria-hidden="true" /> : <Copy width={13} height={13} aria-hidden="true" />}
              </button>
              <pre className="intg-code" dir="ltr">{ep.curl}</pre>
            </div>
          </section>
        ))}
      </div>
      <Toast toasts={toasts} />
    </div>
  );
}

const TABS = [
  { id: 'shippers', labelKey: 'shipperApi.tab', label: 'Shippers\' systems', icon: Shop },
  { id: 'api-keys', labelKey: 'integrations.api_keys',         icon: Key },
  { id: 'webhooks', labelKey: 'integrations.tab_webhooks',     icon: Network },
  { id: 'log',      labelKey: 'integrations.tab_delivery_log', icon: DataTransferBoth },
  { id: 'docs',     labelKey: 'shipperApi.tab_docs', label: 'API guide', icon: Book },
];
const TAB_IDS = TABS.map(x => x.id);

export default function Integrations() {
  const { t } = useTranslation();
  const { user } = useContext(AuthContext);
  const isAdmin = ['admin', 'superadmin'].includes(user?.role);
  const timeAgo = useTimeAgo();
  // The tab is kept in the address (?tab=webhooks), so a link or a reload opens the same one
  const [params, setParams] = useSearchParams();
  const tab = TAB_IDS.includes(params.get('tab')) ? params.get('tab') : 'shippers';
  const setTab = useCallback((id) => setParams(p => { const n = new URLSearchParams(p); n.set('tab', id); n.delete('connect'); return n; }, { replace: true }), [setParams]);
  const [autoCreateKey, setAutoCreateKey] = useState(false);
  const generateKeyFromGuide = useCallback(() => { setTab('api-keys'); setAutoCreateKey(true); }, [setTab]);
  const autoCreateDone = useCallback(() => setAutoCreateKey(false), []);
  const connectShipper = useCallback(() => setParams(p => { const n = new URLSearchParams(p); n.set('tab', 'shippers'); n.set('connect', '1'); return n; }, { replace: true }), [setParams]);
  const connectOpen = tab === 'shippers' && params.get('connect') === '1';
  const connectClosed = useCallback(() => setParams(p => { const n = new URLSearchParams(p); n.delete('connect'); return n; }, { replace: true }), [setParams]);
  return (
    <div className="page-container intg-page">
      <div className="module-hero">
        <div className="module-hero-left">
          <div className="module-hero-icon"><DataTransferBoth width={24} height={24} aria-hidden="true" /></div>
          <div>
            <h2 className="module-hero-title">{t('integrations.title')}</h2>
            <p className="module-hero-sub">{t('shipperApi.hero_page_sub', 'Connect your shippers\' systems and your own with API keys and status updates')}</p>
          </div>
        </div>
      </div>
      <div className="intg-tabs" role="tablist" aria-label={t('integrations.title')}>
        {TABS.map(item => (
          <button key={item.id} type="button" role="tab" id={`intg-tab-${item.id}`} aria-selected={tab === item.id} aria-controls={`intg-panel-${item.id}`}
            className={`intg-tab${tab === item.id ? ' is-on' : ''}`} onClick={() => setTab(item.id)}>
            <item.icon width={15} height={15} aria-hidden="true" /> {t(item.labelKey, item.label)}
          </button>
        ))}
      </div>
      <div className="intg-tab-body" role="tabpanel" id={`intg-panel-${tab}`} aria-labelledby={`intg-tab-${tab}`}>
        {tab === 'shippers' && <ShippersTab isAdmin={isAdmin} timeAgo={timeAgo} onOpenDocs={() => setTab('docs')} connectOpen={connectOpen} onConnectClosed={connectClosed} />}
        {tab === 'api-keys' && <APIKeysTab autoCreate={autoCreateKey} onAutoCreateDone={autoCreateDone} />}
        {tab === 'webhooks' && <WebhooksTab onOpenDocs={() => setTab('docs')} onGenerateKey={generateKeyFromGuide} />}
        {tab === 'log'      && <DeliveryLogTab />}
        {tab === 'docs'     && <APIDocsTab onConnectShipper={connectShipper} onOpenKeys={() => setTab('api-keys')} />}
      </div>
    </div>
  );
}
