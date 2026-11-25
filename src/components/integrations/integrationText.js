/**
 * Words for the integrations screens: store errors (codes from routes/store-integrations.js and lib/integrations/http.js)
 * and each activity line (kind + detail from store_integration_events), in the reader's language.
 */
const STEP_KEYS = { picked_up: 'integ.step.picked_up', delivered: 'integ.step.delivered', failed: 'integ.step.failed', returned: 'integ.step.returned',
  // Salla's shipment statuses (I5, lib/integrations/salla.js SALLA_STATUS)
  created: 'integ.step.created', in_progress: 'integ.step.in_progress', shipped: 'integ.step.picked_up', in_transit: 'integ.step.in_transit',
  delivering: 'integ.step.delivering', unable_to_deliver: 'integ.step.failed', return_to_origin: 'integ.step.returned', cancelled: 'integ.step.cancelled',
  // Google Sheets' steps (I2, lib/integrations/sheets.js stepOf)
  assigned: 'integ.step.in_progress', out_for_delivery: 'integ.step.delivering' };
const STEP_EN = { picked_up: 'picked up', delivered: 'delivered', failed: 'not delivered', returned: 'returning',
  created: 'our number and tracking link', in_progress: 'assigned to a driver', shipped: 'picked up', in_transit: 'on the way',
  delivering: 'out for delivery', unable_to_deliver: 'not delivered', return_to_origin: 'returning', cancelled: 'cancelled',
  assigned: 'assigned to a driver', out_for_delivery: 'out for delivery' };

export function errorText(t, code, fallback) {
  const map = {
    AUTH: t('integ.err.auth', 'The store refused the key. Check you copied all of it.'),
    FORBIDDEN: t('integ.err.forbidden', 'The key is missing a permission. Give the app the access listed in step 2.'),
    NOT_FOUND: t('integ.err.not_found', 'Nothing found at this store address.'),
    NETWORK: t('integ.err.network', 'The store did not answer. Check the address and try again.'),
    RATE: t('integ.err.rate', 'The store asked us to slow down. Try again in a minute.'),
    BAD_ANSWER: t('integ.err.bad_answer', 'The store did not answer like a store. Is this the right address?'),
    BAD_ADDRESS: t('integ.err.bad_address', 'Check the store address.'),
    MISSING_KEY: t('integ.err.missing_key', 'Enter the key.'),
    ALREADY_CONNECTED: t('integ.err.already', 'This store is connected already.'),
    PLAN_LIMIT: t('integ.err.plan_limit', 'Your plan has no free store integration. Upgrade or disconnect one.'),
    PAUSED: t('integ.err.paused', 'New orders are paused. Turn them on first.'),
    BUSY: t('integ.err.busy', 'A check of this store is running. Try again in a moment.'),
    BAD_MERCHANT: t('integ.err.bad_merchant', 'Pick one of your merchants.'),
    BAD_PLACE: t('integ.err.bad_place', 'Pick one of your pickup places.'),
    NOT_WAITING: t('integ.err.not_waiting', 'This order is not waiting any more.'),
    ALREADY_RETRIED: t('integ.err.already_retried', 'This was tried again already.'),
    PHONE_INVALID: t('integ.err.phone', 'The customer phone number is not valid.'),
    OUTSIDE_ZONES: t('integ.err.outside_zones', 'The address is outside your delivery areas.'),
    MERCHANT_PAUSED: t('integ.err.merchant_paused', 'New orders for this merchant are paused.'),
    MERCHANT_NOT_APPROVED: t('integ.err.merchant_not_approved', 'This merchant is waiting for your approval.'),
    NOT_AVAILABLE: t('integ.err.not_available', 'Salla is not open for your company yet.'),
    PENDING: t('integ.err.pending', 'The store has not linked yet. Send the code to the merchant.'),
    LINKED: t('integ.err.linked', 'This store is linked. Disconnect it first to link another store.'),
    NOT_SHARED: t('integ.err.not_shared', 'Traseallo cannot open or edit this sheet. Share it with the Traseallo address as Editor.'),
    MISSING_COLUMNS: t('integ.err.missing_columns', 'Match the customer name, phone and address columns.'),
    BAD_TAB: t('integ.err.bad_tab', 'This tab is not in the sheet any more.'),
    UNINSTALLED: t('integ.err.uninstalled', 'The store removed the Traseallo app in Salla. Make a new code and send it to the merchant.'),
  };
  return map[code] || fallback || t('integ.err.generic', 'Something went wrong. Try again.');
}

/**
 * Zoho Books (ZB1): its errors, and the codes Zoho's way back brings (routes/zoho-books-callback.js ?zoho_error=).
 * provider 'quickbooks' (QB1): QuickBooks' own (accError below)
 */
