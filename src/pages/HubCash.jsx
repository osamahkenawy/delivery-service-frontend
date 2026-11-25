/**
 * Cashflow › Hub cash and close the day (release 2.1c, Figma C3 185:452; HUBCASH.md D91 to D98).
 *  - Its number cards moved to Pulse (docs/pulse-2026-11): in your hubs, hubs not closed, banked this week, differences this week.
 *  - A card per place holding cash (each active hub, or "Main office"): the cash in its safe, its last closing or the
 *    day not closed (red), today's hand ins, and Close (the day not closed, else today). Its name opens its own cash
 *    box (pages/CashBox.jsx, /wallet?hub=<id>, D98).
 *  - The closings of the last 14 days and the days not closed: expected, counted, the difference and its reason, the
 *    bank deposit or kept in the safe, who closed it.
 *  - Close the day beside it (D94, admins, D96): expected and where it comes from, the count, the difference with its
 *    reason, then a bank deposit (one of the company's accounts, D97, the amount, the slip photo) or Keep in safe.
 * /wallet?close=<hub>&day=<YYYY-MM-DD> opens that day (the Overview's Needs you now).
 *  - After a closing (Velora, Nov 25 2026): a hub closed today says so ("Today closed 07:36") and its button reads "See
 *    today's closing"; cash that came in or went out after the closing shows on the card, in the table and in the
 *    panel ("After the closing"), and goes into the next closing, whose start says it carries it. A hub with nothing
 *    to close today says so instead of offering a close. Every press re-reads the day and highlights the panel.
 */
import { useState, useEffect, useCallback, useContext, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, Building, Camera, Check } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import Toast, { useToast } from '../components/Toast';
import { fmtServerTime, formatServerDate } from '../lib/dates';
import { CashflowHeader } from './CashflowOverview';
import './HubCash.css';

const iso = (v) => `${String.fromCharCode(0x2068)}${v ?? ''}${String.fromCharCode(0x2069)}`;
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';
const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };

