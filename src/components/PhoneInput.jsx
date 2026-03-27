/**
 * PhoneInput — Reusable phone input with country code dropdown
 * Used by SignupPage, Drivers, and anywhere a phone field with country code is needed.
 */
import { useState, useEffect, useRef } from 'react';
import './PhoneInput.css';

export const PHONE_CODES = [
  // Gulf / Middle East (prioritized)
  { code: '+971', flag: '🇦🇪', name: 'United Arab Emirates', iso: 'AE' },
  { code: '+966', flag: '🇸🇦', name: 'Saudi Arabia', iso: 'SA' },
  { code: '+973', flag: '🇧🇭', name: 'Bahrain', iso: 'BH' },
  { code: '+968', flag: '🇴🇲', name: 'Oman', iso: 'OM' },
  { code: '+965', flag: '🇰🇼', name: 'Kuwait', iso: 'KW' },
  { code: '+974', flag: '🇶🇦', name: 'Qatar', iso: 'QA' },
  { code: '+962', flag: '🇯🇴', name: 'Jordan', iso: 'JO' },
  { code: '+961', flag: '🇱🇧', name: 'Lebanon', iso: 'LB' },
  { code: '+964', flag: '🇮🇶', name: 'Iraq', iso: 'IQ' },
  { code: '+972', flag: '🇮🇱', name: 'Israel', iso: 'IL' },
  { code: '+970', flag: '🇵🇸', name: 'Palestine', iso: 'PS' },
  { code: '+963', flag: '🇸🇾', name: 'Syria', iso: 'SY' },
  { code: '+967', flag: '🇾🇪', name: 'Yemen', iso: 'YE' },
  { code: '+98',  flag: '🇮🇷', name: 'Iran', iso: 'IR' },
  // North Africa
  { code: '+20',  flag: '🇪🇬', name: 'Egypt', iso: 'EG' },
  { code: '+212', flag: '🇲🇦', name: 'Morocco', iso: 'MA' },
  { code: '+216', flag: '🇹🇳', name: 'Tunisia', iso: 'TN' },
  { code: '+213', flag: '🇩🇿', name: 'Algeria', iso: 'DZ' },
  { code: '+218', flag: '🇱🇾', name: 'Libya', iso: 'LY' },
  { code: '+249', flag: '🇸🇩', name: 'Sudan', iso: 'SD' },
  // South Asia
  { code: '+91',  flag: '🇮🇳', name: 'India', iso: 'IN' },
  { code: '+92',  flag: '🇵🇰', name: 'Pakistan', iso: 'PK' },
  { code: '+880', flag: '🇧🇩', name: 'Bangladesh', iso: 'BD' },
  { code: '+94',  flag: '🇱🇰', name: 'Sri Lanka', iso: 'LK' },
  { code: '+977', flag: '🇳🇵', name: 'Nepal', iso: 'NP' },
  { code: '+93',  flag: '🇦🇫', name: 'Afghanistan', iso: 'AF' },
  { code: '+960', flag: '🇲🇻', name: 'Maldives', iso: 'MV' },
  { code: '+975', flag: '🇧🇹', name: 'Bhutan', iso: 'BT' },
  // Southeast Asia
  { code: '+63',  flag: '🇵🇭', name: 'Philippines', iso: 'PH' },
  { code: '+62',  flag: '🇮🇩', name: 'Indonesia', iso: 'ID' },
  { code: '+60',  flag: '🇲🇾', name: 'Malaysia', iso: 'MY' },
  { code: '+65',  flag: '🇸🇬', name: 'Singapore', iso: 'SG' },
  { code: '+66',  flag: '🇹🇭', name: 'Thailand', iso: 'TH' },
  { code: '+84',  flag: '🇻🇳', name: 'Vietnam', iso: 'VN' },
  { code: '+95',  flag: '🇲🇲', name: 'Myanmar', iso: 'MM' },
  { code: '+855', flag: '🇰🇭', name: 'Cambodia', iso: 'KH' },
  { code: '+856', flag: '🇱🇦', name: 'Laos', iso: 'LA' },
  { code: '+673', flag: '🇧🇳', name: 'Brunei', iso: 'BN' },
  { code: '+670', flag: '🇹🇱', name: 'Timor-Leste', iso: 'TL' },
  // East Asia
  { code: '+86',  flag: '🇨🇳', name: 'China', iso: 'CN' },
  { code: '+81',  flag: '🇯🇵', name: 'Japan', iso: 'JP' },
  { code: '+82',  flag: '🇰🇷', name: 'South Korea', iso: 'KR' },
  { code: '+852', flag: '🇭🇰', name: 'Hong Kong', iso: 'HK' },
  { code: '+853', flag: '🇲🇴', name: 'Macau', iso: 'MO' },
  { code: '+886', flag: '🇹🇼', name: 'Taiwan', iso: 'TW' },
  { code: '+976', flag: '🇲🇳', name: 'Mongolia', iso: 'MN' },
  { code: '+850', flag: '🇰🇵', name: 'North Korea', iso: 'KP' },
  // Europe — Western
  { code: '+44',  flag: '🇬🇧', name: 'United Kingdom', iso: 'GB' },
  { code: '+33',  flag: '🇫🇷', name: 'France', iso: 'FR' },
  { code: '+49',  flag: '🇩🇪', name: 'Germany', iso: 'DE' },
  { code: '+39',  flag: '🇮🇹', name: 'Italy', iso: 'IT' },
  { code: '+34',  flag: '🇪🇸', name: 'Spain', iso: 'ES' },
  { code: '+351', flag: '🇵🇹', name: 'Portugal', iso: 'PT' },
  { code: '+31',  flag: '🇳🇱', name: 'Netherlands', iso: 'NL' },
  { code: '+32',  flag: '🇧🇪', name: 'Belgium', iso: 'BE' },
  { code: '+41',  flag: '🇨🇭', name: 'Switzerland', iso: 'CH' },
  { code: '+43',  flag: '🇦🇹', name: 'Austria', iso: 'AT' },
  { code: '+353', flag: '🇮🇪', name: 'Ireland', iso: 'IE' },
  { code: '+352', flag: '🇱🇺', name: 'Luxembourg', iso: 'LU' },
  { code: '+377', flag: '🇲🇨', name: 'Monaco', iso: 'MC' },
  { code: '+376', flag: '🇦🇩', name: 'Andorra', iso: 'AD' },
  { code: '+350', flag: '🇬🇮', name: 'Gibraltar', iso: 'GI' },
  { code: '+423', flag: '🇱🇮', name: 'Liechtenstein', iso: 'LI' },
  { code: '+378', flag: '🇸🇲', name: 'San Marino', iso: 'SM' },
  { code: '+379', flag: '🇻🇦', name: 'Vatican City', iso: 'VA' },
  // Europe — Northern
  { code: '+46',  flag: '🇸🇪', name: 'Sweden', iso: 'SE' },
  { code: '+47',  flag: '🇳🇴', name: 'Norway', iso: 'NO' },
  { code: '+45',  flag: '🇩🇰', name: 'Denmark', iso: 'DK' },
  { code: '+358', flag: '🇫🇮', name: 'Finland', iso: 'FI' },
  { code: '+354', flag: '🇮🇸', name: 'Iceland', iso: 'IS' },
  { code: '+298', flag: '🇫🇴', name: 'Faroe Islands', iso: 'FO' },
  // Europe — Eastern
  { code: '+48',  flag: '🇵🇱', name: 'Poland', iso: 'PL' },
  { code: '+420', flag: '🇨🇿', name: 'Czech Republic', iso: 'CZ' },
  { code: '+421', flag: '🇸🇰', name: 'Slovakia', iso: 'SK' },
  { code: '+36',  flag: '🇭🇺', name: 'Hungary', iso: 'HU' },
  { code: '+40',  flag: '🇷🇴', name: 'Romania', iso: 'RO' },
  { code: '+359', flag: '🇧🇬', name: 'Bulgaria', iso: 'BG' },
  { code: '+380', flag: '🇺🇦', name: 'Ukraine', iso: 'UA' },
  { code: '+7',   flag: '🇷🇺', name: 'Russia', iso: 'RU' },
  { code: '+375', flag: '🇧🇾', name: 'Belarus', iso: 'BY' },
  { code: '+373', flag: '🇲🇩', name: 'Moldova', iso: 'MD' },
  { code: '+370', flag: '🇱🇹', name: 'Lithuania', iso: 'LT' },
  { code: '+371', flag: '🇱🇻', name: 'Latvia', iso: 'LV' },
  { code: '+372', flag: '🇪🇪', name: 'Estonia', iso: 'EE' },
  // Europe — Balkans
  { code: '+30',  flag: '🇬🇷', name: 'Greece', iso: 'GR' },
  { code: '+90',  flag: '🇹🇷', name: 'Turkey', iso: 'TR' },
  { code: '+385', flag: '🇭🇷', name: 'Croatia', iso: 'HR' },
  { code: '+386', flag: '🇸🇮', name: 'Slovenia', iso: 'SI' },
  { code: '+381', flag: '🇷🇸', name: 'Serbia', iso: 'RS' },
  { code: '+387', flag: '🇧🇦', name: 'Bosnia and Herzegovina', iso: 'BA' },
  { code: '+389', flag: '🇲🇰', name: 'North Macedonia', iso: 'MK' },
  { code: '+382', flag: '🇲🇪', name: 'Montenegro', iso: 'ME' },
  { code: '+383', flag: '🇽🇰', name: 'Kosovo', iso: 'XK' },
  { code: '+355', flag: '🇦🇱', name: 'Albania', iso: 'AL' },
  { code: '+357', flag: '🇨🇾', name: 'Cyprus', iso: 'CY' },
  { code: '+356', flag: '🇲🇹', name: 'Malta', iso: 'MT' },
  // Central Asia
  { code: '+7',   flag: '🇰🇿', name: 'Kazakhstan', iso: 'KZ' },
  { code: '+998', flag: '🇺🇿', name: 'Uzbekistan', iso: 'UZ' },
  { code: '+993', flag: '🇹🇲', name: 'Turkmenistan', iso: 'TM' },
  { code: '+996', flag: '🇰🇬', name: 'Kyrgyzstan', iso: 'KG' },
  { code: '+992', flag: '🇹🇯', name: 'Tajikistan', iso: 'TJ' },
  // Caucasus
  { code: '+994', flag: '🇦🇿', name: 'Azerbaijan', iso: 'AZ' },
  { code: '+995', flag: '🇬🇪', name: 'Georgia', iso: 'GE' },
  { code: '+374', flag: '🇦🇲', name: 'Armenia', iso: 'AM' },
  // North America
  { code: '+1',   flag: '🇺🇸', name: 'United States', iso: 'US' },
  { code: '+1',   flag: '🇨🇦', name: 'Canada', iso: 'CA' },
  { code: '+52',  flag: '🇲🇽', name: 'Mexico', iso: 'MX' },
  // Central America
  { code: '+502', flag: '🇬🇹', name: 'Guatemala', iso: 'GT' },
  { code: '+503', flag: '🇸🇻', name: 'El Salvador', iso: 'SV' },
  { code: '+504', flag: '🇭🇳', name: 'Honduras', iso: 'HN' },
  { code: '+505', flag: '🇳🇮', name: 'Nicaragua', iso: 'NI' },
  { code: '+506', flag: '🇨🇷', name: 'Costa Rica', iso: 'CR' },
  { code: '+507', flag: '🇵🇦', name: 'Panama', iso: 'PA' },
  { code: '+501', flag: '🇧🇿', name: 'Belize', iso: 'BZ' },
  // Caribbean
  { code: '+1',   flag: '🇯🇲', name: 'Jamaica', iso: 'JM' },
  { code: '+1',   flag: '🇹🇹', name: 'Trinidad and Tobago', iso: 'TT' },
  { code: '+1',   flag: '🇧🇸', name: 'Bahamas', iso: 'BS' },
  { code: '+1',   flag: '🇧🇧', name: 'Barbados', iso: 'BB' },
  { code: '+1',   flag: '🇩🇴', name: 'Dominican Republic', iso: 'DO' },
  { code: '+1',   flag: '🇵🇷', name: 'Puerto Rico', iso: 'PR' },
  { code: '+53',  flag: '🇨🇺', name: 'Cuba', iso: 'CU' },
  { code: '+509', flag: '🇭🇹', name: 'Haiti', iso: 'HT' },
  { code: '+1',   flag: '🇦🇬', name: 'Antigua and Barbuda', iso: 'AG' },
  { code: '+1',   flag: '🇬🇩', name: 'Grenada', iso: 'GD' },
  { code: '+1',   flag: '🇱🇨', name: 'Saint Lucia', iso: 'LC' },
  { code: '+1',   flag: '🇻🇨', name: 'Saint Vincent', iso: 'VC' },
  { code: '+1',   flag: '🇰🇳', name: 'Saint Kitts and Nevis', iso: 'KN' },
  { code: '+1',   flag: '🇩🇲', name: 'Dominica', iso: 'DM' },
  { code: '+599', flag: '🇨🇼', name: 'Curaçao', iso: 'CW' },
  { code: '+297', flag: '🇦🇼', name: 'Aruba', iso: 'AW' },
  { code: '+1',   flag: '🇰🇾', name: 'Cayman Islands', iso: 'KY' },
  { code: '+1',   flag: '🇧🇲', name: 'Bermuda', iso: 'BM' },
  { code: '+1',   flag: '🇻🇮', name: 'US Virgin Islands', iso: 'VI' },
  { code: '+1',   flag: '🇻🇬', name: 'British Virgin Islands', iso: 'VG' },
  { code: '+1',   flag: '🇹🇨', name: 'Turks and Caicos', iso: 'TC' },
  // South America
  { code: '+55',  flag: '🇧🇷', name: 'Brazil', iso: 'BR' },
  { code: '+54',  flag: '🇦🇷', name: 'Argentina', iso: 'AR' },
  { code: '+56',  flag: '🇨🇱', name: 'Chile', iso: 'CL' },
  { code: '+57',  flag: '🇨🇴', name: 'Colombia', iso: 'CO' },
  { code: '+51',  flag: '🇵🇪', name: 'Peru', iso: 'PE' },
  { code: '+58',  flag: '🇻🇪', name: 'Venezuela', iso: 'VE' },
  { code: '+593', flag: '🇪🇨', name: 'Ecuador', iso: 'EC' },
  { code: '+591', flag: '🇧🇴', name: 'Bolivia', iso: 'BO' },
  { code: '+595', flag: '🇵🇾', name: 'Paraguay', iso: 'PY' },
  { code: '+598', flag: '🇺🇾', name: 'Uruguay', iso: 'UY' },
  { code: '+592', flag: '🇬🇾', name: 'Guyana', iso: 'GY' },
  { code: '+597', flag: '🇸🇷', name: 'Suriname', iso: 'SR' },
  { code: '+594', flag: '🇬🇫', name: 'French Guiana', iso: 'GF' },
  { code: '+500', flag: '🇫🇰', name: 'Falkland Islands', iso: 'FK' },
  // Sub-Saharan Africa — West
  { code: '+234', flag: '🇳🇬', name: 'Nigeria', iso: 'NG' },
  { code: '+233', flag: '🇬🇭', name: 'Ghana', iso: 'GH' },
  { code: '+225', flag: '🇨🇮', name: 'Ivory Coast', iso: 'CI' },
  { code: '+221', flag: '🇸🇳', name: 'Senegal', iso: 'SN' },
  { code: '+223', flag: '🇲🇱', name: 'Mali', iso: 'ML' },
  { code: '+226', flag: '🇧🇫', name: 'Burkina Faso', iso: 'BF' },
  { code: '+227', flag: '🇳🇪', name: 'Niger', iso: 'NE' },
  { code: '+224', flag: '🇬🇳', name: 'Guinea', iso: 'GN' },
  { code: '+245', flag: '🇬🇼', name: 'Guinea-Bissau', iso: 'GW' },
  { code: '+220', flag: '🇬🇲', name: 'Gambia', iso: 'GM' },
  { code: '+232', flag: '🇸🇱', name: 'Sierra Leone', iso: 'SL' },
  { code: '+231', flag: '🇱🇷', name: 'Liberia', iso: 'LR' },
  { code: '+228', flag: '🇹🇬', name: 'Togo', iso: 'TG' },
  { code: '+229', flag: '🇧🇯', name: 'Benin', iso: 'BJ' },
  { code: '+222', flag: '🇲🇷', name: 'Mauritania', iso: 'MR' },
  { code: '+238', flag: '🇨🇻', name: 'Cape Verde', iso: 'CV' },
  // Sub-Saharan Africa — East
  { code: '+254', flag: '🇰🇪', name: 'Kenya', iso: 'KE' },
  { code: '+255', flag: '🇹🇿', name: 'Tanzania', iso: 'TZ' },
  { code: '+256', flag: '🇺🇬', name: 'Uganda', iso: 'UG' },
  { code: '+251', flag: '🇪🇹', name: 'Ethiopia', iso: 'ET' },
  { code: '+250', flag: '🇷🇼', name: 'Rwanda', iso: 'RW' },
  { code: '+257', flag: '🇧🇮', name: 'Burundi', iso: 'BI' },
  { code: '+252', flag: '🇸🇴', name: 'Somalia', iso: 'SO' },
  { code: '+253', flag: '🇩🇯', name: 'Djibouti', iso: 'DJ' },
  { code: '+291', flag: '🇪🇷', name: 'Eritrea', iso: 'ER' },
  { code: '+211', flag: '🇸🇸', name: 'South Sudan', iso: 'SS' },
  { code: '+258', flag: '🇲🇿', name: 'Mozambique', iso: 'MZ' },
  { code: '+261', flag: '🇲🇬', name: 'Madagascar', iso: 'MG' },
  { code: '+265', flag: '🇲🇼', name: 'Malawi', iso: 'MW' },
  { code: '+260', flag: '🇿🇲', name: 'Zambia', iso: 'ZM' },
  { code: '+263', flag: '🇿🇼', name: 'Zimbabwe', iso: 'ZW' },
  { code: '+230', flag: '🇲🇺', name: 'Mauritius', iso: 'MU' },
  { code: '+248', flag: '🇸🇨', name: 'Seychelles', iso: 'SC' },
  { code: '+269', flag: '🇰🇲', name: 'Comoros', iso: 'KM' },
  { code: '+262', flag: '🇷🇪', name: 'Réunion', iso: 'RE' },
  { code: '+262', flag: '🇾🇹', name: 'Mayotte', iso: 'YT' },
  // Sub-Saharan Africa — Central
  { code: '+243', flag: '🇨🇩', name: 'DR Congo', iso: 'CD' },
  { code: '+237', flag: '🇨🇲', name: 'Cameroon', iso: 'CM' },
  { code: '+241', flag: '🇬🇦', name: 'Gabon', iso: 'GA' },
  { code: '+242', flag: '🇨🇬', name: 'Congo', iso: 'CG' },
  { code: '+236', flag: '🇨🇫', name: 'Central African Republic', iso: 'CF' },
  { code: '+235', flag: '🇹🇩', name: 'Chad', iso: 'TD' },
  { code: '+240', flag: '🇬🇶', name: 'Equatorial Guinea', iso: 'GQ' },
  { code: '+239', flag: '🇸🇹', name: 'São Tomé and Príncipe', iso: 'ST' },
  // Sub-Saharan Africa — Southern
  { code: '+27',  flag: '🇿🇦', name: 'South Africa', iso: 'ZA' },
  { code: '+267', flag: '🇧🇼', name: 'Botswana', iso: 'BW' },
  { code: '+264', flag: '🇳🇦', name: 'Namibia', iso: 'NA' },
  { code: '+244', flag: '🇦🇴', name: 'Angola', iso: 'AO' },
  { code: '+266', flag: '🇱🇸', name: 'Lesotho', iso: 'LS' },
  { code: '+268', flag: '🇸🇿', name: 'Eswatini', iso: 'SZ' },
  // Oceania
  { code: '+61',  flag: '🇦🇺', name: 'Australia', iso: 'AU' },
  { code: '+64',  flag: '🇳🇿', name: 'New Zealand', iso: 'NZ' },
  { code: '+675', flag: '🇵🇬', name: 'Papua New Guinea', iso: 'PG' },
  { code: '+679', flag: '🇫🇯', name: 'Fiji', iso: 'FJ' },
  { code: '+685', flag: '🇼🇸', name: 'Samoa', iso: 'WS' },
  { code: '+676', flag: '🇹🇴', name: 'Tonga', iso: 'TO' },
  { code: '+677', flag: '🇸🇧', name: 'Solomon Islands', iso: 'SB' },
  { code: '+678', flag: '🇻🇺', name: 'Vanuatu', iso: 'VU' },
  { code: '+686', flag: '🇰🇮', name: 'Kiribati', iso: 'KI' },
  { code: '+691', flag: '🇫🇲', name: 'Micronesia', iso: 'FM' },
  { code: '+692', flag: '🇲🇭', name: 'Marshall Islands', iso: 'MH' },
  { code: '+680', flag: '🇵🇼', name: 'Palau', iso: 'PW' },
  { code: '+674', flag: '🇳🇷', name: 'Nauru', iso: 'NR' },
  { code: '+688', flag: '🇹🇻', name: 'Tuvalu', iso: 'TV' },
  { code: '+682', flag: '🇨🇰', name: 'Cook Islands', iso: 'CK' },
  { code: '+683', flag: '🇳🇺', name: 'Niue', iso: 'NU' },
  { code: '+689', flag: '🇵🇫', name: 'French Polynesia', iso: 'PF' },
  { code: '+687', flag: '🇳🇨', name: 'New Caledonia', iso: 'NC' },
  { code: '+681', flag: '🇼🇫', name: 'Wallis and Futuna', iso: 'WF' },
  { code: '+1',   flag: '🇬🇺', name: 'Guam', iso: 'GU' },
  { code: '+1',   flag: '🇦🇸', name: 'American Samoa', iso: 'AS' },
  { code: '+1',   flag: '🇲🇵', name: 'Northern Mariana Islands', iso: 'MP' },
  // Other territories
  { code: '+290', flag: '🇸🇭', name: 'Saint Helena', iso: 'SH' },
  { code: '+247', flag: '🇦🇨', name: 'Ascension Island', iso: 'AC' },
  { code: '+246', flag: '🇮🇴', name: 'British Indian Ocean Territory', iso: 'IO' },
  { code: '+672', flag: '🇳🇫', name: 'Norfolk Island', iso: 'NF' },
  { code: '+500', flag: '🇬🇸', name: 'South Georgia', iso: 'GS' },
  { code: '+590', flag: '🇬🇵', name: 'Guadeloupe', iso: 'GP' },
  { code: '+596', flag: '🇲🇶', name: 'Martinique', iso: 'MQ' },
  { code: '+508', flag: '🇵🇲', name: 'Saint Pierre and Miquelon', iso: 'PM' },
  { code: '+299', flag: '🇬🇱', name: 'Greenland', iso: 'GL' },
];

