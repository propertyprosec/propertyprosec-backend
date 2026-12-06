import Order from '#models/order'
import Product from '#models/product'
import Wallet from '#models/wallet'
import Transaction from '#models/transaction'
import PropertyPurchase from '#models/property_purchase'
import PaystackService from '#services/paystack'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import { nanoid } from 'nanoid'
import { ESCROW } from '#constants/escrow'
import PlatformSettingsService from '#services/platform_settings'

const FINAL = ['RELEASED', 'REFUNDED']

async function creditWallet(
  userId: string,
  type: 'main' | 'affiliate',
  amount: number,
  trx: any
) {
  let wallet = await Wallet.query({ client: trx })
    .where('userId', userId)
    .where('type', type)
    .forUpdate()
    .first()
  if (!wallet) {
    wallet = await Wallet.create(
      {
        userId,
        type,
        balance: 0,
        ledgerBalance: 0,
        totalBalance: 0,
        totalSpent: 0,
        currency: 'NGN',
      },
      { client: trx }
    )
  }
  wallet.balance = Number(wallet.balance) + amount
  wallet.totalBalance = Number(wallet.totalBalance) + amount
  await wallet.useTransaction(trx).save()
}

export default class EscrowService {
  static deadlines(daysOverride?: number) {
    const defaultDays =
      PlatformSettingsService.getSnapshot().escrow.channels.product.deliveryDays ||
      ESCROW.DELIVERY_DAYS
    return DateTime.now().plus({ days: daysOverride ?? defaultDays })
  }

  /** Pay the vendor (and the affiliate, if any). Idempotent. */
  static async release(orderId: string, resolution: string, by?: string, note?: string) {
    return db.transaction(async (trx) => {
      const order = await Order.query({ client: trx }).where('id', orderId).forUpdate().firstOrFail()
      if (FINAL.includes(order.status)) return order

      await creditWallet(order.vendorId, 'main', Number(order.vendorAmount), trx)

      if (order.affiliateId && Number(order.affiliateAmount) > 0) {
        await creditWallet(order.affiliateId, 'affiliate', Number(order.affiliateAmount), trx)
        await Transaction.create(
          {
            userId: order.affiliateId,
            transactionType: 'AFFILIATE',
            amount: Number(order.affiliateAmount),
            actualAmount: Number(order.affiliateAmount),
            type: order.itemType === 'property' ? 'property_purchase' : ('product_purchase' as any),
            isVerified: true,
            status: 'SUCCESS',
            date: DateTime.now().toISO(),
            currency: 'NGN',
            narration: `Affiliate commission: ${order.itemTitle || order.itemId}`,
            providerStatus: 'success',
            provider: 'PAYSTACK',
            reference: 'AFF-' + nanoid(),
            providerResponse: JSON.stringify({ orderId: order.id }),
          },
          { client: trx }
        )
      }

      await Transaction.create(
        {
          userId: order.vendorId,
          transactionType: 'ESCROW_RELEASE',
          amount: Number(order.vendorAmount),
          actualAmount: Number(order.vendorAmount),
          type: 'wallet:credit',
          isVerified: true,
          status: 'SUCCESS',
          date: DateTime.now().toISO(),
          currency: 'NGN',
          narration: `Escrow released: ${order.itemTitle || order.itemId}`,
          providerStatus: 'success',
          provider: 'PAYSTACK',
          reference: 'ESC-' + nanoid(),
          providerResponse: JSON.stringify({ orderId: order.id }),
        },
        { client: trx }
      )

      order.merge({
        status: 'RELEASED',
        resolvedAt: DateTime.now(),
        resolvedBy: by ?? null,
        resolution,
        resolutionNote: note ?? null,
      })
      await order.useTransaction(trx).save()

      if (order.itemType === 'property') {
        await PropertyPurchase.query({ client: trx })
          .where('transactionReference', order.paymentReference)
          .update({ purchaseStatus: 'COMPLETED' })
      }
      return order
    })
  }

  /** Refund the buyer through Paystack. Idempotent. */
  static async refund(orderId: string, resolution: string, by?: string, note?: string) {
    const order = await Order.findOrFail(orderId)
    if (FINAL.includes(order.status)) return order

    const res = await PaystackService.refundTransaction(order.paymentReference)
    if (!res || (res as any).status === false) {
      throw new Error('Paystack refund failed. Order left unchanged.')
    }

    order.merge({
      status: 'REFUNDED',
      resolvedAt: DateTime.now(),
      resolvedBy: by ?? null,
      resolution,
      resolutionNote: note ?? null,
    })
    await order.save()

    await Transaction.create({
      userId: order.buyerId,
      transactionType: 'REFUND',
      amount: Number(order.total),
      actualAmount: Number(order.total),
      type: 'wallet:credit',
      isVerified: true,
      status: 'REFUNDED',
      date: DateTime.now().toISO(),
      currency: 'NGN',
      narration: `Escrow refund: ${order.itemTitle || order.itemId}`,
      providerStatus: 'success',
      provider: 'PAYSTACK',
      reference: `REFUND-${order.paymentReference}`,
      providerResponse: JSON.stringify(res),
    })

    if (order.itemType === 'property') {
      await PropertyPurchase.query()
        .where('transactionReference', order.paymentReference)
        .update({ purchaseStatus: 'REFUNDED' })
      await db.from('properties').where('id', order.itemId).update({ availability: 'available' })
    } else if (order.itemType === 'product') {
      const product = await Product.find(order.itemId)
      if (product) {
        const match = (order.itemTitle || '').match(/\(x(\d+)\)$/)
        const qtyToRestore = match ? Number(match[1]) : 1
        product.quantity = Number(product.quantity || 0) + qtyToRestore
        if (product.quantity > 0) {
          product.availability = 'available'
        }
        await product.save()
      }
    }
    return order
  }

  /** Called by the scheduler (`node ace escrow:process`). */
  static async processExpired() {
    const now = DateTime.now().toSQL()!
    let released = 0
    let refunded = 0
    const errors: string[] = []

    // Delivered, buyer silent past feedback window -> pay vendor
    const toRelease = await Order.query()
      .where('status', 'DELIVERED')
      .whereNotNull('autoReleaseAt')
      .where('autoReleaseAt', '<=', now)
    for (const o of toRelease) {
      try {
        await this.release(o.id, 'auto_release', undefined, 'Feedback window elapsed')
        released++
      } catch (e: any) {
        errors.push(`${o.id}: ${e.message}`)
      }
    }

    // Never delivered by deadline -> refund buyer
    const toRefund = await Order.query()
      .where('status', 'IN_ESCROW')
      .where('deliveryDeadline', '<=', now)
    for (const o of toRefund) {
      try {
        await this.refund(o.id, 'deadline_refund', undefined, 'Vendor missed delivery deadline')
        refunded++
      } catch (e: any) {
        errors.push(`${o.id}: ${e.message}`)
      }
    }
    return { released, refunded, errors }
  }
}
