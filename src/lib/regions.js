/* ── Country → Regions/Subdivisions mapping ── */
export const COUNTRY_REGIONS = {
  // Al Ain on its own, after Abu Dhabi (owner, Nov 22 2026: "اماره العين منفصله"); old orders and zones keep what they have
  'United Arab Emirates': ['Dubai','Abu Dhabi','Al Ain','Sharjah','Ajman','Ras Al Khaimah','Fujairah','Umm Al Quwain'],
  'Saudi Arabia': ['Riyadh','Makkah','Madinah','Eastern Province','Asir','Tabuk','Hail','Northern Borders','Jazan','Najran','Al Baha','Al Jawf','Qassim'],
  'Kuwait': ['Al Asimah','Hawalli','Farwaniya','Mubarak Al-Kabeer','Ahmadi','Jahra'],
  'Bahrain': ['Capital','Muharraq','Northern','Southern'],
  'Oman': ['Muscat','Dhofar','Al Batinah North','Al Batinah South','Al Dakhiliyah','Al Sharqiyah North','Al Sharqiyah South','Al Dhahirah','Al Buraimi','Musandam','Al Wusta'],
  'Qatar': ['Doha','Al Rayyan','Al Wakrah','Al Khor','Al Shamal','Umm Salal','Al Daayen','Al Shahaniya'],
  'Jordan': ['Amman','Irbid','Zarqa','Balqa','Mafraq','Karak','Tafilah','Ma\'an','Ajloun','Jerash','Madaba','Aqaba'],
  'Egypt': ['Cairo','Giza','Alexandria','Qalyubia','Dakahlia','Sharqia','Gharbia','Monufia','Beheira','Kafr El Sheikh','Damietta','Port Said','Ismailia','Suez','North Sinai','South Sinai','Red Sea','Aswan','Luxor','Qena','Sohag','Asyut','Minya','Beni Suef','Fayoum','New Valley','Matrouh'],
  'Iraq': ['Baghdad','Basra','Nineveh','Erbil','Sulaymaniyah','Duhok','Kirkuk','Diyala','Anbar','Najaf','Karbala','Babil','Wasit','Maysan','Dhi Qar','Muthanna','Qadisiyyah','Saladin'],
  'Lebanon': ['Beirut','Mount Lebanon','North Lebanon','South Lebanon','Bekaa','Baalbek-Hermel','Akkar','Nabatieh'],
  'United States': ['Alabama','Alaska','Arizona','Arkansas','California','Colorado','Connecticut','Delaware','Florida','Georgia','Hawaii','Idaho','Illinois','Indiana','Iowa','Kansas','Kentucky','Louisiana','Maine','Maryland','Massachusetts','Michigan','Minnesota','Mississippi','Missouri','Montana','Nebraska','Nevada','New Hampshire','New Jersey','New Mexico','New York','North Carolina','North Dakota','Ohio','Oklahoma','Oregon','Pennsylvania','Rhode Island','South Carolina','South Dakota','Tennessee','Texas','Utah','Vermont','Virginia','Washington','West Virginia','Wisconsin','Wyoming'],
  'United Kingdom': ['England','Scotland','Wales','Northern Ireland'],
  'India': ['Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Delhi'],
  'Pakistan': ['Punjab','Sindh','Khyber Pakhtunkhwa','Balochistan','Islamabad','Gilgit-Baltistan','Azad Kashmir'],
  'Turkey': ['Istanbul','Ankara','Izmir','Antalya','Bursa','Adana','Konya','Gaziantep','Mersin','Kayseri','Diyarbakır','Adıyaman','Afyonkarahisar','Ağrı','Aksaray','Amasya','Ardahan','Artvin','Aydın','Balıkesir','Bartın','Batman','Bayburt','Bilecik','Bingöl','Bitlis','Bolu','Burdur','Çanakkale','Çankırı','Çorum','Denizli','Düzce','Edirne','Elazığ','Erzincan','Erzurum','Eskişehir','Giresun','Gümüşhane','Hakkâri','Hatay','Iğdır','Isparta','Kahramanmaraş','Karabük','Karaman','Kars','Kastamonu','Kırıkkale','Kırklareli','Kırşehir','Kilis','Kocaeli','Kütahya','Malatya','Manisa','Mardin','Muğla','Muş','Nevşehir','Niğde','Ordu','Osmaniye','Rize','Sakarya','Samsun','Siirt','Sinop','Sivas','Şanlıurfa','Şırnak','Tekirdağ','Tokat','Trabzon','Tunceli','Uşak','Van','Yalova','Yozgat','Zonguldak'],
  'Morocco': ['Casablanca-Settat','Rabat-Salé-Kénitra','Tanger-Tétouan-Al Hoceïma','Fès-Meknès','Marrakech-Safi','Souss-Massa','Drâa-Tafilalet','Béni Mellal-Khénifra','Oriental','Guelmim-Oued Noun','Laâyoune-Sakia El Hamra','Dakhla-Oued Ed-Dahab'],
  'Tunisia': ['Tunis','Ariana','Ben Arous','Manouba','Sousse','Sfax','Nabeul','Monastir','Bizerte','Gabès','Kairouan','Médenine','Béja','Jendouba','Kef','Siliana','Zaghouan','Mahdia','Kasserine','Sidi Bouzid','Gafsa','Tozeur','Kebili','Tataouine'],
  // Nov 13 2026 (owner: the order's emirate in the UAE, the country's own division elsewhere): more countries.
  // Stored as written here (the names the map gives, matched by matchRegion; English for Japan and China)
  'Spain': ['A Coruña','Álava','Albacete','Alicante','Almería','Asturias','Ávila','Badajoz','Barcelona','Bizkaia','Burgos','Cáceres','Cádiz','Cantabria','Castellón','Ceuta','Ciudad Real','Córdoba','Cuenca','Gipuzkoa','Girona','Granada','Guadalajara','Huelva','Huesca','Illes Balears','Jaén','La Rioja','Las Palmas','León','Lleida','Lugo','Madrid','Málaga','Melilla','Murcia','Navarra','Ourense','Palencia','Pontevedra','Salamanca','Santa Cruz de Tenerife','Segovia','Sevilla','Soria','Tarragona','Teruel','Toledo','Valencia','Valladolid','Zamora','Zaragoza'],
  'Portugal': ['Aveiro','Beja','Braga','Bragança','Castelo Branco','Coimbra','Évora','Faro','Guarda','Leiria','Lisboa','Portalegre','Porto','Santarém','Setúbal','Viana do Castelo','Vila Real','Viseu','Açores','Madeira'],
  'France': ['Auvergne-Rhône-Alpes','Bourgogne-Franche-Comté','Bretagne','Centre-Val de Loire','Corse','Grand Est','Hauts-de-France','Île-de-France','Normandie','Nouvelle-Aquitaine','Occitanie','Pays de la Loire','Provence-Alpes-Côte d\'Azur','Guadeloupe','Martinique','Guyane','La Réunion','Mayotte'],
  'Germany': ['Baden-Württemberg','Bayern','Berlin','Brandenburg','Bremen','Hamburg','Hessen','Mecklenburg-Vorpommern','Niedersachsen','Nordrhein-Westfalen','Rheinland-Pfalz','Saarland','Sachsen','Sachsen-Anhalt','Schleswig-Holstein','Thüringen'],
  'Italy': ['Abruzzo','Basilicata','Calabria','Campania','Emilia-Romagna','Friuli-Venezia Giulia','Lazio','Liguria','Lombardia','Marche','Molise','Piemonte','Puglia','Sardegna','Sicilia','Toscana','Trentino-Alto Adige','Umbria','Valle d\'Aosta','Veneto'],
  'Mexico': ['Aguascalientes','Baja California','Baja California Sur','Campeche','Chiapas','Chihuahua','Ciudad de México','Coahuila','Colima','Durango','Guanajuato','Guerrero','Hidalgo','Jalisco','México','Michoacán','Morelos','Nayarit','Nuevo León','Oaxaca','Puebla','Querétaro','Quintana Roo','San Luis Potosí','Sinaloa','Sonora','Tabasco','Tamaulipas','Tlaxcala','Veracruz','Yucatán','Zacatecas'],
  'Colombia': ['Amazonas','Antioquia','Arauca','Atlántico','Bogotá','Bolívar','Boyacá','Caldas','Caquetá','Casanare','Cauca','Cesar','Chocó','Córdoba','Cundinamarca','Guainía','Guaviare','Huila','La Guajira','Magdalena','Meta','Nariño','Norte de Santander','Putumayo','Quindío','Risaralda','San Andrés y Providencia','Santander','Sucre','Tolima','Valle del Cauca','Vaupés','Vichada'],
  'Argentina': ['Buenos Aires','Ciudad Autónoma de Buenos Aires','Catamarca','Chaco','Chubut','Córdoba','Corrientes','Entre Ríos','Formosa','Jujuy','La Pampa','La Rioja','Mendoza','Misiones','Neuquén','Río Negro','Salta','San Juan','San Luis','Santa Cruz','Santa Fe','Santiago del Estero','Tierra del Fuego','Tucumán'],
  'Chile': ['Arica y Parinacota','Tarapacá','Antofagasta','Atacama','Coquimbo','Valparaíso','Región Metropolitana de Santiago','O\'Higgins','Maule','Ñuble','Biobío','La Araucanía','Los Ríos','Los Lagos','Aysén','Magallanes'],
  'Peru': ['Amazonas','Áncash','Apurímac','Arequipa','Ayacucho','Cajamarca','Callao','Cusco','Huancavelica','Huánuco','Ica','Junín','La Libertad','Lambayeque','Lima','Loreto','Madre de Dios','Moquegua','Pasco','Piura','Puno','San Martín','Tacna','Tumbes','Ucayali'],
  'Brazil': ['Acre','Alagoas','Amapá','Amazonas','Bahia','Ceará','Distrito Federal','Espírito Santo','Goiás','Maranhão','Mato Grosso','Mato Grosso do Sul','Minas Gerais','Pará','Paraíba','Paraná','Pernambuco','Piauí','Rio de Janeiro','Rio Grande do Norte','Rio Grande do Sul','Rondônia','Roraima','Santa Catarina','São Paulo','Sergipe','Tocantins'],
  'Canada': ['Alberta','British Columbia','Manitoba','New Brunswick','Newfoundland and Labrador','Nova Scotia','Ontario','Prince Edward Island','Quebec','Saskatchewan','Northwest Territories','Nunavut','Yukon'],
  'Australia': ['Australian Capital Territory','New South Wales','Northern Territory','Queensland','South Australia','Tasmania','Victoria','Western Australia'],
  'Japan': ['Hokkaido','Aomori','Iwate','Miyagi','Akita','Yamagata','Fukushima','Ibaraki','Tochigi','Gunma','Saitama','Chiba','Tokyo','Kanagawa','Niigata','Toyama','Ishikawa','Fukui','Yamanashi','Nagano','Gifu','Shizuoka','Aichi','Mie','Shiga','Kyoto','Osaka','Hyogo','Nara','Wakayama','Tottori','Shimane','Okayama','Hiroshima','Yamaguchi','Tokushima','Kagawa','Ehime','Kochi','Fukuoka','Saga','Nagasaki','Kumamoto','Oita','Miyazaki','Kagoshima','Okinawa'],
  'China': ['Beijing','Tianjin','Hebei','Shanxi','Inner Mongolia','Liaoning','Jilin','Heilongjiang','Shanghai','Jiangsu','Zhejiang','Anhui','Fujian','Jiangxi','Shandong','Henan','Hubei','Hunan','Guangdong','Guangxi','Hainan','Chongqing','Sichuan','Guizhou','Yunnan','Tibet','Shaanxi','Gansu','Qinghai','Ningxia','Xinjiang'],
  'Kenya': ['Nairobi','Mombasa','Kwale','Kilifi','Tana River','Lamu','Taita Taveta','Garissa','Wajir','Mandera','Marsabit','Isiolo','Meru','Tharaka Nithi','Embu','Kitui','Machakos','Makueni','Nyandarua','Nyeri','Kirinyaga','Murang\'a','Kiambu','Turkana','West Pokot','Samburu','Trans Nzoia','Uasin Gishu','Elgeyo Marakwet','Nandi','Baringo','Laikipia','Nakuru','Narok','Kajiado','Kericho','Bomet','Kakamega','Vihiga','Bungoma','Busia','Siaya','Kisumu','Homa Bay','Migori','Kisii','Nyamira'],
  'Tanzania': ['Arusha','Dar es Salaam','Dodoma','Geita','Iringa','Kagera','Katavi','Kigoma','Kilimanjaro','Lindi','Manyara','Mara','Mbeya','Morogoro','Mtwara','Mwanza','Njombe','Pemba North','Pemba South','Pwani','Rukwa','Ruvuma','Shinyanga','Simiyu','Singida','Songwe','Tabora','Tanga','Zanzibar North','Zanzibar South','Zanzibar West'],
  'Nigeria': ['Abia','Adamawa','Akwa Ibom','Anambra','Bauchi','Bayelsa','Benue','Borno','Cross River','Delta','Ebonyi','Edo','Ekiti','Enugu','Federal Capital Territory','Gombe','Imo','Jigawa','Kaduna','Kano','Katsina','Kebbi','Kogi','Kwara','Lagos','Nasarawa','Niger','Ogun','Ondo','Osun','Oyo','Plateau','Rivers','Sokoto','Taraba','Yobe','Zamfara'],
  'South Africa': ['Eastern Cape','Free State','Gauteng','KwaZulu-Natal','Limpopo','Mpumalanga','North West','Northern Cape','Western Cape'],
};

