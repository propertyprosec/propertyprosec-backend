import { type PropertyChannel } from '#constants/escrow'
import PlatformSettingsService from '#services/platform_settings'

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export interface EscrowSplit {
  price: number
  vat: number
  total: number // what the buyer pays
  platformFee: number
  vendorAmount: number
  affiliateAmount: number
  prosecNet: number
  vatRate: number
  platformFeeRate: number
  affiliateRate: number
  deliveryDays: number
  feedbackDays: number
}

export interface EscrowChannelOptions {
  itemType?: 'property' | 'product'
  categoryId?: string | null
  categoryName?: string | null
  categoryMeta?: string | Record<string, any> | null
  propertyType?: string | null
}

/**
 * Determine which monetization/escrow channel applies to a property or product.
 */
export function resolvePropertyChannel(options?: EscrowChannelOptions): PropertyChannel {
  if (options?.itemType === 'product') return 'product'

  const category = options?.categoryName?.trim().toLowerCase()
  if (category === 'rent' || category === 'shortlet') return 'rent'

  const propertyType = options?.propertyType?.trim().toLowerCase()
  if (propertyType === 'land') return 'land_sale'

  return 'house_sale'
}

export function computeEscrowSplit(
  price: number,
  hasAffiliate = false,
  options?: EscrowChannelOptions
): EscrowSplit & { channel: PropertyChannel } {
  const channel = resolvePropertyChannel(options)
  const rules = PlatformSettingsService.resolveEscrowRuleSync(
    channel,
    options?.categoryMeta,
    options?.categoryId
  )
  const p = round2(Number(price) || 0)
  const vat = round2(p * rules.vatRate)
  const platformFee = round2(p * rules.platformFeeRate)
  const affiliateAmount = hasAffiliate ? round2(p * rules.affiliateRate) : 0
  return {
    channel,
    price: p,
    vat,
    total: round2(p + vat),
    platformFee,
    vendorAmount: round2(p - platformFee),
    affiliateAmount,
    prosecNet: round2(platformFee - affiliateAmount),
    vatRate: rules.vatRate,
    platformFeeRate: rules.platformFeeRate,
    affiliateRate: rules.affiliateRate,
    deliveryDays: rules.deliveryDays,
    feedbackDays: rules.feedbackDays,
  }
}