export function booksError(t, code, fallback, provider = 'zoho_books') {
  if (provider === 'quickbooks') return accError(t, code, fallback, 'QuickBooks');
  const generic = 'Finish the Zoho Books setup first';
  const map = {
    AUTH: t('integ.books.err_auth', 'Zoho Books refused the connection. Connect it again.'),
    FORBIDDEN: t('integ.books.err_forbidden', 'This Zoho user has no permission for it in Zoho Books. Connect again with a Zoho Books admin.'),
    RATE: t('integ.books.err_rate', 'Zoho Books asked us to slow down (the API limit of your Zoho plan). Sending goes on by itself later.'),
    NETWORK: t('integ.books.err_network', 'Zoho Books could not be reached. Sending goes on by itself later.'),
    SETUP: fallback && !String(fallback).startsWith(generic)
      ? t('integ.books.err_org_gone', 'Your Zoho Books organization is not open to this Zoho user any more. Connect again or choose another organization.')
      : t('integ.books.err_setup', 'Finish the Zoho Books setup first.'),
    NOT_AVAILABLE: t('integ.books.err_not_available', 'Zoho Books is not open for your company yet. Contact us to turn it on.'),
    BAD_ORG: t('integ.books.err_org', 'Choose one of your Zoho Books organizations.'),
    BAD_TAX: t('integ.books.err_tax', 'Choose one of the taxes in your Zoho Books.'),
    BAD_ACCOUNT: t('integ.books.err_account', 'Choose the bank or cash account payments go into.'),
    STATE: t('integ.books.err_state', 'The Zoho approval took too long or was opened in another browser. Press Connect again here.'),
    access_denied: t('integ.books.err_denied', 'Zoho Books was not approved. Press Connect when you are ready.'),
    BUSY: t('integ.books.err_busy', 'Traseallo is sending to Zoho Books right now. Try again in a moment.'),
    SCOPE: t('integ.books.err_scope', 'To send driver expenses, Zoho Books needs one more permission. Press Connect again on this page, approve, then Retry.'),
    SAME_ACCOUNT: t('integ.books.err_same_account', 'Each driver and each hub needs an account of its own.'),
    NO_PLACE: t('integ.books.err_no_place', 'Zoho Books needs this merchant\'s emirate. Add it to the merchant, or choose an emirate for merchants without one in the Zoho Books settings, then Retry.'),
    // One accounting app per company (QB1)
    OTHER_BOOKS: t('integ.acc.err_other_books', { other: 'QuickBooks', defaultValue: 'One accounting app per company: disconnect {{other}} first.' }),
    // The accounting connector add-on is agreed to first (QB-D26)
    ADDON_TERMS: t('integ.acc.agree_first', 'Tick the box to agree to the accounting connector price first.'),
  };
  if (map[code]) return map[code];
  // Zoho's own words (a refusal about one invoice) are kept as Zoho wrote them
  if (code === 'STORE' || code === 'NUMBER_TAKEN' || code === 'NOT_FOUND') return fallback || t('integ.books.err_zoho', 'Zoho Books had a problem. Sending goes on by itself later.');
  if (['NO_CODE', 'BAD_ANSWER', 'SERVER'].includes(code)) return t('integ.books.err_back', 'Zoho did not finish the connection. Try again.');
  return errorText(t, code, fallback);
}

/**
 * QuickBooks (QB1) and the accounting apps after it: errors in the shared words (integ.acc.*, the app's name as {{app}}) and
 * QuickBooks' own (integ.qb.*), and the codes Intuit's way back brings (routes/quickbooks-callback.js ?qb_error=)
 */
