import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { v4 as uuidv4 } from 'uuid'
import User from './user.js'
import type { OrderStatus } from '#constants/escrow'

export default class Order extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column() declare buyerId: string
  @column() declare vendorId: string
  @column() declare affiliateId: string | null
  @column() declare itemType: 'property' | 'product'
  @column() declare itemId: string
  @column() declare itemTitle: string | null
  @column() declare currency: string

  @column() declare price: number
  @column() declare vat: number
  @column() declare total: number
  @column() declare platformFee: number
  @column() declare vendorAmount: number
  @column() declare affiliateAmount: number

  @column() declare status: OrderStatus
  @column() declare paymentReference: string

  @column() declare buyerName: string | null
  @column() declare buyerEmail: string | null
  @column() declare buyerPhone: string | null
  @column() declare deliveryAddress: string | null

  @column.dateTime() declare deliveryDeadline: DateTime
  @column.dateTime() declare deliveredAt: DateTime | null
  @column.dateTime() declare autoReleaseAt: DateTime | null

  @column() declare buyerReceived: boolean | null
  @column() declare buyerSatisfied: boolean | null
  @column() declare complaint: string | null
  @column.dateTime() declare feedbackAt: DateTime | null

  @column.dateTime() declare resolvedAt: DateTime | null
  @column() declare resolvedBy: string | null
  @column() declare resolution: string | null
  @column() declare resolutionNote: string | null

  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime

  @belongsTo(() => User, { foreignKey: 'buyerId' }) declare buyer: BelongsTo<typeof User>
  @belongsTo(() => User, { foreignKey: 'vendorId' }) declare vendor: BelongsTo<typeof User>

  @beforeCreate()
  static generateUUID(order: Order) {
    order.id = uuidv4()
  }
}
