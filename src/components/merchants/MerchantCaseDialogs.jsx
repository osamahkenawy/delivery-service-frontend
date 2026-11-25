/**
 * The Cases tab's form and dialogs (release 1.8f-f, Figma Merchants M9 229:1748 and the frames M9b, M9d, M9e on 215:5;
 * docs/release-1.8f-2026-11/DESIGN-f.md section 6, R8, R13 to R21; docs/release-1.8f-f-2026-11/CONTRACT.md 3.1 and 4.2).
 *  - NewCaseForm: a card in the middle column (full width on phones): what it is about (six kinds), the order number, a
 *    short reference, the pickup day and parcels missed, the value they ask (Cashflow roles), what happened, Reply or
 *    Internal note, photos or a receipt. POST /merchant-cases (multipart, so text stays as typed).
 *  - PayDialog: the one money action of the case's plan (actions.pay): record the cash taken, a case credit with the
 *    driver charge, a damaged or lost parcel, or a credit note on the fee. Every number comes from the plan; its token goes
 *    back, and a changed plan (409 PLAN_CHANGED) reloads in place.
 *  - CloseDialog (not owed with a reason, or fixed with a note), HoldDialog (hold or link to the merchant's hold),
 *    UndoDialog (void the case credit and its charge while nothing was paid out).
 * Dialogs: 520 px, full screen with sticky buttons under 640 px, useModalA11y (Esc closes unless saving, focus kept inside
 * and given back). Money and order numbers read left to right; the company's currency or none.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Attachment, Lock, Xmark } from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';
import { postForm, tenantToken, formatBytes } from '../../lib/supportTickets';
import {
  KINDS, ORDER_REQUIRED, ABOUT_KINDS, LIMITS, CASE_FILE_ACCEPT, ltr, iso, en, money, kindLabel, caseDates,
  pickCaseFiles, newClientKey, errorText, blockedText,
} from '../../lib/merchantCases';

const AMOUNT = /^\d{1,8}(\.\d{1,2})?$/;
// Arabic Indic and Persian digits typed on a phone read as 0 to 9; a comma or the Arabic decimal sign (U+066B) reads as a
// point; the Arabic thousands sign (U+066C) is dropped (review Nov 13: Arabic phone keypads type U+066B)
const western = (s) => Array.from(String(s ?? ''), (c) => {
  const n = c.charCodeAt(0);
  return (n >= 0x660 && n <= 0x669) || (n >= 0x6f0 && n <= 0x6f9) ? String(n % 16) : c;
}).join('').replace(/[\s,\u066B\u066C]/g, (x) => (x === ',' || x === '\u066B' ? '.' : '')).trim();
const num = (s) => { const w = western(s); return AMOUNT.test(w) ? Number(w) : NaN; };
const addDays = (key, n) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

/** The dialog frame: overlay, title, body, sticky buttons; a form, so Enter in a field submits */
function Shell({ title, busy, onClose, onSubmit, children, buttons, wide = false }) {
  const ref = useModalA11y(true, () => { if (!busy) onClose?.(); }, { closeOnEsc: !busy });
  const titleId = useId();
  return (
    <div className="mcs-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose?.(); }}>
      <form ref={ref} className={`mcs-dialog${wide ? ' is-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}
        onSubmit={(e) => { e.preventDefault(); if (!busy) onSubmit?.(); }} noValidate>
        <h3 id={titleId} className="mcs-dialog-title">{title}</h3>
        <div className="mcs-dialog-body">{children}</div>
        <div className="mcs-dialog-btns">{buttons}</div>
      </form>
    </div>
  );
}

/** Photos or PDF picked for a form or a reply: the button, the hint and the chips */
export function CaseFilePicker({ files, onChange, onError, disabled, label }) {
  const { t } = useTranslation();
  const input = useRef(null);
  const add = (list) => {
    const { ok, error } = pickCaseFiles(files, Array.from(list || []));
    onChange(ok);
    onError?.(error ? errorText(t, error) : '');
  };
  return (
    <div className="mcs-files">
      <div className="mcs-files-row">
        <button type="button" className="mcs-btn small" onClick={() => input.current?.click()} disabled={disabled || files.length >= LIMITS.files}>
          <Attachment width={15} height={15} aria-hidden="true" /> {label || t('merchantCases.add_photos', 'Add photos')}
        </button>
        <span className="mcs-hint">{t('merchantCases.files_hint', 'Up to 5 photos or PDF, 5 MB each.')}</span>
      </div>
      <input ref={input} type="file" multiple accept={CASE_FILE_ACCEPT} hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      {files.length > 0 && (
        <ul className="mcs-files-list">
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}`}>
              <Attachment width={14} height={14} aria-hidden="true" />
              <span className="mcs-file-name" dir="auto">{f.name}</span>
              <span className="mcs-file-size"><bdi dir="ltr">{formatBytes(f.size)}</bdi></span>
              <button type="button" className="mcs-x" disabled={disabled} onClick={() => { onChange(files.filter((_, j) => j !== i)); onError?.(''); }}
                aria-label={t('merchantCases.remove_file', { name: f.name, defaultValue: 'Remove {{name}}' })}>
                <Xmark width={14} height={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* The drop target for files dragged in (the reply box and the form wire it) */}
    </div>
  );
}