function accError(t, code, fallback, app) {
  const map = {
    AUTH: t('integ.acc.err_auth', { app, defaultValue: '{{app}} refused the connection. Connect it again.' }),
    FORBIDDEN: t('integ.qb.err_forbidden', 'This QuickBooks user has no permission for it, or the QuickBooks subscription has ended. Connect again with an admin of the company.'),
    RATE: t('integ.acc.err_rate', { app, defaultValue: '{{app}} asked us to slow down. Sending goes on by itself later.' }),
    NETWORK: t('integ.acc.err_network', { app, defaultValue: '{{app}} could not be reached. Sending goes on by itself later.' }),
    SETUP: fallback && !/setup first/.test(String(fallback))
      ? t('integ.qb.err_company', 'Your QuickBooks company could not be read. Connect again.')
      : t('integ.acc.err_setup', { app, defaultValue: 'Finish the {{app}} setup first.' }),
    NOT_AVAILABLE: t('integ.acc.err_not_available', { app, defaultValue: '{{app}} is not open for your company yet. Contact us to turn it on.' }),
    BAD_TAX: t('integ.qb.err_tax', 'Choose one of the tax codes in your QuickBooks, and the code for shippers without VAT.'),
    BAD_ACCOUNT: t('integ.qb.err_account', 'Choose accounts from the lists: a bank or Undeposited Funds for payments, an income account for delivery fees.'),
    STATE: t('integ.acc.err_state', 'The approval took too long or was opened in another browser. Press Connect again here.'),
    access_denied: t('integ.acc.err_denied', { app, defaultValue: '{{app}} was not approved. Press Connect when you are ready.' }),
    BUSY: t('integ.acc.err_busy', { app, defaultValue: 'Traseallo is sending to {{app}} right now. Try again in a moment.' }),
    ADDON_TERMS: t('integ.acc.agree_first', 'Tick the box to agree to the accounting connector price first.'),
    SAME_ACCOUNT: t('integ.books.err_same_account', 'Each driver and each hub needs an account of its own.'),
    OTHER_BOOKS: t('integ.acc.err_other_books', { other: 'Zoho Books', defaultValue: 'One accounting app per company: disconnect {{other}} first.' }),
    CUSTOM_NUMBERS: t('integ.qb.err_custom_numbers', 'Turn on Custom transaction numbers in QuickBooks (Settings, Account and settings, Sales), then save again. Your invoice numbers go to QuickBooks as they are.'),
    CURRENCY: t('integ.qb.err_currency', 'This QuickBooks company keeps its books in another currency. Connect a QuickBooks company in your currency.'),
    LONG_NUMBER: t('integ.qb.err_long_number', 'QuickBooks takes invoice numbers of 21 characters at most. Shorten the invoice number prefix, then Retry.'),
  };
  if (map[code]) return map[code];
  // QuickBooks' own words (a refusal about one record) are kept as QuickBooks wrote them
  if (['STORE', 'NUMBER_TAKEN', 'NOT_FOUND', 'STALE', 'DUP_NAME', 'DUP_NUMBER', 'NO_PLACE', 'UNBALANCED'].includes(code)) {
    return fallback || t('integ.acc.err_app', { app, defaultValue: '{{app}} had a problem. Sending goes on by itself later.' });
  }
  if (['NO_CODE', 'BAD_ANSWER', 'SERVER'].includes(code)) return t('integ.acc.err_back', 'The connection did not finish. Try again.');
  return errorText(t, code, fallback);
}

