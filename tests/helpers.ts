import db from '@adonisjs/lucid/services/db'
import cache from '@adonisjs/cache/services/main'
import { ApiClient } from '@japa/api-client'
import { DateTime } from 'luxon'
import User from '#models/user'
import Otp from '#models/otp'
import Country from '#models/country'
import State from '#models/state'
import City from '#models/city'
import Property from '#models/property'
import PropertyFile from '#models/property_file'
import Product from '#models/product'
import ProductFile from '#models/product_file'
import Subcategory from '#models/subcategory'
import Order from '#models/order'
import AuthTokenService from '#services/token'
import { BrevoTransport } from '#services/brevo_transport'
import PaystackService from '#services/paystack'
import aws from '#services/aws'
import { MailResponse } from '@adonisjs/mail'
import { computeEscrowSplit } from '#helpers/escrow'
import { fileNameHash } from '#helpers/file'
import type { IUserRole } from '#interfaces/user'
import type {
  PaystackRefundRequest,
  PaystackRefundResponse,
  PaystackVerifyTransactionResponse,
  TransactionInitializationRequest,
  TransactionInitializationResponse,
} from '#interfaces/payment'
import CategorySeeder, { CATEGORY_IDS } from '#database/seeders/Acategory_seeder'
import SubcategorySeeder from '#database/seeders/AAsubcategory_seeder'
import PlanSeeder from '#database/seeders/Aplan_seeder'
import AdminUserSeeder from '#database/seeders/admin_user_seeder'

interface MockPaystackTx {
  reference: string
  email: string
  amountKobo: number
  amountNaira: number
  metadata: Record<string, any>
  status: string
}

const mockPaystackTransactions = new Map<string, MockPaystackTx>()
const mockPaystackOverrides = new Map<string, Partial<PaystackVerifyTransactionResponse>>()

let sequence = 0
let mocksInstalled = false

function nextSeq() {
  sequence += 1
  return sequence
}

export function resetPaystackMock() {
  mockPaystackTransactions.clear()
  mockPaystackOverrides.clear()
}

export function setMockPaystackVerification(
  reference: string,
  override: Partial<PaystackVerifyTransactionResponse>
) {
  mockPaystackOverrides.set(reference, override)
}

