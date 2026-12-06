import PlatformSetting from '#models/platform_setting'
import cache from '@adonisjs/cache/services/main'
import { CHANNEL_ESCROW_RULES, type ChannelEscrowRule, type PropertyChannel } from '#constants/escrow'
import { AFFILIATE_COMMISSION_RATES } from '#constants/general'
import { LOAN_FLOW_CONFIG } from '#constants/loan_config'
import { PROSEC_BANK_DETAILS } from '#constants/payment'
import { PROPERTY_TYPE_ENUMS } from '#interfaces/property'
import { parseJsonObject } from '#helpers/general'

export interface InspectionSettings {
  defaultFeeNgn: number
  categoryOverrides: Record<string, number>
}

export interface EscrowSettings {
  channels: Record<PropertyChannel, ChannelEscrowRule>
}

export interface CommissionSettings {
  saleRate: number
  rentShortletRate: number
  productRate: number
  categoryOverrides: Record<string, number>
}

export interface LoanSettings {
  simplifiedMode: boolean
  disbursementTarget: 'applicant' | 'landlord'
  interestRatePercent: number
  penaltyRatePercent: number
  minAmount: number
  maxAmount: number
  allowedAmounts: string[]
  allowedDurations: string[]
}

export interface BankDetailsSettings {
  bankName: string
  accountNumber: string
  accountName: string
}

export interface PropertyCatalogSettings {
  propertyTypes: string[]
  landPropertyTypes: string[]
  commercialPropertyTypes: string[]
  propertyAmenities: string[]
  landAmenities: string[]
  titleDocuments: Array<{ label: string; value: string }>
}

export interface AllPlatformSettings {
  inspection: InspectionSettings
  escrow: EscrowSettings
  commissions: CommissionSettings
  loans: LoanSettings
  bank_details: BankDetailsSettings
  property_catalog: PropertyCatalogSettings
}

export type PlatformSettingKey = keyof AllPlatformSettings

const DEFAULT_PROPERTY_TYPES = PROPERTY_TYPE_ENUMS.filter((t) => t !== 'All')

export const DEFAULT_PLATFORM_SETTINGS: AllPlatformSettings = {
  inspection: {
    defaultFeeNgn: 5000,
    categoryOverrides: {},
  },
  escrow: {
    channels: {
      house_sale: { ...CHANNEL_ESCROW_RULES.house_sale },
      land_sale: { ...CHANNEL_ESCROW_RULES.land_sale },
      rent: { ...CHANNEL_ESCROW_RULES.rent },
      product: { ...CHANNEL_ESCROW_RULES.product },
    },
  },
  commissions: {
    saleRate: AFFILIATE_COMMISSION_RATES.SALE,
    rentShortletRate: AFFILIATE_COMMISSION_RATES.RENT_SHORTLET,
    productRate: AFFILIATE_COMMISSION_RATES.PRODUCT,
    categoryOverrides: {},
  },
  loans: {
    simplifiedMode: LOAN_FLOW_CONFIG.simplifiedMode,
    disbursementTarget: LOAN_FLOW_CONFIG.disbursementTarget,
    interestRatePercent: LOAN_FLOW_CONFIG.interestRatePercent,
    penaltyRatePercent: 2,
    minAmount: 10000,
    maxAmount: 200000,
    allowedAmounts: [...LOAN_FLOW_CONFIG.allowedAmounts],
    allowedDurations: ['1 month', '3 months', '6 months', '12 months'],
  },
  bank_details: {
    bankName: PROSEC_BANK_DETAILS.name,
    accountNumber: PROSEC_BANK_DETAILS.accountNumber,
    accountName: PROSEC_BANK_DETAILS.accountName,
  },
  property_catalog: {
    propertyTypes: [...DEFAULT_PROPERTY_TYPES],
    landPropertyTypes: ['Land', 'Farm'],
    commercialPropertyTypes: [
      'Office',
      'Warehouse',
      'Shop',
      'Event Center',
      'School',
      'Church',
      'Mosque',
      'Factory',
      'Restaurant',
      'Bar',
      'Club',
      'Gym',
      'Salon',
      'Spa',
      'Cinema',
      'Theater',
      'Hospital',
      'Clinic',
      'Pharmacy',
      'Supermarket',
      'Mall',
      'Market',
      'Petrol Station',
    ],
    propertyAmenities: [
      '24/7 Power / Inverter',
      'Gated Estate / Security',
      'Parking Space',
      'Borehole / Treated Water',
      'Boys Quarters (BQ)',
      'En-suite Bedrooms',
      'Fitted Kitchen',
      'Air Conditioning',
      'Swimming Pool',
      'Gym',
      'Wi-Fi / Fiber Internet',
      'CCTV Surveillance',
      'POP Ceiling',
      'Balcony / Terrace',
      'Prepaid Meter',
    ],
    landAmenities: [
      'Fenced & Gated',
      'Dry / Solid Ground',
      'Tarred / Accessible Road',
      'Electricity Nearby',
      'Gated Estate',
      'Drainage System',
      'Corner Piece',
      'Commercial Zoning',
    ],
    titleDocuments: [
      { label: 'Certificate of Occupancy (C of O)', value: 'C of O' },
      { label: "Governor's Consent", value: "Governor's Consent" },
      { label: 'Registered Deed of Assignment', value: 'Deed of Assignment' },
      { label: 'Gazette', value: 'Gazette' },
      { label: 'Excision', value: 'Excision' },
      { label: 'Registered Survey Plan', value: 'Registered Survey' },
      { label: 'Receipt & Survey', value: 'Receipt & Survey' },
      { label: 'Other / Unregistered', value: 'Other' },
    ],
  },
}

