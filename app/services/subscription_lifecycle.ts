import Plan from '#models/plan'
import Product from '#models/product'
import Property from '#models/property'
import User from '#models/user'
import { DateTime } from 'luxon'

function parseMeta(meta?: string | null): Record<string, any> {
  if (!meta) return {}
  try {
    const parsed = JSON.parse(meta)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function parseEndDate(raw?: string | null): DateTime | null {
  if (!raw) return null
  const iso = DateTime.fromISO(String(raw))
  if (iso.isValid) return iso
  const jsDate = new Date(String(raw))
  if (!Number.isNaN(jsDate.getTime())) {
    return DateTime.fromJSDate(jsDate)
  }
  return null
}

export default class SubscriptionLifecycleService {
  static getPostLimit(planOrName?: any): number {
    if (planOrName && typeof planOrName === 'object') {
      if (planOrName.postLimit === null) {
        return Infinity
      }
      if (typeof planOrName.postLimit === 'number' && Number.isFinite(planOrName.postLimit)) {
        return planOrName.postLimit
      }
      planOrName = planOrName.name
    }

    switch (String(planOrName || '').toUpperCase()) {
      case 'FREE':
        return 5
      case 'GOLD':
        return 30
      case 'SILVER':
      case 'PLATINUM':
        return 70
      case 'BRONZE':
      case 'UNLIMITED':
        return Infinity
      default:
        return 5
    }
  }

  static async resolveEffectivePostLimit(plan?: any): Promise<number> {
    if (plan && typeof plan === 'object') {
      return this.getPostLimit(plan)
    }
    try {
      const freePlan = await Plan.query()
        .whereRaw("UPPER(name) = 'FREE'")
        .where('isActive', true)
        .orderBy('duration', 'asc')
        .first()
      if (freePlan) {
        return this.getPostLimit(freePlan)
      }
    } catch {
      // fall back to default 5
    }
    return 5
  }

  static canUploadVideo(plan?: any, isSubscribed = false): boolean {
    if (plan && typeof plan === 'object' && typeof plan.allowVideo === 'boolean') {
      return plan.allowVideo
    }
    return isSubscribed
  }

  private static lastSweepAt = 0
  private static sweepInFlight = false
  private static readonly SWEEP_TTL_MS = 5 * 60 * 1000

  /**
   * Non-blocking throttled sweep for listing read paths so GET requests never stall.
   */
  static maybeProcessExpiredSubscriptions() {
    const nowMs = Date.now()
    if (this.sweepInFlight || nowMs - this.lastSweepAt < this.SWEEP_TTL_MS) {
      return
    }
    this.sweepInFlight = true
    this.lastSweepAt = nowMs
    void this.processExpiredSubscriptions()
      .catch(() => {})
      .finally(() => {
        this.sweepInFlight = false
      })
  }

  static async processExpiredSubscriptions(userId?: string) {
    const now = DateTime.now()
    const query = User.query()
      .where('subscriptionStatus', 'active')
      .whereNotNull('subscriptionEndDate')
      .where('subscriptionEndDate', '<=', now.toISO()!)

    if (userId) {
      query.where('id', userId)
    }

    const users = await query
    let expiredUsers = 0
    let archivedListings = 0

    for (const user of users) {
      const endDate = parseEndDate(user.subscriptionEndDate)
      if (!endDate || endDate > now) {
        continue
      }

      user.subscriptionStatus = 'inactive'
      await user.save()
      expiredUsers++

      const [properties, products] = await Promise.all([
        Property.query()
          .where('userId', user.id)
          .whereIn('status', ['published', 'pending'])
          .where('availability', '!=', 'sold'),
        Product.query()
          .where('userId', user.id)
          .whereIn('status', ['published', 'pending'])
          .where('availability', '!=', 'sold'),
      ])

      for (const property of properties) {
        const meta = parseMeta(property.meta)
        property.meta = JSON.stringify({
          ...meta,
          archivedBySubscription: true,
          previousStatus: property.status,
          archivedAt: now.toISO(),
        })
        property.status = 'closed'
        await property.save()
        archivedListings++
      }

      for (const product of products) {
        const meta = parseMeta(product.meta)
        product.meta = JSON.stringify({
          ...meta,
          archivedBySubscription: true,
          previousStatus: product.status,
          archivedAt: now.toISO(),
        })
        product.status = 'closed'
        await product.save()
        archivedListings++
      }
    }

    return { expiredUsers, archivedListings }
  }

  static async restoreArchivedListings(userId: string) {
    const [properties, products] = await Promise.all([
      Property.query().where('userId', userId).where('status', 'closed'),
      Product.query().where('userId', userId).where('status', 'closed'),
    ])

    let restoredCount = 0

    for (const property of properties) {
      const meta = parseMeta(property.meta)
      if (meta.archivedBySubscription === true) {
        const previousStatus = meta.previousStatus || 'published'
        const { archivedBySubscription: _, previousStatus: __, archivedAt: ___, ...restMeta } =
          meta
        property.status = previousStatus
        property.meta = (Object.keys(restMeta).length ? JSON.stringify(restMeta) : null) as any
        await property.save()
        restoredCount++
      }
    }

    for (const product of products) {
      const meta = parseMeta(product.meta)
      if (meta.archivedBySubscription === true) {
        const previousStatus = meta.previousStatus || 'published'
        const { archivedBySubscription: _, previousStatus: __, archivedAt: ___, ...restMeta } =
          meta
        product.status = previousStatus
        product.meta = Object.keys(restMeta).length ? JSON.stringify(restMeta) : null
        await product.save()
        restoredCount++
      }
    }

    return { restoredCount }
  }
}
