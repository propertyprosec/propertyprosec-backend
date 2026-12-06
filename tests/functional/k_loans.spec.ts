import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import User from '#models/user'
import Loan from '#models/loan'
import Employment from '#models/employment'
import Landlord from '#models/landlord'
import LoanRepayment from '#models/loan_repayment'
import LoanFile from '#models/loan_file'
import {
  SAMPLE_JPEG_BUFFER,
  SAMPLE_PDF_BUFFER,
  createUser,
  resetDatabase,
} from '#tests/helpers'

async function submitStep1(client: any, user: User, overrides: Record<string, string> = {}) {
  return client
    .post('/api/v1/loans/request')
    .qs({ step: '1' })
    .loginAs(user)
    .field('fullName', overrides.fullName || user.fullName)
    .field('email', overrides.email || user.email)
    .field('phoneNumber', overrides.phoneNumber || user.phoneNumber)
    .field('stateOfOrigin', overrides.stateOfOrigin || 'Lagos')
    .field('nationality', overrides.nationality || 'Nigeria')
    .field('homeAddress', overrides.homeAddress || '12 Adeola Odeku Street, Victoria Island')
    .field('religion', overrides.religion || 'Christian')
    .field('nextOfKinName', overrides.nextOfKinName || 'Jane Doe')
    .field('amount', overrides.amount || '50000')
    .field('duration', overrides.duration || '3 months')
    .file('personalImages[]', SAMPLE_JPEG_BUFFER, {
      filename: 'selfie1.jpg',
      contentType: 'image/jpeg',
    })
}

async function submitStep2(client: any, user: User, overrides: Record<string, string> = {}) {
  return client
    .post('/api/v1/loans/request')
    .qs({ step: '2' })
    .loginAs(user)
    .field('averageSalary', overrides.averageSalary || '250000')
    .field('bankName', overrides.bankName || 'GTBank')
    .field('salaryAccountNumber', overrides.salaryAccountNumber || '0123456789')
    .field('nin', overrides.nin || '12345678901')
    .field('bvn', overrides.bvn || '10987654321')
    .file('bankStatement[]', SAMPLE_JPEG_BUFFER, {
      filename: 'stmt.jpg',
      contentType: 'image/jpeg',
    })
}

async function submitStep3(client: any, user: User) {
  return client.post('/api/v1/loans/request').qs({ step: '3' }).loginAs(user).json({
    officeName: 'Tech Corp Ltd',
    employerName: 'Chief Employer',
    positionInOffice: 'Software Engineer',
    officeContact: '08022223333',
    officeAddress: '10 Marina Road, Lagos Island',
  })
}

async function submitStep4(client: any, user: User, reason?: string) {
  return client
    .post('/api/v1/loans/request')
    .qs({ step: '4' })
    .loginAs(user)
    .field('noOfRooms', '2')
    .field('noOfYears', '1')
    .field(
      'reasonForLoanRequest',
      reason || 'Need annual rent renewal assistance for two bedroom apartment'
    )
    .file('files[]', SAMPLE_JPEG_BUFFER, {
      filename: 'apt.jpg',
      contentType: 'image/jpeg',
    })
}

async function submitStep5(client: any, user: User) {
  return client.post('/api/v1/loans/request').qs({ step: '5' }).loginAs(user).json({
    landlordName: 'Mr Landlord',
    landlordBankName: 'Zenith Bank',
    landlordAccountNumber: '0987654321',
    landlordAddress: '50 Bourdillon Road, Ikoyi',
    landlordPhoneNumber: '08033334444',
  })
}

async function submitStep6(client: any, user: User) {
  return client.post('/api/v1/loans/request').qs({ step: '6' }).loginAs(user).json({
    guarantorName: 'Reliable Guarantor',
    guarantorEmail: 'guarantor@test.com',
    guarantorHomeAddress: '15 Ikeja GRA, Lagos',
    guarantorOfficeAddress: '20 Broad Street, Lagos',
    guarantorPhoneNumber: '08044445555',
  })
}

