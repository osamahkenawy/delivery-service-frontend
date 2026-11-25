/**
 * Cashflow › Cash box (release 1.6d, Figma K1 319:2092, decisions D82 to D84; server lib/cash-box.js).
 *
 * What should be in the office's cash now and every move in and out: drivers' hand ins and driver closings paid in
 * cash, merchants paid in cash, expenses and bank deposits, with the balance after each. One box per company.
 * - Not started: an admin counts the cash in the office once to start it.
 * - Admins add an expense (fuel, rent, salaries, repairs, other; amount, note, receipt photo) and record a bank
 *   deposit (amount, bank, slip number, slip photo); a wrong one is undone. Dispatchers see the box.
 * - Export: the period's moves as CSV in the page's language.
 * The old wallet ledger page stays at /wallet/ledger.
 * Hub cash (release 2.1c, D98): this is one hub's box now, /wallet?hub=<id> from its card on Cashflow › Hub cash
 * (pages/HubCash.jsx); its moves, its balance, and expenses and deposits recorded here are that hub's.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Download, Xmark, Camera, Bank, NavArrowLeft, Page } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import Toast, { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import useModalA11y from '../hooks/useModalA11y';
import './CashBox.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const CATS = ['fuel', 'rent', 'salaries', 'repairs', 'other'];
// 'range': chosen days, and every period shows the balance at its start and end (hub statement, Velora Nov 18 2026)
const PERIODS = ['today', '7d', '30d', 'all', 'range'];
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CashBox({ hub = null }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const { user, tenant } = useContext(AuthContext) || {};
  const isAdmin = ['admin', 'superadmin', 'super_admin'].includes(user?.role) || !!user?.permissions?.platform_owner;
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const [period, setPeriod] = useState('7d');
  const [rangeFrom, setRangeFrom] = useState(() => { const d = new Date(); return ymd(new Date(d.getFullYear(), d.getMonth(), 1)); });
  const [rangeTo, setRangeTo] = useState(() => ymd(new Date()));
  const [box, setBox] = useState(null);
  const [error, setError] = useState('');
  const [deposit, setDeposit] = useState(null); // the Bank deposit dialog's form
  const [pdfBusy, setPdfBusy] = useState(false);
  const cur = box?.currency || tenant?.currency || '';
  const money = (v) => `${cur} ${amt(v)}`.trim();
  const rangeOk = DAY_RE.test(rangeFrom) && DAY_RE.test(rangeTo) && rangeFrom <= rangeTo;
  const periodParams = () => ({ period, ...(period === 'range' ? { from: rangeFrom, to: rangeTo } : {}), ...(hub != null ? { hub } : {}) });

  const load = useCallback(async () => {
    if (period === 'range' && !rangeOk) { setError(t('cashbox.err.range', 'Choose a start day on or before the end day')); return; }
    const r = await api.get('/wallet/cash-box', { params: periodParams() }).catch(() => null);
    if (r?.success) { setBox(r.data); setError(''); } else setError(r?.message || t('cashbox.err.load', 'Couldn’t load the cash box. Try again.'));
  }, [period, rangeFrom, rangeTo, rangeOk, hub, t]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [period, rangeFrom, rangeTo]); // eslint-disable-line react-hooks/exhaustive-deps

  const when = useMemo(() => {
    const tz = box?.timezone || undefined;
    let f;
    try { f = new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
    catch { f = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
    return (iso) => f.format(new Date(iso));
  }, [box?.timezone, lang]);

  const errText = (r) => (r?.code === 'BAD_AMOUNT' ? t('cashbox.err.amount', 'Type an amount more than 0')
    : r?.code === 'BAD_CATEGORY' ? t('cashbox.err.category', 'Pick what the expense was for')
    : r?.code === 'BAD_PHOTO' ? t('cashbox.err.photo', 'Only a JPG, PNG or WEBP photo up to 8 MB')
    : r?.code === 'ADMIN_ONLY' ? t('cashbox.err.admin', 'Only admins record cash box moves')
    : t('cashbox.err.save', 'Couldn’t save. Try again.'));

  // Over what the box shows: asked first (the box may be missing a move)
  const overBalance = async (amount) => {
    if (!box || num(amount) <= box.balance + 0.004) return true;
    return confirm({
      title: t('cashbox.over_title', 'More than the box shows'),
      message: t('cashbox.over_msg', { amount: money(amount), balance: money(box.balance), defaultValue: 'The box shows {{balance}}, and this takes out {{amount}}. Record it anyway?' }),
      confirmLabel: t('cashbox.over_yes', 'Record it'), tone: 'primary',
    });
  };

  const undo = async (r) => {
    const ok = await confirm({
      title: t('cashbox.undo_title', 'Undo this?'),
      message: t('cashbox.undo_msg', { amount: money(r.out), defaultValue: '{{amount}} goes back into the box. The record is kept, marked undone.' }),
      confirmLabel: t('cashbox.undo', 'Undo'), tone: 'danger',
    });
    if (!ok) return;
    const res = await api.post(`/wallet/cash-box/entries/${r.id}/undo`, {}).catch(() => null);
    if (!res?.success) { showToast(errText(res), 'error'); return; }
    showToast(t('cashbox.undone', 'Undone'), 'success');
    load();
  };

  const exportCsv = async () => {
    const labels = {
      when: t('cashbox.col.when', 'When'), what: t('cashbox.col.what', 'What'), in: t('cashbox.col.in', 'In'), out: t('cashbox.col.out', 'Out'),
      balance: t('cashbox.col.balance', 'Balance'), by: t('cashbox.col.by', 'By'), reference: t('cashbox.col.reference', 'Reference'), note: t('cashbox.note', 'Note'),
      'kind.driver': t('cashbox.kind.driver_csv', 'Cash from'), 'kind.closing': t('cashbox.kind.closing_csv', 'Driver closing'),
      'kind.merchant': t('cashbox.kind.merchant_csv', 'Paid in cash'), 'kind.expense': t('cashbox.kind.expense', 'Expense'),
      'kind.fee': t('cashbox.kind.fee_csv', 'Delivery fee from'),
      'kind.sender': t('cashbox.kind.sender_csv', 'Paid back to'),
      'kind.advance': t('cashbox.kind.advance_csv', 'Advance to'),
      'kind.deposit': t('cashbox.kind.deposit', 'Bank deposit'), 'kind.opening': t('cashbox.kind.opening', 'Opening count'),
      ...Object.fromEntries(CATS.map(c => [`cat.${c}`, t(`cashbox.cat.${c}`, c)])),
    };
    const token = localStorage.getItem('crm_token');
    try {
      const res = await fetch(`${API_URL}/wallet/cash-box/export`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ ...periodParams(), labels }) });
      if (!res.ok) throw new Error('export');
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'cash-box.csv';
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch { showToast(t('cashbox.err.export', 'Couldn’t export. Try again.'), 'error'); }
  };

  // The statement PDF (Velora, Nov 18 2026): start and end balance, money in and out by kind, every move
  const statementPdf = async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    const labels = {
      title: t('cashbox.pdf.title', 'Cash statement'), main_office: t('hubCash.main_office', 'Main office'), all_hubs: t('cashbox.pdf.all_hubs', 'All hubs'),
      period: t('cashbox.pdf.period', '{{from}} to {{to}}'), opening: t('cashbox.sum.opening', 'Balance at the start'), in: t('cashbox.sum.in', 'Money in'),
      out: t('cashbox.sum.out', 'Money out'), closing: t('cashbox.sum.closing', 'Balance at the end'), moves: t('cashbox.pdf.moves', 'Every move'),
      empty: t('cashbox.empty', 'No cash moved in this period.'), generated: t('cashbox.pdf.generated', 'Made {{date}}'),
      't.from_drivers': t('cashbox.t.from_drivers', 'From drivers'), 't.expenses': t('cashbox.t.expenses', 'Expenses'),
      't.deposits': t('cashbox.t.deposits', 'Bank deposits'), 't.to_merchants': t('cashbox.t.to_merchants', 'Paid to merchants'),
      't.to_senders': t('cashbox.t.to_senders', 'Paid back to senders'), 't.to_drivers': t('cashbox.t.to_drivers', 'Paid to drivers'),
      't.differences': t('cashbox.t.differences', 'Differences at closing'),
      'col.when': t('cashbox.col.when', 'When'), 'col.what': t('cashbox.col.what', 'What'), 'col.reference': t('cashbox.col.reference', 'Reference'),
      'col.in': t('cashbox.col.in', 'In'), 'col.out': t('cashbox.col.out', 'Out'), 'col.balance': t('cashbox.col.balance', 'Balance'),
      'kind.driver': t('cashbox.kind.driver', { name: '{{name}}', defaultValue: 'Cash from {{name}}' }),
      'kind.closing': t('cashbox.kind.closing', { name: '{{name}}', defaultValue: 'Driver closing, {{name}}' }),
      'kind.merchant': t('cashbox.kind.merchant', { name: '{{name}}', defaultValue: 'Paid {{name}} in cash' }),
      'kind.fee': t('cashbox.kind.fee', { name: '{{name}}', defaultValue: 'Delivery fee from {{name}}' }),
      'kind.sender': t('cashbox.kind.sender', { name: '{{name}}', defaultValue: 'Paid back to {{name}} in cash' }),
      'kind.advance': t('cashbox.kind.advance', { name: '{{name}}', defaultValue: 'Advance to {{name}} in cash' }),
      'kind.expense': t('cashbox.kind.expense', 'Expense'), 'kind.deposit': t('cashbox.kind.deposit', 'Bank deposit'),
      'kind.difference': t('cashbox.kind.difference', 'Difference at closing'), 'kind.opening': t('cashbox.kind.opening', 'Opening count'),
      ...Object.fromEntries(CATS.map(c => [`cat.${c}`, t(`cashbox.cat.${c}`, c)])),
    };
    const token = localStorage.getItem('crm_token');
    try {
      const res = await fetch(`${API_URL}/wallet/cash-box/statement-pdf`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ ...periodParams(), labels, lang }) });
      if (!res.ok) throw new Error('pdf');
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'cash-statement.pdf';
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch { showToast(t('cashbox.err.pdf', 'Couldn’t make the statement. Try again.'), 'error'); }
    finally { setPdfBusy(false); }
  };

  const what = (r) => {
    if (r.kind === 'driver') return [t('cashbox.kind.driver', { name: r.driver || '', defaultValue: 'Cash from {{name}}' }),
      t('cashbox.orders', { count: r.orders || 0, defaultValue: '{{count}} orders' })];
    if (r.kind === 'closing') return [t('cashbox.kind.closing', { name: r.driver || '', defaultValue: 'Driver closing, {{name}}' }), r.reference];
    if (r.kind === 'merchant') return [t('cashbox.kind.merchant', { name: r.merchant || '', defaultValue: 'Paid {{name}} in cash' }), r.reference];
    if (r.kind === 'expense') return [`${t('cashbox.kind.expense', 'Expense')} · ${t(`cashbox.cat.${r.category}`, r.category || '')}`, r.note];
    // A sender paid the delivery fee at the counter (release 2.1s-a)
    if (r.kind === 'fee') return [t('cashbox.kind.fee', { name: r.sender || '', defaultValue: 'Delivery fee from {{name}}' }), r.reference];
    if (r.kind === 'sender') return [t('cashbox.kind.sender', { name: r.sender || '', defaultValue: 'Paid back to {{name}} in cash' }), r.reference];
    // A cash advance to a driver (release 2.1f-b, D114)
    if (r.kind === 'advance') return [t('cashbox.kind.advance', { name: r.driver || '', defaultValue: 'Advance to {{name}} in cash' }), [r.reference, r.note].filter(Boolean).join(' · ')];
    if (r.kind === 'difference') return [t('cashbox.kind.difference', 'Difference at closing'), r.note];
    if (r.kind === 'deposit') return [t('cashbox.kind.deposit', 'Bank deposit'), [r.bank, r.reference && t('cashbox.slip', { ref: r.reference, defaultValue: 'slip {{ref}}' }), r.note].filter(Boolean).join(' · ')];
    return [t('cashbox.kind.opening', 'Opening count'), r.note];
  };

  if (box && !box.started) {
    return (
      <div className="page-container cbx">
        <Toast toasts={toasts} />
        <Head t={t} hub={box.hub} />
        <StartBox t={t} cur={cur} isAdmin={isAdmin} onStarted={(data) => { setBox(data); showToast(t('cashbox.started', 'The cash box is started'), 'success'); }} errText={errText} />
        {confirmDialog}
      </div>
    );
  }

  return (
    <div className="page-container cbx">
      <Toast toasts={toasts} />
      <Head t={t} hub={box?.hub}>
        <button type="button" className="cbx-btn" onClick={statementPdf} disabled={!box?.started || pdfBusy}><Page width={16} height={16} aria-hidden="true" /> {pdfBusy ? t('cashbox.pdf_busy', 'Making…') : t('cashbox.statement', 'Statement PDF')}</button>
        <button type="button" className="cbx-btn" onClick={exportCsv} disabled={!box?.rows?.length}><Download width={16} height={16} aria-hidden="true" /> {t('cashbox.export', 'Export')}</button>
        {isAdmin && (
          <button type="button" className="cbx-btn primary" onClick={() => setDeposit({ amount: '', bank: '', reference: '', note: '', photo_url: '' })} disabled={!box}>
            <Bank width={16} height={16} aria-hidden="true" /> {t('cashbox.deposit', 'Bank deposit')}
          </button>
        )}
      </Head>

      {error && <div className="cbx-error" role="alert">{error}</div>}

      <div className="cbx-bar">
        <label className="cbx-period">
          <span>{t('cashbox.period', 'Period')}</span>
          <select value={period} onChange={e => setPeriod(e.target.value)}>
            {PERIODS.map(p => <option key={p} value={p}>{t(`cashbox.periods.${p}`, p === 'range' ? 'Choose dates' : p)}</option>)}
          </select>
        </label>
        {period === 'range' && (
          <>
            <label className="cbx-period">
              <span>{t('cashbox.from', 'From')}</span>
              <input type="date" value={rangeFrom} max={rangeTo || undefined} onChange={e => setRangeFrom(e.target.value)} />
            </label>
            <label className="cbx-period">
              <span>{t('cashbox.to', 'To')}</span>
              <input type="date" value={rangeTo} min={rangeFrom || undefined} onChange={e => setRangeTo(e.target.value)} />
            </label>
          </>
        )}
      </div>

      {box?.started && (
        <div className="cbx-sum" role="group" aria-label={t('cashbox.pdf.title', 'Cash statement')}>
          <div><span>{t('cashbox.sum.opening', 'Balance at the start')}</span><b><bdi dir="ltr">{money(box.opening_balance)}</bdi></b></div>
          <div><span>{t('cashbox.sum.in', 'Money in')}</span><b className="cbx-in"><bdi dir="ltr">{money(box.totals?.in)}</bdi></b></div>
          <div><span>{t('cashbox.sum.out', 'Money out')}</span><b className="cbx-out"><bdi dir="ltr">{money(box.totals?.out)}</bdi></b></div>
          <div><span>{t('cashbox.sum.closing', 'Balance at the end')}</span><b className={box.closing_balance < 0 ? 'cbx-out' : ''}><bdi dir="ltr">{money(box.closing_balance)}</bdi></b></div>
        </div>
      )}

      <div className={`cbx-main ${isAdmin ? '' : 'is-wide'}`}>
        <section className="cbx-card" aria-labelledby="cbx-list-title">
          <div className="cbx-card-head">
            <h2 id="cbx-list-title">{t('cashbox.list_title', 'Money in and out')}</h2>
            <p>{t('cashbox.list_sub', 'Cash only: what drivers hand in, what is paid out in cash, expenses and bank deposits')}</p>
          </div>
          {!box ? <div className="cbx-empty">{t('common.loading', 'Loading…')}</div> : !box.rows.length ? (
            <div className="cbx-empty">{t('cashbox.empty', 'No cash moved in this period.')}</div>
          ) : (
            <table className="cbx-table">
              <thead><tr>
                <th>{t('cashbox.col.when', 'When')}</th><th>{t('cashbox.col.what', 'What')}</th>
                <th className="num">{t('cashbox.col.in', 'In')}</th><th className="num">{t('cashbox.col.out', 'Out')}</th>
                <th className="num">{t('cashbox.col.balance', 'Balance')}</th><th>{t('cashbox.col.by', 'By')}</th>
              </tr></thead>
              <tbody>
                {box.rows.map(r => {
                  const [title, sub] = what(r);
                  return (
                    <tr key={r.key}>
                      <td className="cbx-muted cbx-when">{when(r.at)}</td>
                      <td>
                        <b>{title}</b>
                        {(sub || r.photo_url || (isAdmin && r.can_undo)) && (
                          <div className="cbx-sub">
                            {sub ? <span>{sub}</span> : null}
                            {r.photo_url && <a href={r.photo_url} target="_blank" rel="noopener noreferrer">{r.kind === 'deposit' ? t('cashbox.slip_photo', 'Slip photo') : t('cashbox.receipt', 'Receipt')}</a>}
                            {isAdmin && r.can_undo && <button type="button" className="cbx-undo" onClick={() => undo(r)}>{t('cashbox.undo', 'Undo')}</button>}
                          </div>
                        )}
                        <div className="cbx-phone-line">
                          <bdi dir="ltr">{r.in ? `+ ${amt(r.in)}` : `− ${amt(r.out)}`}</bdi> · {t('cashbox.col.balance', 'Balance')} <bdi dir="ltr">{amt(r.balance)}</bdi>
                        </div>
                      </td>
                      <td className="num cbx-in">{r.in ? <bdi dir="ltr">{amt(r.in)}</bdi> : ''}</td>
                      <td className="num cbx-out">{r.out ? <bdi dir="ltr">− {amt(r.out)}</bdi> : ''}</td>
                      <td className={`num ${r.balance < 0 ? 'cbx-out' : ''}`}><bdi dir="ltr">{amt(r.balance)}</bdi></td>
                      <td className="cbx-muted">{r.by || ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {box?.more && <p className="cbx-note">{t('cashbox.more', 'Showing the latest 500. Export for all of them.')}</p>}
          {box?.started && <p className="cbx-note">{t('cashbox.since', { date: when(box.started_at), amount: money(box.opening), defaultValue: 'Started {{date}} with {{amount}} counted.' })}</p>}
        </section>

        {isAdmin && box && <ExpenseCard t={t} cur={cur} overBalance={overBalance} errText={errText} hubId={box.hub?.id || null} openFrom={box.open_from || null} today={box.today || null} todayClosedAt={box.today_closed_at || null}
          onSaved={() => { showToast(t('cashbox.expense_added', 'Expense added'), 'success'); load(); }} />}
      </div>

      {deposit && <DepositDialog t={t} cur={cur} form={deposit} setForm={setDeposit} overBalance={overBalance} errText={errText} hubId={box?.hub?.id || null}
        onClose={() => setDeposit(null)} onSaved={() => { setDeposit(null); showToast(t('cashbox.deposit_added', 'Bank deposit recorded'), 'success'); load(); }} />}
      {confirmDialog}
    </div>
  );
}

function Head({ t, hub = null, children }) {
  const name = hub ? (hub.name || t('hubCash.main_office', 'Main office')) : null;
  return (
    <header className="cbx-head">
      <div>
        {hub && <Link className="cbx-back" to="/wallet"><NavArrowLeft width={15} height={15} aria-hidden="true" /> {t('hubCash.all_hubs', 'Hub cash')}</Link>}
        <h1>{hub ? t('cashbox.hub_title', { name, defaultValue: 'Cash at {{name}}' }) : t('cashbox.title', 'Cash box')}</h1>
        <p>{hub ? t('cashbox.hub_sub', 'This hub’s cash: what comes in from drivers and what goes out') : t('cashbox.sub', 'The cash in the office: what comes in from drivers and what goes out')}</p>
      </div>
      {children ? <div className="cbx-actions">{children}</div> : null}
    </header>
  );
}

/** First visit: an admin counts the cash in the office to start the box */
function StartBox({ t, cur, isAdmin, onStarted, errText }) {
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const start = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true); setError('');
    const r = await api.post('/wallet/cash-box/start', { amount: amount.trim() === '' ? 0 : amount }).catch(() => null);
    setSaving(false);
    if (!r?.success) { setError(r?.code === 'ALREADY_STARTED' ? t('cashbox.already', 'The cash box is already started. Reload the page.') : errText(r)); return; }
    onStarted(r.data);
  };
  return (
    <section className="cbx-card cbx-start">
      <h2>{t('cashbox.start_title', 'Start your cash box')}</h2>
      <p>{t('cashbox.start_sub', 'Count the cash in the office now and type it here. From then on, cash handed in by drivers, merchants paid in cash, expenses and bank deposits are added up for you.')}</p>
      {isAdmin ? (
        <form onSubmit={start} className="cbx-start-form">
          <label className="cbx-field">
            <span>{t('cashbox.start_amount', 'Cash in the office now')} ({cur})</span>
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0" autoFocus />
          </label>
          <button type="submit" className="cbx-btn primary" disabled={saving}>{saving ? t('common.saving', 'Saving…') : t('cashbox.start', 'Start the cash box')}</button>
        </form>
      ) : <p className="cbx-note">{t('cashbox.start_admin', 'An admin starts the cash box.')}</p>}
      {error && <div className="cbx-error" role="alert">{error}</div>}
    </section>
  );
}

