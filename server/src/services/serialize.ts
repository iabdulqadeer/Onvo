import type { Order, OrderEvent, Partner, Transfer, User } from '../db.ts';
import { chain } from '../adapters/index.ts';
import { assetInfo } from '../lib/assets.ts';
import { custodyProvider } from './custody.ts';
import { countryName } from '../lib/countries.ts';

export function serializeOrder(o: Order & { partner?: Pick<Partner, 'id' | 'name'>; events?: OrderEvent[] }) {
  const a = assetInfo(o.asset);
  return {
    id: o.id,
    side: o.side,
    status: o.status,
    fiatCurrency: o.fiatCurrency,
    fiatAmount: o.fiatAmount.toFixed(2),
    usdValue: o.usdValue.toFixed(2),
    asset: o.asset,
    coin: a.coin,
    network: a.network,
    cryptoAmount: o.cryptoAmount.toFixed(a.decimals),
    partnerId: o.partnerId,
    partnerName: o.partner?.name ?? o.partnerId,
    partnerOrderId: o.partnerOrderId,
    paymentMethod: o.paymentMethod,
    destinationType: o.destinationType,
    destinationAddress: o.destinationAddress,
    payoutLabel: o.payoutLabel,
    partnerFee: o.partnerFee.toFixed(2),
    platformFee: o.platformFee.toFixed(2),
    fees: o.partnerFee.add(o.platformFee).toFixed(2),
    txHash: o.txHash,
    explorerUrl: o.txHash ? chain.explorerUrl(a.network, o.txHash) : null,
    depositAddress: o.depositAddress,
    /** The partner's hosted checkout, while the order still waits for the customer there. */
    checkoutUrl: o.status === 'AWAITING_PAYMENT' ? o.checkoutUrl : null,
    failureReason: o.failureReason,
    country: o.country,
    statusChangedAt: o.statusChangedAt.toISOString(),
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    events: o.events?.map(serializeEvent),
  };
}

function transferExplorer(a: ReturnType<typeof assetInfo>, txHash: string) {
  const p = custodyProvider();
  return p ? p.explorerUrl(a, txHash) : chain.explorerUrl(a.network, txHash);
}

export function serializeEvent(e: OrderEvent) {
  return { id: e.id, from: e.from, to: e.to, source: e.source, detail: e.detail, at: e.createdAt.toISOString() };
}

export function serializeTransfer(t: Transfer & { user?: Pick<User, 'id' | 'email'>; addressBook?: { label: string } | null }) {
  const a = assetInfo(t.asset);
  return {
    id: t.id,
    direction: t.direction,
    asset: t.asset,
    coin: a.coin,
    network: a.network,
    amount: t.amount.toFixed(a.decimals),
    networkFee: t.networkFee.toFixed(a.decimals),
    usdValue: t.usdValue.toFixed(2),
    address: t.address,
    label: t.addressBook?.label ?? null,
    status: t.status,
    risk: t.risk,
    profileId: t.profileId,
    walletId: t.walletId,
    orderId: t.orderId,
    internal: t.providerStatus === 'internal',
    providerStatus: t.providerStatus,
    confirmations: t.confirmations,
    failedReason: t.failedReason,
    txHash: t.providerStatus === 'internal' ? null : t.txHash,
    explorerUrl: t.txHash && t.providerStatus !== 'internal' ? transferExplorer(a, t.txHash) : null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    user: t.user ? { id: t.user.id, email: t.user.email } : undefined,
  };
}

export function serializeUser(u: User) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    country: u.country,
    countryName: countryName(u.country),
    emailVerified: !!u.emailVerifiedAt,
    twoFactorEnabled: u.totpEnabled,
    faceIdEnabled: u.faceIdEnabled,
    kycStatus: u.kycStatus,
    kycVendor: u.kycVendor,
    kycDocument: u.kycDocument,
    kycReviewedAt: u.kycReviewedAt?.toISOString() ?? null,
    status: u.status,
    withdrawalsPausedUntil: u.withdrawalsPausedUntil?.toISOString() ?? null,
    limits: {
      buyDaily: u.limitBuyDaily.toFixed(2),
      sellDaily: u.limitSellDaily.toFixed(2),
      withdrawDaily: u.limitWithdrawDaily.toFixed(2),
    },
    createdAt: u.createdAt.toISOString(),
  };
}
