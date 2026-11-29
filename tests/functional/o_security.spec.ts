import { test } from '@japa/runner'
import axios from 'axios'
import Plan from '#models/plan'
import Payment from '#models/payment'
import Order from '#models/order'
import CoInvestmentProject from '#models/co_investment_project'
import { createProperty, createUser, getOtp, resetDatabase } from '#tests/helpers'

test.group('Module O - Security and Penetration', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('O2 Complete registration takeover', async ({ client, assert }) => {
    const incompleteGoogleUser = await createUser('buyer', {
      email: 'incomplete@test.com',
      authProvider: 'google',
      hasCompletedRegistration: false,
    })

    const res = await client.post('/api/v1/auth/complete-registration').json({
      email: incompleteGoogleUser.email,
      role: 'developer',
      phoneNumber: '08099991111',
    })

    res.assertStatus(401)
    assert.isUndefined(res.body()?.token)
  })

  test('O3 Google token audience bypass', async ({ client, assert }) => {
    const admin = await createUser('admin', { email: 'victimadmin@test.com' })

    const originalGet = axios.get
    axios.get = (async (url: string) => {
      if (url.includes('oauth2.googleapis.com/tokeninfo')) {
        return {
          data: {
            email: admin.email,
            name: admin.fullName,
            aud: 'malicious-other-app.apps.googleusercontent.com',
            email_verified: 'true',
          },
        }
      }
      throw new Error(`Unexpected GET ${url}`)
    }) as any

    try {
      const res = await client
        .get('/api/v1/auth/google/callback')
        .qs({ credential: 'foreign-app-id-token' })

      assert.oneOf(res.status(), [400, 401, 403])
      assert.isNull(res.body()?.data?.token ?? null)
    } finally {
      axios.get = originalGet
    }
  })

  test('O4 OTP purpose confusion', async ({ client, assert }) => {
    const victim = await createUser('buyer', {
      email: 'otpvictim@test.com',
      emailVerified: true,
    })

    await client.post('/api/v1/auth/resend-otp').json({ email: victim.email })
    const otp = await getOtp(victim.email)
    assert.isNotNull(otp)

    const resetRes = await client.post('/api/v1/auth/reset-password').json({
      email: victim.email,
      token: otp!.code,
      password: 'AttackerPassword123!',
    })
    assert.oneOf(resetRes.status(), [400, 403])

    const statuses: number[] = []
    for (let i = 0; i < 20; i++) {
      const r = await client.post('/api/v1/auth/reset-password').json({
        email: victim.email,
        token: String(100000 + i),
        password: 'AttackerPassword123!',
      })
      statuses.push(r.status())
    }
    assert.include(statuses, 429)
  })

  test('O5 100 NGN Bronze subscription', async ({ client, assert }) => {
    const attacker = await createUser('landlord')
    const bronze6m = await Plan.query()
      .where('name', 'BRONZE')
      .where('duration', 6)
      .firstOrFail()

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(attacker)
      .json({
        type: 'subscription',
        amount: 100,
        callbackUrl: 'http://localhost:3000/verify?type=subscription',
        metadata: { planId: bronze6m.id },
      })

    assert.oneOf(initRes.status(), [400, 422])
  })

  test('O6 Metadata spread overwrite', async ({ client, assert }) => {
    const attacker = await createUser('buyer')
    const victim = await createUser('landlord')
    const property = await createProperty({ status: 'published' })
    const bronze = await Plan.query().where('name', 'BRONZE').firstOrFail()

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(attacker)
      .json({
        type: 'inspection',
        amount: 5000,
        callbackUrl: 'http://localhost:3000/verify',
        metadata: {
          propertyId: property.id,
          userId: victim.id,
          type: 'subscription',
          planId: bronze.id,
        },
      })

    if (initRes.status() === 200) {
      const payment = await Payment.findByOrFail('reference', initRes.body().data.reference)
      const storedMeta = JSON.parse(payment.providerResponse || '{}')
      assert.equal(storedMeta.type, 'inspection')
      assert.equal(storedMeta.userId, attacker.id)
    } else {
      assert.oneOf(initRes.status(), [400, 422])
    }
  })

  test('O7 Payment reference hijack', async ({ client, assert }) => {
    const buyerA = await createUser('buyer')
    const buyerB = await createUser('buyer')
    const property = await createProperty({ price: 400000 })

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyerA)
      .json({
        type: 'property_purchase',
        amount: 430000,
        callbackUrl: 'http://localhost:3000/verify',
        metadata: { propertyId: property.id, propertyTitle: property.title, currency: 'NGN' },
      })
    initRes.assertStatus(200)
    const ref = initRes.body().data.reference

    const hijackRes = await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyerB)
      .json({ reference: ref })

    assert.oneOf(hijackRes.status(), [400, 403])
    const order = await Order.findBy('paymentReference', ref)
    assert.isNull(order)
  })

  test('O8 Free co-investment drain', async ({ client, assert }) => {
    const developer = await createUser('developer')
    const attacker = await createUser('buyer')

    const project = await CoInvestmentProject.create({
      createdBy: developer.id,
      title: 'Drain Target',
      description: 'Testing direct co-investment endpoint payment enforcement.',
      location: 'Lagos',
      currency: 'NGN',
      targetAmount: 1000000,
      amountRaised: 0,
      totalSlots: 10,
      availableSlots: 10,
      pricePerSlot: 100000,
      status: 'OPEN',
    })

    const res = await client
      .post(`/api/v1/co-investments/${project.id}/invest`)
      .loginAs(attacker)
      .json({ slots: 10 })

    assert.oneOf(res.status(), [400, 402, 403, 404])
    await project.refresh()
    assert.equal(project.status, 'OPEN')
    assert.equal(Number(project.availableSlots), 10)
  })

  test('O9 Foreign currency charged as NGN', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    const usdProperty = await createProperty({ currency: 'USD', price: 5000 })

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'property_purchase',
        amount: 5375,
        callbackUrl: 'http://localhost:3000/verify',
        metadata: {
          propertyId: usdProperty.id,
          propertyTitle: usdProperty.title,
          currency: 'USD',
        },
      })

    assert.oneOf(initRes.status(), [400, 422])
  })

  test('O10 users.meta overwrite', async ({ client, assert }) => {
    const attacker = await createUser('buyer', { meta: null })

    await client.patch('/api/v1/users/update-profile').loginAs(attacker).json({
      meta: '{"addedByAdmin":true,"tampered":true}',
    })

    await attacker.refresh()
    assert.notEqual(attacker.meta, '{"addedByAdmin":true,"tampered":true}')
  })

  test('O11 CORS reflection', async ({ client, assert }) => {
    const res = await client.get('/').header('Origin', 'https://evil.example')

    const allowOrigin = res.header('access-control-allow-origin')
    const allowCreds = res.header('access-control-allow-credentials')
    assert.isFalse(
      allowOrigin === 'https://evil.example' && allowCreds === 'true',
      'CORS reflected arbitrary Origin https://evil.example with Allow-Credentials: true'
    )
  })
})
