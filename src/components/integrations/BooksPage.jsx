/**
 * Zoho Books (release ZB1, docs/zoho-books-2026-11/PLAN.md). Settings › Integrations › Zoho Books:
 *   BooksConnectDialog  what happens, then Zoho's own approval screen (POST /store-integrations/zoho-books/start)
 *   BooksSetup          back from Zoho: the organization, the VAT taxes, the account payments go into, the start date
 *   BooksPage           the connection: numbers, activity with Retry, the setup in short, what comes next
 * Traseallo's invoices, payments and credit notes are only read; Zoho Books gets one invoice per Traseallo invoice.
 * COD (ZB2, ZB2c): turned on in the setup with the liability the merchants' COD is owed on and the account bank payouts
 * leave from ('new' makes Traseallo's own). Each driver and each hub has its own account (found by the driver's name, chosen,
 * or made); before the start the setup shows what the opening journal will carry. Every cash move goes as a journal.
 * QuickBooks (QB1, docs/quickbooks-2026-11/PLAN.md) uses the same screens: Intuit's approval screen, then the tax codes, the
 * income account of Traseallo's items and the account payments go into; its words are the shared ones (integ.acc.*, the app's
 * name as {{app}}) and its own (integ.qb.*). Both show what goes at once from the start date (dry run, GET books-dry).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Calculator, NavArrowRight, NavArrowLeft, Refresh, SendDiagonal, CheckCircle, Clock, WarningTriangle, EditPencil, Download, Xmark } from 'iconoir-react';
import api from '../../lib/api';
import Toast, { useToast } from '../Toast';
import { useConfirm } from '../ConfirmDialog';
import useModalA11y from '../../hooks/useModalA11y';
import { isRtlLang } from '../../lib/rtl';
import { booksCounts, booksError, eventText } from './integrationText';
import usePlanUsage from '../../hooks/usePlanUsage';
import { providerOf } from './catalog';

const parseAt = (v) => (v ? new Date(String(v).includes('T') ? v : `${String(v).replace(' ', 'T')}Z`) : null);
const TONE_ICON = { in: Download, out: SendDiagonal, ok: CheckCircle, wait: Clock, bad: WarningTriangle, muted: EditPencil };
const EMIRATES = [['AB', 'Abu Dhabi'], ['AJ', 'Ajman'], ['DU', 'Dubai'], ['FU', 'Fujairah'], ['RA', 'Ras Al Khaimah'], ['SH', 'Sharjah'], ['UM', 'Umm Al Quwain']];

/** The accounting app's own logo (Zoho Books, QuickBooks: the same files as the Integrations cards), else the calculator tile */
export function BooksTile({ provider = null, size = 24, className = 'ig-logo ig-logo-icon ig-books-tile' }) {
  const logo = provider ? providerOf(provider)?.logo : null;
  if (logo) return <img className="ig-logo ig-books-tile" src={logo} alt="" />;
  return <span className={className} aria-hidden="true"><Calculator width={size} height={size} /></span>;
}

/** Before the app's screen (Zoho's, or Intuit's for QuickBooks): what happens and who should approve */
export function BooksConnectDialog({ provider = 'zoho_books', onClose }) {
  const { t, i18n } = useTranslation();
  const quick = provider === 'quickbooks';
  const app = 'QuickBooks';
  // The accounting connector add-on (QB1, PLAN.md QB-D18 to QB-D22): what connecting costs, said before the app's screen
  const { planData } = usePlanUsage();
  const addon = planData?.accounting_addon || null;
  const amt = (v) => Number(v || 0).toLocaleString(i18n.language, { maximumFractionDigits: 2 });
  const addonText = !addon ? null
    : addon.status === 'charged'
      ? t(addon.cycle === 'yearly' ? 'integ.acc.addon_year' : 'integ.acc.addon_month', { amount: amt(addon.amount), currency: addon.currency,
        defaultValue: addon.cycle === 'yearly' ? 'Accounting connector: {{amount}} {{currency}} a year on your subscription. Nothing is charged until you agree on the setup screen.'
          : 'Accounting connector: {{amount}} {{currency}} a month on your subscription. Nothing is charged until you agree on the setup screen.' })
      : addon.status === 'free_trial'
        ? t('integ.acc.addon_trial', { amount: amt(addon.monthly), currency: addon.currency, defaultValue: 'Free during your free trial, then {{amount}} {{currency}} a month. Nothing is charged until you agree on the setup screen.' })
        : addon.status === 'free_enterprise' ? t('integ.acc.addon_enterprise', 'Included in your Enterprise plan.') : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useModalA11y(true, onClose, { closeOnEsc: !busy });
  const go = async () => {
    setBusy(true); setError('');
    const r = await api.post(quick ? '/store-integrations/quickbooks/start' : '/store-integrations/zoho-books/start').catch(() => null);
    if (!r?.success || !r.data?.url) { setBusy(false); setError(booksError(t, r?.code, r?.message, provider)); return; }
    window.location.assign(r.data.url);
  };
  return (
    <div className="ig-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={dialogRef} className="ig-dialog narrow" role="dialog" aria-modal="true" aria-labelledby="ig-zb-title">
        <div className="ig-dlg-head">
          <BooksTile provider={provider} size={22} />
          <div>
            <h2 id="ig-zb-title">{quick ? t('integ.acc.connect_title', { app, defaultValue: 'Connect {{app}}' }) : t('integ.books.connect_title', 'Connect Zoho Books')}</h2>
            <p>{quick ? t('integ.acc.connect_sub', { app, defaultValue: 'Your invoices, payments and credit notes go to {{app}} by themselves. Your books stay yours.' })
              : t('integ.books.connect_sub', 'Your invoices, payments and credit notes go to Zoho Books by themselves. Your books stay yours.')}</p>
          </div>
          <button type="button" className="ig-btn quiet small ig-x" onClick={onClose} disabled={busy} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </div>
        <ol className="ig-steps">
          {quick ? <>
            <li><i>1</i><span>{t('integ.qb.step1', 'Sign in with your Intuit account and approve Traseallo. Use a QuickBooks user who is an admin of the company.')}</span></li>
            <li><i>2</i><span>{t('integ.qb.step2', 'Choose your QuickBooks company there. Back here, choose your VAT codes and the account payments go into.')}</span></li>
          </> : <>
            <li><i>1</i><span>{t('integ.books.step1', 'Sign in to Zoho and approve Traseallo. Use a Zoho user who is an admin in your Zoho Books.')}</span></li>
            <li><i>2</i><span>{t('integ.books.step2', 'Back here, choose the organization, your VAT and the bank account payments go into.')}</span></li>
          </>}
          <li><i>3</i><span>{t('integ.books.step3', 'Traseallo sends the invoices issued from the date you choose, then each new one within 2 minutes.')}</span></li>
        </ol>
        {addonText && <p className="ig-note ig-addon-note" role="note"><CheckCircle width={15} height={15} aria-hidden="true" />{addonText}</p>}
        {error && <p className="ig-error" role="alert">{error}</p>}
        <div className="ig-dlg-foot">
          <small>{quick ? t('integ.acc.connect_note', { app, defaultValue: 'You can disconnect any time. What was sent stays in {{app}}.' })
            : t('integ.books.connect_note', 'You can disconnect any time. What was sent stays in Zoho Books.')}</small>
          <button type="button" className="ig-btn" onClick={onClose} disabled={busy}>{t('common.cancel', 'Cancel')}</button>
          <button type="button" className="ig-btn primary" onClick={go} disabled={busy} data-autofocus>{quick
            ? (busy ? t('integ.qb.going', 'Opening QuickBooks…') : t('integ.qb.go', 'Go to QuickBooks'))
            : (busy ? t('integ.books.going', 'Opening Zoho…') : t('integ.books.go', 'Go to Zoho'))}</button>
        </div>
      </div>
    </div>
  );
}

const firstOfMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };

/** The organization, taxes, deposit account and start date (POST /store-integrations/:id/books-setup) */
function BooksSetup({ integ, first, onSaved }) {
  const { t, i18n } = useTranslation();
  const b = integ.books || {};
  // QuickBooks (QB1): its company comes from Intuit's screen; tax codes, the income account of Traseallo's items
  const quick = integ.provider === 'quickbooks';
  const app = 'QuickBooks';
  const [income, setIncome] = useState(b.income_account_id || 'new');
  const [dry, setDry] = useState(null);
  const [org, setOrg] = useState(b.org_id || '');
  const [data, setData] = useState(null);
  const [taxStd, setTaxStd] = useState(b.tax_std || '');
  const [taxZero, setTaxZero] = useState(b.tax_zero || '');
  const [deposit, setDeposit] = useState(b.deposit_account_id || '');
  const [since, setSince] = useState(b.since || firstOfMonth());
  const [place, setPlace] = useState(b.place_default || '');
  const [invoiceMode, setInvoiceMode] = useState(b.invoice_mode === 'order' ? 'order' : 'period');
  const [codOn, setCodOn] = useState(!!b.cod_on);
  const [codPayable, setCodPayable] = useState(b.cod_payable_id || '');
  const [payoutBank, setPayoutBank] = useState(b.payout_bank_id || '');
  const [driverAcc, setDriverAcc] = useState({});
  const [hubAcc, setHubAcc] = useState({});
  const [allDrivers, setAllDrivers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The accounting connector add-on (QB-D26): the first setup asks the company to agree to its price; never charged before
  const [agree, setAgree] = useState(false);

  useEffect(() => {
    let live = true;
    setData(null); setError('');
    api.get(`/store-integrations/${integ.id}/books-setup`, { params: org ? { org } : {} }).then((r) => {
      if (!live) return;
      if (!r?.success) { setData({ error: true }); setError(booksError(t, r?.code, r?.message, integ.provider)); return; }
      const d = r.data;
      setData(d);
      if (!org) setOrg(d.org_id);
      const same = d.org_id === b.org_id;
      // Defaults: what was saved for this organization, else its VAT (a tax above 0%), a 0% tax and its first bank account.
      // QuickBooks: only codes it takes on sales, and a zero rated one first (UK "0.0% Z", not EU sales "ECG" or reverse
      // charge "RC"; seen on the real UK sandbox, Nov 20 2026)
      const sales = quick ? d.taxes.filter((x) => x.sales !== false) : d.taxes;
      setTaxStd((v) => (same && v ? v : (sales.find((x) => x.percent > 0 && x.is_default) || sales.find((x) => x.percent > 0))?.id || ''));
      setTaxZero((v) => (same && v ? v : ((quick && sales.find((x) => x.percent === 0 && /zero|\bZR?\b/i.test(x.name))) || sales.find((x) => x.percent === 0))?.id || ''));
      // QuickBooks: payments usually wait in its own Undeposited Funds until they are deposited
      setDeposit((v) => (same && v ? v : ((quick && d.accounts.find((a) => /undeposited/i.test(a.name))) || d.accounts.find((a) => a.type === 'bank') || d.accounts[0])?.id || ''));
      if (quick && d.qb?.us) { setTaxStd((v) => (same && v ? v : 'NON')); setTaxZero('NON'); }
      if (quick) setIncome((v) => (same && v && v !== 'new' ? v : (d.income_accounts || []).find((a) => /deliver/i.test(a.name))?.id || 'new'));
      setDry(d.dry || null);
      // COD: an account the organization already keeps for it when its name says so, else Traseallo makes its own
      const liab = d.liabilities || [];
      setCodPayable((v) => (same && v ? v : liab.find((a) => /cod/i.test(a.name))?.id || 'new'));
      setPayoutBank((v) => (same && v ? v : (d.accounts.find((a) => a.type === 'bank') || d.accounts[0])?.id || 'new'));
      // Each driver and hub: the account kept, the one with the driver's name, or a new one
      setDriverAcc(Object.fromEntries((d.cash?.drivers || []).map((x) => [x.id, x.account_id])));
      setHubAcc(Object.fromEntries((d.cash?.hubs || []).map((x) => [x.id, x.account_id])));
    }).catch(() => { if (live) { setData({ error: true }); setError(booksError(t, 'NETWORK', null, integ.provider)); } });
    return () => { live = false; };
  }, [integ.id, org]); // eslint-disable-line react-hooks/exhaustive-deps

  // What goes at once from the start date (dry run): counted in Traseallo as the date or the invoice choice changes
  const loaded = !!data && !data.error;
  useEffect(() => {
    if (!loaded) return undefined;
    const h = setTimeout(() => {
      api.get(`/store-integrations/${integ.id}/books-dry`, { params: { since, mode: invoiceMode } }).then((r) => { if (r?.success) setDry(r.data); }).catch(() => {});
    }, 350);
    return () => clearTimeout(h);
  }, [integ.id, since, invoiceMode, loaded]);

  const orgRow = data?.organizations?.find((o) => o.id === (org || data?.org_id));
  // The emirate of merchants without one is Zoho Books' (UAE place of supply), not QuickBooks'
  const uae = !quick && orgRow?.currency === 'AED';
  const qbInfo = quick ? data?.qb || null : null;
  const terms = first && data?.addon_terms?.needed ? data.addon_terms : null;
  const price = (v) => Number(v || 0).toLocaleString(i18n.language, { maximumFractionDigits: 2 });
  const agreeText = !terms ? null
    : terms.status === 'free_trial'
      ? t('integ.acc.agree_trial', { amount: price(terms.monthly), currency: terms.currency,
        defaultValue: 'I agree to pay {{amount}} {{currency}} a month for the accounting connector from my first paid month until I disconnect. Free during my trial.' })
      : terms.cycle === 'yearly'
        ? t('integ.acc.agree_year', { amount: price(terms.amount), currency: terms.currency,
          defaultValue: 'I agree to pay {{amount}} {{currency}} a year for the accounting connector, on my subscription from today until I disconnect.' })
        : t('integ.acc.agree_month', { amount: price(terms.monthly), currency: terms.currency,
          defaultValue: 'I agree to pay {{amount}} {{currency}} a month for the accounting connector, on my subscription from today until I disconnect.' });
  const save = async () => {
    setBusy(true); setError('');
    const r = await api.post(`/store-integrations/${integ.id}/books-setup`, { ...(terms ? { accept_addon: agree } : {}), org_id: org || data?.org_id, tax_std: taxStd || null, tax_zero: taxZero || null,
      deposit_account_id: deposit, since, place_default: uae ? place || null : null, invoice_mode: invoiceMode, ...(quick ? { income_account_id: income } : {}),
      cod_on: codOn, ...(codOn ? { cod_payable_id: codPayable, payout_bank_id: payoutBank || 'new', driver_accounts: driverAcc, hub_accounts: hubAcc } : {}) }).catch(() => null);
    setBusy(false);
    if (!r?.success) { setError(booksError(t, r?.code, r?.message, integ.provider)); return; }
    onSaved(r.data, first);
  };
  if (!data) return <div className="ig-panel"><p className="ig-empty">{quick ? t('integ.acc.reading', { app, defaultValue: 'Reading your {{app}}…' }) : t('integ.books.reading', 'Reading your Zoho Books…')}</p></div>;
  const taxLabel = (x) => `${x.name} (${x.percent}%)`;
  // QuickBooks lists purchase only codes too (UK "20.0% ECG" and the like): they can not go on an invoice
  const taxList = quick ? (data?.taxes || []).filter((x) => x.sales !== false) : (data?.taxes || []);
  const cash = data.cash || { drivers: [], hubs: [], holders: [] };
  const start = cash.start || null;
  const money = (v) => Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const openOf = (id) => start?.drivers.find((x) => x.id === id)?.amount;
  const advOf = (id) => start?.advances.find((x) => x.id === id)?.amount;
  // Active drivers, and any other with money at the start or an account kept; the rest behind "Show all"
  const shown = cash.drivers.filter((x) => allDrivers || x.active || openOf(x.id) || advOf(x.id) || (b.driver_accounts && x.account_id !== 'new'));
  const hidden = cash.drivers.length - shown.length;
  const taken = (own, id) => [...Object.entries(driverAcc).filter(([k]) => own !== 'd' || Number(k) !== id).map(([, v]) => v),
    ...Object.entries(hubAcc).filter(([k]) => own !== 'h' || Number(k) !== id).map(([, v]) => v)].filter((v) => v && v !== 'new');
  const accSelect = (own, x, value, set, newName) => (
    <div className="ig-input"><select id={`ig-zb-${own}${x.id}`} value={value || 'new'} onChange={(e) => set((m) => ({ ...m, [x.id]: e.target.value }))}>
      <option value="new">{t('integ.books.make_new', { name: newName, defaultValue: 'Make a new one: {{name}}' })}</option>
      {cash.holders.filter((a) => ![codPayable, payoutBank].includes(a.id) && (a.id === value || !taken(own, x.id).includes(a.id))).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select></div>
  );
  const sum = (xs, f) => xs.reduce((s0, x) => s0 + Number(f(x) || 0), 0);
  return (
    <div className="ig-panel"><div className="ig-settings ig-books-setup">
      <h3>{quick ? (first ? t('integ.acc.setup_title', { app, defaultValue: 'Last step: how invoices go to {{app}}' }) : t('integ.acc.settings_title', { app, defaultValue: '{{app}} settings' }))
        : first ? t('integ.books.setup_title', 'Last step: how invoices go to Zoho Books') : t('integ.books.settings_title', 'Zoho Books settings')}</h3>
      {data.error ? null : <>
        {qbInfo && !qbInfo.custom_numbers && <p className="ig-error" role="alert">{t('integ.qb.err_custom_numbers', 'Turn on Custom transaction numbers in QuickBooks (Settings, Account and settings, Sales), then save again. Your invoice numbers go to QuickBooks as they are.')}</p>}
        {qbInfo && !qbInfo.currency_ok && <p className="ig-error" role="alert">{t('integ.qb.currency_off', { theirs: qbInfo.currency || '', ours: qbInfo.company_currency || '',
          defaultValue: 'This QuickBooks company keeps its books in {{theirs}} and Traseallo in {{ours}}. Connect a QuickBooks company in {{ours}}.' })}</p>}
        <div className="ig-field">
          <label htmlFor="ig-zb-org">{quick ? t('integ.qb.company', 'Company') : t('integ.books.org', 'Organization')}</label>
          {data.organizations.length > 1 ? (
            <div className="ig-input"><select id="ig-zb-org" value={org || data.org_id} onChange={(e) => setOrg(e.target.value)}>
              {data.organizations.map((o) => <option key={o.id} value={o.id}>{`${o.name} (${o.currency})`}</option>)}
            </select></div>
          ) : <b dir="auto">{orgRow ? `${orgRow.name} (${orgRow.currency})` : ''}</b>}
        </div>
        {qbInfo?.us ? (
          <div className="ig-field">
            <label htmlFor="ig-zb-tax">{t('integ.qb.us_tax', 'Sales tax on delivery fees')}</label>
            <div className="ig-input"><select id="ig-zb-tax" value={taxStd || 'NON'} onChange={(e) => setTaxStd(e.target.value)}>
              <option value="NON">{t('integ.qb.tax_non', 'Not taxable')}</option>
              <option value="TAX">{t('integ.qb.tax_tax', 'Taxable (QuickBooks works out the sales tax)')}</option>
            </select></div>
          </div>
        ) : qbInfo && !qbInfo.tax_on ? (
          <p className="ig-note">{t('integ.qb.no_tax', 'This QuickBooks company does not use VAT, so invoices go without tax codes.')}</p>
        ) : (
          <div className="ig-row2">
            <div className="ig-field">
              <label htmlFor="ig-zb-tax">{t('integ.books.tax_std', 'VAT on delivery fees')}</label>
              <div className="ig-input"><select id="ig-zb-tax" value={taxStd} onChange={(e) => setTaxStd(e.target.value)}>
                <option value="">{t('integ.books.no_tax', 'No tax')}</option>
                {taxList.map((x) => <option key={x.id} value={x.id}>{taxLabel(x)}</option>)}
              </select></div>
            </div>
            <div className="ig-field">
              <label htmlFor="ig-zb-zero">{t('integ.books.tax_zero', 'Merchants without VAT')}</label>
              <div className="ig-input"><select id="ig-zb-zero" value={taxZero} onChange={(e) => setTaxZero(e.target.value)}>
                {/* QuickBooks needs a tax code on every line: no "No tax" there */}
                {!quick && <option value="">{t('integ.books.no_tax', 'No tax')}</option>}
                {quick && !taxZero && <option value="">{t('integ.qb.pick_code', 'Choose a code')}</option>}
                {taxList.map((x) => <option key={x.id} value={x.id}>{taxLabel(x)}</option>)}
              </select></div>
            </div>
          </div>
        )}
        <div className="ig-row2">
          <div className="ig-field">
            <label htmlFor="ig-zb-acc">{t('integ.books.deposit', 'Payments go into')}</label>
            <div className="ig-input"><select id="ig-zb-acc" value={deposit} onChange={(e) => setDeposit(e.target.value)}>
              {!data.accounts.length && <option value="">{quick ? t('integ.acc.no_accounts', { app, defaultValue: 'No bank or cash account in {{app}}' }) : t('integ.books.no_accounts', 'No bank or cash account in Zoho Books')}</option>}
              {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select></div>
          </div>
          <div className="ig-field">
            <label htmlFor="ig-zb-since">{t('integ.books.since', 'Send invoices issued from')}</label>
            <div className="ig-input"><input id="ig-zb-since" type="date" value={since} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setSince(e.target.value)} /></div>
          </div>
        </div>
        {dry && (
          <p className="ig-note ig-books-dry" role="status"><SendDiagonal width={15} height={15} aria-hidden="true" />
            {dry.invoices || dry.payments || dry.credits
              ? t('integ.acc.dry', { ...booksCounts(t, dry), defaultValue: 'From this date: {{a}}, {{b}} and {{c}} go now. After that, each new one within 2 minutes.' })
              : t('integ.acc.dry_none', 'Nothing waits to go from this date. New invoices go within 2 minutes.')}</p>
        )}
        {quick && (
          <div className="ig-field">
            <label htmlFor="ig-qb-income">{t('integ.qb.income', 'Income account for delivery fees')}</label>
            <div className="ig-input"><select id="ig-qb-income" value={income} onChange={(e) => setIncome(e.target.value)}>
              <option value="new">{t('integ.books.make_new', { name: 'Delivery income', defaultValue: 'Make a new one: {{name}}' })}</option>
              {(data.income_accounts || []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select></div>
          </div>
        )}
        {data.period_invoices && (
          <div className="ig-field">
            <label htmlFor="ig-zb-mode">{quick ? t('integ.acc.invoice_mode', { app, defaultValue: 'Invoices in {{app}}' }) : t('integ.books.invoice_mode', 'Invoices in Zoho Books')}</label>
            <div className="ig-input"><select id="ig-zb-mode" value={invoiceMode} onChange={(e) => setInvoiceMode(e.target.value)}>
              <option value="order">{t('integ.books.mode_order', 'Each order\'s invoice, as it is made')}</option>
              <option value="period">{t('integ.books.mode_period', 'The merchant\'s weekly or monthly invoice, when it is issued')}</option>
            </select></div>
            <p className="ig-note">{quick ? t('integ.acc.mode_hint', { app, defaultValue: 'Each order\'s invoice: {{app}} gets every invoice and its payment within 2 minutes. Weekly or monthly: it gets the invoice your shipper is sent, when it is issued.' })
              : t('integ.books.mode_hint', 'Each order\'s invoice: Zoho Books gets every invoice and its payment within 2 minutes. Weekly or monthly: it gets the invoice your merchant is sent, when it is issued.')}</p>
          </div>
        )}
        {uae && (
          <div className="ig-field">
            <label htmlFor="ig-zb-place">{t('integ.books.place', 'Emirate for merchants without one')}</label>
            <div className="ig-input"><select id="ig-zb-place" value={place} onChange={(e) => setPlace(e.target.value)}>
              <option value="">{t('integ.books.place_none', 'Leave it to Zoho Books')}</option>
              {EMIRATES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </select></div>
          </div>
        )}
        <div className="ig-books-cod">
          <div className="ig-switch-row"><span><b>{t('integ.books.cod_title', 'Cash on delivery (COD)')}</b>
            <small>{t('integ.books.cod_on_hint2', 'COD is the merchants\' money. Each driver and each hub gets its own account, and every hand in, closing and payout moves the cash between them. It is not added to your sales or VAT.')}</small></span>
            <button type="button" role="switch" aria-checked={codOn} aria-label={quick ? t('integ.acc.cod_on', { app, defaultValue: 'Send COD and shipper payouts to {{app}}' }) : t('integ.books.cod_on', 'Send COD and merchant payouts to Zoho Books')}
              className={`ig-switch${codOn ? ' on' : ''}`} onClick={() => setCodOn((v) => !v)}><i /></button></div>
          {codOn && <>
            <div className="ig-row2">
              <div className="ig-field">
                <label htmlFor="ig-zb-codliab">{t('integ.books.cod_payable', 'COD owed to merchants (liability)')}</label>
                <div className="ig-input"><select id="ig-zb-codliab" value={codPayable} onChange={(e) => setCodPayable(e.target.value)}>
                  <option value="new">{t('integ.books.make_new', { name: 'COD payable to merchants', defaultValue: 'Make a new one: {{name}}' })}</option>
                  {(data.liabilities || []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select></div>
              </div>
              <div className="ig-field">
                <label htmlFor="ig-zb-payout">{t('integ.books.payout_bank', 'Bank payouts leave from')}</label>
                <div className="ig-input"><select id="ig-zb-payout" value={payoutBank} onChange={(e) => setPayoutBank(e.target.value)}>
                  <option value="new">{t('integ.books.make_new', { name: 'Traseallo payouts', defaultValue: 'Make a new one: {{name}}' })}</option>
                  {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select></div>
              </div>
            </div>
            <p className="ig-note">{t('integ.books.cod_note2', 'Bank payouts, bank deposits and advances paid by bank go out of this account. Cash moves go through each hub\'s own account.')}</p>
            <div className="ig-acc-block">
              <h4>{t('integ.books.acc_title', 'An account for every driver and every hub')}</h4>
              <p className="ig-note">{t('integ.books.acc_sub', 'A driver\'s account shows what the driver holds and owes. A hub\'s account matches its Hub cash page. Traseallo picks the account that carries the driver\'s name; choose another, or let Traseallo make one.')}</p>
              <div className="ig-acc-list" role="group" aria-label={t('integ.books.drivers', 'Drivers')}>
                <div className="ig-acc-head"><span>{t('integ.books.drivers', 'Drivers')}</span>{start && <span>{t('integ.books.at_start', 'At the start')}</span>}<span>{quick ? t('integ.acc.account', { app, defaultValue: 'Account in {{app}}' }) : t('integ.books.account', 'Account in Zoho Books')}</span></div>
                {!shown.length && <p className="ig-empty">{t('integ.books.no_drivers', 'No drivers yet')}</p>}
                {shown.map((x) => (
                  <div key={x.id} className="ig-acc-row">
                    <label htmlFor={`ig-zb-d${x.id}`} dir="auto">{x.name}{!x.active && <small> {t('integ.books.inactive', 'not active')}</small>}</label>
                    {start && <span className="ig-acc-amt" dir="ltr">{openOf(x.id) != null ? money(openOf(x.id)) : '0.00'}{advOf(x.id) ? <small> {t('integ.books.plus_advance', { amt: money(advOf(x.id)), defaultValue: '+ advance {{amt}}' })}</small> : null}</span>}
                    {accSelect('d', x, driverAcc[x.id], setDriverAcc, x.new_name)}
                  </div>
                ))}
                {hidden > 0 && <button type="button" className="ig-btn quiet small" onClick={() => setAllDrivers(true)}>{t('integ.books.show_all_drivers', { n: hidden, defaultValue: 'Show all drivers (+{{n}})' })}</button>}
              </div>
              <div className="ig-acc-list" role="group" aria-label={t('integ.books.hubs', 'Hubs')}>
                <div className="ig-acc-head"><span>{t('integ.books.hubs', 'Hubs')}</span>{start && <span>{t('integ.books.at_start', 'At the start')}</span>}<span>{quick ? t('integ.acc.account', { app, defaultValue: 'Account in {{app}}' }) : t('integ.books.account', 'Account in Zoho Books')}</span></div>
                {cash.hubs.map((x) => {
                  const h0 = start?.hubs.find((y) => y.id === x.id);
                  const amt = !start ? null : start.started ? h0?.balance : (x.main ? start.received_unpaid : 0);
                  return (
                    <div key={x.id} className="ig-acc-row">
                      <label htmlFor={`ig-zb-h${x.id}`} dir="auto">{x.name || t('integ.books.main_office', 'Main office')}{x.main && cash.hubs.length > 1 && <small> {t('integ.books.main_hub', 'main hub')}</small>}</label>
                      {start && <span className="ig-acc-amt" dir="ltr">{money(amt)}</span>}
                      {accSelect('h', x, hubAcc[x.id], setHubAcc, x.new_name)}
                    </div>
                  );
                })}
              </div>
              {start ? (
                <p className="ig-note ig-acc-start">{t(quick ? 'integ.acc.start_note' : 'integ.books.start_note', {
                  app, drivers: money(sum(start.drivers, (x) => x.amount)), advances: money(sum(start.advances, (x) => x.amount)),
                  hubs: money(start.started ? sum(start.hubs, (x) => x.balance) : start.received_unpaid), owed: money(start.owed),
                  defaultValue: quick ? 'When you save, one opening journal goes to {{app}}: drivers {{drivers}}, advances {{advances}}, hub cash {{hubs}}, COD owed to shippers {{owed}}. After that every move goes on its own.'
                    : 'When you save, one opening journal goes to Zoho Books: drivers {{drivers}}, advances {{advances}}, hub cash {{hubs}}, COD owed to merchants {{owed}}. After that every move goes on its own.' })}
                  {!start.started && <> {t('integ.books.start_box', 'The cash box is not started, so the COD received and not paid out is put in the main hub. When you start the cash box, each hub is set to its count.')}</>}</p>
              ) : cash.started_at ? (
                <p className="ig-note">{t('integ.books.started_note', { date: new Date(Number(cash.started_at) * 1000).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' }), defaultValue: 'Started on {{date}}. If you change an account, new journals go to it; what was sent stays where it is.' })}</p>
              ) : null}
            </div>
          </>}
        </div>
        <p className="ig-note">{quick ? t('integ.qb.setup_note', 'Traseallo adds three Service items to QuickBooks (Delivery fee, Failed delivery charge, Other charge) on the income account you choose, and an account "Traseallo COD clearing" for fees taken from COD. Nothing already in your books is changed.')
          : t('integ.books.setup_note', 'Traseallo adds three items to Zoho Books (Delivery fee, Failed delivery charge, Other charge) and a cash account "Traseallo COD clearing" for fees taken from COD. Nothing already in your books is changed.')}</p>
      </>}
      {terms && !data.error && (
        <label className="ig-check ig-addon-agree">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>{agreeText}</span>
        </label>
      )}
      {error && <p className="ig-error" role="alert">{error}</p>}
      {!data.error && (
        <div className="ig-dlg-foot">
          <button type="button" className="ig-btn primary" onClick={save} disabled={busy || !deposit || (qbInfo && !qbInfo.currency_ok) || (terms && !agree)}>
            {busy ? t('integ.set.saving', 'Saving…') : first ? t('integ.books.start', 'Start sending') : t('common.save', 'Save')}</button>
        </div>
      )}
    </div></div>
  );
}

export default function BooksPage({ integ, reload }) {
  const { t, i18n } = useTranslation();
  const quick = integ.provider === 'quickbooks';
  const app = quick ? 'QuickBooks' : 'Zoho Books';
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const rtl = isRtlLang(i18n.language);
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const setup = integ.state === 'setup';
  const [tab, setTab] = useState(params.get('setup') === '1' || setup ? 'settings' : 'activity');
  const [events, setEvents] = useState(null);
  const [moreEvents, setMoreEvents] = useState(false);
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [busy, setBusy] = useState('');
  const [reconnect, setReconnect] = useState(false);

  const loadEvents = useCallback(async (before = null) => {
    const r = await api.get(`/store-integrations/${integ.id}/events`, { params: { before, problems: problemsOnly ? 1 : undefined } }).catch(() => null);
    const rows = r?.success ? r.data : [];
    setEvents((prev) => (before ? [...(prev || []), ...rows] : rows));
    setMoreEvents(rows.length === 50);
  }, [integ.id, problemsOnly]);
  useEffect(() => { loadEvents(); }, [loadEvents]);

  const act = async (key, fn, okText) => {
    setBusy(key);
    const r = await fn().catch(() => null);
    setBusy('');
    if (!r?.success) { showToast(booksError(t, r?.code, r?.message, integ.provider), 'error'); reload(); loadEvents(); return null; }
    if (okText) showToast(okText);
    reload(); loadEvents();
    return r;
  };
  const checkNow = () => act('check', () => api.post(`/store-integrations/${integ.id}/check-now`), null).then((r) => {
    if (r?.data) showToast(t('integ.books.checked', { ...booksCounts(t, r.data), defaultValue: 'Checked: {{a}}, {{b}}, {{c}} sent' }));
  });
  const disconnect = async () => {
    const ok = await confirm({
      title: quick ? t('integ.acc.disc_title', { app, defaultValue: 'Disconnect {{app}}?' }) : t('integ.books.disc_title', 'Disconnect Zoho Books?'),
      message: quick ? t('integ.acc.disc_msg', { app, defaultValue: 'Nothing more goes to {{app}}. What was sent stays there, and nothing changes in Traseallo.' })
        : t('integ.books.disc_msg', 'Nothing more goes to Zoho Books. What was sent stays there, and nothing changes in Traseallo.'),
      confirmLabel: t('integ.page.disconnect', 'Disconnect'), tone: 'danger',
    });
    if (!ok) return;
    const r = await act('disc', () => api.delete(`/store-integrations/${integ.id}`), t('integ.page.disconnected', 'Disconnected'));
    if (r) navigate('/integrations');
  };
  const onSaved = (row, first) => {
    showToast(first ? (quick ? t('integ.acc.started', { app, defaultValue: 'Connected. Invoices start going to {{app}} now.' }) : t('integ.books.started', 'Connected. Invoices start going to Zoho Books now.')) : t('integ.set.saved', 'Saved'));
    if (params.get('setup')) { params.delete('setup'); setParams(params, { replace: true }); }
    setTab('activity');
    reload(); setTimeout(loadEvents, 1500);
  };

  const days = useMemo(() => {
    const out = [];
    const fmtDay = (d) => {
      const today = new Date(); const y = new Date(Date.now() - 86400000);
      if (d.toDateString() === today.toDateString()) return t('integ.time.today', 'Today');
      if (d.toDateString() === y.toDateString()) return t('integ.time.yesterday', 'Yesterday');
      return d.toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' });
    };
    for (const e of events || []) {
      const d = parseAt(e.created_at);
      const label = d ? fmtDay(d) : '';
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, items: [] });
      out[out.length - 1].items.push({ ...e, at: d });
    }
    return out;
  }, [events, t, i18n.language]);

  const b = integ.books || {};
  const n = integ.books_numbers || {};
  const Arrow = rtl ? NavArrowLeft : NavArrowRight;
  const fmtTime = (d) => (d ? d.toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) : '');
  const fmtDate = (v) => (v ? new Date(`${v}T00:00:00`).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const lost = integ.state === 'error' && ['AUTH', 'FORBIDDEN', 'SETUP'].includes(integ.last_error_code);
  const checked = integ.last_check_at ? parseAt(integ.last_check_at) : null;
  const mins = checked ? Math.max(0, Math.round((Date.now() - checked.getTime()) / 60000)) : null;

  return (
    <div className="page-container ig">
      <nav className="ig-crumbs" aria-label={t('integ.hub.title', 'Integrations')}>
        <Link to="/integrations">{t('integ.hub.title', 'Integrations')}</Link><Arrow width={14} height={14} aria-hidden="true" /><span>{app}</span>
      </nav>
      <div className="ig-store-head">
        <BooksTile provider={integ.provider} />
        <div style={{ minWidth: 0 }}>
          <h1 dir="auto">{b.org_name || app}</h1>
          <div className="ig-store-meta">
            {setup ? <span className="ig-chip warn">{t('integ.state.setup', 'Finish the setup')}</span>
              : integ.state === 'error' ? <span className="ig-chip bad">{t('integ.state.problem', 'Needs attention')}</span>
                : <span className="ig-chip ok">{t('integ.state.connected', 'Connected')}</span>}
            {mins != null && !setup && <span>{mins < 1 ? t('integ.books.checked_now', 'Checked just now') : t('integ.books.checked_min', { n: mins, defaultValue: 'Checked {{n}} min ago' })}</span>}
            {b.data_center && <span dir="ltr">zoho.{b.data_center}</span>}
            {quick && b.environment === 'sandbox' && <span className="ig-chip muted">{t('integ.qb.sandbox', 'Sandbox')}</span>}
          </div>
        </div>
        <div className="ig-store-actions">
          {!setup && <button type="button" className="ig-btn" onClick={checkNow} disabled={!!busy}><Refresh width={16} height={16} />{busy === 'check' ? t('integ.page.checking', 'Checking…') : t('integ.page.check_now', 'Check now')}</button>}
          <button type="button" className="ig-btn quiet danger" onClick={disconnect} disabled={!!busy}>{t('integ.page.disconnect', 'Disconnect')}</button>
        </div>
      </div>

      {b.needs_expenses_scope && integ.state !== 'error' && !setup && (
        <div className="ig-banner info" role="status"><Clock width={18} height={18} />
          <span><b>{t('integ.books.scope_title', 'Driver expenses need one more Zoho Books permission.')}</b> {t('integ.books.scope_sub', 'Connect again and approve. Nothing already sent changes.')}</span>
          <button type="button" className="ig-btn small" onClick={() => setReconnect(true)}>{t('integ.books.reconnect', 'Connect again')}</button>
        </div>
      )}
      {integ.state === 'error' && (
        <div className="ig-banner" role="alert"><WarningTriangle width={18} height={18} />
          <span><b>{quick ? t('integ.acc.problem', { app, defaultValue: '{{app}} stopped taking invoices.' }) : t('integ.books.problem', 'Zoho Books stopped taking invoices.')}</b> {booksError(t, integ.last_error_code, integ.last_error, integ.provider)}</span>
          {lost
            ? <button type="button" className="ig-btn small" onClick={() => setReconnect(true)}>{t('integ.books.reconnect', 'Connect again')}</button>
            : <button type="button" className="ig-btn small" onClick={checkNow} disabled={!!busy}>{t('integ.page.check_now', 'Check now')}</button>}
        </div>
      )}

      {setup ? (
        <BooksSetup integ={integ} first onSaved={onSaved} />
      ) : <>
        <div className={`ig-stats${b.cod_on ? ' five' : ''}`}>
          <div className="ig-stat"><small>{t('integ.books.n_invoices', 'Invoices sent')}</small><b>{n.invoices || 0}</b></div>
          <div className="ig-stat"><small>{t('integ.books.n_payments', 'Payments sent')}</small><b>{n.payments || 0}</b></div>
          <div className="ig-stat"><small>{t('integ.books.n_credits', 'Credit notes sent')}</small><b>{n.credits || 0}</b></div>
          {b.cod_on && (b.cash_started_at
            ? <div className="ig-stat"><small>{t('integ.books.n_cash', 'Cash journals sent')}</small><b>{(n.cash || 0) + (n.payouts || 0) + (n.cod || 0)}</b></div>
            : <div className="ig-stat"><small>{t('integ.books.n_cod', 'COD and payouts sent')}</small><b>{(n.cod || 0) + (n.payouts || 0)}</b></div>)}
          <div className="ig-stat"><small>{t('integ.books.n_failed', 'Did not go')}</small><b className={n.failed ? 'bad' : 'ok'}>{n.failed ? n.failed : t('integ.page.none', 'None')}</b></div>
        </div>

        {n.waiting_lines > 0 && (
          <p className="ig-note ig-books-waiting"><Clock width={15} height={15} aria-hidden="true" />
            {t(quick ? 'integ.acc.waiting_lines' : 'integ.books.waiting_lines', { app, n: n.waiting_lines, defaultValue: quick
              ? 'Order invoices waiting for their weekly or monthly invoice: {{n}}. They go to {{app}} inside that invoice when it is issued. To send them now, issue the shipper\'s invoice from Invoices.'
              : 'Order invoices waiting for their weekly or monthly invoice: {{n}}. They go to Zoho Books inside that invoice when it is issued. To send them now, issue the merchant\'s invoice from Invoices.' })}</p>
        )}
        <div className="ig-tabs" role="tablist">
          {[['activity', t('integ.page.tab_activity', 'Activity')], ['settings', t('integ.page.tab_settings', 'Settings')]].map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`ig-tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>

        {tab === 'activity' && (
          <div className="ig-cols">
            <section className="ig-panel">
              <div className="ig-panel-head">
                <h2>{t('integ.page.tab_activity', 'Activity')}</h2><span>{t('integ.page.last_day', 'Last 24 hours, newest first')}</span>
                <div className="ig-chips">
                  <button type="button" aria-pressed={!problemsOnly} className={!problemsOnly ? 'on' : ''} onClick={() => setProblemsOnly(false)}>{t('integ.page.all_events', 'All events')}</button>
                  <button type="button" aria-pressed={problemsOnly} className={problemsOnly ? 'on' : ''} onClick={() => setProblemsOnly(true)}>{t('integ.page.problems_only', 'Problems')}</button>
                </div>
              </div>
              {events === null ? <p className="ig-empty">{t('common.loading', 'Loading…')}</p>
                : !events.length ? <p className="ig-empty">{t('integ.books.no_events', 'Nothing yet. Invoices you issue show here within 2 minutes.')}</p>
                  : days.map((day) => (
                    <div key={day.label}>
                      <div className="ig-day">{day.label}</div>
                      {day.items.map((e) => {
                        const w = eventText(t, e, integ.provider);
                        const Icon = TONE_ICON[w.tone] || EditPencil;
                        return (
                          <div key={e.id} className={`ig-ev tone-${w.tone}`}>
                            <time dateTime={e.at?.toISOString()}>{fmtTime(e.at)}</time>
                            <span className="ig-ev-icon" aria-hidden="true"><Icon width={15} height={15} /></span>
                            <p dir="auto">{w.text}</p>
                            {e.can_retry && <button type="button" className="ig-btn small" disabled={!!busy}
                              onClick={() => act(`retry${e.id}`, () => api.post(`/store-integrations/${integ.id}/events/${e.id}/retry`), t('integ.books.retried', 'It goes again in a moment'))
                                .then((r) => { if (r) setTimeout(() => { reload(); loadEvents(); }, 2500); })}>{t('integ.page.retry', 'Retry')}</button>}
                          </div>
                        );
                      })}
                    </div>
                  ))}
              {moreEvents && <div className="ig-more"><button type="button" className="ig-btn quiet" onClick={() => loadEvents(events[events.length - 1]?.id)}>{t('integ.page.older', 'Show older activity')}</button></div>}
            </section>
            <aside className="ig-side">
              <div className="ig-panel">
                <h3>{t('integ.page.in_short', 'Settings in short')}</h3>
                <div className="ig-kv"><small>{quick ? t('integ.qb.company', 'Company') : t('integ.books.org', 'Organization')}</small><b dir="auto">{b.org_name ? `${b.org_name}${b.currency ? ` (${b.currency})` : ''}` : '…'}</b></div>
                <div className="ig-kv"><small>{t('integ.books.tax_std', 'VAT on delivery fees')}</small><b dir="auto">{b.us && b.tax_std === 'TAX' ? t('integ.qb.tax_tax', 'Taxable (QuickBooks works out the sales tax)')
                  : b.us ? t('integ.qb.tax_non', 'Not taxable') : b.tax_std_name || t('integ.books.no_tax', 'No tax')}</b></div>
                {quick && <div className="ig-kv"><small>{t('integ.qb.income', 'Income account for delivery fees')}</small><b dir="auto">{b.income_name || '…'}</b></div>}
                <div className="ig-kv"><small>{t('integ.books.deposit', 'Payments go into')}</small><b dir="auto">{b.deposit_name || '…'}</b></div>
                <div className="ig-kv"><small>{t('integ.books.since', 'Send invoices issued from')}</small><b>{fmtDate(b.since)}</b></div>
                {b.invoice_mode === 'order' && <div className="ig-kv"><small>{quick ? t('integ.acc.invoice_mode', { app, defaultValue: 'Invoices in {{app}}' }) : t('integ.books.invoice_mode', 'Invoices in Zoho Books')}</small><b>{t('integ.books.mode_order', 'Each order\'s invoice, as it is made')}</b></div>}
                {b.cod_on && <div className="ig-kv"><small>{t('integ.books.cod_payable', 'COD owed to merchants (liability)')}</small><b dir="auto">{b.cod_payable_name || '…'}</b></div>}
                {b.cod_on && (b.cash_started_at
                  ? <div className="ig-kv"><small>{t('integ.books.cash_accounts', 'Driver and hub accounts')}</small><b>{t('integ.books.cash_accounts_n', { drivers: b.driver_accounts || 0, hubs: b.hub_accounts || 0, defaultValue: 'Drivers {{drivers}}, hubs {{hubs}}' })}</b></div>
                  : <div className="ig-kv"><small>{t('integ.books.cod_cash', 'COD cash handed in goes to')}</small><b dir="auto">{b.cod_cash_name || '…'}</b></div>)}
                <button type="button" className="ig-btn" style={{ width: '100%' }} onClick={() => setTab('settings')}>{t('integ.page.change_settings', 'Change settings')}</button>
              </div>
              <div className="ig-panel">
                <h3>{quick ? t('integ.acc.what_title', { app, defaultValue: 'What goes to {{app}}' }) : t('integ.books.what_title', 'What goes to Zoho Books')}</h3>
                <ul className="ig-books-list">
                  <li><CheckCircle width={15} height={15} aria-hidden="true" />{t('integ.books.what_invoices', 'Invoices, with the same numbers, one line per order')}</li>
                  <li><CheckCircle width={15} height={15} aria-hidden="true" />{t('integ.books.what_payments', 'Payments you record, and fees taken from COD')}</li>
                  <li><CheckCircle width={15} height={15} aria-hidden="true" />{t('integ.books.what_credits', 'Credit notes, changes and voids')}</li>
                  {b.cod_on && b.cash_started_at
                    ? <li><CheckCircle width={15} height={15} aria-hidden="true" />{t('integ.books.what_cash', 'Every driver\'s and hub\'s cash, driver expenses, closings and pay, merchant payouts')}</li>
                    : b.cod_on
                      ? <li><CheckCircle width={15} height={15} aria-hidden="true" />{t('integ.books.what_cod', 'COD handed in and merchant payouts, as journals')}</li>
                      : <li className="next"><Clock width={15} height={15} aria-hidden="true" />{t('integ.books.what_cod_off', 'COD and merchant payouts: turn them on in Settings')}</li>}
                  {b.cod_on && !b.cash_started_at && <li className="next"><Clock width={15} height={15} aria-hidden="true" />{t('integ.books.what_cash_next', 'An account for every driver and hub: save the settings to start it')}</li>}
                </ul>
              </div>
            </aside>
          </div>
        )}
        {tab === 'settings' && <BooksSetup key={integ.id} integ={integ} first={false} onSaved={onSaved} />}
      </>}

      {reconnect && <BooksConnectDialog provider={integ.provider} onClose={() => setReconnect(false)} />}
      {confirmDialog}
      <Toast toasts={toasts} />
    </div>
  );
}
