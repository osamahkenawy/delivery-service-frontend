/**
 * Settings' search and its "to finish" line (release 1.5f; first built in 1.5e as the Overview of Figma H1 211:6895).
 * The owner, Nov 10: "the settings looks horrible and a lot of data and details it makes the tenant not able to use".
 * So the Overview's 12 cards of numbers are gone, and what stays is small:
 *  - SettingsSearch: a search box in the page header. It finds a setting by its name in the page language and opens
 *    its section (and its field when the field has an id), or the setup page it lives on (Areas, Prices, Warehouses,
 *    Integrations).
 *  - SettingsTodo: one slim line of links, only for real gaps (no company phone, no office pin, no logo, VAT on with
 *    no number, no delivery area, no driver pay, this month's orders nearly used up). The full sentence is the
 *    link's tooltip.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Search, Xmark, Globe, Package, SendDiagonal, Wallet, Group, Activity, Page, CreditCard,
} from 'iconoir-react';
import api from '../../lib/api';
import usePlanUsage from '../../hooks/usePlanUsage';
import { SECTIONS, PAGES, sectionOf } from './sections';
import './SettingsHome.css';

export const SECTION_ICONS = {
  company: Globe, orders: Package, messages: SendDiagonal, money: Wallet, team: Group, automation: Activity, labels: Page, plan: CreditCard,
};

// What the search finds: [translation key, English, leaf or page, field id to focus]
const FIND = [
  ['settings.general.company_name', 'Company Name', 'general'],
  ['settings.general.country', 'Country', 'general'],
  ['settings.general.currency', 'Currency', 'general'],
  ['settings.general.timezone', 'Timezone', 'general'],
  ['settings.general.company_phone', 'Company Phone', 'general'],
  ['settings.general.company_email', 'Company Email', 'general'],
  ['settings.general.company_address', 'Company Location', 'general'],
  ['settings.general.company_logos', 'Company Logos', 'general'],
  ['settings.general.default_language', 'Default Language', 'general'],
  ['settings.tax.vat_enabled', 'Enable VAT', 'money'],
  ['settings.tax.vat_rate', 'VAT Rate (%)', 'money'],
  ['settings.tax.vat_trn', 'VAT Registration Number (TRN)', 'money'],
  ['settings.driverEarnings.title', 'Driver Earnings', 'money'],
  ['settings.driverEarnings.pickupLabel', 'Pickup Commission', 'money'],
  ['settings.driverEarnings.codBonus', 'COD Handling Bonus (%)', 'money'],
  ['settings.financial.commission_pct', 'Commission (%)', 'money', 'stg-commission'],
  ['settings.financial.payment_gateway_fee', 'Payment Gateway Fee (%)', 'money', 'stg-gateway'],
  ['settings.financial.payment_terms', 'Invoice payment terms (days)', 'money', 'stg-due-days'],
  ['settings.financial.failed_charge', 'Charge for failed deliveries (%)', 'money', 'stg-failed-charge'],
  ['settings.home.find.max_cod', 'Max cash per stop', 'delivery', 'stg-max-cod'],
  ['settings.delivery.max_weight_pkg', 'Max weight per package (kg)', 'delivery', 'stg-max-weight'],
  // The company promise and the on time aim (release 1.8f-d)
  ['merchantPerformance.co_title', 'Delivery promise', 'delivery', 'stg-promise-kind'],
  ['merchantPerformance.co_goal', 'On time aim (%)', 'delivery', 'stg-goal-on-time'],
  ['settings.delivery.block_out_of_zone', 'Don’t accept orders outside our zones', 'delivery'],
  ['settings.delivery.require_photo_proof', 'Require Photo Proof', 'delivery'],
  ['settings.delivery.require_signature', 'Require Signature', 'delivery'],
  ['settings.tabs.statuses', 'Order statuses', 'statuses'],
  ['settings.categories.title', 'Order Categories', 'categories'],
  ['settings.notifications.order_emails', 'Order emails', 'notifications'],
  ['settings.notifications.replies_to', 'Replies go to', 'notifications'],
  ['settings.notifications.tracking_page', 'Public tracking page', 'notifications'],
  ['settings.tabs.whatsapp', 'WhatsApp', 'whatsapp'],
  ['settings.tabs.wa_messages', 'WhatsApp messages', 'wa_messages'],
  ['settings.users.title', 'Team Members', 'users'],
  ['settings.roles_tab.title', 'Roles & Permissions', 'roles'],
  ['settings.automation.auto_assign', 'Assign new orders automatically', 'automation'],
  ['settings.automation.unassign_minutes', 'Minutes to accept', 'automation'],
  ['settings.automation.alerts', 'Late order alerts', 'automation'],
  ['settings.automation.offline', 'Set drivers offline when their app goes quiet', 'automation'],
  ['settings.labels.label_size', 'Label Size', 'labels'],
  ['settings.labels.show_barcode', 'Barcode', 'labels'],
  ['settings.labels.show_qr', 'QR Code', 'labels'],
  ['settings.labels.show_cod_badge', 'COD Badge', 'labels'],
  ['settings.subscription.current_plan', 'Current plan', 'subscription'],
  ['settings.subscription.manage_billing', 'Manage billing', 'subscription'],
  ['shell.nav.warehouses', 'Warehouses', 'warehouses'],
  ['settings.home.find.pickup_places', 'Pickup places', 'warehouses'],
  ['shell.nav.zones', 'Zones', 'areas'],
  ['shell.nav.pricing', 'Pricing', 'pricing'],
  ['settings.home.find.api_keys', 'API keys', 'integrations'],
  ['settings.home.find.webhooks', 'Webhooks', 'integrations'],
];
const PAGE_LABEL = { warehouses: ['shell.nav.warehouses', 'Warehouses'], areas: ['shell.nav.zones', 'Zones'], pricing: ['shell.nav.pricing', 'Pricing'], integrations: ['shell.nav.integrations', 'Integrations'] };
const fold = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const truthy = (v) => v === true || v === 1 || v === '1' || v === 'true';

/** The search box of the page header. onOpen(leafOrPage, focusId?) */
export function SettingsSearch({ currency = '', onOpen }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const results = useMemo(() => {
    const where = (to) => (PAGES[to] ? t(...PAGE_LABEL[to]) : t(`settings.home.sec.${sectionOf(to)?.id}`));
    const f = fold(q.trim());
    if (!f) return [];
    const seen = new Set();
    return FIND.map(([key, en, to, focus]) => ({ label: t(key, { currency, defaultValue: en }), to, focus }))
      .concat(SECTIONS.map(x => ({ label: t(`settings.home.sec.${x.id}`), to: x.id })))
      .map(r => ({ ...r, where: where(r.to) }))
      .filter(r => fold(r.label).includes(f) || fold(r.where).includes(f))
      .filter(r => { const k = r.label + r.to; if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, 8);
  }, [q, t, currency]);
  const go = (r) => { setQ(''); onOpen?.(r.to, r.focus); };

  return (
    <div className="stgh-search">
      <Search width={16} height={16} aria-hidden="true" />
      <input type="search" value={q} onChange={e => setQ(e.target.value)} aria-label={t('settings.home.search_aria', 'Find a setting')}
        placeholder={t('settings.home.search_aria', 'Find a setting')}
        onKeyDown={e => { if (e.key === 'Enter' && results[0]) go(results[0]); if (e.key === 'Escape') setQ(''); }} />
      {q && <button type="button" className="stgh-clear" onClick={() => setQ('')} aria-label={t('common.clear', 'Clear')}><Xmark width={14} height={14} /></button>}
      {q.trim() && (
        <div className="stgh-results" role="listbox">
          {results.length ? results.map(r => (
            <button key={r.label + r.to} type="button" role="option" aria-selected="false" className="stgh-result" onClick={() => go(r)}>
              <b>{r.label}</b>{r.where && r.where !== r.label ? <span>{r.where}</span> : null}
            </button>
          )) : <div className="stgh-none">{t('settings.home.search_none', { q: q.trim(), defaultValue: 'No setting matches “{{q}}”' })}</div>}
        </div>
      )}
    </div>
  );
}

/** One slim line of what is missing, or nothing. data: GET /settings. onOpen(leafOrPage) */
export function SettingsTodo({ data = {}, onOpen }) {
  const { t } = useTranslation();
  const { planData, usage } = usePlanUsage();
  const [areas, setAreas] = useState(null);
  useEffect(() => {
    let live = true;
    api.get('/zones').then(r => {
      if (live && r?.success && Array.isArray(r.data)) setAreas(r.data.filter(z => z.is_active !== 0 && z.is_active !== false).length);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  const s = data.settings || {};
  const todos = [
    !data.phone && { key: 'phone', to: 'general', text: t('settings.home.todo_short.phone', 'Add the company phone'), why: t('settings.home.todo.phone', 'Add your company phone: orders use it as the sender phone') },
    !(Number(data.company_lat) && Number(data.company_lng)) && { key: 'pin', to: 'general', text: t('settings.home.todo_short.pin', 'Pin your office on the map'), why: t('settings.home.todo.pin', 'Pin your main office on the map: your own orders are picked up and priced from there') },
    !data.logo_url && { key: 'logo', to: 'general', text: t('settings.home.todo_short.logo', 'Add your logo'), why: t('settings.home.todo.logo', 'Add your logo: it shows on labels, invoices and run sheets') },
    truthy(s.vat_enabled) && !String(s.vat_number || '').trim() && { key: 'vat', to: 'money', text: t('settings.home.todo_short.vat', 'Add your VAT number'), why: t('settings.home.todo.vat', 'Add your VAT number so invoices print it') },
    areas === 0 && { key: 'zones', to: 'areas', text: t('settings.home.todo_short.zones', 'Add a delivery area'), why: t('settings.home.todo.zones', 'Add your first delivery area so orders get a zone and a price') },
    !(Number(s.driver_earning_rate) > 0) && { key: 'pay', to: 'money', text: t('settings.home.todo_short.pay', 'Set driver pay'), why: t('settings.home.todo.pay', 'Set what drivers earn: deliveries add no driver earnings yet') },
    planData && usage.orders_pct >= 90 && { key: 'plan', to: 'subscription', text: t('settings.home.todo.plan', { pct: usage.orders_pct, defaultValue: 'You used {{pct}}% of this month’s orders' }), why: '' },
  ].filter(Boolean);
  if (!todos.length) return null;
  return (
    <div className="stgh-todo" role="status">
      <span className="stgh-todo-label">{t('settings.home.todo_short.label', 'To finish')}</span>
      {todos.map(x => (
        <button key={x.key} type="button" className="stgh-todo-link" title={x.why || undefined} onClick={() => onOpen?.(x.to)}>
          <span className="stgh-dot" aria-hidden="true" />{x.text}
        </button>
      ))}
    </div>
  );
}
