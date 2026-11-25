/**
 * The merchant profile's Performance tab (release 1.8f-d, Figma Merchants M8 229:1268; design
 * docs/release-1.8f-2026-11/DESIGN-d.md, R5 to R22 and section 7). Read only numbers against the delivery promise:
 *  - three number cards: On time to their promise (with the aim), Delivered first try (the Overview's own number) and
 *    Came back; with no promise only the last two, and one card that asks for a promise (D170);
 *  - On time by week: the last 8 full weeks (Monday to Sunday, company calendar) and this week so far on a 0 to 100 axis,
 *    Change for admins, the orders past their due day and a footnote; nine rows on phones;
 *  - Why orders were late in the last 30 days: the recorded reasons only, one per order, and one tip;
 *  - How on time is measured (the right column until 1.8f-c and 1.8f-e add their cards).
 * Customer rating, complaints, reviews and the monthly report are not here (1.8f-c, 1.8f-e).
 * Named exports: PromiseCard (the Settings tab's Delivery promise card), PromiseDialog (a merchant's own promise, admins
 * only) and promiseText (a promise in words).
 * Data: GET /clients/:id/performance (once per open and after a save), GET and PUT /clients/:id/promise. The server checks
 * Merchants; the profile shows the tab and the card only with the overview's can_merchants. No money, no names of
 * receivers, no currency: counts, reason keys and day keys only.
 */
import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import useModalA11y from '../../hooks/useModalA11y';
import NumberCard, { NumberCards } from '../ui/NumberCard';
import './MerchantPerformance.css';

// A name in another script keeps its own direction (first strong isolate); a time reads left to right (left to right isolate)
const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;
const ltr = (s) => `${String.fromCharCode(0x2066)}${s ?? ''}${String.fromCharCode(0x2069)}`;
// Counts with Western digits in every language
const en = (n) => (Number(n) || 0).toLocaleString('en-US');
const pctText = (p) => `${Math.round(Number(p) || 0)}%`;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ['same_day', 'next_day'];
// Settings › Orders › Delivery with the Promise field focused
export const SETTINGS_PROMISE = '/settings?tab=delivery&focus=stg-promise-kind';

const validPromise = (p) => !!p && KINDS.includes(p.kind) && HHMM.test(p.by || '');

/** A promise in words: "Same day if in by 14:00" (the time left to right), '' for none */
export function promiseText(t, p) {
  if (!validPromise(p)) return '';
  return p.kind === 'same_day'
    ? t('merchantPerformance.same_day', { time: ltr(p.by), defaultValue: 'Same day if in by {{time}}' })
    : t('merchantPerformance.next_day', { time: ltr(p.by), defaultValue: 'Next day if in by {{time}}' });
}

/** The words for a server error code on this tab and the card */
const loadError = (t, code, fallback) => (code === 'ROLE_PAGE_HIDDEN'
  ? t('merchantPerformance.err_role', 'Your role doesn’t include Merchants. An admin can add it in Settings › Team and roles.')
  : code === 'NOT_READY' ? t('merchantPerformance.err_ready', 'This isn’t ready yet. Try again in a minute.') : fallback);

/** Admins (the Settings page's own rule, AdminRoute) get the link to the company promise */
function useSettingsAdmin() {
  const { user } = useContext(AuthContext) || {};
  return user?.role === 'admin' || user?.role === 'super_admin';
}