/* ── Country → Region label (en/ar) ── */
export const COUNTRY_REGION_LABEL = {
  'United Arab Emirates': { en: 'Emirate', ar: 'الإمارة' },
  'Saudi Arabia': { en: 'Province', ar: 'المنطقة' },
  'Kuwait': { en: 'Governorate', ar: 'المحافظة' },
  'Bahrain': { en: 'Governorate', ar: 'المحافظة' },
  'Oman': { en: 'Governorate', ar: 'المحافظة' },
  'Qatar': { en: 'Municipality', ar: 'البلدية' },
  'Jordan': { en: 'Governorate', ar: 'المحافظة' },
  'Egypt': { en: 'Governorate', ar: 'المحافظة' },
  'Iraq': { en: 'Governorate', ar: 'المحافظة' },
  'Lebanon': { en: 'Governorate', ar: 'المحافظة' },
  'United States': { en: 'State', ar: 'الولاية' },
  'United Kingdom': { en: 'Region', ar: 'المنطقة' },
  'India': { en: 'State', ar: 'الولاية' },
  'Pakistan': { en: 'Province', ar: 'المقاطعة' },
  'Turkey': { en: 'Province', ar: 'المحافظة' },
  'Morocco': { en: 'Region', ar: 'الجهة' },
  'Tunisia': { en: 'Governorate', ar: 'الولاية' },
  'Spain': { en: 'Province', ar: 'المقاطعة' },
  'Portugal': { en: 'District', ar: 'المقاطعة' },
  'France': { en: 'Region', ar: 'المنطقة' },
  'Germany': { en: 'State', ar: 'الولاية' },
  'Italy': { en: 'Region', ar: 'المنطقة' },
  'Mexico': { en: 'State', ar: 'الولاية' },
  'Colombia': { en: 'Department', ar: 'المقاطعة' },
  'Argentina': { en: 'Province', ar: 'المقاطعة' },
  'Chile': { en: 'Region', ar: 'المنطقة' },
  'Peru': { en: 'Department', ar: 'المقاطعة' },
  'Brazil': { en: 'State', ar: 'الولاية' },
  'Canada': { en: 'Province', ar: 'المقاطعة' },
  'Australia': { en: 'State', ar: 'الولاية' },
  'Japan': { en: 'Prefecture', ar: 'المحافظة' },
  'China': { en: 'Province', ar: 'المقاطعة' },
  'Kenya': { en: 'County', ar: 'المقاطعة' },
  'Tanzania': { en: 'Region', ar: 'المنطقة' },
  'Nigeria': { en: 'State', ar: 'الولاية' },
  'South Africa': { en: 'Province', ar: 'المقاطعة' },
};