/** The activity lines of QuickBooks (QB1): the Zoho Books lines in the shared words, the app's name as {{app}} */
function accEvent(t, e, app) {
  const d = e.detail || {};
  const num = e.external_number || d.number || '';
  const amt = Number(d.amount || 0).toFixed(2);
  const v = { app, num, amt };
  switch (e.kind) {
    case 'books_authorized': return { text: t('integ.acc.ev_authorized', { ...v, defaultValue: '{{app}} approved Traseallo' }), tone: 'ok' };
    case 'books_invoice': return { text: t('integ.acc.ev_invoice', { ...v, defaultValue: 'Invoice {{num}} sent to {{app}}' }), tone: 'out' };
    case 'books_invoice_updated': return { text: t('integ.acc.ev_updated', { ...v, defaultValue: 'Invoice {{num}} updated in {{app}}' }), tone: 'out' };
    case 'books_changed_paid': return { text: t('integ.acc.ev_changed_paid', { ...v, defaultValue: '{{num}} changed after it was paid in {{app}}, so {{app}} was not changed. Make a credit note, or change it in {{app}}' }), tone: 'bad' };
    case 'books_void': return { text: t('integ.acc.ev_void', { ...v, defaultValue: 'Invoice {{num}} voided in {{app}}' }), tone: 'muted' };
    case 'books_credit': return { text: t('integ.acc.ev_credit', { ...v, inv: d.invoice || '', defaultValue: 'Credit note {{num}} sent to {{app}}, on {{inv}}' }), tone: 'out' };
    case 'books_payment':
      if (d.from_cod) return { text: t('integ.acc.ev_payment_cod', { ...v, payout: d.payout || '', defaultValue: '{{amt}} of fees taken from COD (payout MPAY-{{payout}}) sent on {{num}}' }), tone: 'out' };
      return { text: t('integ.acc.ev_payment', { ...v, defaultValue: 'Payment of {{amt}} on {{num}} sent to {{app}}' }), tone: 'out' };
    case 'books_payout': return { text: t('integ.acc.ev_payout', { ...v, merchant: d.merchant || '', cod: Number(d.cod || 0).toFixed(2), fees: Number(d.fees || 0).toFixed(2), paid: Number(d.paid || 0).toFixed(2),
      defaultValue: 'Payout {{num}} to {{merchant}} sent to {{app}}: COD {{cod}}, fees {{fees}}, paid {{paid}}' }), tone: 'out' };
    case 'books_cash_start': return { text: t('integ.acc.ev_cash_start', { ...v, drivers: d.drivers || 0, hubs: d.hubs || 0, defaultValue: 'Opening balances sent to {{app}}: drivers {{drivers}}, hubs {{hubs}}' }), tone: 'out' };
    case 'books_cod_door': return { text: t('integ.acc.ev_cod_door', { ...v, driver: d.driver || '', n: d.orders || 0, defaultValue: '{{amt}} of COD taken by {{driver}} sent to {{app}} (orders: {{n}})' }), tone: 'out' };
    case 'books_hub': {
      const w = { ...v, driver: d.driver || '' };
      if (d.move === 'driver') return { text: t('integ.acc.ev_hub_in', { ...w, defaultValue: '{{num}}: {{amt}} handed in by {{driver}} sent to {{app}}' }), tone: 'out' };
      if (d.move === 'advance') return { text: t('integ.acc.ev_hub_advance', { ...w, defaultValue: '{{num}}: an advance of {{amt}} to {{driver}} sent to {{app}}' }), tone: 'out' };
      if (d.move === 'opening') return { text: t('integ.acc.ev_hub_opening', { ...w, defaultValue: 'Cash box started: each hub set to its count in {{app}}' }), tone: 'out' };
      if (d.move === 'expense') return { text: t('integ.acc.ev_hub_expense', { ...w, defaultValue: 'Hub expense of {{amt}} sent to {{app}}' }), tone: 'out' };
      if (d.move === 'deposit') return { text: t('integ.acc.ev_hub_deposit', { ...w, defaultValue: 'Bank deposit {{num}} of {{amt}} sent to {{app}}' }), tone: 'out' };
      if (d.move === 'difference') return { text: t('integ.acc.ev_hub_difference', { ...w, defaultValue: 'Counting difference of {{amt}} sent to {{app}}' }), tone: 'out' };
      if (d.move === 'sender') return { text: t('integ.acc.ev_hub_sender', { ...w, defaultValue: '{{num}}: {{amt}} paid back to a sender sent to {{app}}' }), tone: 'out' };
      if (d.move === 'fee') return { text: t('integ.acc.ev_hub_fee', { ...w, defaultValue: 'Fee of {{amt}} paid at the counter ({{num}}) sent to {{app}}' }), tone: 'out' };
      return { text: t('integ.acc.ev_hub_other', { ...w, defaultValue: '{{num}} sent to {{app}}' }), tone: 'out' };
    }
    case 'books_closing': return { text: t('integ.acc.ev_closing', { ...v, driver: d.driver || '', defaultValue: 'Driver closing {{num}} for {{driver}} sent to {{app}}' }), tone: 'out' };
    case 'books_advance': return { text: t('integ.acc.ev_advance', { ...v, driver: d.driver || '', defaultValue: 'Advance {{num}} of {{amt}} to {{driver}} sent to {{app}}' }), tone: 'out' };
    case 'books_fee': return { text: t('integ.acc.ev_fee', { ...v, defaultValue: 'Fee {{num}} of {{amt}} taken out of the cash sent to {{app}}' }), tone: 'out' };
    case 'books_door_paid': return { text: t('integ.acc.ev_door_paid', { ...v, driver: d.driver || '', defaultValue: '{{num}}: {{amt}} paid by card or transfer at the door sent to {{app}}' }), tone: 'out' };
    case 'books_expense': return { text: t('integ.acc.ev_expense', { ...v, driver: d.driver || '', category: t(`driverClosing.category.${d.category}`, d.category || ''),
      defaultValue: 'Driver expense {{num}} sent to {{app}}: {{driver}}, {{category}}, {{amt}}' }), tone: 'out' };
    case 'books_cod_fix': return d.kind === 'driver'
      ? { text: t('integ.acc.ev_cod_fix_driver', { ...v, from: d.from || '', to: d.to || '', defaultValue: '{{num}}: its COD {{amt}} moved from {{from}} to {{to}} in {{app}} (driver changed in Traseallo)' }), tone: 'muted' }
      : { text: t('integ.acc.ev_cod_fix_back', { ...v, defaultValue: '{{num}}: its COD {{amt}} taken out of {{app}} (delivery undone in Traseallo). It goes again when delivered' }), tone: 'muted' };
    case 'books_hub_void': case 'books_closing_void': case 'books_advance_void': case 'books_expense_void': case 'books_payout_void':
      return { text: t('integ.acc.ev_cash_void', { ...v, num: d.number || num, defaultValue: '{{num}} reversed in {{app}} (undone in Traseallo)' }), tone: 'muted' };
    // A shipper payout undone in Traseallo that the app's start counted as paid (Nov 22 2026): corrected by hand
    case 'books_payout_undone_start': return { text: t('integ.acc.ev_payout_undone_start', { ...v, num: d.number || num, amt: Number(d.difference ?? d.amount ?? 0).toFixed(2), merchant: d.merchant || '',
      defaultValue: '{{num}} to {{merchant}} was undone in Traseallo, but {{app}} counted it as paid when it started: add {{amt}} back by hand, or ask Traseallo to make the start again' }), tone: 'bad' };
    case 'books_failed': {
      const why = accError(t, d.code, d.reason, app);
      if (d.what === 'payout') return { text: t('integ.acc.ev_failed_payout', { ...v, why, defaultValue: 'Payout {{num}} did not go to {{app}}: {{why}}' }), tone: 'bad' };
      if (d.what === 'credit note') return { text: t('integ.acc.ev_failed_credit', { ...v, why, defaultValue: 'Credit note {{num}} did not go to {{app}}: {{why}}' }), tone: 'bad' };
      if (d.what === 'payment on') return { text: t('integ.acc.ev_failed_payment', { ...v, why, defaultValue: 'A payment on {{num}} did not go to {{app}}: {{why}}' }), tone: 'bad' };
      if (d.what === 'the void of') return { text: t('integ.acc.ev_failed_void', { ...v, why, defaultValue: 'Could not void {{num}} in {{app}}: {{why}}' }), tone: 'bad' };
      if (d.what === 'invoice') return { text: t('integ.acc.ev_failed_invoice', { ...v, why, defaultValue: 'Invoice {{num}} did not go to {{app}}: {{why}}' }), tone: 'bad' };
      return { text: t('integ.acc.ev_failed_other', { ...v, why, defaultValue: '{{num}} did not go to {{app}}: {{why}}' }), tone: 'bad' };
    }
    case 'check_failed': return { text: t('integ.acc.ev_check_failed', { ...v, why: accError(t, d.code, d.reason, app), defaultValue: 'Could not reach {{app}}: {{why}}' }), tone: 'bad' };
    case 'working_again': return { text: t('integ.acc.ev_working_again', { ...v, defaultValue: '{{app}} answers again' }), tone: 'ok' };
    default: return null;
  }
}