export default function HubCash() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const { user, tenant } = useContext(AuthContext) || {};
  const isAdmin = ['admin', 'superadmin', 'super_admin'].includes(user?.role) || !!user?.permissions?.platform_owner;
  const { toasts, showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [banks, setBanks] = useState([]);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState(null); // { hub, day }
  const panelRef = useRef(null);
  const cur = data?.currency || tenant?.currency || '';
  const fmt = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const money = (v) => `${cur} ${fmt(v)}`.trim();
  const hubName = (h) => (h?.name || t('hubCash.main_office', 'Main office'));

  const load = useCallback(async () => {
    const [r, b] = await Promise.all([api.get('/wallet/hub-cash').catch(() => null), api.get('/wallet/bank-accounts').catch(() => null)]);
    if (r?.success) { setData(r.data); setFailed(false); } else setFailed(true);
    if (b?.success) setBanks(b.data || []);
  }, []);
  useEffect(() => { load(); }, [load]);

  // A hub with nothing to close today: no cash moved today, the safe is empty, today not closed (D95)
  const nothingToday = (h) => !h.open && !h.today.closed && !h.today.moves && Math.abs(Number(h.balance) || 0) < 0.005;
  // What to close first: the oldest day not closed, else a hub whose today is still open with cash (the main one
  // first), else the main hub's today (closed already: the panel says so and what came after)
  const bestPick = () => {
    if (!data?.hubs?.length) return null;
    const urgent = data.hubs.find(h => h.open);
    if (urgent) return { hub: urgent.id, day: urgent.open.day };
    const main = data.hubs.find(h => h.main) || data.hubs[0];
    const ready = [main, ...data.hubs].find(h => !h.today.closed && !nothingToday(h));
    return ready ? { hub: ready.id, day: ready.next_day } : { hub: main.id, day: main.next_day };
  };
  // What to close: ?close=<hub>&day=, else bestPick
  const want = params.get('close');
  useEffect(() => {
    if (!data?.started) return;
    if (want != null) {
      const hub = Number(want), day = params.get('day');
      if (data.hubs.some(h => h.id === hub)) setPicked({ hub, day: day || data.hubs.find(h => h.id === hub).next_day });
      setParams(p => { const n = new URLSearchParams(p); n.delete('close'); n.delete('day'); return n; }, { replace: true });
      setTimeout(() => panelRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 60);
      return;
    }
    if (!picked || !data.hubs.some(h => h.id === picked.hub)) setPicked(bestPick());
  }, [data, want]); // eslint-disable-line react-hooks/exhaustive-deps

  const dayFmt = (day, opts) => {
    const [y, m, d] = String(day).split('-').map(Number);
    // English days read "Sun 8 Nov" (en-GB), as the design and the Overview
    try { return new Intl.DateTimeFormat(`${lang === 'en' ? 'en-GB' : lang}-u-nu-latn`, { timeZone: 'UTC', ...opts }).format(new Date(Date.UTC(y, m - 1, d))); } catch { return day; }
  };
  const dayLabel = (day) => dayFmt(day, { weekday: 'short', day: 'numeric', month: 'short' });
  const yesterday = (() => { if (!data?.today) return ''; const [y, m, d] = data.today.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10); })();
  const dayWord = (day) => (day === data?.today ? t('hubCash.today', 'today') : day === yesterday ? t('hubCash.yesterday', 'yesterday') : dayLabel(day));
  const closeLabel = (day) => (day === data?.today ? t('hubCash.close_today', 'Close today') : t('hubCash.close_on', { day: dayWord(day), defaultValue: 'Close {{day}}' }));

  // Every press shows something: the day is read again (fresh figures, a hand in that came since) and the panel is
  // brought into view with a short highlight, even when that same day was already open beside the list
  // (Velora, Nov 25 2026: "Close today" on a hub already closed today looked like it did nothing).
  const pick = (hub, day) => {
    setPicked({ hub, day, n: Date.now() });
    load();
    setTimeout(() => {
      const el = panelRef.current;
      if (!el) return;
      el.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      el.classList.remove('hcx-flash'); void el.offsetWidth; el.classList.add('hcx-flash');
    }, 60);
  };
  const closeUrgent = () => { const p = bestPick(); if (p) pick(p.hub, p.day); };
  const afterText = (a, m = money) => (!a ? '' : a.ins > 0 && a.outs > 0 ? t('hubCash.after_both', { ins: m(a.ins), outs: m(a.outs), defaultValue: 'After the closing: {{ins}} in, {{outs}} out' })
    : a.ins > 0 ? t('hubCash.after_in', { amount: m(a.ins), defaultValue: '{{amount}} came in after the closing' })
      : t('hubCash.after_out', { amount: m(a.outs), defaultValue: '{{amount}} paid out after the closing' }));
  const exportCsv = () => {
    if (!data?.rows) return;
    const head = ['Day', 'Hub', 'Expected', 'Counted', 'Difference', 'Reason', 'Banked', 'Bank', 'Closed by'];
    const lines = data.rows.map(r => [r.day, hubName({ name: r.hub }), r.expected, r.closed ? r.counted : 'Not closed', r.closed ? r.difference : '', r.reason || '',
      r.closed ? r.deposit : '', r.bank || (r.closed ? 'Kept in safe' : ''), r.by || '']);
    const csv = String.fromCharCode(0xFEFF) + [head, ...lines].map(l => l.map(v => (typeof v === 'number' ? String(v) : `"${String(v).replace(/"/g, '""')}"`)).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `hub-cash-${data.today}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const actions = (
    <>
      <button type="button" className="hcx-btn" onClick={exportCsv} disabled={!data?.rows?.length}><Download width={16} height={16} /> {t('cashflowOverview.export', 'Export')}</button>
      {isAdmin && <button type="button" className="hcx-btn primary" onClick={closeUrgent} disabled={!data?.started}>{t('hubCash.close_the_day', 'Close the day')}</button>}
    </>
  );
  const diffText = (v) => (Math.abs(v) < 0.005 ? t('hubCash.none', 'None') : v < 0 ? t('hubCash.short', { amount: fmt(-v), defaultValue: '{{amount}} short' }) : t('hubCash.over', { amount: fmt(v), defaultValue: '{{amount}} over' }));

  return (
    <div className="cfo hcx">
      <Toast toasts={toasts} />
      <CashflowHeader actions={actions} current="/wallet" />
      {failed && <div className="hcx-error" role="alert">{t('hubCash.load_failed', 'Couldn’t load the hubs’ cash.')} <button type="button" className="hcx-link" onClick={load}>{t('common.retry', 'Retry')}</button></div>}
      {data && !data.started ? (
        <section className="hcx-card hcx-start">
          <b>{t('hubCash.not_started', 'Start the cash box first')}</b>
          <p>{t('hubCash.not_started_sub', 'Count the cash in the office once. From then on each hub keeps its own cash and closes its day.')}</p>
          <Link className="hcx-btn primary" to={`/wallet?hub=${data.main_hub_id}`}>{t('cashflowOverview.start_box', 'Start the cash box')}</Link>
        </section>
      ) : (<>
        <div className="hcx-hubs">
          {(data?.hubs || []).map(h => {
            const todayClosed = !h.open && !!h.today.closed;
            const chip = h.open ? ['red', h.open.day === yesterday ? t('hubCash.yesterday_not_closed', 'Yesterday not closed') : t('hubCash.not_closed_on', { day: dayLabel(h.open.day), defaultValue: '{{day}} not closed' })]
              : todayClosed ? ['green', h.today.closed_at ? t('hubCash.today_closed', { time: fmtServerTime(h.today.closed_at, lang), defaultValue: 'Today closed {{time}}' }) : t('hubCash.today_closed_plain', 'Today closed')]
              // the time only when it was closed that same day (a late close reads "Yesterday closed")
              : h.yesterday.closed ? ['green', formatServerDate(h.yesterday.closed_at, { year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA') === yesterday
                ? t('hubCash.yesterday_closed', { time: fmtServerTime(h.yesterday.closed_at, lang), defaultValue: 'Yesterday closed {{time}}' })
                : t('hubCash.yesterday_closed_plain', 'Yesterday closed')]
                : h.kept_days > 0 ? ['grey', t('hubCash.kept_days', { count: h.kept_days, defaultValue: 'Kept in the safe {{count}} days' })]
                  : h.last_closing ? ['grey', t('hubCash.last_closed', { day: dayLabel(h.last_closing.day), defaultValue: 'Last closed {{day}}' })] : null;
            const line = h.open ? (h.open.handovers
              ? t('hubCash.open_line', { count: h.open.handovers, day: dayLabel(h.open.day), defaultValue: 'From {{count}} handovers on {{day}}' }) + (h.open.by ? ` · ${h.open.by}` : '')
              : t('hubCash.open_expected', { amount: money(h.open.expected), day: dayLabel(h.open.day), defaultValue: 'Expected {{amount}} on {{day}}' }))
              : todayClosed && h.today.after ? afterText(h.today.after)
                : h.today.handovers ? t('hubCash.today_line', { count: h.today.drivers, defaultValue: 'Handed in today by {{count}} drivers' }) + (h.today.by ? ` · ${h.today.by}` : '')
                  : t('hubCash.no_handins', 'No hand ins today');
            const on = picked?.hub === h.id;
            // The button always does something clear: closes the day due, shows today's closing (and why it can't
            // close again), or says there is nothing to close
            const btn = h.open ? { label: closeLabel(h.next_day), primary: true }
              : todayClosed ? { label: t('hubCash.see_closing', 'See today’s closing') }
                : nothingToday(h) ? { label: t('hubCash.nothing_today', 'Nothing to close today'), off: true }
                  : { label: closeLabel(h.next_day) };
            return (
              <section key={h.id} className={`hcx-card hcx-hub${on ? ' on' : ''}`}>
                <header>
                  <span className="hcx-hub-icon" aria-hidden="true"><Building width={17} height={17} /></span>
                  <Link to={`/wallet?hub=${h.id}`} className="hcx-hub-name" title={t('hubCash.open_box', 'Open its cash box')}>{hubName(h)}</Link>
                  {h.main && data.several_hubs && <span className="hcx-main">{t('hubCash.main', 'Main')}</span>}
                </header>
                <p className="hcx-safe"><b>{money(h.balance)}</b> <span>{t('hubCash.in_safe', 'in the safe')}</span></p>
                {chip && <span className={`hcx-chip ${chip[0]}`}>{chip[1]}</span>}
                <p className="hcx-line">{line}</p>
                {todayClosed && h.today.after && <p className="hcx-line hcx-muted">{t('hubCash.goes_next', 'It goes into the next closing.')}</p>}
                {isAdmin && (
                  <button type="button" className={`hcx-btn${btn.primary ? ' primary' : ''}`} onClick={() => pick(h.id, h.next_day)} disabled={!!btn.off}>{btn.label}</button>
                )}
              </section>
            );
          })}
        </div>

        <div className="hcx-grid">
          <section className="hcx-card hcx-list" aria-label={t('hubCash.closings', 'Closings')}>
            {!data ? <p className="hcx-muted hcx-pad">{t('common.loading', 'Loading…')}</p> : !data.rows.length ? (
              <p className="hcx-muted hcx-pad">{t('hubCash.no_closings', 'No days closed yet. Close a day to see it here.')}</p>
            ) : (
              <table className="hcx-table">
                <thead><tr>
                  <th>{t('hubCash.col_day', 'Day')}</th><th>{t('hubCash.col_hub', 'Hub')}</th>
                  <th className="n">{t('hubCash.col_expected', 'Expected')}</th><th className="n">{t('hubCash.col_counted', 'Counted')}</th>
                  <th>{t('hubCash.col_difference', 'Difference')}</th><th>{t('hubCash.col_bank', 'Bank')}</th><th>{t('hubCash.col_by', 'By')}</th>
                </tr></thead>
                <tbody>
                  {data.rows.map(r => (
                    <tr key={`${r.hub_id}-${r.day}`} className={`${r.closed ? '' : 'open'}${picked?.hub === r.hub_id && picked?.day === r.day ? ' on' : ''}`}
                      onClick={() => !r.closed && pick(r.hub_id, r.day)}>
                      <td className="hcx-c-day">{dayLabel(r.day)}</td>
                      <td className="hcx-c-hub">{hubName({ name: r.hub })}</td>
                      <td className="n">{fmt(r.expected)}</td>
                      <td className="n">{r.closed ? fmt(r.counted) : ''}</td>
                      <td className="hcx-c-diff">{!r.closed ? <span className="hcx-chip red">{t('hubCash.not_closed', 'Not closed')}</span> : (<>
                        <span className={Math.abs(r.difference) < 0.005 ? 'hcx-green' : r.difference < 0 ? 'hcx-red' : 'hcx-amber'}>{diffText(r.difference)}</span>
                        {r.reason && <small>{r.reason}</small>}</>)}
                      </td>
                      <td className="hcx-c-bank">{!r.closed ? '' : r.deposit > 0 ? t('hubCash.banked', { amount: fmt(r.deposit), defaultValue: '{{amount}} banked' }) : t('hubCash.kept', 'Kept in safe')}
                        {r.closed && (r.after_in > 0 || r.after_out > 0) && <small>{afterText({ ins: r.after_in, outs: r.after_out }, fmt)}</small>}</td>
                      <td className="hcx-c-by">{r.closed ? firstName(r.by) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <aside className="hcx-card hcx-panel" ref={panelRef} aria-live="polite">
            {picked && data?.started ? (
              <ClosePanel key={`${picked.hub}-${picked.day}-${picked.n || 0}`} t={t} hub={data.hubs.find(h => h.id === picked.hub)} day={picked.day} hubName={hubName}
                dayWord={dayWord} money={money} fmt={fmt} banks={banks} isAdmin={isAdmin} showToast={showToast} cur={cur} lang={lang} today={data.today}
                closedHint={data.rows.some(r => r.hub_id === picked.hub && r.day === picked.day && r.closed)} afterText={afterText}
                onPick={(day) => pick(picked.hub, day)}
                onClosed={(c) => {
                  showToast(t('hubCash.closed_toast', { day: dayWord(c.day), hub: hubName(c.hub), defaultValue: '{{day}} closed at {{hub}}' }), 'success');
                  setPicked(null); load();
                }} />
            ) : <p className="hcx-muted hcx-pad">{data ? t('hubCash.pick_day', 'Pick a hub to close its day.') : ''}</p>}
          </aside>
        </div>
      </>)}
    </div>
  );
}

/** Close the day (D94): expected and where it comes from, the count, the difference and its reason, deposit or keep */
function ClosePanel({ t, hub, day, hubName, dayWord, money, fmt, banks, isAdmin, showToast, cur, onPick, onClosed, lang, today, closedHint = false, afterText }) {
  const [pv, setPv] = useState(null);
  const [failed, setFailed] = useState(false);
  const [counted, setCounted] = useState('');
  const [reason, setReason] = useState('');
  const [bank, setBank] = useState('');
  const [amount, setAmount] = useState('');
  const [slip, setSlip] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const file = useRef(null);
  useEffect(() => {
    let live = true;
    api.get(`/wallet/hub-cash/${hub.id}/days/${day}`).then((r) => {
      if (!live) return;
      if (r?.success) { setPv(r.data); setCounted(String(r.data.expected)); setAmount(String(r.data.expected)); } else setFailed(true);
    }).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [hub.id, day]);
  useEffect(() => { if (banks.length === 1) setBank(String(banks[0].id)); }, [banks]);

  const count = num(counted);
  const countOk = Number.isFinite(count) && count >= 0 && String(counted).trim() !== '';
  const diff = pv && countOk ? Math.round((count - pv.expected) * 100) / 100 : 0;
  const needReason = Math.abs(diff) > 0.004;
  const reasonOk = !needReason || reason.trim().length > 0;
  const dep = num(amount);
  const depOk = !!bank && Number.isFinite(dep) && dep > 0 && dep <= count + 0.004;
  const label = (b) => [b.bank_name, String(b.iban || '').replace(/\s+/g, '').slice(-4)].filter(Boolean).join(' · ');
  const errText = (r) => r?.message || t('hubCash.close_failed', 'Couldn’t close the day. Try again.');

  const close = async (withDeposit) => {
    if (!countOk || !reasonOk || (withDeposit && !depOk)) return;
    setBusy(true);
    try {
      const r = await api.post(`/wallet/hub-cash/${hub.id}/days/${day}/close`, {
        counted: count, reason: reason.trim() || undefined,
        deposit: withDeposit ? { bank_account_id: Number(bank), amount: dep, photo_url: slip || undefined } : null,
      });
      if (r?.success) onClosed(r.data); else showToast(errText(r), 'error');
    } catch (err) { showToast(err?.message || errText(null), 'error'); }
    setBusy(false);
  };
  const upload = async (f) => {
    if (!f) return;
    setUploading(true);
    const r = await api.upload('/wallet/cash-box/photo', f).catch(() => null);
    setUploading(false);
    if (r?.success && r.url) setSlip(r.url); else showToast(t('cashbox.err.photo', 'Only a JPG, PNG or WEBP photo up to 8 MB'), 'error');
  };

  // A closed day is read, not closed: "Today at <hub>"
  const isClosed = pv ? !!pv.closed : closedHint;
  const cap = (s) => (s ? s.charAt(0).toLocaleUpperCase(lang) + s.slice(1) : s);
  const title = isClosed ? cap(t('hubCash.day_title', { day: dayWord(day), hub: iso(hubName(hub)), defaultValue: '{{day}} at {{hub}}' }))
    : t('hubCash.close_title', { day: dayWord(day), hub: iso(hubName(hub)), defaultValue: 'Close {{day}} at {{hub}}' });
  if (failed) return <div className="hcx-close"><h2>{title}</h2><p className="hcx-error">{t('hubCash.load_failed', 'Couldn’t load the hubs’ cash.')}</p></div>;
  if (!pv) return <div className="hcx-close"><h2>{title}</h2><p className="hcx-muted">{t('common.loading', 'Loading…')}</p></div>;
  const list = (hs) => hs.map(h => `${firstName(h.driver) || '?'} ${fmt(h.amount)}`).join(', ');
  // A closed day: what its closing counted (the moves before it); what came after is shown apart
  const expected = pv.closed ? pv.closed.expected : pv.expected;
  const from = pv.handovers.length
    ? t('hubCash.expected_from', { amount: money(expected), count: pv.handover_count, list: list(pv.handovers), defaultValue: 'Expected {{amount}} from {{count}} handovers: {{list}}' })
    : t('hubCash.expected', { amount: money(expected), defaultValue: 'Expected {{amount}}' });
  const isToday = day === today;
  const closedLine = (c) => {
    if (!c.at) return t('hubCash.already_closed', { counted: money(c.counted), defaultValue: 'Closed: {{counted}} counted' });
    // the time alone when it was closed on that day, else the day and the time
    const sameDay = formatServerDate(c.at, { year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA') === day;
    const when = sameDay ? fmtServerTime(c.at, lang) : formatServerDate(c.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, lang);
    const head = c.by ? t('hubCash.closed_by', { time: when, name: firstName(c.by), counted: money(c.counted), defaultValue: 'Closed {{time}} by {{name}}: {{counted}} counted' })
      : t('hubCash.closed_at', { time: when, counted: money(c.counted), defaultValue: 'Closed {{time}}: {{counted}} counted' });
    const tail = c.deposit > 0 ? t('hubCash.banked', { amount: money(c.deposit), defaultValue: '{{amount}} banked' }) : t('hubCash.kept', 'Kept in safe');
    return `${head} · ${tail}`;
  };
  const carried = pv.carried;
  return (
    <div className="hcx-close">
      <h2>{title}</h2>
      {pv.closed && <p className="hcx-done"><Check width={17} height={17} aria-hidden="true" /> {closedLine(pv.closed)}</p>}
      <p className="hcx-sub">{from}</p>
      <p className="hcx-sub small">{t('hubCash.expected_parts', { start: money(pv.opening), ins: money(pv.ins), outs: money(pv.outs), defaultValue: '{{start}} at the start of the day, {{ins}} in, {{outs}} out' })}</p>
      {carried && !pv.closed && (
        <p className="hcx-sub small hcx-carried">{carried.ins > 0 && carried.outs > 0
          ? t('hubCash.carried_both', { day: dayWord(carried.day), ins: money(carried.ins), outs: money(carried.outs), defaultValue: 'The start includes what came after {{day}}’s closing: {{ins}} in, {{outs}} out.' })
          : carried.ins > 0 ? t('hubCash.carried_in', { day: dayWord(carried.day), amount: money(carried.ins), defaultValue: 'The start includes {{amount}} that came in after {{day}}’s closing.' })
            : t('hubCash.carried_out', { day: dayWord(carried.day), amount: money(carried.outs), defaultValue: 'The start includes {{amount}} paid out after {{day}}’s closing.' })}</p>
      )}
      {pv.closed ? (<>
        {pv.after && (
          <div className="hcx-after">
            <h3 className="hcx-h3">{t('hubCash.after_title', 'After the closing')}</h3>
            {pv.after.ins > 0 && <p>{pv.after.handovers.length
              ? t('hubCash.after_in_list', { amount: money(pv.after.ins), list: list(pv.after.handovers), defaultValue: '{{amount}} in: {{list}}' })
              : t('hubCash.after_in_plain', { amount: money(pv.after.ins), defaultValue: '{{amount}} in' })}</p>}
            {pv.after.outs > 0 && <p>{t('hubCash.after_out_plain', { amount: money(pv.after.outs), defaultValue: '{{amount}} out' })}</p>}
            <p className="hcx-after-note">{isToday
              ? t('hubCash.after_note_today', 'A closed day stays as counted. This is in the safe now and goes into the next closing.')
              : t('hubCash.after_note_past', 'A closed day stays as counted. This went into the next closing.')}</p>
          </div>
        )}
        {isToday && (<>
          {!pv.after && <p className="hcx-sub small hcx-gap">{t('hubCash.closed_today_note', 'Cash that comes in or goes out from now on goes into the next closing.')}</p>}
          {isAdmin && <Link className="hcx-btn hcx-after-btn" to={`/wallet?hub=${hub.id}`}>{t('hubCash.add_expense_link', 'Add an expense or a bank deposit')}</Link>}
        </>)}
      </>) : pv.nothing_to_close ? (
        <p className="hcx-sub hcx-gap">{t('hubCash.nothing_to_close', { day: dayWord(day), defaultValue: 'Nothing to close {{day}}: no cash came in or went out, and the safe is empty.' })}</p>
      ) : pv.blocked_by ? (
        <div className="hcx-block">
          <p>{t('hubCash.blocked', { day: dayWord(pv.blocked_by), defaultValue: 'Close {{day}} first: days close oldest first.' })}</p>
          <button type="button" className="hcx-btn" onClick={() => onPick(pv.blocked_by)}>{t('hubCash.close_on', { day: dayWord(pv.blocked_by), defaultValue: 'Close {{day}}' })}</button>
        </div>
      ) : (<>
        <div className="hcx-fields">
          <label>{t('hubCash.counted', 'Counted')}
            <span className="hcx-input"><span>{cur}</span><input inputMode="decimal" value={counted} onChange={e => setCounted(e.target.value.replace(/[^\d.,]/g, ''))} disabled={!isAdmin || busy} /></span>
          </label>
          <label>{t('hubCash.difference', 'Difference')}
            <span className={`hcx-input ro ${!countOk || Math.abs(diff) < 0.005 ? '' : diff < 0 ? 'hcx-red' : 'hcx-amber'}`}>
              {!countOk ? '' : Math.abs(diff) < 0.005 ? t('hubCash.none', 'None') : `${cur} ${diff < 0 ? t('hubCash.short', { amount: fmt(-diff), defaultValue: '{{amount}} short' }) : t('hubCash.over', { amount: fmt(diff), defaultValue: '{{amount}} over' })}`}
            </span>
          </label>
        </div>
        <label className="hcx-field">{t('hubCash.reason', 'Reason for the difference')}
          <input className="hcx-text" value={reason} onChange={e => setReason(e.target.value)} maxLength={255} disabled={!isAdmin || busy || !needReason}
            placeholder={needReason ? t('hubCash.reason_ph', 'Say why the count is different') : t('hubCash.reason_none', 'No difference')} aria-invalid={needReason && !reasonOk} />
        </label>
        <h3 className="hcx-h3">{t('hubCash.bank_deposit', 'Bank deposit')}</h3>
        {banks.length ? (
          <div className="hcx-fields">
            <label>{t('hubCash.bank_account', 'Bank account')}
              <select className="hcx-text" value={bank} onChange={e => setBank(e.target.value)} disabled={!isAdmin || busy}>
                {banks.length > 1 && <option value="">{t('hubCash.choose_bank', 'Choose the account')}</option>}
                {banks.map(b => <option key={b.id} value={b.id}>{label(b)}</option>)}
              </select>
            </label>
            <label>{t('hubCash.amount', 'Amount')}
              <span className="hcx-input"><span>{cur}</span><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} disabled={!isAdmin || busy} /></span>
            </label>
          </div>
        ) : (
          <p className="hcx-note">{t('hubCash.no_banks', 'Add the company’s bank account in Settings › Cashflow rules to record a deposit.')} <Link to="/settings?tab=money">{t('hubCash.open_settings', 'Open Settings')}</Link></p>
        )}
        {banks.length > 0 && (
          <div className={`hcx-slip${slip ? ' done' : ''}`}>
            {slip ? (<><a href={slip} target="_blank" rel="noopener noreferrer" className="hcx-thumb"><img src={slip} alt="" /></a>
              <div><b>{t('hubCash.slip_added', 'Deposit slip photo added')}</b><button type="button" className="hcx-link" onClick={() => setSlip('')} disabled={busy}>{t('hubCash.slip_remove', 'Remove')}</button></div></>)
              : (<button type="button" className="hcx-link" onClick={() => file.current?.click()} disabled={!isAdmin || busy || uploading}>
                <Camera width={15} height={15} aria-hidden="true" /> {uploading ? t('common.saving', 'Saving…') : t('hubCash.slip_add', 'Add the deposit slip photo')}</button>)}
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { upload(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        )}
        {isAdmin ? (
          <div className="hcx-actions">
            <button type="button" className="hcx-btn primary" onClick={() => close(true)} disabled={busy || !countOk || !reasonOk || !depOk}>{t('hubCash.close_the_day', 'Close the day')}</button>
            <button type="button" className="hcx-btn" onClick={() => close(false)} disabled={busy || !countOk || !reasonOk}>{t('hubCash.keep_in_safe', 'Keep in safe')}</button>
          </div>
        ) : <p className="hcx-note">{t('hubCash.admins_close', 'Admins close the day.')}</p>}
        {needReason && !reasonOk && <p className="hcx-note">{t('hubCash.reason_needed', 'Say why the count is different before closing.')}</p>}
        {banks.length > 0 && Number.isFinite(dep) && dep > count + 0.004 && <p className="hcx-note">{t('hubCash.more_than_counted', 'The deposit can’t be more than the cash counted.')}</p>}
      </>)}
    </div>
  );
}
