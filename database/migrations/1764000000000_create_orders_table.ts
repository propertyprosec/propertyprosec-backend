import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'orders'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.uuid('id').primary().notNullable()
      table.uuid('buyer_id').references('id').inTable('users').notNullable()
      table.uuid('vendor_id').references('id').inTable('users').notNullable()
      table.uuid('affiliate_id').references('id').inTable('users').nullable()
      table.enum('item_type', ['property', 'product']).notNullable()
      table.uuid('item_id').notNullable()
      table.string('item_title').nullable()
      table.string('currency', 3).defaultTo('NGN')

      table.decimal('price', 15, 2).notNullable()
      table.decimal('vat', 15, 2).notNullable()
      table.decimal('total', 15, 2).notNullable()
      table.decimal('platform_fee', 15, 2).notNullable()
      table.decimal('vendor_amount', 15, 2).notNullable()
      table.decimal('affiliate_amount', 15, 2).notNullable().defaultTo(0)

      table
        .enum('status', ['IN_ESCROW', 'DELIVERED', 'DISPUTED', 'WITHHELD', 'RELEASED', 'REFUNDED'])
        .notNullable()
        .defaultTo('IN_ESCROW')
      table.string('payment_reference').notNullable().unique()

      // buyer details handed to the vendor for delivery
      table.string('buyer_name').nullable()
      table.string('buyer_email').nullable()
      table.string('buyer_phone').nullable()
      table.text('delivery_address').nullable()

      table.timestamp('delivery_deadline', { useTz: true }).notNullable()
      table.timestamp('delivered_at', { useTz: true }).nullable()
      table.timestamp('auto_release_at', { useTz: true }).nullable()

      // buyer feedback
      table.boolean('buyer_received').nullable()
      table.boolean('buyer_satisfied').nullable()
      table.text('complaint').nullable()
      table.timestamp('feedback_at', { useTz: true }).nullable()

      // resolution
      table.timestamp('resolved_at', { useTz: true }).nullable()
      table.uuid('resolved_by').nullable()
      table.string('resolution').nullable() // buyer_confirmed | auto_release | admin_pay | admin_refund | deadline_refund
      table.text('resolution_note').nullable()

      table.timestamp('created_at', { useTz: true })
      table.timestamp('updated_at', { useTz: true })
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
