import { BaseSeeder } from '@adonisjs/lucid/seeders'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import User from '#models/user'
import Property from '#models/property'
import Product from '#models/product'
import Order from '#models/order'
import { CATEGORY_IDS } from './Acategory_seeder.js'

/**
 * Demo/test data: vendors, buyers, an affiliate, property listings (sale / rent / land),
 * products and escrow orders in every status.
 * Idempotent: safe to re-run. Login password for all demo users: Demo12345$
 *
 * Run only this seeder: node ace db:seed --files database/seeders/zz_demo_data_seeder.ts
 */
const PASSWORD = 'Demo12345$'
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export default class DemoDataSeeder extends BaseSeeder {
  private async upsertUser(email: string, fullName: string, role: any, extra: Record<string, any> = {}) {
    return User.updateOrCreate(
      { email },
      {
        fullName,
        password: PASSWORD,
        role,
        emailVerified: true,
        isVerified: true,
        hasCompletedProfile: true,
        hasCompletedRegistration: true,
        authProvider: 'email',
        phoneNumber: '08012345678',
        buyerApproved: role === 'buyer',
        ...extra,
      }
    )
  }

  async run() {
    // ---- Location (uses whatever the location seeders loaded; prefers Nigeria / Lagos) ----
    const country =
      (await db.from('countries').whereILike('name', 'nigeria').first()) ||
      (await db.from('countries').first())
    const state =
      (country && (await db.from('states').where('country_id', country.id).whereILike('name', 'lagos%').first())) ||
      (await db.from('states').first())
    const city = state ? await db.from('cities').where('state_id', state.id).first() : null
    if (!country || !state) {
      console.log('Demo seed skipped: run the country/state/city seeders first (pnpm seed).')
      return
    }
    const loc = { countryId: country.id, stateId: state.id, cityId: city?.id ?? null }

    // ---- Users ----
    const vendorA = await this.upsertUser('demo.vendor1@prosec.test', 'Adaeze Okafor', 'landlord')
    const vendorB = await this.upsertUser('demo.vendor2@prosec.test', 'Tunde Bakare', 'developer')
    const buyer1 = await this.upsertUser('demo.buyer1@prosec.test', 'Chinedu Eze', 'buyer')
    const buyer2 = await this.upsertUser('demo.buyer2@prosec.test', 'Fatima Bello', 'buyer')
    const buyer3 = await this.upsertUser('demo.buyer3@prosec.test', 'Emeka Nwosu', 'buyer', { buyerApproved: false })
    const affiliate = await this.upsertUser('demo.affiliate@prosec.test', 'Ngozi Affiliate', 'affiliate')

    // ---- Properties ----
    const propertySeeds = [
      { key: 'house_sale', title: '4 Bedroom Detached Duplex, Lekki Phase 1', type: 'House', cat: CATEGORY_IDS.SALE, beds: 4, baths: 4, toilets: 5, price: 185_000_000, status: 'published', user: vendorA },
      { key: 'apartment_sale', title: 'Luxury 3 Bedroom Apartment, Victoria Island', type: 'Apartment', cat: CATEGORY_IDS.SALE, beds: 3, baths: 3, toilets: 4, price: 95_000_000, status: 'published', user: vendorB, affiliate: affiliate },
      { key: 'land_sale', title: '600sqm Dry Land, Ibeju-Lekki', type: 'Land', cat: CATEGORY_IDS.SALE, beds: 0, baths: 0, toilets: 0, price: 28_000_000, status: 'published', user: vendorB },
      { key: 'rent_flat', title: '2 Bedroom Flat for Rent, Yaba', type: 'Apartment', cat: CATEGORY_IDS.RENT, beds: 2, baths: 2, toilets: 3, price: 2_500_000, append: 'per year', status: 'published', user: vendorA },
      { key: 'rent_office', title: 'Open-plan Office Space, Ikeja GRA', type: 'Office', cat: CATEGORY_IDS.RENT, beds: 0, baths: 2, toilets: 2, price: 6_000_000, append: 'per year', status: 'published', user: vendorB, affiliate: affiliate },
      { key: 'shortlet', title: 'Serviced Shortlet Studio, Ikoyi', type: 'Apartment', cat: CATEGORY_IDS.SHORTLET, beds: 1, baths: 1, toilets: 2, price: 120_000, append: 'per night', status: 'published', user: vendorA },
      { key: 'pending_house', title: '5 Bedroom Terrace (Awaiting Approval), Ajah', type: 'House', cat: CATEGORY_IDS.SALE, beds: 5, baths: 5, toilets: 6, price: 120_000_000, status: 'pending', user: vendorA },
      { key: 'draft_land', title: 'Half Plot Land (Draft), Epe', type: 'Land', cat: CATEGORY_IDS.SALE, beds: 0, baths: 0, toilets: 0, price: 9_500_000, status: 'draft', user: vendorB },
      { key: 'rejected_shop', title: 'Shop Space (Rejected), Balogun Market', type: 'Shop', cat: CATEGORY_IDS.RENT, beds: 0, baths: 1, toilets: 1, price: 1_800_000, append: 'per year', status: 'rejected', user: vendorA },
    ]

    const properties: Record<string, Property> = {}
    for (const p of propertySeeds) {
      const existing = await Property.query().where('title', p.title).first()
      properties[p.key] =
        existing ||
        (await Property.create({
          userId: p.user.id,
          title: p.title,
          categoryId: p.cat,
          type: p.type,
          bedrooms: p.beds,
          bathrooms: p.baths,
          toilets: p.toilets,
          address: `${p.title.split(',').pop()?.trim()}, ${state.name}`,
          street: 'Demo Street',
          price: p.price,
          currency: 'NGN',
          append: (p as any).append,
          description: `Demo listing: ${p.title}. Seeded for testing purposes.`,
          status: p.status as any,
          availability: 'available',
          affiliateId: (p as any).affiliate?.id,
          views: 0,
          ...loc,
        } as any))
    }

    // ---- Products ----
    const productSeeds = [
      { key: 'laptop', title: 'MacBook Pro 14" M3 (Brand New)', cat: CATEGORY_IDS.PHONES_COMPUTERS, price: 2_350_000, condition: 'new', brand: 'Apple', model: 'MacBook Pro 14', status: 'published', user: vendorA, affiliate: affiliate },
      { key: 'phone', title: 'iPhone 14 Pro 256GB (Used)', cat: CATEGORY_IDS.PHONES_COMPUTERS, price: 780_000, condition: 'used', brand: 'Apple', model: 'iPhone 14 Pro', status: 'published', user: vendorB },
      { key: 'sofa', title: 'L-Shaped Leather Sofa', cat: CATEGORY_IDS.FURNITURE, price: 450_000, condition: 'new', status: 'published', user: vendorA },
      { key: 'car', title: '2019 Toyota Camry SE (Foreign Used)', cat: CATEGORY_IDS.VEHICLES, price: 14_500_000, condition: 'used', brand: 'Toyota', model: 'Camry', status: 'published', user: vendorB },
      { key: 'cement', title: 'Dangote Cement 50kg (100 bags)', cat: CATEGORY_IDS.CONSTRUCTION, price: 950_000, condition: 'new', brand: 'Dangote', status: 'published', user: vendorB, qty: 100 },
      { key: 'generator', title: '10kVA Soundproof Generator', cat: CATEGORY_IDS.MACHINERY, price: 1_900_000, condition: 'new', brand: 'Perkins', status: 'pending', user: vendorA },
      { key: 'dress', title: 'Ankara Evening Gown (Draft)', cat: CATEGORY_IDS.FASHION, price: 35_000, condition: 'new', status: 'draft', user: vendorA },
    ]

    const products: Record<string, Product> = {}
    for (const p of productSeeds) {
      const existing = await Product.query().where('title', p.title).first()
      products[p.key] =
        existing ||
        (await Product.create({
          userId: p.user.id,
          title: p.title,
          description: `Demo product: ${p.title}. Seeded for testing purposes.`,
          categoryId: p.cat,
          price: p.price,
          currency: 'NGN',
          condition: p.condition as any,
          brand: (p as any).brand ?? null,
          model: (p as any).model ?? null,
          status: p.status as any,
          negotiable: true,
          quantity: (p as any).qty ?? 1,
          availability: 'available',
          affiliateId: (p as any).affiliate?.id ?? null,
          views: 0,
          address: `Demo Street, ${state.name}`,
          ...loc,
        } as any))
    }

    // ---- Escrow orders (one per status, across properties & products, with/without affiliate) ----
    const now = DateTime.now()
    type OrderSeed = {
      ref: string
      itemType: 'property' | 'product'
      item: Property | Product
      buyer: User
      status: Order['status']
      daysAgo: number
      affiliate?: User
      extra?: Partial<Record<keyof Order, any>>
    }

    const orderSeeds: OrderSeed[] = [
      { ref: 'DEMO-ORD-001', itemType: 'product', item: products.laptop, buyer: buyer1, status: 'IN_ESCROW', daysAgo: 1, affiliate },
      { ref: 'DEMO-ORD-002', itemType: 'property', item: properties.rent_flat, buyer: buyer2, status: 'IN_ESCROW', daysAgo: 2 },
      { ref: 'DEMO-ORD-003', itemType: 'product', item: products.phone, buyer: buyer1, status: 'DELIVERED', daysAgo: 5, extra: { deliveredAt: now.minus({ days: 1 }), autoReleaseAt: now.plus({ days: 2 }) } },
      { ref: 'DEMO-ORD-004', itemType: 'property', item: properties.apartment_sale, buyer: buyer2, status: 'DISPUTED', daysAgo: 8, affiliate, extra: { deliveredAt: now.minus({ days: 3 }), buyerReceived: false, buyerSatisfied: false, complaint: 'Property documents do not match the listing.', feedbackAt: now.minus({ days: 2 }) } },
      { ref: 'DEMO-ORD-005', itemType: 'product', item: products.car, buyer: buyer3, status: 'WITHHELD', daysAgo: 10, extra: { deliveredAt: now.minus({ days: 5 }), complaint: 'Vehicle papers under review.', resolutionNote: 'Withheld pending verification.' } },
      { ref: 'DEMO-ORD-006', itemType: 'property', item: properties.house_sale, buyer: buyer1, status: 'RELEASED', daysAgo: 20, extra: { deliveredAt: now.minus({ days: 15 }), buyerReceived: true, buyerSatisfied: true, feedbackAt: now.minus({ days: 14 }), resolvedAt: now.minus({ days: 14 }), resolution: 'buyer_confirmed' } },
      { ref: 'DEMO-ORD-007', itemType: 'property', item: properties.rent_office, buyer: buyer2, status: 'RELEASED', daysAgo: 35, affiliate, extra: { deliveredAt: now.minus({ days: 30 }), resolvedAt: now.minus({ days: 26 }), resolution: 'auto_release' } },
      { ref: 'DEMO-ORD-008', itemType: 'property', item: properties.land_sale, buyer: buyer1, status: 'RELEASED', daysAgo: 45, extra: { deliveredAt: now.minus({ days: 40 }), buyerReceived: true, buyerSatisfied: true, resolvedAt: now.minus({ days: 38 }), resolution: 'buyer_confirmed' } },
      { ref: 'DEMO-ORD-009', itemType: 'product', item: products.sofa, buyer: buyer2, status: 'REFUNDED', daysAgo: 18, extra: { deliveredAt: now.minus({ days: 12 }), buyerReceived: true, buyerSatisfied: false, complaint: 'Item arrived damaged.', resolvedAt: now.minus({ days: 9 }), resolution: 'admin_refund', resolutionNote: 'Refund approved after review.' } },
      { ref: 'DEMO-ORD-010', itemType: 'product', item: products.cement, buyer: buyer1, status: 'REFUNDED', daysAgo: 25, extra: { resolvedAt: now.minus({ days: 10 }), resolution: 'deadline_refund', resolutionNote: 'Vendor missed delivery deadline.' } },
      { ref: 'DEMO-ORD-011', itemType: 'property', item: properties.shortlet, buyer: buyer2, status: 'IN_ESCROW', daysAgo: 0 },
    ]

    for (const o of orderSeeds) {
      if (await Order.findBy('paymentReference', o.ref)) continue
      const price = Number(o.item.price)
      const hasAffiliate = !!o.affiliate
      const vat = round2(price * 0.075)
      const platformFee = round2(price * 0.1)
      const affiliateAmount = hasAffiliate ? round2(price * 0.025) : 0
      const created = now.minus({ days: o.daysAgo })

      const order = await Order.create({
        buyerId: o.buyer.id,
        vendorId: o.item.userId,
        affiliateId: o.affiliate?.id ?? null,
        itemType: o.itemType,
        itemId: o.item.id,
        itemTitle: o.item.title,
        currency: 'NGN',
        price,
        vat,
        total: round2(price + vat),
        platformFee,
        vendorAmount: round2(price - platformFee),
        affiliateAmount,
        status: o.status,
        paymentReference: o.ref,
        buyerName: o.buyer.fullName,
        buyerEmail: o.buyer.email,
        buyerPhone: o.buyer.phoneNumber,
        deliveryAddress: '12 Demo Close, Lagos',
        deliveryDeadline: created.plus({ days: 7 }),
        autoReleaseAt: null,
        deliveredAt: null,
        buyerReceived: null,
        buyerSatisfied: null,
        complaint: null,
        feedbackAt: null,
        resolvedAt: null,
        resolvedBy: null,
        resolution: null,
        resolutionNote: null,
        ...(o.extra as any),
      })
      order.createdAt = created
      await order.save()
    }

    console.log('Demo data seeded. Users: demo.{vendor1,vendor2,buyer1,buyer2,buyer3,affiliate}@prosec.test / ' + PASSWORD)
  }
}
