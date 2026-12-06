import User from '#models/user'
import { BasePolicy } from '@adonisjs/bouncer'
import { type AdminPermission, hasAdminPermission } from '#helpers/admin_permissions'

export default class UserPolicy extends BasePolicy {
  isAdmin(user: User) {
    return user.role === 'admin'
  }

  canAdmin(user: User, permission: AdminPermission) {
    return hasAdminPermission(user, permission)
  }

  canUploadProperties(user: User) {
    return ['admin', 'developer', 'landlord', 'lawyer'].includes(user.role)
  }

  isAffiliate(user: User) {
    return user.role === 'affiliate'
  }
}
