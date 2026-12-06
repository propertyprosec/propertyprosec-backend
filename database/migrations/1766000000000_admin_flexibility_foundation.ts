import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Enhance plans table + fix discont_percentage typo
    const hasDiscontTypo = await this.schema.hasColumn('plans', 'discont_percentage')
    const hasDiscountCorrect = await this.schema.hasColumn('plans', 'discount_percentage')
    if (hasDiscontTypo && !hasDiscountCorrect) {
      this.schema.alterTable('plans', (table) => {
        table.renameColumn('discont_percentage', 'discount_percentage')
      })
    } else if (!hasDiscontTypo && !hasDiscountCorrect) {
      this.schema.alterTable('plans', (table) => {
        table.integer('discount_percentage').nullable().defaultTo(0)
      })
    }

    const hasPostLimit = await this.schema.hasColumn('plans', 'post_limit')
    if (!hasPostLimit) {
      this.schema.alterTable('plans', (table) => {
        table.integer('post_limit').nullable()
        table.integer('rank_priority').notNullable().defaultTo(4)
        table.boolean('front_page_eligible').notNullable().defaultTo(false)
        table.boolean('allow_video').notNullable().defaultTo(false)
        table.boolean('is_popular').notNullable().defaultTo(false)
        table.boolean('is_active').notNullable().defaultTo(true)
      })
    }

    // 2. Enhance categories & subcategories
    const hasCatSortOrder = await this.schema.hasColumn('categories', 'sort_order')
    if (!hasCatSortOrder) {
      this.schema.alterTable('categories', (table) => {
        table.integer('sort_order').notNullable().defaultTo(0)
      })
    }

    const hasSubcatSortOrder = await this.schema.hasColumn('subcategories', 'sort_order')
    if (!hasSubcatSortOrder) {
      this.schema.alterTable('subcategories', (table) => {
        table.integer('sort_order').notNullable().defaultTo(0)
      })
    }

    // 3. Add front-page merchandising overrides to properties & products
    const hasPropFeatured = await this.schema.hasColumn('properties', 'featured_override')
    if (!hasPropFeatured) {
      this.schema.alterTable('properties', (table) => {
        table.string('featured_override', 20).nullable()
        table.timestamp('featured_until', { useTz: true }).nullable()
      })
    }

    const hasProdFeatured = await this.schema.hasColumn('products', 'featured_override')
    if (!hasProdFeatured) {
      this.schema.alterTable('products', (table) => {
        table.string('featured_override', 20).nullable()
        table.timestamp('featured_until', { useTz: true }).nullable()
      })
    }

    // 4. Add granular admin sub-role & permissions on users
    const hasAdminRole = await this.schema.hasColumn('users', 'admin_role')
    if (!hasAdminRole) {
      this.schema.alterTable('users', (table) => {
        table.string('admin_role', 32).nullable()
        table.text('admin_permissions').nullable()
      })
    }

    // 5. Create platform_settings table
    const hasPlatformSettings = await this.schema.hasTable('platform_settings')
    if (!hasPlatformSettings) {
      this.schema.createTable('platform_settings', (table) => {
        table.string('key', 100).primary()
        table.jsonb('value').notNullable()
        table.text('description').nullable()
        table
          .uuid('updated_by')
          .nullable()
          .references('id')
          .inTable('users')
          .onDelete('SET NULL')
        table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(this.now())
        table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(this.now())
      })
    }

    // 6. Create admin_audit_logs table
    const hasAuditLogs = await this.schema.hasTable('admin_audit_logs')
    if (!hasAuditLogs) {
      this.schema.createTable('admin_audit_logs', (table) => {
        table.uuid('id').primary()
        table
          .uuid('admin_id')
          .nullable()
          .references('id')
          .inTable('users')
          .onDelete('SET NULL')
        table.string('admin_email', 255).nullable()
        table.string('action', 120).notNullable().index()
        table.string('entity_type', 80).nullable().index()
        table.string('entity_id', 120).nullable()
        table.text('summary').nullable()
        table.jsonb('before_state').nullable()
        table.jsonb('after_state').nullable()
        table.string('ip_address', 64).nullable()
        table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(this.now()).index()
      })
    }

    // 7. Data backfills & constraint relaxations
    this.defer(async (db) => {
      // Expand meta columns on categories & subcategories so JSON payloads fit
      await db.rawQuery('ALTER TABLE categories ALTER COLUMN meta TYPE TEXT')
      await db.rawQuery('ALTER TABLE subcategories ALTER COLUMN meta TYPE TEXT')

      // Relax rigid enum CHECK constraints so admin-configured values work dynamically
      await db.rawQuery('ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_type_check')
      await db.rawQuery('ALTER TABLE loans DROP CONSTRAINT IF EXISTS loans_loan_amount_check')
      await db.rawQuery('ALTER TABLE loans DROP CONSTRAINT IF EXISTS loans_loan_duration_check')
      await db.rawQuery('ALTER TABLE plans DROP CONSTRAINT IF EXISTS plans_currency_check')

      await db.rawQuery(
        'ALTER TABLE co_investment_projects DROP CONSTRAINT IF EXISTS co_investment_projects_status_check'
      )
      await db.rawQuery(
        `ALTER TABLE co_investment_projects ADD CONSTRAINT co_investment_projects_status_check
         CHECK (status IN ('OPEN', 'PAUSED', 'FUNDED', 'ACTIVE', 'CLOSED', 'CANCELLED'))`
      )

      await db.rawQuery(
        'ALTER TABLE property_purchases DROP CONSTRAINT IF EXISTS property_purchases_purchase_status_check'
      )
      await db.rawQuery(
        `ALTER TABLE property_purchases ADD CONSTRAINT property_purchases_purchase_status_check
         CHECK (purchase_status IN ('PENDING', 'COMPLETED', 'CANCELLED', 'REFUNDED'))`
      )

      // Backfill existing plans with structured entitlements matching legacy tiers
      await db.rawQuery(`
        UPDATE plans SET
          post_limit = CASE
            WHEN UPPER(name) = 'FREE' THEN 5
            WHEN UPPER(name) = 'GOLD' THEN 30
            WHEN UPPER(name) IN ('SILVER', 'PLATINUM') THEN 70
            WHEN UPPER(name) IN ('BRONZE', 'UNLIMITED') THEN NULL
            ELSE 5
          END,
          rank_priority = CASE
            WHEN UPPER(name) IN ('BRONZE', 'UNLIMITED') THEN 1
            WHEN UPPER(name) IN ('SILVER', 'PLATINUM') THEN 2
            WHEN UPPER(name) = 'GOLD' THEN 3
            ELSE 4
          END,
          front_page_eligible = CASE
            WHEN UPPER(name) IN ('BRONZE', 'UNLIMITED') THEN TRUE
            ELSE FALSE
          END,
          allow_video = CASE
            WHEN UPPER(name) = 'FREE' THEN FALSE
            ELSE TRUE
          END,
          is_popular = CASE
            WHEN UPPER(name) = 'GOLD' THEN TRUE
            ELSE FALSE
          END
      `)

      // Ensure existing admins default to super_admin
      await db.rawQuery(`
        UPDATE users SET admin_role = 'super_admin'
        WHERE role = 'admin' AND admin_role IS NULL
      `)
    })
  }

  async down() {
    // Non-destructive rollback for additive columns/tables
    this.schema.dropTableIfExists('admin_audit_logs')
    this.schema.dropTableIfExists('platform_settings')
  }
}
