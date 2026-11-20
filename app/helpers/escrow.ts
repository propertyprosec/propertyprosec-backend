import { ESCROW } from '#constants/escrow'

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

/**
 * Example: price 3,000,000 -> vat 225,000, total 3,225,000,
 * platformFee 300,000, vendorAmount 2,700,000,
 * affiliateAmount 75,000 (only when an affiliate referred the sale), prosecNet 225,000.
 */
export function computeEscrowSplit(price: number, hasAffiliate = false): EscrowSplit {
  const p = round2(Number(price) || 0)
  const vat = round2(p * ESCROW.VAT_RATE)
  const platformFee = round2(p * ESCROW.PLATFORM_FEE_RATE)
  const affiliateAmount = hasAffiliate ? round2(p * ESCROW.AFFILIATE_RATE) : 0
  return {
    price: p,
    vat,
    total: round2(p + vat),
    platformFee,
    vendorAmount: round2(p - platformFee),
    affiliateAmount,
    prosecNet: round2(platformFee - affiliateAmount),
  }
}
