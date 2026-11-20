import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'users'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.timestamp('phone_updated_at', { useTz: true }).nullable()
      table.timestamp('bank_updated_at', { useTz: true }).nullable()
    })
    this.defer(async (db) => {
      await db.rawQuery(
        `CREATE UNIQUE INDEX IF NOT EXISTS users_bank_account_number_unique ON users (bank_account_number) WHERE bank_account_number IS NOT NULL AND bank_account_number <> ''`
      )
    })
  }

  async down() {
    this.defer(async (db) => {
      await db.rawQuery('DROP INDEX IF EXISTS users_bank_account_number_unique')
    })
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('phone_updated_at')
      table.dropColumn('bank_updated_at')
    })
  }
}