function booksEvent(t, e) {
  const d = e.detail || {};
  const num = e.external_number || d.number || '';
  const amt = Number(d.amount || 0).toFixed(2);
  switch (e.kind) {
    case 'books_authorized': return { text: t('integ.books.ev_authorized', 'Zoho approved Traseallo'), tone: 'ok' };
    case 'books_invoice': return { text: t('integ.books.ev_invoice', { num, defaultValue: 'Invoice {{num}} sent to Zoho Books' }), tone: 'out' };
    case 'books_invoice_updated': return { text: t('integ.books.ev_updated', { num, defaultValue: 'Invoice {{num}} updated in Zoho Books' }), tone: 'out' };
    case 'books_changed_paid': return { text: t('integ.books.ev_changed_paid', { num, defaultValue: '{{num}} changed after it was paid in Zoho Books, so Zoho Books was not changed. Make a credit note, or change it in Zoho Books' }), tone: 'bad' };
    case 'books_void': return { text: t('integ.books.ev_void', { num, defaultValue: 'Invoice {{num}} voided in Zoho Books' }), tone: 'muted' };
    case 'books_credit': return { text: t('integ.books.ev_credit', { num, inv: d.invoice || '', defaultValue: 'Credit note {{num}} sent to Zoho Books, on {{inv}}' }), tone: 'out' };
    case 'books_payment':
      if (d.from_cod) return { text: t('integ.books.ev_payment_cod', { num, amt, payout: d.payout || '', defaultValue: '{{amt}} of fees taken from COD (payout MPAY-{{payout}}) sent on {{num}}' }), tone: 'out' };
      return { text: t('integ.books.ev_payment', { num, amt, defaultValue: 'Payment of {{amt}} on {{num}} sent to Zoho Books' }), tone: 'out' };
    case 'books_place': return { text: t('integ.books.ev_place', { merchant: d.merchant || num, place: d.place || '', defaultValue: '{{merchant}} got the emirate {{place}} in Zoho Books' }), tone: 'muted' };
    case 'books_cod_in': return { text: t('integ.books.ev_cod_in', { num, amt, driver: d.driver || '', defaultValue: '{{num}}: {{amt}} of COD handed in by {{driver}} sent to Zoho Books' }), tone: 'out' };
    case 'books_cod_void': return { text: t('integ.books.ev_cod_void', { num, defaultValue: '{{num}} reversed in Zoho Books (the hand in was voided)' }), tone: 'muted' };
    case 'books_payout': return { text: t('integ.books.ev_payout', { num, merchant: d.merchant || '', cod: Number(d.cod || 0).toFixed(2), fees: Number(d.fees || 0).toFixed(2), paid: Number(d.paid || 0).toFixed(2),
      defaultValue: 'Payout {{num}} to {{merchant}} sent to Zoho Books: COD {{cod}}, fees {{fees}}, paid {{paid}}' }), tone: 'out' };
    // An account per driver and per hub (ZB2c)
    case 'books_cash_start': return { text: t('integ.books.ev_cash_start', { drivers: d.drivers || 0, hubs: d.hubs || 0, defaultValue: 'Opening balances sent to Zoho Books: drivers {{drivers}}, hubs {{hubs}}' }), tone: 'out' };
    case 'books_cod_door': return { text: t('integ.books.ev_cod_door', { amt, driver: d.driver || '', n: d.orders || 0, defaultValue: '{{amt}} of COD taken by {{driver}} sent to Zoho Books (orders: {{n}})' }), tone: 'out' };
    case 'books_hub': {
      const v = { num, amt, driver: d.driver || '' };
      if (d.move === 'driver') return { text: t('integ.books.ev_hub_in', { ...v, defaultValue: '{{num}}: {{amt}} handed in by {{driver}} sent to Zoho Books' }), tone: 'out' };
      if (d.move === 'advance') return { text: t('integ.books.ev_hub_advance', { ...v, defaultValue: '{{num}}: an advance of {{amt}} to {{driver}} sent to Zoho Books' }), tone: 'out' };
      if (d.move === 'opening') return { text: t('integ.books.ev_hub_opening', { ...v, defaultValue: 'Cash box started: each hub set to its count in Zoho Books' }), tone: 'out' };
      return { text: t(`integ.books.ev_hub_${['expense', 'deposit', 'difference', 'sender', 'fee'].includes(d.move) ? d.move : 'other'}`, { ...v,
        defaultValue: { expense: 'Hub expense of {{amt}} sent to Zoho Books', deposit: 'Bank deposit {{num}} of {{amt}} sent to Zoho Books', difference: 'Counting difference of {{amt}} sent to Zoho Books',
          sender: '{{num}}: {{amt}} paid back to a sender sent to Zoho Books', fee: 'Fee of {{amt}} paid at the counter ({{num}}) sent to Zoho Books' }[d.move] || '{{num}} sent to Zoho Books' }), tone: 'out' };
    }
    case 'books_closing': return { text: t('integ.books.ev_closing', { num, driver: d.driver || '', defaultValue: 'Driver closing {{num}} for {{driver}} sent to Zoho Books' }), tone: 'out' };
    case 'books_advance': return { text: t('integ.books.ev_advance', { num, amt, driver: d.driver || '', defaultValue: 'Advance {{num}} of {{amt}} to {{driver}} sent to Zoho Books' }), tone: 'out' };
    case 'books_fee': return { text: t('integ.books.ev_fee', { num, amt, defaultValue: 'Fee {{num}} of {{amt}} taken out of the cash sent to Zoho Books' }), tone: 'out' };
    case 'books_expense': return { text: t('integ.books.ev_expense', { num, amt, driver: d.driver || '', category: t(`driverClosing.category.${d.category}`, d.category || ''),
      defaultValue: 'Driver expense {{num}} sent to Zoho Books: {{driver}}, {{category}}, {{amt}}' }), tone: 'out' };
    case 'books_cod_fix': return d.kind === 'driver'
      ? { text: t('integ.acc.ev_cod_fix_driver', { app: 'Zoho Books', num, amt, from: d.from || '', to: d.to || '', defaultValue: '{{num}}: its COD {{amt}} moved from {{from}} to {{to}} in {{app}} (driver changed in Traseallo)' }), tone: 'muted' }
      : { text: t('integ.acc.ev_cod_fix_back', { app: 'Zoho Books', num, amt, defaultValue: '{{num}}: its COD {{amt}} taken out of {{app}} (delivery undone in Traseallo). It goes again when delivered' }), tone: 'muted' };
    case 'books_hub_void': case 'books_closing_void': case 'books_advance_void': case 'books_expense_void': case 'books_payout_void':
      return { text: t('integ.books.ev_cash_void', { num: d.number || num, defaultValue: '{{num}} reversed in Zoho Books (undone in Traseallo)' }), tone: 'muted' };
    case 'books_payout_undone_start': return { text: t('integ.acc.ev_payout_undone_start', { app: 'Zoho Books', num: d.number || num, amt: Number(d.difference ?? d.amount ?? 0).toFixed(2), merchant: d.merchant || '',
      defaultValue: '{{num}} to {{merchant}} was undone in Traseallo, but {{app}} counted it as paid when it started: add {{amt}} back by hand, or ask Traseallo to make the start again' }), tone: 'bad' };
    case 'books_failed': {
      const why = booksError(t, d.code, d.reason);
      if (['COD hand in', 'the reversal of', 'the opening balances', 'COD at the door', 'hub cash move', 'driver closing', 'advance', 'fee', 'driver expense'].includes(d.what)) return { text: t('integ.books.ev_failed_cod', { num, why, defaultValue: '{{num}} did not go to Zoho Books: {{why}}' }), tone: 'bad' };
      if (d.what === 'payout') return { text: t('integ.books.ev_failed_payout', { num, why, defaultValue: 'Payout {{num}} did not go to Zoho Books: {{why}}' }), tone: 'bad' };
      if (d.what === 'credit note') return { text: t('integ.books.ev_failed_credit', { num, why, defaultValue: 'Credit note {{num}} did not go to Zoho Books: {{why}}' }), tone: 'bad' };
      if (d.what === 'payment on') return { text: t('integ.books.ev_failed_payment', { num, why, defaultValue: 'A payment on {{num}} did not go to Zoho Books: {{why}}' }), tone: 'bad' };
      if (d.what === 'the void of') return { text: t('integ.books.ev_failed_void', { num, why, defaultValue: 'Could not void {{num}} in Zoho Books: {{why}}' }), tone: 'bad' };
      return { text: t('integ.books.ev_failed_invoice', { num, why, defaultValue: 'Invoice {{num}} did not go to Zoho Books: {{why}}' }), tone: 'bad' };
    }
    case 'books_checked': return { text: t('integ.books.ev_checked', { ...booksCounts(t, d), defaultValue: 'Checked now: {{a}}, {{b}}, {{c}} sent' }), tone: 'muted' };
    case 'check_failed': return { text: t('integ.books.ev_check_failed', { why: booksError(t, d.code, d.reason), defaultValue: 'Could not reach Zoho Books: {{why}}' }), tone: 'bad' };
    case 'working_again': return { text: t('integ.books.ev_working_again', 'Zoho Books answers again'), tone: 'ok' };
    default: return null;
  }
}

