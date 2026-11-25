/**
 * SheetStop: one more drop off in the New order sheet (release 1.5c, ALIGN.md step 3: the sheet takes several stops,
 * so the old 4 step order page can go). Phone first (a number used before fills the name, address and pin), the
 * address with its pin, area, cash and a note, and the stop's own fee from the pricing rules (POST /orders/quote-fee),
 * which can be changed. The stop's data lives in the sheet (stop, onChange); this card looks it up and prices it.
 *
 * Packages (Nov 12 2026, docs/order-sheet-packages-2026-11, P9 and P11): PackageRows below is used by stop 1 and every
 * stop card. A card starts with no rows (stop.pkgs [], one package of stop 1's first parcel type) and shows only
 * "Add a package"; its quote carries the weights of its rows added up.
 *
 * Zone (Nov 13 2026): each stop has the zone picker stop 1 has (ZonePicker). stop.zone_id '' = from the pin (the
 * server finds it, as before); a zone chosen is sent with the stop's quote and its package rows.
 */
import { useEffect, useRef, useContext, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, Plus } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { phoneProblem } from '../../lib/phone';
import PhoneInput from '../PhoneInput';
import AddressSearch from './AddressSearch';
import ZonePicker from './ZonePicker';
import { joinIntl } from './orderSheet';
import { isZoneActive } from '../../lib/zoneGeo';
import { orderRegionLabel, regionFits, regionFromParts } from '../../lib/regions';
import { reversePlace, dropOffAfterPin, dropOffFromLookup } from '../../lib/placeLookup';
import RegionField from './RegionField';

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

/** A new package row: the parcel type given, no weight and no description */
export const newPkg = (category = 'parcel') => ({ id: Math.random().toString(36).slice(2), category, weight: '', description: '' });

/** The weights typed in package rows, added up (kg, rounded to 3 decimals); 0 when none is typed */
export const pkgWeight = (list) => Math.round((list || []).reduce((a, p) => a + num(p.weight), 0) * 1000) / 1000;

/**
 * PackageRows: the packages of one stop, as rows (owner, Nov 12: "add another/many packages for same order"). A header
 * line (hidden from screen readers: each field carries its column's words), one row per package with its parcel type,
 * weight and description, a remove button from the second row on, then "Add a package". A new row copies the parcel
 * type of the row above, with weight and description empty, and the focus moves to its weight. With no rows (a stop
 * card) only the link shows, and its first click makes two rows of firstCat.
 * Props: pkgs, onChange(list), cats (slugs), catLabel(slug), firstCat, canAdd (false at 100 packages in the order).
 */
export function PackageRows({ pkgs, onChange, cats, catLabel, firstCat = 'parcel', canAdd = true }) {
  const { t } = useTranslation();
  const box = useRef(null);
  const focusId = useRef('');
  // After a row is added or removed: the weight of the row asked for
  useEffect(() => {
    if (!focusId.current) return;
    const el = box.current?.querySelector(`[data-pkg-w="${focusId.current}"]`);
    if (el) { focusId.current = ''; el.focus(); }
  });
  const list = pkgs || [];
  const patch = (id, p) => onChange(list.map(x => (x.id === id ? { ...x, ...p } : x)));
  const add = () => {
    const next = list.length ? [...list, newPkg(list[list.length - 1].category)] : [newPkg(firstCat), newPkg(firstCat)];
    focusId.current = (list.length ? next[next.length - 1] : next[0]).id;
    onChange(next);
  };
  // A stop that goes back to one row keeps that row
  const remove = (i) => {
    focusId.current = list[i - 1]?.id || '';
    onChange(list.filter((_, n) => n !== i));
  };
  const typeWord = t('orders.sheet.parcel_type', 'Parcel type');
  const weightWord = t('orders.sheet.weight', 'Weight (kg)');
  const descWord = t('orders.packages.description', 'Description');
  if (!list.length && !canAdd) return null;
  return (
    <div className="nos-pkgs" ref={box}>
      {list.length > 0 && (<>
        <div className="nos-pkg nos-pkg-head" aria-hidden="true">
          <span>{typeWord}</span><span>{weightWord}</span><span className="nos-pkg-desc">{descWord}</span><span className="nos-pkg-end" />
        </div>
        {list.map((p, i) => (
          <div key={p.id} className="nos-pkg" role="group" aria-label={t('orders.packages.package_num', { num: i + 1, defaultValue: 'Package {{num}}' })}>
            <select className="nos-input" value={p.category} aria-label={typeWord} onChange={e => patch(p.id, { category: e.target.value })}>
              {/* A type no longer on the company's list still shows as itself, not as the first option */}
              {(cats.includes(p.category) ? cats : [p.category, ...cats]).map(c => <option key={c} value={c}>{catLabel(c)}</option>)}
            </select>
            <input className="nos-input" inputMode="decimal" data-pkg-w={p.id} value={p.weight} aria-label={weightWord}
              onChange={e => patch(p.id, { weight: e.target.value.replace(/[^\d.]/g, '') })} />
            <input className="nos-input nos-pkg-desc" value={p.description} maxLength={200} aria-label={descWord}
              placeholder={t('orders.placeholders.description', 'What is being delivered?')} onChange={e => patch(p.id, { description: e.target.value })} />
            {i > 0
              ? <button type="button" className="nos-x" onClick={() => remove(i)} aria-label={t('orders.stops.remove_package', 'Remove package')}><Xmark width={15} height={15} /></button>
              : <span className="nos-pkg-end" aria-hidden="true" />}
          </div>
        ))}
      </>)}
      {canAdd && (
        <button type="button" className="nos-link" onClick={add}>
          <Plus width={14} height={14} /> {t('orders.stops.add_package', 'Add a package')}
        </button>
      )}
    </div>
  );
}

