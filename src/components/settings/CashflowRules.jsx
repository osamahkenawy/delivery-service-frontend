/**
 * Settings › Cashflow rules, rebuilt (owner, Nov 14 2026: "please enhance the UI of these page its very bad").
 * One page in the dashboard's look (navy structure, coral main action, Iconoir icons, no emojis), two columns on wide
 * screens: the order's money (who pays the delivery fee, VAT, billing) and the drivers' money (pay, cash limit, hub cash).
 * The settings fields are the same keys as before and save with the page's Save (Settings' onSave). Who pays the delivery
 * fee applies at once after a confirmation (FeePayerSettings: it also changes open orders).
 */
import { useTranslation } from 'react-i18next';
import { Coins, Percentage, Calculator, DeliveryTruck, Wallet, Page, CheckCircle, Calendar } from 'iconoir-react';
import { isRtlLang } from '../../lib/rtl';
import HubCashSettings from './HubCashSettings';
import FeePayerSettings from './FeePayerSettings';
import './CashflowRules.css';

function Switch({ on, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} className={`cfr-switch${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
      <i aria-hidden="true" />
    </button>
  );
}

/** Sunday … Saturday in the page's language (0 = Sunday, as the setting stores it) */
const weekdayNameIn = (lang) => (d) => new Date(Date.UTC(2024, 8, 1 + d)).toLocaleDateString(lang, { weekday: 'long', timeZone: 'UTC' });

function Field({ id, label, unit, hint, warn, children }) {
  return (
    <div className="cfr-field">
      <label htmlFor={id}>{label}</label>
      <div className="cfr-input">{children}{unit && <span className="cfr-unit">{unit}</span>}</div>
      {hint && <p className="cfr-hint">{hint}</p>}
      {warn && <p className="cfr-warn">{warn}</p>}
    </div>
  );
}

function Card({ icon: Icon, title, sub, children, aside }) {
  return (
    <section className="cfr-card">
      <header className="cfr-card-head">
        <span className="cfr-card-icon" aria-hidden="true"><Icon width={18} height={18} /></span>
        <div className="cfr-card-title"><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
        {aside}
      </header>
      <div className="cfr-card-body">{children}</div>
    </section>
  );
}

export default function CashflowRules({ s, set, currency, data, saving }) {
  const { t, i18n } = useTranslation();
  const rtl = isRtlLang(i18n.language);
  const cur = currency || 'AED';
  const num = (v) => (v === null || v === undefined ? '' : v);
  const vatRate = s.vat_enabled ? Number(s.vat_rate) || 0 : 0;
  const pct = (s.driver_earning_type || 'fixed') === 'percentage';
  const weekdayName = weekdayNameIn(i18n.resolvedLanguage || i18n.language || 'en');
  const rate = Number(s.driver_earning_rate) || 0;
  const example = rate > 0 ? (pct
    ? t('settings.driverEarnings.previewPct', { currency: cur, amount: (25 * rate / 100).toFixed(2), defaultValue: 'Delivery fee {{currency}} 25 → Driver earns {{currency}} {{amount}}' })
    : t('settings.driverEarnings.previewFixed', { currency: cur, amount: rate.toFixed(2), defaultValue: 'Each delivery → Driver earns {{currency}} {{amount}}' })) : '';

  return (
    <div className="cfr" dir={rtl ? 'rtl' : undefined}>
      {/* The settings frame shows the page's name above: here only what it covers and Save */}
      <div className="cfr-head">
        <p>{t('cfr.sub', 'How money moves on every order: who pays the delivery fee, the tax, what drivers earn and hold, and billing.')}</p>
        <button type="submit" className="cfr-save" disabled={saving}>
          <CheckCircle width={16} height={16} aria-hidden="true" />
          {saving ? t('settings.saving', 'Saving…') : t('settings.save_changes', 'Save Changes')}
        </button>
      </div>

      <div className="cfr-grid">
        <div className="cfr-col">
          <FeePayerSettings currency={cur} vatRate={vatRate} />

          <Card icon={Page} title={t('settings.tax.title', 'Tax & VAT')} sub={t('settings.tax.subtitle', 'VAT rate and tax registration')}
            aside={<Switch on={!!s.vat_enabled} onChange={(v) => set('vat_enabled', v)} label={t('settings.tax.vat_enabled', 'Enable VAT')} />}>
            {s.vat_enabled ? (<>
              <div className="cfr-row">
                <Field id="cfr-vat-rate" label={t('settings.tax.vat_rate', 'VAT Rate (%)')} unit="%">
                  <input id="cfr-vat-rate" type="number" min="0" max="100" step="0.01" dir="ltr" value={num(s.vat_rate)} onChange={(e) => set('vat_rate', e.target.value)} placeholder="5" />
                </Field>
                <Field id="cfr-trn" label={t('settings.tax.vat_trn', 'VAT Registration Number (TRN)')}>
                  <input id="cfr-trn" dir="ltr" value={num(s.vat_number)} onChange={(e) => set('vat_number', e.target.value)} placeholder="100XXXXXXXXX003" />
                </Field>
              </div>
              <div className="cfr-line">
                <div><b>{t('settings.tax.apply_on_delivery', 'Apply VAT on delivery fee')}</b><span>{t('settings.tax.apply_on_delivery_desc', 'Add VAT to the delivery fee')}</span></div>
                <Switch on={s.apply_vat_on_delivery_fee !== false} onChange={(v) => set('apply_vat_on_delivery_fee', v)} label={t('settings.tax.apply_on_delivery', 'Apply VAT on delivery fee')} />
              </div>
            </>) : <p className="cfr-muted">{t('settings.tax.vat_enabled_desc', 'Add VAT to delivery fees and invoices')}</p>}
          </Card>


          <Card icon={DeliveryTruck} title={t('settings.driverEarnings.title', 'Driver Earnings')} sub={t('settings.driverEarnings.subtitle', 'Configure how much drivers earn per delivery')}>
            <div className="cfr-seg" role="radiogroup" aria-label={t('settings.driverEarnings.title', 'Driver Earnings')}>
              {[['fixed', Coins, t('settings.driverEarnings.fixedLabel', 'Fixed Amount'), t('settings.driverEarnings.fixedDesc', 'Same amount per delivery')],
                ['percentage', Percentage, t('settings.driverEarnings.pctLabel', 'Percentage'), t('settings.driverEarnings.pctDesc', '% of delivery fee')]].map(([v, Icon, label, desc]) => {
                const on = (s.driver_earning_type || 'fixed') === v;
                return (
                  <button key={v} type="button" role="radio" aria-checked={on} className={`cfr-seg-opt${on ? ' on' : ''}`} onClick={() => set('driver_earning_type', v)}>
                    <Icon width={18} height={18} aria-hidden="true" /><span><b>{label}</b><small>{desc}</small></span>
                  </button>
                );
              })}
            </div>
            <div className="cfr-row">
              <Field id="cfr-rate" unit={pct ? '%' : cur}
                label={pct ? t('settings.driverEarnings.ratePercent', 'Earning Rate (%)') : t('settings.driverEarnings.rateFixed', 'Amount per Delivery')}
                hint={pct ? t('settings.driverEarnings.ratePercentHint', 'e.g. 80 means driver earns 80% of the delivery fee')
                  : t('settings.driverEarnings.rateFixedHint', { currency: cur, defaultValue: 'e.g. 17 means the driver earns {{currency}} 17 per delivered order' })}
                warn={rate > 0 ? '' : t('settings.driverEarnings.emptyHint', 'Left empty, deliveries add no driver earnings. To pay drivers the whole delivery fee, choose Percentage and enter 100.')}>
                <input id="cfr-rate" type="number" min="0" step="0.01" dir="ltr" value={num(s.driver_earning_rate)} onChange={(e) => set('driver_earning_rate', e.target.value)} placeholder={t('settings.not_set', 'Not set')} />
              </Field>
              <Field id="cfr-pickup" label={t('settings.driverEarnings.pickupLabel', 'Pickup Commission')} unit={cur}
                hint={t('settings.driverEarnings.pickupHint', 'Paid once per order to the driver who collects it from the merchant. A driver who collects and delivers earns both. Empty = none.')}>
                <input id="cfr-pickup" type="number" min="0" step="0.5" dir="ltr" value={num(s.driver_pickup_earning)} onChange={(e) => set('driver_pickup_earning', e.target.value)} placeholder="0" />
              </Field>
              <Field id="cfr-codbonus" label={t('settings.driverEarnings.codBonus', 'COD Handling Bonus (%)')} unit="%"
                hint={t('cfr.cod_bonus_hint', 'An extra share of the cash collected, paid for handling it. Usually 0 to 2%.')}>
                <input id="cfr-codbonus" type="number" min="0" max="10" step="0.1" dir="ltr" value={num(s.driver_earning_cod_pct)} onChange={(e) => set('driver_earning_cod_pct', e.target.value)} placeholder="0" />
              </Field>
            </div>
            {example && (
              <p className="cfr-example"><Calculator width={16} height={16} aria-hidden="true" />
                <span><b>{t('cfr.example', 'Example')}</b> {example}
                  {Number(s.driver_pickup_earning) > 0 && <> · {t('settings.driverEarnings.previewPickup', { currency: cur, amount: Number(s.driver_pickup_earning).toFixed(2), defaultValue: 'Each pickup → Driver earns {{currency}} {{amount}}' })}</>}
                </span>
              </p>
            )}
          </Card>
        </div>

        <div className="cfr-col">

          {/* When the pay is settled (owner, Nov 21 2026: "make it a setting — weekly or daily or deducted at the
              hand in"). Weekly until a company chooses, so nothing changes for anybody by itself. */}
          <Card icon={Calendar} title={t('settings.payCycle.title', 'When drivers are paid')} sub={t('settings.payCycle.sub', 'When a driver’s pay is settled and closed.')}>
            <div className="cfr-seg cfr-seg-col" role="radiogroup" aria-label={t('settings.payCycle.title', 'When drivers are paid')}>
              {[['weekly', t('settings.payCycle.weekly', 'Every week'), t('settings.payCycle.weeklyDesc', 'Monday to Sunday, closed on your pay day.')],
                ['daily', t('settings.payCycle.daily', 'Every day'), t('settings.payCycle.dailyDesc', 'One day at a time, closed at the end of the day.')],
                ['on_handover', t('settings.payCycle.handover', 'At the hand in'), t('settings.payCycle.handoverDesc', 'The driver keeps his pay out of the cash he hands in. The desk counts the rest.')]].map(([v, label, desc]) => {
                const on = (s.driver_pay_cycle || 'weekly') === v;
                return (
                  <button key={v} type="button" role="radio" aria-checked={on} className={`cfr-seg-opt${on ? ' on' : ''}`} onClick={() => set('driver_pay_cycle', v)}>
                    <span><b>{label}</b><small>{desc}</small></span>
                  </button>
                );
              })}
            </div>
            {(s.driver_pay_cycle || 'weekly') === 'weekly' && (
              <div className="cfr-row one">
                <Field id="cfr-pay-day" label={t('driverPay.rules_pay_day', 'Pay day')}
                  hint={t('settings.payCycle.payDayHint', 'A week can be closed from this day on.')}>
                  <select id="cfr-pay-day" value={Number(s.driver_pay_day) >= 0 && Number(s.driver_pay_day) <= 6 ? Number(s.driver_pay_day) : 0}
                    onChange={(e) => set('driver_pay_day', e.target.value)}>
                    {[0, 1, 2, 3, 4, 5, 6].map(d => <option key={d} value={d}>{weekdayName(d)}</option>)}
                  </select>
                </Field>
              </div>
            )}
            {(s.driver_pay_cycle || 'weekly') === 'on_handover' && (
              <p className="cfr-hint">{t('settings.payCycle.handoverHint', 'The cash box still takes the cash in whole and the pay out as its own line, so the hub’s balance is what is really in the drawer. Nothing is deducted when the driver owes the company: that waits for an admin in Finance › Driver pay.')}</p>
            )}
          </Card>

          <Card icon={Coins} title={t('settings.cashLimit.title', 'Driver cash')} sub={t('settings.cashLimit.sub', 'The most cash a driver may hold before handing it in.')}>
            <div className="cfr-row one">
              <Field id="cfr-cash-limit" unit={cur} label={t('settings.delivery.cash_limit', { currency: cur, defaultValue: 'Cash a driver may hold ({{currency}})' })}
                hint={t('settings.delivery.cash_limit_hint', 'Drivers over it show on Cashflow › Driver cash, and the team is told. Leave empty for no limit.')}>
                <input id="cfr-cash-limit" type="number" min="0" step="0.01" dir="ltr" value={num(s.driver_cash_limit)} onChange={(e) => set('driver_cash_limit', e.target.value)} placeholder={t('settings.delivery.cash_limit_ph', 'For example 1,000')} />
              </Field>
            </div>
          </Card>

          <div className="cfr-hub"><HubCashSettings t={t} s={s} set={set} tenantName={data?.name || ''} /></div>

          <Card icon={Wallet} title={t('settings.financial.billing_title', 'Billing')}
            sub={t('settings.financial.billing_sub', 'Commission and card fees are deducted from each delivery fee in the order’s financial summary and in reports. They aren’t charged to anyone.')}>
            {/* Closed after Delivered (Velora, Nov 19 2026; lib/order-close.js on the server) */}
            <div className="cfr-line">
              <div><b>{t('cfr.after_close', 'Finance waits for Closed')}</b>
                <span>{t('cfr.after_close_desc', 'An order’s invoice is made, and its cash paid to the shipper, only once the team closes the order after checking it. Invoices already made stay.')}</span></div>
              <Switch on={s.finance_after_close === true || s.finance_after_close === 'true'} onChange={(v) => set('finance_after_close', v)} label={t('cfr.after_close', 'Finance waits for Closed')} />
            </div>
            {/* Pay shippers day by day (Athar, Nov 24 2026): Finance › Shipper payouts shows each day and pays it on its own */}
            <div className="cfr-line">
              <div><b>{t('cfr.pay_by_day', 'Pay shippers day by day')}</b>
                <span>{t('cfr.pay_by_day_desc', 'Shipper payouts shows each shipper’s money day by day, and each day is paid on its own. Off: a payout pays everything open.')}</span></div>
              <Switch on={s.merchant_payout_by_day === true || s.merchant_payout_by_day === 'true'} onChange={(v) => set('merchant_payout_by_day', v)} label={t('cfr.pay_by_day', 'Pay shippers day by day')} />
            </div>
            <div className="cfr-row">
              <Field id="cfr-due" label={t('settings.financial.payment_terms', 'Invoice payment terms (days)')}
                hint={t('settings.financial.payment_terms_hint', 'An order’s invoice is issued when it gets its driver and is due this many days later. Empty means 15.')}>
                <input id="cfr-due" type="number" min="0" max="365" step="1" dir="ltr" value={num(s.invoice_due_days)} onChange={(e) => set('invoice_due_days', e.target.value)} placeholder="15" />
              </Field>
              <Field id="cfr-failed" label={t('settings.financial.failed_charge', 'Charge for failed deliveries (%)')} unit="%"
                hint={t('settings.financial.failed_charge_hint', 'The share of the delivery fee billed when a delivery fails or comes back (100 = the full fee). Empty means it isn’t billed.')}>
                <input id="cfr-failed" type="number" min="0" max="100" step="1" dir="ltr" value={num(s.failed_delivery_charge_pct)} onChange={(e) => set('failed_delivery_charge_pct', e.target.value)} placeholder={t('settings.financial.failed_charge_none', 'Not billed')} />
              </Field>
              <Field id="cfr-commission" label={t('settings.financial.commission_pct', 'Commission (%)')} unit="%"
                hint={t('settings.financial.commission_hint', 'A share of each delivery fee you record as commission. Leave empty for none.')}>
                <input id="cfr-commission" type="number" min="0" max="100" step="0.1" dir="ltr" value={num(s.platform_commission_percent)} onChange={(e) => set('platform_commission_percent', e.target.value)} placeholder={t('settings.not_set', 'Not set')} />
              </Field>
              <Field id="cfr-gateway" label={t('settings.financial.payment_gateway_fee', 'Payment gateway fee (%)')} unit="%"
                hint={t('settings.financial.gateway_hint', 'What card payments cost you, as a share of the delivery fee. Leave empty for none.')}>
                <input id="cfr-gateway" type="number" min="0" max="10" step="0.01" dir="ltr" value={num(s.payment_gateway_fee_pct)} onChange={(e) => set('payment_gateway_fee_pct', e.target.value)} placeholder={t('settings.not_set', 'Not set')} />
              </Field>
            </div>
          </Card>
        </div>
      </div>

      <div className="cfr-foot">
        <button type="submit" className="cfr-save" disabled={saving}>
          <CheckCircle width={16} height={16} aria-hidden="true" />
          {saving ? t('settings.saving', 'Saving…') : t('settings.save_changes', 'Save Changes')}
        </button>
      </div>
    </div>
  );
}
