import { test } from '@japa/runner'
import mail from '@adonisjs/mail/services/main'
import InspectionDetail from '#models/inspection_detail'
import Transaction from '#models/transaction'
import { createProperty, createUser, resetDatabase } from '#tests/helpers'

test.group('Module F - Property Inspections', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('F2 Verify inspection payment', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    const property = await createProperty({ status: 'published' })

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'inspection',
        amount: 5000,
        callbackUrl: 'http://localhost:3000/verify?type=inspection',
        metadata: {
          propertyId: property.id,
          fullName: buyer.fullName,
          email: buyer.email,
          phoneNumber: buyer.phoneNumber,
          inspectionDate: '2026-12-01',
        },
      })

    initRes.assertStatus(200)
    const reference = initRes.body().data.reference

    const verifyRes = await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyer)
      .json({ reference })

    verifyRes.assertStatus(200)
    const tx = await Transaction.findBy('reference', reference)
    assert.isNotNull(tx)
    assert.equal(tx!.transactionType, 'PROPERTY_INSPECTION')

    const inspection = await InspectionDetail.findBy('propertyId', property.id)
    assert.isNotNull(inspection)
    assert.equal(inspection!.inspectionStatus, 'PENDING')
  })

  test('F4 Unpaid inspection via API', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    const property = await createProperty({ status: 'published' })

    const res = await client.post('/api/v1/inspections').loginAs(buyer).json({
      propertyId: property.id,
      inspectionReport: 'Self scheduled inspection without paying fee',
      name: buyer.fullName,
      email: buyer.email,
      phoneNumber: buyer.phoneNumber,
    })

    assert.oneOf(res.status(), [400, 402, 403])
  })

  test('F7 Landlord sees inspections on own properties', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const buyer = await createUser('buyer')
    const property = await createProperty({ user: landlord, status: 'published' })

    await InspectionDetail.create({
      userId: buyer.id,
      propertyId: property.id,
      inspectionAmount: 5000,
      inspectionStatus: 'PENDING',
      name: buyer.fullName,
      email: buyer.email,
      phoneNumber: buyer.phoneNumber,
    })

    const res = await client.get('/api/v1/inspections').loginAs(landlord)
    res.assertStatus(200)
    assert.isAbove(res.body().data.length, 0)
  })

  test('F8 Stats and filters', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const property = await createProperty({ status: 'published' })

    await InspectionDetail.create({
      userId: buyer.id,
      propertyId: property.id,
      inspectionAmount: 5000,
      inspectionStatus: 'COMPLETED',
      name: buyer.fullName,
      email: buyer.email,
      phoneNumber: buyer.phoneNumber,
    })

    const listRes = await client.get('/api/v1/inspections').loginAs(admin)
    listRes.assertStatus(200)
    assert.property(listRes.body().statistics, 'approvedInspections')

    const badStatusRes = await client
      .get('/api/v1/inspections')
      .loginAs(admin)
      .qs({ status: 'INVALID' })
    badStatusRes.assertStatus(400)
    assert.notInclude(
      String(badStatusRes.body().message || '').toLowerCase(),
      'invalid input value for enum'
    )
  })

  test('F10 Mark inspection completed', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const property = await createProperty({ status: 'published' })

    const inspection = await InspectionDetail.create({
      userId: buyer.id,
      propertyId: property.id,
      inspectionAmount: 5000,
      inspectionStatus: 'PENDING',
      name: buyer.fullName,
      email: buyer.email,
      phoneNumber: buyer.phoneNumber,
    })

    let mailCount = 0
    const originalSend = mail.send.bind(mail)
    ;(mail as any).send = async () => {
      mailCount += 1
    }

    try {
      const res = await client
        .patch(`/api/v1/inspections/${inspection.id}/status`)
        .loginAs(admin)
        .json({
          inspectionStatus: 'COMPLETED',
          inspectionReport: 'Physical inspection verified and completed.',
        })

      res.assertStatus(200)
      await inspection.refresh()
      assert.equal(inspection.inspectionStatus, 'COMPLETED')
      assert.equal(mailCount, 1)
    } finally {
      ;(mail as any).send = originalSend
    }
  })

  test('F11 Approval endpoint', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const property = await createProperty({ status: 'published' })

    const insp1 = await InspectionDetail.create({
      userId: buyer.id,
      propertyId: property.id,
      inspectionAmount: 5000,
      inspectionStatus: 'PENDING',
      name: buyer.fullName,
      email: buyer.email,
      phoneNumber: buyer.phoneNumber,
    })

    const approveRes = await client
      .patch(`/api/v1/inspections/${insp1.id}/approval`)
      .loginAs(admin)
      .json({ approvalStatus: 'approved' })

    approveRes.assertStatus(200)
    await insp1.refresh()
    assert.equal(insp1.approvalStatus, 'approved')
    assert.equal(insp1.inspectionStatus, 'PENDING')
  })
})
