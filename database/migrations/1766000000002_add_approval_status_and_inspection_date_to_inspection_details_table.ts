import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'inspection_details'

  async up() {
    const hasApprovalStatus = await this.schema.hasColumn(this.tableName, 'approval_status')
    const hasInspectionDate = await this.schema.hasColumn(this.tableName, 'inspection_date')

    if (!hasApprovalStatus || !hasInspectionDate) {
      this.schema.alterTable(this.tableName, (table) => {
        if (!hasApprovalStatus) {
          table.string('approval_status', 32).nullable().defaultTo('pending')
        }
        if (!hasInspectionDate) {
          table.string('inspection_date', 64).nullable()
        }
      })
    }
  }

  async down() {
    const hasApprovalStatus = await this.schema.hasColumn(this.tableName, 'approval_status')
    const hasInspectionDate = await this.schema.hasColumn(this.tableName, 'inspection_date')

    if (hasApprovalStatus || hasInspectionDate) {
      this.schema.alterTable(this.tableName, (table) => {
        if (hasApprovalStatus) {
          table.dropColumn('approval_status')
        }
        if (hasInspectionDate) {
          table.dropColumn('inspection_date')
        }
      })
    }
  }
}
