/**
 * Pause new orders from a merchant (release 1.8d-b1; docs/simplify-2026-11/RULES-1.8D.md D126 to D130; Figma Merchants M5
 * 221:727). The card on the profile's Settings tab: open, or paused since when, by whom, why and until when; Pause new
 * orders (a reason, an optional day they open again, WhatsApp opened on the staff's phone if they want) and Resume.
 * While paused the merchant's portal and the API refuse their new orders; the team can still make orders for them.
 * Data: POST /clients/:id/pause {reason, resume_on}, POST /clients/:id/resume; the state is the overview's merchant.pause.
 */
import { useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../lib/api';
import { shareViaWhatsApp } from '../../lib/whatsapp';
import { formatServerDate } from '../../lib/dates';
import { AuthContext } from '../../context/AuthContext';

const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;
/** A YYYY-MM-DD day, written in the dashboard's language */
export const dayText = (day, lang) => {
  if (!day) return '';
  const [y, m, d] = String(day).slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
};
/** Today in the company's time zone, and n days on */
const companyDay = (tz, n = 0) => {
  let s;
  try { s = new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch { s = new Date().toISOString().slice(0, 10); }
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** The chip beside the merchant's name */
export function PausedChip({ pause }) {
  const { t, i18n } = useTranslation();
  if (!pause?.paused) return null;
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  return (
    <span className="mpf-chip is-warn" title={pause.resume_on ? t('merchantPause.until', { date: dayText(pause.resume_on, lang), defaultValue: 'New orders open again on {{date}}' }) : undefined}>
      {t('merchantPause.chip', 'New orders paused')}
    </span>
  );
}

export default function PauseCard({ id, name, phone, pause, onChanged, onToast }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const paused = !!pause?.paused;

  const resume = async () => {
    setBusy(true);
    const r = await api.post(`/clients/${id}/resume`, {}).catch(() => null);
    setBusy(false); setAsking(false);
    if (!r?.success && r?.code !== 'NOT_PAUSED') { onToast?.(t('merchantPause.err_save', 'Couldn’t save. Try again.')); return; }
    onToast?.(t('merchantPause.resumed', { name: iso(name), defaultValue: 'New orders from {{name}} are open again' }));
    onChanged?.();
  };

  return (
    <section className={`mpf-card mps-card${paused ? ' is-paused' : ''}`}>
      <h2>{t('merchantPause.title', 'New orders')}</h2>
      {!paused ? (<>
        <p className="mpf-big">{t('merchantPause.open', 'Open')}</p>
        <p className="mpf-muted">{t('merchantPause.open_hint', 'They can send new orders from their portal and the API.')}</p>
        <button type="button" className="mpf-btn" onClick={() => setOpen(true)}>{t('merchantPause.pause', 'Pause new orders')}</button>
      </>) : (<>
        <p className="mpf-big is-warn">{t('merchantPause.paused', 'Paused')}</p>
        <dl className="mpf-dl">
          <dt>{t('merchantPause.since', 'Since')}</dt>
          <dd>{pause.since ? formatServerDate(pause.since, { dateStyle: 'medium' }, lang) : '—'}{pause.by ? ` · ${iso(pause.by)}` : ''}</dd>
          <dt>{t('merchantPause.why', 'Why')}</dt><dd>{pause.reason ? iso(pause.reason) : '—'}</dd>
          <dt>{t('merchantPause.opens', 'Opens again')}</dt>
          <dd>{pause.resume_on ? dayText(pause.resume_on, lang) : t('merchantPause.when_resumed', 'When you resume')}</dd>
        </dl>
        <p className="mpf-muted">{t('merchantPause.paused_hint', 'Their portal and the API refuse new orders. Orders already made carry on, and your team can still make orders for them.')}</p>
        {asking ? (
          <div className="mps-ask">
            <span>{t('merchantPause.resume_q', 'Open new orders again now?')}</span>
            <button type="button" className="mpf-btn primary" disabled={busy} onClick={resume}>{t('merchantPause.resume', 'Resume new orders')}</button>
            <button type="button" className="mpf-btn" onClick={() => setAsking(false)}>{t('common.cancel', 'Cancel')}</button>
          </div>
        ) : (
          <div className="mpf-btns">
            <button type="button" className="mpf-btn" onClick={() => setAsking(true)}>{t('merchantPause.resume', 'Resume new orders')}</button>
            <button type="button" className="mpf-btn" onClick={() => setOpen(true)}>{t('merchantPause.change', 'Change')}</button>
          </div>
        )}
      </>)}
      {open && <PauseDialog id={id} name={name} phone={phone} pause={pause} onClose={() => setOpen(false)}
        onSaved={(p) => {
          setOpen(false);
          onToast?.(t('merchantPause.saved', { name: iso(name), defaultValue: 'New orders from {{name}} are paused' }));
          onChanged?.(p);
        }} />}
    </section>
  );
}

function PauseDialog({ id, name, phone, pause, onClose, onSaved }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const { tenant } = useContext(AuthContext);
  const tomorrow = companyDay(tenant?.timezone, 1);
  const latest = companyDay(tenant?.timezone, 366);
  const [reason, setReason] = useState(pause?.reason || '');
  const [resumeOn, setResumeOn] = useState(pause?.resume_on || '');
  const [wa, setWa] = useState(!pause?.paused && !!phone);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const message = (p = {}) => {
    const companyName = p.company || pause?.company || tenant?.name || '';
    const companyPhone = p.company_phone || pause?.company_phone || tenant?.phone || '';
    const lines = [t('merchantPause.msg_hello', { name, defaultValue: 'Hello {{name}},' }), '',
      t('merchantPause.msg_paused', 'We paused new orders from you for now. Orders already with us carry on as normal.')];
    if (resumeOn) lines.push(t('merchantPause.msg_until', { date: dayText(resumeOn, lang), defaultValue: 'New orders open again on {{date}}.' }));
    if (companyPhone) lines.push(t('merchantPause.msg_call', { phone: companyPhone, defaultValue: 'Call us on {{phone}} for any question.' }));
    lines.push('', companyName);
    return lines.join('\n').trim();
  };
  const save = async () => {
    setErr('');
    if (!reason.trim()) { setErr(t('merchantPause.need_reason', 'Say why, for your team.')); return; }
    if (resumeOn && (resumeOn < tomorrow || resumeOn > latest)) { setErr(t('merchantPause.bad_date', 'Pick a day after today, within a year.')); return; }
    setBusy(true);
    const r = await api.post(`/clients/${id}/pause`, { reason: reason.trim(), resume_on: resumeOn || null }).catch(() => null);
    setBusy(false);
    if (!r?.success) {
      setErr({ NO_REASON: t('merchantPause.need_reason', 'Say why, for your team.'), BAD_DATE: t('merchantPause.bad_date', 'Pick a day after today, within a year.') }[r?.code]
        || t('merchantPause.err_save', 'Couldn’t save. Try again.'));
      return;
    }
    if (wa && phone) shareViaWhatsApp(phone, message(r.data));
    onSaved(r.data);
  };

  return (
    <div className="mpr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mpr-dialog mps-dialog" role="dialog" aria-modal="true" aria-label={t('merchantPause.dialog_title', { name, defaultValue: 'Pause new orders from {{name}}' })}>
        <h3>{t('merchantPause.dialog_title', { name, defaultValue: 'Pause new orders from {{name}}' })}</h3>
        <p className="mpf-muted mps-intro">{t('merchantPause.dialog_intro', 'Their portal and the API refuse new orders until you resume. Orders already made, their money and payouts carry on.')}</p>
        <label className="mpr-field"><span>{t('merchantPause.f_reason', 'Why (for your team, they don’t see it)')}</span>
          <textarea className="mpr-input mpr-area mps-reason" value={reason} maxLength={300} placeholder={t('merchantPause.f_reason_hint', 'For example: invoices not paid since October')}
            onChange={e => { setErr(''); setReason(e.target.value); }} /></label>
        <label className="mpr-field"><span>{t('merchantPause.f_until', 'Open new orders again on (optional)')}</span>
          <input type="date" className="mpr-input" dir="ltr" value={resumeOn} min={tomorrow} max={latest} onChange={e => { setErr(''); setResumeOn(e.target.value); }} /></label>
        <p className="mpf-muted mps-note">{resumeOn ? t('merchantPause.until_note', { date: dayText(resumeOn, lang), defaultValue: 'New orders open again by themselves on {{date}}.' })
          : t('merchantPause.no_date_note', 'No day: new orders stay paused until you resume.')}</p>
        {phone && (
          <label className="mpr-check"><input type="checkbox" checked={wa} onChange={e => setWa(e.target.checked)} /> {t('merchantPause.f_whatsapp', 'Open WhatsApp with a message to them')}</label>
        )}
        {err && <div className="mpf-error" role="alert">{err}</div>}
        <div className="mpr-btns">
          <button type="button" className="mpf-btn" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
          <button type="button" className="mpf-btn primary" disabled={busy} onClick={save}>{busy ? t('common.saving', 'Saving…') : pause?.paused ? t('common.save', 'Save') : t('merchantPause.pause', 'Pause new orders')}</button>
        </div>
      </div>
    </div>
  );
}
