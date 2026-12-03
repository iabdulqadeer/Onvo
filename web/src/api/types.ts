import type { OrderStatus } from './format';

export interface Order {
  id: string;
  side: 'BUY' | 'SELL';
  status: OrderStatus;
  fiatCurrency: string;
  fiatAmount: string;
  usdValue: string;
  asset: string;
  coin: string;
  network: string;
  cryptoAmount: string;
  partnerId: string;
  partnerName: string;
  partnerOrderId: string | null;
  paymentMethod: string;
  destinationType: string;
  destinationAddress: string | null;
  payoutLabel: string | null;
  partnerFee: string;
  platformFee: string;
  fees: string;
  txHash: string | null;
  explorerUrl: string | null;
  depositAddress: string | null;
  failureReason: string | null;
  country: string;
  statusChangedAt: string;
  createdAt: string;
  updatedAt: string;
  events?: { id: string; from: OrderStatus | null; to: OrderStatus | null; source: string; detail: string; at: string }[];
  userEmail?: string;
  customerStatus?: { label: string; tone: 'pending' | 'sent' | 'done' | 'failed' };
}

export interface Transfer {
  id: string;
  direction: 'IN' | 'OUT';
  asset: string;
  coin: string;
  network: string;
  amount: string;
  networkFee: string;
  usdValue: string;
  address: string;
  label: string | null;
  status: string;
  risk: 'LOW' | 'MEDIUM' | 'HIGH';
  txHash: string | null;
  createdAt: string;
  user?: { id: string; email: string };
}

export interface Offer {
  partnerId: string;
  name: string;
  receive: number;
  pay: number;
  partnerFee: number;
  platformFee: number;
  fees: number;
  methods: string[];
  successRate: number;
  verifiedBefore: boolean;
  best: boolean;
}

export interface Quote {
  id: string;
  side: 'BUY' | 'SELL';
  asset: string;
  coin: string;
  network: string;
  fiatCurrency: string;
  fiatAmount: number;
  cryptoAmount: number | null;
  destination: string;
  method: string;
  price: number;
  expiresAt: string;
  offers: Offer[];
}

export interface Me {
  id: string;
  email: string;
  name: string;
  country: string;
  countryName: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  kycStatus: 'NOT_STARTED' | 'PENDING' | 'LEVEL1' | 'LEVEL2' | 'REJECTED';
  status: 'ACTIVE' | 'FROZEN';
}

export interface ActivityItem {
  id: string;
  ref: 'order' | 'transfer';
  kind: 'buy' | 'sell' | 'transfer';
  direction: 'in' | 'out';
  title: string;
  status: string;
  tone: 'pending' | 'sent' | 'done' | 'failed';
  coin: string;
  network: string;
  amount: string;
  signedAmount: string;
  fiat: string;
  at: string;
}
