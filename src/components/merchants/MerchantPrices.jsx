/**
 * The merchant profile's Prices tab (release 1.8c-a, Figma Merchants M3 219:500, decision D29): their price list
 * against your standard per area with the difference and their orders, their own failed delivery charge and return
 * trip fee, the extras that come with their price, and (Cashflow roles) whether they are profitable this month.
 * Admins change the fees per area (the existing dialog, onFees), their charges, or copy another merchant's prices.
 * Price change notices (release 1.8c-b, D29): a draft with the start day (14 days ahead at least) and the new fees, the
 * text reviewed and sent (email from the server, WhatsApp opened here on the team's phone), cancel before the start day.
 * Data: GET /clients/:id/prices; PUT /clients/:id/charges; POST /clients/:id/prices/copy; /clients/:id/price-notices.
 * Zone filter (Nov 23 2026, owner: "Filter by zone"): a search over the area name, region and city (lib/zoneSearch, the
 * same search as the Delivery fees dialog) and "Only the changes" (the rows counted in "with N changes").
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, Xmark, Check } from 'iconoir-react';
import api from '../../lib/api';
import { zoneWords, zoneMatcher, regionUnder, isolate, useZonePlaces } from '../../lib/zoneSearch';
import ClientSearchSelect from '../ClientSearchSelect';
import { AuthContext } from '../../context/AuthContext';
import { shareViaWhatsApp } from '../../lib/whatsapp';

const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;
// An amount inside a sentence stays left to right in Arabic (left to right isolate): "AED 30", never "30 AED"
const ltr = (s) => `${String.fromCharCode(0x2066)}${s ?? ''}${String.fromCharCode(0x2069)}`;

export default function MerchantPrices({ id, reloadKey = 0, onFees, onToast }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [copying, setCopying] = useState(false);
  const [noticeEdit, setNoticeEdit] = useState(null); // {} new, or a draft to change
  const [reviewing, setReviewing] = useState(null);   // the draft to review and send
  const [discounting, setDiscounting] = useState(false); // their standing discount
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    setErr('');
    const r = await api.get(`/clients/${id}/prices`).catch(() => null);
    if (!r?.success) { setErr(r?.message || t('merchantPrices.err_load', 'Couldn’t load the prices. Try again.')); return; }
    setD(r.data);
  }, [id, t]);
  useEffect(() => { load(); }, [load, reloadKey, tick]);
  const places = useZonePlaces();                 // zone id → { emirate, city } (the prices have names only)
  const [search, setSearch] = useState('');
  const [onlyChanges, setOnlyChanges] = useState(false);
  const searchRef = useRef(null);
  const keys = useMemo(() => new Map((d?.rows || []).map(r => [r.zone_id, zoneWords(r.zone, places[r.zone_id])])), [d, places]);

  if (err) return <div className="mpf-error" role="alert">{err} <button type="button" className="mpf-btn" onClick={load}>{t('common.retry', 'Try again')}</button></div>;
  if (!d) return <div className="mpf-loading">{t('common.loading', 'Loading…')}</div>;

  const cur = d.currency || '';
  const money = (v) => `${cur} ${amt(v)}`.trim();
  const name = iso(d.merchant.name);
  const since = d.since ? new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d.since)) : '';
  const c = d.charges;
  const x = d.extras;
  const p = d.profit;
  const month = p ? new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' }).format(new Date(`${p.month}-15T00:00:00Z`)) : '';
  // The areas the search and "Only the changes" leave (a change: their own price differs from the standard, as the server counts)
  const isChange = (r) => !!r.own && (r.added || (r.difference != null && Math.abs(r.difference) > 0.004));
  const changeCount = d.rows.filter(isChange).length;
  const match = zoneMatcher(search);
  const rows = d.rows.filter(r => (!onlyChanges || isChange(r)) && (!match || match(keys.get(r.zone_id) || [])));
  const filtering = !!match || onlyChanges;
  const clearFilter = () => { setSearch(''); setOnlyChanges(false); searchRef.current?.focus(); };

  return (
    <div className="mpr">
      <div className="mpr-head">
        <div>
          <h2>{d.since
            ? t('merchantPrices.title_own', { name, date: since, defaultValue: '{{name}}’s price list · since {{date}}' })
            : t('merchantPrices.title_std', { name, defaultValue: '{{name}} pays your standard prices' })}</h2>
          <p className="mpf-muted">{d.changes > 0
            ? t('merchantPrices.sub_changes', { count: d.changes, defaultValue: 'Your standard prices with {{count}} changes.' })
            : t('merchantPrices.sub_none', 'No prices of their own yet.')}</p>
        </div>
        {d.can_edit && (
          <div className="mpr-actions">
            <button type="button" className="mpf-link mpr-copy" onClick={() => setCopying(true)}>{t('merchantPrices.copy', 'Copy from another merchant')}</button>
            <button type="button" className="mpf-btn" onClick={() => onFees?.()}>{t('merchantProfile.edit_fees', 'Delivery fees per area')}</button>
            <button type="button" className="mpf-btn mpr-discount-btn" onClick={() => setDiscounting(true)}>
              {d.discount ? t('merchantDiscount.change', 'Change the discount') : t('merchantDiscount.give', 'Give a discount')}
            </button>
            <button type="button" className="mpf-btn" onClick={() => setNoticeEdit({})}>{t('merchantPrices.notice_new', 'Send a price change notice')}</button>
          </div>
        )}
      </div>

      <div className="mpf-grid">
        <section className="mpf-card mpr-table-card">
          {d.rows.length > 0 && (
            <div className="mpr-filter" role="search">
              <div className="mpr-search">
                <Search width={16} height={16} aria-hidden="true" />
                <input ref={searchRef} type="text" className="mpr-search-input" value={search} onChange={e => setSearch(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Escape' && search) { e.preventDefault(); e.stopPropagation(); setSearch(''); } }}
                  placeholder={t('clients.fees.search_placeholder', 'Search zone or area')}
                  aria-label={t('clients.fees.search_label', 'Search zones')} aria-controls="merchant-prices-table"
                  enterKeyHint="search" autoComplete="off" spellCheck={false} />
                {search && (
                  <button type="button" className="mpr-search-clear" onClick={() => { setSearch(''); searchRef.current?.focus(); }}
                    title={t('clients.fees.clear_search', 'Clear search')} aria-label={t('clients.fees.clear_search', 'Clear search')}>
                    <Xmark width={15} height={15} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                )}
              </div>
              <button type="button" className={`mpr-chip${onlyChanges ? ' on' : ''}`} aria-pressed={onlyChanges}
                disabled={!onlyChanges && changeCount === 0} onClick={() => setOnlyChanges(v => !v)}>
                {onlyChanges && <Check width={14} height={14} strokeWidth={2.4} aria-hidden="true" />}
                <span>{t('merchantPrices.only_changes', 'Only the changes')}</span>
                <span className="mpr-chip-n">{changeCount}</span>
              </button>
              <span className="mpr-filter-count" aria-live="polite">
                {filtering ? t('merchantPrices.showing', '{{shown}} of {{total}} areas', { shown: rows.length, total: d.rows.length }) : ''}
              </span>
            </div>
          )}
          {filtering && rows.length === 0 ? (
            <div className="mpr-nomatch">
              <p>{search.trim()
                ? t('merchantPrices.no_match', 'No area matches “{{q}}”.', { q: isolate(search.trim()) })
                : t('merchantPrices.no_changes', 'No changes: they pay your standard prices.')}</p>
              <button type="button" className="mpf-btn mpr-small" onClick={clearFilter}>{t('merchantPrices.show_all', 'Show all areas')}</button>
            </div>
          ) : (
          <div className="mpf-scroll">
            <table id="merchant-prices-table" className="mpf-table mpr-table">
              <thead><tr>
                <th>{t('merchantPrices.c_area', 'Area')}</th>
                <th>{t('merchantPrices.c_standard', 'Your standard')}</th>
                <th>{t('merchantPrices.c_pays', { name, defaultValue: '{{name}} pays' })}</th>
                <th>{t('merchantPrices.c_diff', 'Difference')}</th>
                <th>{t('merchantPrices.c_orders', 'Orders 30 days')}</th>
              </tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.zone_id}>
                    <td>{iso(r.zone)}
                      {regionUnder(r.zone, places[r.zone_id], lang) && <span className="mpf-cell-sub">{regionUnder(r.zone, places[r.zone_id], lang)}</span>}</td>
                    <td>{r.standard == null ? <span className="mpf-muted">{t('merchantPrices.not_covered', 'Not covered')}</span> : <bdi dir="ltr">{money(r.standard)}</bdi>}</td>
                    <td><b><bdi dir="ltr">{r.pays == null ? '—' : money(r.pays)}</bdi></b>
                      {r.added && <span className="mpf-cell-sub">{t('merchantPrices.only_for', { name, defaultValue: 'Only for {{name}}' })}</span>}
                      {r.own === 'all' && !r.added && <span className="mpf-cell-sub">{t('merchantPrices.every_area', 'Their fee for every area')}</span>}</td>
                    <td>{r.added ? <span className="mpr-added">{t('merchantPrices.added', 'Added')}</span>
                      : r.difference == null || Math.abs(r.difference) < 0.005 ? <span className="mpf-muted">{t('merchantPrices.same', 'Same')}</span>
                        : <span className={r.difference < 0 ? 'mpr-less' : 'mpr-more'}><bdi dir="ltr">{r.difference > 0 ? '+' : '−'} {amt(Math.abs(r.difference))}</bdi></span>}</td>
                    <td>{r.orders_30d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
          {d.rows.length === 0 && <p className="mpf-empty">{t('merchantPrices.no_areas', 'You have no delivery areas yet.')}</p>}
          {d.orders_outside_30d > 0 && <p className="mpf-muted mpr-foot">{t('merchantPrices.outside', { count: d.orders_outside_30d, defaultValue: '{{count}} orders in 30 days were outside your areas.' })}</p>}
        </section>

        <aside className="mpf-side">
          <DiscountCard d={d} name={name} money={money} lang={lang}
            onOpen={() => setDiscounting(true)}
            onOff={async () => {
              const r = await api.put(`/clients/${id}/discount`, { type: 'none' }).catch(() => null);
              if (!r?.success) { onToast?.(r?.message || t('merchantPrices.err_save', 'Couldn’t save. Try again.')); return; }
              setTick(x => x + 1); onToast?.(t('merchantDiscount.removed', 'Discount taken off'));
            }} />

          <section className="mpf-card">
            <div className="mpf-card-head">
              <h2>{t('merchantPrices.extras_title', { name, defaultValue: 'Extras for {{name}}' })}</h2>
              {d.can_edit && <button type="button" className="mpf-btn mpr-small" onClick={() => setEditing(true)}>{t('merchantPrices.change', 'Change')}</button>}
            </div>
            <dl className="mpf-dl">
              <dt>{t('merchantPrices.x_failed', 'Failed delivery')}</dt>
              <dd>{(c.failed_pct ?? c.company_failed_pct) > 0
                ? t('merchantPrices.x_failed_val', { pct: ltr(amt(c.failed_pct ?? c.company_failed_pct)), defaultValue: '{{pct}}% of the fee' })
                : t('merchantPrices.x_failed_none', 'No charge')}
                {c.failed_pct == null && <span className="mpf-cell-sub">{t('merchantPrices.x_company', 'your standard')}</span>}</dd>
              <dt>{t('merchantPrices.x_return', 'Return trip to them')}</dt>
              <dd>{c.return_fee != null ? <bdi dir="ltr">{money(c.return_fee)}</bdi> : t('merchantPrices.x_return_rules', 'Priced by your rules')}</dd>
              {x && x.cod_fee_pct > 0 && <><dt>{t('merchantPrices.x_cod', 'Cash on delivery fee')}</dt><dd>{t('merchantPrices.x_cod_val', { pct: ltr(amt(x.cod_fee_pct)), defaultValue: '{{pct}}% of the cash' })}</dd></>}
              {x && x.express > 0 && <><dt>{t('merchantPrices.x_express', 'Express')}</dt><dd><bdi dir="ltr">+ {money(x.express)}</bdi></dd></>}
              {x && x.per_kg > 0 && <><dt>{t('merchantPrices.x_kg', 'Per kg')}</dt><dd><bdi dir="ltr">+ {money(x.per_kg)}</bdi></dd></>}
              {x && x.per_km > 0 && <><dt>{t('merchantPrices.x_km', 'Per km')}</dt><dd><bdi dir="ltr">+ {money(x.per_km)}</bdi></dd></>}
            </dl>
            {x?.from === 'standard' && (x.cod_fee_pct > 0 || x.express > 0 || x.per_kg > 0 || x.per_km > 0) && <p className="mpf-muted mpr-note">{t('merchantPrices.x_from_std', 'Cash, express and weight extras come from your standard prices.')}</p>}
          </section>

          {p && (
            <section className="mpf-card">
              <h2>{t('merchantPrices.profit_title', { name, month, defaultValue: 'Is {{name}} profitable? · {{month}}' })}</h2>
              {p.earned <= 0 && p.driver_pay <= 0 ? <p className="mpf-empty">{t('merchantPrices.p_none', 'No delivered orders this month yet.')}</p> : (<>
                <dl className="mpf-dl">
                  <dt>{t('merchantPrices.p_earned', 'Fees you earned')}</dt><dd><bdi dir="ltr">{money(p.earned)}</bdi></dd>
                  <dt>{t('merchantPrices.p_pay', 'Driver pay for their orders')}</dt><dd>{t('merchantPrices.p_about', { amount: ltr(money(p.driver_pay)), defaultValue: 'about {{amount}}' })}</dd>
                  <dt>{t('merchantPrices.p_kept', 'Kept')}</dt>
                  <dd className={p.kept < 0 ? 'is-bad' : 'is-ok'}><bdi dir="ltr">{money(p.kept)}{p.kept_pct != null ? ` · ${amt(p.kept_pct)}%` : ''}</bdi></dd>
                </dl>
                {p.losing && <p className="mpr-warn">{t('merchantPrices.p_losing', { area: iso(p.losing.zone || t('merchantProfile.no_area', 'No area given')), pay: ltr(money(p.losing.pay_per_order)), fee: ltr(money(p.losing.fee_per_order)),
                  defaultValue: '{{area}} orders cost you more than they bring: about {{pay}} driver pay for a {{fee}} fee. Check that price.' })}</p>}
              </>)}
            </section>
          )}

          {d.notices?.filter(n => n.status !== 'cancelled' || d.can_edit).slice(0, 4).map(n => (
            <NoticeCard key={n.id} n={n} d={d} money={money} lang={lang} canEdit={d.can_edit}
              onReview={() => setReviewing(n)} onEdit={() => setNoticeEdit(n)}
              onCancel={async () => {
                const r = await api.post(`/clients/${id}/price-notices/${n.id}/cancel`, {}).catch(() => null);
                if (!r?.success) { onToast?.(r?.message || t('merchantPrices.err_save', 'Couldn’t save. Try again.')); return; }
                setTick(x => x + 1); onToast?.(t('merchantPrices.notice_cancelled', 'Notice cancelled'));
              }} />
          ))}
        </aside>
      </div>

      {editing && <ChargesDialog id={id} name={name} charges={c} currency={cur} onClose={() => setEditing(false)}
        onSaved={() => { setEditing(false); setTick(n => n + 1); onToast?.(t('merchantPrices.saved', 'Saved')); }} />}
      {noticeEdit && <NoticeDialog id={id} d={d} draft={noticeEdit.id ? noticeEdit : null} money={money} onClose={() => setNoticeEdit(null)}
        onSaved={(n, review) => { setNoticeEdit(null); setTick(x => x + 1); if (review) setReviewing(n); else onToast?.(t('merchantPrices.notice_saved', 'Draft saved')); }} />}
      {reviewing && <ReviewDialog id={id} d={d} n={reviewing} money={money} lang={lang} onClose={() => setReviewing(null)}
        onSent={(msg) => { setReviewing(null); setTick(x => x + 1); onToast?.(msg); }} />}
      {copying && <CopyDialog id={id} name={name} onClose={() => setCopying(false)}
        onCopied={(from) => { setCopying(false); setTick(n => n + 1); onToast?.(t('merchantPrices.copied', { name: iso(from), defaultValue: 'Prices copied from {{name}}' })); }} />}
      {discounting && <DiscountDialog id={id} d={d} name={name} cur={cur} money={money} onClose={() => setDiscounting(false)}
        onSaved={(msg) => { setDiscounting(false); setTick(n => n + 1); onToast?.(msg); }} />}
    </div>
  );
}

function Modal({ title, onClose, children }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="mpr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mpr-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

function ChargesDialog({ id, name, charges, currency, onClose, onSaved }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(charges.failed_pct == null ? '' : String(charges.failed_pct));
  const [ret, setRet] = useState(charges.return_fee == null ? '' : String(charges.return_fee));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true); setErr('');
    const r = await api.put(`/clients/${id}/charges`, { failed_pct: failed.trim(), return_fee: ret.trim() }).catch(() => null);
    setBusy(false);
    if (!r?.success) { setErr(r?.message || t('merchantPrices.err_save', 'Couldn’t save. Try again.')); return; }
    onSaved();
  };
  return (
    <Modal title={t('merchantPrices.charges_title', { name, defaultValue: '{{name}}’s own charges' })} onClose={onClose}>
      <label className="mpr-field">
        <span>{t('merchantPrices.f_failed', 'Failed delivery charge (% of the fee)')}</span>
        <input className="mpr-input" inputMode="decimal" dir="ltr" value={failed} onChange={e => setFailed(e.target.value.replace(/[^\d.]/g, ''))}
          placeholder={charges.company_failed_pct > 0 ? String(charges.company_failed_pct) : '0'} />
      </label>
      <label className="mpr-field">
        <span>{t('merchantPrices.f_return', { currency, defaultValue: 'Return trip fee ({{currency}})' })}</span>
        <input className="mpr-input" inputMode="decimal" dir="ltr" value={ret} onChange={e => setRet(e.target.value.replace(/[^\d.]/g, ''))} />
      </label>
      <p className="mpf-muted">{t('merchantPrices.f_hint', 'Leave blank to use your company’s.')}</p>
      {err && <div className="mpf-error" role="alert">{err}</div>}
      <div className="mpr-btns">
        <button type="button" className="mpf-btn" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
        <button type="button" className="mpf-btn primary" disabled={busy} onClick={save}>{busy ? t('common.saving', 'Saving…') : t('common.save', 'Save')}</button>
      </div>
    </Modal>
  );
}

function CopyDialog({ id, name, onClose, onCopied }) {
  const { t } = useTranslation();
  const [from, setFrom] = useState('');
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    if (!from) return;
    setBusy(true); setErr('');
    const r = await api.post(`/clients/${id}/prices/copy`, { from_id: Number(from) }).catch(() => null);
    setBusy(false);
    if (!r?.success) { setErr(r?.message || t('merchantPrices.err_save', 'Couldn’t save. Try again.')); return; }
    onCopied(r.data?.copied_from || picked?.company_name || picked?.full_name || '');
  };
  return (
    <Modal title={t('merchantPrices.copy_title', 'Copy prices from another merchant')} onClose={onClose}>
      <p className="mpf-muted">{t('merchantPrices.copy_body', { name, defaultValue: '{{name}}’s own prices become the same as the merchant you pick. Their charges stay as they are.' })}</p>
      <div className="mpr-field">
        <span>{t('merchantPrices.copy_pick', 'Merchant to copy from')}</span>
        <ClientSearchSelect value={from} selected={picked} onChange={(v, c) => { setFrom(v && String(v) !== String(id) ? v : ''); setPicked(c || null); }} />
      </div>
      {err && <div className="mpf-error" role="alert">{err}</div>}
      <div className="mpr-btns">
        <button type="button" className="mpf-btn" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
        <button type="button" className="mpf-btn primary" disabled={busy || !from} onClick={go}>{busy ? t('common.saving', 'Saving…') : t('merchantPrices.copy_go', 'Copy prices')}</button>
      </div>
    </Modal>
  );
}

/* ── Their standing discount ──────────────────────────────────────────────────────
 * A share of the delivery fee, or a fixed amount off it, on every order they send. It is a line of
 * its own, not a lower price: the order keeps its full fee and their invoice prints what they saved,
 * so taking the discount off snaps the prices back. Data: PUT /clients/:id/discount.
 */

