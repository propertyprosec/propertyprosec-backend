import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import Order from '#models/order'
import Payment from '#models/payment'
import PropertyPurchase from '#models/property_purchase'
import Transaction from '#models/transaction'
import Wallet from '#models/wallet'
import {
  createPaidOrder,
  createProduct,
  createProperty,
  createUser,
  resetDatabase,
} from '#tests/helpers'

test.group('Module H - Purchases, Paystack, Escrow', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('H1 Property escrow happy path (integer price)', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const property = await createProperty({ user: vendor, price: 1000000 })

    const order = await createPaidOrder({
      client,
      buyer,
      vendor,
      itemType: 'property',
      property,
    })

    assert.equal(order.status, 'IN_ESCROW')
    assert.equal(Number(order.price), 1000000)
    assert.equal(Number(order.vat), 75000)
    assert.equal(Number(order.total), 1075000)
    assert.equal(Number(order.platformFee), 100000)
    assert.equal(Number(order.vendorAmount), 900000)
    assert.isAtLeast(order.deliveryDeadline.diffNow('days').days, 6)

    const tx = await Transaction.findByOrFail('reference', order.paymentReference)
    assert.equal(tx.transactionType, 'PROPERTY_PURCHASE')
    assert.equal(tx.status, 'SUCCESS')

    const purchase = await PropertyPurchase.findByOrFail('transactionReference', order.paymentReference)
    assert.equal(purchase.purchaseStatus, 'PENDING')

    await property.refresh()
    assert.equal(property.availability, 'sold')
  })

  test('H2 Checkout contact edits honoured', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer', {
      fullName: 'Profile Name',
      email: 'profilebuyer@test.com',
      phoneNumber: '08011110000',
    })
    const property = await createProperty({ user: vendor, price: 400000 })

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'property_purchase',
        amount: 430000,
        callbackUrl: 'http://localhost:3000/verify?type=property_purchase',
        metadata: {
          propertyId: property.id,
          propertyTitle: property.title,
          currency: 'NGN',
          fullName: 'Edited Contact Name',
          email: 'editedcontact@test.com',
          phoneNumber: '08099990000',
        },
      })
    initRes.assertStatus(200)
    const reference = initRes.body().data.reference

    const verifyRes = await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyer)
      .json({ reference })
    verifyRes.assertStatus(200)

    const order = await Order.findByOrFail('paymentReference', reference)
    assert.equal(order.buyerName, 'Edited Contact Name')
    assert.equal(order.buyerEmail, 'editedcontact@test.com')
    assert.equal(order.buyerPhone, '08099990000')
  })

  test('H3 Payments table integrity', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    const prop1 = await createProperty({ price: 400000 })
    const prop2 = await createProperty({ price: 400000 })

    const init1 = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'property_purchase',
        amount: 430000,
        callbackUrl: 'http://localhost:3000/verify',
        metadata: { propertyId: prop1.id, propertyTitle: prop1.title, currency: 'NGN' },
      })
    const ref1 = init1.body().data.reference

    const init2 = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'property_purchase',
        amount: 430000,
        callbackUrl: 'http://localhost:3000/verify',
        metadata: { propertyId: prop2.id, propertyTitle: prop2.title, currency: 'NGN' },
      })
    const ref2 = init2.body().data.reference

    await client.post('/api/v1/transactions/verify').loginAs(buyer).json({ reference: ref1 })

    const p1 = await Payment.findByOrFail('reference', ref1)
    const p2 = await Payment.findByOrFail('reference', ref2)
    assert.equal(p1.status, 'SUCCESS')
    assert.equal(p2.status, 'PENDING')
  })

  test('H4 Quantity limits', async ({ client }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const product = await createProduct({
      user: vendor,
      quantity: 5,
      meta: JSON.stringify({ minOrderQuantity: 2 }),
    })

    const belowMoq = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'product_purchase',
        amount: 43000,
        callbackUrl: 'http://localhost:3000/verify',
        metadata: { productId: product.id, quantity: 1 },
      })
    belowMoq.assertStatus(400)

    const aboveStock = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'product_purchase',
        amount: 258000,
        callbackUrl: 'http://localhost:3000/verify',
        metadata: { productId: product.id, quantity: 6 },
      })
    aboveStock.assertStatus(400)
  })

  test('H6 Stock decrement', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const product = await createProduct({ user: vendor, price: 40000, quantity: 5 })

    const order1 = await createPaidOrder({
      client,
      buyer,
      vendor,
      itemType: 'product',
      product,
      quantity: 2,
      deliveryAddress: '7 Marina, Lagos',
    })
    await product.refresh()
    assert.equal(Number(product.quantity), 3)
    assert.equal(product.availability, 'available')
    assert.equal(order1.itemType, 'product')
    assert.equal(order1.deliveryAddress, '7 Marina, Lagos')

    await createPaidOrder({
      client,
      buyer,
      vendor,
      itemType: 'product',
      product,
      quantity: 3,
      deliveryAddress: '7 Marina, Lagos',
    })
    await product.refresh()
    assert.equal(Number(product.quantity), 0)
    assert.equal(product.availability, 'sold')
  })

  test('H7 Seller contact visible after payment', async ({ client, assert }) => {
    const vendor = await createUser('landlord', { phoneNumber: '08055559999' })
    const buyer = await createUser('buyer')
    const order = await createPaidOrder({ client, buyer, vendor, price: 400000 })

    const res = await client.get('/api/v1/orders').loginAs(buyer).qs({ role: 'buyer' })
    res.assertStatus(200)
    const fetched = res.body().data.data.find((o: any) => o.id === order.id)
    assert.equal(fetched.vendor.phoneNumber, '08055559999')
  })

  test('H8 Vendor order view', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const order = await createPaidOrder({
      client,
      buyer,
      vendor,
      itemType: 'product',
      deliveryAddress: '21 Banana Island, Ikoyi',
    })

    const res = await client.get('/api/v1/orders').loginAs(vendor).qs({ role: 'vendor' })
    res.assertStatus(200)
    const fetched = res.body().data.data.find((o: any) => o.id === order.id)
    assert.equal(fetched.buyerName, buyer.fullName)
    assert.equal(fetched.buyerEmail, buyer.email)
    assert.equal(fetched.buyerPhone, buyer.phoneNumber)
    assert.equal(fetched.deliveryAddress, '21 Banana Island, Ikoyi')
  })

  test('H11 Mark as delivered', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const order = await createPaidOrder({ client, buyer, vendor, price: 400000 })

    const res = await client.patch(`/api/v1/orders/${order.id}/delivered`).loginAs(vendor)
    res.assertStatus(200)

    await order.refresh()
    assert.equal(order.status, 'DELIVERED')
    assert.isNotNull(order.deliveredAt)
    assert.isAtLeast(order.autoReleaseAt!.diffNow('days').days, 2)
  })

  test('H12 Confirm and release (integer split)', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const affiliate = await createUser('affiliate')
    const order = await createPaidOrder({
      client,
      buyer,
      vendor,
      affiliate,
      price: 100000,
    })

    await client.patch(`/api/v1/orders/${order.id}/delivered`).loginAs(vendor)

    const fbRes = await client
      .patch(`/api/v1/orders/${order.id}/feedback`)
      .loginAs(buyer)
      .json({ received: true, satisfied: true })
    fbRes.assertStatus(200)

    await order.refresh()
    assert.equal(order.status, 'RELEASED')

    const vendorWallet = await Wallet.query()
      .where('userId', vendor.id)
      .where('type', 'main')
      .firstOrFail()
    assert.equal(Number(vendorWallet.balance), 90000)

    const affWallet = await Wallet.query()
      .where('userId', affiliate.id)
      .where('type', 'affiliate')
      .firstOrFail()
    assert.equal(Number(affWallet.balance), 2500)

    const purchase = await PropertyPurchase.findByOrFail('transactionReference', order.paymentReference)
    assert.equal(purchase.purchaseStatus, 'COMPLETED')
  })

  test('H13 Release with fractional kobo', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const affiliate = await createUser('affiliate')
    const order = await createPaidOrder({
      client,
      buyer,
      vendor,
      affiliate,
      price: 10005,
    })

    await client.patch(`/api/v1/orders/${order.id}/delivered`).loginAs(vendor)

    const fbRes = await client
      .patch(`/api/v1/orders/${order.id}/feedback`)
      .loginAs(buyer)
      .json({ received: true, satisfied: true })
    fbRes.assertStatus(200)

    await order.refresh()
    assert.equal(order.status, 'RELEASED')

    const vendorWallet = await Wallet.query()
      .where('userId', vendor.id)
      .where('type', 'main')
      .firstOrFail()
    assert.equal(Number(vendorWallet.balance), 9004.5)

    const affWallet = await Wallet.query()
      .where('userId', affiliate.id)
      .where('type', 'affiliate')
      .firstOrFail()
    assert.equal(Number(affWallet.balance), 250.13)
  })

  test('H15 Raise a dispute', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const order = await createPaidOrder({ client, buyer, vendor, price: 400000 })

    const shortRes = await client
      .patch(`/api/v1/orders/${order.id}/feedback`)
      .loginAs(buyer)
      .json({ received: false, complaint: 'Too short' })
    assert.oneOf(shortRes.status(), [400, 422])

    const validRes = await client
      .patch(`/api/v1/orders/${order.id}/feedback`)
      .loginAs(buyer)
      .json({
        received: false,
        complaint: 'Keys were never handed over and landlord is unreachable.',
      })
    validRes.assertStatus(200)

    await order.refresh()
    assert.equal(order.status, 'DISPUTED')
    assert.isNull(order.autoReleaseAt)
  })

  test('H16 Withhold', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const order = await createPaidOrder({ client, buyer, vendor, price: 400000 })

    await client
      .patch(`/api/v1/orders/${order.id}/feedback`)
      .loginAs(buyer)
      .json({ received: false, complaint: 'Dispute awaiting admin inspection and verification.' })

    const res = await client
      .patch(`/api/v1/orders/${order.id}/admin/withhold`)
      .loginAs(admin)
      .json({ note: 'Hold funds pending review' })

    res.assertStatus(200)
    await order.refresh()
    assert.equal(order.status, 'WITHHELD')
    assert.equal(order.resolutionNote, 'Hold funds pending review')
  })

  test('H17 Pay vendor', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const order = await createPaidOrder({ client, buyer, vendor, price: 100000 })

    const res = await client
      .patch(`/api/v1/orders/${order.id}/admin/pay`)
      .loginAs(admin)
      .json({ note: 'Resolved in favour of vendor' })

    res.assertStatus(200)
    await order.refresh()
    assert.equal(order.status, 'RELEASED')

    const wallet = await Wallet.query().where('userId', vendor.id).where('type', 'main').firstOrFail()
    assert.equal(Number(wallet.balance), 90000)
  })

  test('H18 Refund property order', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const property = await createProperty({ user: vendor, price: 400000 })
    const order = await createPaidOrder({ client, buyer, vendor, property })

    const res = await client
      .patch(`/api/v1/orders/${order.id}/admin/refund`)
      .loginAs(admin)
      .json({ note: 'Full buyer refund' })

    res.assertStatus(200)
    await order.refresh()
    assert.equal(order.status, 'REFUNDED')

    const purchase = await PropertyPurchase.findByOrFail('transactionReference', order.paymentReference)
    assert.equal(purchase.purchaseStatus, 'REFUNDED')

    await property.refresh()
    assert.equal(property.availability, 'available')
  })

  test('H19 Refund product order', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const product = await createProduct({ user: vendor, price: 40000, quantity: 2 })
    const order = await createPaidOrder({
      client,
      buyer,
      vendor,
      itemType: 'product',
      product,
      quantity: 2,
    })

    await product.refresh()
    assert.equal(Number(product.quantity), 0)
    assert.equal(product.availability, 'sold')

    const res = await client
      .patch(`/api/v1/orders/${order.id}/admin/refund`)
      .loginAs(admin)
      .json({ note: 'Order cancelled and refunded' })

    res.assertStatus(200)
    await order.refresh()
    assert.equal(order.status, 'REFUNDED')

    await product.refresh()
    assert.equal(Number(product.quantity), 2)
    assert.equal(product.availability, 'available')
  })

  test('H21 Auto release', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const order = await createPaidOrder({ client, buyer, vendor, price: 100000 })

    await client.patch(`/api/v1/orders/${order.id}/delivered`).loginAs(vendor)
    await order.refresh()
    order.autoReleaseAt = DateTime.now().minus({ hours: 2 })
    await order.save()

    const ace = await app.container.make('ace')
    const cmd = await ace.exec('escrow:process', [])
    assert.equal(cmd.exitCode || 0, 0)

    await order.refresh()
    assert.equal(order.status, 'RELEASED')
    const wallet = await Wallet.query().where('userId', vendor.id).where('type', 'main').firstOrFail()
    assert.equal(Number(wallet.balance), 90000)
  })

  test('H22 Auto refund', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const property = await createProperty({ user: vendor, price: 400000 })
    const order = await createPaidOrder({ client, buyer, vendor, property })

    order.deliveryDeadline = DateTime.now().minus({ hours: 2 })
    await order.save()

    const ace = await app.container.make('ace')
    await ace.exec('escrow:process', [])

    await order.refresh()
    assert.equal(order.status, 'REFUNDED')
    await property.refresh()
    assert.equal(property.availability, 'available')
  })

  test('H23 Deliver after deadline', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const order = await createPaidOrder({ client, buyer, vendor, price: 400000 })

    order.deliveryDeadline = DateTime.now().minus({ days: 1 })
    await order.save()

    const res = await client.patch(`/api/v1/orders/${order.id}/delivered`).loginAs(vendor)
    assert.oneOf(res.status(), [400, 403])
  })

  test('H24 Browser closed after Paystack', async ({ client, assert }) => {
    const candidates = [
      '/api/v1/payment/webhook',
      '/api/v1/payments/webhook',
      '/api/v1/transactions/webhook',
      '/api/v1/webhooks/paystack',
    ]

    const statuses: number[] = []
    for (const path of candidates) {
      const res = await client.post(path).json({ event: 'charge.success', data: {} })
      statuses.push(res.status())
    }

    assert.isTrue(
      statuses.some((s) => s !== 404),
      `Expected a Paystack webhook route, got 404 on all: ${candidates.join(', ')}`
    )
  })

  test('H25 Double buy race', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer1 = await createUser('buyer')
    const buyer2 = await createUser('buyer')
    const property = await createProperty({ user: vendor, price: 400000 })

    const init1 = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer1)
      .json({
        type: 'property_purchase',
        amount: 430000,
        callbackUrl: 'http://localhost:3000/verify',
        metadata: { propertyId: property.id, propertyTitle: property.title, currency: 'NGN' },
      })
    const init2 = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer2)
      .json({
        type: 'property_purchase',
        amount: 430000,
        callbackUrl: 'http://localhost:3000/verify',
        metadata: { propertyId: property.id, propertyTitle: property.title, currency: 'NGN' },
      })

    init1.assertStatus(200)
    init2.assertStatus(200)

    const v1 = await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyer1)
      .json({ reference: init1.body().data.reference })
    v1.assertStatus(200)

    const v2 = await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyer2)
      .json({ reference: init2.body().data.reference })
    assert.oneOf(v2.status(), [400, 409])

    const orders = await Order.query().where('itemId', property.id)
    assert.equal(orders.length, 1)
  })
})
