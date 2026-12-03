import type { Tone } from '../components/ui';

export const CUSTOMER_TONE: Record<'pending' | 'sent' | 'done' | 'failed', Tone> = {
  pending: 'warn',
  sent: 'info',
  done: 'success',
  failed: 'danger',
};