/** "{name} gets this message by email." and its two other forms, for the form's Reply or Internal note choice */
function mailNote(t, internal, merchant, name) {
  if (internal) return t('merchantCases.note_only_team', 'Only your team sees internal notes.');
  return merchant?.email_on_file
    ? t('merchantCases.form_mail', { name: iso(name), defaultValue: '{{name}} gets this message by email.' })
    : t('merchantCases.form_nomail', { name: iso(name), defaultValue: '{{name}} has no email on file, so this message isn’t sent.' });
}

/**
 * New case (M9b). Props: clientId, name, merchant (the list's Merchant), can (Can), currency, timezone, onCancel(),
 * onCreated(created), onOpenCase(id). Errors sit under their fields.
 */
export function NewCaseForm({ clientId, name, merchant, can, currency, timezone, onCancel, onCreated, onOpenCase }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const d = caseDates(lang, timezone);
  const today = d.today();
  const [kind, setKind] = useState('');
  const [order, setOrder] = useState('');
  const [about, setAbout] = useState('');
  const [day, setDay] = useState(today);
  const [parcels, setParcels] = useState('');
  const [asked, setAsked] = useState('');
  const [message, setMessage] = useState('');
  const [internal, setInternal] = useState(false);
  const [files, setFiles] = useState([]);
  const [err, setErr] = useState({}); // field -> words; form -> words
  const [open, setOpen] = useState(null); // CASE_OPEN: { id, number }
  const [busy, setBusy] = useState(false);
  const key = useRef(newClientKey());
  const headRef = useRef(null);
  const ids = { kind: useId(), order: useId(), about: useId(), day: useId(), parcels: useId(), asked: useId(), message: useId(), mode: useId() };
  useEffect(() => { headRef.current?.focus({ preventScroll: false }); }, []);

  const needsOrder = ORDER_REQUIRED.includes(kind);
  const showAbout = ABOUT_KINDS.includes(kind) && !order.trim();
  const showAsked = !!can?.money && ['damaged', 'lost', 'wrong_price'].includes(kind);
  const clear = (f) => setErr((e) => { if (!e[f] && !e.form) return e; const n = { ...e }; delete n[f]; delete n.form; return n; });

  const submit = async (e) => {
    e?.preventDefault();
    if (busy) return;
    const o = order.trim();
    const bad = {};
    if (!kind) bad.kind = t('merchantCases.err_kind', 'Choose what it is about.');
    if (needsOrder && !o) bad.order = errorText(t, 'ORDER_REQUIRED');
    if (showAbout && about.trim().length > LIMITS.about) bad.about = errorText(t, 'ABOUT_TOO_LONG');
    if (kind === 'late_pickup') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today || day < addDays(today, -365)) bad.day = errorText(t, 'BAD_DAY');
      const p = parcels.trim();
      if (p && !(/^\d{1,3}$/.test(western(p)) && Number(western(p)) >= 1 && Number(western(p)) <= LIMITS.parcels)) bad.parcels = errorText(t, 'BAD_PARCELS');
    }
    if (showAsked && asked.trim() && !(num(asked) > 0 && num(asked) <= LIMITS.amount)) bad.asked = errorText(t, 'BAD_AMOUNT');
    if (!message.trim()) bad.message = errorText(t, 'MESSAGE_REQUIRED', {}, 'create');
    else if (message.length > LIMITS.message) bad.message = errorText(t, 'MESSAGE_TOO_LONG');
    setErr(bad); setOpen(null);
    if (Object.keys(bad).length) {
      const first = ['kind', 'order', 'about', 'day', 'parcels', 'asked', 'message'].find((f) => bad[f]);
      document.getElementById(ids[first])?.focus?.();
      return;
    }
    const fields = {
      client_id: String(clientId), kind, message, internal: internal ? '1' : '0', client_key: key.current,
      order_number: o || undefined,
      about: showAbout && about.trim() ? about.trim() : undefined,
      happened_on: kind === 'late_pickup' ? day : undefined,
      parcels: kind === 'late_pickup' && parcels.trim() ? String(Number(western(parcels))) : undefined,
      amount_asked: showAsked && asked.trim() ? String(num(asked)) : undefined,
    };
    setBusy(true);
    const r = await postForm('/merchant-cases', fields, files, { token: tenantToken() });
    setBusy(false);
    if (r?.success) { key.current = newClientKey(); onCreated?.(r.data); return; }
    const code = r?.code || '';
    const vars = { order: o, name, number: r?.case?.number };
    const words = errorText(t, code, vars, 'create');
    const at = ['ORDER_REQUIRED', 'ORDER_NOT_FOUND', 'ORDER_CANCELLED', 'NOT_CASH_ORDER', 'NOT_DELIVERED', 'CASE_OPEN'].includes(code) ? 'order'
      : code === 'BAD_DAY' ? 'day' : code === 'BAD_PARCELS' ? 'parcels' : code === 'ABOUT_TOO_LONG' ? 'about'
        : ['BAD_AMOUNT', 'MONEY_ROLE'].includes(code) ? 'asked' : ['MESSAGE_REQUIRED', 'MESSAGE_TOO_LONG'].includes(code) ? 'message'
          : code === 'BAD_KIND' ? 'kind' : ['TOO_MANY_FILES', 'FILE_TOO_LARGE', 'BAD_FILE_TYPE', 'BAD_UPLOAD'].includes(code) ? 'files' : 'form';
    setErr({ [at]: code === 'BAD_KIND' ? t('merchantCases.err_kind', 'Choose what it is about.') : words });
    if (code === 'CASE_OPEN' && r?.case?.id) setOpen(r.case);
    if (at !== 'form' && at !== 'files') document.getElementById(ids[at])?.focus?.();
  };

  const fieldErr = (f) => (err[f] ? <span className="mcs-err" id={`${ids[f] || f}-err`} role="alert">{err[f]}</span> : null);
  const desc = (f, hintId) => [hintId, err[f] ? `${ids[f]}-err` : null].filter(Boolean).join(' ') || undefined;

  return (
    <form className="mcs-card mcs-form" onSubmit={submit} noValidate aria-labelledby={`${ids.kind}-h`}>
      <h3 ref={headRef} tabIndex={-1} id={`${ids.kind}-h`} className="mcs-form-title">{t('merchantCases.new_for', { name: iso(name), defaultValue: 'New case for {{name}}' })}</h3>

      <div className="mcs-form-field">
        <span className="mcs-label" id={`${ids.kind}-l`}>{t('merchantCases.what_about', 'What is it about?')}</span>
        <div className="mcs-kinds" role="group" aria-labelledby={`${ids.kind}-l`} id={ids.kind} tabIndex={-1}>
          {KINDS.map((k) => (
            <button key={k} type="button" className={`mcs-kind${kind === k ? ' on' : ''}`} aria-pressed={kind === k} disabled={busy}
              onClick={() => { setKind(k); clear('kind'); }}>{kindLabel(t, k)}</button>
          ))}
        </div>
        {fieldErr('kind')}
      </div>

      <div className="mcs-form-field">
        <label className="mcs-label" htmlFor={ids.order}>{t('merchantCases.order_number', 'Order number')}</label>
        <input id={ids.order} className="mcs-input is-ltr" dir="ltr" value={order} maxLength={100} autoComplete="off" spellCheck={false} disabled={busy}
          aria-invalid={!!err.order} aria-describedby={desc('order', `${ids.order}-h`)}
          onChange={(e) => { setOrder(e.target.value); clear('order'); setOpen(null); }} />
        <span className="mcs-hint" id={`${ids.order}-h`}>{needsOrder
          ? t('merchantCases.order_needed', 'Needed for missing cash and for damaged or lost parcels.')
          : t('merchantCases.optional', 'Optional')}</span>
        {fieldErr('order')}
        {open && <button type="button" className="mcs-link" onClick={() => onOpenCase?.(open.id)}>{t('merchantCases.open_it', 'Open it')}</button>}
      </div>

      {showAbout && (
        <div className="mcs-form-field">
          <label className="mcs-label" htmlFor={ids.about}>{t('merchantCases.about_field', 'What it is about, optional')}</label>
          <input id={ids.about} className="mcs-input" dir="auto" value={about} maxLength={LIMITS.about} disabled={busy}
            placeholder={t('merchantCases.about_ph', 'For example: the new price list')} aria-invalid={!!err.about} aria-describedby={desc('about')}
            onChange={(e) => { setAbout(e.target.value); clear('about'); }} />
          {fieldErr('about')}
        </div>
      )}

      {kind === 'late_pickup' && (
        <div className="mcs-form-two">
          <div className="mcs-form-field">
            <label className="mcs-label" htmlFor={ids.day}>{t('merchantCases.pickup_day_field', 'Pickup day')}</label>
            <input id={ids.day} className="mcs-input is-ltr" type="date" dir="ltr" value={day} max={today} min={addDays(today, -365)} disabled={busy}
              aria-invalid={!!err.day} aria-describedby={desc('day')} onChange={(e) => { setDay(e.target.value); clear('day'); }} />
            {fieldErr('day')}
          </div>
          <div className="mcs-form-field">
            <label className="mcs-label" htmlFor={ids.parcels}>{t('merchantCases.parcels_field', 'Parcels missed, optional')}</label>
            <input id={ids.parcels} className="mcs-input is-ltr" dir="ltr" inputMode="numeric" value={parcels} maxLength={3} disabled={busy}
              aria-invalid={!!err.parcels} aria-describedby={desc('parcels')} onChange={(e) => { setParcels(e.target.value); clear('parcels'); }} />
            {fieldErr('parcels')}
          </div>
        </div>
      )}

      {showAsked && (
        <div className="mcs-form-field">
          <label className="mcs-label" htmlFor={ids.asked}>{t('merchantCases.asked_optional', 'Value they ask, optional')}</label>
          <span className="mcs-money-input">
            {currency && <span className="mcs-cur" aria-hidden="true">{currency}</span>}
            <input id={ids.asked} className="mcs-input is-ltr" dir="ltr" inputMode="decimal" value={asked} maxLength={14} disabled={busy}
              aria-invalid={!!err.asked} aria-describedby={desc('asked', `${ids.asked}-h`)} onChange={(e) => { setAsked(e.target.value); clear('asked'); }} />
          </span>
          <span className="mcs-hint" id={`${ids.asked}-h`}>{t('merchantCases.asked_hint', 'Leave it empty if they didn’t say.')}</span>
          {fieldErr('asked')}
        </div>
      )}
      {kind === 'missing_cash' && can?.money && <p className="mcs-hint mcs-block">{t('merchantCases.missing_value', 'The value comes from the order: planned less the cash taken.')}</p>}

      <div className="mcs-form-field">
        <label className="mcs-label" htmlFor={ids.message}>{t('merchantCases.what_happened', 'What happened')}</label>
        <textarea id={ids.message} className="mcs-input mcs-area" dir="auto" rows={4} value={message} maxLength={LIMITS.message} disabled={busy}
          aria-invalid={!!err.message} aria-describedby={desc('message', `${ids.message}-h`)} onChange={(e) => { setMessage(e.target.value); clear('message'); }} />
        <span className="mcs-hint" id={`${ids.message}-h`}>{t('merchantCases.what_happened_hint', { name: iso(name), defaultValue: 'Write what {{name}} told you and what you checked.' })}</span>
        {fieldErr('message')}
      </div>

      <div className="mcs-form-field">
        <div className="mcs-modes" role="group" aria-label={t('merchantCases.send_as', 'Send as')}>
          <button type="button" className={`mcs-mode${!internal ? ' on' : ''}`} aria-pressed={!internal} disabled={busy} onClick={() => setInternal(false)}>{t('merchantCases.tab_reply', 'Reply')}</button>
          <button type="button" className={`mcs-mode${internal ? ' on' : ''}`} aria-pressed={internal} disabled={busy} onClick={() => setInternal(true)}>
            <Lock width={13} height={13} aria-hidden="true" /> {t('merchantCases.tab_note', 'Internal note')}</button>
        </div>
        <span className="mcs-hint" id={ids.mode}>{mailNote(t, internal, merchant, name)}</span>
      </div>

      <CaseFilePicker files={files} onChange={setFiles} disabled={busy} onError={(w) => setErr((e) => ({ ...e, files: w || undefined }))}
        label={t('merchantCases.add_receipt', 'Add photos or a receipt')} />
      {fieldErr('files')}
      {err.form && <div className="mcs-error" role="alert">{err.form}</div>}

      <div className="mcs-form-btns">
        <button type="button" className="mcs-btn" disabled={busy} onClick={() => onCancel?.()}>{t('common.cancel', 'Cancel')}</button>
        <button type="submit" className="mcs-btn primary" disabled={busy}>{busy ? t('merchantCases.sending', 'Sending…') : t('merchantCases.open_case', 'Open case')}</button>
      </div>
    </form>
  );
}

