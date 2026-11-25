/**
 * Settings' menu: the sections on the Settings page, each showing one or more of its tabs ("leaves", each with its
 * own address, ?tab=<leaf>). Release 1.5f (owner, Nov 10: "the settings looks horrible and a lot of data and details
 * it makes the tenant not able to use"): the Overview of 12 cards is gone, and the menu keeps only what is on this
 * page. Areas, Prices, Warehouses, Notifications and Integrations are pages of their own, in the row of tabs above.
 * The old tab names stay valid (?tab=subscription from Stripe and billing emails, ?tab=whatsapp, …); an unknown one
 * opens Company and country.
 */
export const SECTIONS = [
  { id: 'company', leaves: ['general'] },
  { id: 'orders', leaves: ['delivery', 'statuses', 'categories'] },
  { id: 'messages', leaves: ['notifications', 'whatsapp', 'wa_messages'] }, // wa_messages: release T, each WhatsApp message in any language
  { id: 'money', leaves: ['money'] },
  { id: 'team', leaves: ['users', 'roles'] },
  { id: 'automation', leaves: ['automation'] },
  { id: 'labels', leaves: ['labels'] },
  { id: 'plan', leaves: ['subscription'] },
];

/** Setup pages of their own (the tabs above Settings): the search finds them */
export const PAGES = { warehouses: '/warehouses', areas: '/zones', pricing: '/pricing', integrations: '/integrations' };

export const LEAVES = SECTIONS.flatMap(s => s.leaves);
export const DEFAULT_LEAF = 'general';
/** The section a leaf (or a section id) belongs to */
export const sectionOf = (key) => SECTIONS.find(s => s.id === key || s.leaves.includes(key)) || null;
