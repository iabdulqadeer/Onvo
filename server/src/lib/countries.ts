export const COUNTRIES: Record<string, string> = {
  BG: 'Bulgaria', BR: 'Brazil', CA: 'Canada', CU: 'Cuba', CZ: 'Czechia', DE: 'Germany', EG: 'Egypt', ES: 'Spain',
  FR: 'France', GB: 'United Kingdom', GH: 'Ghana', ID: 'Indonesia', IE: 'Ireland', IN: 'India', IR: 'Iran',
  IT: 'Italy', KE: 'Kenya', KP: 'North Korea', MX: 'Mexico', NG: 'Nigeria', NL: 'Netherlands', PH: 'Philippines',
  PK: 'Pakistan', PL: 'Poland', PT: 'Portugal', SY: 'Syria', TR: 'Turkey', US: 'United States', VN: 'Vietnam',
  ZA: 'South Africa', ZM: 'Zambia',
};

export const countryName = (code: string) => COUNTRIES[code] ?? code;

/** Default fiat currency for a country. */
export const COUNTRY_FIAT: Record<string, string> = {
  BG: 'EUR', CZ: 'EUR', DE: 'EUR', ES: 'EUR', FR: 'EUR', IE: 'EUR', IT: 'EUR', NL: 'EUR', PT: 'EUR', PL: 'EUR',
  GB: 'GBP', NG: 'NGN', BR: 'BRL', PH: 'PHP', ZA: 'ZAR', GH: 'GHS',
};
export const fiatFor = (code: string) => COUNTRY_FIAT[code] ?? 'USD';