// The late reasons (R15) and the failure reasons of a first try (R16), in the order the server sorts them
const lateLabel = (t, key) => ({
  pickup_failed: t('merchantPerformance.r_pickup_failed', 'Pickup failed first'),
  first_try: t('merchantPerformance.r_first_try', 'Not delivered first try'),
  hub: t('merchantPerformance.r_hub', 'Waited at a hub'),
  later_pickup: t('merchantPerformance.r_later_pickup', 'Collected on a later day'),
  road: t('merchantPerformance.r_road', 'Longer on the road than the area’s time'),
  other: t('merchantPerformance.r_other', 'Other'),
}[key]) || t('merchantPerformance.r_other', 'Other');
const whyWord = (t, key) => ({
  no_answer: t('merchantPerformance.why_no_answer', 'no answer'),
  wrong_address: t('merchantPerformance.why_wrong_address', 'wrong address'),
  refused: t('merchantPerformance.why_refused', 'refused'),
  not_available: t('merchantPerformance.why_not_available', 'not available'),
  damaged: t('merchantPerformance.why_damaged', 'parcel damaged'),
  reschedule: t('merchantPerformance.why_reschedule', 'asked for another day'),
  incomplete_address: t('merchantPerformance.why_incomplete_address', 'address not complete'),
  security_issue: t('merchantPerformance.why_security_issue', 'could not get in'),
}[key]) || t('merchantPanel.no_reason', 'no reason given');

/** The one tip (R17): by the top reason, about something that exists; '' when the server sends none */
function tipText(t, tip, name) {
  if (!tip) return '';
  const nm = iso(name);
  if (tip.key === 'first_try') {
    if (tip.reason === 'address') return t('merchantPerformance.tip_first_try_address', { name: nm, defaultValue: 'Failed first tries are the top reason, most often the address. Ask {{name}} for full addresses with the building and area.' });
    if (tip.reason === 'phone') return t('merchantPerformance.tip_first_try_phone', { name: nm, defaultValue: 'Failed first tries are the top reason, most often no answer. Ask {{name}} for phone numbers their customers answer.' });
    return t('merchantPerformance.tip_first_try', 'Failed first tries are the top reason. Check the address and phone on each order before it goes out.');
  }
  return ({
    pickup_failed: t('merchantPerformance.tip_pickup_failed', { name: nm, defaultValue: 'Failed pickups are the top reason. Ask {{name}} to have parcels packed before the driver comes.' }),
    hub: t('merchantPerformance.tip_hub', 'Waiting at a hub is the top reason. Check what waits in the hub in Dispatch each morning and give it a driver.'),
    later_pickup: t('merchantPerformance.tip_later_pickup', { name: nm, defaultValue: 'Late collection is the top reason. Plan pickups for {{name}} on the day their orders come in.' }),
    road: t('merchantPerformance.tip_road', 'Time on the road is the top reason. Check the usual delivery time of each area in Zones.'),
  }[tip.key]) || '';
}

