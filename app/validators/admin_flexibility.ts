import vine from '@vinejs/vine'
import { ADMIN_PERMISSIONS, ADMIN_SUB_ROLES } from '#helpers/admin_permissions'
import { IUserRoleEnum } from '#interfaces/user'

export const createPlanValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(2).maxLength(60),
    description: vine.string().trim().maxLength(500).nullable().optional(),
    price: vine.number().min(0),
    currency: vine.string().trim().minLength(3).maxLength(20).optional(),
    duration: vine.number().min(1).max(60),
    order: vine.number().min(0).max(100).optional(),
    discountPercentage: vine.number().min(0).max(100).nullable().optional(),
    features: vine.array(vine.string().trim().minLength(1)).minLength(1),
    postLimit: vine.number().min(0).nullable().optional(),
    rankPriority: vine.number().min(1).max(10).optional(),
    frontPageEligible: vine.boolean().optional(),
    allowVideo: vine.boolean().optional(),
    isPopular: vine.boolean().optional(),
    isActive: vine.boolean().optional(),
  })
)

export const updatePlanAdminValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(2).maxLength(60).optional(),
    description: vine.string().trim().maxLength(500).nullable().optional(),
    price: vine.number().min(0).optional(),
    discount: vine.number().min(0).max(100).nullable().optional(),
    discountPercentage: vine.number().min(0).max(100).nullable().optional(),
    currency: vine.string().trim().minLength(3).maxLength(20).optional(),
    duration: vine.number().min(1).max(60).optional(),
    order: vine.number().min(0).max(100).optional(),
    features: vine.array(vine.string().trim().minLength(1)).minLength(1).optional(),
    postLimit: vine.number().min(0).nullable().optional(),
    rankPriority: vine.number().min(1).max(10).optional(),
    frontPageEligible: vine.boolean().optional(),
    allowVideo: vine.boolean().optional(),
    isPopular: vine.boolean().optional(),
    isActive: vine.boolean().optional(),
  })
)

export const grantUserSubscriptionValidator = vine.compile(
  vine.object({
    planId: vine.string().trim().minLength(10),
    durationMonths: vine.number().min(1).max(60).optional(),
    note: vine.string().trim().maxLength(300).optional(),
  })
)

export const createCategoryValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(2).maxLength(80),
    type: vine.enum(['property', 'product']),
    description: vine.string().trim().maxLength(500).nullable().optional(),
    status: vine.enum(['active', 'inactive']).optional(),
    sortOrder: vine.number().min(0).max(1000).optional(),
    image: vine.string().trim().nullable().optional(),
    affiliateCommissionRate: vine.number().min(0).max(1).nullable().optional(),
    escrowPlatformFeeRate: vine.number().min(0).max(1).nullable().optional(),
    inspectionFee: vine.number().min(0).nullable().optional(),
  })
)

export const updateCategoryValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(2).maxLength(80).optional(),
    type: vine.enum(['property', 'product']).optional(),
    description: vine.string().trim().maxLength(500).nullable().optional(),
    status: vine.enum(['active', 'inactive']).optional(),
    sortOrder: vine.number().min(0).max(1000).optional(),
    image: vine.string().trim().nullable().optional(),
    affiliateCommissionRate: vine.number().min(0).max(1).nullable().optional(),
    escrowPlatformFeeRate: vine.number().min(0).max(1).nullable().optional(),
    inspectionFee: vine.number().min(0).nullable().optional(),
  })
)

export const createSubcategoryValidator = vine.compile(
  vine.object({
    categoryId: vine.string().trim().minLength(10),
    name: vine.string().trim().minLength(2).maxLength(80),
    description: vine.string().trim().maxLength(500).nullable().optional(),
    status: vine.enum(['active', 'inactive']).optional(),
    sortOrder: vine.number().min(0).max(1000).optional(),
    image: vine.string().trim().nullable().optional(),
  })
)

export const updateSubcategoryValidator = vine.compile(
  vine.object({
    categoryId: vine.string().trim().minLength(10).optional(),
    name: vine.string().trim().minLength(2).maxLength(80).optional(),
    description: vine.string().trim().maxLength(500).nullable().optional(),
    status: vine.enum(['active', 'inactive']).optional(),
    sortOrder: vine.number().min(0).max(1000).optional(),
    image: vine.string().trim().nullable().optional(),
  })
)

