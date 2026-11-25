/**
 * FirstRunDialog: the first run popup on the live map (admins, once per company).
 *
 *   Step 1  "One thing before you start"         Logistics company or Merchant (settings key business_type)
 *   Step 2  "Where do you send orders from?"     company phone and the dispatch point (PlacePicker: address
 *                                                search + pin, components/places), the saved pickup places
 *                                                (`places`), and up to 4 more warehouses (name + PlacePicker)
 *   Step 3  "Ready to create your first order"   create an order, or take the map tour
 *
 * Step 2's payload: phone, address, city, company_lat, company_lng as before, plus `places`
 * ([{ name, address, area, city, lat, lng }], only filled cards) when warehouses were added. The page saves
 * them as pickup places (docs/pickup-places-2026-11/CONTRACTS.md). A card leaves the form once a saved place
 * with its name is in `places`, so a retry after a partial save sends only the rest.
 *
 * The page owns the open state, the step and the saving (PUT /api/settings). Continue, Decide later and
 * Save and continue only call the page's handler (onChooseType / onSaveDetails): the page moves to the
 * next step when the save worked, and stays (showing `error`) when it did not. While a handler's promise
 * is pending the dialog is busy. The dialog itself calls onStep only for Skip (step 2 to 3), the "back to
 * step" dots, and when a handler is missing.
 *
 * Renders in a portal on <body> (or on the full screen element while the map is full screen), at
 * z-index 10050, so it sits above the shell, the map and its panels.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DeliveryTruck, Box, Plus, Compass, Xmark, WarningCircle, Building, Trash } from 'iconoir-react';
import PhoneInput, { getPhoneCodeForCountry, loadCountries, PHONE_CODES } from '../PhoneInput';
import PlacePicker from '../places/PlacePicker';
import { coordsText } from '../places/placeSearch';
import useModalA11y from '../../hooks/useModalA11y';
import { isRtlLang } from '../../lib/rtl';
import { phoneProblem } from '../../lib/phone';
import { validGPS, num } from './geo';
import './lv-firstrun.css';

const STEP_NUMBERS = [1, 2, 3];

const BUSINESS_TYPES = [
  {
    value: 'logistics', Icon: DeliveryTruck,
    titleKey: 'firstRun.type.logistics.title', title: 'Logistics company',
    textKey: 'firstRun.type.logistics.text', text: 'I deliver for merchants and clients. I manage merchants, a driver fleet and cash settlement.',
  },
  {
    value: 'merchant', Icon: Box,
    titleKey: 'firstRun.type.merchant.title', title: 'Shipper',
    textKey: 'firstRun.type.merchant.text', text: 'I ship my own orders with my own drivers.',
  },
];
const isBusinessType = (v) => BUSINESS_TYPES.some(b => b.value === v);

const round7 = (v) => Math.round(Number(v) * 1e7) / 1e7;

/* Warehouses step 2 can add besides the main address (5 places in all); more on the Warehouses page */
const MAX_EXTRA_PLACES = 4;
/* Warehouse names match in any case and without outer spaces (as the server checks them) */
const nameKey = (v) => String(v ?? '').trim().toLowerCase();

/* What a warehouse saves as its address: the picked street line less the area (a warehouse keeps area and
   city apart), or the coordinates of a point with no address */
function streetOf(p) {
  const line = String(p?.line || '').trim();
  const area = String(p?.area || '').trim();
  if (line && area) {
    const l = line.toLowerCase();
    const a = area.toLowerCase();
    if (l === a) return '';
    if (l.endsWith(`, ${a}`)) return line.slice(0, line.length - area.length - 2).trim();
  }
  if (line) return line;
  if (area || p?.city) return '';
  return p?.address || coordsText(p.lat, p.lng);
}

/* Where the portal goes: the full screen element while the map is full screen (anything outside it is not
   drawn then), else <body>. */