/* Other spellings of the keys above. Tenants that never saved Settings › General keep the
   DB/auth default country 'UAE', which would otherwise match nothing here (empty emirate
   list, no auto-detected region, fallback map centre). */
const COUNTRY_ALIASES = { UAE: 'United Arab Emirates', AE: 'United Arab Emirates' };
export const normalizeCountry = (country) => COUNTRY_ALIASES[country] || country;

/** Get the regions list for a country. Returns empty array if country has no predefined regions. */
export function getRegions(country) {
  return COUNTRY_REGIONS[normalizeCountry(country)] || [];
}

/** Get the localized label for the region field (e.g. "Emirate", "Province", "State"). */
export function getRegionLabel(country, lang = 'en') {
  const entry = COUNTRY_REGION_LABEL[normalizeCountry(country)];
  if (entry) return entry[lang] || entry.en;
  return lang === 'ar' ? 'المنطقة' : 'Region';
}

/* Arabic display names for the regions above. The English name stays the stored value;
   this is only what an Arabic UI shows in the dropdowns. */
const REGION_NAMES_AR = {
  // United Arab Emirates
  'Dubai': 'دبي', 'Abu Dhabi': 'أبوظبي', 'Al Ain': 'العين', 'Sharjah': 'الشارقة', 'Ajman': 'عجمان', 'Ras Al Khaimah': 'رأس الخيمة',
  'Fujairah': 'الفجيرة', 'Umm Al Quwain': 'أم القيوين',
  // Saudi Arabia
  'Riyadh': 'الرياض', 'Makkah': 'مكة المكرمة', 'Madinah': 'المدينة المنورة', 'Eastern Province': 'المنطقة الشرقية',
  'Asir': 'عسير', 'Tabuk': 'تبوك', 'Hail': 'حائل', 'Northern Borders': 'الحدود الشمالية', 'Jazan': 'جازان',
  'Najran': 'نجران', 'Al Baha': 'الباحة', 'Al Jawf': 'الجوف', 'Qassim': 'القصيم',
  // Kuwait
  'Al Asimah': 'العاصمة', 'Hawalli': 'حولي', 'Farwaniya': 'الفروانية', 'Mubarak Al-Kabeer': 'مبارك الكبير',
  'Ahmadi': 'الأحمدي', 'Jahra': 'الجهراء',
  // Bahrain
  'Capital': 'العاصمة', 'Muharraq': 'المحرق', 'Northern': 'الشمالية', 'Southern': 'الجنوبية',
  // Oman
  'Muscat': 'مسقط', 'Dhofar': 'ظفار', 'Al Batinah North': 'شمال الباطنة', 'Al Batinah South': 'جنوب الباطنة',
  'Al Dakhiliyah': 'الداخلية', 'Al Sharqiyah North': 'شمال الشرقية', 'Al Sharqiyah South': 'جنوب الشرقية',
  'Al Dhahirah': 'الظاهرة', 'Al Buraimi': 'البريمي', 'Musandam': 'مسندم', 'Al Wusta': 'الوسطى',
  // Qatar
  'Doha': 'الدوحة', 'Al Rayyan': 'الريان', 'Al Wakrah': 'الوكرة', 'Al Khor': 'الخور', 'Al Shamal': 'الشمال',
  'Umm Salal': 'أم صلال', 'Al Daayen': 'الضعاين', 'Al Shahaniya': 'الشحانية',
  // Jordan
  'Amman': 'عمّان', 'Irbid': 'إربد', 'Zarqa': 'الزرقاء', 'Balqa': 'البلقاء', 'Mafraq': 'المفرق', 'Karak': 'الكرك',
  'Tafilah': 'الطفيلة', "Ma'an": 'معان', 'Ajloun': 'عجلون', 'Jerash': 'جرش', 'Madaba': 'مادبا', 'Aqaba': 'العقبة',
  // Egypt
  'Cairo': 'القاهرة', 'Giza': 'الجيزة', 'Alexandria': 'الإسكندرية', 'Qalyubia': 'القليوبية', 'Dakahlia': 'الدقهلية',
  'Sharqia': 'الشرقية', 'Gharbia': 'الغربية', 'Monufia': 'المنوفية', 'Beheira': 'البحيرة', 'Kafr El Sheikh': 'كفر الشيخ',
  'Damietta': 'دمياط', 'Port Said': 'بورسعيد', 'Ismailia': 'الإسماعيلية', 'Suez': 'السويس', 'North Sinai': 'شمال سيناء',
  'South Sinai': 'جنوب سيناء', 'Red Sea': 'البحر الأحمر', 'Aswan': 'أسوان', 'Luxor': 'الأقصر', 'Qena': 'قنا',
  'Sohag': 'سوهاج', 'Asyut': 'أسيوط', 'Minya': 'المنيا', 'Beni Suef': 'بني سويف', 'Fayoum': 'الفيوم',
  'New Valley': 'الوادي الجديد', 'Matrouh': 'مطروح',
  // Iraq
  'Baghdad': 'بغداد', 'Basra': 'البصرة', 'Nineveh': 'نينوى', 'Erbil': 'أربيل', 'Sulaymaniyah': 'السليمانية',
  'Duhok': 'دهوك', 'Kirkuk': 'كركوك', 'Diyala': 'ديالى', 'Anbar': 'الأنبار', 'Najaf': 'النجف', 'Karbala': 'كربلاء',
  'Babil': 'بابل', 'Wasit': 'واسط', 'Maysan': 'ميسان', 'Dhi Qar': 'ذي قار', 'Muthanna': 'المثنى',
  'Qadisiyyah': 'القادسية', 'Saladin': 'صلاح الدين',
  // Lebanon
  'Beirut': 'بيروت', 'Mount Lebanon': 'جبل لبنان', 'North Lebanon': 'الشمال', 'South Lebanon': 'الجنوب',
  'Bekaa': 'البقاع', 'Baalbek-Hermel': 'بعلبك الهرمل', 'Akkar': 'عكار', 'Nabatieh': 'النبطية',
  // Morocco
  'Casablanca-Settat': 'الدار البيضاء سطات', 'Rabat-Salé-Kénitra': 'الرباط سلا القنيطرة',
  'Tanger-Tétouan-Al Hoceïma': 'طنجة تطوان الحسيمة', 'Fès-Meknès': 'فاس مكناس', 'Marrakech-Safi': 'مراكش آسفي',
  'Souss-Massa': 'سوس ماسة', 'Drâa-Tafilalet': 'درعة تافيلالت', 'Béni Mellal-Khénifra': 'بني ملال خنيفرة',
  'Oriental': 'الشرق', 'Guelmim-Oued Noun': 'كلميم واد نون', 'Laâyoune-Sakia El Hamra': 'العيون الساقية الحمراء',
  'Dakhla-Oued Ed-Dahab': 'الداخلة وادي الذهب',
  // Tunisia
  'Tunis': 'تونس', 'Ariana': 'أريانة', 'Ben Arous': 'بن عروس', 'Manouba': 'منوبة', 'Sousse': 'سوسة', 'Sfax': 'صفاقس',
  'Nabeul': 'نابل', 'Monastir': 'المنستير', 'Bizerte': 'بنزرت', 'Gabès': 'قابس', 'Kairouan': 'القيروان', 'Médenine': 'مدنين',
  'Béja': 'باجة', 'Jendouba': 'جندوبة', 'Kef': 'الكاف', 'Siliana': 'سليانة', 'Zaghouan': 'زغوان', 'Mahdia': 'المهدية',
  'Kasserine': 'القصرين', 'Sidi Bouzid': 'سيدي بوزيد', 'Gafsa': 'قفصة', 'Tozeur': 'توزر', 'Kebili': 'قبلي', 'Tataouine': 'تطاوين',
};

