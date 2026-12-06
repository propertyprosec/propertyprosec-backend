import { getErrorObject, getErrorStatus } from '#helpers/error'
import {
  ADMIN_PERMISSIONS,
  ADMIN_SUB_ROLES,
  ROLE_DEFAULT_PERMISSIONS,
} from '#helpers/admin_permissions'
import PlatformSettingsService, { type PlatformSettingKey } from '#services/platform_settings'
import AdminAuditService from '#services/admin_audit'
import {
  updateBankSettingsValidator,
  updateCommissionSettingsValidator,
  updateEscrowSettingsValidator,
  updateInspectionSettingsValidator,
  updateLoanSettingsValidator,
  updatePropertyCatalogValidator,
} from '#validators/admin_flexibility'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'

export default class PlatformSettingsController {
  async publicConfig({ response }: HttpContext) {
    try {
      const [config, durationRows] = await Promise.all([
        PlatformSettingsService.getPublicConfig(),
        db
          .from('plans')
          .where('is_active', true)
          .distinct('duration')
          .orderBy('duration', 'asc')
          .catch(() => [{ duration: 1 }, { duration: 3 }, { duration: 6 }]),
      ])

      return response.ok({
        success: true,
        message: 'Public platform configuration retrieved successfully',
        data: {
          ...config,
          planDurations: durationRows.map((d: any) => Number(d.duration)),
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 500)).send(getErrorObject(error))
    }
  }

  async adminShow({ auth, bouncer, response }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const settings = await PlatformSettingsService.getAll(true)
      return response.ok({
        success: true,
        message: 'Platform settings retrieved successfully',
        data: {
          settings,
          rolesMetadata: {
            subRoles: ADMIN_SUB_ROLES,
            permissions: ADMIN_PERMISSIONS,
            roleDefaults: ROLE_DEFAULT_PERMISSIONS,
          },
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async adminUpdate(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'settings.manage')

      const section = params.section as PlatformSettingKey
      let validated: any

      switch (section) {
        case 'inspection':
          validated = await request.validateUsing(updateInspectionSettingsValidator)
          break
        case 'escrow':
          validated = await request.validateUsing(updateEscrowSettingsValidator)
          break
        case 'commissions':
          validated = await request.validateUsing(updateCommissionSettingsValidator)
          break
        case 'loans':
          validated = await request.validateUsing(updateLoanSettingsValidator)
          break
        case 'bank_details':
          validated = await request.validateUsing(updateBankSettingsValidator)
          break
        case 'property_catalog':
          validated = await request.validateUsing(updatePropertyCatalogValidator)
          break
        default:
          return response.badRequest({
            success: false,
            message:
              'Invalid settings section. Allowed: inspection, escrow, commissions, loans, bank_details, property_catalog',
          })
      }

      const { before, after } = await PlatformSettingsService.updateSection(
        section,
        validated,
        auth.user!.id
      )

      await AdminAuditService.record({
        ctx,
        action: `settings.${section}.updated`,
        entityType: 'platform_setting',
        entityId: section,
        summary: `Updated platform "${section}" configuration`,
        beforeState: before as Record<string, any>,
        afterState: after as Record<string, any>,
      })

      return response.ok({
        success: true,
        message: `Platform "${section}" settings updated successfully`,
        data: after,
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }
}
