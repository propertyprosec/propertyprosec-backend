import User from '#models/user'

export const ADMIN_SUB_ROLES = ['super_admin', 'finance_admin', 'moderator'] as const
export type AdminSubRole = (typeof ADMIN_SUB_ROLES)[number]

export const ADMIN_PERMISSIONS = [
  'overview.view',
  'plans.manage',
  'subscriptions.manage',
  'categories.manage',
  'settings.manage',
  'listings.manage',
  'front_page.manage',
  'inspections.manage',
  'loans.manage',
  'orders.manage',
  'withdrawals.manage',
  'invoices.manage',
  'co_investments.manage',
  'users.manage',
  'admins.manage',
  'audit_logs.view',
] as const

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number]

export const ROLE_DEFAULT_PERMISSIONS: Record<AdminSubRole, readonly AdminPermission[]> = {
  super_admin: ADMIN_PERMISSIONS,
  finance_admin: [
    'overview.view',
    'plans.manage',
    'subscriptions.manage',
    'settings.manage',
    'loans.manage',
    'orders.manage',
    'withdrawals.manage',
    'invoices.manage',
    'audit_logs.view',
  ],
  moderator: [
    'overview.view',
    'categories.manage',
    'listings.manage',
    'front_page.manage',
    'inspections.manage',
    'co_investments.manage',
    'users.manage',
  ],
}

export function resolveAdminSubRole(user?: User | null): AdminSubRole | null {
  if (!user || user.role !== 'admin') return null
  const raw = (user.adminRole || 'super_admin').trim().toLowerCase()
  if ((ADMIN_SUB_ROLES as readonly string[]).includes(raw)) {
    return raw as AdminSubRole
  }
  return 'super_admin'
}

export function resolveAdminPermissions(user?: User | null): AdminPermission[] {
  const subRole = resolveAdminSubRole(user)
  if (!subRole) return []
  if (subRole === 'super_admin') return [...ADMIN_PERMISSIONS]

  const base = new Set<AdminPermission>(ROLE_DEFAULT_PERMISSIONS[subRole] || ['overview.view'])
  if (user?.adminPermissions) {
    try {
      const parsed =
        typeof user.adminPermissions === 'string'
          ? JSON.parse(user.adminPermissions)
          : user.adminPermissions
      if (Array.isArray(parsed)) {
        for (const p of parsed) {
          if ((ADMIN_PERMISSIONS as readonly string[]).includes(p)) {
            base.add(p as AdminPermission)
          }
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }
  return Array.from(base)
}

export function hasAdminPermission(user: User | null | undefined, permission: AdminPermission): boolean {
  if (!user || user.role !== 'admin') return false
  const subRole = resolveAdminSubRole(user)
  if (subRole === 'super_admin') return true
  return resolveAdminPermissions(user).includes(permission)
}
