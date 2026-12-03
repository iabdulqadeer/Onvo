import type { Quote } from '../api/types';

/** What the user picked in the trade widget, carried to the offers page (and across sign-in). */
export interface TradeDraft {
  mode: 'buy' | 'sell';
  fiat: string;
  coin: 'USDT' | 'USDC' | 'BTC';
  network: 'TRC20' | 'ERC20' | 'BEP20';
  amount: string;
  dest: 'inapp' | 'external';
  address: string;
  payoutAccountId?: string;
  quote?: Quote;
}

const KEY = 'onvo.draft';
export const saveDraft = (d: TradeDraft) => sessionStorage.setItem(KEY, JSON.stringify(d));
export function loadDraft(): TradeDraft | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}
export const assetOf = (d: Pick<TradeDraft, 'coin' | 'network'>) => (d.coin === 'BTC' ? 'BTC' : `${d.coin}_${d.network}`);
