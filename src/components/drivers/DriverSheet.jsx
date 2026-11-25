/**
 * DriverSheet — add or edit a driver in the side sheet look of Add merchant and New order (owner, Nov 14 2026: "i need new
 * design fit what we have and also if i opened edit vehicle it should see only edit vehicle"). Replaces the old centred form.
 * Nov 17 2026 (owner): "add driver should open full screen" and "search and select multiple zones for driver". The sheet
 * covers the screen with a dark header band (styles/sheetHead.css); Add and the full Edit put Contact and Vehicle on one
 * side and Work, Pay and the login on the other from 1100 px, one column on phones; a section edit is one column in the
 * middle. Zones: ZoneMultiSelect, form.zone_ids with the main zone first (PUT and POST /drivers take zone_ids).
 * section: 'all' (add, or Edit from the header and the list), 'vehicle' (the profile's Vehicle tab), 'work' (zone, status,
 * joined, notes, pay: the Settings tab), 'contact' (name, phone, email, ID: the Settings tab's Login card). A section edit
 * sends only its own fields (PUT /drivers/:id changes only what it is sent), so editing the vehicle never moves the zone.
 * State lives in pages/Drivers.jsx (form, setForm, saving, error, onSubmit). Styles: the Add merchant sheet (ams-) and
 * DriverSheet.css (dsh-).
 */
import { useTranslation } from 'react-i18next';
import { Xmark, Eye, EyeClosed, InfoCircle, WarningTriangle } from 'iconoir-react';
import useModalA11y from '../../hooks/useModalA11y';
import PhoneInput from '../PhoneInput';
import { VehicleIcon } from './DriversList';
import ZoneMultiSelect from './ZoneMultiSelect';
import '../orders/NewOrderSheet.css';
import '../merchants/AddMerchantSheet.css';
import './DriverSheet.css';
import '../../styles/sheetHead.css';

export const SECTION_FIELDS = {
  contact: ['full_name', 'phone', 'phone_code', 'email', 'national_id'],
  vehicle: ['vehicle_type', 'vehicle_plate', 'vehicle_model', 'vehicle_color', 'license_number'],
  work: ['zone_ids', 'status', 'joined_at', 'notes', 'pay_type', 'pay_rate', 'pay_pickup'],
};
const VEHICLES = ['motorcycle', 'car', 'van', 'truck', 'bicycle'];
const VEHICLE_EN = { motorcycle: 'Motorcycle', car: 'Car', van: 'Van', truck: 'Truck', bicycle: 'Bicycle' };
const STATUS_EN = { available: 'Available', busy: 'Busy', on_break: 'On Break', offline: 'Offline' };

