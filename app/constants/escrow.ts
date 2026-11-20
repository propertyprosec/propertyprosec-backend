export const ESCROW = {
  VAT_RATE: 0.075, // added on top of the listed price
  PLATFORM_FEE_RATE: 0.1, // Prosec's cut of the listed price
  AFFILIATE_RATE: 0.025, // paid out of Prosec's cut, as a share of the listed price
  DELIVERY_DAYS: 7, // vendor must deliver within this window
  FEEDBACK_DAYS: 3, // buyer must respond within this window after delivery
} as const

export const ORDER_STATUS = [
  'IN_ESCROW',
  'DELIVERED',
  'DISPUTED',
  'WITHHELD',
  'RELEASED',
  'REFUNDED',
] as const

export type OrderStatus = (typeof ORDER_STATUS)[number]
