import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import Plan from '#models/plan'
import Subscription from '#models/subscription'
import NewsletterSubscriber from '#models/newsletter_subscriber'
import { createProduct, createProperty, createUser, resetDatabase } from '#tests/helpers'

test.group('Module C - Public Pages, Contact, Newsletter', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('C1 Landing page renders', async ({ client }) => {
    const seller = await createUser('landlord')
    const bronze = await Plan.query().where('name', 'BRONZE').firstOrFail()
    const sub = await Subscription.create({
      userId: seller.id,
      planId: bronze.id,
      startDate: DateTime.now().toISO(),
      endDate: DateTime.now().plus({ months: 1 }).toISO(),
      totalPrice: bronze.price,
    })
    seller.subscriptionId = sub.id
    seller.subscriptionStatus = 'active'
    seller.subscriptionEndDate = DateTime.now().plus({ months: 1 }).toISO()
    await seller.save()

    await createProperty({ user: seller, status: 'published' })
    await createProduct({ user: seller, status: 'published' })

    const propsRes = await client.get('/api/v1/properties').qs({ frontPage: 'true' })
    propsRes.assertStatus(200)

    const prodsRes = await client.get('/api/v1/products').qs({ limit: 6, frontPage: 'true' })
    prodsRes.assertStatus(200)
  })

  test('C6 Contact validation', async ({ client, assert }) => {
    const invalidCases = [
      {
        firstName: 'John',
        lastName: 'Doe',
        email: 'john@test.com',
        phoneNumber: '+15551234567',
        message: 'Hello',
      },
      {
        firstName: 'John',
        lastName: 'Doe',
        email: 'bad-email',
        phoneNumber: '08012345678',
        message: 'Hello',
      },
      {
        firstName: 'John',
        lastName: 'Doe',
        email: 'john@test.com',
        phoneNumber: '08012345678',
        message: '',
      },
    ]

    for (const payload of invalidCases) {
      const res = await client.post('/api/v1/contact').json(payload)
      assert.oneOf(res.status(), [400, 422])
    }
  })

  test('C7 Contact valid submit', async ({ client }) => {
    for (const phoneNumber of ['08012345678', '2348012345678']) {
      const res = await client.post('/api/v1/contact').json({
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@test.com',
        phoneNumber,
        message: 'Interested in property listing assistance.',
      })
      res.assertStatus(200)
      res.assertBodyContains({ success: true })
    }
  })

  test('C8 Subscribe as guest', async ({ client, assert }) => {
    const res = await client.post('/api/v1/newsletter/subscribe').json({
      email: 'guest@example.com',
    })
    res.assertStatus(200)

    const row = await NewsletterSubscriber.findByOrFail('email', 'guest@example.com')
    assert.isNull(row.userId)
    assert.equal(row.status, 'subscribed')
  })

  test('C9 Subscribe while logged in', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    await client.post('/api/v1/newsletter/subscribe').json({
      email: 'logged@example.com',
    })

    const res = await client
      .post('/api/v1/newsletter/subscribe')
      .loginAs(buyer)
      .json({ email: 'logged@example.com' })
    res.assertStatus(200)

    const row = await NewsletterSubscriber.findByOrFail('email', 'logged@example.com')
    assert.equal(row.userId, buyer.id)
    assert.equal(row.status, 'subscribed')
  })
})
