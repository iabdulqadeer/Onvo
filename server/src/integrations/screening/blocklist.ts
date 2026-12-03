/**
 * Address screening against the blocklist compliance staff maintain in the
 * admin panel (Compliance → Blocked addresses). Person screening (sanctions,
 * PEP) happens inside the Sumsub identity review.
 */
import type { ScreeningAdapter } from '../../adapters/types.ts';
import type { Network } from '../../lib/assets.ts';
import { getSetting } from '../../services/settings.ts';

const norm = (a: string) => (a.startsWith('0x') ? a.toLowerCase() : a.trim());

export class BlocklistScreening implements ScreeningAdapter {
  readonly vendor = 'Onvo blocklist';

  async screenAddress(_network: Network, address: string) {
    const { blockedAddresses } = await getSetting('screening');
    const hit = blockedAddresses.find((b) => norm(b.address) === norm(address));
    return hit ? { risk: 'HIGH' as const, reason: `Blocked address: ${hit.reason}` } : { risk: 'LOW' as const };
  }

  async screenPerson() {
    return { match: false };
  }
}