// The fee a preview is worked out on: their every area fee, else the area they send the most to
const sampleFee = (d) => {
  if (d.all_zones != null) return d.all_zones;
  const rows = (d.rows || []).filter(r => r.pays != null);
  if (!rows.length) return null;
  return rows.slice().sort((a, b) => (b.orders_30d || 0) - (a.orders_30d || 0))[0].pays;
};
const offFor = (type, value, fee) => {
  const n = parseFloat(value) || 0;
  if (fee == null || !(n > 0)) return null;
  return Math.max(0, Math.min(type === 'percent' ? Math.round(fee * n) / 100 : Math.round(n * 100) / 100, fee));
};

function DiscountCard({ d, name, money, lang, onOpen, onOff }) {
  const { t } = useTranslation();
  const dis = d.discount;
  const fee = sampleFee(d);
  const off = dis ? offFor(dis.type, dis.value, fee) : null;
  const headline = dis && (dis.type === 'percent'
    ? t('merchantDiscount.off_pct', { pct: ltr(amt(dis.value)), defaultValue: '{{pct}}% off every delivery' })
    : t('merchantDiscount.off_amt', { amount: ltr(money(dis.value)), defaultValue: '{{amount}} off every delivery' }));

  return (
    <section className={`mpf-card mpr-discount${dis ? (dis.active ? ' is-on' : ' is-over') : ''}`}>
      <div className="mpf-card-head">
        <h2>{t('merchantDiscount.title', 'Discount')}</h2>
        {d.can_edit && (
          <button type="button" className="mpf-btn mpr-small" onClick={onOpen}>
            {dis ? t('merchantPrices.change', 'Change') : t('merchantDiscount.give_short', 'Give one')}
          </button>
        )}
      </div>

      {!dis ? (
        <p className="mpf-empty mpr-discount-none">{t('merchantDiscount.none', { name, defaultValue: '{{name}} pays the full delivery fee. A discount comes off every order they send and shows on their invoice.' })}</p>
      ) : (<>
        <p className="mpr-discount-big"><bdi dir="ltr">{headline}</bdi></p>
        {off != null && fee > 0 && (
          <p className="mpr-discount-sample">{t('merchantDiscount.sample', { was: ltr(money(fee)), now: ltr(money(Math.round((fee - off) * 100) / 100)),
            defaultValue: 'A delivery at {{was}} becomes {{now}}.' })}</p>
        )}
        <dl className="mpf-dl">
          <dt>{t('merchantDiscount.ends', 'Ends')}</dt>
          <dd>{!dis.until ? t('merchantDiscount.no_end', 'No end day')
            : dis.active ? <>{dayLabel(dis.until, lang)}{dis.days_left != null && dis.days_left <= 14 && (
              <span className="mpf-cell-sub">{dis.days_left === 0 ? t('merchantDiscount.last_day', 'today is the last day')
                : dis.days_left === 1 ? t('merchantDiscount.one_day', '1 day left')
                  : t('merchantDiscount.days_left', { days: dis.days_left, defaultValue: '{{days}} days left' })}</span>)}</>
              : <span className="mpr-discount-over">{t('merchantDiscount.ended', { date: dayLabel(dis.until, lang), defaultValue: 'Ended {{date}}' })}</span>}</dd>
          {dis.note && (<><dt>{t('merchantDiscount.why', 'Why')}</dt><dd>{iso(dis.note)}</dd></>)}
        </dl>
        {!dis.active && <p className="mpr-warn">{t('merchantDiscount.over_note', 'They pay the full price again. Change the end day to start it once more.')}</p>}
        {d.can_edit && (
          <div className="mpr-btns mpr-btns-start">
            <button type="button" className="mpf-link is-bad mpr-discount-off" onClick={onOff}>{t('merchantDiscount.take_off', 'Take it off')}</button>
          </div>
        )}
      </>)}
    </section>
  );
}