/** Resolve a country name/iso to its phone code. Used to set default from tenant settings. */
export function getPhoneCodeForCountry(country) {
  if (!country) return '+971';
  const lower = country.toLowerCase().trim();
  // Try ISO code match first
  const byIso = PHONE_CODES.find(c => c.iso?.toLowerCase() === lower);
  if (byIso) return byIso.code;
  // Try exact name match
  const byName = PHONE_CODES.find(c => c.name.toLowerCase() === lower);
  if (byName) return byName.code;
  // Try partial match
  const byPartial = PHONE_CODES.find(c => c.name.toLowerCase().includes(lower) || lower.includes(c.name.toLowerCase()));
  if (byPartial) return byPartial.code;
  // Common aliases
  const aliases = {
    'uae': '+971', 'emirates': '+971', 'usa': '+1', 'us': '+1', 'uk': '+44',
    'england': '+44', 'ksa': '+966', 'korea': '+82', 'czech': '+420',
    'russia': '+7', 'palestine': '+970', 'ivory coast': '+225', 'cote d\'ivoire': '+225',
    'congo': '+243', 'drc': '+243',
  };
  return aliases[lower] || '+971';
}

export default function PhoneInput({
  value, onChange, phoneCode, onPhoneCodeChange,
  placeholder, id, searchPlaceholder, className = '', required = false,
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef(null);
  const selected = PHONE_CODES.find(c => c.code === phoneCode) || PHONE_CODES[0];

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = search
    ? PHONE_CODES.filter(c => c.name.toLowerCase().includes(search.toLowerCase()) || c.code.includes(search) || (c.iso && c.iso.toLowerCase().includes(search.toLowerCase())))
    : PHONE_CODES;

  return (
    <div className={`phone-input-wrap ${className}`} ref={ref}>
      <button type="button" className="phone-code-btn" onClick={() => setOpen(o => !o)}>
        <span className="phone-flag">{selected.flag}</span>
        <span className="phone-code-text">{selected.code}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
          <path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>
      {open && (
        <div className="phone-dropdown">
          <input
            type="text"
            className="phone-search"
            placeholder={searchPlaceholder || "Search country..."}
            value={search}
            onChange={e => setSearch(e.target.value)}
            autoFocus
          />
          <div className="phone-list">
            {filtered.map(c => (
              <button
                key={c.code}
                type="button"
                className={`phone-option${c.code === phoneCode ? ' active' : ''}`}
                onClick={() => { onPhoneCodeChange(c.code); setOpen(false); setSearch(''); }}
              >
                <span className="phone-flag">{c.flag}</span>
                <span className="phone-option-name">{c.name}</span>
                <span className="phone-option-code">{c.code}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <input
        id={id}
        type="tel"
        className="phone-number-input"
        value={value}
        onChange={e => onChange(e.target.value.replace(/[^0-9]/g, ''))}
        placeholder={placeholder || 'Phone number'}
        required={required}
      />
    </div>
  );
}