export default function MerchantPerformance({ id, name = '', reloadKey = 0, onToast }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const settingsAdmin = useSettingsAdmin();
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null); // null, or { code, text }
  const [dialog, setDialog] = useState(false);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  // After a save that switches between no promise and a promise the button that opened the dialog is gone: focus then
  // moves to the heading that takes its place ('weeks' or 'none')
  const focusAfter = useRef(null);
  const weeksHead = useRef(null);
  const noneTitle = useRef(null);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setErr(null);
    const r = await api.get(`/clients/${id}/performance`).catch(() => null);
    if (mine !== seq.current) return; // an older answer
    if (!r?.success) { setErr({ code: r?.code || '' }); return; }
    setD(r.data);
  }, [id]);
  useEffect(() => { load(); }, [load, reloadKey, tick]);
  useEffect(() => {
    const el = (focusAfter.current === 'weeks' ? weeksHead : focusAfter.current === 'none' ? noneTitle : null)?.current;
    if (!el) return undefined;
    focusAfter.current = null;
    // After the dialog's own return of focus (a timer too), which would land on the button that is gone
    const timer = window.setTimeout(() => el.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [d]);

  if (err) {
    const text = loadError(t, err.code, t('merchantPerformance.err_load', 'Couldn’t load the numbers. Try again.'));
    return (
      <div className="mpf-error" role="alert">{text}
        {err.code !== 'ROLE_PAGE_HIDDEN' && <button type="button" className="mpf-btn" onClick={() => { setD(null); load(); }}>{t('common.retry', 'Retry')}</button>}
      </div>
    );
  }
  if (!d) return <div className="mpf-loading">{t('common.loading', 'Loading…')}</div>;

  const who = name || d.merchant?.name || '';
  const promise = validPromise(d.promise) ? d.promise : null;
  const cards = d.cards || {};
  const onTime = cards.on_time || null;
  const firstTry = cards.first_try || {};
  const cameBack = cards.came_back || {};
  const canEdit = !!d.can_edit_promise;
  const openDialog = () => setDialog(true);
  const saved = (answer) => {
    const has = validPromise(answer?.promise);
    if (answer && has !== !!promise) focusAfter.current = has ? 'weeks' : 'none';
    setDialog(false); onToast?.(t('merchantPerformance.saved', 'Promise saved')); setTick(x => x + 1);
  };

  // A Monday key of the company's calendar, "Nov 2" (noon UTC, read in UTC, Western digits)
  const monday = (key) => {
    if (!DAY.test(key || '')) return '';
    const [y, m, dd] = key.split('-').map(Number);
    const at = new Date(Date.UTC(y, m - 1, dd, 12));
    try { return new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(at); } catch { return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(at); }
  };

  const numberCards = (
    <NumberCards label={t('merchantPerformance.numbers_aria', 'Performance in numbers')}>
      {promise && (onTime && onTime.delivered > 0 && onTime.pct != null ? (
        <NumberCard label={t('merchantPerformance.on_time', 'On time to their promise')} icon="alarm-clock" value={pctText(onTime.pct)}
          chip={{ text: t('merchantPerformance.aim_chip', { goal: d.goal, defaultValue: 'aim {{goal}}%' }), tone: onTime.below_goal ? 'warning' : 'success' }}
          sub={t('merchantPerformance.of_30', { n: en(onTime.on_time), total: en(onTime.delivered), defaultValue: '{{n}} of {{total}} in 30 days' })}
          title={t('merchantPerformance.on_time_title', { n: en(onTime.on_time), total: en(onTime.delivered), defaultValue: 'On time: {{n}} of {{total}} delivered orders arrived by the end of their due day.' })} />
      ) : (
        <NumberCard label={t('merchantPerformance.on_time', 'On time to their promise')} icon="alarm-clock" value={t('merchantsList.none', 'none')} muted />
      ))}
      {firstTry.pct != null ? (
        <NumberCard label={t('merchantProfile.first_try', 'Delivered first try')} icon="check" value={pctText(firstTry.pct)}
          sub={t('merchantPerformance.of_30', { n: en(firstTry.first_try), total: en(firstTry.finished), defaultValue: '{{n}} of {{total}} in 30 days' })} />
      ) : (
        <NumberCard label={t('merchantProfile.first_try', 'Delivered first try')} icon="check" value={t('merchantsList.none', 'none')} muted />
      )}
      {cameBack.pct != null ? (
        <NumberCard label={t('merchantProfile.came_back', 'Came back')} icon="return-box" value={pctText(cameBack.pct)}
          tone={cameBack.pct > 10 ? 'attention' : 'default'}
          sub={t('merchantPerformance.of_30', { n: en(cameBack.returned), total: en(cameBack.orders), defaultValue: '{{n}} of {{total}} in 30 days' })} />
      ) : (
        <NumberCard label={t('merchantProfile.came_back', 'Came back')} icon="return-box" value={t('merchantsList.none', 'none')} muted />
      )}
    </NumberCards>
  );

  const dialogEl = dialog && (
    <PromiseDialog id={id} name={who} own={d.own_promise} company={d.company_promise} onClose={() => setDialog(false)} onSaved={saved} />
  );

  // No promise yet (D170, R19): first try and came back, and one card that asks for a promise
  if (!promise) {
    return (
      <div className="mpe">
        {numberCards}
        <section className="mpf-card mpe-none">
          <h2 className="mpe-title" ref={noneTitle} tabIndex={-1}>{t('merchantPerformance.none_title', 'Set a promise to measure on time')}</h2>
          <p className="mpe-text">{t('merchantPerformance.none_text', 'A promise says by when their orders arrive, for example the same day for orders that come in before a set time. On time by week and why orders were late show once there is one.')}</p>
          {canEdit ? (
            <div className="mpe-none-actions">
              <button type="button" className="mpf-btn" onClick={openDialog}>{t('merchantPerformance.set_theirs', 'Set their promise')}</button>
              {settingsAdmin && <Link className="mpf-link mpe-link" to={SETTINGS_PROMISE}>{t('merchantPerformance.set_company', 'Set a company promise')}</Link>}
            </div>
          ) : (
            <p className="mpf-muted mpe-staff">{t('merchantPerformance.none_staff', 'An admin can set one on this tab or in Settings.')}</p>
          )}
        </section>
        {dialogEl}
      </div>
    );
  }

  const ptext = promiseText(t, promise);
  const weeks = Array.isArray(d.weeks) ? d.weeks : [];
  const shows = (w) => !!w.enough && w.pct != null;
  const anyBar = weeks.some(shows);
  const weekSentence = (w, label) => {
    const vars = { week: label, n: en(w.on_time), total: en(w.delivered), pct: Math.round(Number(w.pct) || 0) };
    if (shows(w)) {
      if (w.current) return w.below_goal
        ? t('merchantPerformance.now_sr_below', { ...vars, defaultValue: 'This week so far: {{n}} of {{total}} delivered orders on time, {{pct}}%, below the aim' })
        : t('merchantPerformance.now_sr', { ...vars, defaultValue: 'This week so far: {{n}} of {{total}} delivered orders on time, {{pct}}%' });
      return w.below_goal
        ? t('merchantPerformance.week_sr_below', { ...vars, defaultValue: 'Week of {{week}}: {{n}} of {{total}} delivered orders on time, {{pct}}%, below the aim' })
        : t('merchantPerformance.week_sr', { ...vars, defaultValue: 'Week of {{week}}: {{n}} of {{total}} delivered orders on time, {{pct}}%' });
    }
    if (w.delivered > 0) return w.current
      ? t('merchantPerformance.now_sr_few', { count: w.delivered, defaultValue: 'This week so far: {{count}} delivered orders, too few to show' })
      : t('merchantPerformance.week_sr_few', { week: label, count: w.delivered, defaultValue: 'Week of {{week}}: {{count}} delivered orders, too few to show' });
    return w.current
      ? t('merchantPerformance.now_sr_none', 'This week so far: no delivered orders')
      : t('merchantPerformance.week_sr_none', { week: label, defaultValue: 'Week of {{week}}: no delivered orders' });
  };

  const late = d.late || { total: 0, reasons: [], tip: null };
  const delivered30 = Number(onTime?.delivered) || 0;
  const tip = tipText(t, late.tip, who);
  const firstTryRow = (r) => {
    const by = Array.isArray(r.by_reason) ? r.by_reason : [];
    if (by.length === 1 && by[0].reason) return { label: t('merchantPerformance.r_first_try_reason', { reason: whyWord(t, by[0].reason), defaultValue: 'Not delivered first try: {{reason}}' }), sub: '' };
    return { label: lateLabel(t, 'first_try'), sub: by.map(x => `${whyWord(t, x.reason)} ${en(x.n)}`).join(' · ') };
  };

  return (
    <div className="mpe">
      {numberCards}
      <div className="mpf-grid">
        <div className="mpf-main">
          {/* On time by week (Figma 229:1619): the promise in the head, Change for admins */}
          <section className="mpf-card mpe-weeks">
            <div className="mpf-card-head mpe-head">
              <h2 ref={weeksHead} tabIndex={-1}>{promise.source === 'company'
                ? t('merchantPerformance.weeks_title_company', { promise: ptext, defaultValue: 'On time by week · Company promise: {{promise}}' })
                : t('merchantPerformance.weeks_title', { promise: ptext, defaultValue: 'On time by week · Promise: {{promise}}' })}</h2>
              {canEdit && <button type="button" className="mpf-link mpe-change" onClick={openDialog}>{t('deliveryTries.change', 'Change')}</button>}
            </div>
            {anyBar ? (
              <ol className="mpe-plot" aria-label={t('merchantPerformance.weeks_aria', 'On time by week, the last 8 weeks and this week so far')}>
                {weeks.map((w) => {
                  const label = w.current ? t('merchantPerformance.this_week', 'This week so far') : monday(w.monday);
                  const sentence = weekSentence(w, monday(w.monday));
                  const bar = shows(w);
                  const tone = w.below_goal ? 'is-below' : 'is-ok';
                  return (
                    <li key={w.monday} className={`mpe-week${w.current ? ' is-now' : ''}${bar ? ` ${tone}` : ' is-empty'}`} title={sentence}>
                      <span className="sr-only">{sentence}</span>
                      <span className="mpe-val" aria-hidden="true">{bar
                        ? <bdi dir="ltr">{pctText(w.pct)}</bdi>
                        : <span className="mpe-few">{w.delivered > 0 ? t('merchantPerformance.too_few', 'Too few') : t('merchantsList.none', 'none')}</span>}</span>
                      <span className="mpe-track" aria-hidden="true">
                        {bar && <i className="mpe-fill" style={{ '--mpe-pct': Math.max(0, Math.min(100, Number(w.pct) || 0)) }} />}
                      </span>
                      <span className="mpe-date" aria-hidden="true">{label}</span>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="mpf-empty">{t('merchantPerformance.all_few', 'Not enough delivered orders yet. A week shows once it has 5.')}</p>
            )}
            {d.overdue_open > 0 && (
              <p className="mpe-overdue">{t('merchantPerformance.overdue', { count: d.overdue_open, n: en(d.overdue_open), defaultValue: '{{n}} orders from these weeks passed their due day and are not delivered yet.' })}</p>
            )}
            <p className="mpe-foot">{t('merchantPerformance.footnote', 'Weeks group orders by the day they came in. Every week is measured against today’s promise.')}</p>
          </section>

          {/* Why orders were late (Figma 229:1655): recorded reasons only, one per order, and one tip */}
          <section className="mpf-card mpe-late">
            <h2>{late.total > 0
              ? t('merchantPerformance.late_title', { count: late.total, n: en(late.total), defaultValue: 'Why {{n}} orders were late in the last 30 days' })
              : t('merchantPerformance.late_title_none', 'Late orders in the last 30 days')}</h2>
            {delivered30 === 0 ? (
              <p className="mpf-empty">{t('merchantPerformance.late_no_delivered', 'No delivered orders in the last 30 days.')}</p>
            ) : late.total === 0 ? (
              <p className="mpf-empty">{t('merchantPerformance.late_none', 'No late orders in the last 30 days.')}</p>
            ) : (
              <ul className="mpf-rows mpe-rows">
                {(late.reasons || []).map((r) => {
                  const row = r.key === 'first_try' ? firstTryRow(r) : { label: lateLabel(t, r.key), sub: '' };
                  return (
                    <li key={r.key}>
                      <span className="mpe-reason">{row.label}{row.sub && <span className="mpe-sub">{row.sub}</span>}</span>
                      <b>{en(r.n)}</b>
                    </li>
                  );
                })}
              </ul>
            )}
            {tip && late.total > 0 && <p className="mpe-tip">{tip}</p>}
          </section>
        </div>

        {/* How on time is measured (the right column, Figma 229:1670; 1.8f-c and 1.8f-e add their cards above it) */}
        <aside className="mpf-side">
          <section className="mpf-card mpe-how">
            <h2>{t('merchantPerformance.how_title', 'How on time is measured')}</h2>
            <dl className="mpf-dl">
              <dt>{t('merchantPerformance.promise_label', 'Promise')}</dt>
              <dd>{ptext} <span className="mpf-muted">({promise.source === 'company' ? t('merchantPerformance.company_promise', 'company promise') : t('merchantPerformance.their_own', 'their own')})</span></dd>
              <dt>{t('merchantPerformance.aim_label', 'On time aim')}</dt>
              <dd><bdi dir="ltr">{`${d.goal}%`}</bdi></dd>
            </dl>
            <p className="mpe-text">{t('merchantPerformance.how_text', 'An order is on time when it is delivered by the end of its due day: the When day if it has one, else a delivery day picked ahead of time, else the promise day. Every day counts, weekends and holidays too.')}</p>
            {settingsAdmin && <Link className="mpf-link mpe-link" to={SETTINGS_PROMISE}>{t('merchantPerformance.co_link', 'Company promise in Settings')}</Link>}
          </section>
        </aside>
      </div>
      {dialogEl}
    </div>
  );
}

/**
 * A merchant's own promise (admins; the server checks too). Three choices: the company's, Same day or Next day with the
 * time an order must come in by. PUT /clients/:id/promise with { kind, by } or null. onSaved(answer) after a 200.
 */
export function PromiseDialog({ id, name = '', own, company, onClose, onSaved }) {
  const { t } = useTranslation();
  const settingsAdmin = useSettingsAdmin();
  const [kind, setKind] = useState(() => (validPromise(own) ? own.kind : 'company'));
  const [by, setBy] = useState(() => (validPromise(own) ? own.by : ''));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ref = useModalA11y(true, () => { if (!busy) onClose?.(); }, { closeOnEsc: !busy });
  const titleId = useId();
  const timeId = useId();
  const co = promiseText(t, company);

  const save = async (e) => {
    e?.preventDefault();
    setErr('');
    if (kind !== 'company' && !HHMM.test(by)) { setErr(t('merchantPerformance.dlg_bad', 'Choose same day or next day and a time.')); return; }
    setBusy(true);
    const r = await api.put(`/clients/${id}/promise`, { promise: kind === 'company' ? null : { kind, by } }).catch(() => null);
    setBusy(false);
    if (!r?.success) {
      setErr({
        BAD_PROMISE: t('merchantPerformance.dlg_bad', 'Choose same day or next day and a time.'),
        ADMINS_ONLY: t('merchantPerformance.dlg_admins', 'Only admins change a merchant’s promise.'),
        NOT_READY: t('merchantPerformance.err_ready', 'This isn’t ready yet. Try again in a minute.'),
        ROLE_PAGE_HIDDEN: t('merchantPerformance.err_role', 'Your role doesn’t include Merchants. An admin can add it in Settings › Team and roles.'),
      }[r?.code] || t('deliveryTries.err_save', 'Couldn’t save. Try again.'));
      return;
    }
    onSaved?.(r.data);
  };

  const choices = [
    ['company', t('merchantPerformance.dlg_same_co', 'Same as the company')],
    ['same_day', t('merchantPerformance.dlg_same_day', 'Same day')],
    ['next_day', t('merchantPerformance.dlg_next_day', 'Next day')],
  ];
  return (
    <div className="mpr-overlay mpe-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose?.(); }}>
      <form ref={ref} className="mpr-dialog mpe-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onSubmit={save}>
        <h3 id={titleId}>{t('merchantPerformance.dlg_title', { name: iso(name), defaultValue: 'Delivery promise for {{name}}' })}</h3>
        <div className="mpe-choices" role="group" aria-labelledby={titleId}>
          {choices.map(([k, label]) => (
            <button key={k} type="button" className={`mpe-choice${kind === k ? ' on' : ''}`} aria-pressed={kind === k}
              data-autofocus={kind === k ? true : undefined} disabled={busy} onClick={() => { setErr(''); setKind(k); }}>{label}</button>
          ))}
        </div>
        <p className="mpf-muted mpe-co-line">{co
          ? t('merchantPerformance.dlg_co_line', { promise: co, defaultValue: 'The company’s promise: {{promise}}.' })
          : t('merchantPerformance.dlg_co_none', 'The company has no promise yet.')}</p>
        {kind !== 'company' && (
          <div className="mpr-field mpe-field">
            <label htmlFor={timeId}>{t('merchantPerformance.dlg_time', 'If the order comes in by')}</label>
            <input id={timeId} className="mpr-input mpe-time" type="time" dir="ltr" step="60" required value={by} disabled={busy}
              onChange={(e) => { setErr(''); setBy(String(e.target.value || '').slice(0, 5)); }} />
            <span className="mpf-muted mpe-hint">{t('merchantPerformance.dlg_time_hint', 'Orders that come in later are due a day later.')}</span>
          </div>
        )}
        <p className="mpf-muted mpe-note">{t('merchantPerformance.dlg_note', 'On time for every week shown is worked out again with this promise.')}</p>
        {settingsAdmin && <Link className="mpf-link mpe-link" to={SETTINGS_PROMISE}>{t('merchantPerformance.co_link', 'Company promise in Settings')}</Link>}
        {err && <div className="mpf-error" role="alert">{err}</div>}
        <div className="mpr-btns">
          <button type="button" className="mpf-btn" disabled={busy} onClick={() => onClose?.()}>{t('common.cancel', 'Cancel')}</button>
          <button type="submit" className="mpf-btn primary" disabled={busy}>{busy ? t('common.saving', 'Saving…') : t('common.save', 'Save')}</button>
        </div>
      </form>
    </div>
  );
}

/**
 * The Settings tab's Delivery promise card (Figma M5 221:727, under DELIVERIES AND RETURNS): the promise that applies and
 * whose it is, the aim, and Change for admins (the dialog above). GET /clients/:id/promise.
 */
export function PromiseCard({ id, name = '', onToast }) {
  const { t } = useTranslation();
  const [r, setR] = useState(null);
  const [err, setErr] = useState(null); // null, or { code }
  const [open, setOpen] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    setErr(null);
    const x = await api.get(`/clients/${id}/promise`).catch(() => null);
    if (mine !== seq.current) return;
    if (!x?.success) { setErr({ code: x?.code || '' }); return; }
    setR(x.data);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const title = t('merchantPerformance.card_title', 'Delivery promise');
  if (err) {
    return (
      <section className="mpf-card mpe-card">
        <h2>{title}</h2>
        <div className="mpf-error" role="alert">{loadError(t, err.code, t('merchantPerformance.card_err', 'Couldn’t load the promise. Try again.'))}
          {err.code !== 'ROLE_PAGE_HIDDEN' && <button type="button" className="mpf-btn" onClick={() => { setR(null); load(); }}>{t('common.retry', 'Retry')}</button>}
        </div>
      </section>
    );
  }
  if (!r) return <section className="mpf-card mpe-card"><h2>{title}</h2><div className="mpf-muted">{t('common.loading', 'Loading…')}</div></section>;

  const p = validPromise(r.promise) ? r.promise : null;
  const saved = () => { setOpen(false); onToast?.(t('merchantPerformance.saved', 'Promise saved')); load(); };
  return (
    <section className="mpf-card mpe-card">
      <div className="mpf-card-head">
        <h2>{title}</h2>
        {r.can_edit && <button type="button" className="mpf-link mpe-change" onClick={() => setOpen(true)}>{t('deliveryTries.change', 'Change')}</button>}
      </div>
      <dl className="mpf-dl">
        <dt>{t('merchantPerformance.promise_label', 'Promise')}</dt>
        <dd>{p ? (<>{promiseText(t, p)} <span className="mpf-muted">({p.source === 'company' ? t('merchantPerformance.company_promise', 'company promise') : t('merchantPerformance.their_own', 'their own')})</span></>)
          : t('merchantPerformance.not_set', 'Not set')}</dd>
        <dt>{t('merchantPerformance.aim_label', 'On time aim')}</dt>
        <dd><bdi dir="ltr">{`${r.goal}%`}</bdi></dd>
      </dl>
      <p className="mpf-muted">{t('merchantPerformance.card_hint', 'Their Performance tab measures on time against it. It isn’t shown in their portal.')}</p>
      {open && <PromiseDialog id={id} name={name} own={r.own} company={r.company} onClose={() => setOpen(false)} onSaved={saved} />}
    </section>
  );
}