/** A receipt or slip photo: uploads at once, gives back its address */
function PhotoField({ t, label, value, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef(null);
  const pick = async (file) => {
    if (!file) return;
    setBusy(true); setError('');
    const r = await api.upload('/wallet/cash-box/photo', file).catch(() => null);
    setBusy(false);
    if (r?.success && r.url) onChange(r.url);
    else setError(t('cashbox.err.photo', 'Only a JPG, PNG or WEBP photo up to 8 MB'));
  };
  return (
    <div className="cbx-field">
      <span>{label}</span>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      {value ? (
        <div className="cbx-photo">
          <a href={value} target="_blank" rel="noopener noreferrer">{t('cashbox.photo_added', 'Photo added')}</a>
          <button type="button" className="cbx-link" onClick={() => onChange('')}>{t('cashbox.remove', 'Remove')}</button>
        </div>
      ) : (
        <button type="button" className="cbx-photo-btn" onClick={() => input.current?.click()} disabled={busy}>
          <Camera width={15} height={15} aria-hidden="true" /> {busy ? t('common.saving', 'Saving…') : t('cashbox.add_photo', 'Add a photo')}
        </button>
      )}
      {error && <small className="cbx-err-small">{error}</small>}
    </div>
  );
}

/** Add an expense (D84): what for, amount, the day it was paid, note, receipt photo */
function ExpenseCard({ t, cur, overBalance, errText, onSaved, hubId = null, openFrom = null, today = null, todayClosedAt = null }) {
  const day = today || ymd(new Date());
  const blank = { category: 'fuel', amount: '', spent_on: day, note: '', photo_url: '' };
  const [f, setF] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!(num(f.amount) > 0)) { setError(t('cashbox.err.amount', 'Type an amount more than 0')); return; }
    if (!(await overBalance(f.amount))) return;
    setSaving(true); setError('');
    const r = await api.post('/wallet/cash-box/expenses', { ...f, ...(hubId ? { warehouse_id: hubId } : {}) }).catch(() => null);
    setSaving(false);
    if (!r?.success) { setError(errText(r)); return; }
    setF(blank);
    onSaved();
  };
  return (
    <aside className="cbx-card cbx-side" aria-labelledby="cbx-exp-title">
      <h2 id="cbx-exp-title">{t('cashbox.expense_title', 'Add an expense')}</h2>
      <p className="cbx-note">{t('cashbox.expense_sub', 'Paid from the cash box')}</p>
      <form onSubmit={save}>
        <div className="cbx-chips" role="group" aria-label={t('cashbox.expense_for', 'What for')}>
          {CATS.map(c => (
            <button key={c} type="button" className={f.category === c ? 'on' : ''} aria-pressed={f.category === c} onClick={() => setF(v => ({ ...v, category: c }))}>
              {t(`cashbox.cat.${c}`, c)}
            </button>
          ))}
        </div>
        <label className="cbx-field">
          <span>{t('cashbox.amount', 'Amount')} ({cur})</span>
          <input inputMode="decimal" value={f.amount} onChange={e => setF(v => ({ ...v, amount: e.target.value.replace(/[^\d.,]/g, '') }))} placeholder="0" />
        </label>
        {/* The day it was paid (owner, Nov 21 2026: drivers have it, hub cash needs it too). Closed days are final,
            so the picker starts at the first day still open. */}
        <label className="cbx-field">
          <span>{t('cashbox.spent_on', 'Day it was paid')}</span>
          <input type="date" value={f.spent_on} min={openFrom || undefined} max={day} onChange={e => setF(v => ({ ...v, spent_on: e.target.value }))} />
        </label>
        {f.spent_on && f.spent_on !== day && <p className="cbx-note cbx-earlier">{t('cashbox.earlier_day', 'An earlier day: it counts in that day, which has to be open still.')}</p>}
        {/* Today closed already (Velora, Nov 25 2026): the expense still goes in, out of the safe now, and counts in
            the next closing; the closed day keeps its count */}
        {todayClosedAt && f.spent_on === day && <p className="cbx-note cbx-earlier">{t('cashbox.today_closed_note', 'Today is closed. This expense comes out of the cash in the safe now and goes into the next closing.')}</p>}
        <label className="cbx-field">
          <span>{t('cashbox.note', 'Note')}</span>
          <input value={f.note} maxLength={255} onChange={e => setF(v => ({ ...v, note: e.target.value }))} placeholder={t('cashbox.note_ph', 'For example: Van 3, Al Quoz station')} />
        </label>
        <PhotoField t={t} label={t('cashbox.receipt_optional', 'Receipt photo (optional)')} value={f.photo_url} onChange={(url) => setF(v => ({ ...v, photo_url: url }))} />
        {error && <div className="cbx-error" role="alert">{error}</div>}
        <button type="submit" className="cbx-btn primary block" disabled={saving}>{saving ? t('common.saving', 'Saving…') : t('cashbox.add_expense', 'Add expense')}</button>
      </form>
    </aside>
  );
}

