/**
 * SendStatementsSheet: send several shippers their statement of account on WhatsApp (Velora, Nov 19 2026: "Select several
 * merchants and send their statements on WhatsApp"). Shippers › choose them in the list › Send statements.
 * First the period (this month, last month, this year, custom) and the language of the PDF and the message; Make the links
 * asks the server for a link per shipper (POST /clients/statements/links; each works for 30 days, lib/statement-links.js).
 * Then each shipper has Send on WhatsApp (the company's own WhatsApp opens with the message and the link: a number on the
 * WhatsApp Business app can't send from Traseallo), Copy message and PDF. A shipper without a phone gets Copy only.
 * The PDF speaks to the shipper ("Owed to you", "You owe"), like their own portal's statement.
 * The Day chip sends one day's statement (Velora, Nov 19 2026: "a filter by day in the customer's statement").
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, Copy, Page, SendDiagonal, Check } from 'iconoir-react';
import api from '../../lib/api';
import i18n from '../../i18n';
import useModalA11y from '../../hooks/useModalA11y';
import { getDisplayTimeZone } from '../../lib/dates';
import { cleanPhone } from '../../lib/whatsapp';
import { SUPPORTED_LANGUAGES } from '../LanguageSwitcher';
import { pdfLang } from '../reports/reportLabels';
import { presetRange, pdfLabels } from '../merchant-statement/MerchantStatement';
import './SendStatementsSheet.css';

const PRESETS = ['day', 'month', 'last_month', 'year', 'custom'];
const PRESET_FALLBACK = { day: 'Day', month: 'This month', last_month: 'Last month', year: 'This year', custom: 'Custom' };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export default function SendStatementsSheet({ shippers, onClose }) {
  const { t, i18n: inst } = useTranslation();
  const uiLang = String(inst.resolvedLanguage || inst.language || 'en').slice(0, 2);
  const tz = getDisplayTimeZone();
  const [preset, setPreset] = useState('month');
  const [range, setRange] = useState(() => presetRange('month', tz));
  const [lang, setLang] = useState(SUPPORTED_LANGUAGES.some(l => l.code === uiLang) ? uiLang : 'en');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [links, setLinks] = useState(null);
  const [opened, setOpened] = useState(() => new Set());
  const [copied, setCopied] = useState(null);
  const ref = useModalA11y(true, () => !busy && onClose(), { closeOnEsc: !busy });
  const badRange = !range.from || !range.to || range.from > range.to;

  const choosePreset = (p) => { setPreset(p); if (p !== 'custom') setRange(presetRange(p, tz)); };
  const today = presetRange('day', tz).from;

  const make = async () => {
    if (badRange || busy) return;
    setBusy(true); setError('');
    try {
      const r = await api.post('/clients/statements/links', {
        client_ids: shippers.map(s => s.id), from: range.from, to: range.to, lang: pdfLang(lang), labels: pdfLabels(lang, true),
      });
      if (r?.success) { setLinks(r.data || []); setOpened(new Set()); } else setError(r?.message || t('sendStatements.failed', 'Couldn’t make the links. Try again.'));
    } catch (err) { setError(err?.message || t('sendStatements.failed', 'Couldn’t make the links. Try again.')); }
    setBusy(false);
  };

  // The message is in the language chosen for the shipper, not the page's
  const lt = useMemo(() => i18n.getFixedT(lang), [lang]);
  const amount = (cur, v) => `${cur || ''} ${Math.abs(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
  const dayOf = (day, l) => {
    // Day first in English too ("1 Nov 2026"), as the PDF; Western digits in every language
    try { return new Intl.DateTimeFormat(`${l === 'en' ? 'en-GB' : l}-u-nu-latn`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)); }
    catch { return day; }
  };
  const message = (x) => {
    const bal = Number(x.closing_balance) || 0;
    const balance = bal > 0.004 ? lt('sendStatements.bal_owed_to_you', { amount: amount(x.currency, bal), defaultValue: '{{amount}} owed to you' })
      : bal < -0.004 ? lt('sendStatements.bal_you_owe', { amount: amount(x.currency, bal), defaultValue: '{{amount}} you owe' })
        : lt('sendStatements.bal_settled', 'settled');
    const period = x.period.from === x.period.to ? dayOf(x.period.from, lang) // one day: the day alone
      : lt('sendStatements.period_text', { from: dayOf(x.period.from, lang), to: dayOf(x.period.to, lang), defaultValue: '{{from}} to {{to}}' });
    return lt('sendStatements.message', {
      name: x.company_name || x.name || '', company: x.company || '', period, balance, url: x.url,
      defaultValue: 'Hello {{name}}, here is your statement of account from {{company}} for {{period}}.\nBalance: {{balance}}.\nOpen the PDF: {{url}}',
      interpolation: { escapeValue: false },
    });
  };
  const send = (x) => {
    window.open(`https://wa.me/${cleanPhone(x.phone)}?text=${encodeURIComponent(message(x))}`, '_blank', 'noopener,noreferrer');
    setOpened(s => new Set(s).add(x.client_id));
  };
  const copy = async (x) => {
    try { await navigator.clipboard.writeText(message(x)); setCopied(x.client_id); setTimeout(() => setCopied(c => (c === x.client_id ? null : c)), 2000); }
    catch { setError(t('sendStatements.copy_failed', 'Couldn’t copy. Open the PDF and share its link instead.')); }
  };
  const staffBalance = (x) => {
    const bal = Number(x.closing_balance) || 0;
    return bal > 0.004 ? { text: t('merchantStatement.owed_to_merchant', 'Owed to the shipper'), tone: 'pos' }
      : bal < -0.004 ? { text: t('merchantStatement.merchant_owes', 'The shipper owes'), tone: 'neg' }
        : { text: t('merchantStatement.settled', 'Settled'), tone: 'muted' };
  };
  const names = shippers.map(s => s.name).filter(Boolean);

  return (
    <div className="sst-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <aside ref={ref} className="sst" role="dialog" aria-modal="true" aria-labelledby="sst-title">
        <header className="sst-head">
          <div>
            <h2 id="sst-title">{t('sendStatements.title', 'Send statements')}</h2>
            <p>{t('sendStatements.sub', { count: shippers.length, n: shippers.length.toLocaleString('en-US'), defaultValue: '{{n}} shippers chosen' })}</p>
          </div>
          <button type="button" className="sst-x" onClick={onClose} disabled={busy} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </header>

        <div className="sst-body">
          {error && <div className="sst-error" role="alert">{error}</div>}
          {!links ? (<>
            <div className="sst-field">
              <span className="sst-label">{t('sendStatements.period', 'Period')}</span>
              <div className="sst-chips" role="group" aria-label={t('sendStatements.period', 'Period')}>
                {PRESETS.map(p => (
                  <button key={p} type="button" className={preset === p ? 'on' : ''} aria-pressed={preset === p} onClick={() => choosePreset(p)}>
                    {t(`merchantStatement.preset.${p}`, PRESET_FALLBACK[p])}
                  </button>
                ))}
              </div>
              {preset === 'day' && (
                <div className="sst-range">
                  <label><span>{t('merchantStatement.preset.day', 'Day')}</span>
                    <input type="date" value={range.from} max={today} onChange={e => { const v = e.target.value; if (DAY_RE.test(v)) setRange({ from: v, to: v }); }} /></label>
                </div>
              )}
              {preset === 'custom' && (
                <div className="sst-range">
                  <label><span>{t('merchantStatement.from', 'From')}</span>
                    <input type="date" value={range.from} max={range.to || undefined} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} /></label>
                  <label><span>{t('merchantStatement.to', 'To')}</span>
                    <input type="date" value={range.to} min={range.from || undefined} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} /></label>
                </div>
              )}
              {!badRange && <p className="sst-muted">{range.from === range.to ? dayOf(range.from, uiLang)
                : t('sendStatements.period_text', { from: dayOf(range.from, uiLang), to: dayOf(range.to, uiLang), defaultValue: '{{from}} to {{to}}' })}</p>}
            </div>
            <label className="sst-field">
              <span className="sst-label">{t('sendStatements.lang', 'Language of the PDF and the message')}</span>
              <select value={lang} onChange={e => setLang(e.target.value)}>
                {SUPPORTED_LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
            </label>
            <div className="sst-field">
              <span className="sst-label">{t('sendStatements.who', 'Shippers')}</span>
              <p className="sst-names">{names.slice(0, 12).join(', ')}{names.length > 12 ? ` ${t('sendStatements.and_more', { n: (names.length - 12).toLocaleString('en-US'), defaultValue: 'and {{n}} more' })}` : ''}</p>
            </div>
            <p className="sst-note">{t('sendStatements.note', 'Each shipper gets a link to their statement PDF. Links work for 30 days.')}</p>
          </>) : (<>
            <p className="sst-line"><Check width={16} height={16} aria-hidden="true" />
              {t('sendStatements.ready_line', { sent: opened.size.toLocaleString('en-US'), n: links.length.toLocaleString('en-US'), defaultValue: '{{sent}} of {{n}} opened in WhatsApp' })}</p>
            <p className="sst-muted">{t('sendStatements.whatsapp_note', 'WhatsApp opens for each shipper with the message ready. Press send there.')}</p>
            <ul className="sst-list">
              {links.map(x => {
                const b = staffBalance(x);
                const done = opened.has(x.client_id);
                return (
                  <li key={x.client_id} className={done ? 'done' : ''}>
                    <div className="sst-who">
                      <b>{x.company_name || x.name}</b>
                      <span>{x.phone ? <bdi dir="ltr">{x.phone}</bdi> : t('sendStatements.no_phone', 'No phone number: copy the message')}</span>
                    </div>
                    <div className={`sst-bal ${b.tone}`}><bdi dir="ltr">{amount(x.currency, x.closing_balance)}</bdi><span>{b.text}</span></div>
                    <div className="sst-acts">
                      {x.phone && (
                        <button type="button" className="sst-btn primary" onClick={() => send(x)}>
                          {done ? <Check width={15} height={15} /> : <SendDiagonal width={15} height={15} />} {done ? t('sendStatements.opened', 'Opened in WhatsApp') : t('sendStatements.send', 'Send on WhatsApp')}
                        </button>
                      )}
                      <button type="button" className="sst-btn" onClick={() => copy(x)} aria-label={t('sendStatements.copy', 'Copy message')}>
                        {copied === x.client_id ? <Check width={15} height={15} /> : <Copy width={15} height={15} />} {copied === x.client_id ? t('sendStatements.copied', 'Copied') : t('sendStatements.copy', 'Copy message')}
                      </button>
                      <a className="sst-btn" href={x.url} target="_blank" rel="noopener noreferrer"><Page width={15} height={15} /> {t('sendStatements.pdf', 'PDF')}</a>
                    </div>
                  </li>
                );
              })}
            </ul>
            {links.length < shippers.length && <p className="sst-muted">{t('sendStatements.some_missing', 'Some shippers were not found and were left out.')}</p>}
          </>)}
        </div>

        <footer className="sst-foot">
          {!links ? (<>
            <button type="button" className="sst-btn" onClick={onClose} disabled={busy}>{t('cod.cancel', 'Cancel')}</button>
            <button type="button" className="sst-btn primary" onClick={make} disabled={busy || badRange} data-modal-primary>
              {busy ? t('sendStatements.making', 'Making the links…') : t('sendStatements.make', 'Make the links')}
            </button>
          </>) : (<>
            <button type="button" className="sst-btn" onClick={() => setLinks(null)}>{t('sendStatements.back', 'Change the period')}</button>
            <button type="button" className="sst-btn primary" onClick={onClose}>{t('senders.done', 'Done')}</button>
          </>)}
        </footer>
      </aside>
    </div>
  );
}