export function installServiceMocks() {
  if (mocksInstalled) return
  mocksInstalled = true

  PaystackService.initializeTransaction = async ({
    email,
    amount,
    metadata,
  }: TransactionInitializationRequest): Promise<TransactionInitializationResponse> => {
    const reference = `MOCK-REF-${Date.now()}-${nextSeq()}`
    const amountNaira = Number(amount)
    mockPaystackTransactions.set(reference, {
      reference,
      email,
      amountKobo: Math.round(amountNaira * 100),
      amountNaira,
      metadata: metadata ? { ...metadata } : {},
      status: 'success',
    })

    return {
      status: true,
      message: 'Authorization URL created',
      data: {
        authorization_url: `https://checkout.paystack.com/${reference}`,
        access_code: `access_${reference}`,
        reference,
      },
    }
  }

  PaystackService.verifyTransaction = async (
    reference: string
  ): Promise<PaystackVerifyTransactionResponse> => {
    const stored = mockPaystackTransactions.get(reference)
    const override = mockPaystackOverrides.get(reference)

    if (!stored && !override) {
      throw { status: false, message: 'Transaction reference not found.' }
    }

    const nowIso = new Date().toISOString()
    return {
      id: nextSeq(),
      domain: 'test',
      status: stored?.status || 'success',
      reference,
      receipt_number: null,
      amount: stored?.amountKobo ?? 0,
      message: null,
      gateway_response: 'Successful',
      paid_at: nowIso,
      created_at: nowIso,
      channel: 'card',
      currency: 'NGN',
      ip_address: '127.0.0.1',
      metadata: (stored?.metadata || {}) as any,
      log: {
        start_time: 0,
        time_spent: 1,
        attempts: 1,
        errors: 0,
        success: true,
        mobile: false,
        input: [],
        history: [],
      },
      fees: 0,
      fees_split: null,
      authorization: {} as any,
      customer: { email: stored?.email || '' } as any,
      plan: null,
      split: {},
      order_id: null,
      paidAt: nowIso,
      createdAt: nowIso,
      requested_amount: stored?.amountKobo ?? 0,
      pos_transaction_data: null,
      source: null,
      fees_breakdown: null,
      transaction_date: nowIso,
      plan_object: {},
      subaccount: {},
      transactionNarration: 'Verification successful',
      provider: 'paystack',
      ...override,
    }
  }

  PaystackService.refundTransaction = async (
    reference: string,
    options?: Partial<PaystackRefundRequest>
  ): Promise<PaystackRefundResponse> => {
    const nowIso = new Date().toISOString()
    return {
      status: true,
      message: 'Refund has been queued for processing',
      data: {
        id: nextSeq(),
        reference: `refund_${reference}`,
        amount: options?.amount ?? 0,
        currency: options?.currency ?? 'NGN',
        transaction_reference: reference,
        status: 'pending',
        customer_note: options?.customer_note,
        merchant_note: options?.merchant_note,
        created_at: nowIso,
        updated_at: nowIso,
      },
    }
  }

  aws.uploadFile = async (fileName: string) => {
    return `https://test-r2.local/${fileName}`
  }

  aws.uploadFromUrl = async (fileUrl: string, key: string) => {
    const base = fileUrl.split('/').pop() || 'file.jpg'
    return `${key}${fileNameHash(base)}`
  }

  aws.deleteFile = async () => {}

  aws.checkFileExists = async () => true

  aws.ImageUpload = async (file: any) => {
    const clientName = file?.clientName || 'mock-upload.jpg'
    const filename = fileNameHash(clientName)
    return {
      url: `https://test-r2.local/${filename}`,
      filename,
      metaData: {
        clientName,
        name: clientName,
        size: file?.size || 1024,
        type: file?.type || 'image',
        lastModifiedDate: '',
        lastModified: '',
      },
    }
  }

  BrevoTransport.prototype.send = async (message: any) => {
    const envelope = {
      from:
        typeof message?.from === 'string'
          ? message.from
          : message?.from?.address || 'test@prosec.local',
      to: Array.isArray(message?.to)
        ? message.to.map((entry: any) => (typeof entry === 'string' ? entry : entry?.address || ''))
        : [],
    }
    const messageId = `mock-brevo-${Date.now()}-${nextSeq()}`
    return new MailResponse(messageId, envelope as any, { envelope, messageId } as any)
  }
}

