/**
 * Pricing › Extra charges (release 1.6c, Figma E1 319:1856, decisions D79 to D81).
 *
 * One short card: each extra charge with its amount, on or off, and Edit; "Add an extra charge". A charge is
 * added to an order's delivery fee when a dispatcher picks it (the New order sheet, the order panel). The first
 * visit brings the starter list (Extra floor, Waiting, Outside our areas, Return trip) with no amounts: a charge
 * with no amount can't be picked until one is set. Removing one takes it off the list; orders keep their lines.
 */
import { useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { fmtCurrency } from '../../utils/currency';
import './ExtraCharges.css';

const blank = { name: '', description: '', amount: '' };

export default function ExtraCharges() {
  const { t } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const cur = tenant?.currency || 'AED';
  const money = (v) => fmtCurrency(v, cur);
  const [list, setList] = useState(null);
  const [editing, setEditing] = useState(null); // charge id, or 'new'
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const nameRef = useRef(null);

  const load = async () => {
    const r = await api.get('/pricing/extra-charges').catch(() => null);
    setList(r?.success && Array.isArray(r.data) ? r.data : []);
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (editing) setTimeout(() => nameRef.current?.focus(), 30); }, [editing]);

  const failText = (r) => (r?.code === 'NAME_REQUIRED' ? t('extras.err.name', 'Give the charge a name')
    : r?.code === 'BAD_AMOUNT' ? t('extras.err.amount', 'The amount must be a number, 0 or more')
    : r?.code === 'TOO_MANY' ? t('extras.err.too_many', 'You can keep up to 30 extra charges')
    : t('extras.err.save', 'Couldn’t save. Try again.'));

  const open = (c) => {
    setError('');
    setEditing(c ? c.id : 'new');
    setForm(c ? { name: c.name, description: c.description || '', amount: c.amount == null ? '' : String(c.amount) } : blank);
  };
  const close = () => { setEditing(null); setError(''); };

  const save = async (e) => {
    e?.preventDefault();
    if (saving) return;
    if (!form.name.trim()) { setError(t('extras.err.name', 'Give the charge a name')); return; }
    setSaving(true); setError('');
    const body = { name: form.name.trim(), description: form.description.trim(), amount: form.amount.trim() === '' ? null : form.amount.trim() };
    const r = editing === 'new' ? await api.post('/pricing/extra-charges', body).catch(() => null)
      : await api.put(`/pricing/extra-charges/${editing}`, body).catch(() => null);
    setSaving(false);
    if (!r?.success) { setError(failText(r)); return; }
    close();
    load();
  };

  const toggle = async (c) => {
    setList(prev => prev.map(x => (x.id === c.id ? { ...x, is_active: !c.is_active } : x)));
    const r = await api.put(`/pricing/extra-charges/${c.id}`, { is_active: !c.is_active }).catch(() => null);
    if (!r?.success) setError(failText(r));
    load();
  };

  const remove = async (c) => {
    setSaving(true);
    const r = await api.delete(`/pricing/extra-charges/${c.id}`).catch(() => null);
    setSaving(false);
    if (!r?.success) { setError(failText(r)); return; }
    close();
    load();
  };

  const formRow = (c) => (
    <form key={c ? c.id : 'new'} className="xc-form" onSubmit={save}>
      <div className="xc-form-fields">
        <label className="xc-field xc-field-name">
          <span>{t('extras.col.charge', 'Charge')}</span>
          <input ref={nameRef} value={form.name} maxLength={80} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
            placeholder={t('extras.ph.name', 'For example: Extra floor, no lift')} />
        </label>
        <label className="xc-field xc-field-amount">
          <span>{t('extras.col.amount', 'Amount')} ({cur})</span>
          <input inputMode="decimal" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value.replace(/[^\d.]/g, '') }))} placeholder="0" />
        </label>
        <label className="xc-field xc-field-desc">
          <span>{t('extras.col.when', 'When it applies (optional)')}</span>
          <input value={form.description} maxLength={160} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
            placeholder={t('extras.ph.when', 'For example: stairs above the second floor')} />
        </label>
      </div>
      <div className="xc-form-actions">
        {c && <button type="button" className="xc-link danger" onClick={() => remove(c)} disabled={saving}>{t('extras.remove_from_list', 'Remove from the list')}</button>}
        <span className="xc-grow" />
        <button type="button" className="xc-btn" onClick={close} disabled={saving}>{t('common.cancel', 'Cancel')}</button>
        <button type="submit" className="xc-btn primary" disabled={saving}>{saving ? t('common.saving', 'Saving…') : t('common.save', 'Save')}</button>
      </div>
    </form>
  );

  return (
    <section className="xc-card" aria-labelledby="xc-title">
      <div className="xc-head">
        <div>
          <h3 id="xc-title">{t('extras.title', 'Extra charges')}</h3>
          <p>{t('extras.sub', 'Added to an order’s delivery fee when something extra happens. Pick them on the order; the merchant sees each one on the statement.')}</p>
        </div>
        <button type="button" className="xc-btn" onClick={() => open(null)} disabled={editing === 'new'}>
          <Plus width={15} height={15} aria-hidden="true" /> {t('extras.add', 'Add an extra charge')}
        </button>
      </div>

      {list == null ? <div className="xc-empty">{t('common.loading', 'Loading…')}</div> : (
        <div className="xc-table" role="table" aria-label={t('extras.title', 'Extra charges')}>
          <div className="xc-tr xc-th" role="row">
            <span role="columnheader">{t('extras.col.charge', 'Charge')}</span>
            <span role="columnheader">{t('extras.col.amount', 'Amount')}</span>
            <span role="columnheader">{t('extras.col.on', 'On')}</span>
            <span role="columnheader" aria-label={t('common.edit', 'Edit')} />
          </div>
          {list.map(c => (editing === c.id ? formRow(c) : (
            <div key={c.id} className={`xc-tr ${c.is_active ? '' : 'is-off'}`} role="row">
              <span role="cell" className="xc-name"><b>{c.name}</b>{c.description && <small>{c.description}</small>}</span>
              <span role="cell" className="xc-amount">
                {c.amount == null
                  ? <button type="button" className="xc-link" onClick={() => open(c)}>{t('extras.set_amount', 'Set an amount')}</button>
                  : money(c.amount)}
              </span>
              <span role="cell">
                <button type="button" role="switch" aria-checked={c.is_active} className={`xc-switch ${c.is_active ? 'on' : ''}`}
                  aria-label={t('extras.toggle', { name: c.name, defaultValue: '{{name}} on or off' })} onClick={() => toggle(c)}><i /></button>
              </span>
              <span role="cell" className="xc-edit"><button type="button" className="xc-link" onClick={() => open(c)}>{t('common.edit', 'Edit')}</button></span>
            </div>
          )))}
          {editing === 'new' && formRow(null)}
          {!list.length && editing !== 'new' && <div className="xc-empty">{t('extras.empty', 'No extra charges yet. Add the ones you charge for, such as waiting at the door.')}</div>}
        </div>
      )}
      {error && <div className="xc-error" role="alert">{error}</div>}
      <p className="xc-foot">{t('extras.foot', { cur, defaultValue: 'Amounts in {{cur}}, your company’s currency. Each one is added once per order, and can be taken off the order until its invoice is paid.' })}</p>
    </section>
  );
}
