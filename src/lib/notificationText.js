/**
 * notificationText: the bell's notifications in the reader's language (owner, Nov 14 2026: "notifications is not in
 * arabic or any language").
 *
 * The backend writes each team notification once, in English (lib/notify.js, acceptance-timeout.js,
 * delivery-delay-checker.js, order-lifecycle.js, cod-cash.js, cash-limit.js, driver-join.js, driver-ratings.js,
 * driver-zones.js, routes/driver-app.js). This file knows each of those English sentences, pulls out the names,
 * order numbers and amounts, and shows the sentence through i18n (keys notifText.*), so notifications already in the
 * bell change language too. Anything it does not know shows as written: support tickets and merchant sign ups are
 * written in the reader's language already. In English it returns the stored text unchanged.
 */

// Words the backend puts in when a name is missing
const WORDS = {
  'A driver': 'a_driver',
  'the driver': 'the_driver',
  'Unassigned driver': 'no_driver',
  'the pickup driver': 'the_pickup_driver',
};
const nameOf = (s, t) => {
  const v = String(s ?? '').trim();
  if (!v) return t('notifText.word.the_driver', 'the driver');
  return WORDS[v] ? t(`notifText.word.${WORDS[v]}`, v) : v;
};

/* Titles: [pattern, key, English, param names] */
const TITLES = [
  [/^Order auto-unassigned$/, 'auto_unassigned', 'Order auto-unassigned'],
  [/^Delivery Delay Alert$/, 'delay_alert', 'Delivery Delay Alert'],
  [/^Driver Assigned$/, 'driver_assigned', 'Driver Assigned'],
  [/^Needs a delivery driver$/, 'needs_driver', 'Needs a delivery driver'],
  [/^Pickup failed$/, 'pickup_failed', 'Pickup failed'],
  [/^Driver has no zone$/, 'no_zone', 'Driver has no zone'],
  [/^Order Picked Up$/, 'picked_up', 'Order Picked Up'],
  [/^Order In Transit$/, 'in_transit', 'Order In Transit'],
  [/^Out for Delivery$/, 'out_for_delivery', 'Out for Delivery'],
  [/^Order Delivered$/, 'delivered', 'Order Delivered'],
  [/^Delivery Failed$/, 'failed', 'Delivery Failed'],
  [/^Order Returned$/, 'returned', 'Order Returned'],
  [/^Order Cancelled$/, 'cancelled', 'Order Cancelled'],
  [/^Driver over the cash limit$/, 'over_limit', 'Driver over the cash limit'],
  [/^No cash collected on delivery$/, 'no_cash', 'No cash collected on delivery'],
  [/^Cash short on delivery$/, 'cash_short', 'Cash short on delivery'],
  [/^A driver deleted their account$/, 'deleted_account', 'A driver deleted their account'],
  [/^(.+) wants to join as a driver$/s, 'wants_join', '{{name}} wants to join as a driver', ['name']],
  [/^(.+) got a (\d+) star rating$/s, 'rating', '{{name}} got a {{stars}} star rating', ['name', 'stars']],
  // Store integrations (release I1, lib/integrations/engine.js alertAdmins)
  [/^Integration needs attention$/, 'integ_attention', 'Integration needs attention'],
  [/^Store connected$/, 'integ_connected', 'Store connected'],
];

/* Delay details (delivery-delay-checker.js), with "(pickup by …)" when the pickup driver is late */
const DETAILS = [
  [/^Past estimated delivery time$/, 'past_estimated', 'Past estimated delivery time'],
  [/^Past scheduled delivery time$/, 'past_scheduled', 'Past scheduled delivery time'],
  [/^Assigned (\d+)h ago — not yet picked up$/, 'not_picked', 'Assigned {{h}}h ago, not picked up yet', ['h']],
  [/^In transit for (\d+)h — not yet delivered$/, 'not_delivered', 'In transit for {{h}}h, not delivered yet', ['h']],
];
function detailText(raw, t) {
  let s = String(raw ?? '').trim();
  let by = null;
  const m = s.match(/^(.*) \(pickup by (.+)\)$/s);
  if (m) { s = m[1]; by = m[2]; }
  let out = s;
  for (const [rx, key, def, names = []] of DETAILS) {
    const g = s.match(rx);
    if (!g) continue;
    const p = {};
    names.forEach((k, i) => { p[k] = g[i + 1]; });
    out = t(`notifText.detail.${key}`, { ...p, defaultValue: def });
    break;
  }
  return by == null ? out : t('notifText.detail.pickup_by', { detail: out, name: nameOf(by, t), defaultValue: '{{detail}} (pickup by {{name}})' });
}

/* Bodies: [pattern, key, English, param names, only for these title keys (optional)]. Names in params called
   driver or name go through nameOf; detail goes through detailText. */