async function createCompletedLoan(
  client: any,
  user: User,
  amount: '50000' | '100000' = '50000',
  duration: '1 month' | '3 months' = '3 months'
) {
  await submitStep1(client, user, { amount, duration })
  await submitStep2(client, user)
  await submitStep3(client, user)
  await submitStep4(client, user)
  await submitStep5(client, user)
  const res = await submitStep6(client, user)
  res.assertStatus(200)
  return Loan.findOrFail(res.body().loan.id)
}

test.group('Module K - Loans and Repayments', (group) => {
  group.each.setup(async () => {
    await resetDatabase()
  })

  test('K1 Step 1 phone number', async ({ client }) => {
    const buyer = await createUser('buyer', { phoneNumber: '08012345678' })
    const res = await submitStep1(client, buyer, { phoneNumber: '08012345678' })
    res.assertStatus(201)
  })

  test('K2 Step 1 personal images', async ({ client }) => {
    const buyer = await createUser('buyer')
    const singleRes = await client
      .post('/api/v1/loans/request')
      .qs({ step: '1' })
      .loginAs(buyer)
      .field('fullName', buyer.fullName)
      .field('email', buyer.email)
      .field('phoneNumber', buyer.phoneNumber)
      .field('stateOfOrigin', 'Lagos')
      .field('nationality', 'Nigeria')
      .field('homeAddress', '12 Adeola Odeku Street, Victoria Island')
      .field('religion', 'Christian')
      .field('nextOfKinName', 'Jane Doe')
      .field('amount', '50000')
      .field('duration', '3 months')
      .file('personalImages', SAMPLE_JPEG_BUFFER, {
        filename: 'single.jpg',
        contentType: 'image/jpeg',
      })
    singleRes.assertStatus(201)

    const buyer2 = await createUser('buyer')
    const multiRes = await client
      .post('/api/v1/loans/request')
      .qs({ step: '1' })
      .loginAs(buyer2)
      .field('fullName', buyer2.fullName)
      .field('email', buyer2.email)
      .field('phoneNumber', buyer2.phoneNumber)
      .field('stateOfOrigin', 'Lagos')
      .field('nationality', 'Nigeria')
      .field('homeAddress', '12 Adeola Odeku Street, Victoria Island')
      .field('religion', 'Christian')
      .field('nextOfKinName', 'Jane Doe')
      .field('amount', '50000')
      .field('duration', '3 months')
      .file('personalImages[]', SAMPLE_JPEG_BUFFER, {
        filename: 'm1.jpg',
        contentType: 'image/jpeg',
      })
      .file('personalImages[]', SAMPLE_JPEG_BUFFER, {
        filename: 'm2.jpg',
        contentType: 'image/jpeg',
      })
    multiRes.assertStatus(201)
  })

  test('K4 Step 2 salary and account formats', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    await submitStep1(client, buyer)

    const res = await submitStep2(client, buyer, {
      averageSalary: '500,000',
      salaryAccountNumber: '0123456789',
    })
    res.assertStatus(200)

    await buyer.refresh()
    assert.equal(Number(buyer.monthlySalary), 500000)
    assert.equal(res.body().data.salaryAccountNumber, '0123456789')
  })

  test('K5 Step 2 PDF bank statement', async ({ client }) => {
    const buyer = await createUser('buyer')
    await submitStep1(client, buyer)

    const res = await client
      .post('/api/v1/loans/request')
      .qs({ step: '2' })
      .loginAs(buyer)
      .field('averageSalary', '250000')
      .field('bankName', 'GTBank')
      .field('salaryAccountNumber', '0123456789')
      .field('nin', '12345678901')
      .field('bvn', '10987654321')
      .file('bankStatement[]', SAMPLE_PDF_BUFFER, {
        filename: 'statement.pdf',
        contentType: 'application/pdf',
      })

    res.assertStatus(200)
  })

  test('K6 Step 3 office info', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    await submitStep1(client, buyer)
    const res = await submitStep3(client, buyer)
    res.assertStatus(200)

    const employment = await Employment.findBy('userId', buyer.id)
    assert.isNotNull(employment)
    assert.equal(employment!.officeName, 'Tech Corp Ltd')
  })

  test('K7 Step 4 reason length', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    await submitStep1(client, buyer)
    const longReason = 'A'.repeat(280)
    const res = await submitStep4(client, buyer, longReason)

    assert.oneOf(res.status(), [400, 422])
  })

  test('K8 Step 5 landlord info', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    await submitStep1(client, buyer)
    const res = await submitStep5(client, buyer)
    res.assertStatus(200)

    const landlord = await Landlord.findBy('userId', buyer.id)
    assert.isNotNull(landlord)
    assert.equal(landlord!.name, 'Mr Landlord')
  })

  test('K9 Step 6 finalize', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer)

    assert.equal(loan.loanStatus, 'pending')
    assert.equal(loan.interestRate, 10)
    assert.isTrue(loan.hasCompletedForm)
  })

  test('K14 Skip steps via API', async ({ client, assert }) => {
    const buyer = await createUser('buyer')
    await submitStep1(client, buyer)

    const skipRes = await submitStep6(client, buyer)
    assert.oneOf(skipRes.status(), [400, 422])
    const loans = await Loan.query().where('userId', buyer.id)
    assert.equal(loans.length, 0)
  })

  test('K15 Duplicate active loan', async ({ client }) => {
    const buyer = await createUser('buyer')
    await createCompletedLoan(client, buyer)

    const res = await submitStep1(client, buyer)
    res.assertStatus(400)
  })

  test('K16 List and detail', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer)

    const listRes = await client.get('/api/v1/loans/loan-requests').loginAs(admin)
    listRes.assertStatus(200)
    assert.isAbove(listRes.body().data.data.length, 0)

    const statsRes = await client.get('/api/v1/loans/loan-stats').loginAs(admin)
    statsRes.assertStatus(200)

    const detailRes = await client.get(`/api/v1/loans/${loan.id}`).loginAs(admin)
    detailRes.assertStatus(200)
    assert.equal(detailRes.body().data.id, loan.id)
  })

  test('K17 Supporting files', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer)

    const detailRes = await client.get(`/api/v1/loans/${loan.id}`).loginAs(admin)
    detailRes.assertStatus(200)
    const files = detailRes.body().data.files || []
    const fileTypes = files.map((f: any) => f.fileType)
    assert.include(fileTypes, 'personal_photo')
    assert.include(fileTypes, 'bank_statement')
    assert.include(fileTypes, 'other')

    const myLoansRes = await client.get('/api/v1/loans/me').loginAs(buyer)
    myLoansRes.assertStatus(200)
    assert.isAbove(myLoansRes.body().data.loans.data[0].files.length, 0)
  })

  test('K18 Reject loan', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer)

    const res = await client
      .patch(`/api/v1/loans/${loan.id}/reject`)
      .loginAs(admin)
      .json({ reason: 'Salary threshold not met' })

    res.assertStatus(200)
    await loan.refresh()
    assert.equal(loan.loanStatus, 'rejected')
    assert.equal(JSON.parse(loan.meta || '{}').rejectionReason, 'Salary threshold not met')
  })

  test('K19 Approve then disburse', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer)

    const approveRes = await client.patch(`/api/v1/loans/${loan.id}/approve`).loginAs(admin)
    approveRes.assertStatus(200)
    await loan.refresh()
    assert.equal(loan.loanStatus, 'approved')

    const disburseRes = await client
      .patch(`/api/v1/loans/${loan.id}/disburse`)
      .loginAs(admin)
      .json({
        disbursementMethod: 'bank_transfer',
        disbursementDetails: 'GTBank transfer ref 123',
        disbursementAmount: loan.loanAmount,
      })
    disburseRes.assertStatus(200)
    await loan.refresh()
    assert.equal(loan.loanStatus, 'disbursed')
    assert.equal(JSON.parse(loan.meta || '{}').disbursement.disbursementMethod, 'bank_transfer')
  })

  test('K21 Repayment details', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer, '50000', '3 months')
    await client.patch(`/api/v1/loans/${loan.id}/approve`).loginAs(admin)
    await client
      .patch(`/api/v1/loans/${loan.id}/disburse`)
      .loginAs(admin)
      .json({ disbursementMethod: 'bank_transfer' })

    const res = await client.get(`/api/v1/loans/${loan.id}/repayment-details`).loginAs(buyer)
    res.assertStatus(200)
    assert.equal(res.body().data.repaymentDetails.totalAmountDue, 55000)
    assert.equal(res.body().data.repaymentDetails.monthlyPayment, 18333.33)
  })

  test('K22 Installment payment', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer, '50000', '3 months')
    await client.patch(`/api/v1/loans/${loan.id}/approve`).loginAs(admin)
    await client
      .patch(`/api/v1/loans/${loan.id}/disburse`)
      .loginAs(admin)
      .json({ disbursementMethod: 'bank_transfer' })

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'loan_repayment',
        amount: 18334,
        callbackUrl: 'http://localhost:3000/verify?type=loan_repayment',
        metadata: { loanId: loan.id, repaymentAmount: 18334, repaymentType: 'PARTIAL' },
      })
    initRes.assertStatus(200)

    const verifyRes = await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyer)
      .json({ reference: initRes.body().data.reference })
    verifyRes.assertStatus(200)

    const detailsRes = await client.get(`/api/v1/loans/${loan.id}/repayment-details`).loginAs(buyer)
    assert.equal(detailsRes.body().data.repaymentDetails.totalPaid, 18334)
    assert.isBelow(detailsRes.body().data.repaymentDetails.totalOutstanding, 55000)
  })

  test('K23 Custom amount', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer, '50000', '3 months')
    await client.patch(`/api/v1/loans/${loan.id}/approve`).loginAs(admin)
    await client
      .patch(`/api/v1/loans/${loan.id}/disburse`)
      .loginAs(admin)
      .json({ disbursementMethod: 'bank_transfer' })

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'loan_repayment',
        amount: 10000,
        callbackUrl: 'http://localhost:3000/verify?type=loan_repayment',
        metadata: { loanId: loan.id, repaymentAmount: 10000, repaymentType: 'PARTIAL' },
      })
    initRes.assertStatus(200)

    const verifyRes = await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyer)
      .json({ reference: initRes.body().data.reference })
    verifyRes.assertStatus(200)

    const repayments = await LoanRepayment.query().where('loanId', loan.id)
    assert.equal(repayments.length, 1)
    assert.equal(Number(repayments[0].repaymentAmount), 10000)
  })

  test('K24 Full balance', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer, '50000', '3 months')
    await client.patch(`/api/v1/loans/${loan.id}/approve`).loginAs(admin)
    await client
      .patch(`/api/v1/loans/${loan.id}/disburse`)
      .loginAs(admin)
      .json({ disbursementMethod: 'bank_transfer' })

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'loan_repayment',
        amount: 55000,
        callbackUrl: 'http://localhost:3000/verify?type=loan_repayment',
        metadata: { loanId: loan.id, repaymentAmount: 55000, repaymentType: 'FULL' },
      })
    await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyer)
      .json({ reference: initRes.body().data.reference })

    await loan.refresh()
    assert.equal(loan.loanStatus, 'completed')
  })

  test('K26 Overdue transition and penalty', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer, '50000', '1 month')
    await client.patch(`/api/v1/loans/${loan.id}/approve`).loginAs(admin)
    await client
      .patch(`/api/v1/loans/${loan.id}/disburse`)
      .loginAs(admin)
      .json({ disbursementMethod: 'bank_transfer' })

    await loan.refresh()
    const meta = JSON.parse(loan.meta || '{}')
    meta.disbursement.disbursedAt = DateTime.now().minus({ days: 65 }).toISO()
    loan.meta = JSON.stringify(meta)
    await loan.save()

    const detailsRes = await client.get(`/api/v1/loans/${loan.id}/repayment-details`).loginAs(buyer)
    detailsRes.assertStatus(200)
    await loan.refresh()
    assert.equal(loan.loanStatus, 'overdue')
    assert.equal(detailsRes.body().data.repaymentDetails.penaltyAmount, 1000)
  })

  test('K27 Penalty double counting', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer, '50000', '1 month')
    await client.patch(`/api/v1/loans/${loan.id}/approve`).loginAs(admin)
    await client
      .patch(`/api/v1/loans/${loan.id}/disburse`)
      .loginAs(admin)
      .json({ disbursementMethod: 'bank_transfer' })

    await loan.refresh()
    const meta = JSON.parse(loan.meta || '{}')
    meta.disbursement.disbursedAt = DateTime.now().minus({ days: 65 }).toISO()
    loan.meta = JSON.stringify(meta)
    await loan.save()

    for (let i = 0; i < 2; i++) {
      const initRes = await client
        .post('/api/v1/transactions/initialize')
        .loginAs(buyer)
        .json({
          type: 'loan_repayment',
          amount: 10000,
          callbackUrl: 'http://localhost:3000/verify?type=loan_repayment',
          metadata: { loanId: loan.id, repaymentAmount: 10000, repaymentType: 'PARTIAL' },
        })
      initRes.assertStatus(200)
      await client
        .post('/api/v1/transactions/verify')
        .loginAs(buyer)
        .json({ reference: initRes.body().data.reference })
    }

    const repayments = await LoanRepayment.query().where('loanId', loan.id)
    const totalPenaltyRecorded = repayments.reduce(
      (sum, r) => sum + Number(r.penaltyAmount || 0),
      0
    )
    assert.equal(totalPenaltyRecorded, 1000)
  })

  test('K28 Penalty vanishes', async ({ client, assert }) => {
    const admin = await createUser('admin')
    const buyer = await createUser('buyer')
    const loan = await createCompletedLoan(client, buyer, '50000', '1 month')
    await client.patch(`/api/v1/loans/${loan.id}/approve`).loginAs(admin)
    await client
      .patch(`/api/v1/loans/${loan.id}/disburse`)
      .loginAs(admin)
      .json({ disbursementMethod: 'bank_transfer' })

    await loan.refresh()
    const meta = JSON.parse(loan.meta || '{}')
    meta.disbursement.disbursedAt = DateTime.now().minus({ days: 65 }).toISO()
    loan.meta = JSON.stringify(meta)
    await loan.save()

    const initRes = await client
      .post('/api/v1/transactions/initialize')
      .loginAs(buyer)
      .json({
        type: 'loan_repayment',
        amount: 55000,
        callbackUrl: 'http://localhost:3000/verify?type=loan_repayment',
        metadata: { loanId: loan.id, repaymentAmount: 55000, repaymentType: 'PARTIAL' },
      })
    await client
      .post('/api/v1/transactions/verify')
      .loginAs(buyer)
      .json({ reference: initRes.body().data.reference })

    const detailsRes = await client.get(`/api/v1/loans/${loan.id}/repayment-details`).loginAs(buyer)
    detailsRes.assertStatus(200)
    assert.equal(detailsRes.body().data.repaymentDetails.penaltyAmount, 1000)
    assert.equal(detailsRes.body().data.repaymentDetails.totalOutstanding, 1000)
  })

  test('K29 Amount bounds enforce 10k to 200k tiers', async ({ client, assert }) => {
    const buyer1 = await createUser('buyer')
    const tooSmall1 = await submitStep1(client, buyer1, { amount: '1000' })
    assert.oneOf(tooSmall1.status(), [400, 422])

    const tooSmall2 = await submitStep1(client, buyer1, { amount: '5000' })
    assert.oneOf(tooSmall2.status(), [400, 422])

    const minRes = await submitStep1(client, buyer1, { amount: '10000' })
    minRes.assertStatus(201)
    assert.equal(minRes.body().data.amount, '10000')

    const buyer2 = await createUser('buyer')
    const maxRes = await submitStep1(client, buyer2, { amount: '200000' })
    maxRes.assertStatus(201)
    assert.equal(maxRes.body().data.amount, '200000')
  })

  test('K30 Simplified 3-step loan application (200k, applicant disbursement)', async ({
    client,
    assert,
  }) => {
    const buyer = await createUser('buyer', { phoneNumber: '08055556666' })

    const step1Res = await client
      .post('/api/v1/loans/request')
      .qs({ step: '1' })
      .loginAs(buyer)
      .json({
        fullName: buyer.fullName,
        email: buyer.email,
        phoneNumber: buyer.phoneNumber,
        homeAddress: '15 Admiralty Way, Lekki Phase 1',
        amount: '200000',
        duration: '6 months',
        reasonForLoanRequest: 'Rent renewal assistance for current apartment',
      })
    step1Res.assertStatus(201)
    assert.equal(step1Res.body().data.amount, '200000')

    const step2Res = await client
      .post('/api/v1/loans/request')
      .qs({ step: '2' })
      .loginAs(buyer)
      .field('averageSalary', '350,000')
      .field('bankName', 'GTBank')
      .field('salaryAccountNumber', '0123456789')
      .field('bvn', '10987654321')
      .field('employerName', 'Acme Technologies')
      .field('positionInOffice', 'Product Designer')
      .file('bankStatement[]', SAMPLE_PDF_BUFFER, {
        filename: 'statement.pdf',
        contentType: 'application/pdf',
      })
    step2Res.assertStatus(200)
    assert.equal(step2Res.body().data.salaryAccountNumber, '0123456789')
    assert.equal(step2Res.body().data.employment.employerName, 'Acme Technologies')

    const step6Res = await client
      .post('/api/v1/loans/request')
      .qs({ step: '6' })
      .loginAs(buyer)
      .json({
        guarantorName: 'Grace Okonkwo',
        guarantorPhoneNumber: '08077778888',
      })
    step6Res.assertStatus(200)

    const loan = await Loan.findOrFail(step6Res.body().loan.id)
    assert.equal(loan.loanAmount, '200000')
    assert.equal(loan.loanStatus, 'pending')
    const meta = JSON.parse(loan.meta || '{}')
    assert.equal(meta.disbursementTarget, 'applicant')
    assert.equal(meta.applicationMode, 'simplified')
  })

  test('K31 Server-saved draft hydration and re-submit without re-uploading bank statement', async ({
    client,
    assert,
  }) => {
    const buyer = await createUser('buyer')

    await client
      .post('/api/v1/loans/request')
      .qs({ step: '1' })
      .loginAs(buyer)
      .json({
        homeAddress: '22 Bourdillon Road, Ikoyi',
        amount: '150000',
        duration: '3 months',
        reasonForLoanRequest: 'Annual rent payment support for my apartment',
      })

    const step2Initial = await client
      .post('/api/v1/loans/request')
      .qs({ step: '2' })
      .loginAs(buyer)
      .field('averageSalary', '300000')
      .field('bankName', 'Access Bank')
      .field('salaryAccountNumber', '0011223344')
      .field('bvn', '22334455667')
      .field('employerName', 'Beta Systems')
      .field('positionInOffice', 'Engineer')
      .file('bankStatement[]', SAMPLE_PDF_BUFFER, {
        filename: 'stmt.pdf',
        contentType: 'application/pdf',
      })
    step2Initial.assertStatus(200)

    const ongoingRes = await client.get('/api/v1/loans/request/ongoing').loginAs(buyer)
    ongoingRes.assertStatus(200)
    const ongoingData = ongoingRes.body().data
    assert.isFalse(ongoingData.hasActiveLoan)
    assert.isNotNull(ongoingData.draft)
    assert.equal(ongoingData.draft.loanRequest.amount, '150000')
    assert.equal(ongoingData.draft.bank.salaryAccountNumber, '0011223344')
    assert.equal(ongoingData.draft.employment.employerName, 'Beta Systems')
    assert.includeMembers(ongoingData.draft.completedSteps, [1, 2, 3])
    assert.equal(ongoingData.draft.files.length, 1)

    // Re-submit Step 2 without uploading a new bank statement file
    const step2Resubmit = await client
      .post('/api/v1/loans/request')
      .qs({ step: '2' })
      .loginAs(buyer)
      .json({
        averageSalary: '320000',
        bankName: 'Access Bank',
        salaryAccountNumber: '0011223344',
        bvn: '22334455667',
        employerName: 'Beta Systems Ltd',
        positionInOffice: 'Senior Engineer',
      })
    step2Resubmit.assertStatus(200)
    assert.equal(step2Resubmit.body().data.bankStatementFiles.length, 1)

    const loanFiles = await LoanFile.query()
      .where('loanId', ongoingData.draft.loanRequest.id)
      .where('fileType', 'bank_statement')
    assert.equal(loanFiles.length, 1)
  })

  test('K32 Returning user previousData prefill and active loan gate', async ({
    client,
    assert,
  }) => {
    const buyer = await createUser('buyer')

    await client
      .post('/api/v1/loans/request')
      .qs({ step: '1' })
      .loginAs(buyer)
      .json({
        homeAddress: '10 Ozumba Mbadiwe, Victoria Island',
        amount: '75000',
        duration: '3 months',
        reasonForLoanRequest: 'Rent renewal assistance for current residence',
      })

    await client
      .post('/api/v1/loans/request')
      .qs({ step: '2' })
      .loginAs(buyer)
      .field('averageSalary', '400000')
      .field('bankName', 'Zenith Bank')
      .field('salaryAccountNumber', '0192837465')
      .field('bvn', '11223344556')
      .field('employerName', 'Delta Corp')
      .field('positionInOffice', 'Manager')
      .file('bankStatement[]', SAMPLE_PDF_BUFFER, {
        filename: 'zenith.pdf',
        contentType: 'application/pdf',
      })

    const finalizeRes = await client
      .post('/api/v1/loans/request')
      .qs({ step: '6' })
      .loginAs(buyer)
      .json({
        guarantorName: 'Samuel Ade',
        guarantorPhoneNumber: '08099990000',
      })
    finalizeRes.assertStatus(200)
    const loan = await Loan.findOrFail(finalizeRes.body().loan.id)

    const activeOngoingRes = await client.get('/api/v1/loans/request/ongoing').loginAs(buyer)
    activeOngoingRes.assertStatus(200)
    assert.isTrue(activeOngoingRes.body().data.hasActiveLoan)
    assert.equal(activeOngoingRes.body().data.activeLoan.id, loan.id)

    loan.loanStatus = 'completed'
    await loan.save()

    const returningRes = await client.get('/api/v1/loans/request/ongoing').loginAs(buyer)
    returningRes.assertStatus(200)
    const returningData = returningRes.body().data
    assert.isFalse(returningData.hasActiveLoan)
    assert.isNull(returningData.draft)
    assert.isNotNull(returningData.previousData)
    assert.equal(returningData.previousData.bank.bankName, 'Zenith Bank')
    assert.equal(returningData.previousData.employment.employerName, 'Delta Corp')
    assert.equal(returningData.previousData.guarantor.name, 'Samuel Ade')
  })
})