export default function SheetStop({ index, stop, onChange, onRemove, zones, pick, clientId, clientType, orderType, payment, cur, cats, catLabel, firstCat, canAddPkg }) {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const lookedUp = useRef('');
  const seq = useRef(0);
  const stopRef = useRef(stop);
  stopRef.current = stop;
  const full = joinIntl(stop.phone_code, stop.phone);
  const hasPin = stop.lat !== '' && stop.lng !== '' && Number.isFinite(Number(stop.lat));
  const zoneId = stop.zone_id || '';
  const activeZones = useMemo(() => (zones || []).filter(isZoneActive), [zones]);

  // Phone first: a known customer fills the empty name and address
  useEffect(() => {
    if (phoneProblem(full) || full === lookedUp.current) return undefined;
    const timer = setTimeout(async () => {
      lookedUp.current = full;
      try {
        const r = await api.post('/orders/customer-lookup', { phones: [full] });
        const c = r?.success ? r.data?.[full] : null;
        if (!c) { onChange({ known: null }); return; }
        const s = stopRef.current;
        const patch = { known: c.count };
        if (!s.name.trim() && c.name) patch.name = c.name;
        if (!s.address.trim() && c.address) {
          Object.assign(patch, { address: c.address, addr_hand: false, area: s.area || c.area || '', area_hand: !!s.area && s.area_hand });
          if (c.lat != null && c.lng != null) Object.assign(patch, { lat: String(c.lat), lng: String(c.lng) });
          if (!s.region && c.emirate) Object.assign(patch, { region: c.emirate, region_auto: true });
        }
        onChange(patch);
      } catch { /* the stop stays as typed */ }
    }, 450);
    return () => clearTimeout(timer);
  }, [full]);

  // The stop's fee, whenever what prices it changes; the weight is its package rows added up (none without rows)
  const weight = stop.pkgs?.length ? (pkgWeight(stop.pkgs) || null) : null;
  const key = JSON.stringify([stop.lat, stop.lng, zoneId, payment === 'cod' ? stop.cod : 0, orderType, clientId, payment, pick?.lat, pick?.lng, weight]);
  useEffect(() => {
    const id = ++seq.current;
    const timer = setTimeout(async () => {
      let q = null;
      try {
        const r = await api.post('/orders/quote-fee', {
          zone_id: zoneId || null, order_type: orderType, client_id: clientId || null, cod_amount: payment === 'cod' ? num(stop.cod) : 0, payment_method: payment,
          weight_kg: weight,
          pickup_lat: pick?.lat ?? null, pickup_lng: pick?.lng ?? null, delivery_lat: hasPin ? Number(stop.lat) : null, delivery_lng: hasPin ? Number(stop.lng) : null,
        });
        q = r?.success ? r.data : { error: true };
      } catch { q = { error: true }; }
      if (id !== seq.current) return;
      onChange(stopRef.current.fee_manual ? { quote: q } : { quote: q, fee: q?.fee != null ? String(q.fee) : '' });
    }, 350);
    return () => clearTimeout(timer);
  }, [key]);

  // The zone chosen, else the one the quote found from the pin (as stop 1's chip)
  const zoneName = (zoneId && activeZones.find(z => String(z.id) === String(zoneId))?.name) || stop.quote?.zone_name;

  // The stop's region, as stop 1's (Nov 13 2026): it follows the address search until chosen by hand, the map's lookup
  // fills in what the search didn't name, and the zone's own region fills an empty one.
  // Nov 16 2026: the address and area follow a new place too, as stop 1's (lib/placeLookup.js dropOffAfterPin); the
  // lookup fills only what is still empty for that pin, so whatever is typed after the move stays
  const home = tenant?.country;
  const regionCountry = stop.region_country || home;
  const pinSeq = useRef(0);
  const pickAddress = (r) => {
    const id = ++pinSeq.current;
    const next = dropOffAfterPin(stopRef.current, { ...r, from: 'search' }, home);
    onChange(next);
    if (r.area && r.place && regionFromParts(r.place.name, r.parts)) return;
    reversePlace(next.lat, next.lng).then(found => {
      const now = stopRef.current;
      if (found && id === pinSeq.current && String(now.lat) === next.lat && String(now.lng) === next.lng) onChange(dropOffFromLookup(now, found, home));
    });
  };
  const regionZoneId = zoneId || stop.quote?.zone_id || '';
  useEffect(() => {
    const em = regionZoneId ? activeZones.find(z => String(z.id) === String(regionZoneId))?.emirate : '';
    const now = stopRef.current;
    if (!em || now.region || !regionFits(now.region_country || home, em)) return;
    onChange({ region: em, region_auto: true });
  }, [regionZoneId]); // not on each pin move: the quote's zone is the last pin's until it answers again
  return (
    <div className="nos-stop">
      <div className="nos-stop-head">
        <b>{t('orders.sheet.stop_n', { n: index + 2, defaultValue: 'Stop {{n}}' })}</b>
        <button type="button" className="nos-x" onClick={onRemove} aria-label={t('orders.sheet.remove_stop', 'Remove this stop')}><Xmark width={15} height={15} /></button>
      </div>
      <div className="nos-row">
        <div className="nos-field grow">
          <label>{t('orders.form.recipient_phone', 'Phone')}</label>
          <PhoneInput value={stop.phone} onChange={v => onChange({ phone: v })} phoneCode={stop.phone_code} onPhoneCodeChange={c => onChange({ phone_code: c })} />
        </div>
        <div className="nos-field grow">
          <label>{t('orders.form.recipient_name', 'Name')}</label>
          <input className="nos-input" maxLength={255} value={stop.name} onChange={e => onChange({ name: e.target.value })} autoComplete="off" />
        </div>
      </div>
      {stop.known ? <div className="nos-known"><span className="nos-chip ok">{t('orders.sheet.known', { count: stop.known, defaultValue: 'Known customer · {{count}} past orders' })}</span></div> : null}
      <div className="ow nos-ow">
        <AddressSearch zones={zones} onSelect={pickAddress}
          placeholder={t('orders.wizard.search_placeholder', 'Search for a building, street or area')} />
      </div>
      <div className="nos-field">
        <label>{t('orders.form.delivery_address', 'Address')}</label>
        <input className="nos-input" value={stop.address} onChange={e => onChange({ address: e.target.value, addr_hand: true })} />
      </div>
      {/* Area, region and zone side by side, as stop 1 */}
      <div className="nos-row three">
        <div className="nos-field grow">
          <label>{t('orders.sheet.area', 'Area')}</label>
          <input className="nos-input" maxLength={100} value={stop.area} onChange={e => onChange({ area: e.target.value, area_hand: true })} />
        </div>
        <div className="nos-field grow">
          <label htmlFor={`nos-s${stop.id}-r`}>{orderRegionLabel(regionCountry, t, i18n.language)}</label>
          <RegionField id={`nos-s${stop.id}-r`} country={regionCountry} value={stop.region || ''} onChange={v => onChange({ region: v, region_auto: false })} />
        </div>
        <div className="nos-field grow">
          <label id={`nos-s${stop.id}-zl`} htmlFor={`nos-s${stop.id}-z`}>{t('orders.form.delivery_zone', 'Zone')}</label>
          <ZonePicker id={`nos-s${stop.id}-z`} labelId={`nos-s${stop.id}-zl`} className="nos-input" value={zoneId}
            onChange={v => onChange({ zone_id: v })} zones={activeZones} lat={stop.lat} lng={stop.lng} currency={cur}
            clientId={clientId} clientType={clientType} orderType={orderType} />
        </div>
      </div>
      <div className="nos-row three">
        <div className="nos-field">
          <label>{t('orders.sheet.cash', 'Cash to collect')}</label>
          <input className="nos-input" inputMode="decimal" value={payment === 'cod' ? stop.cod : ''} disabled={payment !== 'cod'} placeholder={cur}
            onChange={e => onChange({ cod: e.target.value.replace(/[^\d.]/g, '') })} />
        </div>
        <div className="nos-field">
          <label>{t('orders.sheet.delivery_fee', 'Delivery fee')}</label>
          <input className="nos-input" inputMode="decimal" value={stop.fee} placeholder="0"
            onChange={e => onChange({ fee: e.target.value.replace(/[^\d.]/g, ''), fee_manual: true })} />
        </div>
        <div className="nos-field">
          <label>{t('orders.sheet.col_note', 'Note')}</label>
          <input className="nos-input" value={stop.note} onChange={e => onChange({ note: e.target.value })} />
        </div>
      </div>
      <PackageRows pkgs={stop.pkgs || []} onChange={(list) => onChange({ pkgs: list })} cats={cats || []} catLabel={catLabel || (c => c)}
        firstCat={firstCat} canAdd={canAddPkg !== false} />
      <p className="nos-note">
        {zoneName ? t('orders.sheet.zone_found', { zone: zoneName, defaultValue: 'Zone found · {{zone}}' })
          : hasPin ? t('orders.sheet.outside', 'Outside your delivery areas') : t('orders.sheet.no_pin', 'Search the address or tap the map to drop the pin')}
      </p>
    </div>
  );
}
