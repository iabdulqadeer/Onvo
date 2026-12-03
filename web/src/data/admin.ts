// Sample data from the design. Replace with API calls when the backend exists.
import type { Tone } from '../components/ui';

export type OrderStatus = 'Crypto sent' | 'Completed' | 'Awaiting payment' | 'Needs review' | 'Failed' | 'Refunded';

export const ORDER_STATUS_TONE: Record<OrderStatus, Tone> = {
  'Crypto sent': 'info',
  Completed: 'success',
  'Awaiting payment': 'neutral',
  'Needs review': 'warn',
  Failed: 'danger',
  Refunded: 'purple',
};

export interface Order {
  id: string;
  user: string;
  type: 'Buy' | 'Sell';
  amount: string;
  partner: string;
  status: OrderStatus;
  updated: string;
}

export const ORDERS: Order[] = [
  { id: 'R-20417', user: 'a.mensah@…', type: 'Buy', amount: '500.00 USD', partner: 'Transak', status: 'Crypto sent', updated: '1 min ago' },
  { id: 'R-20416', user: 'l.novak@…', type: 'Sell', amount: '1,200.00 USDT', partner: 'MoonPay', status: 'Completed', updated: '3 min ago' },
  { id: 'R-20415', user: 'j.ortiz@…', type: 'Buy', amount: '250.00 EUR', partner: 'Banxa', status: 'Awaiting payment', updated: '4 min ago' },
  { id: 'R-20412', user: 'p.reyes@…', type: 'Buy', amount: '2,000.00 USD', partner: 'Transak', status: 'Needs review', updated: '18 min ago' },
  { id: 'R-20409', user: 'k.chen@…', type: 'Buy', amount: '80.00 GBP', partner: 'Ramp', status: 'Failed', updated: '22 min ago' },
  { id: 'R-20404', user: 'm.dube@…', type: 'Sell', amount: '300.00 USDC', partner: 'MoonPay', status: 'Refunded', updated: '31 min ago' },
  { id: 'R-20401', user: 's.ivanova@…', type: 'Buy', amount: '150.00 EUR', partner: 'Transak', status: 'Completed', updated: '35 min ago' },
];

export interface Partner {
  id: string;
  name: string;
  via: string;
  dirs: string;
  rate: number;
  hook: string;
  weight: string;
  live: boolean;
}

export const PARTNERS: Partner[] = [
  { id: 'transak', name: 'Transak', via: 'Direct API', dirs: 'Buy, sell', rate: 96, hook: '12 s ago', weight: '40', live: true },
  { id: 'moonpay', name: 'MoonPay', via: 'Via Onramper', dirs: 'Buy, sell', rate: 94, hook: '40 s ago', weight: '30', live: true },
  { id: 'banxa', name: 'Banxa', via: 'Via Onramper', dirs: 'Buy, sell', rate: 91, hook: '2 min ago', weight: '20', live: true },
  { id: 'ramp', name: 'Ramp', via: 'Via Onramper', dirs: 'Buy', rate: 78, hook: '1 h ago', weight: '10', live: false },
];

/** Partners routing is switched off for, shared default between pages. */
export const DEFAULT_PAUSED: Record<string, boolean> = { ramp: true };

export type Kyc = 'Level 2' | 'Level 1' | 'Pending review' | 'Not started' | 'Rejected';
export const KYC_TONE: Record<Kyc, Tone> = {
  'Level 2': 'success',
  'Level 1': 'info',
  'Pending review': 'warn',
  'Not started': 'neutral',
  Rejected: 'danger',
};

export interface Customer {
  name: string;
  email: string;
  country: string;
  kyc: Kyc;
  twoFactor: boolean;
  orders: string;
  volume: string;
  frozen: boolean;
  joined: string;
}

export const CUSTOMERS: Customer[] = [
  { name: 'Paolo Reyes', email: 'p.reyes@example.com', country: 'Philippines', kyc: 'Level 2', twoFactor: true, orders: '14', volume: '6,420 USD', frozen: false, joined: 'Mar 2026' },
  { name: 'Amara Mensah', email: 'a.mensah@example.com', country: 'Ghana', kyc: 'Level 2', twoFactor: true, orders: '9', volume: '2,310 USD', frozen: false, joined: 'Jun 2026' },
  { name: 'Lukas Novak', email: 'l.novak@example.com', country: 'Czechia', kyc: 'Level 1', twoFactor: true, orders: '22', volume: '18,900 USD', frozen: false, joined: 'Jan 2026' },
  { name: 'Julia Ortiz', email: 'j.ortiz@example.com', country: 'Spain', kyc: 'Pending review', twoFactor: false, orders: '1', volume: '250 USD', frozen: false, joined: 'Dec 2026' },
  { name: 'Kai Chen', email: 'k.chen@example.com', country: 'United Kingdom', kyc: 'Not started', twoFactor: false, orders: '3', volume: '80 USD', frozen: false, joined: 'Nov 2026' },
  { name: 'Mandla Dube', email: 'm.dube@example.com', country: 'South Africa', kyc: 'Level 2', twoFactor: true, orders: '31', volume: '24,050 USD', frozen: true, joined: 'Feb 2026' },
  { name: 'Sofia Ivanova', email: 's.ivanova@example.com', country: 'Bulgaria', kyc: 'Pending review', twoFactor: true, orders: '2', volume: '150 USD', frozen: false, joined: 'Dec 2026' },
  { name: 'Tomas Silva', email: 't.silva@example.com', country: 'Brazil', kyc: 'Rejected', twoFactor: false, orders: '0', volume: '0 USD', frozen: false, joined: 'Oct 2026' },
];
