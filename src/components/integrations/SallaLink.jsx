/**
 * Salla (release I5, docs/integrations-2026-11/SALLA.md). A Salla store links itself: the company makes a code here for one
 * merchant (or its own store), the merchant installs Traseallo from the Salla App Store and types the code. Then every
 * shipment the merchant makes with Traseallo comes in as an order, and its tracking goes back to Salla.
 *   SallaLinkDialog  who the orders belong to, auto or review → POST /store-integrations/salla → the code to send
 *   SallaCodeBox     the code with Copy, the merchant's 3 steps, Copy message and WhatsApp (also on the store page)
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, Copy, Check, ChatBubble } from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';
import { usePickupPlaces } from '../warehouses/pickupPlaces';
import { providerOf } from './catalog';
import { errorText } from './integrationText';
import { MerchantPicker } from './ConnectStoreDialog';

function useCopy() {
  const [done, setDone] = useState('');
  const copy = async (key, text) => {
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* nothing more to try */ }
      ta.remove();
    }
    setDone(key);
    setTimeout(() => setDone((v) => (v === key ? '' : v)), 1800);
  };
  return [done, copy];
}

export function sallaSteps(t) {
  return [
    t('integ.salla.m_step1', 'In your Salla dashboard, open the App Store and search for Traseallo'),
    t('integ.salla.m_step2', 'Install the app and type this code when Salla asks for it'),
    t('integ.salla.m_step3', 'When you create a shipment, choose Traseallo as the shipping company. Tracking shows in your store by itself'),
  ];
}

export function SallaCodeBox({ code, company }) {
  const { t } = useTranslation();
  const [done, copy] = useCopy();
  const steps = sallaSteps(t);
  const message = t('integ.salla.msg', {
    company: company || 'Traseallo', code, s1: steps[0], s2: steps[1], s3: steps[2],
    defaultValue: 'Link your Salla store with {{company}}:\n1. {{s1}}\n2. {{s2}}: {{code}}\n3. {{s3}}',
  });
  return (
    <div className="ig-salla-box">
      <span className="ig-label">{t('integ.salla.code_label', 'Link code for the merchant')}</span>
      <div className="ig-salla-code">
        <b dir="ltr">{code}</b>
        <button type="button" className="ig-btn small" onClick={() => copy('code', code)}>
          {done === 'code' ? <Check width={14} height={14} /> : <Copy width={14} height={14} />}
          {done === 'code' ? t('integ.salla.copied', 'Copied') : t('integ.salla.copy', 'Copy')}
        </button>
      </div>
      <span className="ig-label">{t('integ.salla.send_steps', 'Send the merchant these steps')}</span>
      <ol className="ig-steps">
        {steps.map((s, i) => <li key={i}><i>{i + 1}</i><div>{s}{i === 1 && <> <code className="ig-inline-code" dir="ltr">{code}</code></>}</div></li>)}
      </ol>
      <div className="ig-salla-share">
        <button type="button" className="ig-btn small" onClick={() => copy('msg', message)}>
          {done === 'msg' ? <Check width={14} height={14} /> : <Copy width={14} height={14} />}
          {done === 'msg' ? t('integ.salla.copied', 'Copied') : t('integ.salla.copy_msg', 'Copy the message')}
        </button>
        <a className="ig-btn small" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">
          <ChatBubble width={14} height={14} />{t('integ.salla.whatsapp', 'Send on WhatsApp')}
        </a>
      </div>
      <p className="ig-note">{t('integ.salla.one_store', 'One code links one store. It works until you make a new one.')}</p>
    </div>
  );
}