/** Region name as shown in the UI (Arabic names for Arabic; the stored English name otherwise). */
export function regionDisplayName(name, lang = 'en') {
  if (String(lang || '').split('-')[0] === 'ar') return REGION_NAMES_AR[name] || name;
  return name;
}

/* ── Country → Geographic center [lat, lng] ── */
export const COUNTRY_CENTERS = {
  'United Arab Emirates': [24.4539, 54.3773],
  'Saudi Arabia': [23.8859, 45.0792],
  'Kuwait': [29.3117, 47.4818],
  'Bahrain': [26.0667, 50.5577],
  'Oman': [21.4735, 55.9754],
  'Qatar': [25.3548, 51.1839],
  'Jordan': [31.9454, 35.9284],
  'Egypt': [26.8206, 30.8025],
  'Iraq': [33.2232, 43.6793],
  'Lebanon': [33.8547, 35.8623],
  'United States': [37.0902, -95.7129],
  'United Kingdom': [55.3781, -3.4360],
  'India': [20.5937, 78.9629],
  'Pakistan': [30.3753, 69.3451],
  'Turkey': [38.9637, 35.2433],
  'Morocco': [31.7917, -7.0926],
  'Tunisia': [33.8869, 9.5375],
  'Argentina': [-38.4161, -63.6167],
  'Brazil': [-14.2350, -51.9253],
  'Mexico': [23.6345, -102.5528],
  'Germany': [51.1657, 10.4515],
  'France': [46.2276, 2.2137],
  'Spain': [40.4637, -3.7492],
  'Italy': [41.8719, 12.5674],
  'Canada': [56.1304, -106.3468],
  'Australia': [-25.2744, 133.7751],
  'South Africa': [-30.5595, 22.9375],
  'Nigeria': [9.0820, 8.6753],
  'Kenya': [-0.0236, 37.9062],
  'Japan': [36.2048, 138.2529],
  'South Korea': [35.9078, 127.7669],
  'China': [35.8617, 104.1954],
  'Indonesia': [-0.7893, 113.9213],
  'Malaysia': [4.2105, 101.9758],
  'Philippines': [12.8797, 121.7740],
  'Thailand': [15.8700, 100.9925],
  'Singapore': [1.3521, 103.8198],
  'Chile': [-35.6751, -71.5430],
  'Colombia': [4.5709, -74.2973],
  'Peru': [-9.1900, -75.0152],
  'Portugal': [39.3999, -8.2245],
  'Tanzania': [-6.3690, 34.8888],
};