export async function seedBaseData() {
  const nigeria = await Country.find(161)
  if (!nigeria) {
    await db.table('countries').insert({
      id: 161,
      name: 'Nigeria',
      capital: 'Abuja',
      region: 'Africa',
      subregion: 'Western Africa',
      emoji: '🇳🇬',
      currency: 'NGN',
      currency_symbol: '₦',
      phone_code: '234',
      iso: 'NG',
      created_at: new Date(),
      updated_at: new Date(),
    })
    await db.rawQuery(
      `SELECT setval(pg_get_serial_sequence('countries', 'id'), COALESCE((SELECT MAX(id) FROM countries), 1))`
    )
  }

  let states = await State.query().where('countryId', 161).orderBy('id', 'asc').limit(2)
  if (states.length === 0) {
    await db.table('states').insert([
      {
        name: 'Lagos',
        state_code: 'LA',
        country_id: 161,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        name: 'Abuja Federal Capital Territory',
        state_code: 'FC',
        country_id: 161,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ])
    states = await State.query().where('countryId', 161).orderBy('id', 'asc').limit(2)
  }

  const existingCities = await City.query().where('countryId', 161).limit(2)
  if (existingCities.length === 0 && states.length > 0) {
    const primaryState = states[0]
    const secondaryState = states[1] || states[0]
    await db.table('cities').insert([
      {
        name: 'Ikeja',
        country_id: 161,
        state_id: primaryState.id,
        state_code: primaryState.stateCode,
        country_name: 'Nigeria',
        country_code: 'NG',
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        name: 'Maitama',
        country_id: 161,
        state_id: secondaryState.id,
        state_code: secondaryState.stateCode,
        country_name: 'Nigeria',
        country_code: 'NG',
        created_at: new Date(),
        updated_at: new Date(),
      },
    ])
  }

  const client = db.connection()
  await new CategorySeeder(client).run()
  await new SubcategorySeeder(client).run()
  await new PlanSeeder(client).run()
  await new AdminUserSeeder(client).run()

  await db.rawQuery(`
    ALTER TABLE properties ALTER COLUMN status SET DEFAULT 'draft';
    ALTER TABLE products ALTER COLUMN status SET DEFAULT 'pending';
    ALTER TABLE products ALTER COLUMN availability SET DEFAULT 'available';
    ALTER TABLE users ALTER COLUMN id DROP DEFAULT;
    ALTER TABLE properties ALTER COLUMN id DROP DEFAULT;
    ALTER TABLE transactions ALTER COLUMN id DROP DEFAULT;
    ALTER TABLE payments ALTER COLUMN id DROP DEFAULT;
    ALTER TABLE loans ALTER COLUMN id DROP DEFAULT;
    ALTER TABLE inspection_details ALTER COLUMN id DROP DEFAULT;

    ALTER TABLE inspection_details ADD COLUMN IF NOT EXISTS approval_status VARCHAR(32) DEFAULT 'pending';
    ALTER TABLE inspection_details ADD COLUMN IF NOT EXISTS inspection_date VARCHAR(64) NULL;
    ALTER TABLE inspection_details ALTER COLUMN inspection_report DROP NOT NULL;

    ALTER TABLE property_purchases DROP CONSTRAINT IF EXISTS property_purchases_purchase_status_check;
    ALTER TABLE property_purchases ADD CONSTRAINT property_purchases_purchase_status_check CHECK (purchase_status IN ('PENDING', 'COMPLETED', 'CANCELLED', 'REFUNDED'));

    ALTER TABLE wallets ALTER COLUMN balance TYPE NUMERIC(15, 2) USING balance::numeric;
    ALTER TABLE wallets ALTER COLUMN ledger_balance TYPE NUMERIC(15, 2) USING ledger_balance::numeric;
    ALTER TABLE wallets ALTER COLUMN total_balance TYPE NUMERIC(15, 2) USING total_balance::numeric;
    ALTER TABLE wallets ALTER COLUMN total_spent TYPE NUMERIC(15, 2) USING total_spent::numeric;

    ALTER TABLE affiliate_properties ALTER COLUMN commission TYPE NUMERIC(15, 3) USING commission::numeric;
    ALTER TABLE affiliate_products ALTER COLUMN commission TYPE NUMERIC(15, 3) USING commission::numeric;

    ALTER TABLE users ALTER COLUMN monthly_salary TYPE NUMERIC(15, 2) USING monthly_salary::numeric;
    ALTER TABLE banks ALTER COLUMN average_salary TYPE NUMERIC(15, 2) USING average_salary::numeric;
    ALTER TABLE banks ALTER COLUMN salary_account_number TYPE VARCHAR(32) USING salary_account_number::text;

    ALTER TABLE otps ADD COLUMN IF NOT EXISTS purpose VARCHAR(32) DEFAULT 'verify_email';
    ALTER TABLE otps ADD COLUMN IF NOT EXISTS attempts INTEGER DEFAULT 0;

    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS property_type VARCHAR(60) NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS development_stage VARCHAR(60) NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS full_address TEXT NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS property_valuation NUMERIC(15, 2) NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS vendor_equity_percent NUMERIC(6, 2) NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS return_type VARCHAR(40) NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS roi_basis VARCHAR(30) NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS payout_frequency VARCHAR(30) NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS min_slots_per_investor INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS max_slots_per_investor INTEGER NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS funding_deadline TIMESTAMPTZ NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS minimum_funding_rule VARCHAR(40) NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS management_fee_percent NUMERIC(5, 2) NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS legal_structure VARCHAR(80) NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS exit_strategy TEXT NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS risk_disclosure TEXT NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS title_document_type VARCHAR(100) NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS title_verified BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS review_note TEXT NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS gallery_urls JSONB NULL;
    ALTER TABLE co_investment_projects ADD COLUMN IF NOT EXISTS documents JSONB NULL;
    ALTER TABLE co_investment_projects DROP CONSTRAINT IF EXISTS co_investment_projects_status_check;
    ALTER TABLE co_investment_projects ADD CONSTRAINT co_investment_projects_status_check CHECK (status IN ('PENDING_REVIEW', 'OPEN', 'PAUSED', 'FUNDED', 'ACTIVE', 'CLOSED', 'CANCELLED', 'REJECTED'));
  `)
}

const MUTABLE_TABLES = [
  'auth_access_tokens',
  'otps',
  'settings',
  'user_settings',
  'newsletter_subscribers',
  'notifications',
  'profile_files',
  'affiliate_properties',
  'affiliate_products',
  'saved_properties',
  'property_access_requests',
  'inspection_details',
  'property_purchases',
  'property_files',
  'properties',
  'product_files',
  'products',
  'orders',
  'wallets',
  'co_investment_shares',
  'co_investment_projects',
  'loan_repayments',
  'loan_files',
  'loans',
  'loan_requests',
  'guarantors',
  'employments',
  'landlords',
  'banks',
  'invoices',
  'payments',
  'transactions',
  'subscriptions',
  'users',
]

export async function resetDatabase() {
  await db.rawQuery(`TRUNCATE TABLE ${MUTABLE_TABLES.join(', ')} RESTART IDENTITY CASCADE`)
  await new AdminUserSeeder(db.connection()).run()
  await cache.clear()
  resetPaystackMock()
}

export async function createUser(
  role: IUserRole = 'buyer',
  overrides: Partial<User> & { password?: string } = {}
): Promise<User> {
  const n = nextSeq()
  const email = overrides.email ?? `${role}${n}@test.com`
  const phoneNumber = overrides.phoneNumber ?? `080${String(10000000 + n).slice(-8)}`

  return User.create({
    fullName: overrides.fullName ?? `Test ${role} ${n}`,
    email,
    phoneNumber,
    password: overrides.password ?? 'Password123!',
    role,
    authProvider: overrides.authProvider ?? 'email',
    emailVerified: overrides.emailVerified ?? true,
    hasCompletedProfile: overrides.hasCompletedProfile ?? false,
    hasCompletedRegistration: overrides.hasCompletedRegistration ?? true,
    buyerApproved: overrides.buyerApproved ?? true,
    phoneUpdatedAt:
      overrides.phoneUpdatedAt !== undefined ? overrides.phoneUpdatedAt : DateTime.now(),
    ...overrides,
  })
}

export async function loginAs(user: User): Promise<string> {
  const token = await AuthTokenService.generateAuthToken(user)
  return token.value!.release()
}

export async function getOtp(email: string): Promise<Otp | null> {
  const normalized = email.trim().toLowerCase()
  const user = await User.query().whereRaw('LOWER(email) = ?', [normalized]).first()
  if (!user) return null
  return Otp.findBy('userId', user.id)
}

export const SAMPLE_JPEG_BUFFER = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
  0x00, 0x48, 0x00, 0x00, 0xff, 0xd9,
])

