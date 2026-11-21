import { test } from '@japa/runner'
import User from '#models/user'
import Setting from '#models/setting'
import NewsletterSubscriber from '#models/newsletter_subscriber'
import { getOtp, resetDatabase } from '#tests/helpers'

async function waitFor<T>(fn: () => Promise<T | null>, timeoutMs = 2000): Promise<T | null> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const result = await fn()
    if (result) return result
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return fn()
}

test.group('Smoke - Setup Proof (A9, B1)', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('A9 GET / health route', async ({ client }) => {
    const response = await client.get('/')

    response.assertStatus(200)
    response.assertBody({ hello: 'world' })
  })

  test('B1 Register each role', async ({ client, assert }) => {
    const roles = ['buyer', 'landlord', 'developer', 'lawyer', 'affiliate', 'other'] as const

    for (const [index, role] of roles.entries()) {
      const email = `${role}1@test.com`
      const phoneNumber = `0801000000${index}`

      const response = await client.post('/api/v1/auth/register').json({
        fullName: `Test ${role}`,
        email,
        phoneNumber,
        role,
        password: 'Password123!',
      })

      response.assertStatus(200)
      response.assertBodyContains({
        success: true,
        message: 'Please verify your email',
      })

      const user = await User.findByOrFail('email', email)
      assert.equal(user.role, role)
      assert.isFalse(user.emailVerified)
      assert.isTrue(user.hasCompletedRegistration)

      const otp = await getOtp(email)
      assert.isNotNull(otp)
      assert.match(otp!.code, /^\d{6}$/)
      const minutesToExpiry = otp!.expiresAt.diffNow('minutes').minutes
      assert.isAtLeast(minutesToExpiry, 18)
      assert.isAtMost(minutesToExpiry, 21)

      const setting = await waitFor(() => Setting.findBy('userId', user.id))
      assert.isNotNull(setting)

      const subscriber = await waitFor(() => NewsletterSubscriber.findBy('email', email))
      assert.isNotNull(subscriber)
      assert.equal(subscriber!.status, 'subscribed')
      assert.equal(subscriber!.userId, user.id)
    }
  })
})
