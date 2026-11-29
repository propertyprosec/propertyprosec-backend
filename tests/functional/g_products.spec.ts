import { test } from '@japa/runner'
import mail from '@adonisjs/mail/services/main'
import Product from '#models/product'
import Subcategory from '#models/subcategory'
import { CATEGORY_IDS } from '#database/seeders/Acategory_seeder'
import {
  SAMPLE_JPEG_BUFFER,
  createPaidOrder,
  createProduct,
  createUser,
  getNigeriaLocationIds,
  resetDatabase,
} from '#tests/helpers'

test.group('Module G - Products Marketplace', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('G1 Create physical product', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const { stateId, cityId } = await getNigeriaLocationIds()
    const subcat = await Subcategory.query().where('categoryId', CATEGORY_IDS.ELECTRONICS).first()

    const res = await client
      .post('/api/v1/products')
      .loginAs(landlord)
      .field('title', 'Samsung Smart TV 55"')
      .field('description', 'Brand new 4K UHD smart television with warranty.')
      .field('price', '50000')
      .field('currency', 'NGN')
      .field('condition', 'new')
      .field('quantity', '5')
      .field('brand', 'Samsung')
      .field('model', 'QN55')
      .field('meta', JSON.stringify({ minOrderQuantity: 2, warranty: '1 year' }))
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.ELECTRONICS)
      .field('subcategoryId', subcat!.id)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'tv1.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'tv2.jpg', contentType: 'image/jpeg' })

    res.assertStatus(201)
    assert.equal(res.body().data.status, 'pending')

    const myRes = await client.get('/api/v1/products/me').loginAs(landlord)
    myRes.assertStatus(200)
    assert.isTrue(myRes.body().data.data.some((p: any) => p.id === res.body().data.id))
  })

  test('G2 Create service listing', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const { stateId, cityId } = await getNigeriaLocationIds()

    const res = await client
      .post('/api/v1/products')
      .loginAs(landlord)
      .field('title', 'Interior Architecture Consultation')
      .field('description', 'Professional interior space planning and design consultation.')
      .field('price', '75000')
      .field('currency', 'NGN')
      .field('condition', 'not_applicable')
      .field('meta', JSON.stringify({ unit: 'service' }))
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.SERVICES)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'svc1.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'svc2.jpg', contentType: 'image/jpeg' })

    res.assertStatus(201)
    const meta = JSON.parse(res.body().data.meta || '{}')
    assert.equal(meta.unit, 'service')
  })

  test('G3 Admin creates product', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const { stateId, cityId } = await getNigeriaLocationIds()

    const res = await client
      .post('/api/v1/products')
      .loginAs(admin)
      .field('title', 'Admin Listed Generator')
      .field('description', 'Heavy duty inverter generator listed by administrator.')
      .field('price', '120000')
      .field('currency', 'NGN')
      .field('condition', 'new')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.ELECTRONICS)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'g1.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'g2.jpg', contentType: 'image/jpeg' })

    res.assertStatus(201)
    assert.equal(res.body().data.status, 'published')
  })

  test('G4 Role gating', async ({ client }) => {
    const buyer = await createUser('buyer')
    const { stateId, cityId } = await getNigeriaLocationIds()

    const res = await client
      .post('/api/v1/products')
      .loginAs(buyer)
      .field('title', 'Buyer Unauthorized Product')
      .field('description', 'Buyers must not be allowed to create marketplace products.')
      .field('price', '25000')
      .field('currency', 'NGN')
      .field('condition', 'new')
      .field('stateId', stateId)
      .field('cityId', cityId)
      .field('categoryId', CATEGORY_IDS.ELECTRONICS)
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'p1.jpg', contentType: 'image/jpeg' })
      .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'p2.jpg', contentType: 'image/jpeg' })

    res.assertStatus(403)
  })

  test('G5 Clear optional fields', async ({ client, assert }) => {
    const seller = await createUser('landlord')
    const product = await createProduct({
      user: seller,
      brand: 'Apple',
      model: 'MacBook Pro',
      specifications: '16GB RAM',
    })

    const res = await client.patch(`/api/v1/products/${product.id}`).loginAs(seller).json({
      brand: '',
      model: '',
      specifications: '',
    })

    res.assertStatus(200)
    await product.refresh()
    assert.isTrue(!product.brand)
    assert.isTrue(!product.model)
    assert.isTrue(!product.specifications)
  })

  test('G6 Availability toggle', async ({ client, assert }) => {
    const seller = await createUser('landlord')
    const product = await createProduct({ user: seller, availability: 'available' })

    const soldRes = await client
      .patch(`/api/v1/products/${product.id}`)
      .loginAs(seller)
      .json({ availability: 'sold' })
    soldRes.assertStatus(200)
    await product.refresh()
    assert.equal(product.availability, 'sold')

    const availRes = await client
      .patch(`/api/v1/products/${product.id}`)
      .loginAs(seller)
      .json({ availability: 'available' })
    availRes.assertStatus(200)
    await product.refresh()
    assert.equal(product.availability, 'available')
  })

  test('G7 Self publish exploit', async ({ client, assert }) => {
    const seller = await createUser('landlord')
    const product = await createProduct({ user: seller, status: 'pending' })

    const res = await client
      .patch(`/api/v1/products/${product.id}`)
      .loginAs(seller)
      .json({ status: 'published' })

    assert.oneOf(res.status(), [400, 403])
    await product.refresh()
    assert.equal(product.status, 'pending')
  })

  test('G8 Delete sold or escrowed product', async ({ client, assert }) => {
    const vendor = await createUser('landlord')
    const buyer = await createUser('buyer')
    const product = await createProduct({ user: vendor, price: 40000, quantity: 3 })

    await createPaidOrder({
      client,
      buyer,
      vendor,
      itemType: 'product',
      product,
      quantity: 1,
    })

    const res = await client.delete(`/api/v1/products/${product.id}`).loginAs(vendor)
    assert.oneOf(res.status(), [400, 403])
    assert.isNotNull(await Product.find(product.id))
  })

  test('G9 Publish and reject product', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const seller = await createUser('landlord')
    const p1 = await createProduct({ user: seller, status: 'pending' })
    const p2 = await createProduct({ user: seller, status: 'pending' })

    let mailCount = 0
    const originalSend = mail.send.bind(mail)
    ;(mail as any).send = async () => {
      mailCount += 1
    }

    try {
      const pubRes = await client
        .patch(`/api/v1/products/status/admin/${p1.id}`)
        .loginAs(admin)
        .json({ status: 'published' })
      pubRes.assertStatus(200)
      await p1.refresh()
      assert.equal(p1.status, 'published')

      const rejRes = await client
        .patch(`/api/v1/products/status/admin/${p2.id}`)
        .loginAs(admin)
        .json({ status: 'rejected', reason: 'Unclear product images' })
      rejRes.assertStatus(200)
      await p2.refresh()
      assert.equal(p2.status, 'rejected')
      assert.equal(mailCount, 2)
    } finally {
      ;(mail as any).send = originalSend
    }
  })

  test('G11 Seller contact before escrow', async ({ client, assert }) => {
    const seller = await createUser('landlord', { phoneNumber: '08091112222' })
    const buyer = await createUser('buyer')
    const product = await createProduct({ user: seller, status: 'published' })

    const res = await client.get(`/api/v1/products/${product.id}`).loginAs(buyer)
    res.assertStatus(200)
    assert.isUndefined(res.body().data.user.phoneNumber)
  })
})
