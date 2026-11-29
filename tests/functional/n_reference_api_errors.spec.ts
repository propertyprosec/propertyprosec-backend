import { test } from '@japa/runner'
import State from '#models/state'
import { createUser, resetDatabase } from '#tests/helpers'

test.group('Module N - Reference Data, API, Caching', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('N1 GET /countries', async ({ client, assert }) => {
    const res = await client.get('/api/v1/countries')
    res.assertStatus(200)
    assert.isArray(res.body().data)
    assert.isAbove(res.body().data.length, 0)
  })

  test('N2 GET /countries/161', async ({ client, assert }) => {
    const res = await client.get('/api/v1/countries/161')
    res.assertStatus(200)
    assert.equal(Number(res.body().data.id), 161)
    assert.isArray(res.body().data.states)
    assert.isAbove(res.body().data.states.length, 0)
    assert.isArray(res.body().data.states[0].cities)
  })

  test('N3 GET /states', async ({ client, assert }) => {
    const res = await client.get('/api/v1/states')
    res.assertStatus(200)
    assert.isArray(res.body().data)
    assert.isAbove(res.body().data.length, 0)
  })

  test('N4 GET /states/cities/:id', async ({ client, assert }) => {
    const state = await State.query().where('countryId', 161).orderBy('id', 'asc').firstOrFail()

    const res = await client.get(`/api/v1/states/cities/${state.id}`)
    res.assertStatus(200)
    const cities = res.body().data
    assert.isArray(cities)
    assert.isAbove(cities.length, 0)
    for (const city of cities) {
      assert.equal(Number(city.stateId), state.id)
    }
  })

  test('N5 Category filters', async ({ client, assert }) => {
    const propRes = await client.get('/api/v1/categories').qs({ type: 'property' })
    propRes.assertStatus(200)
    assert.equal(propRes.body().data.length, 3)

    const prodRes = await client.get('/api/v1/categories').qs({ type: 'product' })
    prodRes.assertStatus(200)
    assert.equal(prodRes.body().data.length, 16)
    assert.isArray(prodRes.body().data[0].subcategories)
  })

  test('N7 Validation error messages', async ({ client, assert }) => {
    const res = await client.post('/api/v1/auth/register').json({
      fullName: '',
      email: 'not-an-email',
      phoneNumber: '123',
      role: 'buyer',
      password: '123',
    })

    res.assertStatus(400)
    const msg = String(res.body().message || '').toLowerCase()
    assert.notEqual(msg, 'validation failure')
    assert.notInclude(msg, 'validation failure')
  })

  test('N8 Wrong status code for forbidden', async ({ client }) => {
    const buyer = await createUser('buyer')

    const res = await client.patch('/api/v1/loans/some-loan-id/approve').loginAs(buyer)
    res.assertStatus(403)
  })

  test('N10 Frontend to backend route mismatches', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')

    const routes: Array<[string, any]> = [
      ['/api/v1/subscribed-users', client.get('/api/v1/subscribed-users').loginAs(admin)],
      [`/api/v1/admin/impersonate/${buyer.id}`, client.post(`/api/v1/admin/impersonate/${buyer.id}`).loginAs(admin)],
      ['/api/v1/countries/161/states', client.get('/api/v1/countries/161/states')],
      ['/api/v1/transactions', client.post('/api/v1/transactions').loginAs(buyer).json({ reference: 'MOCK-REF' })],
    ]

    for (const [path, req] of routes) {
      const res = await req
      assert.notEqual(res.status(), 404, `Route returned 404: ${path}`)
    }
  })
})
