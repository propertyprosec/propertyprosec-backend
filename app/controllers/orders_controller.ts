import { getErrorObject } from '#helpers/error'
import Order from '#models/order'
import Property from '#models/property'
import EscrowService from '#services/escrow'
import PlatformSettingsService from '#services/platform_settings'
import AdminAuditService from '#services/admin_audit'
import { ESCROW } from '#constants/escrow'
import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import vine from '@vinejs/vine'

const feedbackValidator = vine.compile(
  vine.object({
    received: vine.boolean(),
    satisfied: vine.boolean().optional(),
    complaint: vine.string().trim().minLength(10).optional(),
  })
)

const noteValidator = vine.compile(
  vine.object({ note: vine.string().trim().optional() })
)

export default class OrdersController {
  private async enrichOrdersWithPropertyContext(orders: any[]) {
    const serializedOrders = orders.map((order) =>
      typeof order?.serialize === 'function'
        ? order.serialize()
        : typeof order?.toJSON === 'function'
          ? order.toJSON()
          : order
    )

    const propertyIds = Array.from(
      new Set(
        serializedOrders
          .filter((order) => order.itemType === 'property' && order.itemId)
          .map((order) => String(order.itemId))
      )
    )

    const propertyContextById = new Map<
      string,
      { propertyCategory: string | null; propertyType: string | null }
    >()

    if (propertyIds.length > 0) {
      const properties = await Property.query().whereIn('id', propertyIds).preload('category')
      for (const property of properties) {
        propertyContextById.set(property.id, {
          propertyCategory: property.category?.name ?? null,
          propertyType: property.type ?? null,
        })
      }
    }

    return serializedOrders.map((order) => {
      if (order.itemType !== 'property') {
        return {
          ...order,
          propertyCategory: null,
          propertyType: null,
        }
      }
      const context = propertyContextById.get(String(order.itemId))
      return {
        ...order,
        propertyCategory: context?.propertyCategory ?? null,
        propertyType: context?.propertyType ?? null,
      }
    })
  }

