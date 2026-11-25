/**
 * AI-7b: a confirm card in the Traseallo AI panel (Figma RMbN B3 508:907, B8 509:1261; docs/claude-integration-2026-11/ai-panel-v2).
 * The server built the card from the company's own data (lib/ai-actions.js). Nothing happens until Confirm: then
 * POST /ai/assistant/actions/:id/start (once, within 30 minutes) returns the saved card, the panel calls the screen's own
 * endpoint with it under this person's session, and /finish records the outcome. Three kinds:
 *   assign_orders → /orders/bulk-assign, collect_cash → /cod/drivers/:id/collect, whatsapp_update → /whatsapp/bulk
 */
import { useState } from 'react';
import { Route, Banknote, MessageCircle, Check, TriangleAlert, CircleCheck, CircleX, Loader2, ArrowRight, ArrowLeft } from 'lucide-react';
import api from '../../lib/api';
import { driverStatusLabel } from '../../lib/driverAvailability';

// The only requests a card may make (the server builds them; this keeps a card to its three screens)
const ALLOWED = [/^\/orders\/bulk-assign$/, /^\/cod\/drivers\/\d+\/collect$/, /^\/whatsapp\/bulk$/];
const ROWS_SHOWN = 8;
const WA_LABELS = {
  delivery_date: ['whatsapp.ev_delivery_date', 'Delivery day'],
  order_received: ['whatsapp.ev_received', 'Order received'],
  on_the_way: ['whatsapp.ev_on_the_way', 'On the way'],
  not_delivered: ['whatsapp.ev_not_delivered', 'Not delivered'],
};
const WA_SKIPS = {
  NO_PHONE: ['bulkWa.skip.no_phone', 'No mobile number'],
  BAD_PHONE: ['bulkWa.skip.bad_phone', 'The mobile number isn’t valid'],
  NO_DATE: ['bulkWa.skip.no_date', 'No delivery day yet'],
  RECENT: ['bulkWa.skip.recent', 'Got this message in the last 10 minutes'],
  NOT_FOUND: ['bulkWa.skip.not_found', 'Order not found'],
  SEND_FAILED: ['bulkWa.skip.failed', 'WhatsApp didn’t take it'],
};

