import { DateTime } from 'luxon'
import {
  afterFetch,
  afterFind,
  BaseModel,
  beforeCreate,
  beforeSave,
  column,
  hasMany,
} from '@adonisjs/lucid/orm'
import type { AcceptedCurrencies } from '#interfaces/payment'
import { v4 as uuidv4 } from 'uuid'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import Subscription from './subscription.js'

export default class Plan extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column()
  declare name: string

  @column()
  declare description: string | null

  @column()
  declare features: any

  @column()
  declare price: number

  @column()
  declare currency: AcceptedCurrencies | string

  // duration in months e.g 1, 3, 6, 12
  @column()
  declare duration: number

  @column()
  declare order: number

  @column({ serializeAs: 'discountPercentage' })
  declare discountPercentage?: number

  @column({ serializeAs: 'postLimit' })
  declare postLimit?: number | null

  @column({ serializeAs: 'rankPriority' })
  declare rankPriority: number

  @column({ serializeAs: 'frontPageEligible' })
  declare frontPageEligible: boolean

  @column({ serializeAs: 'allowVideo' })
  declare allowVideo: boolean

  @column({ serializeAs: 'isPopular' })
  declare isPopular: boolean

  @column({ serializeAs: 'isActive' })
  declare isActive: boolean

  @column()
  declare meta?: any

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @beforeCreate()
  static async generateId(data: Plan) {
    if (!data.$dirty.id && !data.id) {
      data.id = uuidv4()
    }
  }

  @beforeSave()
  static async serializeJsonFields(plan: Plan) {
    if (plan.features !== undefined && typeof plan.features !== 'string') {
      plan.features = JSON.stringify(plan.features ?? [])
    }
    if (plan.meta !== undefined && plan.meta !== null && typeof plan.meta !== 'string') {
      plan.meta = JSON.stringify(plan.meta)
    }
  }

  private static hydratePlan(plan: Plan | null) {
    if (!plan) return
    if (typeof plan.features === 'string') {
      try {
        plan.features = JSON.parse(plan.features)
      } catch {
        plan.features = []
      }
    }
    if (typeof plan.meta === 'string') {
      try {
        plan.meta = JSON.parse(plan.meta)
      } catch {
        // leave as string
      }
    }
  }

  @afterFind()
  static async parseOne(plan: Plan) {
    this.hydratePlan(plan)
  }

  @afterFetch()
  static async parseData(data: Plan[]) {
    data.forEach((plan) => this.hydratePlan(plan))
  }

  @hasMany(() => Subscription)
  declare subscriptions: HasMany<typeof Subscription>
}
