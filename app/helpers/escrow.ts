import { CHANNEL_ESCROW_RULES, type PropertyChannel } from '#constants/escrow'

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export interface EscrowSplit {
  price: number
  vat: number
  total: number // what the buyer pays
  platformFee: number
  vendorAmount: number
  affiliateAmount: number
  prosecNet: number
}

export interface EscrowChannelOptions {
  itemType?: 'property' | 'product'
  categoryName?: string | null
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

/**
 * Example: price 3,000,000 -> vat 225,000, total 3,225,000,
 * platformFee 300,000, vendorAmount 2,700,000,
 * affiliateAmount 75,000 (only when an affiliate referred the sale), prosecNet 225,000.
 */
export function computeEscrowSplit(
  price: number,
  hasAffiliate = false,
  options?: EscrowChannelOptions
): EscrowSplit & { channel: PropertyChannel } {
  const channel = resolvePropertyChannel(options)
  const rules = CHANNEL_ESCROW_RULES[channel]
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
  }
}
