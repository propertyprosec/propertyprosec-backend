import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import Plan from '#models/plan'
import Subscription from '#models/subscription'
import Property from '#models/property'
import Product from '#models/product'
import User from '#models/user'
import { CATEGORY_IDS } from '#database/seeders/Acategory_seeder'
import {
  SAMPLE_JPEG_BUFFER,
  createPaidOrder,
  createProduct,
  createProperty,
  createUser,
  getNigeriaLocationIds,
  resetDatabase,
} from '#tests/helpers'

test.group('Module M - Admin Portal', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('M5 Search, filter, paginate', async ({ client, assert }) => {
    const admin = await createUser('admin')
    await createUser('buyer', { email: 'matchuser@test.com', fullName: 'Match Buyer' })
    await createUser('landlord', { email: 'landlordother@test.com' })

    const res = await client
      .get('/api/v1/admin/users')
      .loginAs(admin)
      .qs({ role: 'buyer', search: 'Match', page: 1, per_page: 10 })

    res.assertStatus(200)
    assert.equal(res.body().data.users.length, 1)
    assert.equal(Number(res.body().data.totalUsers), 1)
  })

  test('M6 Sort API', async ({ client }) => {
    const admin = await createUser('admin')

    const res = await client
      .get('/api/v1/admin/users')
      .loginAs(admin)
      .qs({ sort_by: 'first_name', order: 'asc' })

    res.assertStatus(200)
  })

  test('M9 Admin edit user', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const user = await createUser('landlord', {
      businessName: 'Old Business Name',
      nextOfKinName: 'Old Kin',
    })

    const res = await client.patch(`/api/v1/users/admin/${user.id}`).loginAs(admin).json({
      fullName: 'Edited By Admin',
      nextOfKinName: 'Updated Next Of Kin',
      businessName: '',
    })

    res.assertStatus(200)
    await user.refresh()
    assert.equal(user.nextOfKinName, 'Updated Next Of Kin')
    assert.isTrue(!user.businessName)
  })

  test('M10 Buyer approve and reject', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer', { buyerApproved: false })
    const property = await createProperty({ price: 400000 })

    const unapprovedPurchase = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'property_purchase',
        amount: 430000,
        callbackUrl: 'http://localhost:3000/verify',
        metadata: { propertyId: property.id, propertyTitle: property.title, currency: 'NGN' },
      })
    assert.oneOf(unapprovedPurchase.status(), [400, 403])

    const approveRes = await client.post(`/api/v1/users/buyer/approve/${buyer.id}`).loginAs(admin)
    approveRes.assertStatus(200)
    await buyer.refresh()
    assert.isTrue(buyer.buyerApproved)

    const rejectRes = await client.post(`/api/v1/users/buyer/reject/${buyer.id}`).loginAs(admin)
    rejectRes.assertStatus(200)
    await buyer.refresh()
    assert.isFalse(buyer.buyerApproved)
  })

  test('M11 Delete user', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const freshUser = await createUser('buyer')

    const delAdmin = await client.delete(`/api/v1/users/${admin.id}`).loginAs(admin)
    delAdmin.assertStatus(400)

    const delFresh = await client.delete(`/api/v1/users/${freshUser.id}`).loginAs(admin)
    delFresh.assertStatus(200)
    assert.isNull(await User.find(freshUser.id))

    const buyerWithOrder = await createUser('buyer')
    await createPaidOrder({ client, buyer: buyerWithOrder, price: 400000 })
    const delWithHistory = await client.delete(`/api/v1/users/${buyerWithOrder.id}`).loginAs(admin)
    delWithHistory.assertStatus(200)
  })

  test('M12 User listings', async ({ client }) => {
    const admin = await createUser('admin')
    const landlord = await createUser('landlord')
    await createProperty({ user: landlord, status: 'draft' })

    const allRes = await client
      .get(`/api/v1/admin/users/${landlord.id}/properties`)
      .loginAs(admin)
      .qs({ status: 'all' })
    allRes.assertStatus(200)

    const unknownStatusRes = await client
      .get(`/api/v1/admin/users/${landlord.id}/properties`)
      .loginAs(admin)
      .qs({ status: 'foo' })
    unknownStatusRes.assertStatus(200)
  })

  test('M13 Create property for user', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const landlord = await createUser('landlord')
    const { stateId, cityId } = await getNigeriaLocationIds()

    const res = await client
      .post('/api/v1/admin/properties')
      .qs({ userId: landlord.id })
      .loginAs(admin)
      .field('title', 'Admin Created For Landlord')
      .field('description', 'Property created by admin on behalf of landlord.')
      .field('type', 'House')
      .field('price', '1000000')
      .field('currency', 'NGN')
      .field('address', '10 Admin Street')
      .field('street', 'Admin Street')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.SALE)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'p1.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'p2.jpg', contentType: 'image/jpeg' })

    res.assertStatus(201)
    const prop = await Property.findOrFail(res.body().data.id)
    assert.equal(prop.userId, landlord.id)
    assert.equal(prop.status, 'published')
  })

  test('M14 Affiliate listings', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const affiliate = await createUser('affiliate')
    const property = await createProperty({ price: 100000 })
    const product = await createProduct({ price: 50000 })

    await client
      .post('/api/v1/affiliates/add-to-shop')
      .loginAs(affiliate)
      .json({ propertyId: property.id })
    await client
      .post('/api/v1/affiliates/add-to-shop')
      .loginAs(affiliate)
      .json({ productId: product.id })

    const res = await client
      .get(`/api/v1/admin/affiliates/${affiliate.id}/properties`)
      .loginAs(admin)
    res.assertStatus(200)
    assert.isAbove(res.body().data.properties.length, 0)
    assert.isArray(res.body().data.products)
    assert.isAbove(res.body().data.products.length, 0)
  })

  test('M15 Buyer purchased properties', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const property = await createProperty({ price: 400000 })
    await createPaidOrder({ client, buyer, property })

    const res = await client
      .get(`/api/v1/admin/buyers/${buyer.id}/purchased-properties`)
      .loginAs(admin)

    res.assertStatus(200)
    const purchased = res.body().data.purchases[0]?.property
    assert.isDefined(purchased)
    assert.isDefined(purchased.defaultImageUrl)
    assert.isDefined(purchased.bedrooms)
    assert.isDefined(purchased.bathrooms)
    assert.isDefined(purchased.toilets)
  })

  test('M17 /admin/products', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const product = await createProduct({ status: 'pending' })

    const listRes = await client.get('/api/v1/admin/products').loginAs(admin)
    listRes.assertStatus(200)
    assert.isTrue(listRes.body().data.data.some((p: any) => p.id === product.id))

    const pubRes = await client
      .patch(`/api/v1/products/status/admin/${product.id}`)
      .loginAs(admin)
      .json({ status: 'published' })
    pubRes.assertStatus(200)

    const editRes = await client
      .patch(`/api/v1/products/${product.id}`)
      .loginAs(admin)
      .json({ title: 'Admin Updated Product' })
    editRes.assertStatus(200)

    const delRes = await client.delete(`/api/v1/products/${product.id}`).loginAs(admin)
    delRes.assertStatus(200)
    assert.isNull(await Product.find(product.id))
  })

  test('M18 /admin/subscriptions', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const u1 = await createUser('landlord')
    const u2 = await createUser('landlord')
    const gold = await Plan.query().where('name', 'GOLD').firstOrFail()

    await Subscription.create({
      userId: u1.id,
      planId: gold.id,
      startDate: DateTime.now().minus({ days: 5 }).toISO(),
      endDate: DateTime.now().plus({ days: 25 }).toISO(),
      totalPrice: gold.price,
    })
    await Subscription.create({
      userId: u2.id,
      planId: gold.id,
      startDate: DateTime.now().minus({ days: 40 }).toISO(),
      endDate: DateTime.now().minus({ days: 10 }).toISO(),
      totalPrice: gold.price,
    })

    const res = await client
      .get('/api/v1/subscriptions/subscribed-users')
      .loginAs(admin)
      .qs({ status: 'expired' })

    res.assertStatus(200)
    assert.equal(res.body().data.data.length, 1)
    assert.equal(res.body().data.data[0].userId, u2.id)
  })
})