export default function DriverSheet({ mode, section = 'all', driverName, form, setForm, zones, zoneNames = {}, saving, error, showPwd, setShowPwd, onSubmit, onClose }) {
  const { t } = useTranslation();
  const isNew = mode === 'new';
  const show = (s) => isNew || section === 'all' || section === s;
  const both = isNew || section === 'all'; // two columns on a wide screen
  const sheetRef = useModalA11y(true, onClose, { closeOnEsc: !saving });
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));
  const today = new Date().toISOString().slice(0, 10);

  const title = isNew ? t('drivers.sheet.add_title', 'Add a driver')
    : section === 'vehicle' ? t('drivers.sheet.vehicle_title', 'Edit vehicle')
      : section === 'work' ? t('drivers.sheet.work_title', 'Edit work and pay')
        : section === 'contact' ? t('drivers.sheet.contact_title', 'Edit contact details')
          : t('drivers.sheet.edit_title', { name: driverName, defaultValue: 'Edit {{name}}' });
  const sub = isNew ? t('drivers.sheet.add_sub', 'The driver signs in to the Traseallo Driver app with the login made here.')
    : section === 'all' ? t('drivers.sheet.edit_sub', 'Contact, vehicle, work and pay.') : driverName;
  const saveLabel = saving ? t('common.saving', 'Saving…') : isNew ? t('drivers.sheet.add_btn', 'Add driver') : t('drivers.sheet.save_btn', 'Save changes');

  return (
    <div className="nos-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <aside ref={sheetRef} className={`nos ams dsh${both ? ' is-both' : ''}`} role="dialog" aria-modal="true" aria-labelledby="dsh-title" aria-describedby="dsh-sub">
        <header className="ams-head sheet-head">
          <div className="ams-head-text">
            <h2 id="dsh-title">{title}</h2>
            {sub && <p id="dsh-sub">{sub}</p>}
          </div>
          <button type="button" className="ams-x" onClick={onClose} disabled={!!saving} aria-label={t('common.close', 'Close')} title={t('common.close', 'Close')}>
            <Xmark width={16} height={16} aria-hidden="true" />
          </button>
        </header>
        <form className="dsh-form" onSubmit={onSubmit} noValidate={false}>
          <div className="nos-body ams-body">
            <div className="dsh-cols">
            <div className="dsh-col">
            {show('contact') && (
              <section className="ams-sec">
                <h3>{t('drivers.sheet.s_contact', 'Contact')}</h3>
                <div className="ams-row">
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-name">{t('drivers.sheet.name', 'Full name')} <span aria-hidden="true">*</span></label>
                    <input id="dsh-name" className="ams-input" required value={form.full_name} onChange={set('full_name')} autoComplete="off" data-autofocus />
                  </div>
                  <div className="ams-field">
                    <span className="ams-label" id="dsh-phone-l">{t('drivers.sheet.phone', 'Mobile number')} <span aria-hidden="true">*</span></span>
                    <PhoneInput required value={form.phone} onChange={v => setForm(f => ({ ...f, phone: v }))}
                      phoneCode={form.phone_code} onPhoneCodeChange={c => setForm(f => ({ ...f, phone_code: c }))} aria-labelledby="dsh-phone-l" />
                  </div>
                </div>
                <div className="ams-row">
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-email">{t('drivers.sheet.email', 'Email (optional)')}</label>
                    <input id="dsh-email" className="ams-input" type="email" dir="ltr" value={form.email} onChange={set('email')} autoComplete="off" />
                  </div>
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-nid">{t('drivers.sheet.national_id', 'ID number (optional)')}</label>
                    <input id="dsh-nid" className="ams-input" dir="ltr" value={form.national_id} onChange={set('national_id')} autoComplete="off" />
                  </div>
                </div>
              </section>
            )}

            {show('vehicle') && (
              <section className="ams-sec">
                <h3 id="dsh-veh-l">{t('drivers.sheet.s_vehicle', 'Vehicle')}</h3>
                <div className="dsh-vehicles" role="radiogroup" aria-labelledby="dsh-veh-l">
                  {VEHICLES.map(v => (
                    <button key={v} type="button" role="radio" aria-checked={form.vehicle_type === v}
                      className={`dsh-vehicle${form.vehicle_type === v ? ' on' : ''}`} onClick={() => setForm(f => ({ ...f, vehicle_type: v }))}>
                      <VehicleIcon type={v} size="sm" />
                      <span>{t(`drivers.vehicle.${v}`, { defaultValue: VEHICLE_EN[v] })}</span>
                    </button>
                  ))}
                </div>
                <div className="ams-row">
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-plate">{t('drivers.sheet.plate', 'Plate number')}</label>
                    <input id="dsh-plate" className="ams-input" dir="ltr" value={form.vehicle_plate} onChange={set('vehicle_plate')} autoComplete="off" />
                  </div>
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-licence">{t('drivers.sheet.licence', 'Driving licence number')}</label>
                    <input id="dsh-licence" className="ams-input" dir="ltr" value={form.license_number} onChange={set('license_number')} autoComplete="off" />
                  </div>
                </div>
                <div className="ams-row">
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-model">{t('drivers.sheet.model', 'Model (optional)')}</label>
                    <input id="dsh-model" className="ams-input" value={form.vehicle_model} onChange={set('vehicle_model')} autoComplete="off" />
                  </div>
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-colour">{t('drivers.sheet.colour', 'Colour (optional)')}</label>
                    <input id="dsh-colour" className="ams-input" value={form.vehicle_color} onChange={set('vehicle_color')} autoComplete="off" />
                  </div>
                </div>
              </section>
            )}
            </div>

            <div className="dsh-col">
            {show('work') && (
              <section className="ams-sec">
                <h3>{t('drivers.sheet.s_work', 'Work')}</h3>
                <div className="ams-field">
                  <label className="ams-label" id="dsh-zones-l" htmlFor="dsh-zones">{t('drivers.sheet.zones', 'Zones')}</label>
                  <ZoneMultiSelect inputId="dsh-zones" labelledBy="dsh-zones-l" zones={zones} names={zoneNames} disabled={!!saving}
                    value={form.zone_ids || []} onChange={(ids) => setForm(f => ({ ...f, zone_ids: ids }))} />
                  <p className="ams-hint"><InfoCircle width={12} height={12} aria-hidden="true" /> {t('drivers.zones_pick.hint', 'Pick one or more. The first is the main zone, and the driver gets orders in all of them.')}</p>
                </div>
                <div className="ams-row">
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-status">{t('drivers.sheet.status', 'Status')}</label>
                    <select id="dsh-status" className="ams-input ams-select" value={form.status} onChange={set('status')}>
                      {Object.keys(STATUS_EN).map(k => <option key={k} value={k}>{t(`drivers.status.${k}`, { defaultValue: STATUS_EN[k] })}</option>)}
                    </select>
                  </div>
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-joined">{t('drivers.sheet.joined', 'Joined on')}</label>
                    <input id="dsh-joined" className="ams-input" type="date" max={today} value={form.joined_at} onChange={set('joined_at')} />
                  </div>
                </div>
                <div className="ams-field">
                  <label className="ams-label" htmlFor="dsh-notes">{t('drivers.sheet.notes', 'Notes for the team (optional)')}</label>
                  <textarea id="dsh-notes" className="ams-input dsh-notes" rows={3} value={form.notes} onChange={set('notes')} />
                </div>
              </section>
            )}

            {show('work') && (
              <section className="ams-sec">
                <h3>{t('drivers.sheet.s_pay', 'Pay')}</h3>
                <p className="ams-hint">{t('drivers.sheet.pay_hint', 'Leave the amounts empty to pay this driver the company rates. A change counts for work done from now on.')}</p>
                <div className="ams-row dsh-row3">
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-pay-type">{t('drivers.sheet.pay_type', 'Paid per delivery as')}</label>
                    <select id="dsh-pay-type" className="ams-input ams-select" value={form.pay_type} onChange={set('pay_type')}>
                      <option value="fixed">{t('drivers.sheet.pay_fixed', 'An amount')}</option>
                      <option value="percentage">{t('drivers.sheet.pay_pct', 'A percent of the fee')}</option>
                    </select>
                  </div>
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-pay-rate">{form.pay_type === 'percentage' ? t('drivers.sheet.rate_pct', 'Percent per delivery') : t('drivers.sheet.rate_fixed', 'Amount per delivery')}</label>
                    <input id="dsh-pay-rate" className="ams-input" type="number" min="0" max={form.pay_type === 'percentage' ? 100 : undefined} step="0.01" inputMode="decimal" dir="ltr"
                      value={form.pay_rate} onChange={set('pay_rate')} placeholder={t('drivers.sheet.company_rate', 'Company rate')} />
                  </div>
                  <div className="ams-field">
                    <label className="ams-label" htmlFor="dsh-pay-pickup">{t('drivers.sheet.pickup', 'Amount per pickup')}</label>
                    <input id="dsh-pay-pickup" className="ams-input" type="number" min="0" step="0.01" inputMode="decimal" dir="ltr"
                      value={form.pay_pickup} onChange={set('pay_pickup')} placeholder={t('drivers.sheet.company_rate', 'Company rate')} />
                  </div>
                </div>
              </section>
            )}

            {isNew && (
              <section className="ams-sec">
                <h3>{t('drivers.sheet.s_login', 'App login')}</h3>
                <div className="ams-field">
                  <label className="ams-label" htmlFor="dsh-pwd">{t('drivers.sheet.password', 'Password (optional)')}</label>
                  <div className="dsh-pwd">
                    <input id="dsh-pwd" className="ams-input" dir="ltr" type={showPwd ? 'text' : 'password'} value={form.password} onChange={set('password')} autoComplete="new-password" />
                    <button type="button" className="dsh-pwd-eye" onClick={() => setShowPwd(s => !s)} aria-label={showPwd ? t('drivers.sheet.hide_pwd', 'Hide password') : t('drivers.sheet.show_pwd', 'Show password')}>
                      {showPwd ? <EyeClosed width={16} height={16} /> : <Eye width={16} height={16} />}
                    </button>
                  </div>
                  <p className="ams-hint"><InfoCircle width={12} height={12} aria-hidden="true" /> {t('drivers.sheet.password_hint', 'Leave empty and we make one. At least 8 characters with a letter and a number. You can reset it any time.')}</p>
                </div>
              </section>
            )}
            </div>
            </div>
          </div>
          <footer className="ams-foot">
            {error && <p className="ams-alert" role="alert"><WarningTriangle width={16} height={16} aria-hidden="true" /> {error}</p>}
            <span className="ams-foot-note" />
            <button type="button" className="ams-btn" onClick={onClose} disabled={!!saving}>{t('common.cancel', 'Cancel')}</button>
            <button type="submit" className="ams-btn primary" disabled={!!saving}>{saveLabel}</button>
          </footer>
        </form>
      </aside>
    </div>
  );
}
