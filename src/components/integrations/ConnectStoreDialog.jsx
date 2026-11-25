/**
 * Connect a store (Figma 07a Shopify `518:304`, 07b WooCommerce `518:551`; docs/integrations-2026-11/PLAN.md I-D2 to I-D7).
 * The steps to make the key in the store, the store address and key, who the orders belong to (the company with a
 * pickup place, or one merchant), auto or review, WooCommerce statuses, "bring the last 3 days". One button checks the
 * key and connects (POST /store-integrations); the server says what is wrong in a code (integrationText.js).
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, CheckCircle, Shop } from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';
import { usePickupPlaces } from '../warehouses/pickupPlaces';
import { providerOf } from './catalog';
import { errorText } from './integrationText';

const SHOPIFY_SCOPES = ['read_orders', 'read_merchant_managed_fulfillment_orders', 'write_merchant_managed_fulfillment_orders'];

export function MerchantPicker({ value, onChange }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    const mine = ++seq.current;
    const h = setTimeout(() => {
      api.get('/clients', { params: { lite: 1, limit: 8, search: q.trim() || undefined } })
        .then((r) => { if (mine === seq.current) setList(r?.success && Array.isArray(r.data) ? r.data : []); })
        .catch(() => {});
    }, q ? 250 : 0);
    return () => clearTimeout(h);
  }, [q]);
  const label = (c) => c?.company_name || c?.full_name || `#${c?.id}`;
  return (
    <div className="ig-picker" style={{ position: 'relative' }}>
      <div className="ig-input">
        <span style={{ display: 'inline-flex', alignItems: 'center', paddingInlineStart: 12, color: '#64748b' }}><Shop width={16} height={16} /></span>
        <input value={open ? q : (value ? label(value) : q)} placeholder={t('integ.connect.find_merchant', 'Find a merchant')}
          onFocus={() => { setOpen(true); setQ(''); }} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }} aria-label={t('integ.connect.merchant', 'Merchant')} />
      </div>
      {open && list.length > 0 && (
        <ul role="listbox" style={{ position: 'absolute', insetInline: 0, top: 46, zIndex: 3, margin: 0, padding: 4, listStyle: 'none', background: '#fff',
          border: '1px solid #e3e8ef', borderRadius: 10, boxShadow: '0 12px 28px -8px rgba(11,21,51,.25)', maxHeight: 220, overflowY: 'auto' }}>
          {list.map((c) => (
            <li key={c.id}>
              <button type="button" role="option" aria-selected={value?.id === c.id} onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onChange(c); setOpen(false); setQ(''); }}
                style={{ width: '100%', padding: '8px 10px', border: 0, borderRadius: 8, background: value?.id === c.id ? '#eef3fa' : 'transparent',
                  font: 'inherit', fontSize: 13.5, textAlign: 'start', cursor: 'pointer', color: '#0b1533' }}>
                <span dir="auto">{label(c)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ConnectStoreDialog({ provider, usage, onClose, onConnected }) {
  const { t } = useTranslation();
  const meta = providerOf(provider);
  const shopify = provider === 'shopify';
  const [shop, setShop] = useState('');
  const [token, setToken] = useState('');
  const [key, setKey] = useState('');
  const [secret, setSecret] = useState('');
  const [show, setShow] = useState(false);
  const [owner, setOwner] = useState('company');
  const [merchant, setMerchant] = useState(null);
  const [place, setPlace] = useState('');
  const [mode, setMode] = useState('auto');
  const [statuses, setStatuses] = useState(['processing']);
  const [bring, setBring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const places = usePickupPlaces(owner === 'company');
  const dialogRef = useModalA11y(true, onClose, { closeOnEsc: !busy });

  const ready = shop.trim() && (shopify ? token.trim() : key.trim() && secret.trim()) && (owner === 'company' || merchant);
  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setError('');
    const body = {
      provider, shop: shop.trim(), mode, bring_days: bring ? 3 : 0,
      ...(shopify ? { token: token.trim() } : { key: key.trim(), secret: secret.trim(), statuses }),
      client_id: owner === 'merchant' ? merchant?.id : null,
      pickup_warehouse_id: owner === 'company' && place ? Number(place) : null,
    };
    const r = await api.post('/store-integrations', body).catch(() => null);
    setBusy(false);
    if (!r?.success) { setError(errorText(t, r?.code, r?.message)); return; }
    setDone(r.data);
    setTimeout(() => onConnected?.(r.data), 900);
  };
  const toggleStatus = (s) => setStatuses((prev) => (prev.includes(s) ? (prev.length > 1 ? prev.filter((x) => x !== s) : prev) : [...prev, s]));
  const steps = shopify
    ? [t('integ.connect.sh_step1', 'In Shopify go to Settings › Apps and sales channels › Develop apps, and create an app named Traseallo'),
      t('integ.connect.sh_step2', 'Give it these Admin API access scopes:'),
      t('integ.connect.sh_step3', 'Install the app and copy the Admin API access token')]
    : [t('integ.connect.wc_step1', 'In WordPress go to WooCommerce › Settings › Advanced › REST API'),
      t('integ.connect.wc_step2', 'Add a key with Read/Write permission for an admin user'),
      t('integ.connect.wc_step3', 'Copy the Consumer key and the Consumer secret')];

  return (
    <div className="ig-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form ref={dialogRef} className="ig-dialog" role="dialog" aria-modal="true" aria-labelledby="ig-connect-title" onSubmit={submit}>
        <div className="ig-dlg-head">
          <img className="ig-logo" src={meta?.logo} alt="" />
          <div>
            <h2 id="ig-connect-title">{shopify ? t('integ.connect.sh_title', 'Connect your Shopify store') : t('integ.connect.wc_title', 'Connect your WooCommerce store')}</h2>
            <p>{t('integ.connect.sub', { name: meta?.name, defaultValue: 'New orders come in by themselves. Status and tracking go back to {{name}}.' })}</p>
          </div>
          <button type="button" className="ig-btn quiet small ig-x" onClick={onClose} disabled={busy} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </div>

        <ol className="ig-steps">
          {steps.map((s, i) => (
            <li key={i}><i>{i + 1}</i><div>{s}
              {shopify && i === 1 && <div className="ig-codes">{SHOPIFY_SCOPES.map((c) => <code key={c}>{c}</code>)}</div>}
            </div></li>
          ))}
        </ol>

        <div className="ig-field">
          <label htmlFor="ig-shop">{t('integ.connect.address', 'Store address')}</label>
          <div className="ig-input"><input id="ig-shop" className="ig-ltr" dir="ltr" value={shop} onChange={(e) => setShop(e.target.value)} autoComplete="off" data-autofocus
            placeholder={shopify ? 'yourstore.myshopify.com' : 'https://yourstore.com'} /></div>
        </div>
        {shopify ? (
          <div className="ig-field">
            <label htmlFor="ig-token">{t('integ.connect.token', 'Admin API access token')}</label>
            <div className="ig-input">
              <input id="ig-token" className="ig-ltr" dir="ltr" type={show ? 'text' : 'password'} value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" placeholder="shpat_…" />
              <button type="button" onClick={() => setShow((v) => !v)}>{show ? t('integ.connect.hide', 'Hide') : t('integ.connect.show', 'Show')}</button>
            </div>
          </div>
        ) : (
          <div className="ig-row2">
            <div className="ig-field">
              <label htmlFor="ig-key">{t('integ.connect.ck', 'Consumer key')}</label>
              <div className="ig-input"><input id="ig-key" className="ig-ltr" dir="ltr" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" placeholder="ck_…" /></div>
            </div>
            <div className="ig-field">
              <label htmlFor="ig-secret">{t('integ.connect.cs', 'Consumer secret')}</label>
              <div className="ig-input">
                <input id="ig-secret" className="ig-ltr" dir="ltr" type={show ? 'text' : 'password'} value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" placeholder="cs_…" />
                <button type="button" onClick={() => setShow((v) => !v)}>{show ? t('integ.connect.hide', 'Hide') : t('integ.connect.show', 'Show')}</button>
              </div>
            </div>
          </div>
        )}
        {done && (
          <p className="ig-ok-line" role="status"><CheckCircle width={18} height={18} />
            {t('integ.connect.done', { name: done.name || done.shop, shop: done.shop, defaultValue: 'Connected to {{name}} ({{shop}})' })}</p>
        )}
        {error && <p className="ig-error" role="alert">{error}</p>}

        <hr className="ig-hr" />
        <div className="ig-field">
          <span className="ig-label">{t('integ.connect.belongs', 'Orders belong to')}</span>
          <div className="ig-row2">
            <div className="ig-seg" role="radiogroup" aria-label={t('integ.connect.belongs', 'Orders belong to')}>
              <button type="button" role="radio" aria-checked={owner === 'company'} className={owner === 'company' ? 'on' : ''} onClick={() => setOwner('company')}>{t('integ.connect.our_company', 'Our company')}</button>
              <button type="button" role="radio" aria-checked={owner === 'merchant'} className={owner === 'merchant' ? 'on' : ''} onClick={() => setOwner('merchant')}>{t('integ.connect.a_merchant', 'A merchant')}</button>
            </div>
            {owner === 'merchant' && <MerchantPicker value={merchant} onChange={setMerchant} />}
          </div>
        </div>
        <div className="ig-row2">
          {owner === 'company' && (
            <div className="ig-field">
              <label htmlFor="ig-place">{t('integ.connect.send_from', 'Send from')}</label>
              <div className="ig-input">
                <select id="ig-place" value={place} onChange={(e) => setPlace(e.target.value)}>
                  <option value="">{t('integ.connect.main_address', 'Your main address')}</option>
                  {(places?.places || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            </div>
          )}
          <div className="ig-field">
            <span className="ig-label">{t('integ.connect.new_orders', 'New orders')}</span>
            <div className="ig-seg" role="radiogroup" aria-label={t('integ.connect.new_orders', 'New orders')}>
              <button type="button" role="radio" aria-checked={mode === 'auto'} className={mode === 'auto' ? 'on' : ''} onClick={() => setMode('auto')}>{t('integ.connect.auto', 'Create automatically')}</button>
              <button type="button" role="radio" aria-checked={mode === 'review'} className={mode === 'review' ? 'on' : ''} onClick={() => setMode('review')}>{t('integ.connect.review', 'Wait for my review')}</button>
            </div>
          </div>
        </div>
        {!shopify && (
          <div className="ig-field">
            <span className="ig-label">{t('integ.connect.which', 'Which orders come in')}</span>
            <div className="ig-chips">
              {[['processing', t('integ.wc.processing', 'Processing')], ['on-hold', t('integ.wc.on_hold', 'On hold')]].map(([s, l]) => (
                <button key={s} type="button" aria-pressed={statuses.includes(s)} className={statuses.includes(s) ? 'on' : ''} onClick={() => toggleStatus(s)}>{l}</button>
              ))}
            </div>
          </div>
        )}
        <label className="ig-check"><input type="checkbox" checked={bring} onChange={(e) => setBring(e.target.checked)} />{t('integ.connect.bring', 'Also bring open orders from the last 3 days')}</label>

        <div className="ig-dlg-foot">
          {usage && usage.limit != null && (
            <small>{t('integ.connect.uses', { used: usage.used + 1, limit: usage.limit, defaultValue: 'Uses {{used}} of the {{limit}} store integrations on your plan' })}</small>
          )}
          <button type="button" className="ig-btn" onClick={onClose} disabled={busy}>{t('common.cancel', 'Cancel')}</button>
          <button type="submit" className="ig-btn primary" disabled={!ready || busy || !!done}>
            {busy ? t('integ.connect.checking', 'Checking the store…') : t('integ.connect.go', 'Check and connect')}
          </button>
        </div>
      </form>
    </div>
  );
}
