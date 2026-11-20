import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, belongsTo, column } from '@adonisjs/lucid/orm'
import { v4 as uuidv4 } from 'uuid'
import Product from './product.js'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'

export default class AffiliateProduct extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column()
  declare affiliateUserId: string

  @column()
  declare productId: string

  @column()
  declare commission: number

  @column()
  declare isActive: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @beforeCreate()
  static createUUID(row: AffiliateProduct) {
    row.id = uuidv4()
  }

  @belongsTo(() => Product)
  declare product: BelongsTo<typeof Product>
}