  /** GET /orders?role=buyer|vendor  (admin sees all; ?status= filters) */
  async index({ auth, request, response }: HttpContext) {
    try {
      const user = await auth.authenticate()
      const { page = 1, limit = 20, status, role } = request.qs()
      const q = Order.query()
        .preload('buyer', (b) => b.select('id', 'fullName', 'email', 'phoneNumber'))
        .preload('vendor', (v) => v.select('id', 'fullName', 'email', 'phoneNumber'))

      if (user.role !== 'admin') {
        if (role === 'vendor') q.where('vendorId', user.id)
        else if (role === 'buyer') q.where('buyerId', user.id)
        else q.where((b) => b.where('buyerId', user.id).orWhere('vendorId', user.id))
      }
      if (status) q.where('status', status)

      const orders = await q.orderBy('createdAt', 'desc').paginate(page, limit)
      const json = orders.serialize()
      json.data = await this.enrichOrdersWithPropertyContext(json.data)
      // vendor only sees buyer contact details for orders that are in escrow or later
      return response.ok({ success: true, data: json })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async show({ auth, params, response }: HttpContext) {
    try {
      const user = await auth.authenticate()
      const order = await Order.findOrFail(params.id)
      if (user.role !== 'admin' && order.buyerId !== user.id && order.vendorId !== user.id) {
        return response.forbidden({ success: false, message: 'Not allowed' })
      }
      const [enriched] = await this.enrichOrdersWithPropertyContext([order.serialize()])
      return response.ok({ success: true, data: enriched })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  /** PATCH /orders/:id/delivered  (vendor) */
  async markDelivered({ auth, params, response }: HttpContext) {
    try {
      const user = await auth.authenticate()
      const order = await Order.findOrFail(params.id)
      if (order.vendorId !== user.id) {
        return response.forbidden({ success: false, message: 'Only the vendor can do this' })
      }
      if (order.status !== 'IN_ESCROW') {
        return response.badRequest({ success: false, message: `Order is ${order.status}` })
      }
      if (order.deliveryDeadline && order.deliveryDeadline <= DateTime.now()) {
        return response.badRequest({
          success: false,
          message: 'Cannot mark as delivered after delivery deadline has passed',
        })
      }
      const settings = await PlatformSettingsService.getAll()
      const channelKey = order.itemType === 'product' ? 'product' : 'house_sale'
      const feedbackDays =
        settings.escrow.channels[channelKey]?.feedbackDays ?? ESCROW.FEEDBACK_DAYS
      order.merge({
        status: 'DELIVERED',
        deliveredAt: DateTime.now(),
        autoReleaseAt: DateTime.now().plus({ days: feedbackDays }),
      })
      await order.save()
      return response.ok({ success: true, message: 'Marked as delivered', data: order })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  /**
   * PATCH /orders/:id/feedback  (buyer)
   * received && satisfied  -> funds released to vendor
   * otherwise              -> DISPUTED, admin decides
   */
  async feedback({ auth, params, request, response }: HttpContext) {
    try {
      const user = await auth.authenticate()
      const payload = await request.validateUsing(feedbackValidator)
      const order = await Order.findOrFail(params.id)
      if (order.buyerId !== user.id) {
        return response.forbidden({ success: false, message: 'Only the buyer can do this' })
      }
      if (!['IN_ESCROW', 'DELIVERED'].includes(order.status)) {
        return response.badRequest({ success: false, message: `Order is ${order.status}` })
      }

      const happy = payload.received && payload.satisfied === true
      if (!happy && !payload.complaint) {
        return response.badRequest({
          success: false,
          message: 'Please describe the problem in the complaint box (min 10 characters).',
        })
      }

      order.merge({
        buyerReceived: payload.received,
        buyerSatisfied: payload.satisfied ?? null,
        complaint: payload.complaint ?? null,
        feedbackAt: DateTime.now(),
      })

      if (happy) {
        await order.save()
        const released = await EscrowService.release(order.id, 'buyer_confirmed', user.id)
        return response.ok({ success: true, message: 'Thanks! Vendor has been paid.', data: released })
      }

      order.status = 'DISPUTED'
      order.autoReleaseAt = null // stop auto-release
      await order.save()
      return response.ok({
        success: true,
        message: 'Complaint submitted. Prosec will review and decide.',
        data: order,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  // ---- admin ----
  private async adminOrder({ auth, params, bouncer }: HttpContext) {
    await auth.authenticate()
    await bouncer.with('UserPolicy').authorize('isAdmin')
    return Order.findOrFail(params.id)
  }

  /** PATCH /orders/:id/admin/pay */
  async adminPay(ctx: HttpContext) {
    try {
      const order = await this.adminOrder(ctx)
      const { note } = await ctx.request.validateUsing(noteValidator)
      const result = await EscrowService.release(order.id, 'admin_pay', ctx.auth.user!.id, note)
      await AdminAuditService.record({
        ctx,
        action: 'escrow.released',
        entityType: 'order',
        entityId: order.id,
        summary: `Released escrow payout for order ${order.id} (${order.itemTitle || order.itemType})`,
        afterState: { status: 'RELEASED', note: note ?? null },
      })
      return ctx.response.ok({ success: true, message: 'Vendor paid', data: result })
    } catch (error) {
      return ctx.response.badRequest(getErrorObject(error))
    }
  }

  /** PATCH /orders/:id/admin/withhold  ("don't pay vendor", funds stay held) */
  async adminWithhold(ctx: HttpContext) {
    try {
      const order = await this.adminOrder(ctx)
      const { note } = await ctx.request.validateUsing(noteValidator)
      if (['RELEASED', 'REFUNDED'].includes(order.status)) {
        return ctx.response.badRequest({ success: false, message: `Order is ${order.status}` })
      }
      order.merge({
        status: 'WITHHELD',
        autoReleaseAt: null,
        resolvedBy: ctx.auth.user!.id,
        resolutionNote: note ?? null,
      })
      await order.save()
      await AdminAuditService.record({
        ctx,
        action: 'escrow.withheld',
        entityType: 'order',
        entityId: order.id,
        summary: `Withheld escrow payout for order ${order.id}`,
        afterState: { status: 'WITHHELD', note: note ?? null },
      })
      return ctx.response.ok({ success: true, message: 'Payout withheld', data: order })
    } catch (error) {
      return ctx.response.badRequest(getErrorObject(error))
    }
  }

  /** PATCH /orders/:id/admin/refund */
  async adminRefund(ctx: HttpContext) {
    try {
      const order = await this.adminOrder(ctx)
      const { note } = await ctx.request.validateUsing(noteValidator)
      const result = await EscrowService.refund(order.id, 'admin_refund', ctx.auth.user!.id, note)
      await AdminAuditService.record({
        ctx,
        action: 'escrow.refunded',
        entityType: 'order',
        entityId: order.id,
        summary: `Refunded buyer for escrow order ${order.id}`,
        afterState: { status: 'REFUNDED', note: note ?? null },
      })
      return ctx.response.ok({ success: true, message: 'Buyer refunded', data: result })
    } catch (error) {
      return ctx.response.badRequest(getErrorObject(error))
    }
  }
}