export const SAMPLE_PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF')

export const SAMPLE_MP4_BUFFER = Buffer.from([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00,
])

export async function waitFor<T>(fn: () => Promise<T | null>, timeoutMs = 2000): Promise<T | null> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const result = await fn()
    if (result) return result
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return fn()
}

export async function getNigeriaLocationIds(): Promise<{ stateId: string; cityId: string }> {
  const city = await City.query().where('countryId', 161).orderBy('id', 'asc').first()
  if (city) {
    return { stateId: String(city.stateId), cityId: String(city.id) }
  }
  const state = await State.query().where('countryId', 161).orderBy('id', 'asc').firstOrFail()
  return { stateId: String(state.id), cityId: String(state.id) }
}

export async function createProperty(
  overrides: Omit<Partial<Property>, 'user'> & { user?: User; withFiles?: boolean } = {}
): Promise<Property> {
  const n = nextSeq()
  const { user, withFiles = true, ...propertyFields } = overrides
  const owner =
    user ??
    (propertyFields.userId
      ? await User.findOrFail(propertyFields.userId)
      : await createUser('landlord'))

  const { stateId, cityId } = await getNigeriaLocationIds()

  const property = await Property.create({
    userId: owner.id,
    title: propertyFields.title ?? `Test Property ${n}`,
    categoryId: propertyFields.categoryId ?? CATEGORY_IDS.SALE,
    type: propertyFields.type ?? 'House',
    bedrooms: propertyFields.bedrooms ?? 4,
    bathrooms: propertyFields.bathrooms ?? 4,
    toilets: propertyFields.toilets ?? 5,
    address: propertyFields.address ?? '12 Admiralty Way, Lekki',
    street: propertyFields.street ?? 'Admiralty Way',
    price: propertyFields.price ?? 1000000,
    currency: propertyFields.currency ?? 'NGN',
    append: propertyFields.append ?? 'outright',
    countryId: propertyFields.countryId ?? '161',
    stateId: propertyFields.stateId ?? stateId,
    cityId: propertyFields.cityId ?? cityId,
    description:
      propertyFields.description ?? 'Spacious four bedroom detached house in a prime location.',
    status: propertyFields.status ?? 'published',
    availability: propertyFields.availability ?? 'available',
    views: propertyFields.views ?? 0,
    defaultImageUrl:
      propertyFields.defaultImageUrl ?? `https://test-r2.local/property-${n}-1.jpg`,
    meta: propertyFields.meta,
  })

  if (withFiles) {
    await PropertyFile.createMany([
      {
        propertyId: property.id,
        fileName: `property-${n}-1.jpg`,
        fileUrl: `https://test-r2.local/property-${n}-1.jpg`,
        fileType: 'image',
        meta: JSON.stringify({ caption: 'Front View' }),
      },
      {
        propertyId: property.id,
        fileName: `property-${n}-2.jpg`,
        fileUrl: `https://test-r2.local/property-${n}-2.jpg`,
        fileType: 'image',
        meta: JSON.stringify({ caption: 'Living Room' }),
      },
    ])
  }

  return property
}

