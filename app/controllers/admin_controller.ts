import { errorResponse, getErrorObject, getErrorStatus } from '#helpers/error'
import AdminAuditService from '#services/admin_audit'
import { productCommission, propertyCommission } from '#helpers/general'
import AffiliateProperty from '#models/affiliate_property'
import AffiliateProduct from '#models/affiliate_product'
import Property from '#models/property'
import PropertyPurchase from '#models/property_purchase'
import User from '#models/user'
import InspectionDetail from '#models/inspection_detail'
import db from '@adonisjs/lucid/services/db'
import type { HttpContext } from '@adonisjs/core/http'
import PropertyService from '#services/property'
import ProductService from '#services/product'
import { IUserRoleEnum } from '../interfaces/user.js'

export default class AdminController {
  public async fetchAllUsers({ auth, response, request, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const page = request.input('page', 1)
      const perPage = request.input('per_page', 20)
      const sortBy = request.input('sort_by', 'created_at')
      const order = request.input('order', 'desc')
      const search = request.input('search')
      const roleInput = request.input('role')
      const normalizedRole =
        typeof roleInput === 'string' ? roleInput.toLowerCase() : null
      const shouldFilterByRole =
        !!normalizedRole &&
        normalizedRole !== 'all' &&
        (IUserRoleEnum as readonly string[]).includes(normalizedRole)

      const orderDirection = order.toLowerCase() === 'asc' ? 'asc' : 'desc'

      const sortableColumns = ['created_at', 'updated_at', 'email', 'full_name', 'role']
      const mappedSortBy =
        sortBy === 'first_name' || sortBy === 'last_name' || sortBy === 'fullName'
          ? 'full_name'
          : sortBy
      const validSortBy = sortableColumns.includes(mappedSortBy) ? mappedSortBy : 'created_at'

      let query = User.query().preload('profileFiles').orderBy(validSortBy, orderDirection)

      if (shouldFilterByRole && normalizedRole) {
        query = query.where('role', normalizedRole)
      }

      if (search) {
        query = query.where((builder) => {
          builder
            .where('full_name', 'ILIKE', `%${search}%`)
            .orWhere('email', 'ILIKE', `%${search}%`)
            .orWhere('phone_number', 'ILIKE', `%${search}%`)
        })
      }

      const users = await query.paginate(page, perPage)

      let baseStatsQuery = User.query()

      if (shouldFilterByRole && normalizedRole) {
        baseStatsQuery = baseStatsQuery.where('role', normalizedRole)
      }

      const [totalUsers, subscribedUsers] = await Promise.all([
        baseStatsQuery.clone().count('* as total'),
        baseStatsQuery.clone().where('subscription_status', 'active').count('* as total'),
      ])

      return response.ok({
        success: true,
        message: 'Users fetched successfully',
        data: {
          users: users.toJSON().data,
          meta: users.toJSON().meta,
          totalUsers: totalUsers[0]?.$extras?.total || 0,
          subscribedUsers: subscribedUsers[0]?.$extras?.total || 0,
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 500)).send(getErrorObject(error))
    }
  }

  public async fetchProperties({ auth, response, request, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

  const page = Number(request.input('page', 1)) || 1
  const limitInput = request.input('limit', request.input('per_page', 20))
  const limit = Number(limitInput) || 20
      const { status, categories, locations, pricing, search } = request.qs()

      const data = await PropertyService.fetchProperties({
        page,
        limit,
        filters: {
          status,
          categories,
          locations,
          pricing,
          search,
        },
        isAdmin: true,
      })

      return response.ok({
        success: true,
        message: 'Properties fetched successfully',
        data,
      })
    } catch (error) {
      return response.internalServerError(getErrorObject(error))
    }
  }

  public async fetchProducts({ auth, response, request, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const page = Number(request.input('page', 1)) || 1
      const limitInput = request.input('limit', request.input('per_page', 20))
      const limit = Number(limitInput) || 20
      const {
        status,
        categories,
        categoryId,
        subcategoryId,
        locations,
        stateId,
        pricing,
        minPrice,
        maxPrice,
        condition,
        search,
        searchQuery,
      } = request.qs()

      const data = await ProductService.fetchProducts({
        page,
        limit,
        filters: {
          status,
          categories,
          categoryId,
          subcategoryId,
          locations,
          stateId,
          pricing,
          minPrice,
          maxPrice,
          condition,
          search,
          searchQuery,
        },
        isAdmin: true,
      })

      return response.ok({
        success: true,
        message: 'Products fetched successfully',
        data,
      })
    } catch (error) {
      return response.internalServerError(getErrorObject(error))
    }
  }

  async deleteUser({ auth, response, params, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')
      const { userId } = params
      const user = await User.findOrFail(userId)

      const isAdmin = user.role === 'admin'
      if (isAdmin) {
        return response.badRequest({
          success: false,
          message: 'Cannot delete admin user',
        })
      }

      await db.transaction(async (trx) => {
        await trx.from('users').where('id', userId).update({ subscription_id: null })

        const userPropertyIds = (
          await trx.from('properties').where('user_id', userId).select('id')
        ).map((r) => r.id)
        const userProductIds = (
          await trx.from('products').where('user_id', userId).select('id')
        ).map((r) => r.id)

        await trx
          .from('orders')
          .where('buyer_id', userId)
          .orWhere('vendor_id', userId)
          .orWhere('affiliate_id', userId)
          .delete()

        if (userPropertyIds.length > 0) {
          await trx.from('property_purchases').whereIn('property_id', userPropertyIds).delete()
          await trx.from('inspection_details').whereIn('property_id', userPropertyIds).delete()
          await trx.from('affiliate_properties').whereIn('property_id', userPropertyIds).delete()
          await trx.from('saved_properties').whereIn('property_id', userPropertyIds).delete()
          await trx.from('property_access_requests').whereIn('property_id', userPropertyIds).delete()
          await trx.from('property_files').whereIn('property_id', userPropertyIds).delete()
        }

        if (userProductIds.length > 0) {
          await trx.from('affiliate_products').whereIn('product_id', userProductIds).delete()
          await trx.from('product_files').whereIn('product_id', userProductIds).delete()
        }

        await trx.from('property_purchases').where('user_id', userId).delete()
        await trx.from('inspection_details').where('user_id', userId).delete()
        await trx.from('affiliate_properties').where('affiliate_user_id', userId).delete()
        await trx.from('affiliate_products').where('affiliate_user_id', userId).delete()
        await trx.from('co_investment_shares').where('investor_id', userId).delete()
        await trx.from('co_investment_projects').where('created_by', userId).delete()
        await trx.from('loan_repayments').where('user_id', userId).delete()
        await trx.from('loan_files').where('user_id', userId).delete()
        await trx.from('loans').where('user_id', userId).delete()
        await trx.from('loan_requests').where('user_id', userId).delete()
        await trx.from('guarantors').where('user_id', userId).delete()
        await trx.from('employments').where('user_id', userId).delete()
        await trx.from('landlords').where('user_id', userId).delete()
        await trx.from('banks').where('user_id', userId).delete()
        await trx.from('invoices').where('user_id', userId).delete()
        await trx.from('transactions').where('user_id', userId).delete()
        await trx.from('payments').where('user_id', userId).delete()
        await trx.from('wallets').where('user_id', userId).delete()
        await trx.from('profile_files').where('user_id', userId).delete()
        await trx.from('saved_properties').where('user_id', userId).delete()
        await trx.from('property_access_requests').where('user_id', userId).delete()
        await trx.from('properties').where('user_id', userId).delete()
        await trx.from('products').where('user_id', userId).delete()
        await trx.from('settings').where('user_id', userId).delete()
        await trx.from('user_settings').where('user_id', userId).delete()
        await trx.from('notifications').where('user_id', userId).delete()
        await trx.from('newsletter_subscribers').where('user_id', userId).delete()
        await trx.from('subscriptions').where('user_id', userId).delete()
        await trx.from('otps').where('user_id', userId).delete()
        await trx.from('auth_access_tokens').where('tokenable_id', userId).delete()
        await trx.from('users').where('id', userId).delete()
      })
      return response.ok({
        success: true,
        message: 'User deleted successfully',
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async approveBuyerUser({ auth, response, params, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')
      const { userId } = params
      const user = await User.findOrFail(userId)

      const buyer = user.role === 'buyer'

      if (!buyer) {
        return response.badRequest({
          success: false,
          message: 'User is not a buyer',
        })
      }

      user.buyerApproved = true
      await user.save()

      return response.ok({
        success: true,
        message: 'User approved successfully',
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async rejectBuyerUser({ auth, response, params, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')
      const { userId } = params
      const user = await User.findOrFail(userId)
      const buyer = user.role === 'buyer'
      if (!buyer) {
        return response.badRequest({
          success: false,
          message: 'User is not a buyer',
        })
      }

      user.buyerApproved = false
      await user.save()
      return response.ok({
        success: true,
        message: 'User approval withdrawn successfully',
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  public async fetchPropertyPurchases({ auth, response, request, params, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const propertyId = params.propertyId || request.input('propertyId')

      if (propertyId) {
        const property = await Property.findOrFail(propertyId)

        // Allow property owner, affiliates, or admins to view purchases for this property
        if (user.role !== 'admin' && property.userId !== user.id && user.role !== 'affiliate') {
          return response.forbidden({
            success: false,
            message: 'You do not have permission to view purchases for this property',
          })
        }
      } else {
        // If no propertyId, only admins can view all purchases
        await bouncer.with('UserPolicy').authorize('isAdmin')
      }

      // Get query parameters with defaults
      const page = request.input('page', 1)
      const perPage = request.input('per_page', 20)
      const sortBy = request.input('sort_by', 'created_at')
      const order = request.input('order', 'desc')
      const status = request.input('status', '')

      const orderDirection = order.toLowerCase() === 'asc' ? 'asc' : 'desc'

      const sortableColumns = ['created_at', 'updated_at', 'purchase_amount', 'purchase_status']
      const validSortBy = sortableColumns.includes(sortBy) ? sortBy : 'created_at'

      let query = PropertyPurchase.query()
        .preload('user', (userQuery) => userQuery.select('id', 'fullName', 'email', 'phoneNumber'))
        .preload('property', (propertyQuery) =>
          propertyQuery.select('id', 'title', 'address', 'price', 'currency', 'availability')
        )
        .orderBy(validSortBy, orderDirection)

      if (propertyId) {
        query = query.where('propertyId', propertyId)
      }

      if (status && status.trim() !== '') {
        query = query.where('purchaseStatus', status)
      }

      const purchases = await query.paginate(page, perPage)

      return response.ok({
        success: true,
        message: 'Property purchases fetched successfully',
        data: {
          purchases: purchases.toJSON().data,
          meta: purchases.toJSON().meta,
        },
      })
    } catch (error) {
      return response.internalServerError(getErrorObject(error))
    }
  }

  public async updatePropertyPurchaseStatus({
    auth,
    response,
    params,
    request,
    bouncer,
  }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const { purchaseId } = params
      const { status } = request.only(['status'])

      if (!['PENDING', 'COMPLETED', 'CANCELLED', 'REFUNDED'].includes(status)) {
        return response.badRequest({
          success: false,
          message: 'Invalid status. Must be one of: PENDING, COMPLETED, CANCELLED, REFUNDED',
        })
      }

      const purchase = await PropertyPurchase.findOrFail(purchaseId)
      await purchase.merge({ purchaseStatus: status }).save()

      // If cancelling or refunding, update property availability back to available
      if (status === 'CANCELLED' || status === 'REFUNDED') {
        await Property.query()
          .where('id', purchase.propertyId)
          .update({ availability: 'available' })
      }

      return response.ok({
        success: true,
        message: 'Property purchase status updated successfully',
        data: { purchase },
      })
    } catch (error) {
      return response.internalServerError(getErrorObject(error))
    }
  }

  async impersonateUser(ctx: HttpContext) {
    const { auth, response, params, bouncer } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')
      await bouncer.with('UserPolicy').authorize('canAdmin', 'users.manage')

      const admin = auth.user!
      const targetUser = await User.findOrFail(params.userId)

      if (targetUser.id === admin.id) {
        return response.badRequest(errorResponse('You cannot impersonate your own account'))
      }

      if (targetUser.role === 'admin') {
        return response.forbidden(errorResponse('Admin accounts cannot be impersonated'))
      }

      // Short-lived token scoped to the target user; their existing tokens are left untouched
      const token = await User.accessTokens.create(targetUser, ['*'], {
        expiresIn: '2 hours',
        name: `impersonation:${admin.id}`,
      })

      await AdminAuditService.record({
        ctx,
        admin,
        action: 'user.impersonate',
        entityType: 'user',
        entityId: targetUser.id,
        summary: `${admin.email} started impersonating ${targetUser.email}`,
      })

      return response.ok({
        success: true,
        message: 'Impersonation token generated successfully',
        data: {
          token: token.toJSON(),
          user: targetUser.toJSON(),
          impersonatedBy: admin.id,
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 500)).send(getErrorObject(error))
    }
  }

  public async fetchUserProperties({ auth, response, request, params, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const { userId } = params
      const page = request.input('page', 1)
      const perPage = request.input('per_page', 20)
      const sortBy = request.input('sort_by', 'created_at')
      const order = request.input('order', 'desc')
      const status = request.input('status')

      const orderDirection = order.toLowerCase() === 'asc' ? 'asc' : 'desc'
      const sortableColumns = ['created_at', 'updated_at', 'title', 'price', 'status']
      const validSortBy = sortableColumns.includes(sortBy) ? sortBy : 'created_at'

      const user = await User.findOrFail(userId)

      const propertiesQuery = Property.query()
        .where('userId', userId)
        .preload('files')
        .preload('category')
        .preload('state')

      if (status && status !== 'all') {
        if (status === 'sold') {
          propertiesQuery.where('availability', 'sold')
        } else {
          propertiesQuery.where('status', status)
        }
      }

      const properties = await propertiesQuery
        .orderBy(validSortBy, orderDirection)
        .paginate(page, perPage)

      return response.ok({
        success: true,
        message: 'User properties fetched successfully',
        data: {
          properties: properties.toJSON().data,
          meta: properties.toJSON().meta,
          user: user.toJSON(),
        },
      })
    } catch (error) {
      return response.internalServerError(getErrorObject(error))
    }
  }

  public async updateUserProperty({ auth, response, request, params, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const { userId, propertyId } = params
      const updateData = request.only([
        'title',
        'description',
        'price',
        'currency',
        'status',
        'availability',
        'bedrooms',
        'bathrooms',
        'toilets',
        'address',
        'street',
        'cityId',
        'stateId',
        'countryId',
        'categoryId',
        'type',
        'meta',
      ])

      const property = await Property.findOrFail(propertyId)

      // Prevent editing sold properties
      if (property.availability === 'sold') {
        return response.forbidden({
          success: false,
          message: 'Cannot edit a property that has been sold.',
        })
      }

      // Ensure the property belongs to the user
      if (property.userId !== userId) {
        return response.badRequest({
          success: false,
          message: 'Property does not belong to the specified user',
        })
      }

      await property.merge(updateData).save()

      return response.ok({
        success: true,
        message: 'Property updated successfully',
        data: { property },
      })
    } catch (error) {
      return response.internalServerError(getErrorObject(error))
    }
  }

  public async fetchAffiliateProperties({ auth, response, request, params, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const { affiliateId } = params
      const page = request.input('page', 1)
      const perPage = request.input('per_page', 20)
      const sortBy = request.input('sort_by', 'created_at')
      const order = request.input('order', 'desc')

      const orderDirection = order.toLowerCase() === 'asc' ? 'asc' : 'desc'
      const sortableColumns = ['created_at', 'updated_at', 'title', 'price', 'status']
      const validSortBy = sortableColumns.includes(sortBy) ? sortBy : 'created_at'

      const affiliate = await User.findOrFail(affiliateId)

      if (affiliate.role !== 'affiliate') {
        return response.badRequest({
          success: false,
          message: 'User is not an affiliate',
        })
      }

      const shopRows = await AffiliateProperty.query()
        .where('affiliateUserId', affiliateId)
        .where('isActive', true)
        .select('propertyId', 'commission')

      const shopPropertyIds = shopRows.map((row) => row.propertyId)

      const properties = await Property.query()
        .where((builder) => {
          builder.where('affiliateId', affiliateId)
          if (shopPropertyIds.length > 0) {
            builder.orWhereIn('id', shopPropertyIds)
          }
        })
        .preload('files')
        .preload('category')
        .preload('state')
        .preload('user', (userQuery) => userQuery.select('id', 'fullName', 'email'))
        .orderBy(validSortBy, orderDirection)
        .paginate(page, perPage)

      const propertiesJson = properties.toJSON()
      const enrichedProperties = propertiesJson.data.map((item: any) => {
        const prop = typeof item.toJSON === 'function' ? item.toJSON() : item
        const expectedCommission = propertyCommission(
          Number(prop.price || 0),
          prop.categoryId,
          prop.category?.name
        )
        return {
          ...prop,
          commission: expectedCommission,
          defaultImageUrl: prop.files?.[0]?.fileUrl || prop.defaultImageUrl || null,
        }
      })

      const affiliateProducts = await AffiliateProduct.query()
        .where('affiliateUserId', affiliateId)
        .where('isActive', true)
        .preload('product', (q) =>
          q
            .preload('files')
            .preload('category')
            .preload('subcategory')
            .preload('state')
            .preload('city')
        )
        .orderBy('created_at', 'desc')

      const enrichedProducts = affiliateProducts
        .filter((ap) => Boolean(ap.product))
        .map((ap) => {
          const prod = ap.product.toJSON()
          return {
            ...prod,
            commission: productCommission(Number(prod.price || 0)),
            defaultImageUrl: prod.files?.[0]?.fileUrl || prod.defaultImageUrl || null,
          }
        })

      return response.ok({
        success: true,
        message: 'Affiliate properties fetched successfully',
        data: {
          properties: enrichedProperties,
          products: enrichedProducts,
          meta: propertiesJson.meta,
          affiliate: affiliate.toJSON(),
        },
      })
    } catch (error) {
      return response.internalServerError(getErrorObject(error))
    }
  }

  public async fetchBuyerInspectedProperties({
    auth,
    response,
    request,
    params,
    bouncer,
  }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const { buyerId } = params
      const page = request.input('page', 1)
      const perPage = request.input('per_page', 20)
      const sortBy = request.input('sort_by', 'created_at')
      const order = request.input('order', 'desc')

      const orderDirection = order.toLowerCase() === 'asc' ? 'asc' : 'desc'
      const sortableColumns = ['created_at', 'updated_at', 'inspectionAmount', 'inspectionStatus']
      const validSortBy = sortableColumns.includes(sortBy) ? sortBy : 'created_at'

      const buyer = await User.findOrFail(buyerId)

      if (buyer.role !== 'buyer') {
        return response.badRequest({
          success: false,
          message: 'User is not a buyer',
        })
      }

      const inspections = await InspectionDetail.query()
        .where('userId', buyerId)
        .preload('property', (propertyQuery) =>
          propertyQuery
            .preload('files')
            .select('id', 'title', 'address', 'price', 'currency', 'status', 'availability')
        )
        .orderBy(validSortBy, orderDirection)
        .paginate(page, perPage)

      return response.ok({
        success: true,
        message: 'Buyer inspected properties fetched successfully',
        data: {
          inspections: inspections.toJSON().data,
          meta: inspections.toJSON().meta,
          buyer: buyer.toJSON(),
        },
      })
    } catch (error) {
      return response.internalServerError(getErrorObject(error))
    }
  }

  public async fetchBuyerPurchasedProperties({
    auth,
    response,
    request,
    params,
    bouncer,
  }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const { buyerId } = params
      const page = request.input('page', 1)
      const perPage = request.input('per_page', 20)
      const sortBy = request.input('sort_by', 'created_at')
      const order = request.input('order', 'desc')

      const orderDirection = order.toLowerCase() === 'asc' ? 'asc' : 'desc'
      const sortableColumns = ['created_at', 'updated_at', 'purchaseAmount', 'purchaseStatus']
      const validSortBy = sortableColumns.includes(sortBy) ? sortBy : 'created_at'

      const buyer = await User.findOrFail(buyerId)

      if (buyer.role !== 'buyer') {
        return response.badRequest({
          success: false,
          message: 'User is not a buyer',
        })
      }

      const purchases = await PropertyPurchase.query()
        .where('userId', buyerId)
        .preload('property', (propertyQuery) =>
          propertyQuery
            .preload('files')
            .select(
              'id',
              'title',
              'address',
              'price',
              'currency',
              'status',
              'availability',
              'defaultImageUrl',
              'bedrooms',
              'bathrooms',
              'toilets'
            )
        )
        .orderBy(validSortBy, orderDirection)
        .paginate(page, perPage)

      return response.ok({
        success: true,
        message: 'Buyer purchased properties fetched successfully',
        data: {
          purchases: purchases.toJSON().data,
          meta: purchases.toJSON().meta,
          buyer: buyer.toJSON(),
        },
      })
    } catch (error) {
      return response.internalServerError(getErrorObject(error))
    }
  }
}
