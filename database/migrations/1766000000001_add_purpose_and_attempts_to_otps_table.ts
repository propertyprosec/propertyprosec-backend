import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'otps'

  async up() {
    const hasPurpose = await this.schema.hasColumn(this.tableName, 'purpose')
    const hasAttempts = await this.schema.hasColumn(this.tableName, 'attempts')

    if (!hasPurpose || !hasAttempts) {
      this.schema.alterTable(this.tableName, (table) => {
        if (!hasPurpose) {
          table.string('purpose', 32).notNullable().defaultTo('verify_email')
        }
        if (!hasAttempts) {
          table.integer('attempts').notNullable().defaultTo(0)
        }
      })
    }
  }

  async down() {
    const hasPurpose = await this.schema.hasColumn(this.tableName, 'purpose')
    const hasAttempts = await this.schema.hasColumn(this.tableName, 'attempts')

    if (hasPurpose || hasAttempts) {
      this.schema.alterTable(this.tableName, (table) => {
        if (hasPurpose) {
          table.dropColumn('purpose')
        }
        if (hasAttempts) {
          table.dropColumn('attempts')
        }
      })
    }
  }
}
