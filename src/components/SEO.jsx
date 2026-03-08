import { Helmet } from 'react-helmet-async';

/**
 * SEO Component for Traseallo Delivery Management System
 * Provides comprehensive SEO meta tags for all pages
 * Built by Trasealla Solutions — UAE
 * 
 * Only the landing/login page is indexed by Google.
 * All other pages are private application pages (noindex).
 */

const defaultSEO = {
  siteName: 'Traseallo',
  siteUrl: 'https://app.traseallo.com',
  defaultTitle: 'Traseallo - Smart Delivery Management System | Trasealla Solutions',
  defaultDescription: 'Traseallo is a powerful delivery management platform for courier, logistics, and last-mile delivery businesses. Real-time tracking, automated dispatch, driver management, COD handling, and multi-tenant support. Built by Trasealla Solutions in the UAE.',
  defaultImage: 'https://app.traseallo.com/assets/images/traseallo-delivery-dashboard.png',
  twitterHandle: '@traseallo',
  author: 'Trasealla Solutions',
  keywords: 'Traseallo, Trasealla Solutions, delivery management system, courier management, last mile delivery, delivery tracking, dispatch management, driver management, logistics software, delivery UAE, fleet management, COD management'
};

/**
 * SEO Page configurations for Traseallo Delivery Management
 * Only login/landing page is public. All others are noindex.
 */
export const seoConfig = {
  // ── PUBLIC PAGES ──────────────────────────────────────
  landing: {
    title: 'Traseallo - Smart Delivery Management System | Trasealla Solutions',
    description: 'Streamline your delivery operations with Traseallo. Real-time tracking, automated dispatch, driver management, COD handling, and powerful analytics for courier and logistics businesses in the UAE. Start today.',
    keywords: 'Traseallo, Trasealla Solutions, delivery management system, courier software, last mile delivery UAE, delivery tracking, dispatch management, driver management, COD management, logistics software Dubai, fleet management, shipment tracking, delivery analytics, multi-tenant delivery, e-commerce delivery, same day delivery, route optimization, delivery automation',
    image: 'https://app.traseallo.com/assets/images/traseallo-delivery-dashboard.png',
    isPublic: true
  },

  // ── AUTH PAGES ────────────────────────────────────────
  login: {
    title: 'Login - Traseallo Delivery Management',
    description: 'Sign in to your Traseallo delivery management dashboard.',
    isPublic: false
  },
  register: {
    title: 'Register - Traseallo Delivery Management',
    description: 'Create your Traseallo account and start managing deliveries.',
    isPublic: false
  },

  // ── MAIN ──────────────────────────────────────────────
  dashboard: {
    title: 'Dashboard - Traseallo',
    description: 'Your delivery operations dashboard with live metrics, order stats, and driver overview.',
    isPublic: false
  },

  // ── OPERATIONS ────────────────────────────────────────
  orders: {
    title: 'Orders - Traseallo',
    description: 'Manage all delivery orders — create, track, assign, and update shipment statuses.',
    isPublic: false
  },
  orderDetail: {
    title: 'Order Details - Traseallo',
    description: 'View full order details including timeline, driver assignment, and delivery proof.',
    isPublic: false
  },
  clients: {
    title: 'Clients - Traseallo',
    description: 'Manage your client accounts, addresses, and order history.',
    isPublic: false
  },
  drivers: {
    title: 'Drivers - Traseallo',
    description: 'Manage drivers — availability, assignments, performance, and ratings.',
    isPublic: false
  },
  dispatch: {
    title: 'Dispatch Board - Traseallo',
    description: 'Real-time dispatch board for assigning orders to available drivers.',
    isPublic: false
  },
  liveMap: {
    title: 'Live Map - Traseallo',
    description: 'Real-time GPS tracking of all active drivers and deliveries on a live map.',
    isPublic: false
  },
  tracking: {
    title: 'Shipment Tracking - Traseallo',
    description: 'Track any shipment by tracking number or barcode.',
    isPublic: false
  },
  barcode: {
    title: 'Barcode Scanner - Traseallo',
    description: 'Scan and process delivery barcodes for fast order lookup and status updates.',
    isPublic: false
  },
  bulkImport: {
    title: 'Bulk Import - Traseallo',
    description: 'Import orders in bulk via CSV or Excel for batch processing.',
    isPublic: false
  },
  returns: {
    title: 'Returns - Traseallo',
    description: 'Manage return shipments and reverse logistics.',
    isPublic: false
  },

  // ── DRIVER TOOLS ──────────────────────────────────────
  driverOrders: {
    title: 'My Deliveries - Traseallo',
    description: 'View and manage your assigned delivery orders.',
    isPublic: false
  },
  driverScan: {
    title: 'Scan Shipment - Traseallo',
    description: 'Scan barcodes to update shipment status on the go.',
    isPublic: false
  },

  // ── CONFIG ────────────────────────────────────────────
  zones: {
    title: 'Delivery Zones - Traseallo',
    description: 'Configure delivery zones, areas, and coverage regions.',
    isPublic: false
  },
  pricing: {
    title: 'Pricing Configuration - Traseallo',
    description: 'Set up delivery pricing rules, zone-based rates, and weight tiers.',
    isPublic: false
  },

  // ── FINANCE ───────────────────────────────────────────
  wallet: {
    title: 'Wallet - Traseallo',
    description: 'Manage wallet balances, top-ups, and transaction history.',
    isPublic: false
  },
  invoices: {
    title: 'Invoices - Traseallo',
    description: 'View and manage delivery invoices and billing.',
    isPublic: false
  },
  cod: {
    title: 'COD Management - Traseallo',
    description: 'Track cash-on-delivery collections, settlements, and driver balances.',
    isPublic: false
  },

  // ── ANALYTICS ─────────────────────────────────────────
  reports: {
    title: 'Reports - Traseallo',
    description: 'Delivery analytics — order volume, success rate, driver performance, and revenue reports.',
    isPublic: false
  },
  performance: {
    title: 'Performance - Traseallo',
    description: 'Driver and delivery performance metrics and leaderboards.',
    isPublic: false
  },

  // ── SYSTEM ────────────────────────────────────────────
  notifications: {
    title: 'Notifications - Traseallo',
    description: 'View system notifications, alerts, and updates.',
    isPublic: false
  },
  settings: {
    title: 'Settings - Traseallo',
    description: 'Configure your account, company profile, and system preferences.',
    isPublic: false
  },
  integrations: {
    title: 'Integrations - Traseallo',
    description: 'Connect Traseallo with e-commerce platforms, ERPs, and third-party services.',
    isPublic: false
  },

  // ── SUPER ADMIN ───────────────────────────────────────
  superAdminLogin: {
    title: 'Admin Login - Traseallo',
    description: 'Super admin login.',
    isPublic: false
  },
  superAdminDashboard: {
    title: 'Admin Dashboard - Traseallo',
    description: 'Super admin platform overview and tenant management.',
    isPublic: false
  },
  superAdminTenants: {
    title: 'Tenants - Traseallo',
    description: 'Manage tenant accounts across the platform.',
    isPublic: false
  },
  superAdminTenantDetail: {
    title: 'Tenant Detail - Traseallo',
    description: 'View and manage individual tenant details.',
    isPublic: false
  }
};