/* ── Country → ISO-2 code (address search filters) ── */
const COUNTRY_ISO = {
  'United Arab Emirates': 'ae', 'Saudi Arabia': 'sa', 'Kuwait': 'kw', 'Bahrain': 'bh', 'Oman': 'om', 'Qatar': 'qa',
  'Jordan': 'jo', 'Egypt': 'eg', 'Iraq': 'iq', 'Lebanon': 'lb', 'United States': 'us', 'United Kingdom': 'gb',
  'India': 'in', 'Pakistan': 'pk', 'Turkey': 'tr', 'Morocco': 'ma', 'Tunisia': 'tn', 'Argentina': 'ar', 'Brazil': 'br',
  'Mexico': 'mx', 'Germany': 'de', 'France': 'fr', 'Spain': 'es', 'Italy': 'it', 'Canada': 'ca', 'Australia': 'au',
  'South Africa': 'za', 'Nigeria': 'ng', 'Kenya': 'ke', 'Japan': 'jp', 'South Korea': 'kr', 'China': 'cn',
  'Indonesia': 'id', 'Malaysia': 'my', 'Philippines': 'ph', 'Thailand': 'th', 'Singapore': 'sg',
  'Chile': 'cl', 'Colombia': 'co', 'Peru': 'pe', 'Portugal': 'pt', 'Tanzania': 'tz',
};