function DiscountDialog({ id, d, name, cur, money, onClose, onSaved }) {
  const { t } = useTranslation();
  const dis = d.discount;
  const [type, setType] = useState(dis?.type || 'percent');
  const [value, setValue] = useState(dis ? String(dis.value) : '');
  const [ends, setEnds] = useState(!!dis?.until);
  const [until, setUntil] = useState(dis?.until || '');
  const [note, setNote] = useState(dis?.note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const today = d.notice_rule?.today || '';
  const n = parseFloat(value) || 0;
  const fee = sampleFee(d);
  const off = offFor(type, value, fee);
  const tooBig = type === 'percent' && n > 100;
  const ready = n > 0 && !tooBig && (!ends || !!until);

  const send = async (body, msg) => {
    setBusy(true); setErr('');
    const r = await api.put(`/clients/${id}/discount`, body).catch(() => null);
    setBusy(false);
    if (!r?.success) { setErr(r?.message || t('merchantPrices.err_save', 'Couldn’t save. Try again.')); return; }
    onSaved(msg);
  };

  return (
    <Modal title={dis ? t('merchantDiscount.title_change', { name, defaultValue: '{{name}}’s discount' })
      : t('merchantDiscount.title_new', { name, defaultValue: 'Give {{name}} a discount' })} onClose={onClose}>
      <p className="mpf-muted">{t('merchantDiscount.intro', 'It comes off the delivery fee of every order they send, from now on. Their invoice shows what they saved. Extra charges and return trips keep their price.')}</p>

      <div className="mpr-field" role="radiogroup" aria-label={t('merchantDiscount.kind', 'How much')}>
        <span>{t('merchantDiscount.kind', 'How much')}</span>
        <div className="mpr-discount-kind">
          {[['percent', t('merchantDiscount.kind_pct', 'A share of the fee')], ['amount', t('merchantDiscount.kind_amt', { currency: cur, defaultValue: 'A fixed amount ({{currency}})' })]].map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={type === k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{label}</button>
          ))}
        </div>
      </div>

      <label className="mpr-field mpr-discount-value">
        <span>{type === 'percent' ? t('merchantDiscount.v_pct', 'Off every fee (%)') : t('merchantDiscount.v_amt', { currency: cur, defaultValue: 'Off every fee ({{currency}})' })}</span>
        <input className="mpr-input" inputMode="decimal" dir="ltr" autoFocus value={value}
          onChange={e => setValue(e.target.value.replace(/[^\d.]/g, ''))} placeholder={type === 'percent' ? '10' : '2'} />
      </label>
      {tooBig && <p className="mpr-warn">{t('merchantDiscount.max_pct', 'A discount goes up to 100% of the fee.')}</p>}

      {/* What it means in money, so nobody has to work it out */}
      {off != null && fee > 0 && (
        <p className="mpr-discount-preview">{t('merchantDiscount.preview', { was: ltr(money(fee)), now: ltr(money(Math.round((fee - off) * 100) / 100)), off: ltr(money(off)),
          defaultValue: 'A delivery at {{was}} becomes {{now}}. They save {{off}} on it.' })}</p>
      )}

      <label className="mpr-check"><input type="checkbox" checked={ends} onChange={e => { setEnds(e.target.checked); if (!e.target.checked) setUntil(''); }} />
        {t('merchantDiscount.has_end', 'Give it an end day')}</label>
      {ends && (
        <label className="mpr-field">
          <span>{t('merchantDiscount.end_day', 'Last day it counts')}</span>
          <input className="mpr-input" type="date" dir="ltr" min={today} value={until} onChange={e => setUntil(e.target.value)} />
        </label>
      )}

      <label className="mpr-field">
        <span>{t('merchantDiscount.note', 'Why (your team only)')}</span>
        <input className="mpr-input" value={note} maxLength={255} onChange={e => setNote(e.target.value)}
          placeholder={t('merchantDiscount.note_hint', 'Winter offer, their first month…')} />
      </label>

      {err && <div className="mpf-error" role="alert">{err}</div>}
      <div className="mpr-btns">
        {dis && <button type="button" className="mpf-link is-bad mpr-discount-off" disabled={busy}
          onClick={() => send({ type: 'none' }, t('merchantDiscount.removed', 'Discount taken off'))}>{t('merchantDiscount.take_off', 'Take it off')}</button>}
        <button type="button" className="mpf-btn" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
        <button type="button" className="mpf-btn primary" disabled={busy || !ready}
          onClick={() => send({ type, value: value.trim(), until: ends ? until : '', note: note.trim() }, t('merchantDiscount.saved', 'Discount saved'))}>
          {busy ? t('common.saving', 'Saving…') : t('common.save', 'Save')}</button>
      </div>
    </Modal>
  );
}

