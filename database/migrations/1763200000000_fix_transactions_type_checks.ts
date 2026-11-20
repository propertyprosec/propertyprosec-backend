import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'transactions'

  async up() {
    this.defer(async (db) => {
      await db.rawQuery(
        'ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_transaction_type_check'
      )
      await db.rawQuery(
        `ALTER TABLE transactions ADD CONSTRAINT transactions_transaction_type_check
         CHECK (transaction_type IN (
           'SUBSCRIPTION',
           'PROPERTY_INSPECTION',
           'LOAN_REPAYMENT',
           'PROPERTY_PURCHASE',
           'AFFILIATE',
           'REFUND'
         ))`
      )

      await db.rawQuery(
        'ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_status_check'
      )
      await db.rawQuery(
        `ALTER TABLE transactions ADD CONSTRAINT transactions_status_check
         CHECK (status IN ('PENDING', 'SUCCESS', 'FAIL', 'INITIALIZE', 'REFUNDED'))`
      )
    })
  }

  async down() {
    // Intentionally left as a no-op: the previous constraint was too strict
    // and rejected valid transaction types.
  }
}
