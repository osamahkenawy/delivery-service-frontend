/**
 * Sign ups through the company link wait for the company's OK (release 1.8e, D28; docs/simplify-2026-11/RULES-1.8E.md
 * D141 to D155; design R12, R13, R15, R16). The chip beside the name, the banner on every tab of the profile, and the
 * OK and Decline dialogs (built as MerchantPause.jsx). OK asks what they sell (it sets their price type); Decline takes
 * an optional reason only the team sees. Each dialog ends on a done state whose WhatsApp is a link this click opens on
 * the team's own phone, never window.open after an await (pop up blockers stop that).
 * Data: POST /clients/:id/approve {business_kind, email?}, POST /clients/:id/decline {reason?, email?}. `merchant` is the
 * overview's merchant (approval { state, at, reason, email_confirmed, signed_up_at }) or a /clients/health row
 * (approval as a word, email_confirmed).
 */
import { useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../lib/api';
import { formatServerDate } from '../../lib/dates';
import useModalA11y from '../../hooks/useModalA11y';
import { AuthContext } from '../../context/AuthContext';
import { BUSINESS_KINDS, portalLoginLink, waLink, okMessage, declineMessage } from '../../lib/merchantSignup';
import { KindChips } from './AddMerchantSheet';
import './MerchantProfile.css';

// A name or reason in another script keeps its own direction inside the sentence (first strong isolate)
const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;
const day = (v, lang) => formatServerDate(v, { day: 'numeric', month: 'short', year: 'numeric' }, lang);
const langOf = (i18n) => i18n.resolvedLanguage || i18n.language || 'en';
/** 'approved', 'pending' or 'declined': the overview gives an object, a health row a word; merchants made before 1.8e are approved */
export const approvalState = (m) => {
  const a = m?.approval;
  const s = typeof a === 'string' ? a : a?.state;
  return s === 'pending' || s === 'declined' ? s : 'approved';
};
// The overview's approval block, else a health row's flag, else the record's is_verified (the same column)
const emailConfirmed = (m) => {
  const a = m?.approval;
  if (a && typeof a === 'object' && a.email_confirmed != null) return !!a.email_confirmed;
  if (m?.email_confirmed != null) return !!m.email_confirmed;
  return Number(m?.is_verified) === 1;
};
// The business people see, and the person a message greets
const bizName = (m) => m?.name || m?.company_name || m?.full_name || '';
const personName = (m) => m?.full_name || m?.contact || m?.name || '';
// The sidebar's Merchants number follows an OK or a Decline at once, not at its next 30 second load (Layout listens)
const countsChanged = () => { try { window.dispatchEvent(new Event('nav-counts-changed')); } catch { /* ignore */ } };

/** The chip beside the merchant's name, in place of Active or Not active */
export function ApprovalChip({ approval }) {
  const { t } = useTranslation();
  const state = approvalState({ approval });
  if (state === 'pending') return <span className="mpf-chip is-warn">{t('signupOk.chip_pending', 'Waiting for your OK')}</span>;
  if (state === 'declined') return <span className="mpf-chip is-off">{t('signupOk.chip_declined', 'Sign up declined')}</span>;
  return null;
}

/** The banner under the profile's header while a sign up waits, or after it was declined */
export function ApprovalBanner({ merchant, onChanged }) {
  const { t, i18n } = useTranslation();
  const lang = langOf(i18n);
  const [open, setOpen] = useState(null); // 'ok' or 'decline' while a dialog is open
  const state = approvalState(merchant);
  const a = merchant?.approval && typeof merchant.approval === 'object' ? merchant.approval : {};
  const name = bizName(merchant);
  const signedUp = day(a.signed_up_at || merchant?.since || merchant?.created_at, lang);
  const declinedOn = day(a.at || merchant?.approval_at, lang);
  // Each language's declined line ends with its own mark, so the team's reason drops its end marks (no "..")
  const reason = String(a.reason || merchant?.decline_reason || '').replace(/[\s.。．｡!?！？؟۔।॥…]+$/u, '');

  // One shape for every state: the open dialog keeps its place (and its done state) while the profile reloads behind it
  return (<>
    {state === 'pending' && (
      <section className="mpa-banner" aria-label={t('signupOk.chip_pending', 'Waiting for your OK')}>
        <div className="mpa-text">
          <b>{t('signupOk.banner_pending', { name: iso(name), date: signedUp, defaultValue: '{{name}} signed up through your link on {{date}}.' })}</b>
          <span>
            {emailConfirmed(merchant) ? t('signupOk.email_confirmed', 'Email confirmed.') : t('signupOk.email_not_confirmed', 'Email not confirmed yet.')}
            {' '}{t('signupOk.phone_unchecked', 'Their phone isn’t checked: call or WhatsApp them before you decide.')}
          </span>
        </div>
        <div className="mpa-actions">
          <button type="button" className="mpf-btn primary" onClick={() => setOpen('ok')}>{t('signupOk.ok_name', { name: iso(name), defaultValue: 'OK {{name}}' })}</button>
          <button type="button" className="mpf-btn" onClick={() => setOpen('decline')}>{t('signupOk.decline', 'Decline')}</button>
          {merchant?.phone && (
            <a className="mpf-btn" href={waLink(merchant.phone, '')} target="_blank" rel="noopener noreferrer">{t('merchantPanel.whatsapp', 'WhatsApp')}</a>
          )}
        </div>
      </section>
    )}
    {state === 'declined' && (
      <section className="mpa-banner is-declined" aria-label={t('signupOk.chip_declined', 'Sign up declined')}>
        <div className="mpa-text">
          <b>{!declinedOn ? t('signupOk.decline_done', { name: iso(name), defaultValue: 'You declined {{name}}.' }) : reason
            ? t('signupOk.declined_line', { name: iso(name), date: declinedOn, reason: iso(reason), defaultValue: 'You declined {{name}} on {{date}}: {{reason}}.' })
            : t('signupOk.declined_line_no_reason', { name: iso(name), date: declinedOn, defaultValue: 'You declined {{name}} on {{date}}.' })}</b>
          <span>{t('signupOk.declined_sub', 'They can’t sign in. Nothing was deleted.')}</span>
        </div>
        <div className="mpa-actions">
          <button type="button" className="mpf-btn" onClick={() => setOpen('ok')}>{t('signupOk.ok_instead', 'OK them instead')}</button>
        </div>
      </section>
    )}
    {open === 'ok' && <OkDialog merchant={merchant} onClose={() => setOpen(null)} onDone={() => onChanged?.()} />}
    {open === 'decline' && <DeclineDialog merchant={merchant} onClose={() => setOpen(null)} onDone={() => onChanged?.()} />}
  </>);
}

/**
 * OK a sign up: what they sell (required; it sets their price type), then they can send orders. The email to them is
 * written here in their sign up language and sent by the server. onDone(answer) runs once the server said yes (or
 * someone OK'd them first), while the dialog shows its done state; onClose() when it closes.
 */
export function OkDialog({ merchant, onClose, onDone }) {
  const { t, i18n } = useTranslation();
  const lang = langOf(i18n);
  const { tenant } = useContext(AuthContext) || {};
  const name = bizName(merchant);
  const [kind, setKind] = useState(() => (BUSINESS_KINDS.includes(merchant?.business_kind) ? merchant.business_kind : ''));
  const [emailIt, setEmailIt] = useState(!!merchant?.email);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null); // the server's answer
  const [taken, setTaken] = useState(null); // { by, at } when someone OK'd them first
  const [moved, setMoved] = useState(false); // someone declined them while this dialog was open
  const ref = useModalA11y(true, () => { if (!busy) onClose?.(); }, { closeOnEsc: !busy });
  const doneRef = useRef(null);
  useEffect(() => { if (done || taken || moved) doneRef.current?.focus(); }, [done, taken, moved]);

  const msg = okMessage({ lang: merchant?.signup_lang || lang, name: personName(merchant),
    company: merchant?.pause?.company || tenant?.name || '', link: portalLoginLink(tenant?.slug) });
  const save = async () => {
    setErr('');
    if (!kind) { setErr(t('signupOk.need_kind', 'Pick what they sell.')); return; }
    setBusy(true);
    const body = { business_kind: kind, ...(emailIt && merchant?.email ? { email: { subject: msg.subject, text: msg.text, button: msg.button } } : {}) };
    const r = await api.post(`/clients/${merchant.id}/approve`, body).catch(() => null);
    setBusy(false);
    if (r?.success) { setDone(r.data || {}); countsChanged(); onDone?.(r.data || null); return; }
    if (r?.code === 'ALREADY_APPROVED') { setTaken({ by: r.by ?? r.data?.by ?? null, at: r.at ?? r.data?.at ?? null }); countsChanged(); onDone?.(null); return; }
    // Declined at the same moment: the page reloads to the declined banner, where "OK them instead" works
    if (r?.code === 'NOT_PENDING') { setMoved(true); countsChanged(); onDone?.(null); return; }
    setErr({ BAD_KIND: t('signupOk.need_kind', 'Pick what they sell.'), NOT_FOUND: t('signupOk.err_gone', 'This merchant isn’t here anymore.') }[r?.code]
      || t('signupOk.err_save', 'Couldn’t save. Try again.'));
  };

  const when = taken?.at ? formatServerDate(taken.at, { dateStyle: 'medium', timeStyle: 'short' }, lang) : '';
  const title = done ? t('signupOk.ok_done', { name: iso(name), defaultValue: '{{name}} can send orders now.' })
    : taken ? (taken.by && when
      ? t('signupOk.already_ok', { by: iso(taken.by), time: when, defaultValue: '{{by}} OK’d them on {{time}}.' })
      : t('signupOk.already_ok_someone', 'Someone on your team OK’d them already.'))
      : moved ? t('signupOk.not_pending', 'They aren’t waiting for your OK anymore.')
        : t('signupOk.ok_title', { name: iso(name), defaultValue: 'OK {{name}}?' });
  return (
    <div className="mpr-overlay mpa-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose?.(); }}>
      <div ref={ref} className="mpr-dialog mpa-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {done || taken || moved ? (<>
          {done?.emailed === 'sent' && <p className="mpf-muted">{t('signupOk.emailed', 'We emailed them.')}</p>}
          {done?.emailed === 'failed' && <p className="mpa-warn">{t('signupOk.email_failed', 'The email didn’t go out.')}</p>}
          <div className="mpr-btns">
            {done && merchant?.phone && (
              <a className="mpf-btn" href={waLink(merchant.phone, msg.whatsapp)} target="_blank" rel="noopener noreferrer">{t('signupOk.tell_whatsapp', 'Tell them on WhatsApp')}</a>
            )}
            <button ref={doneRef} type="button" className="mpf-btn primary" onClick={() => onClose?.()}>{t('signupOk.done', 'Done')}</button>
          </div>
        </>) : (<>
          <p className="mpa-q" id="mpa-kinds-q">{t('signupOk.what_sell', 'What do they sell?')}</p>
          {/* The M6 sheet's own chips, so both read the same */}
          <div className="mpa-kinds">
            <KindChips id="mpa-kinds-list" value={kind} labelledBy="mpa-kinds-q" invalid={!!err && !kind} onChange={(k) => { setErr(''); setKind(k); }} />
          </div>
          <p className="mpf-muted mpa-note">{t('signupOk.ok_note', 'Their prices follow your areas and their type. Admins can change them in Prices.')}</p>
          {merchant?.email && (
            <label className="mpr-check">
              <input type="checkbox" checked={emailIt} onChange={e => setEmailIt(e.target.checked)} />
              <span>{t('signupOk.email_in', 'Email them that they’re in')}<span className="mpa-email"> · <bdi dir="ltr">{merchant.email}</bdi></span></span>
            </label>
          )}
          {err && <div className="mpf-error" role="alert">{err}</div>}
          <div className="mpr-btns">
            <button type="button" className="mpf-btn" disabled={busy} onClick={() => onClose?.()}>{t('common.cancel', 'Cancel')}</button>
            <button type="button" className="mpf-btn primary" disabled={busy} onClick={save} data-modal-primary>
              {busy ? t('common.saving', 'Saving…') : t('signupOk.ok_them', 'OK them')}
            </button>
          </div>
        </>)}
      </div>
    </div>
  );
}

