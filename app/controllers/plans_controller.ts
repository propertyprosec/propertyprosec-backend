import { getErrorObject, getErrorStatus } from '#helpers/error'
import Plan from '#models/plan'
import Subscription from '#models/subscription'
import User from '#models/user'
import {
  createPlanValidator,
  grantUserSubscriptionValidator,
  updatePlanAdminValidator,
} from '#validators/admin_flexibility'
import AdminAuditService from '#services/admin_audit'
import SubscriptionLifecycleService from '#services/subscription_lifecycle'
import type { HttpContext } from '@adonisjs/core/http'
import cache from '@adonisjs/cache/services/main'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

export default class PlansController {
  static async invalidatePlansCache() {
    try {
      const durations = await db
        .from('plans')
        .distinct('duration')
        .catch(() => [{ duration: 1 }, { duration: 3 }, { duration: 6 }, { duration: 12 }])
      const keys = new Set<string>(['plans', 'plans:1', 'plans:3', 'plans:6', 'plans:12'])
      for (const row of durations) {
        if (row?.duration !== undefined) {
          keys.add(`plans:${row.duration}`)
        }
      }
      await Promise.all(Array.from(keys).map((key) => cache.delete({ key }).catch(() => null)))
    } catch {
      // ignore cache driver errors
    }
  }

