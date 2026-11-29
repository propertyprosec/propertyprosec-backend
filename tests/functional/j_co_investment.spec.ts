import { test } from '@japa/runner'
import CoInvestmentProject from '#models/co_investment_project'
import CoInvestmentShare from '#models/co_investment_share'
import Transaction from '#models/transaction'
import Wallet from '#models/wallet'
import { createUser, resetDatabase } from '#tests/helpers'

test.group('Module J - Co-Investment', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('J1 Role gating', async ({ client }) => {
    const buyer = await createUser('buyer')
    const affiliate = await createUser('affiliate')

    for (const user of [buyer, affiliate]) {
      const res = await client.post('/api/v1/co-investments').loginAs(user).json({
        title: 'Unauthorized Co-Invest',
        description: 'Only seller/admin roles should be allowed to create offerings.',
        location: 'Lagos',
        targetAmount: 1000000,
        totalSlots: 10,
      })
      res.assertStatus(403)
    }
  })

  test('J2 Create offering', async ({ client, assert }) => {
    const developer = await createUser('developer')

    const res = await client.post('/api/v1/co-investments').loginAs(developer).json({
      title: 'Lekki Phase 1 Apartments',
      description: 'Co-ownership offering for a 10-unit luxury apartment complex.',
      location: 'Lekki, Lagos',
      targetAmount: 1000000,
      totalSlots: 10,
      expectedRoiPercent: 18,
      holdingPeriodMonths: 12,
    })

    res.assertStatus(201)
    assert.equal(Number(res.body().data.pricePerSlot), 100000)
    assert.equal(res.body().data.status, 'OPEN')
  })

  test('J3 Rounding', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const buyer = await createUser('buyer')

    const createRes = await client.post('/api/v1/co-investments').loginAs(landlord).json({
      title: 'Rounding Drift Project',
      description: 'Testing whether 3 slots of a 1000 NGN project sum cleanly to 1000.',
      location: 'Abuja',
      targetAmount: 1000,
      totalSlots: 3,
    })
    createRes.assertStatus(201)
    const project = createRes.body().data

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'co_investment',
        amount: 1000,
        callbackUrl: 'http://localhost:3000/verify?type=co_investment',
        metadata: { projectId: project.id, slots: 3 },
      })
    initRes.assertStatus(200)

    const verifyRes = await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyer)
      .json({ reference: initRes.body().data.reference })
    verifyRes.assertStatus(200)

    const updated = await CoInvestmentProject.findOrFail(project.id)
    assert.equal(Number(updated.amountRaised), 1000)
  })

  test('J4 Paid path via Paystack', async ({ client, assert }) => {
    const developer = await createUser('developer')
    const buyer = await createUser('buyer')

    const createRes = await client.post('/api/v1/co-investments').loginAs(developer).json({
      title: 'Victoria Island Co-Own',
      description: 'Prime commercial co-investment opportunity in Victoria Island.',
      location: 'Victoria Island, Lagos',
      targetAmount: 1000000,
      totalSlots: 10,
    })
    const projectId = createRes.body().data.id

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'co_investment',
        amount: 200000,
        callbackUrl: 'http://localhost:3000/verify?type=co_investment',
        metadata: { projectId, slots: 2 },
      })
    initRes.assertStatus(200)
    const reference = initRes.body().data.reference

    const verifyRes = await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyer)
      .json({ reference })
    verifyRes.assertStatus(200)

    const share = await CoInvestmentShare.findByOrFail('paymentReference', reference)
    assert.equal(share.status, 'ACTIVE')
    assert.equal(Number(share.ownershipPercent), 20)

    const project = await CoInvestmentProject.findOrFail(projectId)
    assert.equal(Number(project.availableSlots), 8)
    assert.equal(Number(project.amountRaised), 200000)

    const tx = await Transaction.findBy('reference', reference)
    assert.isNotNull(tx)

    const creatorWallet = await Wallet.query()
      .where('userId', developer.id)
      .where('type', 'main')
      .first()
    assert.isNotNull(creatorWallet)
    assert.equal(Number(creatorWallet!.balance), 200000)
  })

  test('J5 Free slot exploit', async ({ client, assert }) => {
    const developer = await createUser('developer')
    const buyer = await createUser('buyer')

    const createRes = await client.post('/api/v1/co-investments').loginAs(developer).json({
      title: 'Exploit Target Project',
      description: 'Testing unpaid direct co-investment slot reservation endpoint.',
      location: 'Abuja',
      targetAmount: 1000000,
      totalSlots: 10,
    })
    const projectId = createRes.body().data.id

    const exploitRes = await client
      .post(`/api/v1/co-investments/${projectId}/invest`)
      .loginAs(buyer)
      .json({ slots: 10 })

    assert.oneOf(exploitRes.status(), [400, 402, 403, 404])
    const project = await CoInvestmentProject.findOrFail(projectId)
    assert.equal(Number(project.availableSlots), 10)
    assert.equal(project.status, 'OPEN')
  })

  test('J6 Over subscription', async ({ client }) => {
    const developer = await createUser('developer')
    const buyer = await createUser('buyer')

    const createRes = await client.post('/api/v1/co-investments').loginAs(developer).json({
      title: 'Capped Slots Project',
      description: 'Cannot subscribe to more slots than available.',
      location: 'Lagos',
      targetAmount: 1000000,
      totalSlots: 10,
    })
    const projectId = createRes.body().data.id

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'co_investment',
        amount: 1100000,
        callbackUrl: 'http://localhost:3000/verify?type=co_investment',
        metadata: { projectId, slots: 11 },
      })

    initRes.assertStatus(400)
  })

  test('J8 Public investor PII', async ({ client, assert }) => {
    const developer = await createUser('developer')
    const buyer = await createUser('buyer', { email: 'secretinvestor@test.com' })

    const createRes = await client.post('/api/v1/co-investments').loginAs(developer).json({
      title: 'Private Investors Project',
      description: 'Investor email and payment references must not leak publicly.',
      location: 'Lagos',
      targetAmount: 500000,
      totalSlots: 5,
    })
    const projectId = createRes.body().data.id

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'co_investment',
        amount: 100000,
        callbackUrl: 'http://localhost:3000/verify?type=co_investment',
        metadata: { projectId, slots: 1 },
      })
    await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyer)
      .json({ reference: initRes.body().data.reference })

    const showRes = await client.get(`/api/v1/co-investments/${projectId}`)
    showRes.assertStatus(200)
    const shares = showRes.body().data.shares || []
    assert.isAbove(shares.length, 0)
    assert.isUndefined(shares[0].investor?.email)
    assert.isUndefined(shares[0].amountPaid)
    assert.isUndefined(shares[0].paymentReference)
  })
})