/** ISO-2 code of a tenant country ('' when unknown: search everywhere). */
export function getCountryCode(country) {
  return COUNTRY_ISO[normalizeCountry(country)] || '';
}

/** Get map center for a country. Uses company lat/lng if available, else country center, else UAE. */
export function getCountryCenter(country, companyLat, companyLng) {
  if (companyLat && companyLng) return [parseFloat(companyLat), parseFloat(companyLng)];
  return COUNTRY_CENTERS[normalizeCountry(country)] || COUNTRY_CENTERS['United Arab Emirates'];
}

/** The region field's label in the UI language: Arabic from the table above, other languages via settings.region_types. */
export function regionLabelFor(country, t, language) {
  const entry = COUNTRY_REGION_LABEL[normalizeCountry(country)];
  if (String(language || '').split('-')[0] === 'ar') return entry?.ar || 'المنطقة';
  const en = entry?.en || 'Region';
  return t(`settings.region_types.${en.toLowerCase()}`, en);
}

/* Loose compare so Nominatim's 'Ras al-Khaimah Emirate' matches 'Ras Al Khaimah'; accents folded (Nov 13 2026), so
   'Cadiz' matches 'Cádiz' and 'İstanbul' matches 'Istanbul' */
const normRegion = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/* Other names the map gives for a listed region (English names, older spellings), for matchRegion only */
const REGION_ALIASES = {
  // Germany, France, Italy
  'Bayern': ['Bavaria'], 'Hessen': ['Hesse'], 'Niedersachsen': ['Lower Saxony'], 'Nordrhein-Westfalen': ['North Rhine-Westphalia'],
  'Rheinland-Pfalz': ['Rhineland-Palatinate'], 'Sachsen': ['Saxony'], 'Sachsen-Anhalt': ['Saxony-Anhalt'], 'Thüringen': ['Thuringia'],
  'Mecklenburg-Vorpommern': ['Mecklenburg-Western Pomerania'],
  'Bretagne': ['Brittany'], 'Normandie': ['Normandy'], 'Corse': ['Corsica'], 'Guyane': ['French Guiana'], 'La Réunion': ['Réunion'],
  'Occitanie': ['Occitania'],
  'Lombardia': ['Lombardy'], 'Piemonte': ['Piedmont'], 'Toscana': ['Tuscany'], 'Sicilia': ['Sicily'], 'Sardegna': ['Sardinia'],
  'Puglia': ['Apulia'], "Valle d'Aosta": ['Aosta Valley'], 'Trentino-Alto Adige': ['Trentino-South Tyrol'],
  // Spain, Portugal
  'Sevilla': ['Seville'], 'Illes Balears': ['Balearic Islands'], 'Navarra': ['Navarre'], 'Bizkaia': ['Biscay', 'Vizcaya'],
  'Gipuzkoa': ['Guipúzcoa'], 'Castellón': ['Castelló'], 'Alicante': ['Alacant'], 'Lleida': ['Lérida'], 'Girona': ['Gerona'],
  'Ourense': ['Orense'], 'A Coruña': ['La Coruña'], 'Lisboa': ['Lisbon'], 'Açores': ['Azores'],
  // The Americas
  'Ciudad de México': ['Mexico City'], 'México': ['State of Mexico'], 'Bogotá': ['Capital District'],
  'San Andrés y Providencia': ['San Andrés'], 'Región Metropolitana de Santiago': ['Santiago Metropolitan', 'Región Metropolitana'],
  'Cusco': ['Cuzco'], 'Distrito Federal': ['Federal District'],
  // Asia and Africa
  'Tibet': ['Xizang'], 'Federal Capital Territory': ['Abuja'], 'Zanzibar West': ['Mjini Magharibi', 'Zanzibar Urban'],
  'Zanzibar North': ['Kaskazini Unguja'], 'Zanzibar South': ['Kusini Unguja'], 'Pemba North': ['Kaskazini Pemba'],
  'Pemba South': ['Kusini Pemba'], 'Pwani': ['Coast Region'],
};
const regionKeys = (r) => [r, ...(REGION_ALIASES[r] || [])].map(normRegion).filter(Boolean);

