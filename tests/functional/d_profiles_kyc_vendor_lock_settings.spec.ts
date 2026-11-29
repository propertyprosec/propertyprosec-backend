import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import ProfileFile from '#models/profile_file'
import aws from '#services/aws'
import { CATEGORY_IDS } from '#database/seeders/Acategory_seeder'
import {
  SAMPLE_JPEG_BUFFER,
  SAMPLE_PDF_BUFFER,
  createUser,
  getNigeriaLocationIds,
  getOtp,
  resetDatabase,
} from '#tests/helpers'

test.group('Module D - Profiles, KYC, Vendor Lock, Settings', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('D2 GET /users/:id authorization', async ({ client, assert }) => {
    const buyer1 = await createUser('buyer')
    const buyer2 = await createUser('buyer')
    const admin = await createUser('admin')

    const forbiddenRes = await client.get(`/api/v1/users/${buyer2.id}`).loginAs(buyer1)
    forbiddenRes.assertStatus(403)

    const selfRes = await client.get(`/api/v1/users/${buyer1.id}`).loginAs(buyer1)
    selfRes.assertStatus(200)
    assert.property(selfRes.body().data, 'profileFiles')
    assert.property(selfRes.body().data, 'banks')

    const adminRes = await client.get(`/api/v1/users/${buyer2.id}`).loginAs(admin)
    adminRes.assertStatus(200)
    assert.equal(adminRes.body().data.id, buyer2.id)
  })

  test('D3 Location dropdowns', async ({ client, assert }) => {
    const res = await client.get('/api/v1/countries')
    res.assertStatus(200)
    const nigeria = res.body().data.find((c: any) => Number(c.id) === 161)
    assert.isDefined(nigeria)
    assert.isArray(nigeria.states)
    assert.isAbove(nigeria.states.length, 0)
  })

  test('D4 KYC uploads', async ({ client, assert }) => {
    const landlord = await createUser('landlord')

    const res = await client
      .patch('/api/v1/users/update-profile')
      .loginAs(landlord)
      .field('fullName', 'Landlord KYC')
      .file('passport[]', SAMPLE_JPEG_BUFFER, {
        filename: 'passport.jpg',
        contentType: 'image/jpeg',
      })
      .file('approvalAgreement[]', SAMPLE_PDF_BUFFER, {
        filename: 'agreement.pdf',
        contentType: 'application/pdf',
      })
      .file('identificationCard[]', SAMPLE_JPEG_BUFFER, {
        filename: 'id.jpg',
        contentType: 'image/jpeg',
      })
      .file('powerOfAttorney[]', SAMPLE_PDF_BUFFER, {
        filename: 'poa.pdf',
        contentType: 'application/pdf',
      })

    res.assertStatus(200)
    const files = await ProfileFile.query().where('userId', landlord.id)
    const categories = files.map((f) => f.fileCategory)
    assert.include(categories, 'passport')
    assert.include(categories, 'approval_agreement')
    assert.include(categories, 'id_card')
    assert.include(categories, 'power_of_attorney')
  })

  test('D5 Delete uploaded file', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    const file = await ProfileFile.create({
      userId: landlord.id,
      fileName: 'pro_sec_profile_to_delete.jpg',
      fileUrl: 'https://test-r2.local/pro_sec_profile_to_delete.jpg',
      fileType: 'image',
      fileCategory: 'id_card',
    })

    const deletedR2Keys: string[] = []
    const originalDelete = aws.deleteFile
    aws.deleteFile = async (key: string) => {
      deletedR2Keys.push(key)
    }

    try {
      const res = await client.delete(`/api/v1/users/delete-file/${file.id}`).loginAs(landlord)
      res.assertStatus(200)
      assert.isNull(await ProfileFile.find(file.id))
      assert.include(deletedR2Keys, 'pro_sec_profile_to_delete.jpg')
    } finally {
      aws.deleteFile = originalDelete
    }
  })

  test('D10 Update full name', async ({ client, assert }) => {
    const admin = await createUser('admin')

    const res = await client
      .patch('/api/v1/users/update-profile')
      .loginAs(admin)
      .json({ fullName: 'Updated Admin Name' })

    res.assertStatus(200)
    await admin.refresh()
    assert.equal(admin.fullName, 'Updated Admin Name')
  })

  test('D12 Change without old password', async ({ client, assert }) => {
    const buyer = await createUser('buyer')

    const res = await client
      .patch('/api/v1/users/update-profile')
      .loginAs(buyer)
      .json({ password: 'NewPassword123!' })

    assert.oneOf(res.status(), [400, 422])
  })

  test('D13 Wrong old password', async ({ client }) => {
    const buyer = await createUser('buyer', { password: 'Password123!' })

    const res = await client.patch('/api/v1/users/update-profile').loginAs(buyer).json({
      oldPassword: 'WrongPassword!',
      password: 'NewPassword123!',
    })

    res.assertStatus(400)
  })

  test('D14 Valid password change', async ({ client }) => {
    const buyer = await createUser('buyer', { password: 'Password123!' })

    const res = await client.patch('/api/v1/users/update-profile').loginAs(buyer).json({
      oldPassword: 'Password123!',
      password: 'BrandNewPassword123!',
    })
    res.assertStatus(200)

    const loginRes = await client.post('/api/v1/auth/login').json({
      email: buyer.email,
      password: 'BrandNewPassword123!',
    })
    loginRes.assertStatus(200)
  })

  test('D15 First time bank entry', async ({ client, assert }) => {
    const landlord = await createUser('landlord')

    const res = await client.patch('/api/v1/users/update-profile').loginAs(landlord).json({
      bankName: 'GTBank',
      bankAccountNumber: '0123456789',
      bankAccountName: 'Test Landlord',
    })

    res.assertStatus(200)
    await landlord.refresh()
    assert.equal(landlord.bankAccountNumber, '0123456789')
    assert.isNotNull(landlord.bankUpdatedAt)
  })

  test('D16 Duplicate bank account', async ({ client, assert }) => {
    await createUser('landlord', {
      bankName: 'Access Bank',
      bankAccountNumber: '1122334455',
    })
    const landlord2 = await createUser('landlord')

    const res = await client.patch('/api/v1/users/update-profile').loginAs(landlord2).json({
      bankName: 'Zenith Bank',
      bankAccountNumber: '1122334455',
      bankAccountName: 'Landlord Two',
    })

    assert.oneOf(res.status(), [400, 422])
  })

  test('D17 365 day cooldown', async ({ client }) => {
    const landlord = await createUser('landlord', {
      phoneNumber: '08088881111',
      phoneUpdatedAt: DateTime.now(),
      bankName: 'GTBank',
      bankAccountNumber: '2233445566',
      bankUpdatedAt: DateTime.now(),
    })

    const phoneRes = await client
      .patch('/api/v1/users/update-profile')
      .loginAs(landlord)
      .json({ phoneNumber: '08088882222' })
    phoneRes.assertStatus(400)

    const bankRes = await client
      .patch('/api/v1/users/update-profile')
      .loginAs(landlord)
      .json({ bankAccountNumber: '3344556677' })
    bankRes.assertStatus(400)
  })

  test('D18 OTP required after cooldown', async ({ client }) => {
    const landlord = await createUser('landlord', {
      phoneNumber: '08088883333',
      phoneUpdatedAt: DateTime.now().minus({ days: 366 }),
      bankName: 'GTBank',
      bankAccountNumber: '4455667788',
      bankUpdatedAt: DateTime.now().minus({ days: 366 }),
    })

    const res = await client
      .patch('/api/v1/users/update-profile')
      .loginAs(landlord)
      .json({ bankAccountNumber: '5566778899' })

    res.assertStatus(400)
  })

  test('D19 Change with OTP', async ({ client, assert }) => {
    const landlord = await createUser('landlord', {
      phoneNumber: '08088884444',
      phoneUpdatedAt: DateTime.now().minus({ days: 366 }),
      bankName: 'GTBank',
      bankAccountNumber: '6677889900',
      bankUpdatedAt: DateTime.now().minus({ days: 366 }),
    })

    const reqOtpRes = await client.post('/api/v1/users/request-change-otp').loginAs(landlord)
    reqOtpRes.assertStatus(200)

    const otp = await getOtp(landlord.email)
    assert.isNotNull(otp)

    const updateRes = await client.patch('/api/v1/users/update-profile').loginAs(landlord).json({
      bankAccountNumber: '7788990011',
      changeOtp: otp!.code,
    })
    updateRes.assertStatus(200)

    await landlord.refresh()
    assert.equal(landlord.bankAccountNumber, '7788990011')
    assert.isBelow(DateTime.now().diff(landlord.bankUpdatedAt!, 'minutes').minutes, 5)
  })

  test('D20 Bypass via bankAccountName', async ({ client, assert }) => {
    const landlord = await createUser('landlord', {
      bankName: 'GTBank',
      bankAccountNumber: '8899001122',
      bankAccountName: 'Original Account Name',
      bankUpdatedAt: DateTime.now(),
    })

    const res = await client
      .patch('/api/v1/users/update-profile')
      .loginAs(landlord)
      .json({ bankAccountName: 'Tampered Account Name' })

    assert.oneOf(res.status(), [400, 403])
    await landlord.refresh()
    assert.equal(landlord.bankAccountName, 'Original Account Name')
  })

  test('D21 Bypass via Loan Step 2', async ({ client, assert }) => {
    const buyer = await createUser('buyer', {
      bankName: 'Locked Bank',
      bankAccountNumber: '9900112233',
      bankUpdatedAt: DateTime.now(),
    })

    await client
      .post('/api/v1/loans/request')
      .qs({ step: '1' })
      .loginAs(buyer)
      .field('fullName', buyer.fullName)
      .field('email', buyer.email)
      .field('phoneNumber', buyer.phoneNumber)
      .field('stateOfOrigin', 'Lagos')
      .field('nationality', 'Nigeria')
      .field('homeAddress', '12 Test Street, Lagos')
      .field('religion', 'Christian')
      .field('nextOfKinName', 'Next Kin')
      .field('amount', '50000')
      .field('duration', '3 months')
      .file('personalImages[]', SAMPLE_JPEG_BUFFER, {
        filename: 'selfie.jpg',
        contentType: 'image/jpeg',
      })

    await client
      .post('/api/v1/loans/request')
      .qs({ step: '2' })
      .loginAs(buyer)
      .field('averageSalary', '250000')
      .field('bankName', 'Attacker Bank')
      .field('salaryAccountNumber', '1029384756')
      .field('nin', '12345678901')
      .field('bvn', '10987654321')
      .file('bankStatement[]', SAMPLE_JPEG_BUFFER, {
        filename: 'statement.jpg',
        contentType: 'image/jpeg',
      })

    await buyer.refresh()
    assert.equal(buyer.bankName, 'Locked Bank')
    assert.equal(buyer.bankAccountNumber, '9900112233')
  })

  test('D22 Notification toggles persist', async ({ client, assert }) => {
    const buyer = await createUser('buyer')

    const updateRes = await client.patch('/api/v1/settings').loginAs(buyer).json({
      emailNotificationsFeatureUpdates: false,
      emailNotificationsListingUpdates: false,
    })
    updateRes.assertStatus(200)

    const getRes = await client.get('/api/v1/settings').loginAs(buyer)
    getRes.assertStatus(200)
    assert.isFalse(getRes.body().data.emailNotificationsFeatureUpdates)
    assert.isFalse(getRes.body().data.emailNotificationsListingUpdates)
  })

  test('D23 Notification toggles enforced', async ({ client, assert }) => {
    const landlord = await createUser('landlord')
    await client.patch('/api/v1/settings').loginAs(landlord).json({
      emailNotificationsFeatureUpdates: false,
      emailNotificationsListingUpdates: false,
    })

    const { stateId, cityId } = await getNigeriaLocationIds()
    let sentCount = 0
    const originalSend = mail.send.bind(mail)
    ;(mail as any).send = async () => {
      sentCount += 1
    }

    try {
      const res = await client
        .post('/api/v1/properties')
        .loginAs(landlord)
        .field('title', 'Opt Out Notification Property')
        .field('description', 'Spacious property whose owner disabled listing emails.')
        .field('type', 'House')
        .field('price', '500000')
        .field('currency', 'NGN')
        .field('address', '10 Opt Out Street')
        .field('street', 'Opt Out Street')
        .field('stateId', stateId)
        .field('cityId', cityId)
        .field('categoryId', CATEGORY_IDS.SALE)
        .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'p1.jpg', contentType: 'image/jpeg' })
        .file('files[]', SAMPLE_JPEG_BUFFER, { filename: 'p2.jpg', contentType: 'image/jpeg' })

      res.assertStatus(201)
      assert.equal(sentCount, 0)
    } finally {
      ;(mail as any).send = originalSend
    }
  })
})
