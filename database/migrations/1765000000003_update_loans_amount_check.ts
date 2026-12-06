import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'loans'

  async up() {
    this.defer(async (db) => {
      await db.rawQuery('ALTER TABLE loans DROP CONSTRAINT IF EXISTS loans_loan_amount_check')
      await db.rawQuery(
        `ALTER TABLE loans ADD CONSTRAINT loans_loan_amount_check
         CHECK (loan_amount IN (
           '1000',
           '5000',
           '10000',
           '20000',
           '30000',
           '40000',
           '50000',
           '75000',
           '100000',
           '150000',
           '200000'
         ))`
      )
    })
  }

  async down() {
    // Intentionally left as a no-op so legacy and expanded loan amount rows remain valid on rollback.
  }
}
