import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  private tableName = 'co_investment_projects'

  async up() {
    const columnsToAdd: Array<{ name: string; add: (table: any) => void }> = [
      { name: 'property_type', add: (t) => t.string('property_type', 60).nullable() },
      { name: 'development_stage', add: (t) => t.string('development_stage', 60).nullable() },
      { name: 'full_address', add: (t) => t.text('full_address').nullable() },
      { name: 'property_valuation', add: (t) => t.decimal('property_valuation', 15, 2).nullable() },
      {
        name: 'vendor_equity_percent',
        add: (t) => t.decimal('vendor_equity_percent', 6, 2).nullable(),
      },
      { name: 'return_type', add: (t) => t.string('return_type', 40).nullable() },
      { name: 'roi_basis', add: (t) => t.string('roi_basis', 30).nullable() },
      { name: 'payout_frequency', add: (t) => t.string('payout_frequency', 30).nullable() },
      {
        name: 'min_slots_per_investor',
        add: (t) => t.integer('min_slots_per_investor').notNullable().defaultTo(1),
      },
      {
        name: 'max_slots_per_investor',
        add: (t) => t.integer('max_slots_per_investor').nullable(),
      },
      {
        name: 'funding_deadline',
        add: (t) => t.timestamp('funding_deadline', { useTz: true }).nullable(),
      },
      {
        name: 'minimum_funding_rule',
        add: (t) => t.string('minimum_funding_rule', 40).nullable(),
      },
      {
        name: 'management_fee_percent',
        add: (t) => t.decimal('management_fee_percent', 5, 2).nullable(),
      },
      { name: 'legal_structure', add: (t) => t.string('legal_structure', 80).nullable() },
      { name: 'exit_strategy', add: (t) => t.text('exit_strategy').nullable() },
      { name: 'risk_disclosure', add: (t) => t.text('risk_disclosure').nullable() },
      { name: 'title_document_type', add: (t) => t.string('title_document_type', 100).nullable() },
      {
        name: 'title_verified',
        add: (t) => t.boolean('title_verified').notNullable().defaultTo(false),
      },
      { name: 'review_note', add: (t) => t.text('review_note').nullable() },
      { name: 'gallery_urls', add: (t) => t.jsonb('gallery_urls').nullable() },
      { name: 'documents', add: (t) => t.jsonb('documents').nullable() },
    ]

    for (const col of columnsToAdd) {
      const exists = await this.schema.hasColumn(this.tableName, col.name)
      if (!exists) {
        this.schema.alterTable(this.tableName, (table) => {
          col.add(table)
        })
      }
    }

    this.defer(async (db) => {
      await db.rawQuery(
        'ALTER TABLE co_investment_projects DROP CONSTRAINT IF EXISTS co_investment_projects_status_check'
      )
      await db.rawQuery(
        `ALTER TABLE co_investment_projects ADD CONSTRAINT co_investment_projects_status_check
         CHECK (status IN ('PENDING_REVIEW', 'OPEN', 'PAUSED', 'FUNDED', 'ACTIVE', 'CLOSED', 'CANCELLED', 'REJECTED'))`
      )
    })
  }

  async down() {
    // Non-destructive rollback for additive due-diligence columns
  }
}
