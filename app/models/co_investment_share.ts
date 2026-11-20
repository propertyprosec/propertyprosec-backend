import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { v4 as uuidv4 } from 'uuid'
import User from './user.js'
import CoInvestmentProject from './co_investment_project.js'

export type CoInvestmentShareStatus = 'PENDING' | 'ACTIVE' | 'EXITED'

export default class CoInvestmentShare extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column() declare projectId: string
  @column() declare investorId: string
  @column() declare slots: number
  @column() declare amountPaid: number
  @column() declare ownershipPercent: number
  @column() declare paymentReference: string | null
  @column() declare status: CoInvestmentShareStatus

  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime

  @belongsTo(() => CoInvestmentProject, { foreignKey: 'projectId' })
  declare project: BelongsTo<typeof CoInvestmentProject>

  @belongsTo(() => User, { foreignKey: 'investorId' })
  declare investor: BelongsTo<typeof User>

  @beforeCreate()
  static generateUUID(share: CoInvestmentShare) {
    if (!share.id) {
      share.id = uuidv4()
    }
  }
}
