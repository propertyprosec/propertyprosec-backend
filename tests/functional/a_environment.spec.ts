import { test } from '@japa/runner'
import fs from 'node:fs/promises'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Category from '#models/category'
import Subcategory from '#models/subcategory'
import Plan from '#models/plan'
import Country from '#models/country'
import State from '#models/state'
import City from '#models/city'
import app from '@adonisjs/core/services/app'
import { resetDatabase } from '#tests/helpers'

test.group('Module A - Environment, DB, Migrations, Seeders', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('A1 Clean migration run', async ({ assert }) => {
    const migrationFiles = await fs.readdir(app.makePath('database/migrations'))
    const tsMigrations = migrationFiles.filter((f) => f.endsWith('.ts'))
    const rows = await db.from('adonis_schema').count('* as total').first()

    assert.equal(tsMigrations.length, 49)
    assert.isAtLeast(Number(rows?.total || 0), 49)
  })

  test('A2 Column defaults are valid', async ({ assert }) => {
    const statusCols = await db
      .from('information_schema.columns')
      .where({ table_schema: 'public' })
      .whereIn('table_name', ['properties', 'products'])
      .whereIn('column_name', ['status', 'availability'])
      .select('table_name', 'column_name', 'column_default')

    const propStatus = statusCols.find(
      (c) => c.table_name === 'properties' && c.column_name === 'status'
    )
    const prodStatus = statusCols.find(
      (c) => c.table_name === 'products' && c.column_name === 'status'
    )
    const prodAvail = statusCols.find(
      (c) => c.table_name === 'products' && c.column_name === 'availability'
    )

    assert.notInclude(String(propStatus?.column_default || ''), "'active'")
    assert.notInclude(String(prodStatus?.column_default || ''), "'active'")
    assert.notInclude(String(prodAvail?.column_default || ''), "'open'")

    const idCols = await db
      .from('information_schema.columns')
      .where({ table_schema: 'public', column_name: 'id' })
      .whereIn('table_name', [
        'users',
        'properties',
        'transactions',
        'payments',
        'loans',
        'inspection_details',
      ])
      .select('table_name', 'column_default')

    for (const col of idCols) {
      if (col.column_default) {
        assert.notMatch(
          String(col.column_default),
          /^'[0-9a-f-]{36}'::/i,
          `${col.table_name}.id has a static hardcoded UUID default: ${col.column_default}`
        )
      }
    }
  })

  test('A3 Rollback safety (disposable DB ONLY)', async ({ assert }) => {
    const updateUsers = await fs.readFile(
      app.makePath('database/migrations/1747477923400_create_update_users_table.ts'),
      'utf-8'
    )
    const updateTransactions = await fs.readFile(
      app.makePath('database/migrations/1747485314866_create_update_transactions_table.ts'),
      'utf-8'
    )

    assert.notMatch(updateUsers, /dropTable\(['"]users['"]\)|dropTable\(this\.tableName\)/)
    assert.notMatch(updateTransactions, /dropTable\(['"]transactions['"]\)|dropTable\(this\.tableName\)/)
  })

  test('A4 Clean seeding', async ({ assert }) => {
    const admin = await User.findBy('email', 'propertyseconline@gmail.com')
    assert.isNotNull(admin)
    assert.equal(admin!.role, 'admin')
    assert.isTrue(admin!.emailVerified)

    const categories = await Category.all()
    const subcategories = await Subcategory.all()
    const plans = await Plan.all()

    assert.equal(categories.length, 19)
    assert.isAtLeast(subcategories.length, 42)
    assert.isAtLeast(plans.length, 10)
  })

  test('A5 Location data exists after seeding', async ({ assert }) => {
    const nigeria = await Country.find(161)
    assert.isNotNull(nigeria)
    assert.equal(nigeria!.name, 'Nigeria')

    const states = await State.query().where('countryId', 161)
    const cities = await City.query().where('countryId', 161)
    assert.isAbove(states.length, 0)
    assert.isAbove(cities.length, 0)
  })

  test('A6 Missing env vars fail fast', async ({ assert }) => {
    const envTs = await fs.readFile(app.makePath('start/env.ts'), 'utf-8')
    const activeLines = envTs
      .split('\n')
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n')

    for (const key of [
      'PAYSTACK_SECRET_KEY',
      'R2_BUCKET_NAME',
      'R2_ENDPOINT',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
      'R2_PUBLIC_URL',
    ]) {
      assert.include(activeLines, `${key}:`, `${key} is not actively validated in start/env.ts`)
    }
  })

  test('A7 Secrets in boot logs', async ({ assert }) => {
    const dbConfig = await fs.readFile(app.makePath('config/database.ts'), 'utf-8')
    const activeLines = dbConfig
      .split('\n')
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n')

    assert.notMatch(activeLines, /console\.log\([^)]*DB_CONNECTION_STRING/)
  })

  test('A8 Production install boots', async ({ assert }) => {
    const pkgRaw = await fs.readFile(app.makePath('package.json'), 'utf-8')
    const pkg = JSON.parse(pkgRaw)

    assert.property(pkg.dependencies || {}, '@adonisjs/cache')
  })

  test('A9 GET / health route', async ({ client }) => {
    const response = await client.get('/')

    response.assertStatus(200)
    response.assertBody({ hello: 'world' })
  })

  test('A10 GET /test debug route', async ({ client, assert }) => {
    const response = await client.get('/test')

    assert.oneOf(response.status(), [200, 404])
  })
})