const CACHE_KEY = 'platform_settings:all'
let memorySnapshot: AllPlatformSettings = structuredClone(DEFAULT_PLATFORM_SETTINGS)
let memoryLoadedAt = 0
const MEMORY_TTL_MS = 30_000

function mergeWithDefaults(rawRows: Array<{ key: string; value: any }>): AllPlatformSettings {
  const merged: AllPlatformSettings = structuredClone(DEFAULT_PLATFORM_SETTINGS)

  for (const row of rawRows) {
    const val = typeof row.value === 'string' ? parseJsonObject(row.value) : (row.value ?? {})
    switch (row.key as PlatformSettingKey) {
      case 'inspection':
        merged.inspection = {
          ...merged.inspection,
          ...val,
          categoryOverrides: {
            ...merged.inspection.categoryOverrides,
            ...(val.categoryOverrides || {}),
          },
        }
        break
      case 'escrow':
        merged.escrow = {
          channels: {
            house_sale: { ...merged.escrow.channels.house_sale, ...(val.channels?.house_sale || {}) },
            land_sale: { ...merged.escrow.channels.land_sale, ...(val.channels?.land_sale || {}) },
            rent: { ...merged.escrow.channels.rent, ...(val.channels?.rent || {}) },
            product: { ...merged.escrow.channels.product, ...(val.channels?.product || {}) },
          },
        }
        break
      case 'commissions':
        merged.commissions = {
          ...merged.commissions,
          ...val,
          categoryOverrides: {
            ...merged.commissions.categoryOverrides,
            ...(val.categoryOverrides || {}),
          },
        }
        break
      case 'loans':
        merged.loans = {
          ...merged.loans,
          ...val,
          allowedAmounts: Array.isArray(val.allowedAmounts)
            ? val.allowedAmounts.map(String)
            : merged.loans.allowedAmounts,
          allowedDurations: Array.isArray(val.allowedDurations)
            ? val.allowedDurations.map(String)
            : merged.loans.allowedDurations,
        }
        break
      case 'bank_details':
        merged.bank_details = {
          ...merged.bank_details,
          ...val,
        }
        break
      case 'property_catalog':
        merged.property_catalog = {
          ...merged.property_catalog,
          ...val,
        }
        break
    }
  }

  return merged
}

export default class PlatformSettingsService {
  /** Synchronous access to most recent loaded snapshot (or defaults) for hot sync helpers */
  static getSnapshot(): AllPlatformSettings {
    return memorySnapshot
  }

  static async getAll(forceRefresh = false): Promise<AllPlatformSettings> {
    if (!forceRefresh && Date.now() - memoryLoadedAt < MEMORY_TTL_MS) {
      return memorySnapshot
    }

    try {
      const settings = await cache.getOrSet({
        key: CACHE_KEY,
        ttl: '5m',
        factory: async () => {
          const rows = await PlatformSetting.all()
          return mergeWithDefaults(rows.map((r) => ({ key: r.key, value: r.value })))
        },
      })
      memorySnapshot = settings
      memoryLoadedAt = Date.now()
      return settings
    } catch {
      try {
        const rows = await PlatformSetting.all()
        const settings = mergeWithDefaults(rows.map((r) => ({ key: r.key, value: r.value })))
        memorySnapshot = settings
        memoryLoadedAt = Date.now()
        return settings
      } catch {
        return memorySnapshot
      }
    }
  }

  static async getPublicConfig() {
    const all = await this.getAll()
    return {
      inspection: all.inspection,
      escrow: all.escrow,
      commissions: all.commissions,
      loans: all.loans,
      bankDetails: all.bank_details,
      propertyCatalog: all.property_catalog,
    }
  }