export async function createProduct(
  overrides: Omit<Partial<Product>, 'user'> & { user?: User; withFiles?: boolean } = {}
): Promise<Product> {
  const n = nextSeq()
  const { user, withFiles = true, ...productFields } = overrides
  const owner =
    user ??
    (productFields.userId
      ? await User.findOrFail(productFields.userId)
      : await createUser('landlord'))

  const { stateId, cityId } = await getNigeriaLocationIds()
  const categoryId = productFields.categoryId ?? CATEGORY_IDS.ELECTRONICS
  const subcategory =
    productFields.subcategoryId !== undefined
      ? null
      : await Subcategory.query().where('categoryId', categoryId).first()

  const product = await Product.create({
    userId: owner.id,
    title: productFields.title ?? `Test Product ${n}`,
    description:
      productFields.description ?? 'Brand new test product in factory sealed condition.',
    price: productFields.price ?? 40000,
    currency: productFields.currency ?? 'NGN',
    condition: productFields.condition ?? 'new',
    status: productFields.status ?? 'published',
    availability: productFields.availability ?? 'available',
    negotiable: productFields.negotiable ?? false,
    quantity: productFields.quantity ?? 5,
    views: productFields.views ?? 0,
    countryId: productFields.countryId ?? '161',
    stateId: productFields.stateId ?? stateId,
    cityId: productFields.cityId ?? cityId,
    address: productFields.address ?? '45 Allen Avenue, Ikeja',
    categoryId,
    subcategoryId:
      productFields.subcategoryId !== undefined
        ? productFields.subcategoryId
        : (subcategory?.id ?? null),
    defaultImageUrl:
      productFields.defaultImageUrl ?? `https://test-r2.local/product-${n}-1.jpg`,
    meta: productFields.meta ?? null,
    brand: productFields.brand ?? 'Samsung',
    model: productFields.model ?? 'Pro-X1',
    specifications: productFields.specifications ?? 'Standard test specification',
  })

  if (withFiles) {
    await ProductFile.createMany([
      {
        productId: product.id,
        fileName: `product-${n}-1.jpg`,
        fileUrl: `https://test-r2.local/product-${n}-1.jpg`,
        fileType: 'image',
        meta: JSON.stringify({ caption: 'Main View' }),
      },
      {
        productId: product.id,
        fileName: `product-${n}-2.jpg`,
        fileUrl: `https://test-r2.local/product-${n}-2.jpg`,
        fileType: 'image',
        meta: JSON.stringify({ caption: 'Side View' }),
      },
    ])
  }

  return product
}

