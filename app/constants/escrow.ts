export const ESCROW = {
  VAT_RATE: 0.075, // added on top of the listed price
  PLATFORM_FEE_RATE: 0.1, // Prosec's cut of the listed price
  AFFILIATE_RATE: 0.025, // paid out of Prosec's cut, as a share of the listed price
  DELIVERY_DAYS: 7, // vendor must deliver within this window
  FEEDBACK_DAYS: 3, // buyer must respond within this window after delivery
} as const

export type PropertyChannel = 'house_sale' | 'land_sale' | 'rent' | 'product'

export interface ChannelEscrowRule {
  vatRate: number
  platformFeeRate: number
  affiliateRate: number
  deliveryDays: number
  feedbackDays: number
}

const DEFAULT_CHANNEL_RULE: ChannelEscrowRule = {
  vatRate: ESCROW.VAT_RATE,
  platformFeeRate: ESCROW.PLATFORM_FEE_RATE,
  affiliateRate: ESCROW.AFFILIATE_RATE,
  deliveryDays: ESCROW.DELIVERY_DAYS,
  feedbackDays: ESCROW.FEEDBACK_DAYS,
}

export const CHANNEL_ESCROW_RULES: Record<PropertyChannel, ChannelEscrowRule> = {
  house_sale: { ...DEFAULT_CHANNEL_RULE },
  land_sale: { ...DEFAULT_CHANNEL_RULE },
  rent: { ...DEFAULT_CHANNEL_RULE },
  product: { ...DEFAULT_CHANNEL_RULE },
}

export const ORDER_STATUS = [
  'IN_ESCROW',
  'DELIVERED',
  'DISPUTED',
  'WITHHELD',
  'RELEASED',
  'REFUNDED',
] as const

export type OrderStatus = (typeof ORDER_STATUS)[number]
