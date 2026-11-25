/* The one file a company sends a shipper's developer (docs/shipper-api-2026-11-23): everything to connect the shipper's
   own system (store, ERP, website) to the company through the API, in English or Arabic. A self contained HTML page:
   the API address, the shipper's key (when it was just made), what to send and what never to send, examples in curl,
   JavaScript and PHP, the order steps, status updates and their signature, errors, and a Postman collection inside.
   Facts follow the backend: routes/api-v1.js, lib/api-order.js, lib/shipper-keys.js, lib/webhook-dispatcher.js. */

const ORDER_TYPES = ['standard', 'express', 'same_day', 'scheduled', 'return'];
const CATEGORIES = ['parcel', 'document', 'food', 'grocery', 'medicine', 'electronics', 'fragile', 'other'];
const PAY_METHODS = ['cod', 'prepaid', 'credit', 'wallet', 'card', 'payment_link', 'bank_transfer'];
export const SHIPPER_EVENTS = [
  'order.created', 'order.confirmed', 'order.pickup_assigned', 'order.assigned', 'order.picked_up', 'order.in_transit',
  'order.delivery_assigned', 'order.out_for_delivery', 'order.delivered', 'order.failed', 'order.returned',
  'order.cancelled', 'driver.assigned',
];
/** What a new shipper endpoint listens to unless the admin picks otherwise: the steps a store tells its customer */
export const DEFAULT_SHIPPER_EVENTS = ['order.confirmed', 'order.picked_up', 'order.out_for_delivery', 'order.delivered', 'order.failed', 'order.returned', 'order.cancelled'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Example values that look like the company's own country */
function sample(country) {
  const c = String(country || '').toLowerCase();
  if (c.includes('saudi') || c === 'sa' || c === 'ksa') {
    return { phone: '+966501234567', name: 'Sara Ali', address: 'Building 12, King Fahd Road, Al Olaya', area: 'Al Olaya', region: 'Riyadh', lat: 24.6995, lng: 46.6849, money: 'SAR' };
  }
  if (c.includes('spain') || c === 'es' || c.includes('españa')) {
    return { phone: '+34612345678', name: 'Sara García', address: 'Calle Mayor 12, 3B', area: 'Centro', region: 'Madrid', lat: 40.4153, lng: -3.7074, money: 'EUR' };
  }
  return { phone: '+971501234567', name: 'Sara Ali', address: 'Villa 12, Street 4, Al Barsha 1', area: 'Al Barsha', region: 'Dubai', lat: 25.1124, lng: 55.2003, money: 'AED' };
}

const prefixOf = (company) => (String(company || '').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'ORD');

/* ─────────────────────────────── words ─────────────────────────────── */
const W = {
  en: {
    dir: 'ltr', lang: 'en',
    title: (co) => `Connect your system to ${co}`,
    for: (sh) => `API guide for ${sh}`,
    made: 'Prepared on',
    intro: (co) => `This guide lets your system send delivery orders to ${co} and follow each one until it reaches your customer. Everything your developer needs is in this one file.`,
    access: 'Your access',
    baseUrl: 'API address',
    yourKey: 'Your API key',
    keyGiven: (co) => `The key ${co} sent you (it starts with tds_)`,
    header: 'Send it in every request as',
    canDo: 'What this key can do',
    canWrite: (sh) => `Send new orders for ${sh}, follow them and cancel them before pickup. It only ever sees ${sh}'s orders.`,
    canRead: (sh) => `Follow ${sh}'s orders and their status. It cannot send new orders.`,
    secret: 'Keep the key secret. Use it only on your server, never inside a website, a mobile app or a shared file. If it leaks, ask us for a new one and the old one stops at once.',
    steps: 'Four steps',
    s1: 'Check your key', s1d: 'One call to see that it works',
    s2: 'Send an order', s2d: 'Three fields are enough',
    s3: 'Follow the order', s3d: 'Ask any time, or get updates',
    s4: 'Cancel if needed', s4d: 'Before the driver collects it',
    h1: '1. Check your key',
    h1p: 'Call this first. It tells you which company and which shipper the key belongs to.',
    answer: 'Answer',
    h2: '2. Send an order',
    h2p: 'POST the order as JSON. Send what you know: the more you send, the faster and more exact the delivery.',
    must: 'Must send', good: 'Good to send', optional: 'Optional', never: 'Never send',
    neverP: 'The order is refused if you send these. They are set on our side.',
    field: 'Field', what: 'What it is', example: 'Example',
    f: {
      recipient_name: 'Your customer\'s name',
      recipient_phone: 'Customer mobile number. Best with the country code',
      recipient_address: 'Full address: building or villa, street, area',
      recipient_area: 'Area or district',
      recipient_emirate: (region) => `Emirate, city or region. ${region} when left out, so always send it`,
      recipient_lat: 'Map pin, latitude. Send it together with recipient_lng: it finds the area and the right price',
      recipient_lng: 'Map pin, longitude',
      payment_method: (list) => `How the goods are paid: ${list}. cod (cash on delivery) when left out`,
      cod_amount: 'The goods price the driver collects in cash, with payment_method cod only. For any other method send 0 or leave it out',
      reference_id: 'Your own order number. You can search with it, and while that order is open the same number is refused, so a retry never makes a second order',
      description: 'What is inside the parcel',
      special_instructions: 'A note for the driver',
      order_type: (list) => `Delivery speed: ${list}. standard when left out`,
      category: (list) => `What kind of parcel: ${list}. parcel when left out`,
      weight_kg: 'Weight in kilograms',
      scheduled_at: 'Deliver at this time (format YYYY-MM-DD HH:MM:SS)',
      items: 'The products: a list of { name, quantity, unit_price, weight_kg }',
      packages_count: 'How many boxes, 1 to 100. Each box gets its own label barcode: the tracking code followed by the box number (TR3F9A1C22B7D0-1, TR3F9A1C22B7D0-2). 1 when left out',
      packages: 'Or describe each box: a list of { description, weight_kg }. Send this or packages_count',
      notes: 'A note for our team',
      recipient_language: 'Your customer\'s language for our WhatsApp messages: ar, en, ur, hi, fil…',
      fee_payer: (co) => `Who pays the delivery fee: agreed with ${co}, the same for all your orders`,
      sender: (co) => `Only when the pickup is not your usual address. Left out: the name, phone, address and pin ${co} has for you`,
      client_id: 'The key already says who you are',
      fees: (co) => `Set by ${co} from your agreed prices`,
      pickup: (co) => `${co}'s own warehouses, not for shipper orders`,
    },
    cash: 'About the cash: send cod_amount as the goods price only. When your customer pays the delivery fee at the door, we add the fee to it, and the cod_amount in our answer is the full amount the driver collects.',
    curlEx: 'Example',
    jsEx: 'The same in JavaScript (Node 18 or newer)',
    phpEx: 'The same in PHP',
    okAnswer: 'Answer (201 Created), shortened',
    keep: 'Save these three from the answer',
    keepId: 'our order id, for cancelling and for reading the order',
    keepNum: 'our order number, the one our team and the driver see',
    keepTok: 'the tracking code. Your customer\'s live tracking page is',
    hold: 'If hold is not null, the order was made but waits for our OK (your credit limit). It moves on as soon as we approve it.',
    h3: '3. Follow the order',
    h3p: 'Read one order by our id, our order number or the tracking code. The answer has its status now and every step with its time.',
    list: 'Or list your orders, newest first, with filters:',
    listP: 'page, limit (up to 200), status, from and to (dates), reference_id, tracking_token',
    statuses: 'What each status means',
    status: 'Status', meaning: 'Meaning',
    st: {
      pending: 'Received. Waiting for us to confirm it',
      confirmed: 'Confirmed and planned',
      pickup_assigned: 'A driver will collect it from you',
      assigned: 'A driver has the order',
      accepted: 'The driver accepted it',
      picked_up: 'Collected from you',
      in_transit: 'On the way, or at our hub',
      delivery_assigned: 'A driver will take it to your customer',
      out_for_delivery: 'With the driver, on the way to your customer',
      delivered: 'Delivered. Done',
      failed: 'The delivery attempt failed. The reason is in failure_reason. We try again or return it',
      returned: 'Returned to you. Done',
      cancelled: 'Cancelled. Done',
    },
    times: 'Times in answers are in UTC.',
    proofH: 'Proof of delivery',
    proofP: 'Once an order is delivered, its answers and its updates carry proof_of_delivery: when it was delivered, where the driver was when they marked it delivered (location, from the driver app), and full links to the delivery photos and the recipient\u2019s signature. The links open without your key. Before delivery it is null.',
    h4: '4. Cancel an order',
    h4p: 'Use our order id (the number). It works while the order is pending or confirmed. After that, call us.',
    hooks: 'Status updates to your system',
    hooksOn: 'We send a POST to this address of yours every time one of the events below happens on your orders:',
    hooksOff: (co) => `Want your system to hear about every change on its own, with no need to ask? Send ${co} an https address on your server that accepts POST requests. We add it in a minute and send you its signing secret.`,
    events: 'Events',
    ev: {
      'order.created': 'New order made', 'order.confirmed': 'Confirmed', 'order.pickup_assigned': 'Driver set to collect it',
      'order.assigned': 'Driver assigned', 'order.picked_up': 'Collected', 'order.in_transit': 'On the way or at our hub',
      'order.delivery_assigned': 'Driver set to deliver it', 'order.out_for_delivery': 'Out for delivery', 'order.delivered': 'Delivered',
      'order.failed': 'Delivery failed', 'order.returned': 'Returned', 'order.cancelled': 'Cancelled', 'driver.assigned': 'The driver changed',
    },
    body: 'What we send',
    bodyP: 'Every update has the same shape: the event, the time, and the full order in data, with data.reference_id holding your own number.',
    headers: 'Headers on every update',
    hEvent: 'the event name', hSig: 'sha256= then the HMAC SHA256 of the raw body, made with your signing secret', hTime: 'when it was sent, in milliseconds',
    verify: 'Check the signature, so you know the update is really from us',
    secretIs: 'Your signing secret',
    secretAsk: (co) => `Ask ${co} for your signing secret.`,
    reply: 'Answer with any 2xx code within 10 seconds. If not, we try twice more: after 5 seconds and after 60 seconds. The same status twice within 30 seconds is sent once.',
    errors: 'When something goes wrong',
    code: 'Code', when: 'When', todo: 'What to do',
    e: [
      ['400', 'A field is missing or wrong: field names it and code says why. Codes: MISSING_FIELDS, INVALID_FIELD, TOO_LONG, BAD_VALUE, COD_NOT_COD (cod_amount with a payment method other than cod), PHONE_INVALID, OUTSIDE_ZONES (address outside our areas), COD_LIMIT, WEIGHT_LIMIT, SET_BY_COURIER, PICKUP_PLACE_NOT_FOR_SHIPPER, INVALID_JSON (the body is not valid JSON)', 'Fix the field and send again'],
      ['401', 'No key, or a wrong key', 'Check the X-API-Key header'],
      ['403', 'The key is switched off or expired, it can only read, KEY_FOR_ANOTHER_SHIPPER, SHIPPER_OFF (your account is paused), ORDERS_PAUSED (new orders paused, see resume_on), MERCHANT_NOT_APPROVED', 'Call us'],
      ['404', 'No such order, or not one of yours', 'Check the id'],
      ['409', 'DUPLICATE_REFERENCE: you already sent this reference_id. data has that order', 'Nothing to do, the order exists'],
      ['429', 'More than 500 requests in 15 minutes', 'Wait a little and try again'],
      ['500', 'A problem on our side', 'Try again in a few minutes'],
    ],
    tips: 'Good to know',
    tipList: (co) => [
      'Every answer is JSON with success true or false, and a message when something went wrong.',
      'Send phone numbers with the country code when you can, and always send the emirate or city.',
      `Try it first with one test order, then tell ${co} to cancel it.`,
      'Keep reference_id unique for each of your orders: a retry after a timeout is then always safe.',
    ],
    postman: 'Postman collection',
    postmanP: 'Every request in this guide, ready to try. Import the file in Postman, then set the api_key variable.',
    postmanBtn: 'Download the Postman file',
    postmanCopy: 'Or copy it from here',
    help: 'Need help?',
    helpP: (co) => `Talk to ${co}:`,
    copy: 'Copy', copied: 'Copied',
    print: 'Save as PDF',
    footer: 'Made with Traseallo',
    contents: 'In this guide',
  },
  ar: {
    dir: 'rtl', lang: 'ar',
    title: (co) => `ربط نظامك مع ${co}`,
    for: (sh) => `دليل الربط عبر API للتاجر ${sh}`,
    made: 'تاريخ الإعداد',
    intro: (co) => `من خلال هذا الدليل يرسل نظامك طلبات التوصيل إلى ${co} مباشرة، ويتابع كل طلب حتى يوصل لعميلك. كل ما يحتاجه المبرمج موجود في هذا الملف.`,
    access: 'بيانات الربط',
    baseUrl: 'رابط الـ API',
    yourKey: 'مفتاح الـ API الخاص بك',
    keyGiven: (co) => `المفتاح اللي أرسلته لك ${co} (يبدأ بـ tds_)`,
    header: 'أرسله في كل طلب بهذا الشكل',
    canDo: 'صلاحيات هذا المفتاح',
    canWrite: (sh) => `إرسال طلبات جديدة باسم ${sh}، ومتابعتها، وإلغاؤها قبل الاستلام. ولا يرى إلا طلبات ${sh} فقط.`,
    canRead: (sh) => `متابعة طلبات ${sh} وحالاتها فقط، بدون إرسال طلبات جديدة.`,
    secret: 'حافظ على سرية المفتاح. استخدمه في السيرفر فقط، ولا تضعه داخل موقع أو تطبيق جوال أو ملف مشترك. لو تسرّب، اطلب منا مفتاحًا جديدًا ويتوقف القديم فورًا.',
    steps: 'أربع خطوات',
    s1: 'جرّب المفتاح', s1d: 'طلب واحد للتأكد أنه يشتغل',
    s2: 'أرسل طلبًا', s2d: 'ثلاثة حقول تكفي',
    s3: 'تابع الطلب', s3d: 'اسأل في أي وقت أو استقبل التحديثات',
    s4: 'ألغِ عند الحاجة', s4d: 'قبل أن يستلمه المندوب',
    h1: '١. جرّب المفتاح',
    h1p: 'ابدأ بهذا الطلب. يوضح لك الشركة والتاجر اللي يتبع لهم المفتاح.',
    answer: 'الرد',
    h2: '٢. أرسل طلبًا',
    h2p: 'أرسل الطلب بصيغة JSON عبر POST. أرسل كل اللي تعرفه: كل ما زادت البيانات كان التوصيل أسرع وأدق.',
    must: 'حقول إلزامية', good: 'يُفضّل إرسالها', optional: 'اختيارية', never: 'لا ترسلها أبدًا',
    neverP: 'يُرفض الطلب إذا أرسلت هذه الحقول، لأنها تُحدَّد من طرفنا.',
    field: 'الحقل', what: 'الوصف', example: 'مثال',
    f: {
      recipient_name: 'اسم عميلك',
      recipient_phone: 'رقم جوال العميل، والأفضل مع رمز الدولة',
      recipient_address: 'العنوان كاملًا: المبنى أو الفيلا، الشارع، المنطقة',
      recipient_area: 'المنطقة أو الحي',
      recipient_emirate: (region) => `الإمارة أو المدينة. إذا لم تُرسل تُعتبر ${region} (دبي)، لذلك أرسلها دائمًا`,
      recipient_lat: 'موقع العميل على الخريطة (خط العرض). أرسله مع recipient_lng: يحدد المنطقة والسعر الصحيح',
      recipient_lng: 'موقع العميل على الخريطة (خط الطول)',
      payment_method: (list) => `طريقة دفع البضاعة: ${list}. القيمة الافتراضية cod (الدفع عند الاستلام)`,
      cod_amount: 'سعر البضاعة اللي يحصّله المندوب نقدًا، فقط مع payment_method cod. مع أي طريقة دفع ثانية أرسله 0 أو لا ترسله',
      reference_id: 'رقم الطلب عندك. تقدر تبحث فيه، وما دام الطلب قائمًا يُرفض نفس الرقم مرة ثانية، فإعادة المحاولة ما تسوي طلبًا ثانيًا',
      description: 'محتويات الشحنة',
      special_instructions: 'ملاحظة للمندوب',
      order_type: (list) => `سرعة التوصيل: ${list}. القيمة الافتراضية standard`,
      category: (list) => `نوع الشحنة: ${list}. القيمة الافتراضية parcel`,
      weight_kg: 'الوزن بالكيلوغرام',
      scheduled_at: 'موعد التوصيل (بالصيغة YYYY-MM-DD HH:MM:SS)',
      items: 'المنتجات: قائمة { name, quantity, unit_price, weight_kg }',
      packages_count: 'عدد الطرود من 1 إلى 100. كل طرد له باركود خاص على الملصق: رمز التتبع ثم رقم الطرد. إذا لم تُرسل يكون طرد واحد',
      packages: 'أو صف كل طرد: قائمة { description, weight_kg }. أرسل هذا أو packages_count',
      notes: 'ملاحظة لفريقنا',
      recipient_language: 'لغة عميلك لرسائل الواتساب: ar, en, ur, hi, fil…',
      fee_payer: (co) => `من يدفع رسوم التوصيل: متفق عليه مع ${co}، ونفسه لكل طلباتك`,
      sender: (co) => `فقط إذا كان الاستلام من غير عنوانك المعتاد. إذا لم تُرسل نستخدم الاسم والرقم والعنوان والموقع المسجلة لدى ${co}`,
      client_id: 'المفتاح نفسه يعرّف من أنت',
      fees: (co) => `تحددها ${co} حسب الأسعار المتفق عليها`,
      pickup: (co) => `مستودعات ${co} الخاصة، وليست لطلبات التجار`,
    },
    cash: 'بخصوص المبلغ: أرسل cod_amount بسعر البضاعة فقط. إذا كان عميلك يدفع رسوم التوصيل عند الاستلام، نضيف الرسوم عليه، ويكون cod_amount في ردنا هو المبلغ الكامل اللي يحصّله المندوب.',
    curlEx: 'مثال',
    jsEx: 'نفس المثال بلغة JavaScript (Node 18 أو أحدث)',
    phpEx: 'نفس المثال بلغة PHP',
    okAnswer: 'الرد (201 Created) مختصرًا',
    keep: 'احفظ هذه القيم الثلاث من الرد',
    keepId: 'رقم الطلب لدينا، للإلغاء وقراءة الطلب',
    keepNum: 'رقم الطلب اللي يشوفه فريقنا والمندوب',
    keepTok: 'رمز التتبع. صفحة التتبع المباشر لعميلك هي',
    hold: 'إذا كانت قيمة hold ليست null، فالطلب تم إنشاؤه لكنه بانتظار موافقتنا (حد الائتمان)، ويكمل مباشرة بعد الموافقة.',
    h3: '٣. تابع الطلب',
    h3p: 'اقرأ أي طلب برقمه لدينا أو رقم الطلب أو رمز التتبع. الرد فيه الحالة الحالية وكل الخطوات مع أوقاتها.',
    list: 'أو اعرض طلباتك، الأحدث أولًا، مع فلاتر:',
    listP: 'page و limit (حتى 200) و status و from و to (تواريخ) و reference_id و tracking_token',
    statuses: 'معنى كل حالة',
    status: 'الحالة', meaning: 'المعنى',
    st: {
      pending: 'تم الاستلام، بانتظار التأكيد منا',
      confirmed: 'تم التأكيد والتخطيط',
      pickup_assigned: 'مندوب بيستلمه منك',
      assigned: 'الطلب عند مندوب',
      accepted: 'المندوب قبل الطلب',
      picked_up: 'تم الاستلام منك',
      in_transit: 'في الطريق أو في مركزنا',
      delivery_assigned: 'مندوب بيوصله لعميلك',
      out_for_delivery: 'مع المندوب في الطريق لعميلك',
      delivered: 'تم التوصيل. انتهى',
      failed: 'فشلت محاولة التوصيل، والسبب في failure_reason. نعيد المحاولة أو نرجعه',
      returned: 'تم إرجاعه لك. انتهى',
      cancelled: 'ملغي. انتهى',
    },
    times: 'الأوقات في الردود بتوقيت UTC.',
    proofH: 'إثبات التسليم',
    proofP: 'بعد ما يتم توصيل الطلب، الردود والتحديثات فيها proof_of_delivery: وقت التسليم، ومكان المندوب لما سجّل التسليم (location من تطبيق المندوب)، وروابط كاملة لصور التسليم وتوقيع المستلم. الروابط تفتح بدون المفتاح. قبل التسليم قيمته null.',
    h4: '٤. إلغاء طلب',
    h4p: 'استخدم رقم الطلب لدينا (الرقم فقط). الإلغاء متاح ما دام الطلب pending أو confirmed، وبعدها تواصل معنا.',
    hooks: 'تحديثات الحالة إلى نظامك',
    hooksOn: 'نرسل طلب POST إلى رابطك هذا كل ما حصل واحد من الأحداث التالية على طلباتك:',
    hooksOff: (co) => `تريد نظامك يعرف بكل تغيير تلقائيًا بدون ما يسأل؟ أرسل إلى ${co} رابط https في السيرفر عندك يستقبل طلبات POST، ونضيفه خلال دقيقة ونرسل لك مفتاح التوقيع.`,
    events: 'الأحداث',
    ev: {
      'order.created': 'طلب جديد', 'order.confirmed': 'تم التأكيد', 'order.pickup_assigned': 'تحديد مندوب للاستلام',
      'order.assigned': 'تحديد مندوب', 'order.picked_up': 'تم الاستلام', 'order.in_transit': 'في الطريق أو في المركز',
      'order.delivery_assigned': 'تحديد مندوب للتوصيل', 'order.out_for_delivery': 'خرج للتوصيل', 'order.delivered': 'تم التوصيل',
      'order.failed': 'فشل التوصيل', 'order.returned': 'تم الإرجاع', 'order.cancelled': 'تم الإلغاء', 'driver.assigned': 'تغيّر المندوب',
    },
    body: 'شكل البيانات المرسلة',
    bodyP: 'كل تحديث بنفس الشكل: اسم الحدث، والوقت، والطلب كاملًا في data، ورقمك أنت في data.reference_id.',
    headers: 'الترويسات (Headers) في كل تحديث',
    hEvent: 'اسم الحدث', hSig: 'كلمة sha256= ثم HMAC SHA256 لنص الطلب كما هو، بمفتاح التوقيع الخاص بك', hTime: 'وقت الإرسال بالملي ثانية',
    verify: 'تحقق من التوقيع، حتى تتأكد أن التحديث فعلًا منا',
    secretIs: 'مفتاح التوقيع الخاص بك',
    secretAsk: (co) => `اطلب مفتاح التوقيع من ${co}.`,
    reply: 'رد بأي رمز 2xx خلال 10 ثوانٍ. إذا لم يصلنا رد، نعيد المحاولة مرتين: بعد 5 ثوانٍ وبعد 60 ثانية. ونفس الحالة مرتين خلال 30 ثانية تُرسل مرة واحدة.',
    errors: 'إذا صار خطأ',
    code: 'الرمز', when: 'متى', todo: 'الحل',
    e: [
      ['400', 'حقل ناقص أو غير صحيح: field يذكر اسم الحقل و code يوضح السبب. الرموز: MISSING_FIELDS و INVALID_FIELD و TOO_LONG و BAD_VALUE و COD_NOT_COD (cod_amount مع طريقة دفع غير cod) و PHONE_INVALID و OUTSIDE_ZONES (العنوان خارج مناطقنا) و COD_LIMIT و WEIGHT_LIMIT و SET_BY_COURIER و PICKUP_PLACE_NOT_FOR_SHIPPER و INVALID_JSON (محتوى الطلب ليس JSON صحيحًا)', 'صحّح الحقل وأرسل مرة ثانية'],
      ['401', 'المفتاح غير موجود أو غير صحيح', 'تأكد من الترويسة X-API-Key'],
      ['403', 'المفتاح موقوف أو منتهي، أو للقراءة فقط، أو KEY_FOR_ANOTHER_SHIPPER، أو SHIPPER_OFF (حسابك موقوف)، أو ORDERS_PAUSED (الطلبات الجديدة متوقفة مؤقتًا، شوف resume_on)، أو MERCHANT_NOT_APPROVED', 'تواصل معنا'],
      ['404', 'الطلب غير موجود أو ليس من طلباتك', 'تأكد من الرقم'],
      ['409', 'DUPLICATE_REFERENCE: أرسلت نفس reference_id قبل، و data فيها ذلك الطلب', 'لا شيء، الطلب موجود'],
      ['429', 'أكثر من 500 طلب خلال 15 دقيقة', 'انتظر قليلًا وأعد المحاولة'],
      ['500', 'مشكلة من طرفنا', 'أعد المحاولة بعد دقائق'],
    ],
    tips: 'معلومات مفيدة',
    tipList: (co) => [
      'كل رد بصيغة JSON فيه success بقيمة true أو false، ورسالة message عند وجود خطأ.',
      'أرسل أرقام الجوال مع رمز الدولة قدر الإمكان، وأرسل الإمارة أو المدينة دائمًا.',
      `جرّب أولًا بطلب تجريبي واحد، ثم اطلب من ${co} إلغاءه.`,
      'خل reference_id مختلفًا لكل طلب عندك، وبكذا إعادة المحاولة بعد انقطاع تكون آمنة دائمًا.',
    ],
    postman: 'ملف Postman',
    postmanP: 'كل الطلبات في هذا الدليل جاهزة للتجربة. افتح الملف في Postman ثم ضع المفتاح في المتغير api_key.',
    postmanBtn: 'تنزيل ملف Postman',
    postmanCopy: 'أو انسخه من هنا',
    help: 'تحتاج مساعدة؟',
    helpP: (co) => `تواصل مع ${co}:`,
    copy: 'نسخ', copied: 'تم النسخ',
    print: 'حفظ كملف PDF',
    footer: 'صُنع بواسطة Traseallo',
    contents: 'محتويات الدليل',
  },
};

/* ─────────────────────────────── pieces ─────────────────────────────── */
function code(text, w, lang = '') {
  return `<div class="code"><button type="button" class="copy" data-copy>${esc(w.copy)}</button><pre dir="ltr"${lang ? ` data-lang="${lang}"` : ''}><code>${esc(text)}</code></pre></div>`;
}
const route = (method, path) => `<div class="route" dir="ltr"><span class="m m-${method.toLowerCase()}">${method}</span><code>${esc(path)}</code></div>`;

function fieldRows(rows) {
  return rows.map(([name, what, ex]) => `<tr><td dir="ltr"><code>${esc(name)}</code></td><td>${esc(what)}</td><td dir="ltr">${ex === '' ? '' : `<code>${esc(ex)}</code>`}</td></tr>`).join('');
}
function fieldTable(w, rows, tone) {
  return `<table class="fields ${tone}"><thead><tr><th>${esc(w.field)}</th><th>${esc(w.what)}</th><th>${esc(w.example)}</th></tr></thead><tbody>${fieldRows(rows)}</tbody></table>`;
}

/* The Postman collection (v2.1) of every call in the guide */
export function postmanCollection({ company, shipper, apiBase, key }) {
  const req = (name, method, path, body) => ({
    name,
    request: {
      method,
      header: [{ key: 'X-API-Key', value: '{{api_key}}' }, ...(body ? [{ key: 'Content-Type', value: 'application/json' }] : [])],
      url: { raw: `{{base_url}}${path}`, host: ['{{base_url}}'], path: path.split('?')[0].split('/').filter(Boolean),
        ...(path.includes('?') ? { query: path.split('?')[1].split('&').map(p => ({ key: p.split('=')[0], value: p.split('=')[1] || '' })) } : {}) },
      ...(body ? { body: { mode: 'raw', raw: JSON.stringify(body, null, 2), options: { raw: { language: 'json' } } } } : {}),
    },
  });
  const s = sample('');
  return {
    info: { name: `${company} API for ${shipper}`, schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    variable: [{ key: 'base_url', value: apiBase }, { key: 'api_key', value: key || 'tds_YOUR_KEY' }],
    item: [
      req('1. Check the key', 'GET', '/me'),
      req('2. Send an order', 'POST', '/orders', {
        recipient_name: s.name, recipient_phone: s.phone, recipient_address: s.address, recipient_area: s.area, recipient_emirate: s.region,
        recipient_lat: s.lat, recipient_lng: s.lng, payment_method: 'cod', cod_amount: 150, reference_id: 'SHOP-1001',
        description: '2 T-shirts', special_instructions: 'Call before arriving',
      }),
      req('3. Get one order', 'GET', '/orders/SHOP_ORDER_ID'),
      req('3. Find by your reference', 'GET', '/orders?reference_id=SHOP-1001'),
      req('3. List orders', 'GET', '/orders?limit=20&status=out_for_delivery'),
      req('4. Cancel an order', 'PATCH', '/orders/SHOP_ORDER_ID/cancel', { reason: 'Customer changed their mind' }),
    ],
  };
}

/* ─────────────────────────────── the page ─────────────────────────────── */
/**
 * buildShipperGuide({ lang, company, companyPhone, companyEmail, logoUrl, shipper, apiBase, trackBase, key, access, webhook, country })
 * webhook: { url, secret, events } or null. key: the full key (only right after it was made) or ''. access: 'write' | 'read'.
 */
export function buildShipperGuide(o) {
  const w = W[o.lang === 'ar' ? 'ar' : 'en'];
  const co = o.company || 'Your courier';
  const sh = o.shipper || '';
  const s = sample(o.country);
  const write = o.access !== 'read';
  const keyText = o.key || 'tds_YOUR_KEY';
  const apiBase = o.apiBase;
  const pre = prefixOf(co);
  const today = new Date();
  const dateText = today.toLocaleDateString(o.lang === 'ar' ? 'ar-AE' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  const orderBody = {
    recipient_name: s.name,
    recipient_phone: s.phone,
    recipient_address: s.address,
    recipient_area: s.area,
    recipient_emirate: s.region,
    recipient_lat: s.lat,
    recipient_lng: s.lng,
    payment_method: 'cod',
    cod_amount: 150,
    reference_id: 'SHOP-1001',
    description: '2 T-shirts',
    special_instructions: 'Call before arriving',
  };
  const bodyJson = JSON.stringify(orderBody, null, 2);
  const curlMe = `curl -s "${apiBase}/me" \\\n  -H "X-API-Key: ${keyText}"`;
  const meAnswer = JSON.stringify({ success: true, data: { company: co, key: { name: `${sh} API`, permissions: write ? ['orders:read', 'orders:write', 'tracking:read'] : ['orders:read', 'tracking:read'] }, shipper: { id: 1024, name: sh }, scope: 'shipper' } }, null, 2);
  const curlCreate = `curl -s "${apiBase}/orders" \\\n  -X POST \\\n  -H "X-API-Key: ${keyText}" \\\n  -H "Content-Type: application/json" \\\n  -d '${bodyJson.replace(/'/g, "'\\''")}'`;
  const jsCreate = `const res = await fetch("${apiBase}/orders", {\n  method: "POST",\n  headers: { "X-API-Key": process.env.COURIER_API_KEY, "Content-Type": "application/json" },\n  body: JSON.stringify(${bodyJson.replace(/\n/g, '\n  ')}),\n});\nconst answer = await res.json();\nif (answer.success) {\n  // save answer.data.id, answer.data.order_number, answer.data.tracking_token\n} else {\n  console.error(res.status, answer.code, answer.message);\n}`;
  const phpArr = (obj, pad = '  ') => '[\n' + Object.entries(obj).map(([k, v]) => `${pad}"${k}" => ${typeof v === 'number' ? v : JSON.stringify(v)},`).join('\n') + '\n]';
  const phpCreate = `<?php\n$order = ${phpArr(orderBody)};\n$ch = curl_init("${apiBase}/orders");\ncurl_setopt_array($ch, [\n  CURLOPT_POST => true,\n  CURLOPT_RETURNTRANSFER => true,\n  CURLOPT_HTTPHEADER => ["X-API-Key: " . getenv("COURIER_API_KEY"), "Content-Type: application/json"],\n  CURLOPT_POSTFIELDS => json_encode($order),\n]);\n$answer = json_decode(curl_exec($ch), true);\n$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);\nif ($answer["success"]) {\n  // save $answer["data"]["id"], ["order_number"], ["tracking_token"]\n}`;
  const okAnswer = JSON.stringify({
    success: true,
    data: { id: 5123, order_number: `${pre}-20261123-4821`, tracking_token: 'TR3F9A1C22B7D0', status: 'pending', reference_id: 'SHOP-1001', delivery_fee: '20.00', cod_amount: '171.00', pricing: { source: 'zone', fee: 20 }, hold: null },
    message: 'Order created successfully',
  }, null, 2);
  const curlGet = `curl -s "${apiBase}/orders/5123" \\\n  -H "X-API-Key: ${keyText}"`;
  const curlFind = `curl -s "${apiBase}/orders?reference_id=SHOP-1001" \\\n  -H "X-API-Key: ${keyText}"`;
  const getAnswer = JSON.stringify({ success: true, data: { id: 5123, order_number: `${pre}-20261123-4821`, reference_id: 'SHOP-1001', status: 'out_for_delivery', driver_id: 7,
    status_history: [{ status: 'pending', created_at: '2026-11-23 08:02:11' }, { status: 'picked_up', created_at: '2026-11-23 10:40:52' }, { status: 'out_for_delivery', created_at: '2026-11-23 12:15:03' }] } }, null, 2);
  const curlCancel = `curl -s "${apiBase}/orders/5123/cancel" \\\n  -X PATCH \\\n  -H "X-API-Key: ${keyText}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"reason": "Customer changed their mind"}'`;
  const proofExample = { delivered_at: '2026-11-23 13:05:41', location: { lat: 25.1125431, lng: 55.2001873, recorded_at: '2026-11-23 13:05:41' },
    photo_url: `${String(o.apiBase || '').replace(/\/api\/v1\/?$/, '')}/api/file?path=proofs/5123-door.jpg`, signature_url: null,
    photos: [{ url: `${String(o.apiBase || '').replace(/\/api\/v1\/?$/, '')}/api/file?path=proofs/5123-door.jpg`, taken_at: '2026-11-23 13:05:30', lat: 25.1125431, lng: 55.2001873 }] };
  const proofJson = JSON.stringify({ proof_of_delivery: proofExample }, null, 2);
  const hookBody = JSON.stringify({ event: 'order.delivered', timestamp: '2026-11-23T13:05:44.120Z', tenant_id: 12,
    data: { id: 5123, order_number: `${pre}-20261123-4821`, reference_id: 'SHOP-1001', tracking_token: 'TR3F9A1C22B7D0', status: 'delivered', client_id: 51,
      recipient_name: s.name, cod_amount: '171.00', delivered_at: '2026-11-23 13:05:41', driver_name: 'Ahmed Khan', failure_reason: null,
      proof_of_delivery: proofExample } }, null, 2);
  const secret = o.webhook?.secret || 'YOUR_SIGNING_SECRET';
  const nodeVerify = `// Express: read the raw body, then compare\napp.post("/courier-updates", express.raw({ type: "application/json" }), (req, res) => {\n  const crypto = require("crypto");\n  const expected = "sha256=" + crypto.createHmac("sha256", process.env.COURIER_SIGNING_SECRET)\n    .update(req.body).digest("hex");\n  const got = req.get("X-Traseallo-Signature") || "";\n  if (got.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected))) {\n    return res.status(401).end();\n  }\n  const update = JSON.parse(req.body);\n  // update.event, update.data.reference_id, update.data.status\n  res.status(200).end();\n});`;
  const phpVerify = `<?php\n$raw = file_get_contents("php://input");\n$expected = "sha256=" . hash_hmac("sha256", $raw, getenv("COURIER_SIGNING_SECRET"));\nif (!hash_equals($expected, $_SERVER["HTTP_X_TRASEALLO_SIGNATURE"] ?? "")) {\n  http_response_code(401); exit;\n}\n$update = json_decode($raw, true);\n// $update["event"], $update["data"]["reference_id"], $update["data"]["status"]\nhttp_response_code(200);`;

  const f = w.f;
  const must = [
    ['recipient_name', f.recipient_name, s.name],
    ['recipient_phone', f.recipient_phone, s.phone],
    ['recipient_address', f.recipient_address, s.address],
  ];
  const good = [
    ['recipient_area', f.recipient_area, s.area],
    ['recipient_emirate', f.recipient_emirate('Dubai'), s.region],
    ['recipient_lat', f.recipient_lat, String(s.lat)],
    ['recipient_lng', f.recipient_lng, String(s.lng)],
    ['payment_method', f.payment_method(PAY_METHODS.join(', ')), 'cod'],
    ['cod_amount', f.cod_amount, '150'],
    ['reference_id', f.reference_id, 'SHOP-1001'],
    ['description', f.description, '2 T-shirts'],
    ['special_instructions', f.special_instructions, 'Call before arriving'],
  ];
  const optional = [
    ['order_type', f.order_type(ORDER_TYPES.join(', ')), 'standard'],
    ['category', f.category(CATEGORIES.join(', ')), 'parcel'],
    ['weight_kg', f.weight_kg, '1.5'],
    ['scheduled_at', f.scheduled_at, '2026-11-25 14:00:00'],
    ['items', f.items, '[{"name":"T-shirt","quantity":2,"unit_price":75}]'],
    ['packages_count', f.packages_count, '2'],
    ['packages', f.packages, '[{"description":"Box 1","weight_kg":2}]'],
    ['notes', f.notes, ''],
    ['recipient_language', f.recipient_language, 'ar'],
    ['sender_name, sender_phone, sender_address, sender_lat, sender_lng', f.sender(co), ''],
  ];
  const never = [
    ['client_id', f.client_id, ''],
    ['delivery_fee, discount, zone_id', f.fees(co), ''],
    ['fee_payer', f.fee_payer(co), ''],
    ['pickup_warehouse_id, pickup_warehouse_code', f.pickup(co), ''],
  ];

  const events = (o.webhook?.events?.length ? o.webhook.events : SHIPPER_EVENTS).filter(e => SHIPPER_EVENTS.includes(e));
  const postman = JSON.stringify(postmanCollection({ company: co, shipper: sh, apiBase, key: o.key }), null, 2);
  const postmanHref = 'data:application/json;charset=utf-8,' + encodeURIComponent(postman);
  const contact = [o.companyPhone, o.companyEmail].filter(Boolean);
  const statusOrder = ['pending', 'confirmed', 'pickup_assigned', 'assigned', 'accepted', 'picked_up', 'in_transit', 'delivery_assigned', 'out_for_delivery', 'delivered', 'failed', 'returned', 'cancelled'];
  const finalStatus = ['delivered', 'returned', 'cancelled'];

  const toc = [
    ['access', w.access], ['check', w.h1], ...(write ? [['send', w.h2]] : []), ['follow', w.h3], ...(write ? [['cancel', w.h4]] : []),
    ['updates', w.hooks], ['errors', w.errors], ['postman', w.postman],
  ];

  return `<!doctype html>
<html lang="${w.lang}" dir="${w.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(w.for(sh))} · ${esc(co)}</title>
<style>
:root { --ink:#0f172a; --text:#334155; --muted:#64748b; --line:#e2e8f0; --soft:#f8fafc; --brand:#eb5238; --navy:#1e293b; --green:#15803d; --blue:#1d4ed8; --amber:#b45309; --red:#b91c1c; }
* { box-sizing: border-box; }
body { margin: 0; background: #f1f5f9; color: var(--text); font: 15px/1.65 -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, "Noto Sans Arabic", Arial, sans-serif; }
.page { max-width: 980px; margin: 0 auto; padding: 28px 18px 48px; }
header.top { background: linear-gradient(135deg, #1e293b, #0f172a); color: #fff; border-radius: 20px; padding: 28px 28px 24px; position: relative; overflow: hidden; }
header.top::after { content: ""; position: absolute; inset-inline-end: -60px; top: -60px; width: 220px; height: 220px; border-radius: 50%; background: rgba(235, 82, 56, .22); }
.brand { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; position: relative; z-index: 1; }
.brand img { height: 40px; max-width: 140px; object-fit: contain; background: #fff; border-radius: 10px; padding: 4px 8px; }
.brand .co { font-weight: 700; font-size: 16px; opacity: .9; }
header.top h1 { margin: 0 0 6px; font-size: 28px; line-height: 1.25; color: #fff; position: relative; z-index: 1; }
header.top .sub { margin: 0; color: #cbd5e1; position: relative; z-index: 1; }
header.top .meta { margin-top: 14px; display: flex; gap: 10px; flex-wrap: wrap; position: relative; z-index: 1; }
.chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border-radius: 999px; background: rgba(255,255,255,.12); color: #e2e8f0; font-size: 13px; }
.actions { display: flex; gap: 8px; justify-content: flex-end; margin: 14px 0 0; }
.btn { appearance: none; border: 1px solid var(--line); background: #fff; color: var(--ink); border-radius: 10px; padding: 8px 14px; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
.btn.primary { background: var(--brand); color: #fff; border-color: var(--brand); }
section { background: #fff; border: 1px solid var(--line); border-radius: 18px; padding: 24px 26px; margin-top: 18px; }
h2 { margin: 0 0 6px; font-size: 21px; color: var(--ink); }
h3 { margin: 22px 0 8px; font-size: 16px; color: var(--ink); }
p { margin: 0 0 12px; }
.lead { font-size: 16px; color: var(--text); margin: 18px 0 0; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.box { border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; background: var(--soft); }
.box .label { font-size: 12.5px; color: var(--muted); font-weight: 600; margin-bottom: 4px; }
.box .value { font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 14px; color: var(--ink); font-weight: 700; overflow-wrap: anywhere; }
.warn { border: 1px solid #fde68a; background: #fffbeb; color: #78350f; border-radius: 12px; padding: 12px 14px; font-size: 14px; margin-top: 14px; }
.note { border: 1px solid #bfdbfe; background: #eff6ff; color: #1e3a8a; border-radius: 12px; padding: 12px 14px; font-size: 14px; margin: 12px 0; }
.steps { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-top: 18px; }
.step { border: 1px solid var(--line); border-radius: 14px; padding: 14px; background: #fff; text-decoration: none; color: inherit; display: block; }
.step .n { width: 28px; height: 28px; border-radius: 50%; background: var(--brand); color: #fff; display: inline-flex; align-items: center; justify-content: center; font-weight: 800; font-size: 14px; margin-bottom: 8px; }
.step b { display: block; color: var(--ink); font-size: 15px; }
.step span { font-size: 13px; color: var(--muted); }
.route { display: inline-flex; align-items: center; gap: 10px; margin: 6px 0 10px; }
.route code { font-size: 15px; font-weight: 700; color: var(--ink); }
.m { padding: 3px 10px; border-radius: 7px; font: 800 12px/1.6 "SFMono-Regular", Menlo, Consolas, monospace; }
.m-get { background: #dcfce7; color: var(--green); } .m-post { background: #dbeafe; color: var(--blue); } .m-patch { background: #fef3c7; color: var(--amber); }
.code { position: relative; margin: 8px 0 14px; direction: ltr; }
.code pre { margin: 0; background: #0f172a; color: #e2e8f0; border-radius: 12px; padding: 14px 16px; padding-right: 74px; overflow-x: auto; font: 13px/1.6 "SFMono-Regular", Menlo, Consolas, monospace; white-space: pre; text-align: left; }
.copy { position: absolute; top: 8px; right: 8px; border: 0; border-radius: 8px; background: rgba(255,255,255,.12); color: #e2e8f0; font: 600 12px/1 inherit; font-family: inherit; padding: 7px 10px; cursor: pointer; }
.copy:hover { background: rgba(255,255,255,.22); }
code { font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: .92em; }
td code, li code, p code { background: #f1f5f9; border: 1px solid var(--line); border-radius: 6px; padding: 1px 6px; color: var(--ink); white-space: nowrap; }
td code { white-space: normal; overflow-wrap: anywhere; }
details { border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; margin: 10px 0; background: var(--soft); }
details summary { cursor: pointer; font-weight: 600; color: var(--ink); }
.table-wrap { overflow-x: auto; margin: 8px 0 16px; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { text-align: start; padding: 9px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
th { font-size: 12.5px; color: var(--muted); font-weight: 700; background: var(--soft); }
table.fields td:first-child { width: 30%; }
table.fields td:last-child { width: 24%; }
.tag { display: table; padding: 2px 10px; border-radius: 999px; font-size: 12.5px; font-weight: 700; margin: 14px 0 4px; }
.tag.must { background: #fee2e2; color: var(--red); } .tag.good { background: #dcfce7; color: var(--green); } .tag.opt { background: #e0e7ff; color: #4338ca; } .tag.never { background: #1e293b; color: #fff; }
table.never td { color: var(--muted); }
.keep { list-style: none; padding: 0; margin: 8px 0; }
.keep li { padding: 6px 0; border-bottom: 1px dashed var(--line); }
.final { color: var(--green); font-weight: 700; }
.toc { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.toc a { font-size: 13px; color: var(--ink); background: var(--soft); border: 1px solid var(--line); border-radius: 999px; padding: 4px 12px; text-decoration: none; }
footer { text-align: center; color: var(--muted); font-size: 12.5px; margin-top: 24px; }
@media (max-width: 720px) {
  .grid, .steps { grid-template-columns: 1fr 1fr; }
  header.top h1 { font-size: 23px; }
  section { padding: 18px 16px; }
}
@media (max-width: 480px) { .grid, .steps { grid-template-columns: 1fr; } }
@media print {
  body { background: #fff; }
  .page { padding: 0; }
  .actions, .copy, .toc { display: none !important; }
  section, header.top { break-inside: avoid; box-shadow: none; }
  section { border-color: #cbd5e1; }
  details { display: block; } details > * { display: block; }
  .code pre { white-space: pre-wrap; overflow-wrap: anywhere; }
}
</style>
</head>
<body>
<div class="page">
  <header class="top">
    <div class="brand">${o.logoUrl ? `<img src="${esc(o.logoUrl)}" alt="" onerror="this.remove()">` : ''}<span class="co">${esc(co)}</span></div>
    <h1>${esc(w.title(co))}</h1>
    <p class="sub">${esc(w.for(sh))}</p>
    <div class="meta"><span class="chip">${esc(w.made)}: ${esc(dateText)}</span><span class="chip" dir="ltr">REST · JSON · API v1</span></div>
  </header>
  <div class="actions"><button type="button" class="btn" onclick="window.print()">${esc(w.print)}</button></div>

  <section id="access">
    <p class="lead" style="margin-top:0">${esc(w.intro(co))}</p>
    <h2 style="margin-top:18px">${esc(w.access)}</h2>
    <div class="grid">
      <div class="box"><div class="label">${esc(w.baseUrl)}</div><div class="value" dir="ltr">${esc(apiBase)}</div></div>
      <div class="box"><div class="label">${esc(w.yourKey)}</div><div class="value" dir="ltr">${o.key ? esc(o.key) : `<span style="font-family:inherit;font-weight:600;color:var(--muted)" dir="auto">${esc(w.keyGiven(co))}</span>`}</div></div>
    </div>
    <h3>${esc(w.header)}</h3>
    ${code(`X-API-Key: ${keyText}`, w)}
    <h3>${esc(w.canDo)}</h3>
    <p>${esc(write ? w.canWrite(sh) : w.canRead(sh))}</p>
    <div class="warn">${esc(w.secret)}</div>
    <h3>${esc(w.steps)}</h3>
    <div class="steps">
      <a class="step" href="#check"><span class="n">1</span><b>${esc(w.s1)}</b><span>${esc(w.s1d)}</span></a>
      ${write ? `<a class="step" href="#send"><span class="n">2</span><b>${esc(w.s2)}</b><span>${esc(w.s2d)}</span></a>` : ''}
      <a class="step" href="#follow"><span class="n">${write ? 3 : 2}</span><b>${esc(w.s3)}</b><span>${esc(w.s3d)}</span></a>
      ${write ? `<a class="step" href="#cancel"><span class="n">4</span><b>${esc(w.s4)}</b><span>${esc(w.s4d)}</span></a>` : ''}
    </div>
    <nav class="toc" aria-label="${esc(w.contents)}">${toc.map(([id, label]) => `<a href="#${id}">${esc(label)}</a>`).join('')}</nav>
  </section>

  <section id="check">
    <h2>${esc(w.h1)}</h2>
    <p>${esc(w.h1p)}</p>
    ${route('GET', '/me')}
    ${code(curlMe, w)}
    <h3>${esc(w.answer)}</h3>
    ${code(meAnswer, w)}
  </section>

  ${write ? `<section id="send">
    <h2>${esc(w.h2)}</h2>
    <p>${esc(w.h2p)}</p>
    ${route('POST', '/orders')}
    <span class="tag must">${esc(w.must)}</span>
    <div class="table-wrap">${fieldTable(w, must, 'must')}</div>
    <span class="tag good">${esc(w.good)}</span>
    <div class="table-wrap">${fieldTable(w, good, 'good')}</div>
    <span class="tag opt">${esc(w.optional)}</span>
    <div class="table-wrap">${fieldTable(w, optional, 'opt')}</div>
    <span class="tag never">${esc(w.never)}</span>
    <p style="margin:4px 0 0;font-size:14px">${esc(w.neverP)}</p>
    <div class="table-wrap">${fieldTable(w, never, 'never')}</div>
    <div class="note">${esc(w.cash)}</div>
    <h3>${esc(w.curlEx)}</h3>
    ${code(curlCreate, w)}
    <details><summary>${esc(w.jsEx)}</summary>${code(jsCreate, w)}</details>
    <details><summary>${esc(w.phpEx)}</summary>${code(phpCreate, w)}</details>
    <h3>${esc(w.okAnswer)}</h3>
    ${code(okAnswer, w)}
    <h3>${esc(w.keep)}</h3>
    <ul class="keep">
      <li><code>data.id</code> ${esc(w.keepId)}</li>
      <li><code>data.order_number</code> ${esc(w.keepNum)}</li>
      <li><code>data.tracking_token</code> ${esc(w.keepTok)} <code dir="ltr">${esc(o.trackBase)}TR3F9A1C22B7D0</code></li>
    </ul>
    <div class="note">${esc(w.hold)}</div>
  </section>` : ''}

  <section id="follow">
    <h2>${esc(w.h3)}</h2>
    <p>${esc(w.h3p)}</p>
    ${route('GET', '/orders/{id | order_number | tracking_token}')}
    ${code(curlGet, w)}
    ${code(getAnswer, w)}
    <h3>${esc(w.list)}</h3>
    ${route('GET', '/orders')}
    <p dir="auto" style="font-size:14px;color:var(--muted)">${esc(w.listP)}</p>
    ${code(curlFind, w)}
    <h3>${esc(w.statuses)}</h3>
    <div class="table-wrap"><table><thead><tr><th>${esc(w.status)}</th><th>${esc(w.meaning)}</th></tr></thead><tbody>
      ${statusOrder.map(st => `<tr><td dir="ltr"><code>${st}</code></td><td${finalStatus.includes(st) ? ' class="final"' : ''}>${esc(w.st[st])}</td></tr>`).join('')}
    </tbody></table></div>
    <p style="font-size:13.5px;color:var(--muted)">${esc(w.times)}</p>
    <h3>${esc(w.proofH)}</h3>
    <p>${esc(w.proofP)}</p>
    ${code(proofJson, w)}
  </section>

  ${write ? `<section id="cancel">
    <h2>${esc(w.h4)}</h2>
    <p>${esc(w.h4p)}</p>
    ${route('PATCH', '/orders/{id}/cancel')}
    ${code(curlCancel, w)}
  </section>` : ''}

  <section id="updates">
    <h2>${esc(w.hooks)}</h2>
    ${o.webhook?.url
      ? `<p>${esc(w.hooksOn)}</p><div class="box"><div class="value" dir="ltr">${esc(o.webhook.url)}</div></div>`
      : `<div class="note">${esc(w.hooksOff(co))}</div>`}
    <h3>${esc(w.events)}</h3>
    <div class="table-wrap"><table><tbody>${events.map(e => `<tr><td dir="ltr" style="width:40%"><code>${e}</code></td><td>${esc(w.ev[e])}</td></tr>`).join('')}</tbody></table></div>
    <h3>${esc(w.body)}</h3>
    <p>${esc(w.bodyP)}</p>
    ${code(hookBody, w)}
    <h3>${esc(w.headers)}</h3>
    <div class="table-wrap"><table><tbody>
      <tr><td dir="ltr" style="width:40%"><code>X-Traseallo-Event</code></td><td>${esc(w.hEvent)}</td></tr>
      <tr><td dir="ltr"><code>X-Traseallo-Signature</code></td><td>${esc(w.hSig)}</td></tr>
      <tr><td dir="ltr"><code>X-Traseallo-Timestamp</code></td><td>${esc(w.hTime)}</td></tr>
    </tbody></table></div>
    <h3>${esc(w.verify)}</h3>
    ${o.webhook?.secret ? `<div class="box"><div class="label">${esc(w.secretIs)}</div><div class="value" dir="ltr">${esc(secret)}</div></div>` : `<p>${esc(w.secretAsk(co))}</p>`}
    <details open><summary>Node.js</summary>${code(nodeVerify, w)}</details>
    <details><summary>PHP</summary>${code(phpVerify, w)}</details>
    <div class="note">${esc(w.reply)}</div>
  </section>

  <section id="errors">
    <h2>${esc(w.errors)}</h2>
    <div class="table-wrap"><table><thead><tr><th>${esc(w.code)}</th><th>${esc(w.when)}</th><th>${esc(w.todo)}</th></tr></thead><tbody>
      ${w.e.map(([c, when, todo]) => `<tr><td dir="ltr"><code>${c}</code></td><td>${esc(when)}</td><td>${esc(todo)}</td></tr>`).join('')}
    </tbody></table></div>
    <h3>${esc(w.tips)}</h3>
    <ul>${w.tipList(co).map(t => `<li>${esc(t)}</li>`).join('')}</ul>
  </section>

  <section id="postman">
    <h2>${esc(w.postman)}</h2>
    <p>${esc(w.postmanP)}</p>
    <a class="btn primary" download="${esc(`${co} API.postman_collection.json`)}" href="${postmanHref}">${esc(w.postmanBtn)}</a>
    <details><summary>${esc(w.postmanCopy)}</summary>${code(postman, w)}</details>
  </section>

  ${contact.length ? `<section id="help"><h2>${esc(w.help)}</h2><p>${esc(w.helpP(co))} ${contact.map(c => `<b dir="ltr">${esc(c)}</b>`).join(' · ')}</p></section>` : ''}

  <footer>${esc(co)} · ${esc(w.footer)}</footer>
</div>
<script>
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-copy]');
  if (!b) return;
  var text = b.parentNode.querySelector('pre').innerText;
  var done = function () { var t = b.textContent; b.textContent = ${JSON.stringify(w.copied)}; setTimeout(function () { b.textContent = t; }, 1600); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () {});
  else { var r = document.createRange(); r.selectNodeContents(b.parentNode.querySelector('pre')); var s = getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand('copy'); done(); }
});
</script>
</body>
</html>`;
}

/** A file name from the shipper's name that every system accepts */
export function guideFileName(shipper, lang) {
  const base = String(shipper || 'shipper').normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, '_').slice(0, 60) || 'shipper';
  return `API_guide_${base}${lang === 'ar' ? '_AR' : ''}.html`;
}

/** Saves the guide in the browser's downloads */
export function downloadGuide(html, fileName) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** The short message that goes with the file (WhatsApp or email) */
export function guideMessage({ lang, company, shipper, phone }) {
  if (lang === 'ar') {
    return `مرحبًا ${shipper}،\nمعك ${company}. تقدر الآن ترسل لنا طلبات التوصيل مباشرة من نظامك.\nأرسل الملف المرفق للمبرمج عندكم، وفيه كل ما يحتاجه: رابط الـ API ومفتاحك وأمثلة جاهزة.\nخل المفتاح سري ولا تشاركه مع أحد.${phone ? `\nلأي سؤال تواصل معنا على \u2066${phone}\u2069` : ''}`;
  }
  return `Hello ${shipper},\nThis is ${company}. You can now send us your delivery orders straight from your own system.\nPlease pass the attached file to your developer. It has everything: the API address, your key and ready examples.\nKeep the key private and do not share it.${phone ? `\nAny question, reach us on ${phone}` : ''}`;
}
