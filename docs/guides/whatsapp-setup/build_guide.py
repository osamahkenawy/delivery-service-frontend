"""
Builds the downloadable "Connect WhatsApp" guide (English + Arabic) as PDFs in
public/guides/whatsapp-setup-<lang>.pdf, served at /guides/… and linked from
Settings › WhatsApp (src/components/settings/WhatsAppConnect.jsx).

    python3 docs/guides/whatsapp-setup/build_guide.py      (run from delivery-service-frontend)

Field and button names come from src/i18n/locales/<lang>.json, so the guide always
matches the screen. Meta's own screen labels stay in English on purpose: tenants
must find them on Meta's pages. Steps checked against Meta's docs in October 2026
(Cloud API get-started, phone numbers, registration, system user tokens, messaging limits).
"""
import html
import json
import pathlib
import re
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[3]          # delivery-service-frontend
HERE = pathlib.Path(__file__).resolve().parent
OUT = ROOT / 'public' / 'guides'
LOGO = (ROOT / 'public/assets/images/logos/logo-full-color@3x.png').as_uri()
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

# Template texts (same as delivery-service-backend/src/lib/whatsapp.js) for the preview bubbles
SAMPLE = {
    'en': {'name': 'Mariam', 'order': 'ORD-2026-04511', 'company': 'Your company'},
    'ar': {'name': 'مريم', 'order': 'ORD-2026-04511', 'company': 'شركتك'},
}
TEMPLATES = {
    'en': [
        ('Order received', 'Hello {name}, your order {order} from {company} has been received. We will let you know when it is on its way.', True),
        ('On the way', 'Hello {name}, your order {order} from {company} is on its way to you. Tap the button below to follow it live.', True),
        ('Delivered', 'Hello {name}, your order {order} from {company} has been delivered. Thank you!', False),
        ('Not delivered', 'Hello {name}, we could not deliver your order {order} from {company} today. We will contact you to arrange a new delivery time.', True),
    ],
    'ar': [
        ('استلام الطلب', 'مرحبًا {name}، تم استلام طلبك {order} من {company}. سنُعلمك عندما يكون في الطريق إليك.', True),
        ('في الطريق', 'مرحبًا {name}، طلبك {order} من {company} في الطريق إليك. اضغط الزر أدناه لمتابعته مباشرة.', True),
        ('تم التسليم', 'مرحبًا {name}، تم تسليم طلبك {order} من {company}. شكرًا لك!', False),
        ('لم يتم التسليم', 'مرحبًا {name}، لم نتمكن من تسليم طلبك {order} من {company} اليوم. سنتواصل معك لترتيب موعد توصيل جديد.', True),
    ],
}
BUTTON = {'en': 'Track your order', 'ar': 'تتبع طلبك'}


def ui_labels(lang):
    d = json.loads((ROOT / f'src/i18n/locales/{lang}.json').read_text(encoding='utf-8'))
    w, s = d['whatsapp'], d['settings']
    return {
        'settings': s['title'], 'tab': s['tabs']['whatsapp'],
        'phone_id': w['phone_id'], 'waba_id': w['waba_id'], 'token': w['token'], 'pin': w['pin'],
        'langs': w['langs'], 'connect': w['connect'], 'check': w['check'], 'test': w['test'],
        'approved': w['approved'], 'disconnect': w['disconnect'], 'recreate': w['recreate'], 'rejected': w['rejected'],
    }


def esc(s):
    return html.escape(s, quote=False)


def ui(text):
    """Meta / Traseallo screen labels: bold, kept left-to-right inside Arabic text."""
    return f'<b class="ui"><bdi>{esc(text)}</bdi></b>'


def link(url, text=None):
    return f'<a href="https://{url}"><bdi>{esc(text or url)}</bdi></a>'


def ltr(text):
    """A Latin phrase with brackets inside Arabic text: isolate it so the brackets don't flip."""
    return f'<bdi dir="ltr">{esc(text)}</bdi>'


