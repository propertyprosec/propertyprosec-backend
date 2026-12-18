import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'plans'

  async up() {
    this.defer(async (db) => {
      await db.rawQuery(`UPDATE plans SET name = '__TEMP_BRONZE__' WHERE UPPER(name) = 'GOLD'`)
      await db.rawQuery(`UPDATE plans SET name = 'GOLD' WHERE UPPER(name) = 'BRONZE'`)
      await db.rawQuery(`UPDATE plans SET name = 'BRONZE' WHERE name = '__TEMP_BRONZE__'`)

      await db.rawQuery(`
        UPDATE plans SET
          "order" = CASE
            WHEN UPPER(name) = 'FREE' THEN 0
            WHEN UPPER(name) = 'BRONZE' THEN 1
            WHEN UPPER(name) = 'SILVER' THEN 2
            WHEN UPPER(name) = 'GOLD' THEN 3
            ELSE "order"
          END
      `)
    })
  }

  async down() {
    this.defer(async (db) => {
      await db.rawQuery(`UPDATE plans SET name = '__TEMP_GOLD__' WHERE UPPER(name) = 'BRONZE'`)
      await db.rawQuery(`UPDATE plans SET name = 'BRONZE' WHERE UPPER(name) = 'GOLD'`)
      await db.rawQuery(`UPDATE plans SET name = 'GOLD' WHERE name = '__TEMP_GOLD__'`)

      await db.rawQuery(`
        UPDATE plans SET
          "order" = CASE
            WHEN UPPER(name) = 'FREE' THEN 0
            WHEN UPPER(name) = 'GOLD' THEN 1
            WHEN UPPER(name) = 'SILVER' THEN 2
            WHEN UPPER(name) = 'BRONZE' THEN 3
            ELSE "order"
          END
      `)
    })
  }
}