/**
 * Decline a sign up: an optional reason only the team sees; they are signed out and can't sign in; nothing is deleted.
 * The email (never the reason) goes only when their email is confirmed. onDone and onClose as OkDialog.
 */
export function DeclineDialog({ merchant, onClose, onDone }) {
  const { t, i18n } = useTranslation();
  const lang = langOf(i18n);
  const { tenant } = useContext(AuthContext) || {};
  const name = bizName(merchant);
  const canEmail = emailConfirmed(merchant) && !!merchant?.email;
  const [reason, setReason] = useState('');
  const [emailIt, setEmailIt] = useState(canEmail);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null);
  const [moved, setMoved] = useState(false); // no longer waiting: someone OK'd or declined them first
  const ref = useModalA11y(true, () => { if (!busy) onClose?.(); }, { closeOnEsc: !busy });
  const doneRef = useRef(null);
  useEffect(() => { if (done || moved) doneRef.current?.focus(); }, [done, moved]);

  const msg = declineMessage({ lang: merchant?.signup_lang || lang, name: personName(merchant),
    company: merchant?.pause?.company || tenant?.name || '', phone: merchant?.pause?.company_phone || '' });
  const save = async () => {
    setErr('');
    const why = reason.trim();
    if (why.length > 300) { setErr(t('signupOk.too_long', 'Keep the reason under 300 characters.')); return; }
    setBusy(true);
    const body = { ...(why ? { reason: why } : {}), ...(emailIt && canEmail ? { email: { subject: msg.subject, text: msg.text } } : {}) };
    const r = await api.post(`/clients/${merchant.id}/decline`, body).catch(() => null);
    setBusy(false);
    if (r?.success) { setDone(r.data || {}); countsChanged(); onDone?.(r.data || null); return; }
    if (r?.code === 'NOT_PENDING') { setMoved(true); countsChanged(); onDone?.(null); return; }
    setErr({ REASON_TOO_LONG: t('signupOk.too_long', 'Keep the reason under 300 characters.'), NOT_FOUND: t('signupOk.err_gone', 'This merchant isn’t here anymore.') }[r?.code]
      || t('signupOk.err_save', 'Couldn’t save. Try again.'));
  };

  const title = done ? t('signupOk.decline_done', { name: iso(name), defaultValue: 'You declined {{name}}.' })
    : moved ? t('signupOk.not_pending', 'They aren’t waiting for your OK anymore.')
      : t('signupOk.decline_title', { name: iso(name), defaultValue: 'Decline {{name}}?' });
  return (
    <div className="mpr-overlay mpa-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose?.(); }}>
      <div ref={ref} className="mpr-dialog mpa-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {done || moved ? (<>
          {done && <p className="mpf-muted">{t('signupOk.declined_sub', 'They can’t sign in. Nothing was deleted.')}</p>}
          {done?.emailed === 'sent' && <p className="mpf-muted">{t('signupOk.emailed', 'We emailed them.')}</p>}
          {done?.emailed === 'failed' && <p className="mpa-warn">{t('signupOk.email_failed', 'The email didn’t go out.')}</p>}
          <div className="mpr-btns">
            {done && merchant?.phone && (
              <a className="mpf-btn" href={waLink(merchant.phone, msg.whatsapp)} target="_blank" rel="noopener noreferrer">{t('signupOk.send_whatsapp', 'Send on WhatsApp')}</a>
            )}
            <button ref={doneRef} type="button" className="mpf-btn primary" onClick={() => onClose?.()}>{t('signupOk.done', 'Done')}</button>
          </div>
        </>) : (<>
          <label className="mpr-field"><span>{t('signupOk.why', 'Why (only your team sees it)')}</span>
            <textarea className="mpr-input mpr-area mpa-reason" value={reason} maxLength={300} placeholder={t('signupOk.why_hint', 'For example: outside our areas')}
              onChange={e => { setErr(''); setReason(e.target.value); }} /></label>
          {canEmail && (
            <label className="mpr-check"><input type="checkbox" checked={emailIt} onChange={e => setEmailIt(e.target.checked)} /> {t('signupOk.email_declined', 'Email them that you declined')}</label>
          )}
          <p className="mpf-muted mpa-note">{t('signupOk.decline_note', 'Nothing is deleted, and you can OK them later.')}</p>
          {err && <div className="mpf-error" role="alert">{err}</div>}
          <div className="mpr-btns">
            <button type="button" className="mpf-btn" disabled={busy} onClick={() => onClose?.()}>{t('common.cancel', 'Cancel')}</button>
            <button type="button" className="mpf-btn primary" disabled={busy} onClick={save}>{busy ? t('common.saving', 'Saving…') : t('signupOk.decline', 'Decline')}</button>
          </div>
        </>)}
      </div>
    </div>
  );
}
