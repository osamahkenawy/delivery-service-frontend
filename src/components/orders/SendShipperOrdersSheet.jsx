/**
 * SendShipperOrdersSheet: send shippers their orders on WhatsApp (Orders › By shipper, Nov 21 2026: "I can send them their
 * orders"). The same steps as Shippers › Send statements (SendStatementsSheet, whose look it shares): choose the language
 * of the PDF and the message, Make the links (POST /orders/by-shipper/links: a link per shipper to a PDF of the orders the
 * page shows now, 30 days), then per shipper Send on WhatsApp (the company's own WhatsApp opens with the message: a number
 * on the WhatsApp Business app can't send from Traseallo), Copy message and PDF. A shipper without a phone gets Copy only.
 * A link keeps its orders: orders made later are not added, and each shows its state when the shipper opens it.
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, Copy, Page, SendDiagonal, Check } from 'iconoir-react';
import api from '../../lib/api';
import i18n from '../../i18n';
import useModalA11y from '../../hooks/useModalA11y';
import { cleanPhone } from '../../lib/whatsapp';
import { SUPPORTED_LANGUAGES } from '../LanguageSwitcher';
import { pdfLang } from '../reports/reportLabels';
import { shipperPdfLabels, scopeText, cashWordOf } from './shipperOrdersLabels';
import '../merchants/SendStatementsSheet.css';

export default function SendShipperOrdersSheet({ shippers, filters, scope, onClose }) {
  const { t, i18n: inst } = useTranslation();
  const uiLang = String(inst.resolvedLanguage || inst.language || 'en').slice(0, 2);
  const [lang, setLang] = useState(SUPPORTED_LANGUAGES.some(l => l.code === uiLang) ? uiLang : 'en');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [links, setLinks] = useState(null);
  const [opened, setOpened] = useState(() => new Set());
  const [copied, setCopied] = useState(null);
  const ref = useModalA11y(true, () => !busy && onClose(), { closeOnEsc: !busy });

  // The message and the PDF are in the language chosen for the shippers, not the page's
  const lt = useMemo(() => i18n.getFixedT(lang), [lang]);
  const what = scopeText(t, uiLang, scope);

  const make = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await api.post('/orders/by-shipper/links', {
        filters: Object.fromEntries(Object.entries(filters).filter(([k, v]) => v && k !== 'client_id')),
        client_ids: shippers.map(s => s.client_id), labels: shipperPdfLabels(lang, scope), lang: pdfLang(lang),
      });
      if (r?.success) { setLinks(r.data || []); setOpened(new Set()); } else setError(r?.message || t('sendStatements.failed', 'Couldn’t make the links. Try again.'));
    } catch (err) { setError(err?.message || t('sendStatements.failed', 'Couldn’t make the links. Try again.')); }
    setBusy(false);
  };

  const amount = (cur, v) => `${cur || ''} ${(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
  const message = (x) => {
    const lines = [
      lt('byShipper.msg_hello', { name: x.company_name || x.name || '', company: x.company || '', defaultValue: 'Hello {{name}}, here are your orders with {{company}}.', interpolation: { escapeValue: false } }),
      x.orders === 1
        ? lt('byShipper.msg_orders_1', { what: scopeText(lt, lang, scope), defaultValue: '{{what}}: 1 order', interpolation: { escapeValue: false } })
        : lt('byShipper.msg_orders', { what: scopeText(lt, lang, scope), n: x.orders.toLocaleString('en-US'), defaultValue: '{{what}}: {{n}} orders', interpolation: { escapeValue: false } }),
      ...(Number(x.cash) > 0 ? [`${cashWordOf(lt, scope.tab)}: ${amount(x.currency, x.cash)}`] : []),
      lt('byShipper.msg_link', { url: x.url, defaultValue: 'Open the PDF: {{url}}', interpolation: { escapeValue: false } }),
    ];
    return lines.join('\n');
  };
  const send = (x) => {
    window.open(`https://wa.me/${cleanPhone(x.phone)}?text=${encodeURIComponent(message(x))}`, '_blank', 'noopener,noreferrer');
    setOpened(s => new Set(s).add(x.client_id));
  };
  const copy = async (x) => {
    try { await navigator.clipboard.writeText(message(x)); setCopied(x.client_id); setTimeout(() => setCopied(c => (c === x.client_id ? null : c)), 2000); }
    catch { setError(t('sendStatements.copy_failed', 'Couldn’t copy. Open the PDF and share its link instead.')); }
  };
  const names = shippers.map(s => s.name).filter(Boolean);
  const n = (v) => (Number(v) || 0).toLocaleString('en-US');

  return (
    <div className="sst-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <aside ref={ref} className="sst" role="dialog" aria-modal="true" aria-labelledby="sso-title">
        <header className="sst-head">
          <div>
            <h2 id="sso-title">{t('byShipper.send_title', 'Send orders on WhatsApp')}</h2>
            <p>{t('byShipper.send_sub', { n: n(shippers.length), defaultValue: 'Shippers chosen: {{n}}' })}</p>
          </div>
          <button type="button" className="sst-x" onClick={onClose} disabled={busy} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </header>

        <div className="sst-body">
          {error && <div className="sst-error" role="alert">{error}</div>}
          {!links ? (<>
            <div className="sst-field">
              <span className="sst-label">{t('byShipper.send_what', 'Which orders')}</span>
              <p className="sst-names">{what}</p>
              <p className="sst-muted">{t('byShipper.send_what_note', 'The orders the page shows now, with your filters.')}</p>
            </div>
            <label className="sst-field">
              <span className="sst-label">{t('sendStatements.lang', 'Language of the PDF and the message')}</span>
              <select value={lang} onChange={e => setLang(e.target.value)}>
                {SUPPORTED_LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
            </label>
            <div className="sst-field">
              <span className="sst-label">{t('sendStatements.who', 'Shippers')}</span>
              <p className="sst-names">{names.slice(0, 12).join(', ')}{names.length > 12 ? ` ${t('sendStatements.and_more', { n: n(names.length - 12), defaultValue: 'and {{n}} more' })}` : ''}</p>
            </div>
            <p className="sst-note">{t('byShipper.send_note', 'Each shipper gets a link to a PDF of their orders. Links work for 30 days.')}</p>
          </>) : (<>
            <p className="sst-line"><Check width={16} height={16} aria-hidden="true" />
              {t('sendStatements.ready_line', { sent: n(opened.size), n: n(links.length), defaultValue: '{{sent}} of {{n}} opened in WhatsApp' })}</p>
            <p className="sst-muted">{t('sendStatements.whatsapp_note', 'WhatsApp opens for each shipper with the message ready. Press send there.')}</p>
            <ul className="sst-list">
              {links.map(x => {
                const done = opened.has(x.client_id);
                return (
                  <li key={x.client_id} className={done ? 'done' : ''}>
                    <div className="sst-who">
                      <b>{x.company_name || x.name}</b>
                      <span>{x.phone ? <bdi dir="ltr">{x.phone}</bdi> : t('sendStatements.no_phone', 'No phone number: copy the message')}</span>
                    </div>
                    <div className="sst-bal muted">
                      <bdi dir="ltr">{t('byShipper.orders_n', { n: n(x.orders), defaultValue: 'Orders: {{n}}' })}</bdi>
                      <span>{Number(x.cash) > 0 ? <bdi dir="ltr">{amount(x.currency, x.cash)}</bdi> : null}{x.capped ? ` · ${t('byShipper.capped', 'The newest 2,000')}` : ''}</span>
                    </div>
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
            {links.length < shippers.length && <p className="sst-muted">{t('byShipper.some_missing', 'Shippers with no orders here were left out.')}</p>}
          </>)}
        </div>

        <footer className="sst-foot">
          {!links ? (<>
            <button type="button" className="sst-btn" onClick={onClose} disabled={busy}>{t('cod.cancel', 'Cancel')}</button>
            <button type="button" className="sst-btn primary" onClick={make} disabled={busy} data-modal-primary>
              {busy ? t('sendStatements.making', 'Making the links…') : t('sendStatements.make', 'Make the links')}
            </button>
          </>) : (<>
            <button type="button" className="sst-btn" onClick={() => setLinks(null)}>{t('byShipper.send_back', 'Change the language')}</button>
            <button type="button" className="sst-btn primary" onClick={onClose}>{t('senders.done', 'Done')}</button>
          </>)}
        </footer>
      </aside>
    </div>
  );
}