  async index({ auth, logger, response, request }: HttpContext) {
    const { duration, includeInactive } = request.qs()

    try {
      await auth.authenticate()
      const isAdmin = auth.user?.role === 'admin'
      const showInactive = isAdmin && (includeInactive === 'true' || includeInactive === '1')

      const fetchPlans = async () => {
        const query = Plan.query()
        if (!showInactive) {
          query.where('isActive', true)
        }
        if (duration) {
          query.where('duration', Number(duration))
        }
        const result = await query.orderBy('order', 'asc').orderBy('price', 'asc')
        return result.map((r) => r.toJSON())
      }

      const plans = showInactive
        ? await fetchPlans()
        : await cache
            .getOrSet({
              key: duration ? `plans:${duration}` : 'plans',
              factory: fetchPlans,
              ttl: '5m',
            })
            .catch(fetchPlans)

      const durationRows = await db
        .from('plans')
        .where('is_active', true)
        .distinct('duration')
        .orderBy('duration', 'asc')
        .catch(() => [{ duration: 1 }, { duration: 3 }, { duration: 6 }])

      logger.info('Plans fetched successfully', { duration })

      return response.ok({
        message: 'Plans fetched successfully',
        success: true,
        data: plans,
        availableDurations: durationRows.map((d: any) => Number(d.duration)),
      })
    } catch (error) {
      logger.error('Error fetching plans:', getErrorObject(error))
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  public async show({ response, params, auth }: HttpContext) {
    try {
      await auth.authenticate()
      const plan = await Plan.findOrFail(params.id)
      return response.ok({
        success: true,
        message: 'Plan fetched successfully',
        data: plan.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  public async adminIndex({ auth, bouncer, response }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const [plans, subCounts] = await Promise.all([
        Plan.query().orderBy('order', 'asc').orderBy('duration', 'asc'),
        db
          .from('subscriptions')
          .select('plan_id')
          .select(
            db.raw('COUNT(*) as total_subscribers'),
            db.raw('COUNT(*) FILTER (WHERE end_date > NOW()) as active_subscribers')
          )
          .groupBy('plan_id'),
      ])

      const statsMap = new Map<string, { total: number; active: number }>()
      for (const row of subCounts) {
        statsMap.set(String(row.plan_id), {
          total: Number(row.total_subscribers || 0),
          active: Number(row.active_subscribers || 0),
        })
      }

      const enriched = plans.map((plan) => {
        const json = plan.toJSON()
        const stats = statsMap.get(plan.id) || { total: 0, active: 0 }
        return {
          ...json,
          totalSubscribers: stats.total,
          activeSubscribers: stats.active,
        }
      })

      const distinctDurations = Array.from(new Set(plans.map((p) => Number(p.duration)))).sort(
        (a, b) => a - b
      )

      return response.ok({
        success: true,
        message: 'Admin subscription plans fetched successfully',
        data: {
          plans: enriched,
          durations: distinctDurations,
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  public async store(ctx: HttpContext) {
    const { auth, bouncer, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'plans.manage')

      const payload = await request.validateUsing(createPlanValidator)
      const normalizedName = payload.name.trim().toUpperCase()

      const existing = await Plan.query()
        .whereRaw('UPPER(name) = ?', [normalizedName])
        .where('duration', payload.duration)
        .first()

      if (existing) {
        return response.conflict({
          success: false,
          message: `A "${normalizedName}" plan with a ${payload.duration}-month duration already exists.`,
        })
      }

      const plan = await Plan.create({
        name: normalizedName,
        description: payload.description ?? null,
        price: payload.price,
        currency: payload.currency || 'NGN',
        duration: payload.duration,
        order: payload.order ?? 1,
        discountPercentage: payload.discountPercentage ?? 0,
        features: payload.features,
        postLimit: payload.postLimit ?? null,
        rankPriority: payload.rankPriority ?? 3,
        frontPageEligible: payload.frontPageEligible ?? false,
        allowVideo: payload.allowVideo ?? true,
        isPopular: payload.isPopular ?? false,
        isActive: payload.isActive ?? true,
      })

      await PlansController.invalidatePlansCache()
      await AdminAuditService.record({
        ctx,
        action: 'plan.created',
        entityType: 'plan',
        entityId: plan.id,
        summary: `Created ${plan.name} (${plan.duration}m) plan at ${plan.currency} ${plan.price}`,
        afterState: plan.toJSON(),
      })

      return response.created({
        success: true,
        message: 'Subscription plan created successfully',
        data: plan.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  public async update(ctx: HttpContext) {
    const { response, request, logger, params, auth, bouncer } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'plans.manage')

      const { id } = params
      const payload = await request.validateUsing(updatePlanAdminValidator)
      const plan = await Plan.findOrFail(id)
      const beforeState = plan.toJSON()

      const discountValue =
        payload.discountPercentage !== undefined ? payload.discountPercentage : payload.discount

      plan.merge({
        ...(payload.name !== undefined ? { name: payload.name.trim().toUpperCase() } : {}),
        ...(payload.description !== undefined ? { description: payload.description } : {}),
        ...(payload.price !== undefined ? { price: payload.price } : {}),
        ...(discountValue !== undefined
          ? { discountPercentage: discountValue ?? undefined }
          : {}),
        ...(payload.currency !== undefined ? { currency: payload.currency } : {}),
        ...(payload.duration !== undefined ? { duration: payload.duration } : {}),
        ...(payload.order !== undefined ? { order: payload.order } : {}),
        ...(payload.features !== undefined ? { features: payload.features } : {}),
        ...(payload.postLimit !== undefined ? { postLimit: payload.postLimit } : {}),
        ...(payload.rankPriority !== undefined ? { rankPriority: payload.rankPriority } : {}),
        ...(payload.frontPageEligible !== undefined
          ? { frontPageEligible: payload.frontPageEligible }
          : {}),
        ...(payload.allowVideo !== undefined ? { allowVideo: payload.allowVideo } : {}),
        ...(payload.isPopular !== undefined ? { isPopular: payload.isPopular } : {}),
        ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {}),
      })

      await plan.save()
      await plan.refresh()

      await PlansController.invalidatePlansCache()
      await AdminAuditService.record({
        ctx,
        action: 'plan.updated',
        entityType: 'plan',
        entityId: plan.id,
        summary: `Updated ${plan.name} (${plan.duration}m) plan`,
        beforeState,
        afterState: plan.toJSON(),
      })

      logger.info('Plan updated successfully', { id: plan.id })

      return response.ok({
        success: true,
        message: 'Subscription plan updated successfully',
        data: plan.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  public async destroy(ctx: HttpContext) {
    const { auth, bouncer, params, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'plans.manage')

      const plan = await Plan.findOrFail(params.id)
      const beforeState = plan.toJSON()

      const subCountRow = await Subscription.query().where('planId', plan.id).count('* as total').first()
      const totalSubs = Number(subCountRow?.$extras?.total || 0)

      if (totalSubs > 0) {
        plan.isActive = false
        await plan.save()
        await PlansController.invalidatePlansCache()

        await AdminAuditService.record({
          ctx,
          action: 'plan.deactivated',
          entityType: 'plan',
          entityId: plan.id,
          summary: `Deactivated ${plan.name} (${plan.duration}m) because ${totalSubs} subscription record(s) reference it`,
          beforeState,
          afterState: plan.toJSON(),
        })

        return response.ok({
          success: true,
          message: `Plan has ${totalSubs} historical subscription(s) and was deactivated instead of hard-deleted.`,
          data: { softDeactivated: true, plan: plan.toJSON() },
        })
      }

      await plan.delete()
      await PlansController.invalidatePlansCache()

      await AdminAuditService.record({
        ctx,
        action: 'plan.deleted',
        entityType: 'plan',
        entityId: params.id,
        summary: `Deleted ${beforeState.name} (${beforeState.duration}m) plan`,
        beforeState,
      })

      return response.ok({
        success: true,
        message: 'Subscription plan deleted successfully',
        data: { softDeactivated: false },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  public async grantUserSubscription(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'subscriptions.manage')

      const user = await User.findOrFail(params.userId)
      const payload = await request.validateUsing(grantUserSubscriptionValidator)
      const plan = await Plan.findOrFail(payload.planId)

      const months = payload.durationMonths ?? plan.duration ?? 1
      const startDate = DateTime.now()
      const endDate = startDate.plus({ months })

      const subscription = await Subscription.create({
        userId: user.id,
        planId: plan.id,
        startDate: startDate.toISO()!,
        endDate: endDate.toISO()!,
        meta: JSON.stringify({
          grantedByAdminId: auth.user!.id,
          note: payload.note || 'Granted manually by administrator',
        }),
      })

      user.subscriptionId = subscription.id
      user.subscriptionStatus = 'active'
      user.subscriptionStartDate = startDate.toISO()!
      user.subscriptionEndDate = endDate.toISO()!
      await user.save()

      await SubscriptionLifecycleService.restoreArchivedListings(user.id)

      await AdminAuditService.record({
        ctx,
        action: 'subscription.granted',
        entityType: 'user',
        entityId: user.id,
        summary: `Granted ${plan.name} (${months}m) subscription to ${user.email}`,
        afterState: {
          subscriptionId: subscription.id,
          planId: plan.id,
          planName: plan.name,
          endDate: endDate.toISO(),
          note: payload.note ?? null,
        },
      })

      return response.created({
        success: true,
        message: `Assigned ${plan.name} (${months} month${months > 1 ? 's' : ''}) subscription to ${user.fullName || user.email}`,
        data: subscription,
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }
}