/* ── Price change notices (release 1.8c-b) ───────────────────────────────────────── */
const dayLabel = (key, lang, opts = { day: 'numeric', month: 'long', year: 'numeric' }) => {
  if (!key) return '';
  const [y, m, dd] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(lang, { ...opts, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, dd)));
};
const areaName = (c, t) => (c.zone_id == null ? t('merchantPrices.every_area_short', 'Every area') : c.zone);

function NoticeCard({ n, d, money, lang, canEdit, onReview, onEdit, onCancel }) {
  const { t } = useTranslation();
  const title = {
    draft: t('merchantPrices.notice_draft', 'Price change notice (draft)'),
    sent: t('merchantPrices.notice_sent', 'Price change notice (sent)'),
    applied: t('merchantPrices.notice_applied', 'New prices started'),
    cancelled: t('merchantPrices.notice_cancelled_title', 'Notice cancelled'),
  }[n.status];
  const date = dayLabel(n.starts_on, lang);
  const email = n.email_status === 'sent' ? t('merchantPrices.email_sent', { email: n.email_to, defaultValue: 'Email sent to {{email}}' })
    : n.email_status === 'failed' ? t('merchantPrices.email_failed', 'The email didn’t go out')
      : n.email_status === 'none' ? t('merchantPrices.email_none', 'No email on file') : '';
  return (
    <section className={`mpf-card mpr-notice is-${n.status}`}>
      <h3>{title}</h3>
      <ul className="mpr-notice-lines">
        {n.changes.map((c, i) => (
          <li key={i}>{t('merchantPrices.notice_line', { date, area: iso(areaName(c, t)), to: ltr(c.to == null ? money(c.standard ?? 0) : money(c.to)), defaultValue: 'From {{date}}, {{area}} becomes {{to}}' })}
            {c.from != null && <span className="mpf-cell-sub">{t('merchantPrices.notice_now', { amount: ltr(money(c.from)), defaultValue: 'now {{amount}}' })}</span>}</li>
        ))}
      </ul>
      {n.status === 'sent' && <p className="mpf-muted">{t('merchantPrices.notice_sent_on', { date: dayLabel(String(n.sent_at || '').slice(0, 10), lang), defaultValue: 'Sent {{date}}' })}{email ? ` · ${email}` : ''}</p>}
      {n.status === 'applied' && n.applied_at && <p className="mpf-muted">{t('merchantPrices.notice_applied_on', { date: dayLabel(String(n.applied_at).slice(0, 10), lang), defaultValue: 'Started {{date}}' })}</p>}
      {n.apply_error && n.status === 'sent' && <p className="mpr-warn">{t('merchantPrices.notice_apply_error', 'The new prices couldn’t be set yet. We try again every hour.')}</p>}
      {canEdit && n.status === 'draft' && (
        <div className="mpr-btns mpr-btns-start">
          <button type="button" className="mpf-btn primary" onClick={onReview}>{t('merchantPrices.review_send', 'Review and send')}</button>
          <button type="button" className="mpf-btn" onClick={onEdit}>{t('merchantPrices.change', 'Change')}</button>
          <button type="button" className="mpf-link" onClick={onCancel}>{t('merchantPrices.notice_cancel', 'Cancel notice')}</button>
        </div>
      )}
      {canEdit && n.status === 'sent' && (
        <div className="mpr-btns mpr-btns-start">
          {d.merchant.phone && n.message_body && <button type="button" className="mpf-btn" onClick={() => shareViaWhatsApp(d.merchant.phone, n.message_body)}>{t('merchantPrices.whatsapp_again', 'Send on WhatsApp')}</button>}
          <button type="button" className="mpf-link" onClick={onCancel}>{t('merchantPrices.notice_cancel', 'Cancel notice')}</button>
        </div>
      )}
    </section>
  );
}