const moneyOf = (n, cur, ui) => {
  try { return cur ? new Intl.NumberFormat(ui, { style: 'currency', currency: cur, maximumFractionDigits: 2 }).format(n) : Number(n).toLocaleString(ui); }
  catch { return `${cur} ${Number(n).toLocaleString(ui)}`; }
};
const dayText = (day, ui) => {
  try { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString(ui, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); }
  catch { return day; }
};
const timeText = (iso, ui) => { try { return new Date(iso).toLocaleTimeString(ui, { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };

/* The message as the customer gets it, its blanks named (the same as Orders › WhatsApp the customers) */
function WaPreview({ text, t }) {
  const names = { 1: t('bulkWa.ph_name', 'customer'), 2: t('bulkWa.ph_order', 'order no.'), 3: t('bulkWa.ph_merchant', 'merchant'), 4: t('bulkWa.ph_day', 'day') };
  return (
    <p className="aip-act-preview" dir="auto">
      {String(text || '').split(/(\{\{\d\}\})/).map((p, i) => {
        const m = /^\{\{(\d)\}\}$/.exec(p);
        return m ? <span key={i} className="aip-act-blank">{names[m[1]] || p}</span> : <span key={i}>{p}</span>;
      })}
    </p>
  );
}

export default function ActionCard({ action, onChange, go, canOpen, pageName, ui, t, rtl }) {
  const a = (k, opts) => t(`aiPanel.${k}`, opts);
  const c = action.card || {};
  const Fwd = rtl ? ArrowLeft : ArrowRight;
  const [counted, setCounted] = useState(c.expected != null ? String(c.expected) : '');
  const [hub, setHub] = useState(c.hubs?.length === 1 ? String(c.hubs[0].id) : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const status = action.status;
  const open = status === 'proposed';

  const count = Number(String(counted).replace(',', '.'));
  const countMatches = Number.isFinite(count) && Math.abs(count - Number(c.expected)) < 0.005;
  const needsHub = (c.hubs?.length || 0) > 1 && !hub;
  const canConfirm = open && !busy && (c.kind !== 'collect_cash' || (c.simple && countMatches && !needsHub));

  /* Confirm: start (once, fresh) → the screen's own endpoint → finish */
  const confirm = async () => {
    if (!canConfirm) return;
    setBusy(true); setError('');
    let started;
    try { started = await api.post(`/ai/assistant/actions/${action.id}/start`, {}); } catch { started = null; }
    if (!started?.success) {
      setBusy(false);
      if (started?.code === 'expired') { onChange({ ...action, status: 'expired' }); return; }
      if (started?.code === 'already') { onChange({ ...action, status: 'running' }); return; }
      setError(a('act_failed', { defaultValue: 'It didn’t go through. Nothing changed. Try again.' }));
      return;
    }
    const saved = started.data.card || c;
    const path = saved.request?.path || '';
    if (!ALLOWED.some((re) => re.test(path))) { setBusy(false); setError(a('act_failed')); return; }
    const body = { ...(saved.request.body || {}) };
    if (saved.kind === 'collect_cash') { body.counted = Number(saved.expected); if (hub) body.warehouse_id = Number(hub); }
    let res;
    try { res = await api.post(path, body); } catch { res = null; }
    const at = new Date().toISOString();
    let result; let ok;
    if (saved.kind === 'assign_orders') {
      const updated = Number(res?.updated) || 0;
      ok = !!res?.success && updated > 0;
      const skipped = (res?.results || []).filter((r) => !r.ok).map((r) => ({ order: r.order_number, code: r.code || null, message: r.message || null }));
      result = { at, updated, skipped, message: res?.success ? null : (res?.message || null),
        summary: ok ? `${updated} assigned${skipped.length ? `, ${skipped.length} not` : ''}` : `not assigned${res?.message ? `: ${res.message}` : ''}` };
    } else if (saved.kind === 'collect_cash') {
      ok = !!res?.success;
      result = { at, amount: res?.data?.counted ?? body.counted, reference: res?.data?.reference || null, message: ok ? null : (res?.message || null),
        summary: ok ? `taken in, receipt ${res?.data?.reference || ''}`.trim() : `not recorded${res?.message ? `: ${res.message}` : ''}` };
    } else {
      const sent = Number(res?.sent) || 0;
      ok = !!res?.success && sent > 0;
      const skipped = (res?.results || []).filter((r) => !r.ok).map((r) => ({ order: r.order_number, code: r.code || null, message: r.message || null }));
      result = { at, sent, skipped, message: res?.success ? null : (res?.message || null),
        summary: ok ? `sent to ${sent}${skipped.length ? `, ${skipped.length} not sent` : ''}` : `nothing sent${res?.message ? `: ${res.message}` : ''}` };
    }
    let finished = null;
    try { finished = await api.post(`/ai/assistant/actions/${action.id}/finish`, { status: ok ? 'done' : 'failed', result }); } catch { /* the result still shows */ }
    setBusy(false);
    onChange(finished?.success ? finished.data : { ...action, status: ok ? 'done' : 'failed', result });
    // The screen behind the panel reloads what changed (Driver cash listens; Dispatch updates from its live feed)
    if (ok) { try { window.dispatchEvent(new CustomEvent('tr:ai-action-done', { detail: { kind: saved.kind } })); } catch { /* old browsers */ } }
  };

  const cancel = async () => {
    if (!open || busy) return;
    setBusy(true);
    let r;
    try { r = await api.post(`/ai/assistant/actions/${action.id}/cancel`, {}); } catch { r = null; }
    setBusy(false);
    if (r?.success) onChange(r.data);
    else if (r?.code === 'already') onChange({ ...action, status: 'running' });
  };

  /* ── What the card shows ── */
  let Icon = Route; let title = ''; let sub = ''; let body = null; const warnings = [];
  if (c.kind === 'assign_orders') {
    const d = c.driver || {};
    title = a('act_assign_title', { count: c.rows?.length || 0, name: d.name, defaultValue: `Assign ${c.rows?.length || 0} orders to ${d.name}` });
    sub = [d.vehicle ? t(`drivers.vehicle.${d.vehicle}`, d.vehicle) : null, driverStatusLabel(d.status, t), a('act_open_orders', { count: d.open_orders || 0, defaultValue: `${d.open_orders || 0} open orders` }),
      c.today ? a('act_day_today', { defaultValue: 'For today' }) : a('act_day_on', { day: dayText(c.day, ui), defaultValue: `For ${c.day}` })].filter(Boolean).join(' · ');
    const rows = c.rows || [];
    body = (
      <ul className="aip-act-rows">
        {rows.slice(0, ROWS_SHOWN).map((r) => (
          <li key={r.id}><strong dir="ltr">{r.order}</strong><span>{r.zone || ''}</span>
            <span>{r.cash != null ? a('act_cash_amt', { amount: moneyOf(r.cash, c.currency, ui), defaultValue: `${r.cash} cash` }) : a('act_paid', { defaultValue: 'Paid' })}</span></li>
        ))}
        {rows.length > ROWS_SHOWN && <li className="aip-act-more">{a('act_more', { count: rows.length - ROWS_SHOWN, defaultValue: `and ${rows.length - ROWS_SHOWN} more` })}</li>}
      </ul>
    );
    for (const w of c.warnings || []) {
      if (w.code === 'offline') warnings.push(a('act_w_offline', { name: d.name }));
      else if (w.code === 'on_break') warnings.push(a('act_w_break', { name: d.name }));
      else if (w.code === 'planned_other_day') warnings.push(a('act_w_day', { order: w.order, day: dayText(w.day, ui) }));
      else if (w.code === 'has_driver') warnings.push(a('act_w_moves', { order: w.order }));
    }
  } else if (c.kind === 'collect_cash') {
    Icon = Banknote;
    const amount = moneyOf(c.expected, c.currency, ui);
    title = a('act_cash_title', { amount, name: c.driver?.name, defaultValue: `Take in ${amount} from ${c.driver?.name}` });
    sub = a('act_cash_sub', { count: c.orders || 0, defaultValue: `${c.orders} orders` });
    if (!c.simple) warnings.push(a('act_cash_full'));
    body = c.simple && open ? (
      <div className="aip-act-fields">
        {(c.hubs?.length || 0) > 1 && (
          <label className="aip-act-field"><span>{a('act_hub')}</span>
            <select value={hub} onChange={(e) => setHub(e.target.value)} disabled={busy}>
              <option value="">{a('act_hub_pick')}</option>
              {c.hubs.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </label>
        )}
        {c.hubs?.length === 1 && <p className="aip-act-sub">{a('act_hub_one', { hub: c.hubs[0].name })}</p>}
        <label className="aip-act-field"><span>{a('act_counted')}</span>
          <input type="text" inputMode="decimal" dir="ltr" value={counted} onChange={(e) => setCounted(e.target.value)} disabled={busy} />
        </label>
        {!countMatches && counted !== '' && <p className="aip-act-warn"><TriangleAlert size={15} aria-hidden="true" /><span>{a('act_cash_diff')}</span></p>}
      </div>
    ) : null;
  } else if (c.kind === 'whatsapp_update') {
    Icon = MessageCircle;
    const n = c.rows?.length || 0;
    title = a('act_wa_title', { count: n, defaultValue: `WhatsApp ${n} customers` });
    const label = WA_LABELS[c.message];
    sub = [label ? t(label[0], label[1]) : c.message, c.date ? a('act_day_on', { day: dayText(c.date, ui) }) : null].filter(Boolean).join(' · ');
    const rows = c.rows || [];
    body = (
      <>
        <WaPreview text={c.text} t={t} />
        <div className="aip-act-chips" dir="ltr">
          {rows.slice(0, 12).map((r) => <span key={r.id}>{r.order}</span>)}
          {rows.length > 12 && <span>{a('act_more', { count: rows.length - 12 })}</span>}
        </div>
      </>
    );
    for (const w of c.warnings || []) {
      const list = (w.orders || []).slice(0, 6).join(', ') + ((w.orders || []).length > 6 ? '…' : '');
      if (w.code === 'no_phone') warnings.push(a('act_w_nophone', { count: (w.orders || []).length }));
      else if (w.code === 'not_out') warnings.push(a('act_w_notout', { orders: list }));
      else if (w.code === 'finished') warnings.push(a('act_w_finished', { orders: list }));
    }
    if (c.missing?.length) warnings.push(a('act_w_missing', { orders: c.missing.slice(0, 6).join(', ') }));
  }

  /* The outcome line */
  const r = action.result || {};
  let outcome = null;
  if (status === 'done' || status === 'failed') {
    const when = r.at ? timeText(r.at, ui) : '';
    const skipped = (r.skipped || []).map((s) => {
      const why = c.kind === 'whatsapp_update' && WA_SKIPS[s.code] ? t(WA_SKIPS[s.code][0], WA_SKIPS[s.code][1]) : (s.message || s.code || '');
      return `${s.order}: ${why}`;
    });
    const text = status === 'failed' ? (r.message || a('act_failed'))
      : c.kind === 'assign_orders' ? a('act_assign_done', { count: r.updated, name: c.driver?.name, time: when })
        : c.kind === 'collect_cash' ? a('act_cash_done', { amount: moneyOf(r.amount, c.currency, ui), name: c.driver?.name, time: when })
          : a('act_wa_done', { count: r.sent, time: when });
    outcome = (
      <div className={status === 'done' ? 'aip-act-done' : 'aip-act-fail'} role="status">
        {status === 'done' ? <CircleCheck size={17} aria-hidden="true" /> : <CircleX size={17} aria-hidden="true" />}
        <div>
          <p>{text}</p>
          {status === 'done' && c.kind === 'collect_cash' && r.reference && <p className="aip-act-small">{a('act_receipt', { ref: r.reference })}</p>}
          {skipped.length > 0 && (
            <>
              <p className="aip-act-small">{a('act_not_done', { count: skipped.length })}</p>
              <ul className="aip-act-skips">{skipped.slice(0, 10).map((s) => <li key={s} dir="auto">{s}</li>)}</ul>
            </>
          )}
        </div>
      </div>
    );
  }

  const pagePath = c.kind === 'collect_cash' ? c.page : c.kind === 'assign_orders' ? '/dispatch' : '/orders';
  return (
    <div className="aip-act-wrap">
      <div className={`aip-act${open ? '' : ' is-closed'}`}>
        <div className="aip-act-head">
          <span className="aip-act-ic" aria-hidden="true"><Icon size={17} /></span>
          <div><p className="aip-act-title">{title}</p>{sub && <p className="aip-act-sub">{sub}</p>}</div>
        </div>
        {body}
        {warnings.map((w) => <p key={w} className="aip-act-warn"><TriangleAlert size={15} aria-hidden="true" /><span>{w}</span></p>)}
        {open && (
          <div className="aip-act-btns">
            {c.kind === 'collect_cash' && (!c.simple || (!countMatches && counted !== '')) ? (
              canOpen(pagePath) && <button type="button" className="aip-btn aip-btn--primary" onClick={() => go(pagePath)}>{a('act_open_count')}<Fwd size={15} aria-hidden="true" /></button>
            ) : (
              <button type="button" className="aip-btn aip-btn--primary aip-act-confirm" onClick={confirm} disabled={!canConfirm}>
                {busy ? <Loader2 size={16} className="aip-spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}{a('act_confirm')}
              </button>
            )}
            <button type="button" className="aip-btn aip-act-cancel" onClick={cancel} disabled={busy}>{a('act_cancel')}</button>
          </div>
        )}
        {error && <p className="aip-act-error" role="alert">{error}</p>}
        {status === 'cancelled' && <p className="aip-act-state">{a('act_cancelled')}</p>}
        {status === 'expired' && <p className="aip-act-state">{a('act_expired')}</p>}
        {status === 'running' && <p className="aip-act-state">{a('act_check')}</p>}
      </div>
      {open && <p className="aip-act-note">{a('act_nothing')}</p>}
      {outcome}
      {(status === 'done' || status === 'running') && canOpen(pagePath) && (
        <button type="button" className="aip-open" onClick={() => go(pagePath)}>{a('open_page', { page: pageName(pagePath) })}<Fwd size={15} /></button>
      )}
    </div>
  );
}
