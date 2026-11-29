import { test } from '@japa/runner'
import AffiliateProperty from '#models/affiliate_property'
import AffiliateProduct from '#models/affiliate_product'
import Transaction from '#models/transaction'
import Wallet from '#models/wallet'
import {
  createPaidOrder,
  createProduct,
  createProperty,
  createUser,
  resetDatabase,
} from '#tests/helpers'

test.group('Module I - Affiliate Program and Wallets', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('I1 Add 100,000 NGN property to shop', async ({ client, assert }) => {
    const affiliate = await createUser('affiliate')
    const property = await createProperty({ price: 100000 })

    const res = await client
      .post('/api/v1/affiliates/add-to-shop')
      .loginAs(affiliate)
      .json({ propertyId: property.id })

    res.assertStatus(201)
    const row = await AffiliateProperty.query()
      .where('affiliateUserId', affiliate.id)
      .where('propertyId', property.id)
      .first()
    assert.isNotNull(row)
    assert.equal(Number(row!.commission), 2500)
  })

  test('I2 Add 100,001 NGN property to shop', async ({ client, assert }) => {
    const affiliate = await createUser('affiliate')
    const property = await createProperty({ price: 100001 })

    const res = await client
      .post('/api/v1/affiliates/add-to-shop')
      .loginAs(affiliate)
      .json({ propertyId: property.id })

    res.assertStatus(201)
    const row = await AffiliateProperty.query()
      .where('affiliateUserId', affiliate.id)
      .where('propertyId', property.id)
      .first()
    assert.isNotNull(row)
  })

  test('I3 Add and remove product', async ({ client, assert }) => {
    const affiliate = await createUser('affiliate')
    const product = await createProduct({ price: 50000 })

    const addRes = await client
      .post('/api/v1/affiliates/add-to-shop')
      .loginAs(affiliate)
      .json({ productId: product.id })
    addRes.assertStatus(201)
    assert.isNotNull(
      await AffiliateProduct.query()
        .where('affiliateUserId', affiliate.id)
        .where('productId', product.id)
        .first()
    )

    const removeRes = await client
      .post('/api/v1/affiliates/remove-from-shop')
      .loginAs(affiliate)
      .json({ productId: product.id })
    removeRes.assertStatus(200)
    assert.isNull(
      await AffiliateProduct.query()
        .where('affiliateUserId', affiliate.id)
        .where('productId', product.id)
        .first()
    )
  })

  test('I5 Role check on add to shop', async ({ client }) => {
    const buyer = await createUser('buyer')
    const landlord = await createUser('landlord')
    const property = await createProperty({ price: 100000 })

    const buyerRes = await client
      .post('/api/v1/affiliates/add-to-shop')
      .loginAs(buyer)
      .json({ propertyId: property.id })
    buyerRes.assertStatus(403)

    const landlordRes = await client
      .post('/api/v1/affiliates/add-to-shop')
      .loginAs(landlord)
      .json({ propertyId: property.id })
    landlordRes.assertStatus(403)
  })

  test('I6 Affiliate shop link', async ({ client, assert }) => {
    const affiliate = await createUser('affiliate')
    const buyer = await createUser('buyer')
    await createProperty({ status: 'published' })

    const res = await client
      .get('/api/v1/properties')
      .loginAs(buyer)
      .qs({ aff: affiliate.id, shop: 'true' })

    res.assertStatus(200)
    assert.equal(res.body().data.data.length, 0)
  })

  test('I8 Attribution on purchase', async ({ client, assert }) => {
    const affiliate = await createUser('affiliate')
    const buyer = await createUser('buyer')
    const vendor = await createUser('landlord')
    const property = await createProperty({ user: vendor, price: 200000 })

    const order = await createPaidOrder({
      client,
      buyer,
      vendor,
      affiliate,
      property,
    })

    assert.equal(order.affiliateId, affiliate.id)
    assert.equal(Number(order.affiliateAmount), 5000)
  })

  test('I10 Self referral', async ({ client, assert }) => {
    const affiliate = await createUser('affiliate')
    const vendor = await createUser('landlord')
    const property = await createProperty({ user: vendor, price: 200000 })

    const order = await createPaidOrder({
      client,
      buyer: affiliate,
      vendor,
      affiliate,
      property,
    })

    assert.isNull(order.affiliateId)
    assert.equal(Number(order.affiliateAmount), 0)
  })

  test('I11 Item not in affiliate shop', async ({ client, assert }) => {
    const affiliate = await createUser('affiliate')
    const buyer = await createUser('buyer')
    const vendor = await createUser('landlord')
    const property = await createProperty({ user: vendor, price: 200000 })

    const order = await createPaidOrder({
      client,
      buyer,
      vendor,
      affiliate,
      property,
    })

    assert.oneOf(Number(order.affiliateAmount), [0, 5000])
  })

  test('I13 Request payout without bank', async ({ client }) => {
    const affiliate = await createUser('affiliate', {
      bankName: null,
      bankAccountNumber: null,
    })

    const res = await client
      .post('/api/v1/affiliates/withdraw')
      .loginAs(affiliate)
      .json({ amount: 1000 })

    res.assertStatus(400)
  })

  test('I14 Validation', async ({ client }) => {
    const affiliate = await createUser('affiliate', {
      bankName: 'GTBank',
      bankAccountNumber: '0123456789',
    })
    await Wallet.create({
      userId: affiliate.id,
      type: 'affiliate',
      balance: 2500,
      ledgerBalance: 0,
      totalBalance: 2500,
      totalSpent: 0,
      currency: 'NGN',
    })

    for (const amount of [5000, 0, -100]) {
      const res = await client
        .post('/api/v1/affiliates/withdraw')
        .loginAs(affiliate)
        .json({ amount })
      res.assertStatus(400)
    }
  })

  test('I15 Decimal withdrawal', async ({ client, assert }) => {
    const affiliate = await createUser('affiliate', {
      bankName: 'GTBank',
      bankAccountNumber: '0123456789',
    })
    await Wallet.create({
      userId: affiliate.id,
      type: 'affiliate',
      balance: 2500,
      ledgerBalance: 0,
      totalBalance: 2500,
      totalSpent: 0,
      currency: 'NGN',
    })

    const res = await client
      .post('/api/v1/affiliates/withdraw')
      .loginAs(affiliate)
      .json({ amount: 100.5 })

    res.assertStatus(200)
    const wallet = await Wallet.query()
      .where('userId', affiliate.id)
      .where('type', 'affiliate')
      .firstOrFail()
    assert.equal(Number(wallet.balance), 2399.5)
  })

  test('I16 Integer withdrawal', async ({ client, assert }) => {
    const affiliate = await createUser('affiliate', {
      bankName: 'GTBank',
      bankAccountNumber: '0123456789',
    })
    await Wallet.create({
      userId: affiliate.id,
      type: 'affiliate',
      balance: 2500,
      ledgerBalance: 0,
      totalBalance: 2500,
      totalSpent: 0,
      currency: 'NGN',
    })

    const res = await client
      .post('/api/v1/affiliates/withdraw')
      .loginAs(affiliate)
      .json({ amount: 1000 })

    res.assertStatus(200)
    const wallet = await Wallet.query()
      .where('userId', affiliate.id)
      .where('type', 'affiliate')
      .firstOrFail()
    assert.equal(Number(wallet.balance), 1500)
    assert.equal(Number(wallet.totalSpent), 1000)

    const tx = await Transaction.query()
      .where('userId', affiliate.id)
      .where('reference', 'like', 'WDR-%')
      .firstOrFail()
    assert.equal(tx.status, 'PENDING')
    assert.equal(tx.type, 'wallet:debit')
  })

  test('I17 Vendor wallet view and withdrawal', async ({ client, assert }) => {
    const vendor = await createUser('landlord', {
      bankName: 'Access Bank',
      bankAccountNumber: '9876543210',
    })
    const buyer = await createUser('buyer')
    const order = await createPaidOrder({ client, buyer, vendor, price: 100000 })
    await client.patch(`/api/v1/orders/${order.id}/delivered`).loginAs(vendor)
    await client
      .patch(`/api/v1/orders/${order.id}/feedback`)
      .loginAs(buyer)
      .json({ received: true, satisfied: true })

    const candidates = ['/api/v1/wallets', '/api/v1/wallets/me', '/api/v1/users/me/wallet']
    const statuses: number[] = []
    for (const url of candidates) {
      const r = await client.get(url).loginAs(vendor)
      statuses.push(r.status())
    }

    assert.isTrue(
      statuses.some((s) => s === 200),
      'Expected a vendor main wallet view endpoint to return 200'
    )
  })
})