def content(lang):
    L = ui_labels(lang)
    if lang == 'en':
        return {
            'dir': 'ltr', 'lang': 'en',
            'title': 'Connect your WhatsApp Business number to Traseallo',
            'meta': 'Step-by-step guide · about 20 minutes · updated October 2026',
            'intro': ('Once connected, your customers automatically get WhatsApp messages from <b>your own number</b> when an order is '
                      'received, when it is on the way (with a “Track your order” button), when it is delivered, and when a delivery fails. '
                      'Meta bills you directly for each message; Traseallo adds no fee.'),
            'before_title': 'Before you start',
            'before': [
                'A Facebook account that is an admin of your company’s business portfolio on Meta. No portfolio yet? Create one at ' + link('business.facebook.com') + '.',
                'A phone number for the messages that can receive an SMS or a call and is <b>not</b> used on the WhatsApp or WhatsApp Business app. '
                'If it is, first delete that WhatsApp account on the phone (WhatsApp › Settings › Account › Delete my account); its chats are lost.',
                'A credit or debit card for Meta’s message fees (Meta usually refuses prepaid and virtual cards).',
                'Your Traseallo admin login.',
            ],
            'steps': [
                {'title': 'Create a Meta app', 'time': '3 min', 'url': 'developers.facebook.com/apps', 'items': [
                    'Open ' + link('developers.facebook.com/apps') + ' and log in with your Facebook account.',
                    'Click ' + ui('Create app') + '.',
                    'Enter an app name (for example “YourCompany – Traseallo”) and your email, then click ' + ui('Next') + '.',
                    'Choose the use case ' + ui('Connect with customers through WhatsApp') + ', then click ' + ui('Next') + '.',
                    'Select your business portfolio, then ' + ui('Next') + ' and ' + ui('Create app') + '. Enter your Facebook password if Meta asks for it.',
                ]},
                {'title': 'Add your business number and copy two IDs', 'time': '5 min', 'items': [
                    'In your new app, open ' + ui('Connect on WhatsApp') + ' › ' + ui('Quickstart') + ' and click ' + ui('Start using the API') +
                    '. You can always come back to this page from the left menu: ' + ui('WhatsApp') + ' › ' + ui('API Setup') + '.',
                    'Choose your WhatsApp Business account, or click ' + ui('Create a WhatsApp Business account') + '.',
                    'In the ' + ui('Send and receive messages') + ' section, open the ' + ui('From') + ' list and choose ' + ui('Add phone number') + '.',
                    'Enter the display name your customers will see (it must match your business; Meta reviews it), a category and the phone number. '
                    'Verify the number with the 6-digit code Meta sends by SMS or voice call.',
                    'Select your new number in the ' + ui('From') + ' list. Copy the two numbers shown under it and keep them for step 5: '
                    + ui('Phone number ID') + ' and ' + ui('WhatsApp Business Account ID') + '.',
                ], 'note': 'Don’t use the ' + ui('Generate access token') + ' button on this page: that token stops working after about 24 hours. Step 3 gives you a permanent one.'},
                {'title': 'Create a permanent access token', 'time': '5 min', 'url': 'business.facebook.com/latest/settings', 'items': [
                    'Open Business Settings at ' + link('business.facebook.com/latest/settings') + ' and choose your business portfolio.',
                    'In the left menu, under ' + ui('Users') + ', click ' + ui('System users') + ', then ' + ui('Add') + '.',
                    'Name it (for example “Traseallo”), set the role to ' + ui('Admin') + ' and click ' + ui('Create system user') + '.',
                    'Select the new system user and click ' + ui('Assign assets') + ': under ' + ui('Apps') + ' select your app and turn on '
                    + ui('Manage app') + ' (' + ui('Full control') + '); under ' + ui('WhatsApp accounts') + ' select your account and turn on '
                    + ui('Manage WhatsApp Business accounts') + ' (' + ui('Full control') + '). Click ' + ui('Assign assets') + '.',
                    'Click ' + ui('Generate token') + ' and choose your app. When asked when the token should expire, choose ' + ui('Never') +
                    '. Tick these permissions: ' + ui('whatsapp_business_messaging') + ', ' + ui('whatsapp_business_management') + ' and '
                    + ui('business_management') + ', then generate the token.',
                    'Copy the token right away: Meta shows it only once.',
                ], 'warn': 'Keep the token private. Don’t send it by email, WhatsApp or chat, not even to us. You paste it only into Traseallo (step 5), where it is stored encrypted.'},
                {'title': 'Add a payment method', 'time': '3 min', 'items': [
                    'In Business Settings, open ' + ui('Accounts') + ' › ' + ui('WhatsApp accounts') + ' and select your account.',
                    'Open the ' + ui('Settings') + ' tab and click ' + ui('Payment settings') + '.',
                    'Add a credit or debit card. Meta charges you directly for each message; the price depends on your customer’s country.',
                ]},
                {'title': 'Connect in Traseallo', 'time': '2 min', 'url': 'dispatch.traseallo.com/settings?tab=whatsapp', 'items': [
                    'Sign in to Traseallo as an admin and open ' + ui(L['settings']) + ' › ' + ui(L['tab']) + ', or go straight to ' + link('dispatch.traseallo.com/settings?tab=whatsapp'),
                    'Paste the ' + ui(L['phone_id']) + ', the ' + ui(L['waba_id']) + ' and the ' + ui(L['token']) + '.',
                    'Enter a ' + ui(L['pin']) + '. A new number has no two-step verification PIN yet: choose any 6 digits and write them down. '
                    'Traseallo uses the PIN to register your number with Meta’s API, which Meta’s own pages can’t do. '
                    'If your number already has a PIN, enter that one.',
                    'Choose the ' + ui(L['langs']) + ' and click ' + ui(L['connect']) + '.',
                    'Traseallo checks your details with Meta, registers your number and creates 4 message templates in your account. '
                    'Meta usually approves them within minutes; click ' + ui(L['check']) + ' to see their status.',
                    'When they show ' + ui(L['approved']) + ', send a message to your own phone with ' + ui(L['test']) + '.',
                ], 'done': 'Done. From now on your customers get WhatsApp updates automatically. You can switch each message type on or off on the same page.'},
            ],
            'form_caption': 'Where to paste the values in Traseallo',
            'preview_title': 'What your customers receive',
            'know_title': 'Good to know',
            'know': [
                '<b>Message limit:</b> a new business portfolio can message 250 different customers in 24 hours (outside a customer’s 24-hour reply window). '
                'Complete Meta’s business verification in Business Settings › Security Center to raise it to 2,000; after that it grows automatically with good message quality.',
                '<b>One number, one place:</b> the connected number works through the API only, so it can’t be used in the WhatsApp app at the same time. Use another number for chatting with customers.',
                '<b>Replies:</b> Traseallo sends updates only. Customer replies to these messages are not shown in Traseallo.',
                '<b>Disconnect anytime:</b> ' + ui(L['settings']) + ' › ' + ui(L['tab']) + ' › ' + ui(L['disconnect']) + '. Nothing changes in your Meta account.',
            ],
            'trouble_title': 'If something goes wrong',
            'trouble_head': ('Message in Traseallo', 'What to do'),
            'trouble': [
                ('The access token is not valid or has expired', 'Create the token again (step 3) with expiry “Never”, then paste the new one.'),
                ('The access token is missing permissions', 'In step 3, assign both assets with Full control, tick the 3 permissions and generate a new token.'),
                ('This phone number isn’t in that WhatsApp Business Account', 'Copy both IDs again from the same API Setup page (step 2, item 5).'),
                ('That PIN doesn’t match the two-step verification PIN', 'The number already has a PIN: enter it, or change it in WhatsApp Manager › Account tools › Phone numbers › your number › Two-step verification.'),
                ('A message type shows “' + L['rejected'] + '”', 'Click “' + L['recreate'] + '”. If Meta rejects it again, contact us.'),
            ],
            'help': 'Need help? Email ' + link('support@traseallo.com', 'support@traseallo.com').replace('https://', 'mailto:') + ' and we’ll connect it with you on a short call.',
            'step_word': 'Step', 'example': 'Example',
        }
    return {
        'dir': 'rtl', 'lang': 'ar',
        'title': 'ربط رقم واتساب للأعمال الخاص بك مع Traseallo',
        'meta': 'دليل خطوة بخطوة · حوالي 20 دقيقة · آخر تحديث: أكتوبر 2026',
        'intro': ('بعد الربط تصل لعملائك رسائل واتساب تلقائيًا من <b>رقمك أنت</b> عند استلام الطلب، وعندما يكون في الطريق (مع زر «تتبع طلبك»)، '
                  'وعند تسليمه، وعند تعذّر التسليم. تحاسبك Meta مباشرة عن كل رسالة، ولا يضيف Traseallo أي رسوم.'),
        'before_title': 'قبل أن تبدأ',
        'before': [
            'حساب فيسبوك بصلاحية مسؤول على حساب أعمال شركتك في ' + ltr('Meta (business portfolio)') + '. إن لم يكن لديك واحد فأنشئه من ' + link('business.facebook.com') + '.',
            'رقم هاتف للرسائل يستقبل رسالة SMS أو مكالمة، و<b>غير</b> مستخدم في تطبيق واتساب أو واتساب للأعمال. '
            'إذا كان مستخدمًا فاحذف حساب واتساب عليه أولًا (واتساب › الإعدادات › الحساب › حذف حسابي)، وستُحذف محادثاته.',
            'بطاقة ائتمان أو خصم لرسوم رسائل Meta (لا تقبل Meta غالبًا البطاقات المدفوعة مسبقًا أو الافتراضية).',
            'بيانات دخولك كمسؤول في Traseallo.',
        ],
        'steps': [
            {'title': 'إنشاء تطبيق في Meta', 'time': '3 دقائق', 'url': 'developers.facebook.com/apps', 'items': [
                'افتح ' + link('developers.facebook.com/apps') + ' وسجّل الدخول بحساب فيسبوك.',
                'اضغط ' + ui('Create app') + '.',
                'أدخل اسمًا للتطبيق (مثل «اسم شركتك – Traseallo») وبريدك الإلكتروني، ثم اضغط ' + ui('Next') + '.',
                'اختر حالة الاستخدام ' + ui('Connect with customers through WhatsApp') + '، ثم اضغط ' + ui('Next') + '.',
                'اختر حساب أعمالك ' + ltr('(business portfolio)') + '، ثم ' + ui('Next') + ' ثم ' + ui('Create app') + '. أدخل كلمة مرور فيسبوك إذا طلبتها Meta.',
            ]},
            {'title': 'إضافة رقمك ونسخ المعرّفين', 'time': '5 دقائق', 'items': [
                'في التطبيق الجديد افتح ' + ui('Connect on WhatsApp') + ' › ' + ui('Quickstart') + ' واضغط ' + ui('Start using the API') +
                '. يمكنك الرجوع إلى هذه الصفحة دائمًا من القائمة الجانبية: ' + ui('WhatsApp') + ' › ' + ui('API Setup') + '.',
                'اختر حساب واتساب للأعمال الخاص بك، أو اضغط ' + ui('Create a WhatsApp Business account') + '.',
                'في قسم ' + ui('Send and receive messages') + ' افتح قائمة ' + ui('From') + ' واختر ' + ui('Add phone number') + '.',
                'أدخل الاسم الذي سيظهر لعملائك (يجب أن يطابق اسم نشاطك، وتراجعه Meta) والفئة ورقم الهاتف، '
                'ثم أكّد الرقم بالرمز المكوّن من 6 أرقام الذي ترسله Meta عبر SMS أو مكالمة.',
                'اختر رقمك الجديد من قائمة ' + ui('From') + '، وانسخ الرقمين الظاهرين أسفلها واحتفظ بهما للخطوة 5: '
                + ui('Phone number ID') + ' و' + ui('WhatsApp Business Account ID') + '.',
            ], 'note': 'لا تستخدم زر ' + ui('Generate access token') + ' في هذه الصفحة، فهذا الرمز يتوقف بعد نحو 24 ساعة. الخطوة 3 تعطيك رمزًا دائمًا.'},
            {'title': 'إنشاء رمز وصول دائم', 'time': '5 دقائق', 'url': 'business.facebook.com/latest/settings', 'items': [
                'افتح إعدادات الأعمال من ' + link('business.facebook.com/latest/settings') + ' واختر حساب أعمالك.',
                'من القائمة الجانبية، تحت ' + ui('Users') + '، اضغط ' + ui('System users') + ' ثم ' + ui('Add') + '.',
                'سمّه (مثل «Traseallo»)، واجعل الدور ' + ui('Admin') + '، ثم اضغط ' + ui('Create system user') + '.',
                'اختر مستخدم النظام الجديد واضغط ' + ui('Assign assets') + ': من ' + ui('Apps') + ' اختر تطبيقك وفعّل '
                + ui('Manage app') + ' بصلاحية ' + ui('Full control') + '، ومن ' + ui('WhatsApp accounts') + ' اختر حسابك وفعّل '
                + ui('Manage WhatsApp Business accounts') + ' بصلاحية ' + ui('Full control') + '. ثم اضغط ' + ui('Assign assets') + '.',
                'اضغط ' + ui('Generate token') + ' واختر تطبيقك. عند سؤالك عن مدة صلاحية الرمز اختر ' + ui('Never') +
                '. فعّل هذه الصلاحيات: ' + ui('whatsapp_business_messaging') + ' و' + ui('whatsapp_business_management') + ' و'
                + ui('business_management') + '، ثم أنشئ الرمز.',
                'انسخ الرمز فورًا، فـMeta تعرضه مرة واحدة فقط.',
            ], 'warn': 'حافظ على سرية الرمز: لا ترسله بالبريد أو واتساب أو أي محادثة، ولا حتى إلينا. الصقه في Traseallo فقط (الخطوة 5)، حيث يُحفظ مشفّرًا.'},
            {'title': 'إضافة طريقة دفع', 'time': '3 دقائق', 'items': [
                'في إعدادات الأعمال افتح ' + ui('Accounts') + ' › ' + ui('WhatsApp accounts') + ' واختر حسابك.',
                'افتح تبويب ' + ui('Settings') + ' واضغط ' + ui('Payment settings') + '.',
                'أضف بطاقة ائتمان أو خصم. تحاسبك Meta مباشرة عن كل رسالة، ويختلف السعر حسب بلد العميل.',
            ]},
            {'title': 'الربط في Traseallo', 'time': 'دقيقتان', 'url': 'dispatch.traseallo.com/settings?tab=whatsapp', 'items': [
                'سجّل الدخول إلى Traseallo كمسؤول وافتح ' + ui(L['settings']) + ' › ' + ui(L['tab']) + '، أو افتح الرابط مباشرة: ' + link('dispatch.traseallo.com/settings?tab=whatsapp'),
                'الصق ' + ui(L['phone_id']) + ' و' + ui(L['waba_id']) + ' و' + ui(L['token']) + '.',
                'أدخل ' + ui(L['pin']) + '. الرقم الجديد ليس له رمز تحقق بخطوتين بعد: اختر أي 6 أرقام واحفظها. '
                'يستخدم Traseallo هذا الرمز لتسجيل رقمك في واجهة Meta البرمجية، وهو ما لا يمكن فعله من صفحات Meta نفسها. '
                'إذا كان لرقمك رمز من قبل، فأدخله.',
                'اختر ' + ui(L['langs']) + ' واضغط ' + ui(L['connect']) + '.',
                'يتحقق Traseallo من بياناتك مع Meta، ويسجّل رقمك، وينشئ 4 قوالب رسائل في حسابك. '
                'توافق عليها Meta عادة خلال دقائق، واضغط ' + ui(L['check']) + ' لمتابعة حالتها.',
                'عندما تظهر ' + ui(L['approved']) + ' أرسل رسالة إلى هاتفك من ' + ui(L['test']) + '.',
            ], 'done': 'انتهيت! من الآن تصل لعملائك تحديثات واتساب تلقائيًا، ويمكنك تشغيل أو إيقاف كل نوع من الرسائل من الصفحة نفسها.'},
        ],
        'form_caption': 'أين تلصق القيم في Traseallo',
        'preview_title': 'ما يصل إلى عملائك',
        'know_title': 'معلومات مهمة',
        'know': [
            '<b>حد الرسائل:</b> يستطيع حساب الأعمال الجديد مراسلة 250 عميلًا مختلفًا خلال 24 ساعة (خارج نافذة رد العميل البالغة 24 ساعة). '
            'أكمل توثيق نشاطك في Business Settings › Security Center لرفع الحد إلى 2,000، ثم يزيد تلقائيًا مع جودة الرسائل.',
            '<b>رقم واحد لمكان واحد:</b> الرقم المربوط يعمل عبر الواجهة البرمجية فقط، فلا يمكن استخدامه في تطبيق واتساب في الوقت نفسه. استخدم رقمًا آخر للمحادثة مع العملاء.',
            '<b>الردود:</b> يرسل Traseallo التحديثات فقط، ولا تظهر ردود العملاء على هذه الرسائل داخل Traseallo.',
            '<b>الفصل في أي وقت:</b> ' + ui(L['settings']) + ' › ' + ui(L['tab']) + ' › ' + ui(L['disconnect']) + '. لا يتغير شيء في حسابك على Meta.',
        ],
        'trouble_title': 'إذا ظهرت مشكلة',
        'trouble_head': ('الرسالة في Traseallo', 'ماذا تفعل'),
        'trouble': [
            ('The access token is not valid or has expired', 'أنشئ الرمز من جديد (الخطوة 3) بصلاحية «Never»، ثم الصق الرمز الجديد.'),
            ('The access token is missing permissions', 'في الخطوة 3 امنح الأصلين مع Full control، وفعّل الصلاحيات الثلاث، وأنشئ رمزًا جديدًا.'),
            ('This phone number isn’t in that WhatsApp Business Account', 'انسخ المعرّفين من جديد من صفحة API Setup نفسها (الخطوة 2، البند 5).'),
            ('That PIN doesn’t match the two-step verification PIN', 'للرقم رمز PIN من قبل: أدخله، أو غيّره من WhatsApp Manager › Account tools › Phone numbers › رقمك › Two-step verification.'),
            ('نوع رسالة يظهر «' + L['rejected'] + '»', 'اضغط «' + L['recreate'] + '». إذا رفضته Meta مرة أخرى فتواصل معنا.'),
        ],
        'help': 'تحتاج مساعدة؟ راسلنا على ' + link('support@traseallo.com', 'support@traseallo.com').replace('https://', 'mailto:') + ' وسنربطه معك في مكالمة قصيرة.',
        'step_word': 'الخطوة', 'example': 'مثال',
    }


