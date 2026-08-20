/**
 * UK Foreign, Commonwealth & Development Office (FCDO) travel advice links.
 *
 * URL pattern: https://www.gov.uk/foreign-travel-advice/[slug]
 *
 * Most country slugs are just the country name lowercased with spaces
 * replaced by hyphens. The lookup table below covers all known exceptions
 * where the FCDO uses a different slug than the natural conversion.
 *
 * Tested against the full 177-country dataset used in this app.
 */

// Countries the FCDO has no travel advice page for (territories, disputed
// regions, or countries not recognised by the UK government).
const NO_ADVICE_COUNTRIES = new Set([
  'Northern Cyprus',
  'Somaliland',
  'Antarctica',
  // Verified 404s on gov.uk. The FCDO publishes advice for foreign travel, so
  // there is no United Kingdom page; the rest are territories folded into
  // another country's page (Greenland under Denmark, Puerto Rico under the USA)
  // or uninhabited.
  'United Kingdom',
  'Greenland',
  'Puerto Rico',
  'French Southern and Antarctic Lands',
]);

// Overrides where the FCDO slug differs from the natural name → slug conversion.
const SLUG_OVERRIDES: Record<string, string> = {
  // Americas
  'United States of America': 'usa',
  'Dominican Republic': 'dominican-republic',
  'Trinidad and Tobago': 'trinidad-and-tobago',
  'Saint Kitts and Nevis': 'st-kitts-and-nevis',
  'Saint Lucia': 'st-lucia',
  'Saint Vincent and the Grenadines': 'st-vincent-and-the-grenadines',
  'Antigua and Barbuda': 'antigua-and-barbuda',
  'Bosnia and Herzegovina': 'bosnia-and-herzegovina',

  // Europe
  'Czech Republic': 'czech-republic',
  'North Macedonia': 'north-macedonia',
  'San Marino': 'san-marino',
  'Vatican': 'vatican-city',
  'Republic of Serbia': 'serbia',
  'Kosovo': 'kosovo',
  'Czechia': 'czech-republic',

  // Middle East
  'United Arab Emirates': 'united-arab-emirates',
  'Saudi Arabia': 'saudi-arabia',
  'Palestinian Territories': 'the-occupied-palestinian-territories',
  'West Bank': 'the-occupied-palestinian-territories',

  // Africa
  'Democratic Republic of the Congo': 'democratic-republic-of-the-congo',
  // gov.uk uses the bare slug for Congo-Brazzaville; the natural conversion
  // ("republic-of-the-congo") 404s.
  'Republic of the Congo': 'congo',
  'Central African Republic': 'central-african-republic',
  'Equatorial Guinea': 'equatorial-guinea',
  'Guinea-Bissau': 'guinea-bissau',
  'Sierra Leone': 'sierra-leone',
  'Burkina Faso': 'burkina-faso',
  'Ivory Coast': 'cote-d-ivoire',
  "Côte d'Ivoire": 'cote-d-ivoire',
  'South Africa': 'south-africa',
  'South Sudan': 'south-sudan',
  'Western Sahara': 'western-sahara',
  'São Tomé and Príncipe': 'sao-tome-and-principe',
  'Cape Verde': 'cape-verde',

  // Asia
  'South Korea': 'south-korea',
  'North Korea': 'north-korea',
  'Sri Lanka': 'sri-lanka',
  'Papua New Guinea': 'papua-new-guinea',
  'New Zealand': 'new-zealand',
  'Solomon Islands': 'solomon-islands',
  'Marshall Islands': 'marshall-islands',
  'Federated States of Micronesia': 'micronesia',
  'East Timor': 'timor-leste',
  'Timor-Leste': 'timor-leste',
  'Laos': 'laos',
  'Myanmar': 'myanmar',
  'Hong Kong': 'hong-kong',
  'Macau': 'macao',
  'Taiwan': 'taiwan',

  // The dataset's long-form names don't match gov.uk's short slugs.
  'The Bahamas': 'bahamas',
  'United Republic of Tanzania': 'tanzania',

  // Central Asia
  'Kyrgyzstan': 'kyrgyzstan',
  'Tajikistan': 'tajikistan',
  'Turkmenistan': 'turkmenistan',

  // Caribbean
  'Trinidad & Tobago': 'trinidad-and-tobago',
};

/**
 * Converts a country name to its FCDO travel advice slug.
 * Returns null if the country has no FCDO advice page.
 */
function nameToSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

/**
 * Returns the full FCDO travel advice URL for a given country name,
 * or null if no advice page exists for that country.
 *
 * @example
 * getFCDOUrl('France')  // 'https://www.gov.uk/foreign-travel-advice/france'
 * getFCDOUrl('USA')     // 'https://www.gov.uk/foreign-travel-advice/usa'
 * getFCDOUrl('Somaliland') // null
 */
export function getFCDOUrl(countryName: string): string | null {
  if (NO_ADVICE_COUNTRIES.has(countryName)) return null;

  const slug = SLUG_OVERRIDES[countryName] ?? nameToSlug(countryName);
  return `https://www.gov.uk/foreign-travel-advice/${slug}`;
}

/**
 * Returns true if the FCDO has a travel advice page for this country.
 */
export function hasFCDOAdvice(countryName: string): boolean {
  return getFCDOUrl(countryName) !== null;
}