/** "The case closes as paid and {name} gets an email." or "{name} has no email on file." */
const closesNote = (t, merchant, name) => (merchant?.email_on_file
  ? t('merchantCases.pay_mail', { name: iso(name), defaultValue: 'The case closes as paid and {{name}} gets an email.' })
  : t('merchantCases.no_email', { name: iso(name), defaultValue: '{{name}} has no email on file.' }));

/**
 * The money action (M9d). Props: c (CaseFull), plan (actions.pay), order (CaseDetail.order), merchant, currency, timezone,
 * onClose(), onDone(paid). Paths: record_cash; credit (missing cash, or a damaged or lost parcel); credit_note.
 */
export function PayDialog({ c, plan: firstPlan, order, merchant, currency, timezone, onClose, onDone }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const d = caseDates(lang, timezone);
  const m = money(currency);
  const [plan, setPlan] = useState(firstPlan);
  const [amount, setAmount] = useState(() => (firstPlan?.default != null ? String(firstPlan.default) : ''));
  const [asked, setAsked] = useState('');
  const [touched, setTouched] = useState(false); // the amount was typed: the value asked no longer fills it
  const [charge, setCharge] = useState(() => !!firstPlan?.charge_default && !!firstPlan?.driver && !firstPlan?.already_charged);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const amountId = useId();
  const askedId = useId();
  const whoId = useId();

  const name = merchant?.name || '';
  const orderNo = order?.order_number || c?.title?.order_number || c?.order_number || '';
  const driver = plan?.driver?.name || '';
  const parcel = plan?.path === 'credit' && ['damaged', 'lost'].includes(c.kind);
  const variant = plan?.path === 'record_cash' ? 'cash' : plan?.path === 'credit_note' ? 'fee' : parcel ? 'parcel' : 'credit';
  const askNeeded = !!plan?.ask_needed;
  const askedNum = num(asked);
  const max = askNeeded ? (askedNum > 0 ? askedNum : null) : plan?.max;
  const amountNum = num(amount);
  const shown = amountNum > 0 ? amountNum : plan?.default;
  const canCharge = !!plan?.driver && !plan?.already_charged;

  // A changed plan (409 PLAN_CHANGED) refills the amount and the switch from the new numbers
  const applyPlan = (p) => {
    setPlan(p); setTouched(false);
    setAmount(p?.default != null ? String(p.default) : '');
    setCharge(!!p?.charge_default && !!p?.driver && !p?.already_charged && variant !== 'parcel');
  };

  const pay = async () => {
    setErr('');
    if (askNeeded && !(askedNum > 0 && askedNum <= LIMITS.amount)) { setErr(errorText(t, 'ASK_NEEDED')); document.getElementById(askedId)?.focus(); return; }
    if (!(amountNum > 0)) { setErr(errorText(t, 'BAD_AMOUNT')); document.getElementById(amountId)?.focus(); return; }
    if (max != null && amountNum > Number(max) + 0.004) { setErr(errorText(t, 'OVER_MAX', { max: m(max) })); document.getElementById(amountId)?.focus(); return; }
    setBusy(true);
    const body = { path: plan.path, amount: amountNum, token: plan.token };
    if (plan.path === 'credit') body.charge_driver = canCharge && charge;
    if (askNeeded) body.amount_asked = askedNum;
    const r = await api.post(`/merchant-cases/${c.id}/pay`, body).catch(() => null);
    setBusy(false);
    if (r?.success) { onDone?.(r.data); return; }
    const code = r?.code || '';
    if (code === 'PLAN_CHANGED' && r.plan) { applyPlan(r.plan); setErr(errorText(t, 'PLAN_CHANGED')); return; }
    if (code === 'OVER_MAX') { setErr(errorText(t, 'OVER_MAX', { max: m(r.max ?? max) })); return; }
    const blocked = blockedText(t, code, { order: orderNo, name, number: r?.number ?? r?.case?.number });
    setErr(blocked || errorText(t, code, {}, 'pay'));
  };

  const amountField = (hint) => (
    <div className="mcs-form-field">
      <label className="mcs-label" htmlFor={amountId}>{variant === 'cash' ? t('merchantCases.rc_field', 'Cash taken') : t('merchantCases.amount', 'Amount')}</label>
      <span className="mcs-money-input">
        {currency && <span className="mcs-cur" aria-hidden="true">{currency}</span>}
        <input id={amountId} className="mcs-input is-ltr" dir="ltr" inputMode="decimal" value={amount} maxLength={14} disabled={busy} data-autofocus
          aria-describedby={`${amountId}-h`} onChange={(e) => { setAmount(e.target.value); setTouched(true); setErr(''); }} />
      </span>
      <span className="mcs-hint" id={`${amountId}-h`}>{hint}</span>
    </div>
  );

  let title = '';
  let body = null;
  let button = '';
  if (variant === 'cash') {
    title = t('merchantCases.pay_collect', { name: iso(name), amount: ltr(m(plan.default)), driver: iso(driver), defaultValue: 'Pay {{name}} {{amount}}, collect it from {{driver}}' });
    button = t('merchantCases.rc_btn', 'Record and close case');
    body = (<>
      <p className="mcs-text">{t('merchantCases.rc_text', { order: ltr(orderNo), driver: iso(driver), name: iso(name), defaultValue: 'No cash was recorded on {{order}}. This records the cash {{driver}} took. {{driver}} hands it in at the next handover, and the payout after that pays {{name}}.' })}</p>
      {amountField(<>
        {t('merchantCases.rc_hint', { planned: ltr(m(plan.planned ?? plan.max)), defaultValue: 'Up to {{planned}}, the cash planned for this order.' })}
        {plan.typed != null && <>{' '}{t('merchantCases.rc_typed', { typed: ltr(m(plan.typed)), defaultValue: 'The driver typed {{typed}} in the app.' })}</>}
      </>)}
    </>);
  } else if (variant === 'credit') {
    const a = ltr(m(shown));
    title = t('merchantCases.pay_amount', { name: iso(name), amount: ltr(m(plan.default)), defaultValue: 'Pay {{name}} {{amount}}' });
    button = t('merchantCases.pay_btn', 'Pay and close case');
    body = (<>
      <p className="mcs-text">{t('merchantCases.cr_text', { amount: a, name: iso(name), number: en(c.number), defaultValue: '{{amount}} goes into {{name}}’s next payout as case {{number}} on their statement.' })}</p>
      {amountField(t('merchantCases.cr_hint', { max: ltr(m(plan.max)), planned: ltr(m(plan.planned)), taken: ltr(m(plan.taken)), defaultValue: 'Up to {{max}}: planned {{planned}}, taken {{taken}}.' }))}
      {plan.already_charged ? (
        <p className="mcs-text mcs-soft">{t('merchantCases.cr_already', { driver: iso(driver), amount: ltr(m(plan.already_charged.amount)), day: d.day(plan.already_charged.on), defaultValue: '{{driver}} was already charged {{amount}} for this on {{day}}. Nothing more is charged.' })}</p>
      ) : canCharge ? (
        <label className="mcs-switch">
          <span>{t('merchantCases.cr_charge', { amount: a, driver: iso(driver), defaultValue: 'Take {{amount}} off {{driver}}’s pay at their next closing' })}</span>
          <input type="checkbox" role="switch" checked={charge} disabled={busy} onChange={() => setCharge((x) => !x)} />
        </label>
      ) : (
        <p className="mcs-text mcs-soft">{t('merchantCases.cr_no_driver', 'No driver on this order: your company pays.')}</p>
      )}
    </>);
  } else if (variant === 'parcel') {
    title = t('merchantCases.pp_title', { name: iso(name), order: ltr(orderNo), defaultValue: 'Pay {{name}} for {{order}}' });
    button = t('merchantCases.pay_btn', 'Pay and close case');
    body = (<>
      {askNeeded ? (
        <div className="mcs-form-field">
          <label className="mcs-label" htmlFor={askedId}>{t('merchantCases.asked_field', 'Value they ask')}</label>
          <span className="mcs-money-input">
            {currency && <span className="mcs-cur" aria-hidden="true">{currency}</span>}
            <input id={askedId} className="mcs-input is-ltr" dir="ltr" inputMode="decimal" value={asked} maxLength={14} disabled={busy}
              onChange={(e) => { setAsked(e.target.value); setErr(''); if (!touched) setAmount(e.target.value); }} />
          </span>
        </div>
      ) : (
        <p className="mcs-text">{t('merchantCases.pp_asked', { amount: ltr(m(plan.asked)), defaultValue: 'They ask {{amount}}' })}</p>
      )}
      <p className="mcs-text mcs-soft">{t('merchantCases.pp_cap', 'Cap per parcel: No cap set yet')}</p>
      {amountField(t('merchantCases.pp_hint', 'Up to the value they ask.'))}
      {plan.already_charged ? (
        <p className="mcs-text mcs-soft">{t('merchantCases.cr_already', { driver: iso(driver), amount: ltr(m(plan.already_charged.amount)), day: d.day(plan.already_charged.on), defaultValue: '{{driver}} was already charged {{amount}} for this on {{day}}. Nothing more is charged.' })}</p>
      ) : (
        <fieldset className="mcs-who" aria-labelledby={whoId}>
          <span className="mcs-label" id={whoId}>{t('merchantCases.pp_who', 'Who pays')}</span>
          <label className="mcs-radio"><input type="radio" name={whoId} checked={!charge} disabled={busy} onChange={() => setCharge(false)} /> {t('merchantCases.pp_company', 'Your company')}</label>
          {canCharge && (
            <label className="mcs-radio"><input type="radio" name={whoId} checked={charge} disabled={busy} onChange={() => setCharge(true)} /> {t('merchantCases.pp_driver', { driver: iso(driver), defaultValue: '{{driver}}, at their next closing' })}</label>
          )}
        </fieldset>
      )}
    </>);
  } else {
    const inv = plan.invoice || {};
    title = t('merchantCases.cn_title', { order: ltr(orderNo), defaultValue: 'Credit the fee on {{order}}' });
    button = t('merchantCases.cn_btn', 'Credit and close case');
    body = (<>
      <p className="mcs-text">{t('merchantCases.cn_text', { invoice: ltr(inv.number || ''), name: iso(name), defaultValue: 'This makes a credit note on {{invoice}}. It comes off what {{name}} owes, or comes back in their next payout if the fee was paid.' })}</p>
      {inv.total != null && <p className="mcs-text mcs-soft">{t('merchantCases.cn_room', { invoice: ltr(inv.number || ''), total: ltr(m(inv.total)), room: ltr(m(inv.room)), defaultValue: '{{invoice}}: fee {{total}}, {{room}} can still be credited.' })}</p>}
      {amountField(t('merchantCases.cn_hint', { max: ltr(m(plan.max)), defaultValue: 'Up to {{max}}.' }))}
    </>);
  }

  return (
    <Shell title={title} busy={busy} onClose={onClose} onSubmit={pay} buttons={(<>
      <button type="button" className="mcs-btn" disabled={busy} onClick={() => onClose?.()}>{t('common.cancel', 'Cancel')}</button>
      <button type="submit" className="mcs-btn primary" disabled={busy}>{busy ? t('merchantCases.saving', 'Saving…') : button}</button>
    </>)}>
      {body}
      <p className="mcs-hint mcs-block">{closesNote(t, merchant, name)}</p>
      {err && <div className="mcs-error" role="alert">{err}</div>}
    </Shell>
  );
}

