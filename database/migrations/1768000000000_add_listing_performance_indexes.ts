import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.raw(
      'CREATE INDEX IF NOT EXISTS properties_status_created_at_idx ON properties (status, created_at DESC)'
    )
    this.schema.raw(
      'CREATE INDEX IF NOT EXISTS properties_availability_created_at_idx ON properties (availability, created_at DESC)'
    )
    this.schema.raw(
      'CREATE INDEX IF NOT EXISTS products_status_created_at_idx ON products (status, created_at DESC)'
    )
    this.schema.raw(
      'CREATE INDEX IF NOT EXISTS products_availability_created_at_idx ON products (availability, created_at DESC)'
    )
    this.schema.raw(
      'CREATE INDEX IF NOT EXISTS property_files_property_id_idx ON property_files (property_id)'
    )
    this.schema.raw(
      'CREATE INDEX IF NOT EXISTS product_files_product_id_idx ON product_files (product_id)'
    )
    this.schema.raw(
      'CREATE INDEX IF NOT EXISTS users_subscription_status_end_date_idx ON users (subscription_status, subscription_end_date)'
    )
  }

  async down() {
    this.schema.raw('DROP INDEX IF EXISTS properties_status_created_at_idx')
    this.schema.raw('DROP INDEX IF EXISTS properties_availability_created_at_idx')
    this.schema.raw('DROP INDEX IF EXISTS products_status_created_at_idx')
    this.schema.raw('DROP INDEX IF EXISTS products_availability_created_at_idx')
    this.schema.raw('DROP INDEX IF EXISTS property_files_property_id_idx')
    this.schema.raw('DROP INDEX IF EXISTS product_files_product_id_idx')
    this.schema.raw('DROP INDEX IF EXISTS users_subscription_status_end_date_idx')
  }
}