/**
 * "1 invoice", "2 invoices": the three counts of a check (toast and activity line) and of the setup preview, each in its
 * own plural form, for { a, b, c } of the sentence (Nov 21 2026, seen in the QuickBooks videos: "1 invoices", "1 credit
 * notes", Arabic "1 دفعات"). i18next picks the form by count: _one and _other, Arabic _zero to _many, French one for 0.
 */
export function booksCounts(t, d = {}) {
  const n = (v) => Number(v) || 0;
  return {
    a: t('integ.books.count_invoices', { count: n(d.invoices), defaultValue_one: '{{count}} invoice', defaultValue_other: '{{count}} invoices' }),
    b: t('integ.books.count_payments', { count: n(d.payments), defaultValue_one: '{{count}} payment', defaultValue_other: '{{count}} payments' }),
    c: t('integ.books.count_credits', { count: n(d.credits), defaultValue_one: '{{count}} credit note', defaultValue_other: '{{count}} credit notes' }),
  };
}

/** One activity line: { text, tone }. provider: the connection's (Zoho Books has its own lines) */
export function eventText(t, e, provider = null) {
  if (provider === 'zoho_books') {
    const w = booksEvent(t, e);
    if (w) return w;
  }
  if (provider === 'quickbooks') {
    const w = accEvent(t, e, 'QuickBooks');
    if (w) return w;
  }
  const d = e.detail || {};
  const num = e.external_number || '';
  const ord = e.order_number || d.order_number || '';
  const step = d.step ? t(STEP_KEYS[d.step] || '', STEP_EN[d.step] || d.step) : '';
  const by = d.by || '';
  switch (e.kind) {
    case 'connected':
      if (by === 'salla') return { text: t('integ.ev.salla_linked', 'The store installed Traseallo in Salla and entered the code: linked'), tone: 'ok' };
      return { text: by ? t('integ.ev.connected_by', { by, defaultValue: 'Connected by {{by}}' }) : t('integ.ev.connected', 'Connected'), tone: 'ok' };
    case 'salla_code':
      if (d.again) return { text: by ? t('integ.ev.salla_code_again_by', { by, defaultValue: '{{by}} made a new link code' }) : t('integ.ev.salla_code_again', 'A new link code was made'), tone: 'muted' };
      return { text: by ? t('integ.ev.salla_code_by', { by, defaultValue: '{{by}} made a link code for Salla' }) : t('integ.ev.salla_code', 'A link code was made for Salla'), tone: 'muted' };
    case 'salla_claimed': return { text: t('integ.ev.salla_claimed', 'A Salla store entered the code. Waiting for Salla to confirm the install'), tone: 'wait' };
    case 'salla_fields': return { text: t('integ.ev.salla_fields', 'First shipment from Salla'), tone: 'in' };
    case 'salla_uninstalled': return { text: t('integ.ev.salla_uninstalled', 'The store removed the Traseallo app in Salla'), tone: 'bad' };
    case 'salla_address': return { text: t('integ.ev.salla_address', { num, ord, defaultValue: 'The customer address of {{num}} changed in Salla: check {{ord}}' }), tone: 'bad' };
    case 'order_in':
      if (d.return) return { text: t('integ.ev.return_in', { num, ord, defaultValue: 'Return of {{num}} came in as {{ord}}: pickup from the customer' }), tone: 'in' };
      return { text: t('integ.ev.order_in', { num, ord, defaultValue: 'Order {{num}} came in as {{ord}}' }), tone: 'in' };
    case 'order_waiting': return { text: t('integ.ev.order_waiting', { num, defaultValue: 'Order {{num}} is waiting for your review' }), tone: 'wait' };
    case 'order_failed': return { text: t('integ.ev.order_failed', { num, why: errorText(t, d.code, d.reason), defaultValue: 'Order {{num}} could not be created: {{why}}' }), tone: 'bad' };
    case 'order_skipped': return { text: t('integ.ev.order_skipped', { num, defaultValue: 'Order {{num}} was skipped' }), tone: 'muted' };
    case 'store_cancelled':
      if (d.ours === 'cancelled') return { text: t('integ.ev.cancelled_ours', { num, ord, defaultValue: 'Order {{num}} was cancelled in the store, so {{ord}} was cancelled' }), tone: 'muted' };
      if (d.ours === 'kept') return { text: t('integ.ev.cancelled_kept', { num, ord, defaultValue: 'Order {{num}} was cancelled in the store after {{ord}} was picked up. Nothing was cancelled' }), tone: 'bad' };
      return { text: t('integ.ev.cancelled_waiting', { num, defaultValue: 'Order {{num}} was cancelled in the store' }), tone: 'muted' };
    case 'status_back': return { text: t('integ.ev.status_back', { num, step, defaultValue: 'Sent {{step}} for {{num}} to the store' }), tone: 'out' };
    case 'status_back_failed': return { text: t('integ.ev.status_back_failed', { num, step, why: d.reason || '', defaultValue: 'Could not send {{step}} for {{num}}: {{why}}' }), tone: 'bad' };
    case 'check_failed': return { text: t('integ.ev.check_failed', { why: errorText(t, d.code, d.reason), defaultValue: 'Could not check the store: {{why}}' }), tone: 'bad' };
    case 'working_again': return { text: t('integ.ev.working_again', 'The store answers again'), tone: 'ok' };
    case 'checked': return { text: t('integ.ev.checked', { a: d.created || 0, b: d.waiting || 0, c: d.failed || 0, defaultValue: 'Checked now: {{a}} new, {{b}} waiting, {{c}} failed' }), tone: 'muted' };
    case 'paused': return { text: by ? t('integ.ev.paused_by', { by, defaultValue: '{{by}} paused new orders' }) : t('integ.ev.paused', 'New orders paused'), tone: 'muted' };
    case 'resumed': return { text: by ? t('integ.ev.resumed_by', { by, defaultValue: '{{by}} turned new orders on again' }) : t('integ.ev.resumed', 'New orders on again'), tone: 'ok' };
    case 'settings_changed': return { text: by ? t('integ.ev.settings_changed_by', { by, defaultValue: '{{by}} changed the settings' }) : t('integ.ev.settings_changed', 'Settings changed'), tone: 'muted' };
    case 'key_changed': return { text: by ? t('integ.ev.key_changed_by', { by, defaultValue: '{{by}} changed the key' }) : t('integ.ev.key_changed', 'The key was changed'), tone: 'muted' };
    case 'disconnected': return { text: t('integ.ev.disconnected', 'Disconnected'), tone: 'muted' };
    default: return { text: e.message || e.kind, tone: e.ok ? 'muted' : 'bad' };
  }
}
