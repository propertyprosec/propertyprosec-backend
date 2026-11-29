import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import Plan from '#models/plan'
import Subscription from '#models/subscription'
import Property from '#models/property'
import PropertyFile from '#models/property_file'
import PropertyPurchase from '#models/property_purchase'
import aws from '#services/aws'
import { CATEGORY_IDS } from '#database/seeders/Acategory_seeder'
import {
  SAMPLE_JPEG_BUFFER,
  SAMPLE_MP4_BUFFER,
  createProperty,
  createUser,
  getNigeriaLocationIds,
  resetDatabase,
} from '#tests/helpers'

test.group('Module E - Properties Marketplace', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('E1 Create property wizard', async ({ client, assert }) => {
    const { stateId, cityId } = await getNigeriaLocationIds()
    const sellers = ['landlord', 'developer', 'lawyer'] as const

    for (const [idx, role] of sellers.entries()) {
      const seller = await createUser(role)
      const res = await client
        .post('/api/v1/properties')
        .loginAs(seller)
        .field('title', `Wizard Property ${role} ${idx}`)
        .field('description', 'Well finished modern residential property for testing.')
        .field('type', 'House')
        .field('price', '1500000')
        .field('currency', 'NGN')
        .field('address', '22 Bourdillon Road, Ikoyi')
        .field('street', 'Bourdillon Road')
        .field('append', '/year')
        .field('bedrooms', '3')
        .field('bathrooms', '3')
        .field('toilets', '4')
        .field('stateId', stateId)
        .field('cityId', cityId)
        .field('categoryId', CATEGORY_IDS.RENT)
        .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'front.jpg', contentType: 'image/jpeg' })
        .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'living.jpg', contentType: 'image/jpeg' })

      res.assertStatus(201)
      const createdId = res.body().data.id
      const prop = await Property.findOrFail(createdId)
      assert.equal(prop.status, 'draft')
      assert.equal(prop.availability, 'available')

      const myRes = await client.get('/api/v1/properties/me').loginAs(seller)
      myRes.assertStatus(200)
      assert.isTrue(myRes.body().data.data.some((p: any) => p.id === createdId))

      const pubRes = await client.get('/api/v1/properties')
      pubRes.assertStatus(200)
      assert.isFalse(pubRes.body().data.data.some((p: any) => p.id === createdId))
    }
  })

  test('E2 Role gating on upload page', async ({ client }) => {
    const { stateId, cityId } = await getNigeriaLocationIds()

    for (const role of ['buyer', 'affiliate'] as const) {
      const user = await createUser(role)
      const res = await client
        .post('/api/v1/properties')
        .loginAs(user)
        .field('title', `Unauthorized Property ${role}`)
        .field('description', 'Should not be permitted to create properties.')
        .field('type', 'House')
        .field('price', '500000')
        .field('currency', 'NGN')
        .field('address', '10 Test Way')
        .field('street', 'Test Way')
        .field('stateId', stateId)
        .field('cityId', cityId)
        .field('categoryId', CATEGORY_IDS.SALE)
        .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'a.jpg', contentType: 'image/jpeg' })
        .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'b.jpg', contentType: 'image/jpeg' })

      res.assertStatus(403)
    }
  })

  test('E3 Minimum images', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const { stateId, cityId } = await getNigeriaLocationIds()

    const res = await client
      .post('/api/v1/properties')
      .loginAs(landlord)
      .field('title', 'Single Image Property')
      .field('description', 'Only one image provided which should fail validation.')
      .field('type', 'House')
      .field('price', '500000')
      .field('currency', 'NGN')
      .field('address', '10 Test Way')
      .field('street', 'Test Way')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.SALE)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'only.jpg', contentType: 'image/jpeg' })

    assert.oneOf(res.status(), [400, 422])
  })

  test('E4 Duplicate listing', async ({ client }) => {
    const landlord = await createUser('landlord')
    const { stateId, cityId } = await getNigeriaLocationIds()
    await createProperty({
      user: landlord,
      title: 'Duplicate Title',
      categoryId: CATEGORY_IDS.SALE,
    })

    const res = await client
      .post('/api/v1/properties')
      .loginAs(landlord)
      .field('title', 'Duplicate Title')
      .field('description', 'Duplicate title in same category by same user.')
      .field('type', 'House')
      .field('price', '500000')
      .field('currency', 'NGN')
      .field('address', '10 Test Way')
      .field('street', 'Test Way')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.SALE)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'a.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'b.jpg', contentType: 'image/jpeg' })

    res.assertStatus(400)
  })

  test('E5 FREE plan limit', async ({ client }) => {
    const landlord = await createUser('landlord')
    const { stateId, cityId } = await getNigeriaLocationIds()

    for (let i = 1; i <= 5; i++) {
      await createProperty({ user: landlord, title: `Free Property ${i}` })
    }

    const res = await client
      .post('/api/v1/properties')
      .loginAs(landlord)
      .field('title', 'Free Property 6')
      .field('description', 'Sixth property exceeding FREE limit of 5.')
      .field('type', 'House')
      .field('price', '500000')
      .field('currency', 'NGN')
      .field('address', '10 Test Way')
      .field('street', 'Test Way')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.SALE)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'a.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'b.jpg', contentType: 'image/jpeg' })

    res.assertStatus(403)
  })

  test('E6 Admin exempt from plan limit', async ({ client }) => {
    const admin = await createUser('admin')
    const { stateId, cityId } = await getNigeriaLocationIds()

    for (let i = 1; i <= 5; i++) {
      await createProperty({ user: admin, title: `Admin Property ${i}` })
    }

    const res = await client
      .post('/api/v1/properties')
      .loginAs(admin)
      .field('title', 'Admin Property 6')
      .field('description', 'Admins should not be capped at the FREE 5 property limit.')
      .field('type', 'House')
      .field('price', '500000')
      .field('currency', 'NGN')
      .field('address', '10 Admin Way')
      .field('street', 'Admin Way')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.SALE)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'a.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'b.jpg', contentType: 'image/jpeg' })

    res.assertStatus(201)
  })

  test('E7 Video gating via API', async ({ client }) => {
    const landlord = await createUser('landlord')
    const { stateId, cityId } = await getNigeriaLocationIds()

    const res = await client
      .post('/api/v1/properties')
      .loginAs(landlord)
      .field('title', 'Unsubscribed Video Property')
      .field('description', 'Unsubscribed user uploading a video should be rejected.')
      .field('type', 'House')
      .field('price', '500000')
      .field('currency', 'NGN')
      .field('address', '10 Video Street')
      .field('street', 'Video Street')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.SALE)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'a.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_MP4_BUFFER, { filename: 'tour.mp4', contentType: 'video/mp4' })

    res.assertStatus(403)
  })

  test('E8 Image size limit on create and edit', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const { stateId, cityId } = await getNigeriaLocationIds()
    const sixMbBuffer = Buffer.concat([
      SAMPLE_JPEG_BUFFER,
      Buffer.alloc(6 * 1024 * 1024 - SAMPLE_JPEG_BUFFER.length, 0x00),
    ])

    const createRes = await client
      .post('/api/v1/properties')
      .loginAs(landlord)
      .field('title', 'Oversized Image Create')
      .field('description', 'Image larger than 5MB should be rejected on create.')
      .field('type', 'House')
      .field('price', '500000')
      .field('currency', 'NGN')
      .field('address', '10 Big Street')
      .field('street', 'Big Street')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.SALE)
      .file('files[]', sixMbBuffer, { filename: 'big1.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'small.jpg', contentType: 'image/jpeg' })

    assert.oneOf(createRes.status(), [400, 413, 422])

    const property = await createProperty({ user: landlord })
    const editRes = await client
      .patch(`/api/v1/properties/${property.id}`)
      .loginAs(landlord)
      .field('title', property.title)
      .field('description', property.description)
      .field('type', property.type)
      .field('price', String(property.price))
      .field('currency', property.currency)
      .field('address', property.address)
      .field('street', property.street)
      .field('stateId', property.stateId)
      .field('cityId', property.cityId)
      .field('categoryId', property.categoryId)
      .file('files[]', sixMbBuffer, { filename: 'big-edit.jpg', contentType: 'image/jpeg' })

    assert.oneOf(editRes.status(), [400, 413, 422])
  })

  test('E9 file_type stored correctly', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const { stateId, cityId } = await getNigeriaLocationIds()

    const res = await client
      .post('/api/v1/properties')
      .loginAs(landlord)
      .field('title', 'File Type Property')
      .field('description', 'Testing that property file_type is stored as image.')
      .field('type', 'House')
      .field('price', '500000')
      .field('currency', 'NGN')
      .field('address', '10 File Way')
      .field('street', 'File Way')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.SALE)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'img1.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'img2.jpg', contentType: 'image/jpeg' })

    res.assertStatus(201)
    const files = await PropertyFile.query().where('propertyId', res.body().data.id)
    assert.equal(files.length, 2)
    for (const f of files) {
      assert.equal(f.fileType, 'image')
    }
  })

  test('E10 Negative or zero price', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const { stateId, cityId } = await getNigeriaLocationIds()

    for (const badPrice of ['0', '-5000']) {
      const res = await client
        .post('/api/v1/properties')
        .loginAs(landlord)
        .field('title', `Bad Price ${badPrice}`)
        .field('description', 'Zero or negative property prices must be rejected.')
        .field('type', 'House')
        .field('price', badPrice)
        .field('currency', 'NGN')
        .field('address', '10 Price Way')
        .field('street', 'Price Way')
        .field('stateId', stateId)
        .field('cityId', cityId)
        .field('categoryId', CATEGORY_IDS.SALE)
        .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'a.jpg', contentType: 'image/jpeg' })
        .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'b.jpg', contentType: 'image/jpeg' })

      assert.oneOf(res.status(), [400, 422])
    }
  })

  test('E11 Edit own draft', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const property = await createProperty({ user: landlord, status: 'draft' })
    const existingFiles = await PropertyFile.query().where('propertyId', property.id)

    const res = await client
      .patch(`/api/v1/properties/${property.id}`)
      .loginAs(landlord)
      .field('title', 'Updated Draft Property')
      .field('description', 'Updated spacious property description with new images.')
      .field('type', property.type)
      .field('price', '2500000')
      .field('currency', property.currency)
      .field('address', property.address)
      .field('street', property.street)
      .field('stateId', property.stateId)
      .field('cityId', property.cityId)
      .field('categoryId', property.categoryId)
      .field('removedImages[]', existingFiles[0].id)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'new.jpg', contentType: 'image/jpeg' })

    res.assertStatus(200)
    await property.refresh()
    assert.equal(property.title, 'Updated Draft Property')
    assert.equal(Number(property.price), 2500000)

    const filesAfter = await PropertyFile.query().where('propertyId', property.id)
    assert.equal(filesAfter.length, 2)
  })

  test("E13 Edit someone else's property", async ({ client }) => {
    const owner = await createUser('landlord')
    const other = await createUser('landlord')
    const property = await createProperty({ user: owner, status: 'draft' })

    const res = await client
      .patch(`/api/v1/properties/${property.id}`)
      .loginAs(other)
      .json({
        title: 'Hijacked Property',
        description: 'Attempting to edit another landlord property.',
        type: property.type,
        price: 100000,
        currency: property.currency,
        address: property.address,
        street: property.street,
        stateId: property.stateId,
        cityId: property.cityId,
        categoryId: property.categoryId,
      })

    res.assertStatus(403)
  })

  test('E15 Edit rejected property', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const property = await createProperty({ user: landlord, status: 'rejected' })

    const res = await client
      .patch(`/api/v1/properties/${property.id}`)
      .loginAs(landlord)
      .json({
        title: 'Fixed After Rejection',
        description: property.description,
        type: property.type,
        price: Number(property.price),
        currency: property.currency,
        address: property.address,
        street: property.street,
        stateId: property.stateId,
        cityId: property.cityId,
        categoryId: property.categoryId,
      })

    res.assertStatus(200)
    await property.refresh()
    assert.equal(property.status, 'draft')
  })

  test('E16 Edit published property', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const property = await createProperty({ user: landlord, status: 'published' })

    const res = await client
      .patch(`/api/v1/properties/${property.id}`)
      .loginAs(landlord)
      .json({
        title: 'Sneaky Edit After Publish',
        description: property.description,
        type: property.type,
        price: Number(property.price),
        currency: property.currency,
        address: property.address,
        street: property.street,
        stateId: property.stateId,
        cityId: property.cityId,
        categoryId: property.categoryId,
      })

    res.assertStatus(200)
    await property.refresh()
    assert.notEqual(property.status, 'published')
  })

  test('E17 Edit sold property', async ({ client }) => {
    const landlord = await createUser('landlord')
    const property = await createProperty({
      user: landlord,
      status: 'published',
      availability: 'sold',
    })

    const res = await client
      .patch(`/api/v1/properties/${property.id}`)
      .loginAs(landlord)
      .json({
        title: 'Attempt Edit Sold',
        description: property.description,
        type: property.type,
        price: 1000000,
        currency: property.currency,
        address: property.address,
        street: property.street,
        stateId: property.stateId,
        cityId: property.cityId,
        categoryId: property.categoryId,
      })

    res.assertStatus(403)
  })

  test('E18 Delete available property', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const property = await createProperty({ user: landlord })
    const deletedKeys: string[] = []
    const originalDelete = aws.deleteFile
    aws.deleteFile = async (key: string) => {
      deletedKeys.push(key)
    }

    try {
      const res = await client.delete(`/api/v1/properties/${property.id}`).loginAs(landlord)
      res.assertStatus(200)
      assert.isNull(await Property.find(property.id))
      assert.equal(deletedKeys.length, 2)
    } finally {
      aws.deleteFile = originalDelete
    }
  })

  test('E19 Delete sold property', async ({ client }) => {
    const landlord = await createUser('landlord')
    const property = await createProperty({ user: landlord, availability: 'sold' })

    const res = await client.delete(`/api/v1/properties/${property.id}`).loginAs(landlord)
    res.assertStatus(400)
  })

  test('E20 Delete with cancelled purchase history', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const buyer = await createUser('buyer')
    const property = await createProperty({ user: landlord, availability: 'available' })

    await PropertyPurchase.create({
      userId: buyer.id,
      propertyId: property.id,
      purchaseAmount: 1000000,
      currency: 'NGN',
      purchaseStatus: 'CANCELLED',
      transactionReference: 'CANCELLED-REF-1',
      buyerName: buyer.fullName,
      buyerEmail: buyer.email,
      buyerPhone: buyer.phoneNumber,
    })

    const res = await client.delete(`/api/v1/properties/${property.id}`).loginAs(landlord)
    res.assertStatus(200)
    assert.isNull(await Property.find(property.id))
  })

  test('E21 Publish property', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const property = await createProperty({ status: 'draft' })

    const res = await client
      .patch(`/api/v1/properties/status/admin/${property.id}`)
      .loginAs(admin)
      .json({ status: 'published' })

    res.assertStatus(200)
    await property.refresh()
    assert.equal(property.status, 'published')
  })

  test('E22 Reject property', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const property = await createProperty({ status: 'draft' })

    const res = await client
      .patch(`/api/v1/properties/status/admin/${property.id}`)
      .loginAs(admin)
      .json({ status: 'rejected', reason: 'Short' })

    res.assertStatus(200)
    await property.refresh()
    assert.equal(property.status, 'rejected')
    assert.equal(JSON.parse(property.meta || '{}').rejectedReason, 'Short')
  })

  test('E25 Malformed categories param', async ({ client }) => {
    await createProperty({ status: 'published' })

    const res = await client.get('/api/v1/properties').qs({ categories: 'INVALID_JSON' })
    res.assertStatus(200)
  })

  test('E26 Ranking order', async ({ client, assert }) => {
    const bronzeOwner = await createUser('landlord')
    const bronzePlan = await Plan.query().where('name', 'BRONZE').firstOrFail()
    const sub = await Subscription.create({
      userId: bronzeOwner.id,
      planId: bronzePlan.id,
      startDate: DateTime.now().toISO(),
      endDate: DateTime.now().plus({ months: 1 }).toISO(),
      totalPrice: bronzePlan.price,
    })
    bronzeOwner.subscriptionId = sub.id
    bronzeOwner.subscriptionStatus = 'active'
    bronzeOwner.subscriptionEndDate = DateTime.now().plus({ months: 1 }).toISO()
    await bronzeOwner.save()

    const bronzeProp = await createProperty({ user: bronzeOwner, title: 'Oldest Bronze Featured' })
    await db
      .from('properties')
      .where('id', bronzeProp.id)
      .update({ created_at: DateTime.now().minus({ days: 30 }).toSQL() })

    const freeOwner = await createUser('developer')
    for (let i = 1; i <= 12; i++) {
      await createProperty({ user: freeOwner, title: `Newer Free ${i}` })
    }

    const page1Res = await client.get('/api/v1/properties').qs({ page: 1, limit: 10 })
    page1Res.assertStatus(200)
    const ids = page1Res.body().data.data.map((p: any) => p.id)
    assert.include(ids, bronzeProp.id)
  })

  test('E28 View counter', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    const property = await createProperty({ status: 'published' })

    for (let i = 0; i < 3; i++) {
      const res = await client.get(`/api/v1/properties/${property.id}`).loginAs(buyer)
      res.assertStatus(200)
    }

    const row = await db.from('properties').where('id', property.id).first()
    assert.equal(Number(row.views), 3)
    assert.equal(String(row.views), '3')
  })

  test('E29 Draft listing leak', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    const draftProp = await createProperty({ status: 'draft', title: 'Secret Draft Property' })

    const guestRes = await client.get('/api/v1/properties').qs({ status: 'draft' })
    guestRes.assertStatus(200)
    assert.isFalse(guestRes.body().data.data.some((p: any) => p.id === draftProp.id))

    const buyerRes = await client.get('/api/v1/properties').loginAs(buyer).qs({ status: 'draft' })
    buyerRes.assertStatus(200)
    assert.isFalse(buyerRes.body().data.data.some((p: any) => p.id === draftProp.id))
  })

  test('E30 Seller PII on detail', async ({ client, assert }) => {
    const landlord = await createUser('landlord', {
      nin: '12345678901',
      bvn: '10987654321',
      bankAccountNumber: '0123456789',
      homeAddress: 'Private Landlord Address',
    })
    const property = await createProperty({ user: landlord, status: 'published' })

    const res = await client.get(`/api/v1/properties/${property.id}`)
    res.assertStatus(200)
    const seller = res.body().data.user
    assert.isUndefined(seller.nin)
    assert.isUndefined(seller.bvn)
    assert.isUndefined(seller.bankAccountNumber)
    assert.isUndefined(seller.phoneNumber)
    assert.isUndefined(seller.homeAddress)
  })
})
