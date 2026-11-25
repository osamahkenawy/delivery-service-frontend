/**
 * importKinds.js — what each import of Operations › Import takes (the server reads the same keys,
 * backend lib/imports.js): columns with the header words that match them, the columns one of which
 * is needed, a template row, the options and how many rows go in one import call.
 *
 * label is the English wording; the page shows imports.<kind>.f.<key> (and .h.<key> for the hint). A hint
 * marked values lists the words to write in the file, shown as they are in every language.
 */

const NAME = ['name', 'full name', 'الاسم'];
const MOBILE = ['phone', 'mobile', 'phone number', 'mobile number', 'mobile no', 'contact number', 'tel', 'telephone', 'whatsapp', 'الهاتف', 'الجوال', 'رقم الهاتف', 'رقم الجوال'];
const EMAIL = ['e-mail', 'email address', 'mail', 'البريد', 'البريد الإلكتروني'];
const NOTES = ['note', 'notes', 'remarks', 'comments', 'ملاحظات'];
const ZONE = ['zone', 'zone name', 'zone id', 'delivery zone'];
const MERCHANT = ['merchant', 'merchant name', 'client', 'client name', 'shop', 'store', 'seller', 'vendor', 'company', 'التاجر', 'العميل', 'المتجر', 'shipper', 'shipper name', 'الشاحن'];