/** Not owed (a reason the merchant reads) or fixed (an optional note). Props: outcome, c, merchant, onClose(), onDone(closed) */
export function CloseDialog({ outcome, c, merchant, onClose, onDone }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fieldId = useId();
  const name = merchant?.name || '';
  const notOwed = outcome === 'not_owed';
  const max = notOwed ? LIMITS.reason : LIMITS.note;

  const save = async () => {
    setErr('');
    const v = text.trim();
    if (notOwed && v.length < 3) { setErr(errorText(t, 'REASON_REQUIRED')); document.getElementById(fieldId)?.focus(); return; }
    if (v.length > max) { setErr(errorText(t, 'REASON_TOO_LONG')); return; }
    setBusy(true);
    const r = await postForm(`/merchant-cases/${c.id}/close`, { outcome, note: v || undefined }, [], { token: tenantToken() });
    setBusy(false);
    if (r?.success) { onDone?.(r.data); return; }
    setErr(errorText(t, r?.code || '', {}, 'close'));
  };

  const title = notOwed
    ? t('merchantCases.no_title', { number: en(c.number), defaultValue: 'Close case {{number}} as not owed' })
    : t('merchantCases.fx_title', { number: en(c.number), defaultValue: 'Close case {{number}} as fixed' });
  const note = merchant?.email_on_file
    ? (notOwed ? t('merchantCases.no_mail', { name: iso(name), defaultValue: '{{name}} reads this reason in the email.' })
      : t('merchantCases.fx_mail', { name: iso(name), defaultValue: '{{name}} reads this in the email.' }))
    : (notOwed ? t('merchantCases.no_nomail', { name: iso(name), defaultValue: '{{name}} has no email on file, so the reason stays here.' })
      : t('merchantCases.no_email', { name: iso(name), defaultValue: '{{name}} has no email on file.' }));
  return (
    <Shell title={title} busy={busy} onClose={onClose} onSubmit={save} buttons={(<>
      <button type="button" className="mcs-btn" disabled={busy} onClick={() => onClose?.()}>{t('common.cancel', 'Cancel')}</button>
      <button type="submit" className="mcs-btn primary" disabled={busy}>{busy ? t('merchantCases.saving', 'Saving…') : notOwed
        ? t('merchantCases.no_btn', 'Close as not owed') : t('merchantCases.fx_btn', 'Close as fixed')}</button>
    </>)}>
      <div className="mcs-form-field">
        <label className="mcs-label" htmlFor={fieldId}>{notOwed ? t('merchantCases.no_field', 'Why nothing is owed') : t('merchantCases.fx_field', 'What was fixed, optional')}</label>
        <textarea id={fieldId} className="mcs-input mcs-area" dir="auto" rows={notOwed ? 4 : 3} value={text} maxLength={max} disabled={busy} data-autofocus
          placeholder={notOwed ? t('merchantCases.no_ph', 'Example: the delivery photo shows the customer refused the parcel.') : t('merchantCases.fx_ph', 'Example: Price list fixed')}
          aria-describedby={`${fieldId}-c`} onChange={(e) => { setText(e.target.value); setErr(''); }} />
        <span className="mcs-hint mcs-count" id={`${fieldId}-c`}>{t('merchantCases.counter', { n: en(text.length), max: en(max), defaultValue: '{{n}} of {{max}}' })}</span>
      </div>
      <p className="mcs-hint mcs-block">{note}</p>
      {err && <div className="mcs-error" role="alert">{err}</div>}
    </Shell>
  );
}