CSS = """
@page { size: A4; margin: 14mm 14mm 16mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: 'Inter', 'IBM Plex Sans Arabic', system-ui, sans-serif; color: #1e293b; font-size: 10.5pt; line-height: 1.55; }
[dir=rtl] body, body[dir=rtl] { font-family: 'IBM Plex Sans Arabic', 'Inter', system-ui, sans-serif; font-size: 10.5pt; line-height: 1.75; }
a { color: #1d4ed8; text-decoration: none; white-space: nowrap; }
b.ui { font-weight: 650; color: #0f172a; background: #f1f5f9; border-radius: 4px; padding: 0 3px; white-space: nowrap; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-bottom: 12px; border-bottom: 3px solid #213c66; }
.head img { height: 34px; }
.head .tag { font-size: 9pt; color: #64748b; text-align: end; }
h1 { font-size: 19pt; line-height: 1.25; margin: 16px 0 4px; color: #213c66; }
.meta { color: #64748b; font-size: 9.5pt; margin-bottom: 10px; }
.intro { margin: 0 0 14px; font-size: 11pt; }
.box { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 14px; margin: 0 0 12px; break-inside: avoid; }
.box h2 { font-size: 11.5pt; margin: 0 0 6px; color: #213c66; }
.check { list-style: none; margin: 0; padding: 0; }
.check li { position: relative; padding-inline-start: 22px; margin: 4px 0; }
.check li::before { content: ''; position: absolute; inset-inline-start: 0; top: 4px; width: 12px; height: 12px; border: 1.5px solid #94a3b8; border-radius: 3px; }
.step { border: 1px solid #e2e8f0; border-radius: 12px; margin: 0 0 12px; }
.step ol li, .note, .warn, .done, .form { break-inside: avoid; }
.step-h { break-after: avoid; border-radius: 12px 12px 0 0; display: flex; align-items: center; gap: 10px; padding: 9px 14px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
.num { flex: none; width: 26px; height: 26px; border-radius: 50%; background: #ef5a3c; color: #fff; font-weight: 700; display: grid; place-items: center; font-size: 11pt; }
.step-h h3 { margin: 0; font-size: 12pt; color: #0f172a; flex: 1; }
.time { font-size: 9pt; color: #475569; background: #fff; border: 1px solid #e2e8f0; border-radius: 999px; padding: 1px 9px; white-space: nowrap; }
.step ol { margin: 8px 0 8px; padding-inline-start: 34px; padding-inline-end: 14px; }
.step ol li { margin: 4px 0; padding-inline-start: 2px; }
.note, .warn, .done { margin: 0 14px 10px; padding: 7px 10px; border-radius: 8px; font-size: 9.8pt; }
.note { background: #f0f9ff; color: #075985; }
.warn { background: #fff7ed; color: #9a3412; }
.done { background: #f0fdf4; color: #166534; font-weight: 600; }
.form { margin: 2px 14px 12px; border: 1px dashed #94a3b8; border-radius: 10px; padding: 10px 12px; background: #fff; break-inside: avoid; }
.form .cap { font-size: 9pt; color: #64748b; margin-bottom: 6px; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; }
.f label { display: block; font-size: 8.8pt; font-weight: 600; color: #334155; margin-bottom: 3px; }
.f .in { height: 26px; border: 1px solid #cbd5e1; border-radius: 6px; padding: 0 8px; display: flex; align-items: center; font-family: ui-monospace, Menlo, monospace; font-size: 9pt; color: #94a3b8; direction: ltr; }
.f.full { grid-column: 1 / -1; }
.btn { display: inline-block; margin-top: 9px; background: #213c66; color: #fff; border-radius: 7px; padding: 5px 14px; font-size: 9.5pt; font-weight: 600; }
.chips { display: flex; gap: 12px; font-size: 9pt; margin-top: 8px; color: #334155; align-items: center; }
.chips span::before { content: '☑ '; color: #213c66; }
.bubbles { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.bubble { background: #e7fbe6; border-radius: 10px; padding: 8px 10px; font-size: 9.5pt; break-inside: avoid; }
.bubble .k { font-size: 8.5pt; color: #166534; font-weight: 700; margin-bottom: 2px; }
.bubble .bt { margin-top: 6px; border-top: 1px solid #bbe5ba; padding-top: 5px; text-align: center; color: #0b7f62; font-weight: 600; font-size: 9pt; }
.know li { margin: 4px 0; }
table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
th, td { text-align: start; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; }
th { background: #f8fafc; color: #334155; font-size: 9pt; }
td.msg { font-family: ui-monospace, Menlo, monospace; font-size: 8.6pt; color: #9f1239; width: 42%; text-align: left; }
td.msg-local { color: #9f1239; width: 42%; font-weight: 600; }
.help { margin-top: 10px; padding: 9px 12px; border-radius: 10px; background: #213c66; color: #fff; break-inside: avoid; }
.help a { color: #fde68a; }
.pb { break-before: page; }
"""


