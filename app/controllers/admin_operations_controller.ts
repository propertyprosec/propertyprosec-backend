import { getErrorObject, getErrorStatus } from '#helpers/error'
import { parseJsonObject } from '#helpers/general'
import { resolveAdminPermissions, resolveAdminSubRole } from '#helpers/admin_permissions'
import AdminOverviewService from '#services/admin_overview'
import AdminAuditService from '#services/admin_audit'
import Property from '#models/property'
import Product from '#models/product'
import User from '#models/user'
import Transaction from '#models/transaction'
import Wallet from '#models/wallet'
import Invoice from '#models/invoice'
import CoInvestmentProject from '#models/co_investment_project'
import {
  resolveWithdrawalValidator,
  updateAdminRoleValidator,
  updateCoInvestmentStatusValidator,
  updateFeaturedOverrideValidator,
} from '#validators/admin_flexibility'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

export default class AdminOperationsController {
  async overview({ auth, bouncer, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'overview.view')

      const refresh = request.input('refresh') === 'true'
      const data = await AdminOverviewService.getOverview(refresh)

      return response.ok({
        success: true,
        message: 'Admin overview retrieved successfully',
        data: {
          ...data,
          currentAdmin: {
            id: auth.user!.id,
            adminRole: resolveAdminSubRole(auth.user!),
            permissions: resolveAdminPermissions(auth.user!),
          },
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async auditLogs({ auth, bouncer, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'audit_logs.view')

      const { page = 1, limit = 25, action, entityType, adminId, search } = request.qs()
      const data = await AdminAuditService.list({
        page: Number(page),
        limit: Number(limit),
        action,
        entityType,
        adminId,
        search,
      })

      return response.ok({
        success: true,
        message: 'Admin audit logs fetched successfully',
        data,
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async updateAdminRole(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'admins.manage')

      const targetUser = await User.findOrFail(params.userId)
      const payload = await request.validateUsing(updateAdminRoleValidator)
      const beforeState = {
        role: targetUser.role,
        adminRole: targetUser.adminRole,
        adminPermissions: targetUser.adminPermissions,
      }

      // Guard against locking out the sole super_admin
      if (
        targetUser.id === auth.user!.id &&
        ((payload.role && payload.role !== 'admin') ||
          (payload.adminRole && payload.adminRole !== 'super_admin'))
      ) {
        return response.badRequest({
          success: false,
          message: 'You cannot demote your own super_admin account.',
        })
      }

      if (payload.role !== undefined) {
        targetUser.role = payload.role
        if (payload.role !== 'admin') {
          targetUser.adminRole = null
          targetUser.adminPermissions = null
        } else if (!targetUser.adminRole && !payload.adminRole) {
          targetUser.adminRole = 'moderator'
        }
      }

      if (payload.adminRole !== undefined) {
        targetUser.adminRole = payload.adminRole
        if (payload.adminRole && targetUser.role !== 'admin') {
          targetUser.role = 'admin'
        }
      }

      if (payload.adminPermissions !== undefined) {
        targetUser.adminPermissions = payload.adminPermissions
          ? JSON.stringify(payload.adminPermissions)
          : null
      }

      await targetUser.save()

      await AdminAuditService.record({
        ctx,
        action: 'user.role_updated',
        entityType: 'user',
        entityId: targetUser.id,
        summary: `Updated ${targetUser.email} role to ${targetUser.role}${targetUser.adminRole ? ` (${targetUser.adminRole})` : ''}`,
        beforeState,
        afterState: {
          role: targetUser.role,
          adminRole: targetUser.adminRole,
          adminPermissions: targetUser.adminPermissions,
        },
      })

      return response.ok({
        success: true,
        message: 'User role & admin permissions updated successfully',
        data: {
          ...targetUser.toJSON(),
          resolvedAdminRole: resolveAdminSubRole(targetUser),
          resolvedAdminPermissions: resolveAdminPermissions(targetUser),
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async updatePropertyMerchandising(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'front_page.manage')

      const property = await Property.findOrFail(params.id)
      const payload = await request.validateUsing(updateFeaturedOverrideValidator)
      const beforeState = {
        featuredOverride: property.featuredOverride ?? null,
        featuredUntil: property.featuredUntil?.toISO?.() ?? null,
        meta: parseJsonObject(property.meta),
      }

      property.featuredOverride = payload.featuredOverride
      if (payload.featuredUntil !== undefined) {
        property.featuredUntil = payload.featuredUntil
          ? DateTime.fromISO(payload.featuredUntil)
          : null
      }

      if (payload.inspectionFee !== undefined) {
        const meta = parseJsonObject(property.meta)
        if (payload.inspectionFee === null || payload.inspectionFee <= 0) {
          delete meta.inspectionFee
        } else {
          meta.inspectionFee = payload.inspectionFee
        }
        property.meta = Object.keys(meta).length > 0 ? JSON.stringify(meta) : undefined
      }

      await property.save()

      await AdminAuditService.record({
        ctx,
        action: 'property.merchandising_updated',
        entityType: 'property',
        entityId: property.id,
        summary: `Updated merchandising on property "${property.title}" (featuredOverride=${property.featuredOverride ?? 'auto'})`,
        beforeState,
        afterState: {
          featuredOverride: property.featuredOverride ?? null,
          featuredUntil: property.featuredUntil?.toISO?.() ?? null,
          meta: parseJsonObject(property.meta),
        },
      })

      return response.ok({
        success: true,
        message: 'Property front-page & pricing overrides updated successfully',
        data: property.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async updateProductMerchandising(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'front_page.manage')

      const product = await Product.findOrFail(params.id)
      const payload = await request.validateUsing(updateFeaturedOverrideValidator)
      const beforeState = {
        featuredOverride: product.featuredOverride ?? null,
        featuredUntil: product.featuredUntil?.toISO?.() ?? null,
      }

      product.featuredOverride = payload.featuredOverride
      if (payload.featuredUntil !== undefined) {
        product.featuredUntil = payload.featuredUntil
          ? DateTime.fromISO(payload.featuredUntil)
          : null
      }
      await product.save()

      await AdminAuditService.record({
        ctx,
        action: 'product.merchandising_updated',
        entityType: 'product',
        entityId: product.id,
        summary: `Updated merchandising on product "${product.title}" (featuredOverride=${product.featuredOverride ?? 'auto'})`,
        beforeState,
        afterState: {
          featuredOverride: product.featuredOverride ?? null,
          featuredUntil: product.featuredUntil?.toISO?.() ?? null,
        },
      })

      return response.ok({
        success: true,
        message: 'Product front-page override updated successfully',
        data: product.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async listWithdrawals({ auth, bouncer, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'withdrawals.manage')

      const { page = 1, limit = 20, status, search } = request.qs()

      const query = Transaction.query()
        .where('reference', 'like', 'WDR-%')
        .preload('user', (u) =>
          u.select(
            'id',
            'fullName',
            'email',
            'phoneNumber',
            'bankName',
            'bankAccountNumber',
            'bankAccountName'
          )
        )
        .orderBy('createdAt', 'desc')

      if (status && status !== 'ALL') {
        query.where('status', String(status).toUpperCase())
      }
      if (search) {
        query.where((b) => {
          b.whereILike('reference', `%${search}%`)
            .orWhereILike('narration', `%${search}%`)
            .orWhereHas('user', (uq) =>
              uq.whereILike('full_name', `%${search}%`).orWhereILike('email', `%${search}%`)
            )
        })
      }

      const [withdrawals, statsRow] = await Promise.all([
        query.paginate(Number(page), Number(limit)),
        db
          .from('transactions')
          .where('reference', 'like', 'WDR-%')
          .select(
            db.raw("COUNT(*) FILTER (WHERE status = 'PENDING') as pending_count"),
            db.raw("COALESCE(SUM(amount) FILTER (WHERE status = 'PENDING'), 0) as pending_amount"),
            db.raw("COUNT(*) FILTER (WHERE status = 'SUCCESS') as paid_count"),
            db.raw("COALESCE(SUM(amount) FILTER (WHERE status = 'SUCCESS'), 0) as paid_amount"),
            db.raw("COUNT(*) FILTER (WHERE status IN ('FAIL', 'REFUNDED')) as rejected_count")
          )
          .first(),
      ])

      const json = withdrawals.toJSON()
      const items = json.data.map((tx: any) => ({
        ...tx,
        payoutDetails: parseJsonObject(tx.providerResponse),
      }))

      return response.ok({
        success: true,
        message: 'Affiliate withdrawal requests fetched successfully',
        data: {
          withdrawals: items,
          meta: json.meta,
          statistics: {
            pendingCount: Number(statsRow?.pending_count || 0),
            pendingAmount: Number(statsRow?.pending_amount || 0),
            paidCount: Number(statsRow?.paid_count || 0),
            paidAmount: Number(statsRow?.paid_amount || 0),
            rejectedCount: Number(statsRow?.rejected_count || 0),
          },
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async approveWithdrawal(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'withdrawals.manage')

      const payload = await request.validateUsing(resolveWithdrawalValidator)
      const tx = await Transaction.query()
        .where('id', params.id)
        .where('reference', 'like', 'WDR-%')
        .firstOrFail()

      if (tx.status !== 'PENDING') {
        return response.badRequest({
          success: false,
          message: `Withdrawal is already marked as ${tx.status}.`,
        })
      }

      const existingMeta = parseJsonObject(tx.providerResponse)
      tx.status = 'SUCCESS'
      tx.providerStatus = 'success'
      tx.providerResponse = JSON.stringify({
        ...existingMeta,
        approvedBy: auth.user!.id,
        approvedAt: DateTime.now().toISO(),
        transferReference: payload.transferReference ?? null,
        note: payload.note ?? null,
      })
      await tx.save()

      await AdminOverviewService.invalidateCache()
      await AdminAuditService.record({
        ctx,
        action: 'withdrawal.approved',
        entityType: 'transaction',
        entityId: tx.id,
        summary: `Approved affiliate withdrawal ${tx.reference} (${tx.currency} ${tx.amount})`,
        afterState: {
          status: tx.status,
          transferReference: payload.transferReference ?? null,
          note: payload.note ?? null,
        },
      })

      return response.ok({
        success: true,
        message: 'Withdrawal marked as paid successfully',
        data: tx.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async rejectWithdrawal(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'withdrawals.manage')

      const payload = await request.validateUsing(resolveWithdrawalValidator)

      const updatedTx = await db.transaction(async (trx) => {
        const tx = await Transaction.query({ client: trx })
          .where('id', params.id)
          .where('reference', 'like', 'WDR-%')
          .forUpdate()
          .firstOrFail()

        if (tx.status !== 'PENDING') {
          throw new Error(`Withdrawal is already marked as ${tx.status}.`)
        }

        const owner = await User.query({ client: trx }).where('id', tx.userId).first()
        const wallet = await Wallet.query({ client: trx })
          .where('userId', tx.userId)
          .where('type', owner?.role === 'affiliate' ? 'affiliate' : 'main')
          .forUpdate()
          .first()

        const refundAmount = Number(tx.amount || 0)
        if (wallet && refundAmount > 0) {
          wallet.balance = Number(wallet.balance || 0) + refundAmount
          wallet.totalSpent = Math.max(0, Number(wallet.totalSpent || 0) - refundAmount)
          await wallet.useTransaction(trx).save()
        }

        const existingMeta = parseJsonObject(tx.providerResponse)
        tx.status = 'REFUNDED'
        tx.providerStatus = 'reversed'
        tx.providerResponse = JSON.stringify({
          ...existingMeta,
          rejectedBy: auth.user!.id,
          rejectedAt: DateTime.now().toISO(),
          note: payload.note || 'Rejected by administrator and refunded to wallet',
        })
        await tx.useTransaction(trx).save()
        return tx
      })

      await AdminOverviewService.invalidateCache()
      await AdminAuditService.record({
        ctx,
        action: 'withdrawal.rejected',
        entityType: 'transaction',
        entityId: updatedTx.id,
        summary: `Rejected & refunded affiliate withdrawal ${updatedTx.reference} (${updatedTx.currency} ${updatedTx.amount})`,
        afterState: {
          status: updatedTx.status,
          note: payload.note ?? null,
        },
      })

      return response.ok({
        success: true,
        message: 'Withdrawal rejected and funds refunded to affiliate wallet',
        data: updatedTx.toJSON(),
      })
    } catch (error: any) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async listInvoices({ auth, bouncer, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'invoices.manage')

      const { page = 1, limit = 20, status } = request.qs()
      const query = Invoice.query()
        .preload('user', (u) => u.select('id', 'fullName', 'email', 'phoneNumber'))
        .preload('admin', (a) => a.select('id', 'fullName', 'email'))
        .orderBy('createdAt', 'desc')

      if (status === 'verified') {
        query.where('isVerified', true)
      } else if (status === 'pending') {
        query.where('isVerified', false)
      } else if (status === 'proof_submitted') {
        query.where('isVerified', false).whereRaw("meta LIKE '%proofUrl%'")
      }

      const invoices = await query.paginate(Number(page), Number(limit))
      const json = invoices.toJSON()
      json.data = json.data.map((inv: any) => ({
        ...inv,
        parsedMeta: parseJsonObject(inv.meta),
      }))

      return response.ok({
        success: true,
        message: 'Invoices fetched successfully',
        data: json,
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async listCoInvestments({ auth, bouncer, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'co_investments.manage')

      const { page = 1, limit = 20, status } = request.qs()
      const query = CoInvestmentProject.query()
        .preload('creator', (u) => u.select('id', 'fullName', 'email', 'role'))
        .preload('property', (p) => p.select('id', 'title', 'address', 'price'))
        .preload('shares', (s) => s.preload('investor', (u) => u.select('id', 'fullName', 'email')))
        .orderBy('createdAt', 'desc')

      if (status && status !== 'ALL') {
        query.where('status', String(status).toUpperCase())
      }

      const projects = await query.paginate(Number(page), Number(limit))
      return response.ok({
        success: true,
        message: 'Co-investment projects fetched successfully',
        data: projects.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async updateCoInvestmentStatus(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'co_investments.manage')

      const project = await CoInvestmentProject.findOrFail(params.id)
      const beforeState = project.toJSON()
      const payload = await request.validateUsing(updateCoInvestmentStatusValidator)

      project.status = payload.status as any
      if (payload.expectedRoiPercent !== undefined) {
        project.expectedRoiPercent = payload.expectedRoiPercent
      }
      if (payload.holdingPeriodMonths !== undefined) {
        project.holdingPeriodMonths = payload.holdingPeriodMonths
      }
      if (payload.titleVerified !== undefined) {
        project.titleVerified = payload.titleVerified
      }
      if (payload.reviewNote !== undefined) {
        project.reviewNote = payload.reviewNote
      }
      await project.save()
      await AdminOverviewService.invalidateCache()

      await AdminAuditService.record({
        ctx,
        action: 'co_investment.status_updated',
        entityType: 'co_investment_project',
        entityId: project.id,
        summary: `Updated co-investment "${project.title}" status to ${project.status}`,
        beforeState,
        afterState: project.toJSON(),
      })

      return response.ok({
        success: true,
        message: 'Co-investment project updated successfully',
        data: project.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }
}
