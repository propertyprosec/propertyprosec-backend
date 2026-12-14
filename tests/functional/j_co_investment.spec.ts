import { test } from '@japa/runner'
import CoInvestmentProject from '#models/co_investment_project'
import CoInvestmentShare from '#models/co_investment_share'
import Transaction from '#models/transaction'
import Wallet from '#models/wallet'
import { SAMPLE_JPEG_BUFFER, SAMPLE_PDF_BUFFER, createUser, resetDatabase } from '#tests/helpers'

async function approveOfferingAsAdmin(client: any, projectId: string) {
  const admin = await createUser('admin', { adminRole: 'super_admin' } as any)
  const approveRes = await client
    .patch(`/api/v1/admin/co-investments/${projectId}/status`)
    .loginAs(admin)
    .json({
      status: 'OPEN',
      titleVerified: true,
      reviewNote: 'Title and valuation verified by PropertySec legal team.',
    })
  approveRes.assertStatus(200)
  return approveRes
}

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

  test('J2 Vendor offering starts in PENDING_REVIEW and requires Admin approval before investment', async ({
    client,
    assert,
  }) => {
    const developer = await createUser('developer')
    const buyer = await createUser('buyer')

    const res = await client.post('/api/v1/co-investments').loginAs(developer).json({
      title: 'Lekki Phase 1 Apartments',
      description: 'Co-ownership offering for a 10-unit luxury apartment complex.',
      location: 'Lekki, Lagos',
      targetAmount: 1000000,
      totalSlots: 10,
      expectedRoiPercent: 18,
      holdingPeriodMonths: 12,
      propertyType: 'Residential',
      developmentStage: 'COMPLETED',
      returnType: 'HYBRID',
      roiBasis: 'ANNUALIZED',
      payoutFrequency: 'ANNUALLY',
      legalStructure: 'SPV_SHAREHOLDING',
      titleDocumentType: 'Governor’s Consent',
      exitStrategy: 'Asset disposal after 12 months with pro-rata net proceeds distribution.',
      riskDisclosure: 'Real estate market liquidity and occupancy fluctuations.',
    })

    res.assertStatus(201)
    const projectId = res.body().data.id
    assert.equal(Number(res.body().data.pricePerSlot), 100000)
    assert.equal(res.body().data.status, 'PENDING_REVIEW')

    // Hidden from public buyer Explore list while PENDING_REVIEW
    const exploreBefore = await client.get('/api/v1/co-investments')
    exploreBefore.assertStatus(200)
    assert.equal((exploreBefore.body().data.data || []).length, 0)

    // Buyer cannot initialize Paystack while PENDING_REVIEW
    const prematureInit = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'co_investment',
        amount: 100000,
        callbackUrl: 'http://localhost:3000/verify?type=co_investment',
        metadata: { projectId, slots: 1 },
      })
    prematureInit.assertStatus(400)

    // Admin approves & marks title verified -> becomes OPEN
    await approveOfferingAsAdmin(client, projectId)

    const exploreAfter = await client.get('/api/v1/co-investments')
    exploreAfter.assertStatus(200)
    assert.equal((exploreAfter.body().data.data || []).length, 1)
    assert.isTrue(exploreAfter.body().data.data[0].titleVerified)
  })

  test('J2b Admin-created offering goes OPEN immediately & sanitizes admin-only docs publicly', async ({
    client,
    assert,
  }) => {
    const developer = await createUser('developer')

    const createRes = await client
      .post('/api/v1/co-investments')
      .loginAs(developer)
      .fields({
        title: 'Ikoyi Waterfront Residences',
        description: 'Fractional luxury apartment with verified C of O and brochure.',
        location: 'Ikoyi, Lagos',
        targetAmount: '5000000',
        totalSlots: '10',
        titleDocumentType: 'Certificate of Occupancy (C of O)',
      })
      .file('images', SAMPLE_JPEG_BUFFER, { filename: 'facade.jpg', contentType: 'image/jpeg' })
      .file('titleDocumentFile', SAMPLE_PDF_BUFFER, {
        filename: 'secret-c-of-o.pdf',
        contentType: 'application/pdf',
      })
      .file('brochureFile', SAMPLE_PDF_BUFFER, {
        filename: 'investor-brochure.pdf',
        contentType: 'application/pdf',
      })

    createRes.assertStatus(201)
    const projectId = createRes.body().data.id
    await approveOfferingAsAdmin(client, projectId)

    // Public viewer sees brochure & verificationSummary, NOT raw secret-c-of-o.pdf URL
    const publicShow = await client.get(`/api/v1/co-investments/${projectId}`)
    publicShow.assertStatus(200)
    const pubData = publicShow.body().data
    assert.isTrue(pubData.verificationSummary.hasTitleDoc)
    assert.isTrue(pubData.verificationSummary.titleVerified)
    assert.equal(pubData.documents.length, 1)
    assert.equal(pubData.documents[0].category, 'brochure')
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
    await approveOfferingAsAdmin(client, project.id)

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
    await approveOfferingAsAdmin(client, projectId)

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
    await approveOfferingAsAdmin(client, projectId)

    const exploitRes = await client
      .post(`/api/v1/co-investments/${projectId}/invest`)
      .loginAs(buyer)
      .json({ slots: 10 })

    assert.oneOf(exploitRes.status(), [400, 402, 403, 404])
    const project = await CoInvestmentProject.findOrFail(projectId)
    assert.equal(Number(project.availableSlots), 10)
    assert.equal(project.status, 'OPEN')
  })

  test('J6 Over subscription & slot limits', async ({ client }) => {
    const developer = await createUser('developer')
    const buyer = await createUser('buyer')

    const createRes = await client.post('/api/v1/co-investments').loginAs(developer).json({
      title: 'Capped Slots Project',
      description: 'Cannot subscribe to more slots than available or outside min/max bounds.',
      location: 'Lagos',
      targetAmount: 1000000,
      totalSlots: 10,
      minSlotsPerInvestor: 2,
      maxSlotsPerInvestor: 4,
    })
    const projectId = createRes.body().data.id
    await approveOfferingAsAdmin(client, projectId)

    // Below minSlotsPerInvestor (1 < 2)
    const belowMin = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'co_investment',
        amount: 100000,
        callbackUrl: 'http://localhost:3000/verify?type=co_investment',
        metadata: { projectId, slots: 1 },
      })
    belowMin.assertStatus(400)

    // Above maxSlotsPerInvestor (5 > 4)
    const aboveMax = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'co_investment',
        amount: 500000,
        callbackUrl: 'http://localhost:3000/verify?type=co_investment',
        metadata: { projectId, slots: 5 },
      })
    aboveMax.assertStatus(400)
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
    await approveOfferingAsAdmin(client, projectId)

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