def form_block(lang, c):
    L = ui_labels(lang)
    return f"""
    <div class="form">
      <div class="cap">{esc(c['form_caption'])} · {esc(L['settings'])} › {esc(L['tab'])}</div>
      <div class="grid">
        <div class="f"><label>{esc(L['phone_id'])}</label><div class="in">123456789012345</div></div>
        <div class="f"><label>{esc(L['waba_id'])}</label><div class="in">109876543210987</div></div>
        <div class="f full"><label>{esc(L['token'])}</label><div class="in">EAAG••••••••••••••••••••••••••••••••</div></div>
        <div class="f"><label>{esc(L['pin'])}</label><div class="in">••••••</div></div>
      </div>
      <div class="chips"><b>{esc(L['langs'])}:</b><span>English</span><span>العربية</span></div>
      <div class="btn">{esc(L['connect'])}</div>
    </div>"""


def page(lang):
    c = content(lang)
    s = SAMPLE[lang]
    steps_html = []
    for i, st in enumerate(c['steps'], 1):
        items = ''.join(f'<li>{it}</li>' for it in st['items'])
        extra = ''
        for k in ('note', 'warn'):
            if st.get(k):
                extra += f'<div class="{k}">{st[k]}</div>'
        if i == 5:
            extra += form_block(lang, c)
        if st.get('done'):
            extra += f'<div class="done">{st["done"]}</div>'
        steps_html.append(f"""
      <section class="step">
        <div class="step-h"><span class="num">{i}</span><h3>{esc(c['step_word'])} {i} · {esc(st['title'])}</h3><span class="time">{esc(st['time'])}</span></div>
        <ol>{items}</ol>{extra}
      </section>""")
    bubbles = ''.join(
        f'<div class="bubble"><div class="k">{esc(k)}</div>{esc(t.format(**s))}'
        + (f'<div class="bt">↗ {esc(BUTTON[lang])}</div>' if btn else '') + '</div>'
        for k, t, btn in TEMPLATES[lang])
    # Server messages are English (shown as they appear on screen); a row written in Arabic stays Arabic
    trouble = ''.join(
        (f'<tr><td class="msg" dir="ltr">{esc(m)}</td>' if re.match(r'[A-Za-z]', m) else f'<tr><td class="msg-local">{esc(m)}</td>')
        + f'<td>{esc(w)}</td></tr>' for m, w in c['trouble'])
    before = ''.join(f'<li>{b}</li>' for b in c['before'])
    know = ''.join(f'<li>{k}</li>' for k in c['know'])
    return f"""<!doctype html>
<html lang="{c['lang']}" dir="{c['dir']}">
<head>
<meta charset="utf-8">
<title>{esc(c['title'])}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=block" rel="stylesheet">
<style>{CSS}</style>
</head>
<body dir="{c['dir']}">
  <div class="head"><img src="{LOGO}" alt="Traseallo"><div class="tag">WhatsApp Business · Cloud API</div></div>
  <h1>{esc(c['title'])}</h1>
  <div class="meta">{esc(c['meta'])}</div>
  <p class="intro">{c['intro']}</p>
  <div class="box"><h2>{esc(c['before_title'])}</h2><ul class="check">{before}</ul></div>
  {''.join(steps_html)}
  <div class="box"><h2>{esc(c['preview_title'])} <span style="font-weight:400;color:#64748b;font-size:9pt">({esc(c['example'])})</span></h2><div class="bubbles">{bubbles}</div></div>
  <div class="box know"><h2>{esc(c['know_title'])}</h2><ul>{know}</ul></div>
  <div class="box"><h2>{esc(c['trouble_title'])}</h2>
    <table><thead><tr><th>{esc(c['trouble_head'][0])}</th><th>{esc(c['trouble_head'][1])}</th></tr></thead><tbody>{trouble}</tbody></table>
  </div>
  <div class="help">{c['help']}</div>
</body>
</html>
"""


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for lang in ('en', 'ar'):
        src = HERE / f'guide.{lang}.html'
        src.write_text(page(lang), encoding='utf-8')
        pdf = OUT / f'whatsapp-setup-{lang}.pdf'
        subprocess.run([
            CHROME, '--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--virtual-time-budget=15000',
            '--run-all-compositor-stages-before-draw', f'--print-to-pdf={pdf}', src.as_uri(),
        ], check=True, capture_output=True)
        print('wrote', pdf.relative_to(ROOT), pdf.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