/**
 * SEO Component
 * @param {Object} props
 * @param {string} props.page - Page identifier from seoConfig
 * @param {string} props.title - Custom title override
 * @param {string} props.description - Custom description override
 * @param {boolean} props.noindex - Force noindex
 */
export default function SEO({
  page,
  title,
  description,
  keywords,
  image,
  url,
  noindex,
  structuredData
}) {
  const pageConfig = seoConfig[page] || {};
  
  const finalTitle = title || pageConfig.title || defaultSEO.defaultTitle;
  const finalDescription = description || pageConfig.description || defaultSEO.defaultDescription;
  const finalKeywords = keywords || pageConfig.keywords || defaultSEO.keywords;
  const finalImage = image || pageConfig.image || defaultSEO.defaultImage;
  const finalUrl = url || `${defaultSEO.siteUrl}${window.location.pathname}`;
  
  // Only landing page is indexed; everything else is noindex
  const shouldNoindex = noindex !== undefined ? noindex : (pageConfig.isPublic === false);
  const robotsContent = shouldNoindex ? 'noindex, nofollow' : 'index, follow';

  return (
    <Helmet>
      <title>{finalTitle}</title>
      <meta name="description" content={finalDescription} />
      <meta name="keywords" content={finalKeywords} />
      <meta name="author" content={defaultSEO.author} />
      <meta name="robots" content={robotsContent} />
      
      <link rel="canonical" href={finalUrl} />
      
      <meta property="og:type" content="website" />
      <meta property="og:url" content={finalUrl} />
      <meta property="og:title" content={finalTitle} />
      <meta property="og:description" content={finalDescription} />
      <meta property="og:image" content={finalImage} />
      <meta property="og:site_name" content={defaultSEO.siteName} />
      
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={finalTitle} />
      <meta name="twitter:description" content={finalDescription} />
      <meta name="twitter:image" content={finalImage} />
      <meta name="twitter:site" content={defaultSEO.twitterHandle} />
      
      {structuredData && (
        <script type="application/ld+json">
          {JSON.stringify(structuredData)}
        </script>
      )}
    </Helmet>
  );
}