const BODIES = [
  [/^Order (\S+) was unassigned from (.*): not accepted on its delivery day \((.+)\)$/s, 'unassigned_day',
    'Order {{n}} was unassigned from {{driver}}: not accepted on its delivery day ({{day}})', ['n', 'driver', 'day']],
  [/^Order (\S+) was unassigned from (.*) — no response within (\d+) min$/s, 'unassigned_timeout',
    'Order {{n}} was unassigned from {{driver}}: no answer within {{min}} min', ['n', 'driver', 'min']],
  [/^Order (\S+) — (.*?): (.+)$/s, 'delay', 'Order {{n}}, {{driver}}: {{detail}}', ['n', 'driver', 'detail'], ['delay_alert']],
  [/^(.*) assigned to order (\S+)$/s, 'driver_assigned', '{{driver}} assigned to order {{n}}', ['driver', 'n'], ['driver_assigned']],
  [/^Order (\S+) was picked up by (.+) and has no delivery driver yet$/s, 'needs_driver_by',
    'Order {{n}} was picked up by {{name}} and has no delivery driver yet', ['n', 'name']],
  [/^Order (\S+) was picked up and has no delivery driver yet$/s, 'needs_driver',
    'Order {{n}} was picked up and has no delivery driver yet', ['n']],
  [/^(.+) finished a cover, but the zone they came from is no longer active\. Choose a new zone on the Drivers page\.$/s, 'no_zone',
    '{{name}} finished a cover, but the zone they came from is no longer active. Choose a new zone on the Drivers page.', ['name']],
  [/^(.*) picked up (\S+)\.$/s, 'picked_up', '{{driver}} picked up {{n}}.', ['driver', 'n'], ['picked_up']],
  [/^(\S+) is in transit\.$/s, 'in_transit', '{{n}} is in transit.', ['n'], ['in_transit']],
  [/^(.*) is out delivering (\S+)\.$/s, 'out_for_delivery', '{{driver}} is out delivering {{n}}.', ['driver', 'n'], ['out_for_delivery']],
  [/^(.*) delivered (\S+)\.$/s, 'delivered', '{{driver}} delivered {{n}}.', ['driver', 'n'], ['delivered']],
  [/^(.*) marked (\S+) as failed\.$/s, 'failed', '{{driver}} marked {{n}} as failed.', ['driver', 'n'], ['failed']],
  [/^(\S+) returned by (.*)\.$/s, 'returned', '{{n}} returned by {{driver}}.', ['n', 'driver'], ['returned']],
  [/^(\S+) was cancelled\.$/s, 'cancelled', '{{n}} was cancelled.', ['n'], ['cancelled']],
  [/^(.+) holds (.+), over the (.+) limit\. Collect the cash in Cashflow › Driver cash\.$/s, 'over_limit',
    '{{driver}} holds {{amount}}, over the {{limit}} limit. Collect the cash in Cashflow › Driver cash.', ['driver', 'amount', 'limit']],
  [/^Order (\S+): (.+) collected no cash \((.+) due\)\. It is in Wallet › COD Uncollected\.$/s, 'no_cash',
    'Order {{n}}: {{driver}} collected no cash ({{due}} due). It is in Wallet › COD Uncollected.', ['n', 'driver', 'due']],
  [/^Order (\S+): (.+) collected (.+) of (.+) \((.+) short\)\.$/s, 'cash_short',
    'Order {{n}}: {{driver}} collected {{got}} of {{due}} ({{short}} short).', ['n', 'driver', 'got', 'due', 'short']],
  [/^(\d+) of (\d+) papers$/, 'join_papers', '{{a}} of {{b}} papers', ['a', 'b'], ['wants_join']],
  [/^Order (\S+): "(.*)"$/s, 'rating_comment', 'Order {{n}}: "{{comment}}"', ['n', 'comment'], ['rating']],
  [/^Order (\S+)$/, 'rating_order', 'Order {{n}}', ['n'], ['rating']],
  [/^Order (\S+): (.+)$/s, 'pickup_failed', 'Order {{n}}: {{why}}', ['n', 'why'], ['pickup_failed']],
  [/^(Shopify|WooCommerce|Salla|Google Sheets) (.+): order (\S+) was cancelled in the store after (\S+) was picked up\.$/s, 'integ_cancel_after',
    '{{app}} {{store}}: order {{num}} was cancelled in the store after {{ord}} was picked up.', ['app', 'store', 'num', 'ord'], ['integ_attention']],
  [/^(Shopify|WooCommerce|Salla|Google Sheets|Zoho Books) (.+?): (.+)\. Open the integration to fix it\.$/s, 'integ_check',
    '{{app}} {{store}}: {{why}}. Open the integration to fix it.', ['app', 'store', 'why'], ['integ_attention']],
  [/^(Salla) (.+): connected\. New shipments will come in as orders\.$/s, 'integ_connected',
    '{{app}} {{store}}: connected. New shipments will come in as orders.', ['app', 'store'], ['integ_connected']],
];

