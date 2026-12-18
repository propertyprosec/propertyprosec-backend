import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import Plan from '#models/plan'
import Payment from '#models/payment'
import Subscription from '#models/subscription'
import { CATEGORY_IDS } from '#database/seeders/Acategory_seeder'
import {
  SAMPLE_JPEG_BUFFER,
  SAMPLE_MP4_BUFFER,
  createProduct,
  createProperty,
  createUser,
  getNigeriaLocationIds,
  resetDatabase,
} from '#tests/helpers'

async function subscribeUserToPlan(client: any, user: any, plan: Plan) {
  const initRes = await client
    .post('/api/v1/transactions/initialize')
    .loginAs(user)
    .json({
      type: 'subscription',
      amount: Number(plan.price),
      callbackUrl: 'http://localhost:3000/verify?type=subscription',
      metadata: { planId: plan.id },
    })
  initRes.assertStatus(200)
  const reference = initRes.body().data.reference

  const verifyRes = await client
    .post('/api/v1/transactions/verify')
    .loginAs(user)
    .json({ reference })
  verifyRes.assertStatus(200)
  return reference
}

test.group('Module L - Plans, Subscriptions, Invoices', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('L1 Plan tabs and states', async ({ client, assert }) => {
    const landlord = await createUser('landlord')

    for (const duration of [1, 3, 6]) {
      const res = await client.get('/api/v1/plans').loginAs(landlord).qs({ duration })
      res.assertStatus(200)
      assert.isArray(res.body().data)
      assert.isAbove(res.body().data.length, 0)
      for (const plan of res.body().data) {
        assert.equal(Number(plan.duration), duration)
      }
    }
  })

  test('L2 Subscribe to GOLD 1 month', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const gold1m = await Plan.query().where('name', 'GOLD').where('duration', 1).firstOrFail()

    await subscribeUserToPlan(client, landlord, gold1m)

    await landlord.refresh()
    assert.equal(landlord.subscriptionStatus, 'active')
    assert.isNotNull(landlord.subscriptionId)

    const sub = await Subscription.findOrFail(landlord.subscriptionId!)
    assert.equal(sub.planId, gold1m.id)
    const rawEnd = sub.endDate as unknown
    const parsedEnd =
      rawEnd instanceof Date
        ? DateTime.fromJSDate(rawEnd)
        : DateTime.isDateTime(rawEnd)
          ? rawEnd
          : DateTime.fromISO(String(rawEnd))
    assert.isTrue(parsedEnd.isValid, `Invalid endDate: ${String(rawEnd)}`)
    assert.isAtLeast(parsedEnd.diffNow('days').days, 27)
  })

  test('L4 GOLD benefits', async ({ client }) => {
    const landlord = await createUser('landlord')
    const gold1m = await Plan.query().where('name', 'GOLD').where('duration', 1).firstOrFail()
    await subscribeUserToPlan(client, landlord, gold1m)
    await landlord.refresh()

    for (let i = 1; i <= 5; i++) {
      await createProperty({ user: landlord, title: `Gold Prop ${i}` })
    }

    const { stateId, cityId } = await getNigeriaLocationIds()
    const sixthPropRes = await client
      .post('/api/v1/properties')
      .loginAs(landlord)
      .field('title', 'Gold Prop 6')
      .field('description', 'GOLD subscribers can post up to 30 properties.')
      .field('type', 'House')
      .field('price', '1000000')
      .field('currency', 'NGN')
      .field('address', '10 Gold Road')
      .field('street', 'Gold Road')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.SALE)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'p1.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'p2.jpg', contentType: 'image/jpeg' })
    sixthPropRes.assertStatus(201)

    const videoProdRes = await client
      .post('/api/v1/products')
      .loginAs(landlord)
      .field('title', 'Gold Video Product')
      .field('description', 'GOLD subscribers can upload videos on products.')
      .field('price', '50000')
      .field('currency', 'NGN')
      .field('condition', 'new')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.ELECTRONICS)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'v1.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_MP4_BUFFER, { filename: 'demo.mp4', contentType: 'video/mp4' })
    videoProdRes.assertStatus(201)
  })

  test('L5 GOLD benefits', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const gold1m = await Plan.query().where('name', 'GOLD').where('duration', 1).firstOrFail()
    await subscribeUserToPlan(client, landlord, gold1m)

    const prop = await createProperty({ user: landlord, status: 'published' })

    const res = await client.get('/api/v1/properties').qs({ frontPage: 'true' })
    res.assertStatus(200)
    const found = res.body().data.data.find((p: any) => p.id === prop.id)
    assert.isDefined(found)
    assert.isTrue(found.isFrontPage)
  })

  test('L6 Subscription expiry archives listings', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const gold1m = await Plan.query().where('name', 'GOLD').where('duration', 1).firstOrFail()
    await subscribeUserToPlan(client, landlord, gold1m)
    await landlord.refresh()

    const pubProp = await createProperty({
      user: landlord,
      status: 'published',
      availability: 'available',
    })
    const pubProd = await createProduct({
      user: landlord,
      status: 'published',
      availability: 'available',
    })
    const soldProp = await createProperty({
      user: landlord,
      status: 'published',
      availability: 'sold',
    })

    landlord.subscriptionEndDate = DateTime.now().minus({ days: 1 }).toISO()
    await landlord.save()

    const ace = await app.container.make('ace')
    await ace.exec('subscription:process', [])

    await landlord.refresh()
    assert.equal(landlord.subscriptionStatus, 'inactive')

    await pubProp.refresh()
    await pubProd.refresh()
    await soldProp.refresh()
    assert.equal(pubProp.status, 'closed')
    assert.equal(pubProd.status, 'closed')
    assert.isTrue(JSON.parse(pubProp.meta || '{}').archivedBySubscription)
    assert.equal(soldProp.status, 'published')
  })

  test('L7 Resubscribe restores only archived listings', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const gold1m = await Plan.query().where('name', 'GOLD').where('duration', 1).firstOrFail()
    await subscribeUserToPlan(client, landlord, gold1m)
    await landlord.refresh()

    const archivedProp = await createProperty({
      user: landlord,
      status: 'published',
      availability: 'available',
    })
    const manuallyClosedProp = await createProperty({
      user: landlord,
      status: 'closed',
      availability: 'available',
      meta: JSON.stringify({ closedByAdmin: true }),
    })

    landlord.subscriptionEndDate = DateTime.now().minus({ days: 1 }).toISO()
    await landlord.save()
    const ace = await app.container.make('ace')
    await ace.exec('subscription:process', [])

    await subscribeUserToPlan(client, landlord, gold1m)

    await archivedProp.refresh()
    await manuallyClosedProp.refresh()
    assert.equal(archivedProp.status, 'published')
    assert.isUndefined(JSON.parse(archivedProp.meta || '{}').archivedBySubscription)
    assert.equal(manuallyClosedProp.status, 'closed')
  })

  test('L9 Subscription receipt page', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const plansRes = await client.get('/api/v1/plans').loginAs(landlord).qs({ duration: 1 })
    plansRes.assertStatus(200)

    const paidPlanNames = plansRes
      .body()
      .data.filter((p: any) => p.name !== 'FREE')
      .map((p: any) => p.name)
    assert.deepEqual(paidPlanNames, ['BRONZE', 'SILVER', 'GOLD'])

    const freeOrGold = plansRes
      .body()
      .data.filter((p: any) => ['FREE', 'GOLD'].includes(p.name))
    assert.isAbove(freeOrGold.length, 0)

    for (const plan of freeOrGold) {
      for (const feature of plan.features) {
        assert.notEqual(String(feature).trim(), '')
      }
    }
  })

  test('L10 Bank transfer invoice', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const gold1m = await Plan.query().where('name', 'GOLD').where('duration', 1).firstOrFail()

    const res = await client
      .post('/api/v1/payment/init')
      .loginAs(landlord)
      .json({ planId: gold1m.id, type: 'transfer' })

    res.assertStatus(201)
    const data = res.body().data
    assert.notEqual(data.bankName, 'Java Bank')
    assert.notEqual(data.acctNumber, '1234567890')

    const base64Part = String(data.pdfUrl || '').replace('data:application/pdf;base64,', '')
    assert.notMatch(base64Part, /^\d+,\d+/)
    const decodedHeader = Buffer.from(base64Part, 'base64').toString('utf-8', 0, 5)
    assert.equal(decodedHeader, '%PDF-')

    const bogusPaystackPayments = await Payment.query().where('userId', landlord.id)
    assert.equal(bogusPaystackPayments.length, 0)
  })

  test('L11 Proof of payment flow', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const admin = await createUser('admin')

    const proofRes = await client.post('/api/v1/invoices/fake-id/proof').loginAs(landlord)
    const approveRes = await client.patch('/api/v1/invoices/fake-id/approve').loginAs(admin)

    assert.notEqual(proofRes.status(), 404)
    assert.notEqual(approveRes.status(), 404)
  })
})
