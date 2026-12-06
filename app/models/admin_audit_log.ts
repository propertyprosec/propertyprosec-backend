import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { v4 as uuidv4 } from 'uuid'
import User from './user.js'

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

export default class AdminAuditLog extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column()
  declare adminId: string | null

  @column()
  declare adminEmail: string | null

  @column()
  declare action: string

  @column()
  declare entityType: string | null

  @column()
  declare entityId: string | null

  @column()
  declare summary: string | null

  @column(jsonTransformer)
  declare beforeState: Record<string, any> | null

  @column(jsonTransformer)
  declare afterState: Record<string, any> | null

  @column()
  declare ipAddress: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @beforeCreate()
  static assignUuid(log: AdminAuditLog) {
    if (!log.id) {
      log.id = uuidv4()
    }
  }

  @belongsTo(() => User, { foreignKey: 'adminId' })
  declare admin: BelongsTo<typeof User>
}
