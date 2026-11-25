import { useState, useEffect, useCallback, useMemo, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { isRtlLang } from '../lib/rtl';
import { Plus, EditPencil, Trash, Xmark, Calculator, Notes, Sparks, Flash, Copy, StatsReport,
         NavArrowDown, NavArrowUp, CheckCircle, WarningTriangle, Clock, Filter, MapPin, InfoCircle } from 'iconoir-react';
import { Link } from 'react-router-dom';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import Toast, { useToast } from '../components/Toast';
import useModalA11y from '../hooks/useModalA11y';
import { useConfirm } from '../components/ConfirmDialog';
import ClientSearchSelect from '../components/ClientSearchSelect';
import './Pricing.css';
import ExtraCharges from '../components/pricing/ExtraCharges';

/* ═══════════════════════════════════════════════════════════
   PRICING — Comprehensive delivery pricing management
   ═══════════════════════════════════════════════════════════ */

const ORDER_TYPES  = ['standard', 'express', 'same_day', 'scheduled', 'return'];
const CLIENT_TYPES = ['all', 'individual', 'business', 'vip', 'ecommerce', 'restaurant', 'corporate'];
const DAYS_OF_WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const EMPTY_RULE = {
  name: '', zone_id: '', client_type: 'all', client_id: '', _client: null,
  base_price: '', price_per_km: '', price_per_kg: '',
  min_price: '', max_price: '', cod_fee_pct: '',
  express_surcharge: '', is_active: true, priority: '0', description: '',
};

const EMPTY_SURGE = {
  name: '', day_of_week: '', start_hour: '0', end_hour: '23',
  multiplier: '1.5', zone_id: '', is_active: true,
};

const stripLeadingPlus = (label) => String(label || '').replace(/^\s*\+\s*/, '');

/* ── Rule precedence ─────────────────────────────────────────
   Mirrors POST /pricing/calculate: among ACTIVE rules whose merchant matches (or is
   everyone), whose zone matches (or is "all zones") and whose client type matches
   (or is "all"), a merchant's own rule beats every general one, then a zone-specific
   rule beats an all-zones one, then an exact client type beats "all", then the
   higher priority wins, then the newest rule (highest id). */
const isMerchantRule   = (r) => !!r.client_id;
const isZoneSpecific   = (r) => r.zone_id !== null && r.zone_id !== undefined && r.zone_id !== '' && Number(r.zone_id) !== 0;
const isClientSpecific = (r) => !!r.client_type && r.client_type !== 'all';
const ruleLevel = (r) => (isZoneSpecific(r) ? 2 : 0) + (isClientSpecific(r) ? 1 : 0); // 3 = most specific general rule
const scopeKey  = (r) => `${isMerchantRule(r) ? `m${r.client_id}` : '*'}|${isZoneSpecific(r) ? String(r.zone_id) : '*'}|${isClientSpecific(r) ? r.client_type : '*'}`;
const scopeClass = (r) => (isMerchantRule(r) ? 'prc-scope-merchant' : `prc-scope-${ruleLevel(r)}`);
const byPrecedence = (a, b) =>
  (isMerchantRule(b) - isMerchantRule(a))
  || ruleLevel(b) - ruleLevel(a)
  || (parseInt(b.priority) || 0) - (parseInt(a.priority) || 0)
  || (Number(b.id) || 0) - (Number(a.id) || 0);
const ruleMatches = (r, zoneId, clientType, clientId) =>
  !!r.is_active
  && (!isMerchantRule(r) || String(r.client_id) === String(clientId || ''))
  && (!isZoneSpecific(r) || String(r.zone_id) === String(zoneId || ''))
  && (!isClientSpecific(r) || r.client_type === (clientType || 'all'));

/* API breakdown keys → existing translation keys */
const BREAKDOWN_KEYS = {
  base: 'base_price', distance: 'distance_fee', weight: 'weight_fee',
  express_surcharge: 'express_surcharge', cod_fee: 'cod_fee', surge_multiplier: 'surge_multiplier',
};

export default function Pricing() {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const cur = tenant?.currency || 'AED';
  const isRTL = isRtlLang(i18n.language);
  const { toasts, showToast } = useToast();

  /* ── State ── */
  const [rules, setRules]         = useState([]);
  const [zones, setZones]         = useState([]);
  const [surgeRules, setSurge]    = useState([]);
  const [history, setHistory]     = useState([]);
  const [loading, setLoading]     = useState(true);

  // Active tab: rules | calculator | surge | history
  const [activeTab, setActiveTab] = useState('rules');

  // Rule form
  const [showForm, setShowForm]   = useState(false);
  const [selected, setSelected]   = useState(null);
  const [form, setForm]           = useState({ ...EMPTY_RULE });
  const [error, setError]         = useState('');
  const [saving, setSaving]       = useState(false);
  const [formErrors, setFormErrors] = useState({});

  // Surge form
  const [showSurge, setShowSurge]     = useState(false);
  const [surgeEdit, setSurgeEdit]     = useState(null);
  const [surgeForm, setSurgeForm]     = useState({ ...EMPTY_SURGE });
  const [surgeErr, setSurgeErr]       = useState('');
  const [surgeSaving, setSurgeSaving] = useState(false);

  // Esc closes the top-most modal, focus is trapped and returned to the opener
  const ruleModalRef  = useModalA11y(showForm, () => setShowForm(false), { closeOnEsc: !saving });
  const surgeModalRef = useModalA11y(showSurge, () => setShowSurge(false), { closeOnEsc: !surgeSaving });
  const { confirm, confirmDialog } = useConfirm();
  const [zonesLoadError, setZonesLoadError] = useState(false);

  // Calculator
  const [calcForm, setCalcForm]     = useState({ zone_id: '', weight_kg: '', order_type: 'standard', is_cod: false, cod_amount: '', client_type: 'all', client_id: '', _client: null, distance_km: '', order_subtotal: '' });
  const [calcResult, setCalcResult] = useState(null);
  const [calcLoading, setCalcLoading] = useState(false);
  const [calcError, setCalcError]   = useState('');
  const [calcInput, setCalcInput]   = useState(null); // zone/client the shown result was calculated for

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkLoading, setBulkLoading] = useState(false);

  // Filter
  const [filterZone, setFilterZone]       = useState('');
  const [filterClient, setFilterClient]   = useState('');
  const [filterActive, setFilterActive]   = useState('');
  const [sortBy, setSortBy]               = useState('priority'); // priority | precedence

  /* ── Fetch ── */
  const fetchAll = useCallback(() => {
    setLoading(true);
    Promise.all([
      api.get('/pricing').then(r => {
        if (r.success) setRules(r.data || []);
        else showToast(r.message || t('pricing.load_failed', 'Could not load pricing rules'), 'error');
      }).catch(() => showToast(t('pricing.load_failed', 'Could not load pricing rules'), 'error')),
      api.get('/zones').then(r => {
        if (r?.success) { setZones(r.data || []); setZonesLoadError(false); }
        else setZonesLoadError(true);
      }).catch(() => setZonesLoadError(true)),
      api.get('/pricing/surge').then(r => r.success && setSurge(r.data || [])).catch(() => {}),
      api.get('/pricing/history').then(r => r.success && setHistory(r.data || [])).catch(() => {}),
    ]).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(fetchAll, [fetchAll]);

  const zoneName = (id) => zones.find(z => z.id === id)?.name || (id ? 'Zone ' + id : '\u2014');

  /* ── Filtered rules ── */
  const filteredRules = useMemo(() => {
    const list = rules.filter(r => {
      if (filterZone && String(r.zone_id) !== filterZone) return false;
      if (filterClient && r.client_type !== filterClient) return false;
      if (filterActive === '1' && !r.is_active) return false;
      if (filterActive === '0' && r.is_active) return false;
      return true;
    });
    return sortBy === 'precedence' ? [...list].sort(byPrecedence) : list;
  }, [rules, filterZone, filterClient, filterActive, sortBy]);

  /* Active rules that share exactly the same zone + client scope — only one of them is ever applied */
  const overlaps = useMemo(() => {
    const groups = {};
    rules.filter(r => r.is_active).forEach(r => { (groups[scopeKey(r)] = groups[scopeKey(r)] || []).push(r); });
    const out = {};
    Object.values(groups).forEach(g => {
      if (g.length < 2) return;
      g.forEach(r => { out[r.id] = g.filter(o => o.id !== r.id); });
    });
    return out;
  }, [rules]);

  const scopeLabel = (r) => {
    if (isMerchantRule(r)) return isZoneSpecific(r) ? t('pricing.scope.merchant_zone', 'Merchant + zone') : t('pricing.scope.merchant', 'Merchant, all zones');
    const lvl = ruleLevel(r);
    return lvl === 3 ? t('pricing.scope.zone_client', 'Zone + client')
      : lvl === 2 ? t('pricing.scope.zone', 'Zone-specific')
      : lvl === 1 ? t('pricing.scope.client', 'Client-specific')
      : t('pricing.scope.fallback', 'Fallback');
  };
  const scopeHint = (r) => {
    if (isMerchantRule(r)) return t('pricing.scope.merchant_hint', 'Only for {{name}}: used before every general rule', { name: r.client_company || r.client_name || t('pricing.this_merchant', 'this merchant') });
    const lvl = ruleLevel(r);
    return lvl === 3 ? t('pricing.scope.zone_client_hint', 'Most specific: used for this zone and this client type')
      : lvl === 2 ? t('pricing.scope.zone_hint', 'Used for this zone when no rule targets the client type')
      : lvl === 1 ? t('pricing.scope.client_hint', 'Used for this client type in zones without their own rule')
      : t('pricing.scope.fallback_hint', 'Least specific: used when no other rule matches');
  };

  /* ── Rule CRUD ── */
  const openNew = () => { setSelected(null); setForm({ ...EMPTY_RULE }); setError(''); setFormErrors({}); setShowForm(true); };
  const openEdit = (r) => {
    setSelected(r);
    setForm({
      name: r.name || '',
      zone_id: r.zone_id || '',
      client_type: r.client_type || 'all',
      client_id: r.client_id || '',
      _client: r.client_id ? { id: r.client_id, full_name: r.client_name, company_name: r.client_company } : null,
      base_price: r.base_price ?? '',
      price_per_km: r.price_per_km ?? '',
      price_per_kg: r.price_per_kg ?? '',
      min_price: r.min_price ?? '',
      max_price: r.max_price ?? '',
      cod_fee_pct: r.cod_fee_pct ?? '',
      express_surcharge: r.express_surcharge ?? '',
      is_active: r.is_active ?? true,
      priority: r.priority ?? '0',
      description: r.description ?? '',
    });
    setError(''); setFormErrors({}); setShowForm(true);
  };

  const validateForm = () => {
    const errs = {};
    if (!form.name.trim()) errs.name = t('pricing.validation.name_required', { defaultValue: 'Name is required' });
    const minP = parseFloat(form.min_price) || 0;
    const maxP = parseFloat(form.max_price) || 500;
    if (minP > maxP) errs.min_price = t('pricing.validation.min_exceeds_max', { defaultValue: 'Min cannot exceed max' });
    const codPct = parseFloat(form.cod_fee_pct) || 0;
    if (codPct < 0 || codPct > 100) errs.cod_fee_pct = t('pricing.validation.cod_range', { defaultValue: 'Must be 0-100%' });
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;
    setSaving(true); setError('');
    const { _client, ...payload } = form;
    payload.client_id = form.client_id ? parseInt(form.client_id, 10) : null;
    if (payload.client_id) payload.client_type = 'all';
    ['base_price','price_per_km','price_per_kg','min_price','max_price','cod_fee_pct','express_surcharge'].forEach(k => {
      if (payload[k] === '' || payload[k] == null) payload[k] = 0;
      else payload[k] = parseFloat(payload[k]) || 0;
    });
    payload.priority = parseInt(payload.priority) || 0;
    try {
      const res = selected
        ? await api.put('/pricing/' + selected.id, payload)
        : await api.post('/pricing', payload);
      if (res?.success) {
        setShowForm(false);
        showToast(selected ? t('pricing.toast_updated', 'Pricing rule updated') : t('pricing.toast_created', 'Pricing rule created'));
        fetchAll();
      } else {
        setError(res?.message || t('pricing.save_failed'));
      }
    } catch {
      setError(t('pricing.network_error', 'Network error — please try again'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (rule) => {
    const ok = await confirm({
      title: t('pricing.delete_title', 'Delete pricing rule?'),
      message: t('pricing.delete_confirm_named', { name: rule.name, defaultValue: 'Delete the pricing rule “{{name}}”? This cannot be undone.' }),
      confirmLabel: t('common.delete', 'Delete'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await api.delete('/pricing/' + rule.id);
      if (!res?.success) { showToast(res?.message || t('pricing.delete_failed', 'Failed to delete the rule'), 'error'); return; }
      setSelectedIds(prev => prev.filter(x => x !== rule.id));
      showToast(t('pricing.toast_deleted', 'Pricing rule deleted'));
      fetchAll();
    } catch {
      showToast(t('pricing.delete_failed', 'Failed to delete the rule'), 'error');
    }
  };

  const handleDuplicate = async (rule) => {
    try {
      const res = await api.post('/pricing/duplicate/' + rule.id);
      if (!res?.success) { showToast(res?.message || t('pricing.duplicate_failed', 'Failed to duplicate the rule'), 'error'); return; }
      // Copies are created inactive so they never compete with the original
      showToast(t('pricing.toast_duplicated', 'Copy created (inactive) — edit it, then activate it'));
      fetchAll();
    } catch {
      showToast(t('pricing.duplicate_failed', 'Failed to duplicate the rule'), 'error');
    }
  };

  /* ── Bulk actions ── */
  const toggleSelectAll = () => {
    if (selectedIds.length === filteredRules.length) setSelectedIds([]);
    else setSelectedIds(filteredRules.map(r => r.id));
  };
  const toggleSelect = (id) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };
  const handleBulkToggle = async (activate) => {
    if (!selectedIds.length) return;
    setBulkLoading(true);
    try {
      const res = await api.post('/pricing/bulk-toggle', { ids: selectedIds, is_active: activate });
      if (res?.success) {
        showToast(activate
          ? t('pricing.toast_bulk_activated', { count: selectedIds.length, defaultValue: '{{count}} rules activated' })
          : t('pricing.toast_bulk_deactivated', { count: selectedIds.length, defaultValue: '{{count}} rules deactivated' }));
        setSelectedIds([]);
        fetchAll();
      } else {
        showToast(res?.message || t('pricing.bulk_failed', 'Failed to update the selected rules'), 'error');
      }
    } catch {
      showToast(t('pricing.bulk_failed', 'Failed to update the selected rules'), 'error');
    } finally {
      setBulkLoading(false);
    }
  };

  /* ── Surge CRUD ── */
  const openNewSurge = () => { setSurgeEdit(null); setSurgeForm({ ...EMPTY_SURGE }); setSurgeErr(''); setShowSurge(true); };
  const openEditSurge = (s) => {
    setSurgeEdit(s);
    setSurgeForm({
      name: s.name || '', day_of_week: s.day_of_week ?? '',
      start_hour: s.start_hour ?? '0', end_hour: s.end_hour ?? '23',
      multiplier: s.multiplier ?? '1.5', zone_id: s.zone_id || '', is_active: s.is_active ?? true,
    });
    setSurgeErr(''); setShowSurge(true);
  };
  const handleSurgeSubmit = async (e) => {
    e.preventDefault();
    setSurgeSaving(true); setSurgeErr('');
    const payload = { ...surgeForm };
    payload.day_of_week = payload.day_of_week === '' ? null : parseInt(payload.day_of_week);
    payload.start_hour  = parseInt(payload.start_hour) || 0;
    payload.end_hour    = parseInt(payload.end_hour)   || 23;
    payload.multiplier  = parseFloat(payload.multiplier) || 1.5;
    try {
      const res = surgeEdit
        ? await api.put('/pricing/surge/' + surgeEdit.id, payload)
        : await api.post('/pricing/surge', payload);
      if (res?.success) {
        setShowSurge(false);
        showToast(surgeEdit ? t('pricing.toast_surge_updated', 'Surge rule updated') : t('pricing.toast_surge_created', 'Surge rule created'));
        fetchAll();
      } else {
        setSurgeErr(res?.message || t('pricing.save_failed'));
      }
    } catch {
      setSurgeErr(t('pricing.network_error', 'Network error — please try again'));
    } finally {
      setSurgeSaving(false);
    }
  };
  const handleSurgeDelete = async (surge) => {
    const ok = await confirm({
      title: t('pricing.delete_surge_title', 'Delete surge rule?'),
      message: t('pricing.delete_surge_confirm', { name: surge.name, defaultValue: 'Delete the surge rule “{{name}}”? This cannot be undone.' }),
      confirmLabel: t('common.delete', 'Delete'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await api.delete('/pricing/surge/' + surge.id);
      if (!res?.success) { showToast(res?.message || t('pricing.delete_failed', 'Failed to delete the rule'), 'error'); return; }
      showToast(t('pricing.toast_surge_deleted', 'Surge rule deleted'));
      fetchAll();
    } catch {
      showToast(t('pricing.delete_failed', 'Failed to delete the rule'), 'error');
    }
  };

  /* ── Calculator ── */
  const handleCalculate = async (e) => {
    e.preventDefault();
    setCalcLoading(true); setCalcResult(null); setCalcError('');
    const payload = {
      zone_id: calcForm.zone_id || null,
      order_type: calcForm.order_type,
      weight_kg: parseFloat(calcForm.weight_kg) || 0,
      cod_amount: calcForm.is_cod ? (parseFloat(calcForm.cod_amount) || 0) : 0,
      client_type: calcForm.client_type,
      client_id: calcForm.client_id || null,
      distance_km: parseFloat(calcForm.distance_km) || 0,
      order_subtotal: parseFloat(calcForm.order_subtotal) || 0,
    };
    try {
      const res = await api.post('/pricing/calculate', payload);
      if (res?.success) {
        setCalcResult(res.data);
        setCalcInput({ zone_id: payload.zone_id, client_type: payload.client_type, client_id: payload.client_id, _client: calcForm._client });
      } else {
        setCalcError(res?.message || t('pricing.calc_failed', 'Could not calculate the price — please try again'));
      }
    } catch {
      setCalcError(t('pricing.calc_failed', 'Could not calculate the price — please try again'));
    } finally {
      setCalcLoading(false);
    }
  };

  /* Which rule the calculator applied, why, and which other rules also matched */
  const calcExplain = useMemo(() => {
    if (!calcResult || !calcInput) return null;
    const candidates = rules.filter(r => ruleMatches(r, calcInput.zone_id, calcInput.client_type, calcInput.client_id)).sort(byPrecedence);
    let applied = calcResult.rule_id ? rules.find(r => String(r.id) === String(calcResult.rule_id)) : null;
    let likely = false;
    if (!applied && calcResult.rule_name && calcResult.rule_name !== 'Default') {
      // Older API without rule_id: best guess from the rules on screen
      applied = candidates.find(r => r.name === calcResult.rule_name) || candidates[0] || null;
      likely = !!applied;
    }
    const others = applied ? candidates.filter(r => r.id !== applied.id) : [];
    return { applied, likely, others, usedDefault: !applied && !calcResult.rule_id && (!calcResult.rule_name || calcResult.rule_name === 'Default') };
  }, [calcResult, calcInput, rules]);

  const loseReason = (winner, r) => {
    if (isMerchantRule(winner) && !isMerchantRule(r)) return t('pricing.why.merchant_first', 'the merchant’s own fee comes first');
    if (isZoneSpecific(winner) && !isZoneSpecific(r)) return t('pricing.why.less_specific_zone', 'applies to all zones');
    if (isClientSpecific(winner) && !isClientSpecific(r)) return t('pricing.why.less_specific_client', 'applies to all client types');
    return t('pricing.why.same_scope', 'same zone and client type — overlaps');
  };

  const openNewFromCalc = () => {
    setSelected(null);
    setForm({ ...EMPTY_RULE, zone_id: calcInput?.zone_id || '', client_type: calcInput?.client_type || 'all',
      client_id: calcInput?.client_id || '', _client: calcInput?._client || null });
    setError(''); setFormErrors({}); setShowForm(true);
  };

  /* ── Live preview in form ── */
  const livePreview = useMemo(() => {
    const bp = parseFloat(form.base_price) || 0;
    const ppkm = parseFloat(form.price_per_km) || 0;
    const ppkg = parseFloat(form.price_per_kg) || 0;
    const cod = parseFloat(form.cod_fee_pct) || 0;
    const expr = parseFloat(form.express_surcharge) || 0;
    // Example: 5km, 3kg, express, 100 AED COD
    const exampleFee = bp + (ppkm * 5) + (ppkg * 3) + expr + (100 * cod / 100);
    return Math.round(exampleFee * 100) / 100;
  }, [form.base_price, form.price_per_km, form.price_per_kg, form.cod_fee_pct, form.express_surcharge]);

  const formatHistoryDetails = (entry) => {
    const raw = entry?.new_value ?? entry?.old_value;
    if (raw == null || raw === '') return '\u2014';

    let parsed = raw;
    if (typeof parsed === 'string') {
      try { parsed = JSON.parse(parsed); }
      catch {
        return parsed.length > 140 ? parsed.slice(0, 140) + '…' : parsed;
      }
    }

    if (typeof parsed !== 'object') return String(parsed);

    const action = entry?.action ? entry.action.split('.')[1] : '';
    const activeLabel = parsed.is_active === true
      ? t('pricing.active_label', { defaultValue: 'Active' })
      : parsed.is_active === false
        ? t('pricing.off_label', { defaultValue: 'Inactive' })
        : null;

    if (action === 'bulk-toggle' || action === 'bulk_toggle') {
      const count = Array.isArray(parsed.ids) ? parsed.ids.length : null;
      if (count != null && activeLabel) return `${count} ${t('pricing.selected', { defaultValue: 'selected' })} • ${activeLabel}`;
      if (count != null) return `${count} ${t('pricing.selected', { defaultValue: 'selected' })}`;
      if (activeLabel) return activeLabel;
    }

    if (parsed.name && activeLabel) return `${parsed.name} • ${activeLabel}`;
    if (parsed.name) return parsed.name;
    if (activeLabel) return activeLabel;
    if (parsed.id) return `#${parsed.id}`;

    const compact = JSON.stringify(parsed);
    return compact.length > 140 ? compact.slice(0, 140) + '…' : compact;
  };

  /* ── Render ── */
  return (
    <div className="prc-page page-container">
      {/* Header */}
      <div className="prc-header">
        <div className="prc-header-left">
          <h2>{t('pricing.title')}</h2>
          <p>{t('pricing.rules_configured', { count: rules.length })}</p>
        </div>
        <div className="prc-header-actions">
          <button className="prc-add-btn" onClick={openNew}>
            <Plus width={16} height={16} />
            {stripLeadingPlus(t('pricing.add_rule'))}
          </button>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="prc-tabs">
        {[
          { key: 'rules', label: t('pricing.tab_rules', { defaultValue: 'Pricing Rules' }), icon: <Notes width={14} height={14} /> },
          { key: 'calculator', label: t('pricing.tab_calculator', { defaultValue: 'Calculator' }), icon: <Calculator width={14} height={14} /> },
          { key: 'surge', label: t('pricing.tab_surge', { defaultValue: 'Surge Pricing' }), icon: <Flash width={14} height={14} /> },
          { key: 'history', label: t('pricing.tab_history', { defaultValue: 'History' }), icon: <Clock width={14} height={14} /> },
        ].map(tab => (
          <button key={tab.key}
            className={'prc-tab ' + (activeTab === tab.key ? 'prc-tab-active' : '')}
            onClick={() => setActiveTab(tab.key)}>
            {tab.icon} {tab.label}
            {tab.key === 'surge' && surgeRules.length > 0 && <span className="prc-tab-badge">{surgeRules.length}</span>}
          </button>
        ))}
      </div>

      {/* Rules Tab: the extra charges first (release 1.6c, Figma E1), then the rules */}
      {activeTab === 'rules' && (
        <div className="prc-rules-section">
          <ExtraCharges />
          {/* Filters + Bulk actions */}
          <div className="prc-toolbar">
            <div className="prc-filters">
              <div className="prc-filter-item">
                <Filter width={13} height={13} />
                <select value={filterZone} onChange={e => setFilterZone(e.target.value)}>
                  <option value="">{t('pricing.filter_all_zones', { defaultValue: 'All Zones' })}</option>
                  {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
                </select>
              </div>
              <div className="prc-filter-item">
                <select value={filterClient} onChange={e => setFilterClient(e.target.value)}>
                  <option value="">{t('pricing.filter_all_clients', { defaultValue: 'All Client Types' })}</option>
                  {CLIENT_TYPES.map(ct => <option key={ct} value={ct}>{t('pricing.client_types.' + ct, { defaultValue: ct })}</option>)}
                </select>
              </div>
              <div className="prc-filter-item">
                <select value={filterActive} onChange={e => setFilterActive(e.target.value)}>
                  <option value="">{t('pricing.filter_all_status', { defaultValue: 'All Status' })}</option>
                  <option value="1">{t('pricing.active_label', { defaultValue: 'Active' })}</option>
                  <option value="0">{t('pricing.off_label', { defaultValue: 'Inactive' })}</option>
                </select>
              </div>
              <div className="prc-filter-item">
                <select value={sortBy} onChange={e => setSortBy(e.target.value)} aria-label={t('pricing.sort_label', 'Sort rules')}>
                  <option value="priority">{t('pricing.sort_priority', 'Sort: priority')}</option>
                  <option value="precedence">{t('pricing.sort_precedence', 'Sort: which rule wins first')}</option>
                </select>
              </div>
            </div>
            {selectedIds.length > 0 && (
              <div className="prc-bulk-actions">
                <span className="prc-bulk-count">{selectedIds.length} {t('pricing.selected', { defaultValue: 'selected' })}</span>
                <button className="prc-bulk-btn prc-bulk-activate" onClick={() => handleBulkToggle(true)} disabled={bulkLoading}>
                  <CheckCircle width={13} height={13} /> {t('pricing.activate', { defaultValue: 'Activate' })}
                </button>
                <button className="prc-bulk-btn prc-bulk-deactivate" onClick={() => handleBulkToggle(false)} disabled={bulkLoading}>
                  <Xmark width={13} height={13} /> {t('pricing.deactivate', { defaultValue: 'Deactivate' })}
                </button>
              </div>
            )}
          </div>

          <details className="prc-precedence-help">
            <summary><InfoCircle width={14} height={14} /> {t('pricing.precedence.title', 'Which rule is used for an order?')}</summary>
            <ol>
              <li>{t('pricing.precedence.step1', 'Only active rules for the order’s zone (or “All Zones”) and client type (or “All Clients”) are considered.')}</li>
              <li>{t('pricing.precedence.step_merchant', 'A merchant’s own fee comes first: their rule for the zone, then their rule for all zones.')}</li>
              <li>{t('pricing.precedence.step2', 'A rule for the specific zone beats an “All Zones” rule.')}</li>
              <li>{t('pricing.precedence.step3', 'Then a rule for the exact client type beats an “All Clients” rule.')}</li>
              <li>{t('pricing.precedence.step4', 'Rules with the same zone and client type overlap — keep one of them active, or give the preferred one the higher priority.')}</li>
            </ol>
            <div className="prc-precedence-legend">
              <span className="prc-scope-badge prc-scope-merchant" title={t('pricing.scope.merchant_legend_hint', 'A rule for one merchant')}>
                <span className="prc-scope-bars" aria-hidden="true"><i /><i /><i /></span>{t('pricing.scope.merchant_short', 'Merchant')}
              </span>
              {[3, 2, 1, 0].map(lvl => {
                const sample = { zone_id: lvl >= 2 ? 1 : null, client_type: lvl % 2 ? 'vip' : 'all' };
                return (
                  <span key={lvl} className={`prc-scope-badge prc-scope-${lvl}`} title={scopeHint(sample)}>
                    <span className="prc-scope-bars" aria-hidden="true"><i /><i /><i /></span>{scopeLabel(sample)}
                  </span>
                );
              })}
              <span className="prc-precedence-legend-note">{t('pricing.precedence.legend', 'most specific → least specific')}</span>
            </div>
          </details>

          <div className="prc-rules-card">
            {loading ? (
              <div className="prc-loading"><span className="prc-spinner" /> {t('common.loading')}</div>
            ) : filteredRules.length === 0 ? (
              <div className="prc-empty">
                <div className="prc-empty-icon"><Notes width={32} height={32} /></div>
                <h4>{t('pricing.no_rules')}</h4>
                <p>{t('pricing.no_rules_sub')}</p>
                <button className="prc-add-btn" onClick={openNew} style={{ marginTop: 16 }}>
                  <Plus width={16} height={16} /> {stripLeadingPlus(t('pricing.add_rule'))}
                </button>
              </div>
            ) : (
              <table className="prc-table">
                <thead>
                  <tr style={{ textAlign: isRTL ? 'right' : 'left' }}>
                    <th style={{ width: 36 }}>
                      <input type="checkbox"
                        checked={selectedIds.length === filteredRules.length && filteredRules.length > 0}
                        onChange={toggleSelectAll}
                        aria-label={t('common.select_all', 'Select all')}
                        className="prc-checkbox" />
                    </th>
                    <th>{t('pricing.header_name')}</th>
                    <th>{t('pricing.header_client')}</th>
                    <th>{t('pricing.header_base')}</th>
                    <th>{t('pricing.header_per_km')}</th>
                    <th>{t('pricing.header_per_kg')}</th>
                    <th>{t('pricing.header_cod_pct')}</th>
                    <th>{t('pricing.header_express')}</th>
                    <th>{t('pricing.header_limits')}</th>
                    <th>{t('pricing.header_priority', { defaultValue: 'Priority' })}</th>
                    <th>{t('pricing.header_status')}</th>
                    <th>{t('pricing.header_actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRules.map(rule => (
                    <tr key={rule.id} className={selectedIds.includes(rule.id) ? 'prc-row-selected' : ''}>
                      <td>
                        <input type="checkbox"
                          checked={selectedIds.includes(rule.id)}
                          onChange={() => toggleSelect(rule.id)}
                          aria-label={t('pricing.select_rule', { name: rule.name, defaultValue: 'Select {{name}}' })}
                          className="prc-checkbox" />
                      </td>
                      <td>
                        <div className="prc-rule-name">{rule.name}</div>
                        <div className="prc-rule-zone">
                          {isZoneSpecific(rule) ? (rule.zone_name || zoneName(rule.zone_id)) : t('pricing.all_zones')}
                          <span className={`prc-scope-badge ${scopeClass(rule)}`} title={scopeHint(rule)}>
                            <span className="prc-scope-bars" aria-hidden="true"><i /><i /><i /></span>{scopeLabel(rule)}
                          </span>
                        </div>
                        {rule.description && <div className="prc-rule-desc">{rule.description}</div>}
                        {overlaps[rule.id] && (
                          <div className="prc-overlap-note" title={t('pricing.overlap_hint', 'Only one rule per zone + client type is applied. Deactivate one, or give the preferred one a higher priority.')}>
                            <WarningTriangle width={11} height={11} />
                            {t('pricing.overlaps_with', { names: overlaps[rule.id].map(o => o.name).join(', '), defaultValue: 'Overlaps with {{names}}' })}
                          </div>
                        )}
                      </td>
                      <td>
                        {isMerchantRule(rule) ? (
                          <span className="prc-client-badge prc-merchant-badge" title={rule.client_name || ''}>
                            {rule.client_company || rule.client_name || t('pricing.merchant_removed', 'Removed merchant')}
                          </span>
                        ) : (
                          <span className="prc-client-badge">
                            {t('pricing.client_types.' + (rule.client_type || 'all'), { defaultValue: rule.client_type || 'all' })}
                          </span>
                        )}
                      </td>
                      <td className="prc-fee">{cur} {parseFloat(rule.base_price || 0).toFixed(2)}</td>
                      <td className="prc-fee-secondary">{rule.price_per_km > 0 ? `${cur} ${parseFloat(rule.price_per_km).toFixed(2)}` : '\u2014'}</td>
                      <td className="prc-fee-secondary">{rule.price_per_kg > 0 ? `${cur} ${parseFloat(rule.price_per_kg).toFixed(2)}` : '\u2014'}</td>
                      <td className="prc-fee-secondary">{rule.cod_fee_pct > 0 ? rule.cod_fee_pct + '%' : '\u2014'}</td>
                      <td className="prc-fee-secondary">{rule.express_surcharge > 0 ? `${cur} ${parseFloat(rule.express_surcharge).toFixed(2)}` : '\u2014'}</td>
                      <td className="prc-fee-secondary">
                        {cur} {parseFloat(rule.min_price || 0).toFixed(0)} &ndash; {cur} {parseFloat(rule.max_price || 500).toFixed(0)}
                      </td>
                      <td>
                        <span className="prc-priority-badge">{rule.priority || 0}</span>
                      </td>
                      <td>
                        <span className={'prc-badge ' + (rule.is_active ? 'prc-badge-active' : 'prc-badge-inactive')}>
                          {rule.is_active ? t('pricing.active_label') : t('pricing.off_label')}
                        </span>
                      </td>
                      <td>
                        <div className="prc-actions">
                          <button className="prc-act-btn" onClick={() => openEdit(rule)} title={t('common.edit', { defaultValue: 'Edit' })} aria-label={t('common.edit', { defaultValue: 'Edit' })}>
                            <EditPencil width={13} height={13} />
                          </button>
                          <button className="prc-act-btn" onClick={() => handleDuplicate(rule)} title={t('pricing.duplicate', { defaultValue: 'Duplicate' })} aria-label={t('pricing.duplicate', { defaultValue: 'Duplicate' })}>
                            <Copy width={13} height={13} />
                          </button>
                          <button className="prc-act-btn delete" onClick={() => handleDelete(rule)} title={t('common.delete', { defaultValue: 'Delete' })} aria-label={t('common.delete', { defaultValue: 'Delete' })}>
                            <Trash width={13} height={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Calculator Tab */}
      {activeTab === 'calculator' && (
        <div className="prc-calc-full">
          <div className="prc-calc-grid">
            <div className="prc-calc-card prc-calc-main">
              <div className="prc-calc-header">
                <div className="prc-calc-icon"><Calculator width={20} height={20} /></div>
                <h3>{t('pricing.price_calculator')}</h3>
              </div>
              <div className="prc-calc-body">
                <form onSubmit={handleCalculate}>
                  <div className="prc-calc-field">
                    <label htmlFor="prc-calc-zone">{t('pricing.zone_label')} {zones.length > 0 && <span style={{ color: '#ef4444' }}>*</span>}</label>
                    {!loading && zonesLoadError && zones.length === 0 ? (
                      <div className="prc-calc-empty-zone" role="alert">
                        <WarningTriangle width={16} height={16} />
                        <div>
                          <strong>{t('pricing.zones_load_failed_title', 'Couldn’t load your zones')}</strong>
                          <p>{t('pricing.zones_load_failed_body', 'The zone list didn’t load, so the calculator can’t offer zones right now.')}</p>
                          <button type="button" className="prc-calc-empty-link" onClick={fetchAll}>
                            {t('common.retry', 'Retry')}
                          </button>
                        </div>
                      </div>
                    ) : !loading && zones.length === 0 ? (
                      <div className="prc-calc-empty-zone" role="status">
                        <MapPin width={16} height={16} />
                        <div>
                          <strong>{t('pricing.no_zones_title', 'Create a zone first')}</strong>
                          <p>{t('pricing.no_zones_body', 'The calculator prices orders per delivery zone and you have none yet. Until you add one, only rules for “All Zones” are used.')}</p>
                          <Link to="/zones" className="prc-calc-empty-link">
                            <Plus width={13} height={13} /> {t('pricing.create_zone_link', 'Create a zone')}
                          </Link>
                        </div>
                      </div>
                    ) : (
                      <select id="prc-calc-zone" required value={calcForm.zone_id} onChange={e => setCalcForm(f => ({ ...f, zone_id: e.target.value }))}>
                        <option value="">{t('pricing.select_zone')}</option>
                        {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
                      </select>
                    )}
                  </div>

                  <div className="prc-calc-row">
                    <div className="prc-calc-field">
                      <label>{t('pricing.order_type')}</label>
                      <select value={calcForm.order_type} onChange={e => setCalcForm(f => ({ ...f, order_type: e.target.value }))}>
                        {ORDER_TYPES.map(ot => <option key={ot} value={ot}>{t('pricing.types.' + ot, { defaultValue: ot })}</option>)}
                      </select>
                    </div>
                    <div className="prc-calc-field">
                      <label>{t('pricing.client_type_label')}</label>
                      <select value={calcForm.client_type} onChange={e => setCalcForm(f => ({ ...f, client_type: e.target.value }))}>
                        {CLIENT_TYPES.map(ct => <option key={ct} value={ct}>{t('pricing.client_types.' + ct, { defaultValue: ct })}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="prc-calc-field" style={{ marginTop: 12 }}>
                    <label htmlFor="prc-calc-merchant">{t('pricing.calc_merchant', 'Merchant (optional)')}</label>
                    <ClientSearchSelect id="prc-calc-merchant" value={calcForm.client_id} selected={calcForm._client}
                      onChange={(id, c) => setCalcForm(f => ({ ...f, client_id: id, _client: c }))}
                      emptyLabel={t('pricing.merchant_any', 'Any merchant')} />
                  </div>

                  <div className="prc-calc-row">
                    <div className="prc-calc-field">
                      <label>{t('pricing.weight_kg')} <span style={{ color: '#ef4444' }}>*</span></label>
                      <input required type="number" step="0.1" min="0" value={calcForm.weight_kg}
                        onChange={e => setCalcForm(f => ({ ...f, weight_kg: e.target.value }))}
                        placeholder="0.0" />
                    </div>
                    <div className="prc-calc-field">
                      <label>{t('pricing.distance_km')}</label>
                      <input type="number" step="0.1" min="0" value={calcForm.distance_km}
                        onChange={e => setCalcForm(f => ({ ...f, distance_km: e.target.value }))}
                        placeholder="0.0" />
                    </div>
                  </div>

                  <div className="prc-calc-field">
                    <label>{t('pricing.order_subtotal', { defaultValue: 'Order Subtotal (for free delivery check)' })}</label>
                    <input type="number" step="0.01" min="0" value={calcForm.order_subtotal}
                      onChange={e => setCalcForm(f => ({ ...f, order_subtotal: e.target.value }))}
                      placeholder="0.00" />
                  </div>

                  <label className="prc-cod-check">
                    <input type="checkbox" checked={calcForm.is_cod}
                      onChange={e => setCalcForm(f => ({ ...f, is_cod: e.target.checked }))} />
                    <span>{t('pricing.cash_on_delivery')}</span>
                  </label>

                  {calcForm.is_cod && (
                    <div className="prc-calc-field">
                      <label>{t('pricing.cod_amount_label', { cur, defaultValue: `COD Amount (${cur})` })}</label>
                      <input type="number" min="0" step="0.01" value={calcForm.cod_amount}
                        onChange={e => setCalcForm(f => ({ ...f, cod_amount: e.target.value }))}
                        placeholder="0.00" />
                    </div>
                  )}

                  <button type="submit" className="prc-calc-btn" disabled={calcLoading}>
                    {calcLoading ? t('pricing.calculating') : t('pricing.calculate_price')}
                  </button>
                </form>
              </div>
            </div>

            <div className="prc-calc-result-panel">
              {calcError ? (
                <div className="prc-calc-placeholder prc-calc-error" role="alert">
                  <WarningTriangle width={36} height={36} />
                  <p>{calcError}</p>
                </div>
              ) : calcResult ? (
                <div className="prc-calc-result">
                  <div className="prc-calc-result-top">
                    <div className="prc-calc-result-label">{t('pricing.estimated_price')}</div>
                    {calcResult.free_delivery ? (
                      <div className="prc-calc-result-free">{t('pricing.free_delivery', { defaultValue: 'FREE DELIVERY' })} <Sparks width={16} height={16} /></div>
                    ) : (
                      <div className="prc-calc-result-value">
                        {cur} {parseFloat(calcResult.estimated_fee || 0).toFixed(2)}
                      </div>
                    )}
                    {calcResult.rule_name && !calcExplain?.applied && !calcExplain?.usedDefault && (
                      <div className="prc-calc-rule-used">
                        {t('pricing.rule_used', { defaultValue: 'Rule applied: ' })}<strong>{calcResult.rule_name}</strong>
                      </div>
                    )}
                  </div>
                  {calcExplain?.applied && (
                    <div className="prc-calc-why">
                      <div className="prc-calc-why-head">
                        <span className="prc-calc-why-label">
                          {calcExplain.likely
                            ? t('pricing.why.likely_match', 'Likely match')
                            : t('pricing.why.matched_rule', 'Rule applied')}
                        </span>
                        <strong>{calcExplain.applied.name}</strong>
                        <span className={`prc-scope-badge ${scopeClass(calcExplain.applied)}`} title={scopeHint(calcExplain.applied)}>
                          <span className="prc-scope-bars" aria-hidden="true"><i /><i /><i /></span>{scopeLabel(calcExplain.applied)}
                        </span>
                      </div>
                      <ul className="prc-calc-why-list">
                        <li>
                          <CheckCircle width={12} height={12} />
                          {isZoneSpecific(calcExplain.applied)
                            ? t('pricing.why.zone_specific', { zone: calcExplain.applied.zone_name || zoneName(calcExplain.applied.zone_id), defaultValue: 'Set for zone {{zone}}' })
                            : t('pricing.why.zone_all', 'Applies to all zones (no rule for this zone won)')}
                        </li>
                        <li>
                          <CheckCircle width={12} height={12} />
                          {isClientSpecific(calcExplain.applied)
                            ? t('pricing.why.client_specific', { client: t('pricing.client_types.' + calcExplain.applied.client_type, { defaultValue: calcExplain.applied.client_type }), defaultValue: 'Set for {{client}} clients' })
                            : t('pricing.why.client_all', 'Applies to all client types')}
                        </li>
                        <li>
                          <CheckCircle width={12} height={12} />
                          {t('pricing.why.priority', { priority: calcExplain.applied.priority || 0, defaultValue: 'Priority {{priority}}' })}
                        </li>
                      </ul>
                      {calcExplain.others.length > 0 && (
                        <div className="prc-calc-why-others">
                          <div className="prc-calc-why-others-title">{t('pricing.why.also_matched', 'Also matched, not used:')}</div>
                          {calcExplain.others.slice(0, 5).map(r => (
                            <div key={r.id} className="prc-calc-why-other">
                              <span>{r.name}</span>
                              <span className="prc-calc-why-reason">{loseReason(calcExplain.applied, r)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {calcExplain?.usedDefault && (
                    <div className="prc-calc-why prc-calc-why-default">
                      <div className="prc-calc-why-head">
                        <WarningTriangle width={14} height={14} />
                        <strong>{t('pricing.why.no_rule_title', 'No rule matched — default fee used')}</strong>
                      </div>
                      <p>{t('pricing.why.no_rule_body', 'No active rule covers this zone and client type. Add a rule for this zone, or one for “All Zones”.')}</p>
                      <button type="button" className="prc-calc-empty-link" onClick={openNewFromCalc}>
                        <Plus width={13} height={13} /> {t('pricing.why.add_rule', 'Add a rule for this case')}
                      </button>
                    </div>
                  )}
                  {calcResult.breakdown && (
                    <div className="prc-calc-breakdown">
                      <div className="prc-calc-breakdown-divider" />
                      <div className="prc-calc-breakdown-title">{t('pricing.breakdown_title', { defaultValue: 'Price Breakdown' })}</div>
                      {Object.entries(calcResult.breakdown)
                        .filter(([k, v]) => typeof v === 'number' && v > 0 && !k.endsWith('_km') && !k.endsWith('_kg'))
                        .map(([k, v]) => (
                        <div key={k} className="prc-calc-breakdown-row">
                          <span>{t('pricing.breakdown.' + (BREAKDOWN_KEYS[k] || k), { defaultValue: k.replace(/_/g, ' ') })}</span>
                          <span>{k === 'surge_multiplier' ? '\u00d7' + v : `${cur} ${v.toFixed(2)}`}</span>
                        </div>
                      ))}
                      {calcResult.breakdown.min_applied && (
                        <div className="prc-calc-breakdown-note">
                          <WarningTriangle width={12} height={12} /> {t('pricing.min_applied', { defaultValue: 'Minimum price applied' })}
                        </div>
                      )}
                      {calcResult.breakdown.max_applied && (
                        <div className="prc-calc-breakdown-note">
                          <WarningTriangle width={12} height={12} /> {t('pricing.max_applied', { defaultValue: 'Maximum price cap applied' })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="prc-calc-placeholder">
                  <Calculator width={40} height={40} />
                  <p>{t('pricing.calc_placeholder', { defaultValue: 'Fill in the form and click Calculate to see the estimated delivery price' })}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Surge Tab */}
      {activeTab === 'surge' && (
        <div className="prc-surge-section">
          <div className="prc-surge-header">
            <h3><Flash width={16} height={16} /> {t('pricing.surge_title')}</h3>
            <button className="prc-add-btn" onClick={openNewSurge} style={{ fontSize: '0.8rem', padding: '8px 16px' }}>
              <Plus width={14} height={14} />
              {stripLeadingPlus(t('pricing.add_surge'))}
            </button>
          </div>
          <div className="prc-surge-card">
            {surgeRules.length === 0 ? (
              <div className="prc-empty" style={{ padding: '56px 20px' }}>
                <div className="prc-empty-icon"><Flash width={32} height={32} /></div>
                <h4>{t('pricing.no_surge')}</h4>
                <p>{t('pricing.no_surge_sub', { defaultValue: 'Create surge rules to automatically increase prices during peak hours' })}</p>
                <button className="prc-add-btn" onClick={openNewSurge} style={{ marginTop: 16 }}>
                  <Plus width={16} height={16} /> {stripLeadingPlus(t('pricing.add_surge'))}
                </button>
              </div>
            ) : (
              <div className="prc-surge-grid">
                {surgeRules.map(s => (
                  <div className={'prc-surge-item ' + (!s.is_active ? 'prc-surge-inactive' : '')} key={s.id}>
                    <div className="prc-surge-actions">
                      <button className="prc-act-btn" onClick={() => openEditSurge(s)}
                        title={t('common.edit', { defaultValue: 'Edit' })} aria-label={t('common.edit', { defaultValue: 'Edit' })}>
                        <EditPencil width={12} height={12} />
                      </button>
                      <button className="prc-act-btn delete" onClick={() => handleSurgeDelete(s)}
                        title={t('common.delete', { defaultValue: 'Delete' })} aria-label={t('common.delete', { defaultValue: 'Delete' })}>
                        <Trash width={12} height={12} />
                      </button>
                    </div>
                    <div className="prc-surge-item-name">{s.name}</div>
                    <div className="prc-surge-item-detail">
                      {s.day_of_week != null ? DAYS_OF_WEEK[s.day_of_week] : t('pricing.every_day')} &middot; {String(s.start_hour).padStart(2,'0')}:00 &ndash; {String(s.end_hour).padStart(2,'0')}:00
                    </div>
                    <div className="prc-surge-item-detail">{s.zone_name || (s.zone_id ? zoneName(s.zone_id) : t('pricing.all_zones'))}</div>
                    <div className="prc-surge-bottom">
                      <div className="prc-surge-multiplier">{'\u00d7'}{parseFloat(s.multiplier).toFixed(1)}</div>
                      {!s.is_active && <span className="prc-badge prc-badge-inactive">{t('pricing.off_label')}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* History Tab */}
      {activeTab === 'history' && (
        <div className="prc-history-section">
          <div className="prc-history-card">
            {history.length === 0 ? (
              <div className="prc-empty" style={{ padding: '56px 20px' }}>
                <div className="prc-empty-icon"><Clock width={32} height={32} /></div>
                <h4>{t('pricing.no_history', { defaultValue: 'No pricing changes yet' })}</h4>
                <p>{t('pricing.no_history_sub', { defaultValue: 'All pricing rule changes will be recorded here for audit purposes' })}</p>
              </div>
            ) : (
              <table className="prc-table prc-history-table">
                <thead>
                  <tr style={{ textAlign: isRTL ? 'right' : 'left' }}>
                    <th>{t('pricing.history_date', { defaultValue: 'Date' })}</th>
                    <th>{t('pricing.history_user', { defaultValue: 'User' })}</th>
                    <th>{t('pricing.history_action', { defaultValue: 'Action' })}</th>
                    <th>{t('pricing.history_entity', { defaultValue: 'Entity' })}</th>
                    <th>{t('pricing.history_details', { defaultValue: 'Details' })}</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map(h => (
                    <tr key={h.id}>
                      <td className="prc-fee-secondary">{new Date(h.created_at).toLocaleString()}</td>
                      <td>{h.user_name || 'System'}</td>
                      <td>
                        <span className={'prc-action-badge prc-action-' + (h.action ? h.action.split('.')[1] : 'other')}>
                          {h.action ? h.action.replace('.', ' \u2192 ') : '\u2014'}
                        </span>
                      </td>
                      <td className="prc-fee-secondary">{h.entity_type} #{h.entity_id}</td>
                      <td className="prc-fee-secondary prc-history-details-cell">
                        {formatHistoryDetails(h)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Rule Form Modal */}
      {showForm && (
        <div className="prc-modal-overlay" onClick={(e) => e.target === e.currentTarget && setShowForm(false)}>
          <div className="prc-modal" ref={ruleModalRef} role="dialog" aria-modal="true" aria-labelledby="prc-rule-modal-title">
            <div className="prc-modal-header">
              <h3 id="prc-rule-modal-title">{selected ? t('pricing.edit_rule') : t('pricing.add_pricing_rule')}</h3>
              <button className="prc-modal-close" onClick={() => setShowForm(false)}
                title={t('common.close', 'Close')} aria-label={t('common.close', 'Close')}><Xmark width={16} height={16} /></button>
            </div>
            <div className="prc-modal-body">
              {error && <div className="prc-modal-error" role="alert">{error}</div>}

              {/* Live Preview */}
              <div className="prc-form-preview">
                <div className="prc-form-preview-label">{t('pricing.live_preview', { cur, defaultValue: `Live Preview (5km, 3kg, express, 100 ${cur} COD)` })}</div>
                <div className="prc-form-preview-value">{cur} {livePreview.toFixed(2)}</div>
              </div>

              <form onSubmit={handleSubmit}>
                <div className="prc-form-grid">
                  <div className="prc-form-field">
                    <label>{t('pricing.rule_name')} <span className="req">*</span></label>
                    <input required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                      placeholder={t('pricing.rule_name_placeholder')} className={formErrors.name ? 'prc-input-error' : ''} />
                    {formErrors.name && <span className="prc-field-error">{formErrors.name}</span>}
                  </div>
                  <div className="prc-form-field">
                    <label>{t('pricing.zone_label')}</label>
                    <select value={form.zone_id} onChange={e => setForm(f => ({ ...f, zone_id: e.target.value }))}>
                      <option value="">{t('pricing.all_zones')}</option>
                      {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
                    </select>
                  </div>

                  <div className="prc-form-field">
                    <label>{t('pricing.client_type_label')}</label>
                    <select value={form.client_id ? 'all' : form.client_type} disabled={!!form.client_id}
                      onChange={e => setForm(f => ({ ...f, client_type: e.target.value }))}>
                      {CLIENT_TYPES.map(ct => <option key={ct} value={ct}>{t('pricing.client_types.' + ct, { defaultValue: ct })}</option>)}
                    </select>
                  </div>
                  <div className="prc-form-field full-width">
                    <label htmlFor="prc-rule-merchant">{t('pricing.merchant_label', 'Only for one merchant')}</label>
                    <ClientSearchSelect id="prc-rule-merchant" value={form.client_id} selected={form._client}
                      onChange={(id, c) => setForm(f => ({ ...f, client_id: id, _client: c, ...(id ? { client_type: 'all' } : {}) }))}
                      emptyLabel={t('pricing.merchant_everyone', 'Every merchant')} />
                    <span className="prc-field-hint">{t('pricing.merchant_hint', 'A merchant’s own rule is used before every general rule, whatever their client type.')}</span>
                  </div>
                  <div className="prc-form-field">
                    <label>{t('pricing.base_price')} <span className="req">*</span></label>
                    <input required type="number" step="0.01" min="0" value={form.base_price}
                      onChange={e => setForm(f => ({ ...f, base_price: e.target.value }))} placeholder="15.00" />
                  </div>

                  <div className="prc-form-section">{t('pricing.section_per_unit', { defaultValue: 'Per Unit Charges' })}</div>

                  <div className="prc-form-field">
                    <label>{t('pricing.price_per_km')}</label>
                    <input type="number" step="0.01" min="0" value={form.price_per_km}
                      onChange={e => setForm(f => ({ ...f, price_per_km: e.target.value }))} placeholder="0.00" />
                  </div>
                  <div className="prc-form-field">
                    <label>{t('pricing.price_per_kg')}</label>
                    <input type="number" step="0.01" min="0" value={form.price_per_kg}
                      onChange={e => setForm(f => ({ ...f, price_per_kg: e.target.value }))} placeholder="0.00" />
                  </div>

                  <div className="prc-form-section">{t('pricing.section_surcharges', { defaultValue: 'Surcharges' })}</div>

                  <div className="prc-form-field">
                    <label>{t('pricing.cod_fee_pct_label')}</label>
                    <input type="number" step="0.1" min="0" max="100" value={form.cod_fee_pct}
                      onChange={e => setForm(f => ({ ...f, cod_fee_pct: e.target.value }))} placeholder="0"
                      className={formErrors.cod_fee_pct ? 'prc-input-error' : ''} />
                    {formErrors.cod_fee_pct && <span className="prc-field-error">{formErrors.cod_fee_pct}</span>}
                  </div>
                  <div className="prc-form-field">
                    <label>{t('pricing.express_surcharge')}</label>
                    <input type="number" step="0.01" min="0" value={form.express_surcharge}
                      onChange={e => setForm(f => ({ ...f, express_surcharge: e.target.value }))} placeholder="10.00" />
                  </div>

                  <div className="prc-form-section">{t('pricing.section_limits', { defaultValue: 'Price Limits' })}</div>

                  <div className="prc-form-field">
                    <label>{t('pricing.min_price')}</label>
                    <input type="number" step="0.01" min="0" value={form.min_price}
                      onChange={e => setForm(f => ({ ...f, min_price: e.target.value }))} placeholder="10.00"
                      className={formErrors.min_price ? 'prc-input-error' : ''} />
                    {formErrors.min_price && <span className="prc-field-error">{formErrors.min_price}</span>}
                  </div>
                  <div className="prc-form-field">
                    <label>{t('pricing.max_price')}</label>
                    <input type="number" step="0.01" min="0" value={form.max_price}
                      onChange={e => setForm(f => ({ ...f, max_price: e.target.value }))} placeholder="500.00" />
                  </div>

                  <div className="prc-form-section">{t('pricing.section_advanced', { defaultValue: 'Advanced' })}</div>

                  <div className="prc-form-field">
                    <label>{t('pricing.priority_label', { defaultValue: 'Priority (higher = preferred)' })}</label>
                    <input type="number" step="1" min="0" max="100" value={form.priority}
                      onChange={e => setForm(f => ({ ...f, priority: e.target.value }))} placeholder="0" />
                  </div>
                  <div className="prc-form-field">
                    <label>{t('pricing.description', { defaultValue: 'Description' })}</label>
                    <input value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                      placeholder={t('pricing.description_placeholder', { defaultValue: 'Optional notes about this rule' })} />
                  </div>

                  <div className="prc-form-toggle full-width">
                    <input type="checkbox" id="prc-active" checked={form.is_active}
                      onChange={e => setForm(f => ({ ...f, is_active: e.target.checked }))} />
                    <label htmlFor="prc-active">{t('pricing.rule_active')}</label>
                  </div>
                </div>

                <div className="prc-form-footer">
                  <button type="button" className="prc-form-cancel" onClick={() => setShowForm(false)}>{t('common.cancel')}</button>
                  <button type="submit" className="prc-form-submit" disabled={saving}>
                    {saving ? t('pricing.saving') : selected ? t('common.update') : t('common.create')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Surge Form Modal */}
      {showSurge && (
        <div className="prc-modal-overlay" onClick={(e) => e.target === e.currentTarget && setShowSurge(false)}>
          <div className="prc-modal" style={{ maxWidth: 480 }} ref={surgeModalRef} role="dialog" aria-modal="true" aria-labelledby="prc-surge-modal-title">
            <div className="prc-modal-header">
              <h3 id="prc-surge-modal-title">{surgeEdit ? t('pricing.edit_surge') : t('pricing.add_surge_rule')}</h3>
              <button className="prc-modal-close" onClick={() => setShowSurge(false)}
                title={t('common.close', 'Close')} aria-label={t('common.close', 'Close')}><Xmark width={16} height={16} /></button>
            </div>
            <div className="prc-modal-body">
              {surgeErr && <div className="prc-modal-error" role="alert">{surgeErr}</div>}
              <form onSubmit={handleSurgeSubmit}>
                <div className="prc-form-grid">
                  <div className="prc-form-field full-width">
                    <label>{t('pricing.rule_name')} <span className="req">*</span></label>
                    <input required value={surgeForm.name} onChange={e => setSurgeForm(f => ({ ...f, name: e.target.value }))}
                      placeholder={t('pricing.surge_name_placeholder')} />
                  </div>
                  <div className="prc-form-field">
                    <label>{t('pricing.day_of_week')}</label>
                    <select value={surgeForm.day_of_week} onChange={e => setSurgeForm(f => ({ ...f, day_of_week: e.target.value }))}>
                      <option value="">{t('pricing.every_day')}</option>
                      {DAYS_OF_WEEK.map((d, i) => <option key={i} value={i}>{t('pricing.days.' + d.toLowerCase(), { defaultValue: d })}</option>)}
                    </select>
                  </div>
                  <div className="prc-form-field">
                    <label>{t('pricing.zone_label')}</label>
                    <select value={surgeForm.zone_id} onChange={e => setSurgeForm(f => ({ ...f, zone_id: e.target.value }))}>
                      <option value="">{t('pricing.all_zones')}</option>
                      {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
                    </select>
                  </div>
                  <div className="prc-form-field">
                    <label>{t('pricing.start_hour')}</label>
                    <input type="number" min="0" max="23" value={surgeForm.start_hour}
                      onChange={e => setSurgeForm(f => ({ ...f, start_hour: e.target.value }))} />
                  </div>
                  <div className="prc-form-field">
                    <label>{t('pricing.end_hour')}</label>
                    <input type="number" min="0" max="23" value={surgeForm.end_hour}
                      onChange={e => setSurgeForm(f => ({ ...f, end_hour: e.target.value }))} />
                  </div>
                  <div className="prc-form-field">
                    <label>{t('pricing.multiplier')} <span className="req">*</span></label>
                    <input required type="number" step="0.1" min="1" max="5" value={surgeForm.multiplier}
                      onChange={e => setSurgeForm(f => ({ ...f, multiplier: e.target.value }))} placeholder="1.5" />
                  </div>
                  <div className="prc-form-toggle">
                    <input type="checkbox" id="prc-surge-active" checked={surgeForm.is_active}
                      onChange={e => setSurgeForm(f => ({ ...f, is_active: e.target.checked }))} />
                    <label htmlFor="prc-surge-active">{t('pricing.rule_active')}</label>
                  </div>
                </div>
                <div className="prc-form-footer">
                  <button type="button" className="prc-form-cancel" onClick={() => setShowSurge(false)}>{t('common.cancel')}</button>
                  <button type="submit" className="prc-form-submit" disabled={surgeSaving}>
                    {surgeSaving ? t('pricing.saving') : surgeEdit ? t('common.update') : t('common.create')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {confirmDialog}
      <Toast toasts={toasts} />
    </div>
  );
}
