/**
 * The merchant profile's Pickups tab (release 1.8d-a, Figma Merchants M4 219:989): the pickup places (their own address
 * and their address book, which staff add to, change, make the default or remove), the next pickups by day and place
 * with the window and the driver, and the last 14 days (collected, failed and why).
 * Their address card shows their pickup days and window (release 1.8e, R20), with Change opening the Edit form (onEdit).
 * Data: GET /clients/:id/pickups; POST /clients/:id/pickup-places; PUT and DELETE /clients/:id/pickup-places/:pid.
 */
import { useCallback, useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import api from '../../lib/api';
import LocationPicker from '../LocationPicker';
import { AuthContext } from '../../context/AuthContext';
import { getCountryCode, getCountryCenter } from '../../lib/regions';
import { pickupPlanText } from '../../lib/merchantSignup';

const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;
const ltr = (s) => `${String.fromCharCode(0x2066)}${s ?? ''}${String.fromCharCode(0x2069)}`;
// The server's reasons, in the dashboard's language
const saveError = (t, r) => ({
  NO_LABEL: t('merchantPickups.need_label', 'Give the place a name.'),
  NO_ADDRESS: t('merchantPickups.need_address', 'Type the address.'),
  BAD_PIN: t('merchantPickups.bad_pin', 'The pin isn’t a real place. Move it on the map.'),
  TOO_MANY: t('merchantPickups.too_many', 'A merchant can keep 30 pickup places.'),
  PLACE_NOT_FOUND: t('merchantPickups.gone', 'This place was removed already.'),
}[r?.code]) || t('merchantPickups.err_save', 'Couldn’t save. Try again.');
const addDay = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

export default function MerchantPickups({ id, name, reloadKey = 0, onCount, onChanged, onEdit, onToast }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(null); // {} new, or a place
  const [removing, setRemoving] = useState(null);
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    setErr('');
    const r = await api.get(`/clients/${id}/pickups`).catch(() => null);
    if (!r?.success) { setErr(t('merchantPickups.err_load', 'Couldn’t load the pickups. Try again.')); return; }
    setD(r.data); onCount?.(r.data.places.length);
  }, [id, t, onCount]);
  useEffect(() => { load(); }, [load, reloadKey, tick]);

  if (err) return <div className="mpf-error" role="alert">{err} <button type="button" className="mpf-btn" onClick={load}>{t('common.retry', 'Try again')}</button></div>;
  if (!d) return <div className="mpf-loading">{t('common.loading', 'Loading…')}</div>;

  const plan = d.main ? pickupPlanText(t, d.main.pickup_plan) : '';
  const dayName = (key) => {
    if (!key) return t('merchantPickups.no_day', 'Not scheduled yet');
    if (key === d.today) return t('merchantPickups.today', 'Today');
    if (key === addDay(d.today, 1)) return t('merchantPickups.tomorrow', 'Tomorrow');
    if (key === addDay(d.today, -1)) return t('merchantPickups.yesterday', 'Yesterday');
    const [y, m, dd] = key.split('-').map(Number);
    return new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, dd)));
  };
  const remove = async (p) => {
    const r = await api.delete(`/clients/${id}/pickup-places/${p.id}`).catch(() => null);
    setRemoving(null);
    if (!r?.success) { onToast?.(saveError(t, r)); setTick(x => x + 1); return; }
    setTick(x => x + 1); onChanged?.(); onToast?.(t('merchantPickups.removed', { name: iso(p.label), defaultValue: '{{name}} removed' }));
  };
  const makeDefault = async (p) => {
    const r = await api.put(`/clients/${id}/pickup-places/${p.id}`, { is_default: true }).catch(() => null);
    if (!r?.success) { onToast?.(saveError(t, r)); setTick(x => x + 1); return; }
    setTick(x => x + 1); onChanged?.();
  };

  return (
    <div className="mpk">
      <div className="mpf-grid">
        <section className="mpf-card">
          <div className="mpf-card-head">
            <h2>{t('merchantPickups.places', 'Pickup addresses')}</h2>
            <button type="button" className="mpf-link mpk-add" onClick={() => setEditing({})}>{t('merchantPickups.add', 'Add address')}</button>
          </div>
          {d.main && (
            <div className="mpk-place is-main">
              <div className="mpk-place-head"><b>{t('merchantPickups.main', 'Their address')}</b><span className="mpf-muted">{t('merchantPickups.from_details', 'from their details')}</span></div>
              <p>{iso(d.main.address)}{' · '}{d.main.has_pin ? t('merchantPickups.pin_set', 'pin set') : <span className="is-warn">{t('merchantPickups.no_pin', 'no pin')}</span>}</p>
              {/* Their pickup days and window (release 1.8e, R20): they describe this address and book nothing by themselves yet */}
              {plan && <p>{t('signupOk.pickups_plan', { plan, defaultValue: 'Pickups: {{plan}}' })}</p>}
              {onEdit && (
                <div className="mpk-place-actions">
                  <button type="button" className="mpf-link" onClick={onEdit}>{t('merchantPickups.change', 'Change')}</button>
                </div>
              )}
            </div>
          )}
          {d.places.length === 0 && <p className="mpf-empty">{t('merchantPickups.none', 'No saved pickup places yet. Add the shops or stores you collect from.')}</p>}
          {d.places.map(p => (
            <div key={p.id} className={`mpk-place${p.is_default ? ' is-default' : ''}`}>
              <div className="mpk-place-head">
                <b>{iso(p.label)}</b>
                {p.is_default ? <span className="mpk-default">{t('merchantPickups.default', 'Default')}</span>
                  : <button type="button" className="mpf-link mpk-small" onClick={() => makeDefault(p)}>{t('merchantPickups.make_default', 'Make default')}</button>}
              </div>
              <p>{iso([p.address, p.area, p.city].filter(Boolean).join(', '))}{' · '}{p.has_pin ? t('merchantPickups.pin_set', 'pin set') : <span className="is-warn">{t('merchantPickups.no_pin', 'no pin')}</span>}</p>
              {(p.contact_name || p.contact_phone) && <p className="mpf-muted">{[p.contact_name && iso(p.contact_name)].filter(Boolean).join('')}{p.contact_name && p.contact_phone ? ' · ' : ''}{p.contact_phone && <bdi dir="ltr">{p.contact_phone}</bdi>}</p>}
              <div className="mpk-place-actions">
                {removing === p.id ? (<>
                  <span className="mpf-muted">{t('merchantPickups.remove_q', 'Remove this place?')}</span>
                  <button type="button" className="mpf-link is-bad" onClick={() => remove(p)}>{t('merchantPickups.remove_yes', 'Remove')}</button>
                  <button type="button" className="mpf-link" onClick={() => setRemoving(null)}>{t('common.cancel', 'Cancel')}</button>
                </>) : (<>
                  <button type="button" className="mpf-link" onClick={() => setEditing(p)}>{t('merchantPickups.change', 'Change')}</button>
                  <button type="button" className="mpf-link" onClick={() => setRemoving(p.id)}>{t('merchantPickups.remove', 'Remove')}</button>
                </>)}
              </div>
            </div>
          ))}
        </section>

        <aside className="mpf-side">
          <section className="mpf-card">
            <h2>{t('merchantPickups.next', 'Next pickups')}</h2>
            {d.next.length === 0 ? <p className="mpf-empty">{t('merchantPickups.nothing_next', 'Nothing to collect.')}</p> : (
              <ul className="mpk-list">
                {d.next.map((g, i) => (
                  <li key={i}>
                    <div>
                      <b>{dayName(g.day)}{g.window ? ` · ${g.window.to
                        ? t('merchantPickups.window', { from: ltr(g.window.from), to: ltr(g.window.to), defaultValue: '{{from}} to {{to}}' })
                        : t('merchantPickups.window_from', { from: ltr(g.window.from), defaultValue: 'from {{from}}' })}` : ''}</b>
                      <span className="mpf-cell-sub">{[g.place ? iso(g.place) : t('merchantPickups.no_place', 'No pickup address'),
                        g.drivers.length ? iso(g.drivers.join(', ')) : t('merchantPickups.not_assigned', 'Not assigned')].join(' · ')}</span>
                      {g.overdue && <span className="mpf-cell-sub is-warn">{t('merchantPickups.late', 'Late, not collected yet')}</span>}
                      {g.failed > 0 && <span className="mpf-cell-sub is-warn">{t('merchantPickups.failed_n', { count: g.failed, defaultValue: '{{count}} failed, collect again' })}</span>}
                    </div>
                    <span className={`mpf-chip ${g.failed || g.overdue ? 'is-warn' : g.drivers.length ? 'is-ok' : 'is-off'}`}>
                      {t('merchantPickups.parcels', { count: g.parcels, defaultValue: '{{count}} parcels' })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="mpf-btn mpk-open" onClick={() => navigate(`/dispatch?client_id=${id}`)}>{t('merchantProfile.open_dispatch', 'Open in Dispatch')}</button>
          </section>
          <section className="mpf-card">
            <h2>{t('merchantPickups.last', 'Last pickups')}</h2>
            {d.last.length === 0 ? <p className="mpf-empty">{t('merchantPickups.nothing_last', 'No pickups in the last 14 days.')}</p> : (
              <ul className="mpk-list">
                {d.last.map((g, i) => {
                  const total = g.picked + g.failed;
                  const tone = g.failed === 0 ? 'is-ok' : g.picked === 0 ? 'is-bad' : 'is-warn';
                  return (
                    <li key={i}>
                      <div>
                        <b>{dayName(g.day)}{g.place ? ` · ${iso(g.place)}` : ''}</b>
                        <span className="mpf-cell-sub">{g.failed && g.reason ? t('merchantPickups.missed', { count: g.failed, reason: iso(g.reason), defaultValue: 'Missed {{count}}: {{reason}}' })
                          : g.last_at ? t('merchantPickups.collected_at', { time: ltr(g.last_at), defaultValue: 'Last one collected at {{time}}' }) : ''}</span>
                      </div>
                      <span className={`mpf-status ${tone}`}>{t('merchantPickups.of', { n: g.picked, total, defaultValue: '{{n}} of {{total}} collected' })}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>

      {editing && <PlaceDialog id={id} name={name} place={editing.id ? editing : null} onClose={() => setEditing(null)}
        onSaved={(p) => { setEditing(null); setTick(x => x + 1); onChanged?.(); onToast?.(t('merchantPickups.saved', { name: iso(p.label), defaultValue: '{{name}} saved' })); }} />}
    </div>
  );
}

function PlaceDialog({ id, name, place, onClose, onSaved }) {
  const { t } = useTranslation();
  const { tenant } = useContext(AuthContext);
  const [f, setF] = useState(() => ({
    label: place?.label || '', address: place?.address || '', area: place?.area || '', city: place?.city || '',
    contact_name: place?.contact_name || '', contact_phone: place?.contact_phone || '', lat: place?.lat ?? '', lng: place?.lng ?? '',
    is_default: !!place?.is_default,
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => { setErr(''); setF(x => ({ ...x, [k]: v })); };
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const save = async () => {
    setErr('');
    if (!f.label.trim()) { setErr(t('merchantPickups.need_label', 'Give the place a name.')); return; }
    if (!f.address.trim()) { setErr(t('merchantPickups.need_address', 'Type the address.')); return; }
    setBusy(true);
    const r = place ? await api.put(`/clients/${id}/pickup-places/${place.id}`, f).catch(() => null) : await api.post(`/clients/${id}/pickup-places`, f).catch(() => null);
    setBusy(false);
    if (!r?.success) { setErr(saveError(t, r)); return; }
    onSaved(r.data);
  };
  return (
    <div className="mpr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mpr-dialog mpk-dialog" role="dialog" aria-modal="true" aria-label={place ? t('merchantPickups.edit_title', 'Change the pickup place') : t('merchantPickups.add_title', { name, defaultValue: 'A pickup place for {{name}}' })}>
        <h3>{place ? t('merchantPickups.edit_title', 'Change the pickup place') : t('merchantPickups.add_title', { name, defaultValue: 'A pickup place for {{name}}' })}</h3>
        <label className="mpr-field"><span>{t('merchantPickups.f_label', 'Name')}</span>
          <input className="mpr-input" value={f.label} maxLength={100} placeholder={t('merchantPickups.f_label_hint', 'For example: Main store')} onChange={e => set('label', e.target.value)} /></label>
        <label className="mpr-field"><span>{t('merchantPickups.f_address', 'Address')}</span>
          <input className="mpr-input" value={f.address} maxLength={500} onChange={e => set('address', e.target.value)} /></label>
        <div className="mpk-two">
          <label className="mpr-field"><span>{t('merchantPickups.f_area', 'Area')}</span><input className="mpr-input" value={f.area} maxLength={100} onChange={e => set('area', e.target.value)} /></label>
          <label className="mpr-field"><span>{t('merchantPickups.f_city', 'City')}</span><input className="mpr-input" value={f.city} maxLength={100} onChange={e => set('city', e.target.value)} /></label>
        </div>
        <div className="mpr-field"><span>{t('merchantPickups.f_pin', 'Pin on the map')}</span>
          <LocationPicker lat={f.lat || ''} lng={f.lng || ''} address={f.address} height={200} markerType="pickup"
            countryCode={getCountryCode(tenant?.country)} defaultCenter={getCountryCenter(tenant?.country, tenant?.company_lat, tenant?.company_lng)}
            onChange={({ lat, lng, address }) => setF(x => ({ ...x, lat, lng, address: x.address || address || '' }))} /></div>
        <div className="mpk-two">
          <label className="mpr-field"><span>{t('merchantPickups.f_contact', 'Contact person')}</span><input className="mpr-input" value={f.contact_name} maxLength={255} onChange={e => set('contact_name', e.target.value)} /></label>
          <label className="mpr-field"><span>{t('merchantPickups.f_phone', 'Contact phone')}</span><input className="mpr-input" dir="ltr" inputMode="tel" value={f.contact_phone} maxLength={50} onChange={e => set('contact_phone', e.target.value)} /></label>
        </div>
        {!place?.is_default && (
          <label className="mpr-check"><input type="checkbox" checked={f.is_default} onChange={e => set('is_default', e.target.checked)} /> {t('merchantPickups.f_default', 'Their default pickup place')}</label>
        )}
        {err && <div className="mpf-error" role="alert">{err}</div>}
        <div className="mpr-btns">
          <button type="button" className="mpf-btn" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
          <button type="button" className="mpf-btn primary" disabled={busy} onClick={save}>{busy ? t('common.saving', 'Saving…') : t('common.save', 'Save')}</button>
        </div>
      </div>
    </div>
  );
}