/**
 * Hold the merchant's payouts from a case (admins, D182), or link the case to the hold that is open. Props: c, hold
 * (CaseDetail.hold), merchant, currency, timezone, onClose(), onDone(held).
 */
export function HoldDialog({ c, hold, merchant, currency, onClose, onDone }) {
  const { t } = useTranslation();
  const m = money(currency);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const name = merchant?.name || '';
  const state = hold?.state || 'none';

  const save = async () => {
    setErr(''); setBusy(true);
    const r = await api.post(`/merchant-cases/${c.id}/hold`, {}).catch(() => null);
    setBusy(false);
    if (r?.success) { onDone?.(r.data); return; }
    setErr(errorText(t, r?.code || '', {}, 'hold'));
  };
  return (
    <Shell title={t('merchantCases.hd_title', { name: iso(name), defaultValue: 'Hold {{name}}’s payouts?' })} busy={busy} onClose={onClose} onSubmit={save} buttons={(<>
      <button type="button" className="mcs-btn" disabled={busy} onClick={() => onClose?.()}>{t('common.cancel', 'Cancel')}</button>
      <button type="submit" className="mcs-btn primary" disabled={busy} data-autofocus>{busy ? t('merchantCases.saving', 'Saving…') : state === 'none'
        ? t('merchantCases.hd_btn', 'Hold payouts') : t('merchantCases.hd_link', 'Link to the hold')}</button>
    </>)}>
      {state === 'none' && <p className="mcs-text">{t('merchantCases.hd_text', { name: iso(name), defaultValue: 'Nothing is paid to {{name}} until this case closes. What they are owed doesn’t change.' })}</p>}
      {state === 'by_hand' && <p className="mcs-text">{t('merchantCases.hd_by_hand', { reason: iso(hold.reason || ''), defaultValue: 'Their payouts are already on hold: {{reason}}. This case is linked to that hold, and closing it won’t release it.' })}</p>}
      {state === 'linked_case' && <p className="mcs-text">{t('merchantCases.hd_case', { number: en(hold.case_number), defaultValue: 'Their payouts are on hold for case {{number}}. They are released when the last case on that hold closes.' })}</p>}
      {state === 'none' && hold?.waiting && <p className="mcs-text mcs-warn">{t('merchantCases.hd_waiting', { amount: ltr(m(hold.waiting.amount)), defaultValue: 'The payout of {{amount}} waiting for a second admin is cancelled.' })}</p>}
      {err && <div className="mcs-error" role="alert">{err}</div>}
    </Shell>
  );
}

