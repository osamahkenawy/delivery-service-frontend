/**
 * AI-3 in the Traseallo AI panel (Figma RMbN "AI-3 and AI-4 · attachments" C5, C7): what Traseallo AI read out of a pasted
 * chat or a screenshot, and "Open in New order", which opens the New order sheet on Dispatch with these fields filled
 * (stashOrderFill, then the sheet's takeOrderFill). Nothing is saved until the person saves the order there.
 */
import { ClipboardList, TriangleAlert, ArrowRight, ArrowLeft } from 'lucide-react';
import { stashOrderFill } from '../../lib/aiAssistant';

export default function OrderFillCard({ data, t, ui, rtl, go, canOpen, currency }) {
  const f = (k, opts) => t(`aiFill.${k}`, opts);
  const Fwd = rtl ? ArrowLeft : ArrowRight;
  if (!data) return null;
  if (data.is_order === false) {
    return <p className="aip-act-warn"><TriangleAlert size={15} aria-hidden="true" /><span>{f('not_order', { defaultValue: 'This doesn’t look like a delivery order. Nothing was filled.' })}</span></p>;
  }
  const x = data.fields || {};
  const money = (n) => { try { return new Intl.NumberFormat(ui, { style: 'currency', currency: currency || 'AED', maximumFractionDigits: 2 }).format(n); } catch { return String(n); } };
  const address = [x.address, x.landmark && !String(x.address || '').includes(x.landmark) ? x.landmark : null, x.area && !String(x.address || '').includes(x.area) ? x.area : null].filter(Boolean).join(', ');
  const rows = [
    ['row_customer', 'Customer', x.customer_name],
    ['row_mobile', 'Mobile', [x.phone, x.phone_alt].filter(Boolean).join(' · ')],
    ['row_address', 'Address', address],
    ['row_items', 'Items', x.items],
    ['row_cash', 'Cash to collect', x.prepaid === true ? f('paid', { defaultValue: 'Paid already' }) : x.cash_to_collect != null ? money(x.cash_to_collect) : null],
    ['row_note', 'Note', [x.instructions, x.delivery_date, x.delivery_time].filter(Boolean).join(' · ')],
    ['row_reference', 'Reference', x.reference],
  ];
  const missing = rows.slice(0, 3).filter((r) => !r[2]).map((r) => f(r[0], { defaultValue: r[1] }));
  const open = () => { stashOrderFill(data); go('/dispatch?new=1'); try { window.dispatchEvent(new CustomEvent('tr:ai-order-fill')); } catch { /* old browsers */ } };
  return (
    <div className="aip-act-wrap">
      <div className="aip-act">
        <div className="aip-act-head">
          <span className="aip-act-ic" aria-hidden="true"><ClipboardList size={17} /></span>
          <div><p className="aip-act-title">{f('card_title', { defaultValue: 'Order from this message' })}</p>
            {data.orders_in_message > 1 && <p className="aip-act-sub">{f('several', { count: data.orders_in_message })}</p>}</div>
        </div>
        <ul className="aip-act-rows aip-fill-rows">
          {rows.filter((r) => r[2]).map((r) => (
            <li key={r[0]}><span>{f(r[0], { defaultValue: r[1] })}</span><strong dir="auto">{r[2]}</strong></li>
          ))}
        </ul>
        {missing.length > 0 && <p className="aip-act-warn"><TriangleAlert size={15} aria-hidden="true" /><span>{f('missing', { fields: missing.join(', ') })}</span></p>}
        {canOpen('/dispatch') && (
          <div className="aip-act-btns">
            <button type="button" className="aip-btn aip-btn--primary aip-act-confirm" onClick={open}>{f('open_sheet', { defaultValue: 'Open in New order' })}<Fwd size={15} aria-hidden="true" /></button>
          </div>
        )}
      </div>
      <p className="aip-act-note">{f('nothing_saved', { defaultValue: 'Nothing is saved until you save the order.' })}</p>
    </div>
  );
}
