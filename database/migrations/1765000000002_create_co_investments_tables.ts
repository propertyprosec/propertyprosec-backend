import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('co_investment_projects', (table) => {
      table.uuid('id').primary().notNullable()
      table.uuid('property_id').references('id').inTable('properties').onDelete('SET NULL').nullable()
      table.uuid('created_by').references('id').inTable('users').onDelete('CASCADE').notNullable()
      table.string('title').notNullable()
      table.text('description').notNullable()
      table.string('location').notNullable()
      table.string('currency', 3).defaultTo('NGN')

      table.decimal('target_amount', 15, 2).notNullable()
      table.decimal('amount_raised', 15, 2).notNullable().defaultTo(0)
      table.integer('total_slots').notNullable()
      table.integer('available_slots').notNullable()
      table.decimal('price_per_slot', 15, 2).notNullable()

      table.decimal('expected_roi_percent', 6, 2).nullable()
      table.integer('holding_period_months').nullable()
      table.enum('status', ['OPEN', 'FUNDED', 'ACTIVE', 'CLOSED']).notNullable().defaultTo('OPEN')
      table.string('image_url').nullable()

      table.timestamp('created_at', { useTz: true })
      table.timestamp('updated_at', { useTz: true })
    })

    this.schema.createTable('co_investment_shares', (table) => {
      table.uuid('id').primary().notNullable()
      table
        .uuid('project_id')
        .references('id')
        .inTable('co_investment_projects')
        .onDelete('CASCADE')
        .notNullable()
      table.uuid('investor_id').references('id').inTable('users').onDelete('CASCADE').notNullable()
      table.integer('slots').notNullable()
      table.decimal('amount_paid', 15, 2).notNullable()
      table.decimal('ownership_percent', 8, 4).notNullable()
      table.string('payment_reference').nullable().unique()
      table.enum('status', ['PENDING', 'ACTIVE', 'EXITED']).notNullable().defaultTo('ACTIVE')

      table.timestamp('created_at', { useTz: true })
      table.timestamp('updated_at', { useTz: true })
    })
  }

  async down() {
    this.schema.dropTable('co_investment_shares')
    this.schema.dropTable('co_investment_projects')
  }
}