/** Undo the payment (admins, R20): the case credit and its charge are voided, the case opens again, no email */
export function UndoDialog({ c, order, merchant, currency, timezone, onClose, onDone }) {
  const { t, i18n } = useTranslation();
  const d = caseDates(i18n.resolvedLanguage || i18n.language || 'en', timezone);
  const m = money(currency);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fieldId = useId();
  const name = merchant?.name || '';
  const driver = order?.driver?.name || '';
  const paid = c?.paid || {};

  const save = async () => {
    setErr('');
    const v = reason.trim();
    if (v.length < 3) { setErr(errorText(t, 'REASON_REQUIRED')); document.getElementById(fieldId)?.focus(); return; }
    setBusy(true);
    const r = await postForm(`/merchant-cases/${c.id}/undo`, { reason: v }, [], { token: tenantToken() });
    setBusy(false);
    if (r?.success) { onDone?.(r.data); return; }
    setErr(errorText(t, r?.code || '', { number: r?.number, day: r?.at ? d.dayOf(r.at) : '', closing: r?.closing, driver }, 'undo'));
  };
  const credit = paid.amount ?? null;
  const charge = paid.charge && !paid.charge.voided ? paid.charge.amount : null;
  return (
    <Shell title={t('merchantCases.ud_title', { number: en(c.number), defaultValue: 'Undo the payment on case {{number}}?' })} busy={busy} onClose={onClose} onSubmit={save} buttons={(<>
      <button type="button" className="mcs-btn" disabled={busy} onClick={() => onClose?.()}>{t('common.cancel', 'Cancel')}</button>
      <button type="submit" className="mcs-btn primary" disabled={busy}>{busy ? t('merchantCases.saving', 'Saving…') : t('merchantCases.undo_btn', 'Undo the payment')}</button>
    </>)}>
      <p className="mcs-text">
        {t('merchantCases.ud_credit', { amount: ltr(m(credit)), name: iso(name), defaultValue: 'The {{amount}} case credit comes out of {{name}}’s next payout.' })}
        {charge != null && driver && <>{' '}{t('merchantCases.ud_charge', { amount: ltr(m(charge)), driver: iso(driver), defaultValue: 'The {{amount}} charge on {{driver}}’s pay is removed.' })}</>}
        {' '}{t('merchantCases.ud_open', { name: iso(name), defaultValue: 'The case opens again. {{name}} isn’t emailed: write them a reply if needed.' })}
      </p>
      <div className="mcs-form-field">
        <label className="mcs-label" htmlFor={fieldId}>{t('merchantCases.ud_why', 'Why')}</label>
        <textarea id={fieldId} className="mcs-input mcs-area" dir="auto" rows={3} value={reason} maxLength={LIMITS.reason} disabled={busy} data-autofocus
          onChange={(e) => { setReason(e.target.value); setErr(''); }} />
      </div>
      {err && <div className="mcs-error" role="alert">{err}</div>}
    </Shell>
  );
}

