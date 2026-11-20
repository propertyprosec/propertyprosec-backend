import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { v4 as uuidv4 } from 'uuid'
import User from './user.js'
import Property from './property.js'
import CoInvestmentShare from './co_investment_share.js'

export type CoInvestmentProjectStatus = 'OPEN' | 'FUNDED' | 'ACTIVE' | 'CLOSED'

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
