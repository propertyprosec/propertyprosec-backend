import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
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
           'PRODUCT_PURCHASE',
           'ESCROW_RELEASE',
           'AFFILIATE',
           'REFUND'
         ))`
      )
    })
  }

  async down() {}
}