function NoticeDialog({ id, d, draft, money, onClose, onSaved }) {
  const { t } = useTranslation();
  const rule = d.notice_rule;
  const [day, setDay] = useState(draft?.starts_on || rule.earliest);
  const startFee = (zoneId) => {
    const c = draft?.changes?.find(x => (x.zone_id ?? null) === zoneId);
    return c && c.to != null ? String(c.to) : '';
  };
  const lines = [
    ...(d.all_zones != null ? [{ zone_id: null, zone: null, pays: d.all_zones }] : []),
    ...d.rows.map(r => ({ zone_id: r.zone_id, zone: r.zone, pays: r.pays })),
  ];
  const [fees, setFees] = useState(() => Object.fromEntries(lines.map(l => [String(l.zone_id), startFee(l.zone_id)])));
  const [note, setNote] = useState(draft?.note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async (review) => {
    setErr('');
    const changes = lines.filter(l => String(fees[String(l.zone_id)] || '').trim() !== '').map(l => ({ zone_id: l.zone_id, fee: fees[String(l.zone_id)].trim() }));
    if (!changes.length) { setErr(t('merchantPrices.notice_none', 'Type at least one new fee.')); return; }
    if (!day || day < rule.earliest) { setErr(t('merchantPrices.notice_too_soon', { days: rule.days, defaultValue: 'New prices can start {{days}} days from today at the earliest.' })); return; }
    setBusy(true);
    const body = { starts_on: day, changes, note: note.trim() };
    const r = draft ? await api.put(`/clients/${id}/price-notices/${draft.id}`, body).catch(() => null)
      : await api.post(`/clients/${id}/price-notices`, body).catch(() => null);
    setBusy(false);
    if (!r?.success) { setErr(r?.message || t('merchantPrices.err_save', 'Couldn’t save. Try again.')); return; }
    onSaved(r.data, review);
  };
  return (
    <Modal title={t('merchantPrices.notice_title', { name: iso(d.merchant.name), defaultValue: 'New prices for {{name}}' })} onClose={onClose}>
      <p className="mpf-muted">{t('merchantPrices.notice_intro', { days: rule.days, defaultValue: 'They hear about it at least {{days}} days before. Type the new fee only where it changes.' })}</p>
      <label className="mpr-field">
        <span>{t('merchantPrices.notice_starts', 'New prices start on')}</span>
        <input className="mpr-input" type="date" dir="ltr" min={rule.earliest} value={day} onChange={e => setDay(e.target.value)} />
      </label>
      <div className="mpr-notice-grid" role="group" aria-label={t('merchantPrices.c_area', 'Area')}>
        {lines.map(l => (
          <label key={String(l.zone_id)} className="mpr-notice-row">
            <span className="mpr-notice-area">{l.zone_id == null ? t('merchantPrices.every_area_short', 'Every area') : iso(l.zone)}
              <small>{t('merchantPrices.notice_now', { amount: ltr(l.pays == null ? '—' : money(l.pays)), defaultValue: 'now {{amount}}' })}</small></span>
            <input className="mpr-input" inputMode="decimal" dir="ltr" value={fees[String(l.zone_id)] || ''} placeholder={l.pays == null ? '' : String(l.pays)}
              aria-label={t('merchantPrices.notice_new_fee', { area: l.zone_id == null ? t('merchantPrices.every_area_short', 'Every area') : l.zone, defaultValue: 'New fee for {{area}}' })}
              onChange={e => setFees(f => ({ ...f, [String(l.zone_id)]: e.target.value.replace(/[^\d.]/g, '') }))} />
          </label>
        ))}
      </div>
      <label className="mpr-field">
        <span>{t('merchantPrices.notice_note', 'Note for your team (optional)')}</span>
        <input className="mpr-input" value={note} maxLength={500} onChange={e => setNote(e.target.value)} />
      </label>
      {err && <div className="mpf-error" role="alert">{err}</div>}
      <div className="mpr-btns">
        <button type="button" className="mpf-btn" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
        <button type="button" className="mpf-btn" disabled={busy} onClick={() => save(false)}>{t('merchantPrices.save_draft', 'Save draft')}</button>
        <button type="button" className="mpf-btn primary" disabled={busy} onClick={() => save(true)}>{t('merchantPrices.review_send', 'Review and send')}</button>
      </div>
    </Modal>
  );
}

function ReviewDialog({ id, d, n, money, lang, onClose, onSent }) {
  const { t } = useTranslation();
  const { tenant } = useContext(AuthContext);
  const date = dayLabel(n.starts_on, lang);
  const lines = n.changes.map(c => t('merchantPrices.msg_line', { area: iso(areaName(c, t)), to: ltr(c.to == null ? money(c.standard ?? 0) : money(c.to)),
    from: ltr(c.from == null ? '—' : money(c.from)), defaultValue: '• {{area}}: {{to}} (now {{from}})' })).join('\n');
  const [title, setTitle] = useState(() => t('merchantPrices.msg_title', { date, defaultValue: 'New delivery prices from {{date}}' }));
  const [body, setBody] = useState(() => t('merchantPrices.msg_body', { name: d.merchant.name, date, lines, company: tenant?.name || '',
    defaultValue: 'Hello {{name}},\n\nFrom {{date}}, your delivery fees change:\n{{lines}}\n\nEvery other price stays the same. Reply to this message if you have a question.\n\n{{company}}' }));
  const [wa, setWa] = useState(!!d.merchant.phone);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const send = async () => {
    setBusy(true); setErr('');
    const r = await api.post(`/clients/${id}/price-notices/${n.id}/send`, { title, body, lang }).catch(() => null);
    setBusy(false);
    if (!r?.success) { setErr(r?.message || t('merchantPrices.err_save', 'Couldn’t save. Try again.')); return; }
    if (wa && d.merchant.phone) shareViaWhatsApp(d.merchant.phone, r.data.whatsapp_text);
    const s = r.data.notice.email_status;
    onSent(s === 'sent' ? t('merchantPrices.sent_email', { email: r.data.notice.email_to, defaultValue: 'Notice sent. Email sent to {{email}}.' })
      : s === 'failed' ? t('merchantPrices.sent_email_failed', 'Notice sent. The email didn’t go out, so send it on WhatsApp.')
        : t('merchantPrices.sent_no_email', 'Notice sent. They have no email, so send it on WhatsApp.'));
  };
  return (
    <Modal title={t('merchantPrices.review_title', 'Review and send')} onClose={onClose}>
      <p className="mpf-muted">{d.merchant.email
        ? t('merchantPrices.review_to', { email: d.merchant.email, defaultValue: 'The email goes to {{email}}. Change the text if you like.' })
        : t('merchantPrices.review_no_email', 'They have no email on file. Send the text on WhatsApp.')}</p>
      <label className="mpr-field">
        <span>{t('merchantPrices.msg_title_label', 'Title')}</span>
        <input className="mpr-input" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} />
      </label>
      <label className="mpr-field">
        <span>{t('merchantPrices.msg_body_label', 'Message')}</span>
        <textarea className="mpr-input mpr-area" value={body} rows={9} maxLength={4000} onChange={e => setBody(e.target.value)} />
      </label>
      {d.merchant.phone && (
        <label className="mpr-check"><input type="checkbox" checked={wa} onChange={e => setWa(e.target.checked)} /> {t('merchantPrices.open_whatsapp', 'Open WhatsApp with this text')}</label>
      )}
      {err && <div className="mpf-error" role="alert">{err}</div>}
      <div className="mpr-btns">
        <button type="button" className="mpf-btn" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
        <button type="button" className="mpf-btn primary" disabled={busy || !title.trim() || !body.trim()} onClick={send}>{busy ? t('common.saving', 'Saving…') : t('merchantPrices.send', 'Send notice')}</button>
      </div>
    </Modal>
  );
}
