import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import User from './user.js'
import Category from './category.js'
import SubCategory from './subcategory.js'
import State from './state.js'
import City from './city.js'
import Country from './country.js'
import type { IProductAvailability, IProductCondition, IProductStatus } from '#interfaces/product'
import ProductFile from './product_file.js'
import { normalizeFileUrl } from '#helpers/file'
import { v4 as uuidv4 } from 'uuid'

export default class Product extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column()
  declare title: string

  @column()
  declare description: string

  @column()
  declare price: number

  @column()
  declare currency?: string

  @column()
  declare condition: IProductCondition

  @column()
  declare status: IProductStatus

  @column()
  declare brand?: string | null

  @column()
  declare model?: string | null

  @column()
  declare specifications?: string | null

  @column()
  declare countryId: string

  @column()
  declare stateId: string

  @column()
  declare cityId: string

  @column()
  declare address?: string | null

  @column()
  declare userId: string

  @column()
  declare categoryId: string

  @column()
  declare subcategoryId?: string | null

  @column()
  declare negotiable: boolean

  @column()
  declare quantity: number

  @column()
  declare availability: IProductAvailability

  @column()
  declare views: number

  @column()
  declare affiliateId?: string | null

  @column({
    consume: (value) => normalizeFileUrl(value),
    prepare: (value) => normalizeFileUrl(value),
  })
  declare defaultImageUrl?: string | null

  @column()
  declare meta?: string | null

  @column({ serializeAs: 'featuredOverride' })
  declare featuredOverride?: 'pinned' | 'excluded' | null

  @column.dateTime({ serializeAs: 'featuredUntil' })
  declare featuredUntil?: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  @belongsTo(() => Category)
  declare category: BelongsTo<typeof Category>

  @belongsTo(() => SubCategory, {
    foreignKey: 'subcategoryId',
  })
  declare subcategory: BelongsTo<typeof SubCategory>

  @belongsTo(() => State)
  declare state: BelongsTo<typeof State>

  @belongsTo(() => City)
  declare city: BelongsTo<typeof City>

  @belongsTo(() => Country)
  declare country: BelongsTo<typeof Country>

  @hasMany(() => ProductFile)
  declare files: HasMany<typeof ProductFile>

  @beforeCreate()
  static generateUUID(model: Product) {
    if (!model.id) {
      model.id = uuidv4()
    }
  }
}
