import env from '#start/env'

const frontendBaseUrl = env.get('FRONT_END_URL').replace(/\/+$/, '')

export const EMAIL = {
  PROSEC: env.get('EMAIL_FROM_ADDRESS', 'team@propertyprosec.com'),
  SUPPORT: env.get('SUPPORT_EMAIL', 'team@propertyprosec.com'),
}

export const EMAIL_FOOTER_DATA = {
  supportEmail: EMAIL.SUPPORT,
  privacyPolicyUrl: `${frontendBaseUrl}/privacy-policy`,
  termsUrl: `${frontendBaseUrl}/terms-and-conditions`,
} as const
export const ACCEPTED_IMAGE_TYPES = [
  'png',
  'jpg',
  'jpeg',
  'gif',
  'JPEG',
  'PNG',
  'JPG',
  'GIF',
  'svg+xml',
  'SVG+XML',
  'svg',
  'SVG',
  'webp',
  'WEBP',
  'bmp',
  'BMP',
  'tiff',
  'TIFF',
  'ico',
  'ICO',
]

export const ACCEPTED_VIDEO_TYPES = ['mp4', 'MP4', 'webp', 'WEBP', 'mov']

export const CURRENCIES = ['USD', 'NGN', 'GBP', 'EUR', 'ZAR', 'KES', 'GHS', 'XOF']

export const ALPHA_STRING = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
export const NUMERIC_STRING = '0123456789'
export const ALPHA_NUMERIC_STRING = `${ALPHA_STRING}${NUMERIC_STRING}`

export const NIGERIA_COUNTRY_ID = '161'

export const AFFILIATE_COMMISSION_RATES = {
  SALE: 0.025, // flat 2.5%
  RENT_SHORTLET: 0.025, // flat 2.5%
  PRODUCT: 0.025, // flat 2.5%
} as const