const escrowChannelRuleSchema = vine.object({
  vatRate: vine.number().min(0).max(0.5),
  platformFeeRate: vine.number().min(0).max(0.5),
  affiliateRate: vine.number().min(0).max(0.5),
  deliveryDays: vine.number().min(1).max(90),
  feedbackDays: vine.number().min(1).max(30),
})

export const updateInspectionSettingsValidator = vine.compile(
  vine.object({
    defaultFeeNgn: vine.number().min(100).max(100_000_000),
    categoryOverrides: vine.record(vine.number().min(0)).optional(),
  })
)

export const updateEscrowSettingsValidator = vine.compile(
  vine.object({
    channels: vine.object({
      house_sale: escrowChannelRuleSchema,
      land_sale: escrowChannelRuleSchema,
      rent: escrowChannelRuleSchema,
      product: escrowChannelRuleSchema,
    }),
  })
)

export const updateCommissionSettingsValidator = vine.compile(
  vine.object({
    saleRate: vine.number().min(0).max(0.5),
    rentShortletRate: vine.number().min(0).max(0.5),
    productRate: vine.number().min(0).max(0.5),
    categoryOverrides: vine.record(vine.number().min(0).max(0.5)).optional(),
  })
)

export const updateLoanSettingsValidator = vine.compile(
  vine.object({
    simplifiedMode: vine.boolean(),
    disbursementTarget: vine.enum(['applicant', 'landlord']),
    interestRatePercent: vine.number().min(0).max(100),
    penaltyRatePercent: vine.number().min(0).max(50).optional(),
    minAmount: vine.number().min(500),
    maxAmount: vine.number().min(1000),
    allowedAmounts: vine.array(vine.string().trim().minLength(1)).minLength(1),
    allowedDurations: vine.array(vine.string().trim().minLength(1)).minLength(1),
  })
)

export const updateBankSettingsValidator = vine.compile(
  vine.object({
    bankName: vine.string().trim().minLength(2).maxLength(120),
    accountNumber: vine.string().trim().minLength(8).maxLength(20),
    accountName: vine.string().trim().minLength(2).maxLength(160),
  })
)

export const updatePropertyCatalogValidator = vine.compile(
  vine.object({
    propertyTypes: vine.array(vine.string().trim().minLength(1)).minLength(1),
    landPropertyTypes: vine.array(vine.string().trim().minLength(1)).optional(),
    commercialPropertyTypes: vine.array(vine.string().trim().minLength(1)).optional(),
    propertyAmenities: vine.array(vine.string().trim().minLength(1)).minLength(1),
    landAmenities: vine.array(vine.string().trim().minLength(1)).minLength(1),
    titleDocuments: vine
      .array(
        vine.object({
          label: vine.string().trim().minLength(1),
          value: vine.string().trim().minLength(1),
        })
      )
      .minLength(1),
  })
)

export const updateFeaturedOverrideValidator = vine.compile(
  vine.object({
    featuredOverride: vine.enum(['pinned', 'excluded']).nullable(),
    featuredUntil: vine.string().trim().nullable().optional(),
    inspectionFee: vine.number().min(0).nullable().optional(),
  })
)

export const updateAdminRoleValidator = vine.compile(
  vine.object({
    role: vine.enum(IUserRoleEnum).optional(),
    adminRole: vine.enum(ADMIN_SUB_ROLES).nullable().optional(),
    adminPermissions: vine.array(vine.enum(ADMIN_PERMISSIONS)).nullable().optional(),
  })
)

export const resolveWithdrawalValidator = vine.compile(
  vine.object({
    note: vine.string().trim().maxLength(500).optional(),
    transferReference: vine.string().trim().maxLength(120).optional(),
  })
)

export const updateCoInvestmentStatusValidator = vine.compile(
  vine.object({
    status: vine.enum([
      'PENDING_REVIEW',
      'OPEN',
      'PAUSED',
      'FUNDED',
      'ACTIVE',
      'CLOSED',
      'CANCELLED',
      'REJECTED',
    ]),
    expectedRoiPercent: vine.number().min(0).max(500).nullable().optional(),
    holdingPeriodMonths: vine.number().min(1).max(240).nullable().optional(),
    titleVerified: vine.boolean().optional(),
    reviewNote: vine.string().trim().maxLength(1000).nullable().optional(),
  })
)
