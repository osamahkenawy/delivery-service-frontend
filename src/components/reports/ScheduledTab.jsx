/*
 * Scheduled tab — report emails (Figma "Reports · Scheduled" and the "New scheduled report" panel).
 * Data: GET/POST/PUT/DELETE /reports/v2/schedules, POST …/:id/send-now, POST …/schedules/test.
 * Each schedule saves the page's words in the user's language (reportLabels.js) for the email/PDF.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Send, Pencil, Trash2, Mail, X, Store, Users, MapPin, MapPinned, Package, Banknote, Check, CircleCheck } from 'lucide-react';
import api from '../../lib/api';
import { Chip, EmptyInline, Sk } from '../home/HomeKit';
import { ReportCard, ReportTable, NameCell, Toggle, FilterMenu, ICON } from './ReportKit';
import { buildReportLabels, pdfLang } from './reportLabels';
import { weekdayName } from './format';
import { useOrderCities, NO_CITY } from '../../lib/orderCities';

const SECTIONS = ['overview', 'deliveries', 'drivers', 'merchants', 'zones', 'finance'];
const FILTER_KEYS = ['client_id', 'driver_id', 'zone_id', 'city', 'order_type', 'payment_method'];
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;
const blankFilters = () => Object.fromEntries(FILTER_KEYS.map(k => [k, []]));

function fmtWhen(ms, timeZone, lang) {
  try {
    return new Intl.DateTimeFormat(lang?.startsWith('en') ? 'en-GB' : lang, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(new Date(ms));
  } catch { return new Date(ms).toISOString().slice(0, 16).replace('T', ' '); }
}

export default function ScheduledTab({ ctx, options, draft, onDraftUsed }) {
  const { t, lang } = ctx;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null); // null | { ...schedule } (id null = new)
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = useCallback(() => {
    api.get('/reports/v2/schedules').then(res => {
      if (res?.success) { setData(res.data); setError(null); } else setError(res?.message || 'error');
    }).catch(() => setError('network'));
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!draft) return;
    setEditing(newSchedule(t, draft));
    onDraftUsed?.();
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  const tz = data?.timezone || 'Asia/Dubai';
  const city = tz.split('/').pop().replace(/_/g, ' ');
  const howOften = (s) => {
    if (s.frequency === 'weekly') return t('rpt.sched.weekly_on', 'Every {{day}}', { day: weekdayName(s.send_day ?? 0, lang) });
    if (s.frequency === 'monthly') return t('rpt.sched.monthly_on', 'Day {{day}} of each month', { day: s.send_day ?? 1 });
    return t('rpt.sched.every_day', 'Every day');
  };
  const sectionNames = (list) => list.map(k => t(`rpt.tabs.${k}`, k)).join(', ');

  const toggle = async (s, on) => {
    setBusy(`t${s.id}`);
    const res = await api.put(`/reports/v2/schedules/${s.id}`, { is_active: on }).catch(() => null);
    setBusy(null);
    if (res?.success) setData(d => ({ ...d, schedules: d.schedules.map(x => (x.id === s.id ? res.data : x)) }));
    else setNotice({ tone: 'danger', text: res?.message || t('rpt.sched.save_failed', 'That did not save. Please try again.') });
  };
  const sendNow = async (s) => {
    setBusy(`s${s.id}`); setNotice(null);
    const res = await api.post(`/reports/v2/schedules/${s.id}/send-now`, {}).catch(() => null);
    setBusy(null);
    const st = res?.data?.status;
    setNotice(st === 'sent' ? { tone: 'success', text: t('rpt.sched.sent_now', '"{{name}}" was sent.', { name: s.name }) }
      : st === 'partial' ? { tone: 'warning', text: t('rpt.sched.sent_partly', '"{{name}}" went out, but some addresses were refused.', { name: s.name }) }
        : { tone: 'danger', text: t('rpt.sched.send_failed', '"{{name}}" could not be sent.', { name: s.name }) });
    load();
  };
  const remove = async (s) => {
    if (!window.confirm(t('rpt.sched.delete_confirm', 'Delete "{{name}}"? Its emails stop straight away.', { name: s.name }))) return;
    setBusy(`d${s.id}`);
    const res = await api.delete(`/reports/v2/schedules/${s.id}`).catch(() => null);
    setBusy(null);
    if (res?.success) { setData(d => ({ ...d, schedules: d.schedules.filter(x => x.id !== s.id) })); setNotice({ tone: 'success', text: t('rpt.sched.deleted', 'Schedule deleted.') }); }
  };

  const statusChip = (st) => (st === 'sent' ? <Chip tone="success" dot>{t('rpt.sched.status.sent', 'Sent')}</Chip>
    : st === 'partial' ? <Chip tone="warning" dot>{t('rpt.sched.status.partial', 'Partly sent')}</Chip>
      : st === 'failed' ? <Chip tone="danger" dot>{t('rpt.sched.status.failed', 'Not sent')}</Chip> : null);

  const cols = [
    { key: 'name', label: t('rpt.sched.col.name', 'Name'), render: s => <NameCell name={s.name} sub={s.classic ? t('rpt.sched.classic', 'Classic summary') : sectionNames(s.sections)} /> },
    { key: 'when', label: t('rpt.sched.col.when', 'How often'), width: 176, render: s => <NameCell name={howOften(s)} sub={t('rpt.sched.at_time', '{{time}} {{city}} time', { time: s.send_time, city })} /> },
    { key: 'to', label: t('rpt.sched.col.to', 'Sent to'), width: 210, render: s => <NameCell name={s.recipients[0] || '—'} sub={s.recipients.length > 1 ? t('rpt.sched.and_more', 'and {{count}} more', { count: s.recipients.length - 1 }) : null} /> },
    { key: 'format', label: t('rpt.sched.col.format', 'Format'), width: 112, render: s => (s.format === 'none' ? <span className="rp-muted">{t('rpt.sched.email_only', 'Email only')}</span> : <span className="rp-chips">{(s.format === 'both' ? ['PDF', 'CSV'] : [s.format.toUpperCase()]).map(f => <Chip key={f}>{f}</Chip>)}</span>) },
    { key: 'last', label: t('rpt.sched.col.last', 'Last sent'), width: 168, render: s => (s.last_sent ? <span className="rp-last">{statusChip(s.last_status)}<span className="hm-caption">{fmtWhen(s.last_sent, tz, lang)}</span></span> : <span className="rp-muted">{t('rpt.sched.not_yet', 'Not sent yet')}</span>) },
    { key: 'on', label: t('rpt.sched.col.on', 'On'), width: 64, render: s => <Toggle id={`rp-on-${s.id}`} checked={s.is_active} onChange={(v) => toggle(s, v)} label={<span className="hm-sr">{s.name}</span>} /> },
    { key: 'actions', label: <span className="hm-sr">{t('rpt.sched.col.actions', 'Actions')}</span>, width: 128, render: s => (
      <span className="rp-row-actions">
        <button type="button" className="rp-icon-btn" title={t('rpt.sched.send_now', 'Send now')} aria-label={t('rpt.sched.send_now', 'Send now')} disabled={busy === `s${s.id}`} onClick={() => sendNow(s)}><Send size={16} {...ICON} /></button>
        <button type="button" className="rp-icon-btn" title={t('rpt.sched.edit', 'Edit')} aria-label={t('rpt.sched.edit', 'Edit')} onClick={() => setEditing({ ...s, sections: s.classic ? ['overview'] : s.sections, format: s.format === 'none' ? 'pdf' : s.format })}><Pencil size={16} {...ICON} /></button>
        <button type="button" className="rp-icon-btn" title={t('rpt.sched.delete', 'Delete')} aria-label={t('rpt.sched.delete', 'Delete')} disabled={busy === `d${s.id}`} onClick={() => remove(s)}><Trash2 size={16} {...ICON} /></button>
      </span>
    ) },
  ];

  const newButton = (
    <button type="button" className="hm-btn hm-btn--primary hm-btn--sm" onClick={() => setEditing(newSchedule(t))}>
      <Plus size={16} {...ICON} /><span>{t('rpt.sched.new', 'New schedule')}</span>
    </button>
  );

  return (
    <div className="hm-body rp-body">
      {notice && <div className={`rp-notice rp-notice--${notice.tone === 'success' ? 'info' : notice.tone}`} role="status">{notice.tone === 'success' ? <CircleCheck size={16} {...ICON} /> : <Mail size={16} {...ICON} />}<span>{notice.text}</span></div>}
      <ReportCard id="rp-sched" title={t('rpt.sched.title', 'Scheduled emails')} subtitle={t('rpt.sched.sub', 'Reports we email to your team on a schedule')} control={newButton}>
        {!data && !error ? (
          <div className="rp-card-body">{[0, 1, 2].map(i => <Sk key={i} w="100%" h={40} r={8} />)}</div>
        ) : error ? (
          <EmptyInline Icon={Mail} title={t('rpt.error.title', 'This report did not load')} hint={t('rpt.error.hint', 'Check your connection and try again.')} />
        ) : data.schedules.length === 0 ? (
          <EmptyInline Icon={Mail} title={t('rpt.sched.empty_title', 'No scheduled emails yet')} hint={t('rpt.sched.empty_hint', 'Pick the reports, the day and the time. We email them as a PDF or CSV, on your clock.')} />
        ) : (
          <ReportTable columns={cols} rows={data.schedules} caption={t('rpt.sched.title', 'Scheduled emails')}
            footer={t('rpt.sched.from_note', 'Emails come from noreply@traseallo.com with your company name. Replies go to your company email.')} />
        )}
      </ReportCard>

      {data?.sends?.length > 0 && (
        <ReportCard id="rp-sends" title={t('rpt.sched.recent', 'Recent sends')} subtitle={t('rpt.sched.recent_sub', 'The last emails from your schedules')}>
          <ul className="rp-sends">
            {data.sends.map(x => (
              <li key={x.id}>
                <span className="rp-send-status">{statusChip(x.status)}</span>
                <span className="rp-insight-text">
                  <span className="rp-insight-title">{x.name || t('rpt.sched.deleted_schedule', 'Deleted schedule')}</span>
                  <span className="rp-insight-body">
                    {fmtWhen(x.sent_at, tz, lang)} · {t('rpt.sched.people', '{{count}} people', { count: x.recipients })}
                    {x.failed?.length > 0 && ` · ${t('rpt.sched.refused', 'Refused: {{emails}}', { emails: x.failed.join(', ') })}`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </ReportCard>
      )}

      {editing && (
        <ScheduleEditor initial={editing} ctx={ctx} options={options} timeZone={tz}
          onClose={() => setEditing(null)}
          onSaved={(row, isNew) => {
            setEditing(null);
            setData(d => ({ ...d, schedules: isNew ? [row, ...(d?.schedules || [])] : d.schedules.map(x => (x.id === row.id ? row : x)) }));
            setNotice({ tone: 'success', text: isNew ? t('rpt.sched.created', 'Scheduled. The first email goes out {{when}}.', { when: row.next_run ? fmtWhen(row.next_run, tz, lang) : '' }) : t('rpt.sched.updated', 'Schedule saved.') });
          }} />
      )}
    </div>
  );
}

function newSchedule(t, draft) {
  return {
    id: null,
    name: '',
    sections: draft?.sections?.length ? draft.sections : ['overview'],
    frequency: 'weekly',
    send_day: 0,
    send_time: '08:00',
    format: 'pdf',
    recipients: [],
    filters: draft?.filters ? Object.fromEntries(FILTER_KEYS.map(k => [k, (draft.filters[k] || []).map(String)])) : blankFilters(),
    is_active: true,
  };
}

function ScheduleEditor({ initial, ctx, options, timeZone, onClose, onSaved }) {
  const { t, lang } = ctx;
  const cities = useOrderCities(); // the city filter's choices (Nov 16 2026)
  const [s, setS] = useState(() => ({ ...initial, filters: { ...blankFilters(), ...Object.fromEntries(Object.entries(initial.filters || {}).map(([k, v]) => [k, (v || []).map(String)])) } }));
  const [email, setEmail] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(null);
  const panelRef = useRef(null);
  const set = (patch) => setS(x => ({ ...x, ...patch }));

  useEffect(() => {
    panelRef.current?.querySelector('input')?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const addEmails = (text) => {
    const parts = String(text).split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
    const good = parts.filter(x => EMAIL_RE.test(x));
    const bad = parts.filter(x => !EMAIL_RE.test(x));
    if (good.length) set({ recipients: [...new Set([...s.recipients, ...good])].slice(0, 10) });
    setEmail(bad.join(' '));
    if (bad.length) setError(t('rpt.sched.bad_email', 'Check this email address: {{email}}', { email: bad[0] }));
    else setError(null);
  };
  const payload = () => ({
    name: s.name.trim(), sections: s.sections, frequency: s.frequency, send_day: s.frequency === 'daily' ? null : s.send_day,
    send_time: s.send_time, format: s.format, recipients: s.recipients,
    filters: Object.fromEntries(FILTER_KEYS.map(k => [k, s.filters[k].map(v => (/^\d+$/.test(v) ? Number(v) : v))])),
    lang: pdfLang(lang), labels: buildReportLabels(lang), is_active: s.is_active,
  });
  const check = () => {
    if (!s.name.trim()) return t('rpt.sched.need_name', 'Give the schedule a name');
    if (!s.sections.length) return t('rpt.sched.need_report', 'Pick at least one report');
    if (!s.recipients.length) return t('rpt.sched.need_email', 'Add at least one email address');
    return null;
  };
  const save = async () => {
    if (email.trim()) addEmails(email);
    const problem = check();
    if (problem) { setError(problem); return; }
    setSaving(true); setError(null);
    const body = payload();
    const res = s.id ? await api.put(`/reports/v2/schedules/${s.id}`, body).catch(() => null) : await api.post('/reports/v2/schedules', body).catch(() => null);
    setSaving(false);
    if (res?.success) onSaved(res.data, !s.id);
    else setError(res?.message || t('rpt.sched.save_failed', 'That did not save. Please try again.'));
  };
  const test = async () => {
    const problem = !s.name.trim() ? t('rpt.sched.need_name', 'Give the schedule a name') : !s.sections.length ? t('rpt.sched.need_report', 'Pick at least one report') : null;
    if (problem) { setError(problem); return; }
    setTesting('busy'); setError(null);
    const res = await api.post('/reports/v2/schedules/test', { ...payload(), recipients: ['test@example.com'] }).catch(() => null);
    setTesting(res?.success ? t('rpt.sched.test_sent', 'Test sent to {{email}}', { email: res.data.to }) : null);
    if (!res?.success) setError(res?.message || t('rpt.sched.test_failed', 'The test email could not be sent'));
  };

  const optionList = (key) => {
    if (!options) return [];
    if (key === 'client_id') return options.merchants.map(m => ({ value: String(m.id), label: m.name || '—' }));
    if (key === 'driver_id') return options.drivers.map(d => ({ value: String(d.id), label: d.name }));
    if (key === 'zone_id') return options.zones.map(z => ({ value: String(z.id), label: z.name, hint: z.area }));
    if (key === 'order_type') return options.order_types.map(v => ({ value: v, label: t(`rpt.order_type.${v}`, v) }));
    if (key === 'city') return [...cities.options, ...(cities.hasNone ? [{ value: NO_CITY, label: cities.noneLabel }] : [])];
    return options.payment_methods.map(v => ({ value: v, label: t(`rpt.payment.${v}`, v) }));
  };
  const filterDefs = [['client_id', t('rpt.filters.merchant', 'Merchant'), Store], ['driver_id', t('rpt.filters.driver', 'Driver'), Users], ['zone_id', t('rpt.filters.zone', 'Zone'), MapPin], ['city', cities.label, MapPinned], ['order_type', t('rpt.filters.order_type', 'Order type'), Package], ['payment_method', t('rpt.filters.payment', 'Payment'), Banknote]];
  const covers = s.frequency === 'weekly' ? t('rpt.sched.covers_week', 'Weekly emails cover the previous Monday to Sunday.')
    : s.frequency === 'monthly' ? t('rpt.sched.covers_month', 'Monthly emails cover the previous calendar month.')
      : t('rpt.sched.covers_day', 'Daily emails cover the day before.');
  const city = timeZone.split('/').pop().replace(/_/g, ' ');
  const seg = (value, choices, onPick, label) => (
    <div className="hm-segmented" role="group" aria-label={label}>
      {choices.map(([v, text]) => <button key={v} type="button" className={`hm-segment${value === v ? ' is-active' : ''}`} aria-pressed={value === v} onClick={() => onPick(v)}>{text}</button>)}
    </div>
  );

  return (
    <div className="rp-drawer-layer">
      <div className="rp-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="rp-drawer" role="dialog" aria-modal="true" aria-labelledby="rp-drawer-title" ref={panelRef}>
        <header className="rp-drawer-head">
          <div className="rp-drawer-titles">
            <h2 id="rp-drawer-title">{s.id ? t('rpt.sched.edit_title', 'Edit scheduled report') : t('rpt.sched.new_title', 'New scheduled report')}</h2>
            <p>{t('rpt.sched.drawer_sub', 'We email it on your schedule, with the filters you pick.')}</p>
          </div>
          <button type="button" className="rp-icon-btn" onClick={onClose} aria-label={t('rpt.sched.close', 'Close')}><X size={16} {...ICON} /></button>
        </header>
        <div className="rp-drawer-body">
          <label className="rp-field">
            <span className="rp-field-label">{t('rpt.sched.name', 'Name')}</span>
            <input className="rp-input" value={s.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder={t('rpt.sched.name_ph', 'For example, Weekly finance pack')} />
          </label>
          <fieldset className="rp-field">
            <legend className="rp-field-label">{t('rpt.sched.reports', 'Reports to include')}</legend>
            <div className="rp-choices">
              {SECTIONS.filter(k => k !== 'finance' || ctx.seeMoney).map(k => {
                const on = s.sections.includes(k);
                return (
                  <button key={k} type="button" className={`rp-choice${on ? ' is-on' : ''}`} aria-pressed={on}
                    onClick={() => set({ sections: on ? s.sections.filter(x => x !== k) : SECTIONS.filter(x => x === k || s.sections.includes(x)) })}>
                    {on && <Check size={14} {...ICON} />}{t(`rpt.tabs.${k}`, k)}
                  </button>
                );
              })}
            </div>
            <span className="rp-field-help">{t('rpt.sched.reports_help', 'Each one becomes a section of the email and the PDF.')}</span>
          </fieldset>
          <div className="rp-field">
            <span className="rp-field-label">{t('rpt.sched.how_often', 'How often')}</span>
            {seg(s.frequency, [['daily', t('rpt.sched.daily', 'Daily')], ['weekly', t('rpt.sched.weekly', 'Weekly')], ['monthly', t('rpt.sched.monthly', 'Monthly')]],
              (v) => set({ frequency: v, send_day: v === 'weekly' ? 0 : v === 'monthly' ? 1 : null }), t('rpt.sched.how_often', 'How often'))}
            <span className="rp-field-help">{covers}</span>
          </div>
          <div className="rp-field">
            <span className="rp-field-label">{s.frequency === 'daily' ? t('rpt.sched.time', 'Time') : t('rpt.sched.day_time', 'Day and time')}</span>
            <div className="rp-pair">
              {s.frequency === 'weekly' && (
                <select className="rp-input" value={s.send_day} onChange={(e) => set({ send_day: Number(e.target.value) })} aria-label={t('rpt.sched.day', 'Day')}>
                  {Array.from({ length: 7 }, (_, i) => <option key={i} value={i}>{weekdayName(i, lang)}</option>)}
                </select>
              )}
              {s.frequency === 'monthly' && (
                <select className="rp-input" value={s.send_day} onChange={(e) => set({ send_day: Number(e.target.value) })} aria-label={t('rpt.sched.day', 'Day')}>
                  {Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>{t('rpt.sched.day_n', 'Day {{day}}', { day: i + 1 })}</option>)}
                </select>
              )}
              <select className="rp-input" value={s.send_time} onChange={(e) => set({ send_time: e.target.value })} aria-label={t('rpt.sched.time', 'Time')}>
                {TIMES.map(x => <option key={x} value={x}>{x}</option>)}
              </select>
            </div>
            <span className="rp-field-help">{t('rpt.sched.tz_help', '{{city}} time, from your company settings.', { city })}</span>
          </div>
          <div className="rp-field">
            <span className="rp-field-label">{t('rpt.sched.format', 'Format')}</span>
            {seg(s.format, [['pdf', 'PDF'], ['csv', 'CSV'], ['both', t('rpt.sched.pdf_csv', 'PDF and CSV')]], (v) => set({ format: v }), t('rpt.sched.format', 'Format'))}
            <span className="rp-field-help">{t('rpt.sched.format_help', 'CSV has one row per order, ready for Excel.')}</span>
          </div>
          <div className="rp-field">
            <label className="rp-field-label" htmlFor="rp-sched-email">{t('rpt.sched.send_to', 'Send to')}</label>
            <div className="rp-recipients" onClick={() => document.getElementById('rp-sched-email')?.focus()}>
              {s.recipients.map(r => (
                <span key={r} className="rp-recipient"><bdi>{r}</bdi>
                  <button type="button" aria-label={t('rpt.sched.remove_email', 'Remove {{email}}', { email: r })} onClick={(e) => { e.stopPropagation(); set({ recipients: s.recipients.filter(x => x !== r) }); }}><X size={12} {...ICON} /></button>
                </span>
              ))}
              <input id="rp-sched-email" type="email" inputMode="email" value={email} dir="ltr"
                placeholder={s.recipients.length ? '' : t('rpt.sched.add_email', 'Add an email')}
                onChange={(e) => { const v = e.target.value; if (/[\s,;]$/.test(v)) addEmails(v); else setEmail(v); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addEmails(email); } if (e.key === 'Backspace' && !email && s.recipients.length) set({ recipients: s.recipients.slice(0, -1) }); }}
                onBlur={() => email.trim() && addEmails(email)} disabled={s.recipients.length >= 10} />
            </div>
            <span className="rp-field-help">{t('rpt.sched.send_to_help', 'Up to 10 addresses. They do not need a Traseallo login.')}</span>
          </div>
          <div className="rp-field">
            <span className="rp-field-label">{t('rpt.sched.filters', 'Filters')}</span>
            <div className="rp-filters rp-filters--wrap">
              {filterDefs.map(([key, label, Icon]) => (
                <FilterMenu key={key} label={label} Icon={Icon} options={optionList(key)} selected={s.filters[key]} onApply={(v) => set({ filters: { ...s.filters, [key]: v } })} />
              ))}
            </div>
            <span className="rp-field-help">{t('rpt.sched.filters_help', 'The same filters as the report page. Leave them on All for everything.')}</span>
          </div>
          <div className="rp-preview">
            <span className="hm-overline">{t('rpt.sched.subject', 'Email subject')}</span>
            <span className="rp-preview-subject">{s.name.trim() || t('rpt.sched.name', 'Name')}: {t('rpt.sched.subject_period', 'the period it covers')}</span>
            <span className="hm-caption">{covers}</span>
          </div>
          {error && <p className="rp-form-error" role="alert">{error}</p>}
          {testing && testing !== 'busy' && <p className="rp-form-ok" role="status">{testing}</p>}
        </div>
        <footer className="rp-drawer-foot">
          <button type="button" className="hm-btn hm-btn--secondary hm-btn--sm" onClick={test} disabled={testing === 'busy'}>
            <Send size={16} {...ICON} /><span>{testing === 'busy' ? t('rpt.sched.testing', 'Sending…') : t('rpt.sched.test', 'Send me a test')}</span>
          </button>
          <span className="rp-flex" />
          <button type="button" className="hm-btn hm-btn--secondary hm-btn--md" onClick={onClose}>{t('rpt.custom.cancel', 'Cancel')}</button>
          <button type="button" className="hm-btn hm-btn--primary hm-btn--md" onClick={save} disabled={saving}>{saving ? t('rpt.sched.saving', 'Saving…') : t('rpt.sched.save', 'Save')}</button>
        </footer>
      </aside>
    </div>
  );
}
