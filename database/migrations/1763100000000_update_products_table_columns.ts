import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'products'

  async up() {
    const hasAddress = await this.schema.hasColumn(this.tableName, 'address')
    const hasDefaultImageUrl = await this.schema.hasColumn(this.tableName, 'default_image_url')
    const hasCurrency = await this.schema.hasColumn(this.tableName, 'currency')
    const hasMeta = await this.schema.hasColumn(this.tableName, 'meta')

    this.schema.alterTable(this.tableName, (table) => {
      if (!hasAddress) {
        table.string('address').nullable()
      }
      if (!hasDefaultImageUrl) {
        table.string('default_image_url').nullable()
      }
      if (!hasCurrency) {
        table.string('currency').defaultTo('NGN')
      }
      if (!hasMeta) {
        table.text('meta').nullable()
      }

      table.uuid('subcategory_id').nullable().alter()
      table.text('specifications').nullable().alter()
    })
  }

  async down() {
    const hasAddress = await this.schema.hasColumn(this.tableName, 'address')
    const hasDefaultImageUrl = await this.schema.hasColumn(this.tableName, 'default_image_url')
    const hasCurrency = await this.schema.hasColumn(this.tableName, 'currency')
    const hasMeta = await this.schema.hasColumn(this.tableName, 'meta')

    this.schema.alterTable(this.tableName, (table) => {
      if (hasAddress) {
        table.dropColumn('address')
      }
      if (hasDefaultImageUrl) {
        table.dropColumn('default_image_url')
      }
      if (hasCurrency) {
        table.dropColumn('currency')
      }
      if (hasMeta) {
        table.dropColumn('meta')
      }
    })
  }
}
