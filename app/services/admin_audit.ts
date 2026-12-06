import AdminAuditLog from '#models/admin_audit_log'
import type User from '#models/user'
import type { HttpContext } from '@adonisjs/core/http'

export interface AuditRecordInput {
  ctx?: HttpContext
  admin?: User | null
  action: string
  entityType?: string | null
  entityId?: string | null
  summary?: string | null
  beforeState?: Record<string, any> | null
  afterState?: Record<string, any> | null
}

export default class AdminAuditService {
  static async record(input: AuditRecordInput): Promise<void> {
    try {
      const admin = input.admin ?? input.ctx?.auth?.user ?? null
      const ipAddress = input.ctx?.request?.ip?.() ?? null

      await AdminAuditLog.create({
        adminId: admin?.id ?? null,
        adminEmail: admin?.email ?? null,
        action: input.action,
        entityType: input.entityType ?? null,
        entityId: input.entityId ? String(input.entityId) : null,
        summary: input.summary ?? null,
        beforeState: input.beforeState ?? null,
        afterState: input.afterState ?? null,
        ipAddress,
      })
    } catch (error) {
      // Never block business operations if audit logging encounters a transient or schema error
      console.error('AdminAuditService.record failed:', error)
    }
  }

  static async list(params: {
    page?: number
    limit?: number
    action?: string
    entityType?: string
    adminId?: string
    search?: string
  }) {
    const page = Math.max(1, Number(params.page) || 1)
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 25))

    const query = AdminAuditLog.query()
      .preload('admin', (q) => q.select('id', 'fullName', 'email', 'adminRole'))
      .orderBy('createdAt', 'desc')

    if (params.action) {
      query.where('action', params.action)
    }
    if (params.entityType) {
      query.where('entityType', params.entityType)
    }
    if (params.adminId) {
      query.where('adminId', params.adminId)
    }
    if (params.search) {
      const term = `%${params.search}%`
      query.where((builder) => {
        builder
          .whereILike('action', term)
          .orWhereILike('summary', term)
          .orWhereILike('admin_email', term)
          .orWhereILike('entity_type', term)
          .orWhereILike('entity_id', term)
      })
    }

    const result = await query.paginate(page, limit)
    return result.toJSON()
  }
}
