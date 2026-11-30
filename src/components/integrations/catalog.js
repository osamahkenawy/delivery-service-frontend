/**
 * The integrations catalogue (Settings › Integrations, Figma 07 · as built `517:17`, docs/integrations-2026-11/PLAN.md).
 * kind: 'store' connects here (I1: Shopify, WooCommerce); 'link' opens a page that exists; 'soon' shows "Coming soon" or
 * "Coming next" with Request (I-D16: honest about what works today). when: a 'soon' that becomes 'store' once the server
 * lists that provider for the company (Salla, I5; Zoho Books, ZB1). icon: a tile with an icon instead of a logo.
 */
import shopifyLogo from '../../assets/integrations/shopify.svg';
import wooLogo from '../../assets/integrations/woocommerce.svg';
import whatsappLogo from '../../assets/integrations/whatsapp.svg';
import sheetsLogo from '../../assets/integrations/google-sheets.svg';
import zapierLogo from '../../assets/integrations/zapier.svg';
import zidLogo from '../../assets/integrations/zid.svg';
import sallaLogo from '../../assets/integrations/salla.svg';
import apiLogo from '../../assets/integrations/api.svg';
// Claude and other AI apps (Traseallo MCP, docs/mcp-2026-11-27): the Claude mark as it is (Anthropic's), on its own tile
import claudeLogo from '../../assets/integrations/claude.svg';
// The accounting apps' own marks (owner, Nov 20 2026): Intuit's green "qb" circle, Zoho's four letters over "Books"
import zohoBooksLogo from '../../assets/integrations/zoho-books.svg';
import quickbooksLogo from '../../assets/integrations/quickbooks.svg';

export const CATEGORIES = ['all', 'stores', 'messages', 'accounting', 'sheets', 'developers'];

export const CATALOG = [
  { id: 'shopify', kind: 'store', cat: 'stores', logo: shopifyLogo, name: 'Shopify',
    descKey: 'integ.cat.shopify', desc: 'Orders flow in; status and tracking go back to the store' },
  { id: 'woocommerce', kind: 'store', cat: 'stores', logo: wooLogo, name: 'WooCommerce',
    descKey: 'integ.cat.woocommerce', desc: 'Orders from WordPress stores; status and tracking go back' },
  { id: 'whatsapp', kind: 'link', cat: 'messages', logo: whatsappLogo, name: 'WhatsApp', to: '/settings?tab=whatsapp',
    descKey: 'integ.cat.whatsapp', desc: 'Customer updates from your own WhatsApp number' },
  // Salla (I5): the store links itself with a code; offered when the server lists it (SALLA_ENABLED). Before that "Contact us"
  // (owner, Nov 15): a company asks and the team turns it on for them
  { id: 'salla', kind: 'soon', when: 'salla', contact: true, cat: 'stores', logo: sallaLogo, name: 'Salla',
    descKey: 'integ.cat.salla', desc: 'Orders in, and you appear as a shipping company in Salla stores' },
  { id: 'zid', kind: 'soon', cat: 'stores', logo: zidLogo, name: 'Zid',
    descKey: 'integ.cat.zid', desc: 'Orders in, and you appear as a shipping company in Zid stores' },
  // Google Sheets (I2): connects here once the server has its Google service key (the server lists 'sheets'), "Coming next" before
  { id: 'sheets', kind: 'soon', next: true, when: 'sheets', cat: 'sheets', logo: sheetsLogo, name: 'Google Sheets',
    descKey: 'integ.cat.sheets', desc: 'A sheet your merchants fill becomes orders every few minutes' },
  // Zoho Books (ZB1, docs/zoho-books-2026-11/PLAN.md): Zoho's own approval screen, then the organization, VAT and account.
  // Offered per company (ZOHO_BOOKS_ENABLED), "Contact us" before; one per company, not counted in the plan's store integrations
  { id: 'zoho_books', kind: 'soon', when: 'zoho_books', contact: true, cat: 'accounting', logo: zohoBooksLogo, name: 'Zoho Books',
    descKey: 'integ.cat.zoho_books', desc: 'Your invoices, payments and credit notes go to Zoho Books by themselves' },
  // QuickBooks Online (QB1, docs/quickbooks-2026-11/PLAN.md): Intuit's own approval screen, then the tax codes and accounts.
  // Offered per company (QUICKBOOKS_ENABLED), "On request" before; one accounting app per company (QuickBooks or Zoho Books)
  { id: 'quickbooks', kind: 'soon', when: 'quickbooks', contact: true, cat: 'accounting', logo: quickbooksLogo, name: 'QuickBooks',
    descKey: 'integ.cat.quickbooks', desc: 'Your invoices, payments and credit notes go to QuickBooks by themselves' },
  // Claude and other AI apps (Traseallo MCP, docs/mcp-2026-11-27): staff and shops ask their own AI app about their orders
  { id: 'ai_apps', kind: 'link', cat: 'developers', logo: claudeLogo, nameKey: 'integ.cat.ai_apps_name', name: 'Claude and AI apps', to: '/integrations/ai-apps',
    descKey: 'integ.cat.ai_apps', desc: 'Ask Claude about your orders, drivers and cash, in your own words.' },
  { id: 'files', kind: 'link', cat: 'sheets', icon: 'files', nameKey: 'integ.cat.files_name', name: 'Excel and CSV files', to: '/bulk-import',
    descKey: 'integ.cat.files', desc: 'Upload a file of orders, match the columns once' },
  { id: 'zapier', kind: 'soon', cat: 'sheets', logo: zapierLogo, name: 'Zapier',
    descKey: 'integ.cat.zapier', desc: 'Link Traseallo to thousands of apps without code' },
  { id: 'api', kind: 'link', cat: 'developers', logo: apiLogo, nameKey: 'integ.cat.api_name', name: 'API and webhooks', to: '/api-keys',
    descKey: 'integ.cat.api', desc: 'Keys, docs and events for your own systems' },
];

export const STORE_PROVIDERS = ['shopify', 'woocommerce'];
/** Connections that are not stores: one per company, not in the plan's store count */
export const ONE_PER_COMPANY = ['zoho_books', 'quickbooks'];
/** The accounting apps: their own page (BooksPage) */
export const BOOKS = ['zoho_books', 'quickbooks'];
export const providerOf = (id) => CATALOG.find((c) => c.id === id) || null;
/** The card's kind for this company: a 'soon' with `when` is a store once GET /store-integrations lists it */
export const kindOf = (c, providers = []) => (c.when && providers.includes(c.when) ? 'store' : c.kind);