const portalHost = () => (typeof document === 'undefined' ? null : (document.fullscreenElement || document.body));
function usePortalHost() {
  const [host, setHost] = useState(portalHost);
  useEffect(() => {
    const onChange = () => setHost(portalHost());
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  return host;
}

/* A stored phone ("+971 50 1234567") as the picker's code and local number. The longest matching code
   wins. Without a code the number keeps the country's default code. */
function splitPhone(stored, fallbackCode) {
  const raw = String(stored || '').replace(/[\s\-().]/g, '');
  if (!raw) return { code: fallbackCode, number: '' };
  if (!/^(\+|00)/.test(raw)) return { code: fallbackCode, number: raw.replace(/\D/g, '') };
  const digits = raw.replace(/^(\+|00)/, '').replace(/\D/g, '');
  const hit = PHONE_CODES
    .map(c => ({ code: c.code, d: String(c.code || '').replace(/\D/g, '') }))
    .filter(c => c.d && digits.startsWith(c.d))
    .sort((a, b) => b.d.length - a.d.length)[0];
  return hit ? { code: hit.code, number: digits.slice(hit.d.length) } : { code: fallbackCode, number: digits };
}

const placeFromDetails = (d) => {
  const ok = validGPS(d?.company_lat, d?.company_lng);
  return {
    address: d?.address || '',
    city: d?.city || '',
    lat: ok ? num(d.company_lat) : null,
    lng: ok ? num(d.company_lng) : null,
  };
};

/**
 * Step 2's form, kept for as long as the dialog is mounted so going back a step keeps what was typed.
 * It follows `details` (GET /api/settings, which may arrive after the dialog opens) until the person
 * edits that part of the form. The extra warehouses (cards) live here too.
 */
function useDetailsForm(details, places) {
  const [phone, setPhone] = useState(() => ({ code: getPhoneCodeForCountry(details?.country), number: '' }));
  const [place, setPlace] = useState(() => placeFromDetails(details));
  const [query, setQuery] = useState(() => details?.address || '');
  const dirty = useRef({ phone: false, place: false });
  const [cards, setCards] = useState([]); // extra warehouses: { key, name, place, query }
  const nextKey = useRef(1);

  const addCard = useCallback(() => {
    const key = nextKey.current;
    nextKey.current += 1;
    setCards(cs => (cs.length >= MAX_EXTRA_PLACES ? cs : [...cs, { key, name: '', place: null, query: '' }]));
    return key;
  }, []);
  const updateCard = useCallback((key, patch) => {
    setCards(cs => cs.map(c => (c.key === key ? { ...c, ...patch } : c)));
  }, []);
  const removeCard = useCallback((key) => {
    setCards(cs => cs.filter(c => c.key !== key));
  }, []);

  // A card whose warehouse is saved now (a place with its name is in the list) leaves the form
  useEffect(() => {
    if (!Array.isArray(places) || !places.length) return;
    const saved = new Set(places.map(p => nameKey(p.name)));
    setCards(cs => {
      const left = cs.filter(c => !(nameKey(c.name) && saved.has(nameKey(c.name))));
      return left.length === cs.length ? cs : left;
    });
  }, [places]);

  // The split needs the full list of country codes, which loads from the API
  useEffect(() => {
    let alive = true;
    loadCountries().then(() => {
      if (!alive || dirty.current.phone) return;
      setPhone(splitPhone(details?.phone, getPhoneCodeForCountry(details?.country)));
    });
    return () => { alive = false; };
  }, [details?.phone, details?.country]);

  useEffect(() => {
    if (dirty.current.place) return;
    const p = placeFromDetails(details);
    setPlace(p);
    setQuery(p.address);
  }, [details?.address, details?.city, details?.company_lat, details?.company_lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return { phone, setPhone, place, setPlace, query, setQuery, dirty, cards, addCard, updateCard, removeCard };
}

function ErrorNote({ message }) {
  if (!message) return null;
  return (
    <div className="lv-fr-error" role="alert">
      <WarningCircle width={18} height={18} aria-hidden="true" />
      <span>{String(message)}</span>
    </div>
  );
}

function BusyLabel({ busy, t, children }) {
  if (!busy) return children;
  return (
    <>
      <span className="lv-fr-spin" aria-hidden="true" />
      {t('firstRun.saving', 'Saving')}
    </>
  );
}

/* ── Step 1: business type ───────────────────────────────────────── */
function TypeStep({ t, rtl, ids, initial, busy, error, onContinue, onLater }) {
  const [choice, setChoice] = useState(isBusinessType(initial) ? initial : null);
  const optionRefs = useRef([]);
  const optionId = useId();

  // A type saved earlier (the settings may arrive after the dialog opened)
  useEffect(() => {
    if (isBusinessType(initial)) setChoice(c => c || initial);
  }, [initial]);

  const onOptionKey = (e, i) => {
    const forward = rtl ? ['ArrowDown', 'ArrowLeft'] : ['ArrowDown', 'ArrowRight'];
    const backward = rtl ? ['ArrowUp', 'ArrowRight'] : ['ArrowUp', 'ArrowLeft'];
    const n = BUSINESS_TYPES.length;
    let j = null;
    if (forward.includes(e.key)) j = (i + 1) % n;
    else if (backward.includes(e.key)) j = (i - 1 + n) % n;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = n - 1;
    if (j === null) return;
    e.preventDefault();
    setChoice(BUSINESS_TYPES[j].value);
    optionRefs.current[j]?.focus();
  };

  return (
    <>
      <h2 id={ids.title} className="lv-fr-title">{t('firstRun.type.title', 'One thing before you start')}</h2>
      <p id={ids.lead} className="lv-fr-lead">
        {t('firstRun.type.text', 'It shapes your setup steps and your order form. Everything else you can fill in as you go.')}
      </p>

      <div className="lv-fr-options" role="radiogroup" aria-labelledby={ids.title}>
        {BUSINESS_TYPES.map((o, i) => {
          const on = choice === o.value;
          const tabbable = on || (!choice && i === 0);
          return (
            <button
              key={o.value}
              ref={(el) => { optionRefs.current[i] = el; }}
              type="button"
              role="radio"
              aria-checked={on}
              aria-labelledby={`${optionId}-${o.value}-t`}
              aria-describedby={`${optionId}-${o.value}-d`}
              tabIndex={tabbable ? 0 : -1}
              data-autofocus={tabbable ? '' : undefined}
              className={`lv-fr-option${on ? ' is-on' : ''}`}
              onClick={() => setChoice(o.value)}
              onKeyDown={(e) => onOptionKey(e, i)}
              disabled={busy}
            >
              <span className="lv-fr-option-icon" aria-hidden="true"><o.Icon width={22} height={22} /></span>
              <span className="lv-fr-option-body">
                <span id={`${optionId}-${o.value}-t`} className="lv-fr-option-title">{t(o.titleKey, o.title)}</span>
                <span id={`${optionId}-${o.value}-d`} className="lv-fr-option-text">{t(o.textKey, o.text)}</span>
              </span>
              <span className="lv-fr-radio" aria-hidden="true" />
            </button>
          );
        })}
      </div>

      <ErrorNote message={error} />

      <div className="lv-fr-actions">
        <button
          type="button"
          className="lv-fr-btn lv-fr-btn--primary"
          disabled={!choice || busy}
          onClick={() => onContinue(choice)}
        >
          <BusyLabel busy={busy} t={t}>{t('common.continue', 'Continue')}</BusyLabel>
        </button>
        <button type="button" className="lv-fr-link" disabled={busy} onClick={onLater}>
          {t('firstRun.type.later', 'Decide later')}
        </button>
      </div>
    </>
  );
}

/* ── Step 2: the saved pickup places, and one card per new warehouse ── */
function SavedPlaces({ t, places, busy, onLeave }) {
  const titleId = useId();
  if (!places.length) return null;
  return (
    <div className="lv-fr-saved">
      <div className="lv-fr-saved-head">
        <p id={titleId} className="lv-fr-saved-title">{t('firstRun.places.saved_title', 'Saved warehouses')}</p>
        <Link
          to="/warehouses"
          className="lv-fr-manage"
          aria-disabled={busy || undefined}
          // Leaving for the Warehouses page closes the popup the usual way (it counts as seen)
          onClick={(e) => { if (busy) e.preventDefault(); else onLeave?.(); }}
        >
          {t('firstRun.places.manage', 'Manage warehouses')}
        </Link>
      </div>
      <ul className="lv-fr-saved-list" aria-labelledby={titleId}>
        {places.map((p) => {
          const address = p.full_address || [p.address, p.area, p.city].filter(Boolean).join(', ');
          return (
            <li key={p.id} className="lv-fr-saved-item">
              <span className="lv-fr-saved-icon" aria-hidden="true"><Building width={18} height={18} /></span>
              <span className="lv-fr-saved-body">
                <span className="lv-fr-saved-name">{p.name}</span>
                {address ? <span className="lv-fr-saved-addr">{address}</span> : null}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PlaceCard({ t, card, n, ids, country, error, busy, onEdit, onRemove, onResolving }) {
  const title = t('firstRun.places.card_label', { n, defaultValue: 'Warehouse {{n}}' });
  return (
    <div className="lv-fr-place" role="group" aria-label={title}>
      <div className="lv-fr-place-head">
        <label className="lv-fr-label" htmlFor={ids.name}>{t('firstRun.places.name_label', 'Warehouse name')}</label>
        <button
          type="button"
          className="lv-fr-place-remove"
          onClick={onRemove}
          disabled={busy}
          aria-label={t('firstRun.places.remove_label', { n, defaultValue: 'Remove warehouse {{n}}' })}
        >
          <Trash width={16} height={16} aria-hidden="true" />
          <span>{t('firstRun.places.remove', 'Remove')}</span>
        </button>
      </div>
      <input
        id={ids.name}
        className="lv-fr-input"
        type="text"
        autoComplete="off"
        maxLength={120}
        placeholder={title}
        value={card.name}
        onChange={(e) => onEdit({ name: e.target.value })}
        aria-invalid={error?.name ? true : undefined}
        aria-describedby={error?.name ? ids.nameErr : undefined}
      />
      {error?.name ? <p id={ids.nameErr} className="lv-fr-field-error" role="alert">{error.name}</p> : null}

      <div className="lv-fr-place-map">
        <PlacePicker
          value={card.place}
          onChange={(next) => onEdit({ place: next })}
          query={card.query}
          onQueryChange={(text) => onEdit({ query: text })}
          country={country}
          label={t('warehouses.f.address', 'Address')}
          inputId={ids.search}
          height={160}
          onResolving={onResolving}
          invalid={!!error?.pin}
          describedBy={error?.pin ? ids.pinErr : undefined}
        />
      </div>
      {error?.pin ? <p id={ids.pinErr} className="lv-fr-field-error" role="alert">{error.pin}</p> : null}
    </div>
  );
}

/* ── Step 2: phone and dispatch point ────────────────────────────── */
function DetailsStep({ t, ids, form, details, places, busy, error, onSave, onSkip, onLeave }) {
  const { phone, setPhone, place, setPlace, query, setQuery, dirty, cards, addCard, updateCard, removeCard } = form;
  const hasPoint = validGPS(place.lat, place.lng);
  const saved = Array.isArray(places) ? places : [];
  const baseId = useId();
  const phoneId = `${baseId}-phone`;
  const needId = `${baseId}-need`;
  const phoneErrId = `${baseId}-phone-err`;
  const addId = `${baseId}-add`;
  const cardIds = (key) => ({ name: `${baseId}-wh${key}-name`, nameErr: `${baseId}-wh${key}-name-err`, search: `${baseId}-wh${key}-search`, pinErr: `${baseId}-wh${key}-pin-err` });

  // The pickers finding the address of a new point ('main' or a card key): no saving meanwhile
  const [resolving, setResolving] = useState({});
  const [phoneError, setPhoneError] = useState('');
  const [cardErrors, setCardErrors] = useState({}); // by card key: { name, pin }

  const setResolvingFor = useCallback((key, on) => {
    setResolving((r) => {
      if (!!r[key] === on) return r;
      const next = { ...r };
      if (on) next[key] = true;
      else delete next[key];
      return next;
    });
  }, []);
  const onMainResolving = useCallback((on) => setResolvingFor('main', on), [setResolvingFor]);

  /* Extra warehouses: an edit clears that part's message; a new card takes the focus, a removed one gives it
     to the add button */
  const focusNext = useRef('');
  useEffect(() => {
    if (!focusNext.current) return;
    const el = document.getElementById(focusNext.current);
    focusNext.current = '';
    el?.focus();
  }, [cards]);

  const editCard = (key, patch) => {
    updateCard(key, patch);
    const part = 'name' in patch ? 'name' : 'place' in patch ? 'pin' : '';
    if (part) setCardErrors(es => (es[key]?.[part] ? { ...es, [key]: { ...es[key], [part]: '' } } : es));
  };
  const addPlace = () => {
    if (busy || cards.length >= MAX_EXTRA_PLACES) return;
    focusNext.current = cardIds(addCard()).name;
  };
  const removePlace = (key) => {
    if (busy) return;
    removeCard(key);
    setCardErrors((es) => {
      const next = { ...es };
      delete next[key];
      return next;
    });
    focusNext.current = addId;
  };

  /* The filled cards to save, and the messages of the half filled ones. A card with no name and no point is
     left out; a name already in use (a saved place or another card) is refused here, not skipped. */
  const checkCards = () => {
    const taken = new Set(saved.map(p => nameKey(p.name)));
    const out = [];
    const errors = {};
    let focusId = '';
    for (const c of cards) {
      const name = String(c.name || '').trim();
      const pinned = validGPS(c.place?.lat, c.place?.lng);
      if (!name && !pinned) continue;
      const e = {};
      if (!name) e.name = t('firstRun.places.need_name', 'Give this warehouse a name');
      else if (taken.has(nameKey(name))) e.name = t('warehouses.err.NAME_TAKEN', 'Another warehouse has this name.');
      if (!pinned) e.pin = t('firstRun.places.need_pin', 'Put this warehouse on the map');
      if (name) taken.add(nameKey(name));
      if (e.name || e.pin) {
        errors[c.key] = e;
        if (!focusId) focusId = e.name ? cardIds(c.key).name : cardIds(c.key).search;
        continue;
      }
      out.push({
        name,
        address: streetOf(c.place),
        area: c.place.area || '',
        city: c.place.city || '',
        lat: round7(c.place.lat),
        lng: round7(c.place.lng),
      });
    }
    return { places: out, errors, focusId };
  };

  /* Dispatch point: a pick, or typing in its search, makes it the person's own (details no longer replace it) */
  const onPlace = useCallback((next) => {
    dirty.current.place = true;
    setPlace(next);
  }, [dirty, setPlace]);
  const onQuery = useCallback((text) => {
    dirty.current.place = true;
    setQuery(text);
  }, [dirty, setQuery]);

  /* Phone */
  const onPhoneNumber = (v) => {
    dirty.current.phone = true;
    setPhoneError('');
    setPhone(p => ({ ...p, number: v }));
  };
  const onPhoneCode = (code) => {
    dirty.current.phone = true;
    setPhoneError('');
    setPhone(p => ({ ...p, code }));
  };

  const number = String(phone.number || '').trim();
  // A card with a name or a point counts: Save then either sends it or says what it still needs
  const cardsTouched = cards.some(c => String(c.name || '').trim() || validGPS(c.place?.lat, c.place?.lng));
  const needsOne = !busy && !number && !hasPoint && !cardsTouched;
  const canSave = !busy && !Object.keys(resolving).length && (number.length > 0 || hasPoint || cardsTouched);

  const save = () => {
    if (!canSave) return;
    const payload = {};
    let focusId = '';
    if (number) {
      if (dirty.current.phone) {
        // A company line may be a landline or a 600 number, so only the length is checked
        const bad = phoneProblem(`${phone.code}${number}`);
        if (bad && !bad.mobile) {
          let message;
          if (!bad.code) message = t('firstRun.details.phone_digits', { min: bad.min, max: bad.max, defaultValue: 'Check the phone number: it needs {{min}} to {{max}} digits.' });
          else if (bad.min === bad.max) message = t('firstRun.details.phone_exact', { code: bad.code, n: bad.min, defaultValue: 'Check the phone number: after {{code}} it needs {{n}} digits.' });
          else message = t('firstRun.details.phone_invalid', { code: bad.code, min: bad.min, max: bad.max, defaultValue: 'Check the phone number: after {{code}} it needs {{min}} to {{max}} digits.' });
          setPhoneError(message);
          focusId = phoneId;
        } else {
          payload.phone = `${phone.code} ${number}`;
        }
      } else {
        // Untouched: send the saved number exactly as it was stored
        payload.phone = details?.phone || `${phone.code} ${number}`;
      }
    }
    // Every message shows at once; the first field with one takes the focus
    const extra = checkCards();
    setCardErrors(extra.errors);
    if (!focusId) focusId = extra.focusId;
    if (focusId) {
      document.getElementById(focusId)?.focus();
      return;
    }
    if (hasPoint) {
      // The address of the picked result or of the pin (reverse lookup), never half typed search text
      payload.address = place.line || place.address || (dirty.current.place ? coordsText(place.lat, place.lng) : '');
      payload.city = place.city || '';
      payload.company_lat = round7(place.lat);
      payload.company_lng = round7(place.lng);
    }
    if (extra.places.length) payload.places = extra.places;
    onSave(payload);
  };

  return (
    <>
      <h2 id={ids.title} className="lv-fr-title" tabIndex={-1} data-autofocus="">
        {t('firstRun.details.title', 'Where do you send orders from?')}
      </h2>
      <p id={ids.lead} className="lv-fr-lead">
        {t('firstRun.details.text', 'We use it to centre your map, and as your address when you send orders yourself.')}
      </p>

      <div className="lv-fr-fields">
        <div className="lv-fr-field">
          <label className="lv-fr-label" htmlFor={phoneId}>{t('firstRun.details.phone_label', 'Company phone')}</label>
          <PhoneInput
            id={phoneId}
            value={phone.number}
            onChange={onPhoneNumber}
            phoneCode={phone.code}
            onPhoneCodeChange={onPhoneCode}
            placeholder={t('firstRun.details.phone_placeholder', 'Phone number')}
            searchPlaceholder={t('signup.search_country', 'Search country...')}
          />
          {phoneError ? <p id={phoneErrId} className="lv-fr-field-error" role="alert">{phoneError}</p> : null}
        </div>

        <div className="lv-fr-field">
          <PlacePicker
            value={place}
            onChange={onPlace}
            query={query}
            onQueryChange={onQuery}
            country={details?.country}
            label={t('firstRun.details.address_label', 'Dispatch address')}
            onResolving={onMainResolving}
          />
        </div>

        <div className="lv-fr-places">
          <SavedPlaces t={t} places={saved} busy={busy} onLeave={onLeave} />
          {cards.map((c, i) => (
            <PlaceCard
              key={c.key}
              t={t}
              card={c}
              n={2 + saved.length + i}
              ids={cardIds(c.key)}
              country={details?.country}
              error={cardErrors[c.key]}
              busy={busy}
              onEdit={(patch) => editCard(c.key, patch)}
              onRemove={() => removePlace(c.key)}
              onResolving={(on) => setResolvingFor(c.key, on)}
            />
          ))}
          {cards.length < MAX_EXTRA_PLACES ? (
            <button id={addId} type="button" className="lv-fr-add" onClick={addPlace} disabled={busy}>
              <Plus width={18} height={18} aria-hidden="true" />
              {t('firstRun.places.add', 'Add another warehouse')}
            </button>
          ) : (
            <p className="lv-fr-places-note">{t('firstRun.places.more_later', 'You can add more warehouses on the Warehouses page.')}</p>
          )}
        </div>
      </div>

      <ErrorNote message={error} />

      <div className="lv-fr-actions">
        <button
          type="button"
          className="lv-fr-btn lv-fr-btn--primary"
          disabled={!canSave}
          aria-describedby={needsOne ? needId : undefined}
          onClick={save}
          data-modal-primary=""
        >
          <BusyLabel busy={busy} t={t}>{t('firstRun.details.save', 'Save and continue')}</BusyLabel>
        </button>
        {needsOne ? (
          <p id={needId} className="lv-fr-note">{t('firstRun.details.needs_one', 'Add a phone number or a point on the map to save.')}</p>
        ) : null}
        <button type="button" className="lv-fr-link" disabled={busy} onClick={onSkip}>
          {t('firstRun.details.skip', 'Skip')}
        </button>
      </div>
    </>
  );
}

/* ── Step 3: first order or tour ─────────────────────────────────── */
function ReadyStep({ t, ids, busy, error, onCreateOrder, onStartTour, onSkip }) {
  const cardId = useId();
  return (
    <>
      <h2 id={ids.title} className="lv-fr-title">{t('firstRun.ready.title', 'Ready to create your first order')}</h2>
      <p id={ids.lead} className="lv-fr-lead">
        {t('firstRun.ready.text', 'Add an order and watch it land on the map. Or take a one minute look around first.')}
      </p>

      <div className="lv-fr-cards">
        <button
          type="button"
          className="lv-fr-card lv-fr-card--primary"
          onClick={() => onCreateOrder?.()}
          disabled={busy}
          aria-labelledby={`${cardId}-create-t`}
          aria-describedby={`${cardId}-create-d`}
          data-autofocus=""
        >
          <span className="lv-fr-card-icon" aria-hidden="true"><Plus width={22} height={22} /></span>
          <span className="lv-fr-card-body">
            <span id={`${cardId}-create-t`} className="lv-fr-card-title">{t('firstRun.ready.create', 'Create your first order')}</span>
            <span id={`${cardId}-create-d`} className="lv-fr-card-text">{t('firstRun.ready.create_text', 'Save it and it lands here, ready for a driver.')}</span>
          </span>
        </button>
        <button
          type="button"
          className="lv-fr-card"
          onClick={() => onStartTour?.()}
          disabled={busy}
          aria-labelledby={`${cardId}-tour-t`}
          aria-describedby={`${cardId}-tour-d`}
        >
          <span className="lv-fr-card-icon" aria-hidden="true"><Compass width={22} height={22} /></span>
          <span className="lv-fr-card-body">
            <span id={`${cardId}-tour-t`} className="lv-fr-card-title">{t('firstRun.ready.tour', 'See what you can do')}</span>
            <span id={`${cardId}-tour-d`} className="lv-fr-card-text">{t('firstRun.ready.tour_text', 'A short tour of this screen.')}</span>
          </span>
        </button>
      </div>

      <ErrorNote message={error} />

      <div className="lv-fr-actions">
        <button type="button" className="lv-fr-link" disabled={busy} onClick={onSkip}>
          {t('firstRun.ready.skip', 'Skip for now')}
        </button>
      </div>
    </>
  );
}

/* ── The dialog ──────────────────────────────────────────────────── */
export default function FirstRunDialog({
  open = false,
  step = 1,
  onStep,
  businessType = null,
  details = null,
  places = null,
  saving = false,
  error = '',
  onChooseType,
  onSaveDetails,
  onCreateOrder,
  onStartTour,
  onClose,
}) {
  const { t, i18n } = useTranslation();
  const rtl = isRtlLang(i18n.language);
  const current = STEP_NUMBERS.includes(Number(step)) ? Number(step) : 1;
  const [pending, setPending] = useState(false);
  const busy = !!saving || pending;
  const form = useDetailsForm(details, places);
  const baseId = useId();
  const ids = { title: `${baseId}-title`, lead: `${baseId}-lead` };
  const host = usePortalHost();

  // Set again on every mount: StrictMode mounts, unmounts and mounts again in development
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // The page's error belongs to the step it was raised on (Skip after a failed save must not carry it on)
  const shownError = String(error || '');
  const [errorAt, setErrorAt] = useState({ error: shownError, step: current });
  if (errorAt.error !== shownError) setErrorAt({ error: shownError, step: current });
  const stepError = shownError && errorAt.step === current ? shownError : '';

  const requestClose = useCallback(() => {
    if (!busy) onClose?.();
  }, [busy, onClose]);
  const dialogRef = useModalA11y(open, requestClose, { closeOnEsc: !busy });

  // The phone country list is a portal on <body> at z-index 10000: lift it above this dialog
  useEffect(() => {
    if (!open) return undefined;
    document.body.classList.add('lv-fr-open');
    return () => document.body.classList.remove('lv-fr-open');
  }, [open]);

  // A new step: back to the top, focus on its first control (or its title)
  const shownStep = useRef(null);
  useEffect(() => {
    if (!open) { shownStep.current = null; return undefined; }
    const before = shownStep.current;
    shownStep.current = current;
    if (before === null || before === current) return undefined;
    const raf = window.requestAnimationFrame(() => {
      const root = dialogRef.current;
      if (!root) return;
      root.scrollTop = 0;
      const target = root.querySelector('[data-autofocus]') || root.querySelector('h2');
      if (target) {
        try { target.focus({ preventScroll: true }); } catch { target.focus(); }
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, current, dialogRef]);

  /* Call the page's handler; the page moves the step (see the header comment). Busy while it saves. */
  const run = useCallback((handler, arg, next) => {
    if (typeof handler !== 'function') { onStep?.(next); return; }
    let result;
    try {
      result = handler(arg);
    } catch {
      return;
    }
    if (result && typeof result.then === 'function') {
      setPending(true);
      const done = () => { if (mounted.current) setPending(false); };
      result.then(done, done);
    }
  }, [onStep]);

  if (!open || !host) return null;

  const goTo = (n) => { if (!busy) onStep?.(n); };

  return createPortal(
    <div className="lv-fr-scrim">
      <div
        ref={dialogRef}
        className="lv-fr"
        role="dialog"
        aria-modal="true"
        aria-labelledby={ids.title}
        aria-describedby={ids.lead}
        aria-busy={busy || undefined}
      >
        <div className="lv-fr-top">
          <ol className="lv-fr-dots" aria-label={t('firstRun.step_of', 'Step {{n}} of {{total}}', { n: current, total: STEP_NUMBERS.length })}>
            {STEP_NUMBERS.map(n => (
              <li key={n}>
                {n < current ? (
                  <button
                    type="button"
                    className="lv-fr-dot is-done"
                    onClick={() => goTo(n)}
                    disabled={busy}
                    aria-label={t('firstRun.back_to_step', 'Back to step {{n}}', { n })}
                    title={t('firstRun.back_to_step', 'Back to step {{n}}', { n })}
                  />
                ) : (
                  <span className={`lv-fr-dot${n === current ? ' is-current' : ''}`} aria-current={n === current ? 'step' : undefined} />
                )}
              </li>
            ))}
          </ol>
          <button
            type="button"
            className="lv-fr-close"
            onClick={requestClose}
            disabled={busy}
            aria-label={t('common.close', 'Close')}
            title={t('common.close', 'Close')}
          >
            <Xmark width={20} height={20} />
          </button>
        </div>

        {current === 1 && (
          <TypeStep
            t={t}
            rtl={rtl}
            ids={ids}
            initial={businessType}
            busy={busy}
            error={stepError}
            onContinue={(type) => run(onChooseType, type, 2)}
            onLater={() => run(onChooseType, null, 2)}
          />
        )}
        {current === 2 && (
          <DetailsStep
            t={t}
            ids={ids}
            form={form}
            details={details}
            places={places}
            busy={busy}
            error={stepError}
            onSave={(payload) => run(onSaveDetails, payload, 3)}
            onSkip={() => goTo(3)}
            onLeave={requestClose}
          />
        )}
        {current === 3 && (
          <ReadyStep
            t={t}
            ids={ids}
            busy={busy}
            error={stepError}
            onCreateOrder={onCreateOrder}
            onStartTour={onStartTour}
            onSkip={requestClose}
          />
        )}
      </div>
    </div>,
    host,
  );
}