  static async invalidateCache() {
    memoryLoadedAt = 0
    try {
      await cache.delete({ key: CACHE_KEY })
    } catch {
      // ignore cache driver errors
    }
  }

  static async updateSection<K extends PlatformSettingKey>(
    key: K,
    value: Partial<AllPlatformSettings[K]>,
    adminUserId?: string | null,
    description?: string
  ): Promise<{ before: AllPlatformSettings[K]; after: AllPlatformSettings[K] }> {
    const currentAll = await this.getAll(true)
    const before = structuredClone(currentAll[key])
    const mergedValue = {
      ...before,
      ...value,
    } as AllPlatformSettings[K]

    await PlatformSetting.updateOrCreate(
      { key },
      {
        key,
        value: mergedValue as Record<string, any>,
        updatedBy: adminUserId ?? null,
        ...(description ? { description } : {}),
      }
    )

    await this.invalidateCache()
    const refreshed = await this.getAll(true)
    return { before, after: refreshed[key] }
  }

  static async resolveInspectionFee(options?: {
    propertyMeta?: string | Record<string, any> | null
    categoryMeta?: string | Record<string, any> | null
    categoryId?: string | null
  }): Promise<number> {
    const settings = await this.getAll()
    const propMeta =
      typeof options?.propertyMeta === 'string'
        ? parseJsonObject(options.propertyMeta)
        : (options?.propertyMeta ?? {})
    if (propMeta.inspectionFee !== undefined && Number(propMeta.inspectionFee) > 0) {
      return Number(propMeta.inspectionFee)
    }

    const catMeta =
      typeof options?.categoryMeta === 'string'
        ? parseJsonObject(options.categoryMeta)
        : (options?.categoryMeta ?? {})
    if (catMeta.inspectionFee !== undefined && Number(catMeta.inspectionFee) > 0) {
      return Number(catMeta.inspectionFee)
    }

    if (
      options?.categoryId &&
      settings.inspection.categoryOverrides?.[options.categoryId] !== undefined
    ) {
      const catOverride = Number(settings.inspection.categoryOverrides[options.categoryId])
      if (catOverride > 0) return catOverride
    }

    return Math.max(100, Number(settings.inspection.defaultFeeNgn) || 5000)
  }

  static resolveAffiliateRateSync(options?: {
    itemType?: 'property' | 'product'
    categoryId?: string | null
    categoryName?: string | null
    categoryMeta?: string | Record<string, any> | null
  }): number {
    const settings = memorySnapshot
    const catMeta =
      typeof options?.categoryMeta === 'string'
        ? parseJsonObject(options.categoryMeta)
        : (options?.categoryMeta ?? {})

    if (
      catMeta.affiliateCommissionRate !== undefined &&
      Number.isFinite(Number(catMeta.affiliateCommissionRate))
    ) {
      return Number(catMeta.affiliateCommissionRate)
    }

    if (
      options?.categoryId &&
      settings.commissions.categoryOverrides?.[options.categoryId] !== undefined
    ) {
      return Number(settings.commissions.categoryOverrides[options.categoryId])
    }

    if (options?.itemType === 'product') {
      return settings.commissions.productRate
    }

    const catName = options?.categoryName?.trim().toLowerCase()
    if (catName === 'rent' || catName === 'shortlet') {
      return settings.commissions.rentShortletRate
    }

    return settings.commissions.saleRate
  }

  static resolveEscrowRuleSync(
    channel: PropertyChannel,
    categoryMeta?: string | Record<string, any> | null,
    categoryId?: string | null
  ): ChannelEscrowRule {
    const base = memorySnapshot.escrow.channels[channel] || CHANNEL_ESCROW_RULES[channel]
    const catMeta =
      typeof categoryMeta === 'string' ? parseJsonObject(categoryMeta) : (categoryMeta ?? {})

    const catOverrideRate =
      catMeta.affiliateCommissionRate !== undefined
        ? Number(catMeta.affiliateCommissionRate)
        : categoryId && memorySnapshot.commissions.categoryOverrides?.[categoryId] !== undefined
          ? Number(memorySnapshot.commissions.categoryOverrides[categoryId])
          : undefined

    const platformOverrideRate =
      catMeta.escrowPlatformFeeRate !== undefined
        ? Number(catMeta.escrowPlatformFeeRate)
        : undefined

    return {
      ...base,
      ...(platformOverrideRate !== undefined && Number.isFinite(platformOverrideRate)
        ? { platformFeeRate: platformOverrideRate }
        : {}),
      ...(catOverrideRate !== undefined && Number.isFinite(catOverrideRate)
        ? { affiliateRate: catOverrideRate }
        : {}),
    }
  }
}