/** Bank deposit: cash taken from the box to the bank */
function DepositDialog({ t, cur, form, setForm, overBalance, errText, onClose, onSaved, hubId = null }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ref = useModalA11y(true, onClose, { closeOnEsc: !saving });
  const set = (k) => (e) => setForm(v => ({ ...v, [k]: k === 'amount' ? e.target.value.replace(/[^\d.,]/g, '') : e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!(num(form.amount) > 0)) { setError(t('cashbox.err.amount', 'Type an amount more than 0')); return; }
    if (!(await overBalance(form.amount))) return;
    setSaving(true); setError('');
    const r = await api.post('/wallet/cash-box/deposits', { ...form, ...(hubId ? { warehouse_id: hubId } : {}) }).catch(() => null);
    setSaving(false);
    if (!r?.success) { setError(errText(r)); return; }
    onSaved();
  };
  return (
    <div className="cbx-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <form ref={ref} className="cbx-dialog" role="dialog" aria-modal="true" aria-labelledby="cbx-dep-title" onSubmit={save}>
        <header>
          <h2 id="cbx-dep-title">{t('cashbox.deposit', 'Bank deposit')}</h2>
          <button type="button" className="cbx-x" onClick={onClose} disabled={saving} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </header>
        <p className="cbx-note">{t('cashbox.deposit_sub', 'Cash taken from the box to the bank')}</p>
        <label className="cbx-field">
          <span>{t('cashbox.amount', 'Amount')} ({cur})</span>
          <input inputMode="decimal" value={form.amount} onChange={set('amount')} placeholder="0" autoFocus />
        </label>
        <div className="cbx-two">
          <label className="cbx-field">
            <span>{t('cashbox.bank', 'Bank')}</span>
            <input value={form.bank} maxLength={100} onChange={set('bank')} />
          </label>
          <label className="cbx-field">
            <span>{t('cashbox.slip_no', 'Slip number')}</span>
            <input value={form.reference} maxLength={100} onChange={set('reference')} />
          </label>
        </div>
        <label className="cbx-field">
          <span>{t('cashbox.note', 'Note')}</span>
          <input value={form.note} maxLength={255} onChange={set('note')} />
        </label>
        <PhotoField t={t} label={t('cashbox.slip_optional', 'Slip photo (optional)')} value={form.photo_url} onChange={(url) => setForm(v => ({ ...v, photo_url: url }))} />
        {error && <div className="cbx-error" role="alert">{error}</div>}
        <footer>
          <button type="button" className="cbx-btn" onClick={onClose} disabled={saving}>{t('common.cancel', 'Cancel')}</button>
          <button type="submit" className="cbx-btn primary" disabled={saving} data-modal-primary>{saving ? t('common.saving', 'Saving…') : t('cashbox.deposit_save', 'Record deposit')}</button>
        </footer>
      </form>
    </div>
  );
}
