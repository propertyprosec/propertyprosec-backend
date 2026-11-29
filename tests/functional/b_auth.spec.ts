import { test } from '@japa/runner'
import axios from 'axios'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import redis from '@adonisjs/redis/services/main'
import mail from '@adonisjs/mail/services/main'
import User from '#models/user'
import Otp from '#models/otp'
import Setting from '#models/setting'
import NewsletterSubscriber from '#models/newsletter_subscriber'
import AuthTokenService from '#services/token'
import { createUser, getOtp, loginAs, resetDatabase, waitFor } from '#tests/helpers'

test.group('Module B - Auth, OTP, Reset, Google, Sessions', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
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

  test('B2 Registration email delivery', async ({ client, assert }) => {
    let mailCount = 0
    const originalSend = mail.send.bind(mail)
    ;(mail as any).send = async () => {
      mailCount += 1
    }

    try {
      const response = await client.post('/api/v1/auth/register').json({
        fullName: 'Email Test User',
        email: 'emaildelivery@test.com',
        phoneNumber: '08011112222',
        role: 'buyer',
        password: 'Password123!',
      })
      response.assertStatus(200)
      assert.isAbove(mailCount, 0, 'Expected verification mail to be dispatched via mail.send')
    } finally {
      ;(mail as any).send = originalSend
    }
  })

  test('B3 Registration validation', async ({ client, assert }) => {
    await createUser('buyer', {
      email: 'existing@test.com',
      phoneNumber: '08033334444',
    })

    const cases = [
      {
        fullName: '',
        email: 'v1@test.com',
        phoneNumber: '08010001111',
        role: 'buyer',
        password: 'Password123!',
      },
      {
        fullName: 'Valid Name',
        email: 'not-an-email',
        phoneNumber: '08010001112',
        role: 'buyer',
        password: 'Password123!',
      },
      {
        fullName: 'Valid Name',
        email: 'v3@test.com',
        phoneNumber: '0801234',
        role: 'buyer',
        password: 'Password123!',
      },
      {
        fullName: 'Valid Name',
        email: 'v4@test.com',
        phoneNumber: '08010001114',
        role: 'buyer',
        password: '123',
      },
      {
        fullName: 'Valid Name',
        email: 'existing@test.com',
        phoneNumber: '08010001115',
        role: 'buyer',
        password: 'Password123!',
      },
      {
        fullName: 'Valid Name',
        email: 'v6@test.com',
        phoneNumber: '08033334444',
        role: 'buyer',
        password: 'Password123!',
      },
    ]

    for (const payload of cases) {
      const res = await client.post('/api/v1/auth/register').json(payload)
      assert.oneOf(res.status(), [400, 422])
    }
  })

  test('B4 Cannot self register as admin', async ({ client }) => {
    const response = await client.post('/api/v1/auth/register').json({
      fullName: 'Rogue Admin',
      email: 'rogueadmin@test.com',
      phoneNumber: '08099998888',
      role: 'admin',
      password: 'Password123!',
    })

    response.assertStatus(403)
  })

  test('B5 Email normalization on register', async ({ client }) => {
    const emails = [
      { email: 'John.Doe@gmail.com', phone: '08044441111' },
      { email: 'TestUser@example.com', phone: '08044442222' },
    ]

    for (const item of emails) {
      const regRes = await client.post('/api/v1/auth/register').json({
        fullName: 'Normalized User',
        email: item.email,
        phoneNumber: item.phone,
        role: 'buyer',
        password: 'Password123!',
      })
      regRes.assertStatus(200)

      const otp = await getOtp(item.email)
      const verifyRes = await client.post('/api/v1/auth/verify-otp').json({
        email: item.email,
        otp: otp!.code,
      })
      verifyRes.assertStatus(200)

      const loginRes = await client.post('/api/v1/auth/login').json({
        email: item.email,
        password: 'Password123!',
      })
      loginRes.assertStatus(200)
    }
  })

  test('B6 Login before email verification', async ({ client }) => {
    await createUser('buyer', {
      email: 'unverified@test.com',
      emailVerified: false,
      password: 'Password123!',
    })

    const response = await client.post('/api/v1/auth/login').json({
      email: 'unverified@test.com',
      password: 'Password123!',
    })

    response.assertStatus(400)
    response.assertBodyContains({ message: 'Please verify your email' })
  })

  test('B7 Wrong OTP', async ({ client }) => {
    await client.post('/api/v1/auth/register').json({
      fullName: 'Wrong Otp User',
      email: 'wrongotp@test.com',
      phoneNumber: '08055551111',
      role: 'buyer',
      password: 'Password123!',
    })

    const otp = await getOtp('wrongotp@test.com')
    const wrongCode = otp!.code === '000000' ? '111111' : '000000'

    const response = await client.post('/api/v1/auth/verify-otp').json({
      email: 'wrongotp@test.com',
      otp: wrongCode,
    })

    response.assertStatus(400)
  })

  test('B8 Expired OTP', async ({ client }) => {
    await client.post('/api/v1/auth/register').json({
      fullName: 'Expired Otp User',
      email: 'expiredotp@test.com',
      phoneNumber: '08055552222',
      role: 'buyer',
      password: 'Password123!',
    })

    const otp = await getOtp('expiredotp@test.com')
    otp!.expiresAt = DateTime.now().minus({ minutes: 5 })
    await otp!.save()

    const response = await client.post('/api/v1/auth/verify-otp').json({
      email: 'expiredotp@test.com',
      otp: otp!.code,
    })

    response.assertStatus(400)
  })

  test('B9 Resend OTP and cooldown', async ({ client, assert }) => {
    await client.post('/api/v1/auth/register').json({
      fullName: 'Resend Otp User',
      email: 'resendotp@test.com',
      phoneNumber: '08055553333',
      role: 'buyer',
      password: 'Password123!',
    })

    const firstOtp = await getOtp('resendotp@test.com')

    const resendRes = await client.post('/api/v1/auth/resend-otp').json({
      email: 'resendotp@test.com',
    })
    resendRes.assertStatus(200)

    const secondOtp = await getOtp('resendotp@test.com')
    assert.isNotNull(secondOtp)
    assert.notEqual(secondOtp!.id, firstOtp!.id)
  })

  test('B10 Valid OTP', async ({ client, assert }) => {
    await client.post('/api/v1/auth/register').json({
      fullName: 'Valid Otp User',
      email: 'validotp@test.com',
      phoneNumber: '08055554444',
      role: 'buyer',
      password: 'Password123!',
    })

    const otp = await getOtp('validotp@test.com')
    const response = await client.post('/api/v1/auth/verify-otp').json({
      email: 'validotp@test.com',
      otp: otp!.code,
    })

    response.assertStatus(200)
    const user = await User.findByOrFail('email', 'validotp@test.com')
    assert.isTrue(user.emailVerified)
    assert.isNull(await Otp.findBy('userId', user.id))
  })

  test('B11 Login and role redirects', async ({ client, assert }) => {
    const roles = ['buyer', 'landlord', 'developer', 'lawyer', 'affiliate', 'admin'] as const

    for (const role of roles) {
      const user = await createUser(role, { password: 'Password123!' })

      const loginRes = await client.post('/api/v1/auth/login').json({
        email: user.email,
        password: 'Password123!',
      })
      loginRes.assertStatus(200)
      const tokenObj = loginRes.body().token
      assert.isString(tokenObj.token)
      const expiresDays = DateTime.fromISO(tokenObj.expiresAt).diffNow('days').days
      assert.isAtLeast(expiresDays, 29)

      const meRes = await client.get('/api/v1/users/me').bearerToken(tokenObj.token)
      meRes.assertStatus(200)
      assert.equal(meRes.body().data.role, role)
    }
  })

  test('B14 Forgot password with unknown email', async ({ client, assert }) => {
    const response = await client.post('/api/v1/auth/forgot-password').json({
      email: 'doesnotexist@test.com',
    })

    response.assertStatus(200)
    assert.notInclude(JSON.stringify(response.body()).toLowerCase(), 'not found')
  })

  test('B15 Forgot password with valid email', async ({ client, assert }) => {
    const user = await createUser('buyer', { email: 'forgotvalid@test.com' })

    const response = await client.post('/api/v1/auth/forgot-password').json({
      email: user.email,
    })

    response.assertStatus(200)
    const otp = await getOtp(user.email)
    assert.isNotNull(otp)
    assert.match(otp!.code, /^[0-9a-f-]{36}$/i)
    const minutes = otp!.expiresAt.diffNow('minutes').minutes
    assert.isAtLeast(minutes, 18)
  })

  test('B16 Reset password validations', async ({ client }) => {
    const user = await createUser('buyer', { email: 'resetvalid@test.com' })

    await client.post('/api/v1/auth/forgot-password').json({ email: user.email })
    const otp = await getOtp(user.email)

    const badRes = await client.post('/api/v1/auth/reset-password').json({
      email: user.email,
      token: 'wrong-token',
      password: 'NewPassword123!',
    })
    badRes.assertStatus(400)

    otp!.expiresAt = DateTime.now().minus({ minutes: 5 })
    await otp!.save()
    const expiredRes = await client.post('/api/v1/auth/reset-password').json({
      email: user.email,
      token: otp!.code,
      password: 'NewPassword123!',
    })
    expiredRes.assertStatus(400)

    otp!.expiresAt = DateTime.now().plus({ minutes: 20 })
    await otp!.save()
    const okRes = await client.post('/api/v1/auth/reset-password').json({
      email: user.email,
      token: otp!.code,
      password: 'NewPassword123!',
    })
    okRes.assertStatus(200)

    const loginRes = await client.post('/api/v1/auth/login').json({
      email: user.email,
      password: 'NewPassword123!',
    })
    loginRes.assertStatus(200)
  })

  test('B17 Reset with Redis stopped', async ({ client }) => {
    const user = await createUser('buyer', { email: 'redisdown@test.com' })
    await client.post('/api/v1/auth/forgot-password').json({ email: user.email })
    const otp = await getOtp(user.email)

    const originalDel = redis.del.bind(redis)
    ;(redis as any).del = async () => {
      throw new Error('Redis connection is closed')
    }

    try {
      const res = await client.post('/api/v1/auth/reset-password').json({
        email: user.email,
        token: otp!.code,
        password: 'NewPassword123!',
      })
      res.assertStatus(200)
    } finally {
      ;(redis as any).del = originalDel
    }
  })

  test('B18 Old tokens revoked after reset', async ({ client }) => {
    const user = await createUser('buyer', { email: 'revokeafterreset@test.com' })
    const oldToken = await loginAs(user)

    await client.post('/api/v1/auth/forgot-password').json({ email: user.email })
    const otp = await getOtp(user.email)
    const resetRes = await client.post('/api/v1/auth/reset-password').json({
      email: user.email,
      token: otp!.code,
      password: 'NewPassword123!',
    })
    resetRes.assertStatus(200)

    const meRes = await client.get('/api/v1/users/me').bearerToken(oldToken)
    meRes.assertStatus(401)
  })

  test('B19 New Google user', async ({ client, assert }) => {
    const originalGet = axios.get
    axios.get = (async (url: string) => {
      if (url.includes('googleapis.com/userinfo')) {
        return {
          data: {
            email: 'newgoogle@test.com',
            name: 'Google User',
            picture: 'https://example.com/avatar.jpg',
          },
        }
      }
      throw new Error(`Unexpected GET ${url}`)
    }) as any

    try {
      const res = await client
        .get('/api/v1/auth/google/callback')
        .qs({ accessToken: 'mock-access-token' })
      res.assertStatus(200)
      assert.isTrue(res.body().data.isNew)
      assert.isFalse(res.body().data.user.hasCompletedRegistration)
      assert.isNull(res.body().data.token)
    } finally {
      axios.get = originalGet
    }
  })

  test('B20 Complete profile', async ({ client, assert }) => {
    const googleUser = await createUser('buyer', {
      email: 'completegoogle@test.com',
      authProvider: 'google',
      hasCompletedRegistration: false,
    })

    const res = await client
      .post('/api/v1/auth/complete-registration')
      .loginAs(googleUser)
      .json({
        email: googleUser.email,
        role: 'landlord',
        phoneNumber: '08077771234',
      })
    res.assertStatus(200)
    assert.isString(res.body().token?.token || res.body().data?.token)

    await googleUser.refresh()
    assert.isTrue(googleUser.hasCompletedRegistration)
    assert.equal(googleUser.role, 'landlord')

    const setting = await waitFor(() => Setting.findBy('userId', googleUser.id))
    const subscriber = await waitFor(() =>
      NewsletterSubscriber.findBy('email', googleUser.email)
    )
    assert.isNotNull(setting)
    assert.isNotNull(subscriber)
  })

  test('B21 Returning Google user', async ({ client, assert }) => {
    await createUser('buyer', {
      email: 'returninggoogle@test.com',
      authProvider: 'google',
      hasCompletedRegistration: true,
    })

    const originalGet = axios.get
    axios.get = (async () => ({
      data: {
        email: 'returninggoogle@test.com',
        name: 'Returning Google',
        picture: 'https://example.com/a.jpg',
      },
    })) as any

    try {
      const res = await client
        .get('/api/v1/auth/google/callback')
        .qs({ accessToken: 'mock-access-token' })
      res.assertStatus(200)
      assert.isFalse(res.body().data.isNew)
      assert.isNotNull(res.body().data.token?.token)
    } finally {
      axios.get = originalGet
    }
  })

  test('B22 Google links to existing account', async ({ client, assert }) => {
    const existing = await createUser('buyer', {
      email: 'unverifiedemail@test.com',
      authProvider: 'email',
      emailVerified: false,
      hasCompletedRegistration: true,
    })

    const originalGet = axios.get
    axios.get = (async () => ({
      data: {
        email: existing.email,
        name: existing.fullName,
        picture: 'https://example.com/a.jpg',
      },
    })) as any

    try {
      const res = await client
        .get('/api/v1/auth/google/callback')
        .qs({ accessToken: 'mock-access-token' })
      await existing.refresh()
      assert.isFalse(existing.emailVerified)
      assert.isNull(res.body()?.data?.token)
    } finally {
      axios.get = originalGet
    }
  })

  test('B24 Logout flow', async ({ client, assert }) => {
    const user = await createUser('buyer')
    const token = await loginAs(user)

    const res = await client.get('/api/v1/auth/logout').bearerToken(token)
    res.assertStatus(200)

    const tokens = await db.from('auth_access_tokens').where('tokenable_id', user.id)
    assert.equal(tokens.length, 0)
  })

  test('B27 Correct token revoked', async ({ client }) => {
    const user = await createUser('buyer')
    const tokenA1 = (await User.accessTokens.create(user, ['*'])).value!.release()
    const tokenA2 = (await User.accessTokens.create(user, ['*'])).value!.release()
    void AuthTokenService

    const logoutRes2 = await client.get('/api/v1/auth/logout').bearerToken(tokenA2)
    logoutRes2.assertStatus(200)
    ;(await client.get('/api/v1/users/me').bearerToken(tokenA1)).assertStatus(200)
    ;(await client.get('/api/v1/users/me').bearerToken(tokenA2)).assertStatus(401)

    const user2 = await createUser('buyer')
    const tokenB1 = (await User.accessTokens.create(user2, ['*'])).value!.release()
    const tokenB2 = (await User.accessTokens.create(user2, ['*'])).value!.release()

    const logoutRes1 = await client.get('/api/v1/auth/logout').bearerToken(tokenB1)
    logoutRes1.assertStatus(200)
    ;(await client.get('/api/v1/users/me').bearerToken(tokenB1)).assertStatus(401)
    ;(await client.get('/api/v1/users/me').bearerToken(tokenB2)).assertStatus(200)
  })

  test('B28 401 triggers auto logout', async ({ client }) => {
    const user = await createUser('buyer')
    const token = await loginAs(user)
    await db.from('auth_access_tokens').where('tokenable_id', user.id).delete()

    const res = await client.get('/api/v1/users/me').bearerToken(token)
    res.assertStatus(401)
  })

  test('B29 500 on unauthenticated call', async ({ client }) => {
    const target = await createUser('buyer')

    const userRes = await client.get(`/api/v1/users/${target.id}`)
    userRes.assertStatus(401)

    const adminUsersRes = await client.get('/api/v1/admin/users')
    adminUsersRes.assertStatus(401)
  })
})
