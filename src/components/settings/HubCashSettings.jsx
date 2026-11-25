/**
 * Settings › Cashflow rules › Hub cash (release 2.1c, HUBCASH.md D92 and D97).
 *  - Main hub (only with several hubs; settings key cash_main_hub_id, saved with Settings' Save): where cash recorded
 *    before hub cash, and moves that name no hub, belong. Empty = the oldest active hub.
 *  - Bank accounts: the company's accounts Close the day deposits into (GET, POST, DELETE /wallet/bank-accounts,
 *    admins add and remove at once): the bank's name and the account number, shown with its last 4 digits.
 */
import { useEffect, useState } from 'react';
import { Bank, Trash } from 'iconoir-react';
import api from '../../lib/api';
import { useWarehouses } from '../warehouses/WarehousePicker';
import './HubCashSettings.css';

const last4 = (v) => String(v || '').replace(/\s+/g, '').slice(-4);

export default function HubCashSettings({ t, s, set, tenantName = '', canEdit = true }) {
  const hubs = useWarehouses() || [];
  const [banks, setBanks] = useState([]);
  const [form, setForm] = useState({ bank_name: '', iban: '' });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => { api.get('/wallet/bank-accounts').then(r => { if (r?.success) setBanks(r.data || []); }).catch(() => {}); }, []);

  const add = async () => {
    if (!form.bank_name.trim() || !form.iban.trim()) { setNote(t('settings.hubCash.bank_needed', 'Type the bank and the account number')); return; }
    setBusy(true); setNote('');
    const r = await api.post('/wallet/bank-accounts', { account_holder: tenantName || form.bank_name.trim(), bank_name: form.bank_name.trim(), iban: form.iban.trim() }).catch(() => null);
    setBusy(false);
    if (r?.success) { setBanks(b => [r.data, ...b]); setForm({ bank_name: '', iban: '' }); }
    else setNote(r?.message || t('settings.save_failed', 'Couldn’t save. Please try again.'));
  };
  const remove = async (id) => {
    setBusy(true);
    const r = await api.delete(`/wallet/bank-accounts/${id}`).catch(() => null);
    setBusy(false);
    if (r?.success) setBanks(b => b.filter(x => x.id !== id)); else setNote(r?.message || t('settings.save_failed', 'Couldn’t save. Please try again.'));
  };
  const oldest = hubs[0]?.name || '';

  return (
    <div className="stg-section">
      <div className="stg-section-head">
        <div className="stg-section-icon blue"><Bank width={18} height={18} /></div>
        <div>
          <div className="stg-section-title">{t('settings.hubCash.title', 'Hub cash')}</div>
          <div className="stg-section-sub">{t('settings.hubCash.sub', 'Each hub keeps its own cash and closes its day; deposits go to these accounts.')}</div>
        </div>
      </div>
      {hubs.length > 1 && (
        <div className="stg-grid">
          <div className="stg-field">
            <label htmlFor="stg-main-hub">{t('settings.hubCash.main_hub', 'Main hub')}</label>
            <select id="stg-main-hub" value={s.cash_main_hub_id || ''} onChange={e => set('cash_main_hub_id', e.target.value)} disabled={!canEdit}>
              <option value="">{t('settings.hubCash.main_oldest', { name: oldest, defaultValue: 'The oldest hub ({{name}})' })}</option>
              {hubs.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
            <div className="stg-hint">{t('settings.hubCash.main_hint', 'Cash recorded before hubs had their own cash, and moves that name no hub, belong here.')}</div>
          </div>
        </div>
      )}
      <div className="stg-grid hcs-one">
      <div className="stg-field">
        <label>{t('settings.hubCash.banks', 'Bank accounts')}</label>
        {banks.length ? (
          <ul className="hcs-banks">
            {banks.map(b => (
              <li key={b.id}>
                <span><b>{b.bank_name}</b> · <bdi dir="ltr">{last4(b.iban)}</bdi></span>
                {canEdit && <button type="button" className="hcs-remove" onClick={() => remove(b.id)} disabled={busy} aria-label={t('settings.hubCash.remove', { name: b.bank_name, defaultValue: 'Remove {{name}}' })}><Trash width={15} height={15} /></button>}
              </li>
            ))}
          </ul>
        ) : <div className="stg-hint">{t('settings.hubCash.no_banks', 'No account yet. Add the one the cash is banked into.')}</div>}
        {canEdit && (
          <div className="hcs-add">
            <input value={form.bank_name} onChange={e => setForm(f => ({ ...f, bank_name: e.target.value }))} placeholder={t('settings.hubCash.bank_ph', 'Bank name')} maxLength={100} disabled={busy} />
            <input value={form.iban} onChange={e => setForm(f => ({ ...f, iban: e.target.value }))} placeholder={t('settings.hubCash.iban_ph', 'Account number or IBAN')} maxLength={50} dir="ltr" disabled={busy} />
            <button type="button" className="stg-btn-ghost" onClick={add} disabled={busy}>{t('settings.hubCash.add', 'Add account')}</button>
          </div>
        )}
        {note && <div className="stg-hint" style={{ color: '#b45309' }}>{note}</div>}
      </div>
      </div>
    </div>
  );
}