export default function SallaLinkDialog({ usage, company, onClose, onDone }) {
  const { t } = useTranslation();
  const meta = providerOf('salla');
  const [owner, setOwner] = useState('merchant');
  const [merchant, setMerchant] = useState(null);
  const [place, setPlace] = useState('');
  const [mode, setMode] = useState('auto');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [made, setMade] = useState(null);
  const places = usePickupPlaces(owner === 'company');
  const dialogRef = useModalA11y(true, onClose, { closeOnEsc: !busy });

  const ready = owner === 'company' || merchant;
  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy || made) return;
    setBusy(true); setError('');
    const r = await api.post('/store-integrations/salla', {
      mode,
      client_id: owner === 'merchant' ? merchant?.id : null,
      pickup_warehouse_id: owner === 'company' && place ? Number(place) : null,
    }).catch(() => null);
    setBusy(false);
    if (!r?.success) { setError(errorText(t, r?.code, r?.message)); return; }
    setMade(r.data);
  };

  return (
    <div className="ig-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form ref={dialogRef} className="ig-dialog" role="dialog" aria-modal="true" aria-labelledby="ig-salla-title" onSubmit={submit}>
        <div className="ig-dlg-head">
          <img className="ig-logo" src={meta?.logo} alt="" />
          <div>
            <h2 id="ig-salla-title">{t('integ.salla.title', 'Link a Salla store')}</h2>
            <p>{t('integ.salla.sub', 'The merchant installs Traseallo from the Salla App Store and types a code. Their shipments come in as orders, and tracking goes back to Salla.')}</p>
          </div>
          <button type="button" className="ig-btn quiet small ig-x" onClick={onClose} disabled={busy} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </div>

        {made ? (
          <>
            <p className="ig-ok-line" role="status"><Check width={18} height={18} />
              {made.client_name
                ? t('integ.salla.made_for', { name: made.client_name, defaultValue: 'Code ready for {{name}}' })
                : t('integ.salla.made_company', 'Code ready for your own Salla store')}</p>
            <SallaCodeBox code={made.link_code} company={company} />
            <div className="ig-dlg-foot">
              <small>{t('integ.salla.after', 'The store shows as linked here once the merchant enters the code.')}</small>
              <button type="button" className="ig-btn primary" onClick={() => onDone?.(made)}>{t('integ.salla.done', 'Done')}</button>
            </div>
          </>
        ) : (
          <>
            <div className="ig-field">
              <span className="ig-label">{t('integ.salla.whose', 'Whose Salla store is it?')}</span>
              <div className="ig-row2">
                <div className="ig-seg" role="radiogroup" aria-label={t('integ.salla.whose', 'Whose Salla store is it?')}>
                  <button type="button" role="radio" aria-checked={owner === 'merchant'} className={owner === 'merchant' ? 'on' : ''} onClick={() => setOwner('merchant')}>{t('integ.connect.a_merchant', 'A merchant')}</button>
                  <button type="button" role="radio" aria-checked={owner === 'company'} className={owner === 'company' ? 'on' : ''} onClick={() => setOwner('company')}>{t('integ.connect.our_company', 'Our company')}</button>
                </div>
                {owner === 'merchant' && <MerchantPicker value={merchant} onChange={setMerchant} />}
              </div>
            </div>
            <div className="ig-row2">
              {owner === 'company' && (
                <div className="ig-field">
                  <label htmlFor="ig-salla-place">{t('integ.connect.send_from', 'Send from')}</label>
                  <div className="ig-input">
                    <select id="ig-salla-place" value={place} onChange={(e) => setPlace(e.target.value)}>
                      <option value="">{t('integ.connect.main_address', 'Your main address')}</option>
                      {(places?.places || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </div>
                </div>
              )}
              <div className="ig-field">
                <span className="ig-label">{t('integ.salla.new_shipments', 'New shipments')}</span>
                <div className="ig-seg" role="radiogroup" aria-label={t('integ.salla.new_shipments', 'New shipments')}>
                  <button type="button" role="radio" aria-checked={mode === 'auto'} className={mode === 'auto' ? 'on' : ''} onClick={() => setMode('auto')}>{t('integ.connect.auto', 'Create automatically')}</button>
                  <button type="button" role="radio" aria-checked={mode === 'review'} className={mode === 'review' ? 'on' : ''} onClick={() => setMode('review')}>{t('integ.connect.review', 'Wait for my review')}</button>
                </div>
              </div>
            </div>
            <ul className="ig-salla-points">
              <li>{t('integ.salla.p_cash', 'Cash on delivery comes with the shipment. Your delivery fee follows your price rules and is the merchant\'s.')}</li>
              <li>{t('integ.salla.p_status', 'Picked up, on the way, delivered or not: every status goes back to Salla for the merchant and the customer.')}</li>
              <li>{t('integ.salla.p_cancel', 'A shipment cancelled in Salla before pickup is cancelled here too.')}</li>
            </ul>
            {error && <p className="ig-error" role="alert">{error}</p>}
            <div className="ig-dlg-foot">
              {usage && usage.limit != null && (
                <small>{t('integ.connect.uses', { used: usage.used + 1, limit: usage.limit, defaultValue: 'Uses {{used}} of the {{limit}} store integrations on your plan' })}</small>
              )}
              <button type="button" className="ig-btn" onClick={onClose} disabled={busy}>{t('common.cancel', 'Cancel')}</button>
              <button type="submit" className="ig-btn primary" disabled={!ready || busy}>
                {busy ? t('integ.salla.making', 'Making the code…') : t('integ.salla.make', 'Make the code')}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