/** Geocoder state ('Dubai Emirate') → the country's listed region. Longest match wins, so
    'West Virginia' isn't 'Virginia'. A country without a list keeps the state as given.
    city (Nov 22 2026): the map's city or district, for Al Ain, which the map files under Abu Dhabi emirate. */
export function matchRegion(country, state, city = '') {
  if (city && normalizeCountry(country) === 'United Arab Emirates' && normRegion(city).startsWith('alain')) return 'Al Ain';
  if (!state) return '';
  const list = getRegions(country);
  if (!list.length) return state;
  const n = normRegion(state);
  if (!n) return '';
  const best = (r) => Math.max(0, ...regionKeys(r).filter(k => n.includes(k)).map(k => k.length));
  return list.map(r => [r, best(r)]).filter(([, len]) => len > 0).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/* ── The order's region (Nov 13 2026: the emirate in the UAE, the country's own division elsewhere, a city otherwise) ── */

/** The parts of a place the map gives: a Nominatim address or Photon's properties */
export function placeParts(a = {}) {
  const x = a || {};
  return {
    state: x.state || '', province: x.province || '', region: x.region || '', county: x.county || x.state_district || '',
    city: x.city || x.town || x.village || x.municipality || x.city_district || '',
  };
}

/** The region an order takes at a place: a listed country's region (from what the map calls its province, state,
    region, county or city), else the city as free text */
export function regionFromParts(country, parts = {}) {
  const p = parts || {};
  // Al Ain is inside Abu Dhabi emirate, so the map's state says Abu Dhabi: its city or district says Al Ain first
  if (normalizeCountry(country) === 'United Arab Emirates' && [p.city, p.county, p.region].some(v => normRegion(v).startsWith('alain'))) return 'Al Ain';
  if (getRegions(country).length) {
    for (const v of [p.province, p.state, p.region, p.county, p.city]) {
      const m = v ? matchRegion(country, v) : '';
      if (m) return m;
    }
    return '';
  }
  return p.city || p.county || p.state || '';
}

/** The order's region field label: the listed country's own (Emirate, Province, State...), else City */
export function orderRegionLabel(country, t, language) {
  if (getRegions(country).length) return regionLabelFor(country, t, language);
  return String(language || '').split('-')[0] === 'ar' ? 'المدينة' : t('settings.region_types.city', 'City');
}

/**
 * A form's region after the pin moved to a place: { region, region_auto, region_country }. The pin's country decides
 * the list; a region chosen by hand stays while it fits there; a filled one follows the pin (kept when the map named
 * none and it still fits). `home` is the company's country, for a pin whose country isn't known.
 */
export function regionAfterPlace(prev, place, parts, home) {
  const before = prev.region_country || home;
  const country = place?.name || before;
  const fits = !!prev.region && sameCountry(before, country) && regionFits(country, prev.region);
  const next = { region_country: place?.name || prev.region_country || '' };
  if (!prev.region_auto && fits) return next;
  const found = regionFromParts(country, parts);
  return { ...next, region: found || (fits ? prev.region : ''), region_auto: true };
}

/* ── The country a map point is in ──
   A zone or a drop-off can sit outside the account's own country (a UAE company with a Cape Town
   zone), so forms take the region list and label from where the point is, not from Settings. */
const ISO_COUNTRY = Object.fromEntries(Object.entries(COUNTRY_ISO).map(([name, iso]) => [iso, name]));

/** Country of a Nominatim address: { code: 'ZA', name: 'South Africa' }, or null. The name is the
    key used above when the code is known, else the geocoder's own name. */
export function placeCountry(address) {
  const code = String(address?.country_code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  return { code, name: ISO_COUNTRY[code.toLowerCase()] || address?.country || code };
}

export const sameCountry = (a, b) => normalizeCountry(a || '') === normalizeCountry(b || '');

/** Can `region` belong to this country? A listed country needs one of its regions; any other takes
    free text, but not a region listed for a different country ('Dubai' on a Cape Town zone). */
export function regionFits(country, region) {
  if (!region) return true;
  const list = getRegions(country);
  if (list.length) return list.includes(region);
  const own = normalizeCountry(country);
  return !Object.entries(COUNTRY_REGIONS).some(([c, l]) => c !== own && l.includes(region));
}

/** Country name in the UI language ('ZA' → 'South Africa', 'جنوب أفريقيا' in Arabic), else the fallback. */
export function countryDisplayName(code, language, fallback = '') {
  try { return new Intl.DisplayNames([language || 'en'], { type: 'region' }).of(code) || fallback; }
  catch { return fallback || code; }
}
