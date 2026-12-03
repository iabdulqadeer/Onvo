/**
 * How each partner names our assets. Transak's names are from its public
 * currency list (symbol + network). MoonPay's codes are the ones its
 * Dashboard lists for your account, and Ramp's are CHAIN_SYMBOL; both can be
 * changed per asset in the admin (Partners → Asset codes) without a release.
 * An asset with no code is not offered through that partner.
 */
import { getSetting } from '../../services/settings.ts';

export const DEFAULT_PARTNER_ASSETS: Record<string, Record<string, string>> = {
  // symbol:network, as GET /cryptocoverage/api/v1/public/crypto-currencies lists them
  transak: {
    USDT_TRC20: 'USDT:tron',
    USDT_ERC20: 'USDT:ethereum',
    USDT_BEP20: 'USDT:bsc',
    USDC_TRC20: 'USDC:tron',
    USDC_ERC20: 'USDC:ethereum',
    USDC_BEP20: 'USDC:bsc',
    BTC: 'BTC:mainnet',
  },
  // Currency codes from the MoonPay Dashboard. Check them against your account.
  moonpay: {
    USDT_TRC20: 'usdt_trx',
    USDT_ERC20: 'usdt',
    USDT_BEP20: 'usdt_bsc',
    USDC_ERC20: 'usdc',
    USDC_BEP20: 'usdc_bsc',
    BTC: 'btc',
  },
  // CHAIN_SYMBOL, as GET /host-api/v3/assets lists them (chain + symbol).
  ramp: {
    USDT_ERC20: 'ETH_USDT',
    USDC_ERC20: 'ETH_USDC',
    USDT_BEP20: 'BSC_USDT',
    USDC_BEP20: 'BSC_USDC',
    USDT_TRC20: 'TRON_USDT',
    BTC: 'BTC_BTC',
  },
};

/** The partner's code for one of our assets, or null when it is not offered there. */
export async function partnerAssetCode(partnerId: string, asset: string): Promise<string | null> {
  const overrides = (await getSetting('partnerAssets'))[partnerId] ?? {};
  const code = asset in overrides ? overrides[asset] : DEFAULT_PARTNER_ASSETS[partnerId]?.[asset];
  return code && code.trim() ? code.trim() : null;
}

export async function partnerAssetCodes(partnerId: string): Promise<Record<string, string>> {
  const overrides = (await getSetting('partnerAssets'))[partnerId] ?? {};
  return { ...(DEFAULT_PARTNER_ASSETS[partnerId] ?? {}), ...overrides };
}
