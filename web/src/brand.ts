/**
 * Brand and legal details, set at build time (web/.env.production):
 *   VITE_BRAND_NAME      shown in the header, titles and emails (default Onvo)
 *   VITE_LEGAL_NOTICE    footer line naming the operating company and licence
 *   VITE_TERMS_URL / VITE_PRIVACY_URL   your published legal documents
 */
const env = import.meta.env;
export const BRAND = (env.VITE_BRAND_NAME as string | undefined) || 'Onvo';
export const LEGAL_NOTICE = (env.VITE_LEGAL_NOTICE as string | undefined) || '';
export const TERMS_URL = (env.VITE_TERMS_URL as string | undefined) || '';
export const PRIVACY_URL = (env.VITE_PRIVACY_URL as string | undefined) || '';