export interface CreatePaidOrderOptions {
  client?: ApiClient
  buyer?: User
  vendor?: User
  affiliate?: User
  itemType?: 'property' | 'product'
  property?: Property
  product?: Product
  price?: number
  quantity?: number
  deliveryAddress?: string
}

export async function createPaidOrder(options: CreatePaidOrderOptions = {}): Promise<Order> {
  const client = options.client ?? new ApiClient()
  const itemType = options.itemType ?? (options.product ? 'product' : 'property')
  const vendor = options.vendor ?? (await createUser('landlord'))
  const buyer = options.buyer ?? (await createUser('buyer'))
  const token = await loginAs(buyer)

  let initPayload: Record<string, any>

  if (itemType === 'product') {
    const quantity = options.quantity ?? 1
    const product =
      options.product ??
      (await createProduct({
        user: vendor,
        ...(options.price !== undefined ? { price: options.price } : {}),
      }))
    const split = computeEscrowSplit(Number(product.price) * quantity, Boolean(options.affiliate))

    initPayload = {
      type: 'product_purchase',
      amount: split.total,
      callbackUrl: 'http://localhost:3000/verify?type=product_purchase',
      metadata: {
        productId: product.id,
        quantity,
        deliveryAddress: options.deliveryAddress ?? '10 Victoria Island, Lagos',
        fullName: buyer.fullName,
        email: buyer.email,
        phoneNumber: buyer.phoneNumber,
        ...(options.affiliate ? { affiliateId: options.affiliate.id } : {}),
      },
    }
  } else {
    const property =
      options.property ??
      (await createProperty({
        user: vendor,
        ...(options.price !== undefined ? { price: options.price } : {}),
      }))
    const split = computeEscrowSplit(Number(property.price), Boolean(options.affiliate))

    initPayload = {
      type: 'property_purchase',
      amount: split.total,
      callbackUrl: 'http://localhost:3000/verify?type=property_purchase',
      metadata: {
        propertyId: property.id,
        propertyTitle: property.title,
        currency: property.currency || 'NGN',
        fullName: buyer.fullName,
        email: buyer.email,
        phoneNumber: buyer.phoneNumber,
        ...(options.affiliate ? { affiliateId: options.affiliate.id } : {}),
      },
    }
  }

  const initRes = await client
    .post('/api/v1/transactions/initialize')
    .bearerToken(token)
    .json(initPayload)

  if (initRes.status() !== 200) {
    throw new Error(
      `createPaidOrder initialize failed (${initRes.status()}): ${JSON.stringify(initRes.body())}`
    )
  }

  const reference = initRes.body()?.data?.reference
  if (!reference) {
    throw new Error(`createPaidOrder missing reference in init response: ${JSON.stringify(initRes.body())}`)
  }

  const verifyRes = await client
    .post('/api/v1/transactions/verify')
    .bearerToken(token)
    .json({ reference })

  if (verifyRes.status() !== 200) {
    throw new Error(
      `createPaidOrder verify failed (${verifyRes.status()}): ${JSON.stringify(verifyRes.body())}`
    )
  }

  return Order.findByOrFail('paymentReference', reference)
}
