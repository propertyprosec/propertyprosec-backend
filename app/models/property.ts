import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import User from './user.js'
import Category from './category.js'
import { v4 as uuidv4 } from 'uuid'
import type { IPropertyType } from '../interfaces/property.js'
import PropertyFile from './property_file.js'
import { normalizeFileUrl } from '#helpers/file'
import type { IProductAvailability, IProductStatus } from '#interfaces/product'
import InspectionDetail from './inspection_detail.js'
import State from './state.js'
import City from './city.js'

export default class Property extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column()
  declare userId: string

  @column()
  declare title: string

  @column()
  declare categoryId: string

  @column()
  declare type: IPropertyType | string

  @column()
  declare bedrooms: number

  @column()
  declare bathrooms: number

  @column()
  declare toilets: number

  @column()
  declare address: string

  @column()
  declare street: string

  @column()
  declare price: number

  @column()
  declare currency: string

  @column()
  declare append?: string

  @column()
  declare countryId: string

  @column()
  declare stateId: string

  @column()
  declare cityId: string

  @column()
  declare description: string

  @column()
  declare status: IProductStatus

  @column()
  declare affiliateId?: string

  @column()
  declare views: number

  @column()
  declare availability: IProductAvailability

  @column({
    consume: (value) => normalizeFileUrl(value),
    prepare: (value) => normalizeFileUrl(value),
  })
  declare defaultImageUrl?: string

  @column()
  declare meta?: string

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

  @belongsTo(() => State)
  declare state: BelongsTo<typeof State>

  @belongsTo(() => City)
  declare city: BelongsTo<typeof City>

  @hasMany(() => PropertyFile)
  declare files: HasMany<typeof PropertyFile>

  @beforeCreate()
  static generate(property: Property) {
    property.id = uuidv4()
  }

  @hasMany(() => InspectionDetail)
  declare inspections: HasMany<typeof InspectionDetail>
}