export const IMPORT_KINDS = {
  merchants: {
    batch: 100,     // temporary portal passwords are hashed one by one
    maxRows: 5000,
    oneOf: [['full_name', 'company_name']],
    options: { existing: 'skip', portal: 'none', must_change: true },
    fields: [
      { key: 'full_name', label: 'Contact name', aliases: [...NAME, 'contact', 'contact name', 'contact person', 'owner', 'customer name', 'اسم العميل'] },
      { key: 'company_name', label: 'Company or shop name', aliases: ['company', 'company name', 'shop', 'shop name', 'store', 'store name', 'business', 'business name', 'brand', 'merchant', 'merchant name', 'trade name', 'الشركة', 'المتجر', 'اسم المتجر', 'اسم التاجر'] },
      { key: 'phone', label: 'Mobile number', required: true, aliases: MOBILE },
      { key: 'email', label: 'Email', aliases: EMAIL },
      { key: 'phone_alt', label: 'Second phone', aliases: ['phone 2', 'phone2', 'second phone', 'other phone', 'alternate phone', 'alt phone', 'landline'] },
      { key: 'type', label: 'Type', hint: 'individual, ecommerce, restaurant, corporate, other', values: true, aliases: ['client type', 'merchant type', 'account type'] },
      { key: 'client_category', label: 'Category', hint: 'retail, wholesale, food, logistics, healthcare, tech, other', values: true, aliases: ['category', 'industry', 'sector'] },
      { key: 'address_line1', label: 'Address', aliases: ['address', 'pickup address', 'street', 'address line 1', 'العنوان'] },
      { key: 'address_line2', label: 'Address line 2', aliases: ['address 2', 'building', 'apartment', 'unit', 'flat'] },
      { key: 'area', label: 'Area', aliases: ['district', 'neighbourhood', 'neighborhood', 'community', 'المنطقة', 'الحي'] },
      { key: 'city', label: 'City', aliases: ['town', 'المدينة'] },
      { key: 'emirate', label: 'Emirate or region', aliases: ['emirate', 'state', 'region', 'province', 'governorate', 'الإمارة'] },
      { key: 'latitude', label: 'Latitude', aliases: ['lat'], exact: true },
      { key: 'longitude', label: 'Longitude', aliases: ['lng', 'lon', 'long'], exact: true },
      { key: 'zone', label: 'Zone', aliases: ZONE },
      { key: 'credit_limit', label: 'Credit limit', aliases: ['credit'] },
      { key: 'tax_exempt', label: 'Tax exempt', hint: 'yes, no', values: true, aliases: ['vat exempt', 'no vat'] },
      { key: 'notes', label: 'Notes', aliases: NOTES },
      { key: 'fee_all', label: 'Delivery fee in every zone', aliases: ['delivery fee', 'fee', 'rate', 'delivery rate', 'delivery charge', 'delivery price', 'رسوم التوصيل'] },
    ],
    sample: { full_name: 'Ahmed Ali', company_name: 'Blue Shop', phone: '+971501234567', email: 'orders@blueshop.example', type: 'ecommerce', address_line1: 'Shop 4, Al Wasl Road', area: 'Jumeirah', city: 'Dubai', emirate: 'Dubai', fee_all: '20' },
  },

  drivers: {
    batch: 100,     // each new driver's app login is hashed one by one
    maxRows: 5000,
    options: { existing: 'skip', email_credentials: false },
    fields: [
      { key: 'full_name', label: 'Name', required: true, aliases: [...NAME, 'driver', 'driver name', 'rider', 'rider name', 'courier', 'courier name', 'اسم السائق', 'اسم المندوب'] },
      { key: 'phone', label: 'Mobile number', required: true, aliases: MOBILE },
      { key: 'email', label: 'Email', aliases: EMAIL },
      { key: 'vehicle_type', label: 'Vehicle', hint: 'motorcycle, car, van, truck', values: true, aliases: ['vehicle', 'vehicle type', 'transport', 'المركبة'] },
      { key: 'vehicle_plate', label: 'Plate number', aliases: ['plate', 'plate no', 'number plate', 'registration', 'رقم اللوحة'] },
      { key: 'vehicle_model', label: 'Vehicle model', aliases: ['model', 'make'] },
      { key: 'vehicle_color', label: 'Vehicle colour', aliases: ['color', 'colour', 'vehicle color'] },
      { key: 'national_id', label: 'National ID', aliases: ['emirates id', 'id number', 'iqama', 'passport', 'الهوية'] },
      { key: 'license_number', label: 'Licence number', aliases: ['license', 'licence', 'license number', 'driving license', 'driving licence', 'الرخصة'] },
      { key: 'zone', label: 'Zone', aliases: ZONE },
      { key: 'joined_at', label: 'Joined on', date: true, aliases: ['joined', 'join date', 'joining date', 'start date', 'hire date', 'hired on'] },
      { key: 'pay_type', label: 'Commission type', hint: 'fixed, percent', values: true, aliases: ['commission type', 'pay type'] },
      { key: 'pay_rate', label: 'Commission per delivery', aliases: ['commission', 'per delivery', 'delivery commission', 'pay rate', 'rate per delivery'] },
      { key: 'pay_pickup', label: 'Commission per pickup', aliases: ['pickup commission', 'per pickup', 'pickup rate'] },
      { key: 'notes', label: 'Notes', aliases: NOTES },
    ],
    sample: { full_name: 'Sami Khan', phone: '+971551234567', vehicle_type: 'motorcycle', vehicle_plate: 'DXB 12345', joined_at: '2025-03-01', pay_type: 'fixed', pay_rate: '7', pay_pickup: '3' },
  },

  history: {
    batch: 250,
    maxRows: 20000, // checked 5,000 at a time
    adminOnly: true,
    options: {},
    fields: [
      { key: 'reference', label: 'Order number in your previous system', aliases: ['order number', 'order no', 'order id', 'reference', 'ref', 'awb', 'awb number', 'tracking number', 'waybill', 'shipment number', 'رقم الطلب', 'رقم الشحنة'] },
      { key: 'status', label: 'Status', required: true, hint: 'delivered, failed, returned, cancelled', values: true, aliases: ['order status', 'delivery status', 'state', 'الحالة'] },
      { key: 'created_at', label: 'Order date', date: true, aliases: ['date', 'created', 'created at', 'created on', 'order date', 'booking date', 'التاريخ'] },
      { key: 'status_at', label: 'Finished on', hint: 'when it was delivered, failed, returned or cancelled', date: true, aliases: ['delivered at', 'delivered on', 'delivery date', 'completed at', 'completed on', 'closed at', 'status date'] },
      { key: 'merchant', label: 'Shipper', hint: 'name, mobile number, email or ID', aliases: MERCHANT },
      { key: 'driver', label: 'Driver', hint: 'name, mobile number or ID', aliases: ['driver', 'driver name', 'rider', 'courier', 'delivered by', 'السائق', 'المندوب'] },
      { key: 'zone', label: 'Zone', hint: 'name or ID', aliases: ZONE },
      { key: 'recipient_name', label: 'Recipient name', required: true, aliases: ['recipient', 'customer', 'customer name', 'consignee', 'consignee name', 'receiver', 'receiver name', 'name', 'اسم المستلم'] },
      { key: 'recipient_phone', label: 'Recipient phone', required: true, aliases: ['customer phone', 'customer mobile', 'consignee phone', 'receiver phone', 'phone', 'mobile', 'هاتف المستلم'] },
      { key: 'recipient_address', label: 'Recipient address', required: true, aliases: ['address', 'delivery address', 'customer address', 'consignee address', 'عنوان المستلم', 'العنوان'] },
      { key: 'recipient_area', label: 'Area', aliases: ['area', 'district', 'المنطقة'] },
      { key: 'recipient_emirate', label: 'Emirate or city', aliases: ['emirate', 'city', 'region', 'المدينة', 'الإمارة'] },
      { key: 'sender_name', label: 'Sender name', aliases: ['sender', 'pickup name', 'shipper', 'shipper name'] },
      { key: 'sender_phone', label: 'Sender phone', aliases: ['pickup phone', 'shipper phone'] },
      { key: 'sender_address', label: 'Sender address', aliases: ['pickup address', 'shipper address'] },
      { key: 'payment_method', label: 'Payment', hint: 'cod, prepaid, credit, card, payment link, bank transfer', values: true, aliases: ['payment', 'payment type', 'payment method', 'الدفع'] },
      { key: 'cod_amount', label: 'Cash on delivery amount', aliases: ['cod', 'cod amount', 'cash on delivery', 'collect amount', 'amount to collect', 'cod value'] },
      { key: 'delivery_fee', label: 'Delivery fee', aliases: ['fee', 'delivery charge', 'shipping fee', 'shipping charge', 'rate', 'رسوم التوصيل'] },
      { key: 'weight_kg', label: 'Weight (kg)', aliases: ['weight', 'kg'] },
      { key: 'description', label: 'Description', aliases: ['contents', 'item', 'items', 'goods'] },
      { key: 'failure_reason', label: 'Why it failed or came back', aliases: ['failure reason', 'fail reason', 'reason', 'return reason'] },
      { key: 'notes', label: 'Notes', aliases: NOTES },
    ],
    sample: { reference: 'A10023', status: 'delivered', created_at: '2026-10-01 10:30', status_at: '2026-10-01 16:05', merchant: 'Blue Shop', driver: 'Sami Khan', recipient_name: 'Mona Saeed', recipient_phone: '+971509876543', recipient_address: 'Villa 12, Street 5, Al Barsha', recipient_emirate: 'Dubai', payment_method: 'cod', cod_amount: '150', delivery_fee: '20' },
  },

  balances: {
    batch: 250,
    maxRows: 5000,
    adminOnly: true,
    oneOf: [['amount', 'owed_to_merchant', 'merchant_owes']],
    options: { existing: 'skip' },
    fields: [
      { key: 'merchant', label: 'Shipper', required: true, hint: 'name, mobile number, email or ID', aliases: MERCHANT },
      { key: 'amount', label: 'Balance', hint: 'plus: you owe the merchant; minus: the merchant owes you', aliases: ['balance', 'amount', 'opening balance', 'closing balance', 'net', 'الرصيد'] },
      { key: 'owed_to_merchant', label: 'You owe the merchant', aliases: ['owed to merchant', 'due to merchant', 'payable', 'to pay'] },
      { key: 'merchant_owes', label: 'The merchant owes you', aliases: ['merchant owes', 'due from merchant', 'receivable', 'to collect'] },
      { key: 'date', label: 'Balance on', hint: 'leave empty for today', date: true, aliases: ['date', 'as of', 'as at', 'balance date', 'التاريخ'] },
      { key: 'notes', label: 'Note', aliases: [...NOTES, 'description', 'memo'] },
    ],
    sample: { merchant: 'Blue Shop', amount: '1250.50', date: '2026-10-31', notes: 'Closing balance in the previous system' },
  },
};

/** Merchants: a "delivery fee" column per zone, next to the fee in every zone */
export const zoneFeeField = (zone) => ({
  key: `fee_zone_${zone.id}`, zoneName: zone.name, label: `Delivery fee: ${zone.name}`,
  aliases: [`fee ${zone.name}`, `${zone.name} fee`, `delivery fee ${zone.name}`, `${zone.name} delivery fee`, `rate ${zone.name}`, `${zone.name} rate`],
});

/** A file that can't be read (lib/sheets.js SheetError codes) */
export const FILE_ERRORS = {
  FORMAT: 'Choose a CSV or Excel (.xlsx) file.',
  XLS: 'This is an old Excel file (.xls) or a password protected one. Save it as .xlsx or CSV and choose it again.',
  TOO_BIG: 'This file is larger than 30 MB. Split it into smaller files.',
  READ_FAILED: 'Could not read this file. Save it again as .xlsx or CSV and try once more.',
  EMPTY: 'This file has no rows: it needs a row of column names and at least one row below it.',
};