/* The store errors of lib/integrations/http.js, as the integration alert quotes them */
const STORE_WHY = {
  'The store refused the key': 'auth', 'The key is missing a permission': 'forbidden', 'Nothing found at this store address': 'not_found',
  'The store did not answer in time': 'network', 'The store asked us to slow down': 'rate', 'the last checks failed': 'failed',
  // Salla (I5)
  'the store removed the Traseallo app in Salla': 'salla_removed', 'The store removed the Traseallo app in Salla': 'salla_removed',
  'The Traseallo app is not installed in this Salla store': 'salla_removed',
  'Salla refused to renew the access. Install the app again in the store': 'salla_auth',
  // Google Sheets (I2)
  'Traseallo cannot open or edit this sheet. Share it with Traseallo as Editor': 'sheets_share',
  // Zoho Books (ZB1, lib/integrations/zoho-books.js WORDS)
  'Zoho Books refused the connection. Connect it again': 'books_auth',
  'Zoho Books refused: the Zoho user has no permission for this': 'books_forbidden',
  'Zoho Books asked us to slow down (the API limit of your Zoho plan). Sending goes on by itself later': 'books_rate',
  'Zoho Books had a problem. Sending goes on by itself later': 'books_down',
  'Zoho Books could not be reached. Sending goes on by itself later': 'books_network',
  // QuickBooks (QB1, lib/integrations/quickbooks.js WORDS)
  'QuickBooks refused the connection. Connect it again': 'qb_auth',
  'QuickBooks refused: the QuickBooks user has no permission for this, or the QuickBooks subscription has ended': 'qb_forbidden',
  'QuickBooks asked us to slow down. Sending goes on by itself later': 'qb_rate',
  'QuickBooks had a problem. Sending goes on by itself later': 'qb_down',
  'QuickBooks could not be reached. Sending goes on by itself later': 'qb_network',
};

const DELETED = /^(.+) \(driver #(.+?)\) deleted their account in the driver app\. Their personal details were removed; their orders, earnings and COD records are kept under "(.+)"\.(?: (\d+) active orders? (?:is|are) still assigned to them and needs? reassigning\.)?$/s;

function bodyText(body, titleKey, t) {
  const d = body.match(DELETED);
  if (d) {
    const main = t('notifText.body.deleted_account', { name: nameOf(d[1], t), id: d[2], label: d[3],
      defaultValue: '{{name}} (driver #{{id}}) deleted their account in the driver app. Their personal details were removed; their orders, earnings and COD records are kept under "{{label}}".' });
    if (!d[4]) return main;
    const k = Number(d[4]);
    const more = k === 1
      ? t('notifText.body.deleted_active_one', '1 active order is still assigned to them and needs reassigning.')
      : t('notifText.body.deleted_active_many', { k, defaultValue: '{{k}} active orders are still assigned to them and need reassigning.' });
    return `${main} ${more}`;
  }
  for (const [rx, key, def, names = [], onlyFor] of BODIES) {
    if (onlyFor && !onlyFor.includes(titleKey)) continue;
    const g = body.match(rx);
    if (!g) continue;
    const p = {};
    names.forEach((k, i) => {
      const v = g[i + 1];
      if (k === 'driver' || k === 'name') p[k] = nameOf(v, t);
      else if (k === 'detail') p[k] = detailText(v, t);
      else if (k === 'why' && key === 'integ_check') p[k] = STORE_WHY[v] ? t(`notifText.why.${STORE_WHY[v]}`, v) : v;
      else p[k] = v;
    });
    return t(`notifText.body.${key}`, { ...p, defaultValue: def, interpolation: { escapeValue: false } });
  }
  return null;
}

/** { title, body } of a bell notification in the reader's language; the stored text when it is English or unknown */
export function notificationText(n, t, lang = 'en') {
  const title = String(n?.title ?? '');
  const body = String(n?.body ?? '');
  if (!lang || String(lang).toLowerCase().startsWith('en')) return { title, body };
  let titleKey = null;
  let outTitle = title;
  for (const [rx, key, def, names = []] of TITLES) {
    const g = title.match(rx);
    if (!g) continue;
    titleKey = key;
    const p = {};
    names.forEach((k, i) => { p[k] = k === 'name' ? nameOf(g[i + 1], t) : g[i + 1]; });
    outTitle = t(`notifText.title.${key}`, { ...p, defaultValue: def, interpolation: { escapeValue: false } });
    break;
  }
  const outBody = bodyText(body, titleKey, t);
  return { title: outTitle, body: outBody ?? body };
}
