import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { v4 as uuidv4 } from 'uuid'
import User from './user.js'
import Property from './property.js'
import CoInvestmentShare from './co_investment_share.js'

export type CoInvestmentProjectStatus =
  | 'PENDING_REVIEW'
  | 'OPEN'
  | 'PAUSED'
  | 'FUNDED'
  | 'ACTIVE'
  | 'CLOSED'
  | 'CANCELLED'
  | 'REJECTED'

export type CoInvestmentDocCategory =
  | 'title_doc'
  | 'survey_plan'
  | 'valuation_report'
  | 'building_permit'
  | 'brochure'
  | 'co_ownership_agreement'

export interface CoInvestmentDocumentItem {
  id: string
  label: string
  category: CoInvestmentDocCategory
  fileUrl: string
  fileName?: string
  visibility: 'public' | 'admin_only'
}

const jsonTransformer = {
  prepare: (value: any) => {
    if (value === null || value === undefined) return null
    return typeof value === 'string' ? value : JSON.stringify(value)
  },
  consume: (value: any) => {
    if (value === null || value === undefined) return null
    if (typeof value === 'string') {
      try {
        return JSON.parse(value)
      } catch {
        return value
      }
    }
    return value
  },
}

export default class CoInvestmentProject extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column() declare propertyId: string | null
  @column() declare createdBy: string
  @column() declare title: string
  @column() declare description: string
  @column() declare location: string
  @column() declare currency: string

  @column() declare targetAmount: number
  @column() declare amountRaised: number
  @column() declare totalSlots: number
  @column() declare availableSlots: number
  @column() declare pricePerSlot: number

  @column() declare expectedRoiPercent: number | null
  @column() declare holdingPeriodMonths: number | null
  @column() declare status: CoInvestmentProjectStatus
  @column() declare imageUrl: string | null

  // Enhanced due-diligence & offering structure fields
  @column() declare propertyType: string | null
  @column() declare developmentStage: string | null
  @column() declare fullAddress: string | null
  @column() declare propertyValuation: number | null
  @column() declare vendorEquityPercent: number | null
  @column() declare returnType: string | null
  @column() declare roiBasis: string | null
  @column() declare payoutFrequency: string | null
  @column() declare minSlotsPerInvestor: number
  @column() declare maxSlotsPerInvestor: number | null
  @column.dateTime() declare fundingDeadline: DateTime | null
  @column() declare minimumFundingRule: string | null
  @column() declare managementFeePercent: number | null
  @column() declare legalStructure: string | null
  @column() declare exitStrategy: string | null
  @column() declare riskDisclosure: string | null
  @column() declare titleDocumentType: string | null
  @column() declare titleVerified: boolean
  @column() declare reviewNote: string | null

  @column(jsonTransformer)
  declare galleryUrls: string[] | null

  @column(jsonTransformer)
  declare documents: CoInvestmentDocumentItem[] | null

  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime

  @belongsTo(() => User, { foreignKey: 'createdBy' })
  declare creator: BelongsTo<typeof User>

  @belongsTo(() => Property, { foreignKey: 'propertyId' })
  declare property: BelongsTo<typeof Property>

  @hasMany(() => CoInvestmentShare, { foreignKey: 'projectId' })
  declare shares: HasMany<typeof CoInvestmentShare>

  @beforeCreate()
  static generateUUID(project: CoInvestmentProject) {
    if (!project.id) {
      project.id = uuidv4()
    }
  }
}
