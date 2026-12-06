import { getErrorObject, getErrorStatus } from '#helpers/error'
import { parseJsonObject } from '#helpers/general'
import Category from '#models/category'
import Subcategory from '#models/subcategory'
import Property from '#models/property'
import Product from '#models/product'
import {
  createCategoryValidator,
  createSubcategoryValidator,
  updateCategoryValidator,
  updateSubcategoryValidator,
} from '#validators/admin_flexibility'
import AdminAuditService from '#services/admin_audit'
import type { HttpContext } from '@adonisjs/core/http'
import cache from '@adonisjs/cache/services/main'
import db from '@adonisjs/lucid/services/db'

const COMMON_CATEGORY_CACHE_KEYS = [
  'categories:all:none:sort_order:asc',
  'categories:property:none:sort_order:asc',
  'categories:product:none:sort_order:asc',
  'categories:all:none:created_at:desc',
  'categories:property:none:created_at:desc',
  'categories:product:none:created_at:desc',
  'categories:all:none:name:asc',
  'categories:property:none:name:asc',
  'categories:product:none:name:asc',
]

export default class CategoriesController {
  static async invalidateCategoriesCache() {
    await Promise.all(
      COMMON_CATEGORY_CACHE_KEYS.map((key) => cache.delete({ key }).catch(() => null))
    )
  }

  private static serializeCategory(raw: any) {
    const parsedMeta = parseJsonObject(raw.meta)
    return {
      ...raw,
      parsedMeta,
      affiliateCommissionRate:
        parsedMeta.affiliateCommissionRate !== undefined
          ? Number(parsedMeta.affiliateCommissionRate)
          : null,
      escrowPlatformFeeRate:
        parsedMeta.escrowPlatformFeeRate !== undefined
          ? Number(parsedMeta.escrowPlatformFeeRate)
          : null,
      inspectionFee:
        parsedMeta.inspectionFee !== undefined ? Number(parsedMeta.inspectionFee) : null,
    }
  }

  async index({ request, response, auth }: HttpContext) {
    try {
      const {
        sortBy = 'sort_order',
        order = 'asc',
        search = '',
        type,
        includeInactive,
      } = request.qs()

      const validOrders = ['asc', 'desc']
      if (!validOrders.includes(String(order).toLowerCase())) {
        return response.badRequest({
          success: false,
          message: 'Invalid order parameter. Use "asc" or "desc"',
        })
      }

      const sortableColumns = ['name', 'created_at', 'updated_at', 'status', 'sort_order']
      if (!sortableColumns.includes(sortBy)) {
        return response.badRequest({
          success: false,
          message: `Invalid sortBy parameter. Use one of: ${sortableColumns.join(', ')}`,
        })
      }

      const isLoggedIn = await auth.check()
      const isAdmin = isLoggedIn && auth.user?.role === 'admin'
      const showInactive = isAdmin && (includeInactive === 'true' || includeInactive === '1')

      const runQuery = async () => {
        const query = Category.query()

        if (!showInactive) {
          query.where('status', 'active')
        }

        if (search) {
          query.whereILike('name', `%${search}%`)
        }

        if (type) {
          query.where('type', type)
        }

        query
          .preload('subcategories', (subQuery) => {
            if (!showInactive) {
              subQuery.where('status', 'active')
            }
            subQuery.orderBy('sort_order', 'asc').orderBy('name', 'asc')
          })
          .orderBy(sortBy, order)
          .orderBy('name', 'asc')

        const result = await query.exec()
        return result.map((r) => CategoriesController.serializeCategory(r.toJSON()))
      }

      const cacheKey = `categories:${type || 'all'}:${search || 'none'}:${sortBy}:${order}`
      const categories =
        showInactive || search
          ? await runQuery()
          : await cache
              .getOrSet({
                key: cacheKey,
                factory: runQuery,
                ttl: '5m',
              })
              .catch(runQuery)

      return response.ok({
        success: true,
        message: 'Categories fetched successfully',
        data: categories,
      })
    } catch (error) {
      console.error('Error fetching categories:', error)
      return response.badRequest(getErrorObject(error))
    }
  }

  async adminIndex({ auth, bouncer, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const { type, search } = request.qs()
      const query = Category.query().preload('subcategories', (sq) =>
        sq.orderBy('sort_order', 'asc').orderBy('name', 'asc')
      )

      if (type && ['property', 'product'].includes(type)) {
        query.where('type', type)
      }
      if (search) {
        query.whereILike('name', `%${search}%`)
      }

      const [categories, propCounts, prodCounts, subProdCounts] = await Promise.all([
        query.orderBy('type', 'asc').orderBy('sort_order', 'asc').orderBy('name', 'asc'),
        db.from('properties').select('category_id').count('* as total').groupBy('category_id'),
        db.from('products').select('category_id').count('* as total').groupBy('category_id'),
        db
          .from('products')
          .whereNotNull('subcategory_id')
          .select('subcategory_id')
          .count('* as total')
          .groupBy('subcategory_id'),
      ])

      const propCountMap = new Map(propCounts.map((r) => [String(r.category_id), Number(r.total)]))
      const prodCountMap = new Map(prodCounts.map((r) => [String(r.category_id), Number(r.total)]))
      const subCountMap = new Map(
        subProdCounts.map((r) => [String(r.subcategory_id), Number(r.total)])
      )

      const enriched = categories.map((cat) => {
        const json = CategoriesController.serializeCategory(cat.toJSON())
        const propertyCount = propCountMap.get(cat.id) || 0
        const productCount = prodCountMap.get(cat.id) || 0
        const subcategories = Array.isArray(json.subcategories)
          ? json.subcategories.map((sub: any) => ({
              ...sub,
              listingCount: subCountMap.get(String(sub.id)) || 0,
            }))
          : []

        return {
          ...json,
          propertyCount,
          productCount,
          totalListings: propertyCount + productCount,
          subcategories,
        }
      })

      return response.ok({
        success: true,
        message: 'Admin categories fetched successfully',
        data: enriched,
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async store(ctx: HttpContext) {
    const { auth, bouncer, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'categories.manage')

      const payload = await request.validateUsing(createCategoryValidator)

      const duplicate = await Category.query()
        .whereRaw('LOWER(name) = ?', [payload.name.toLowerCase()])
        .where('type', payload.type)
        .first()

      if (duplicate) {
        return response.conflict({
          success: false,
          message: `A ${payload.type} category named "${payload.name}" already exists.`,
        })
      }

      const metaObj: Record<string, any> = {}
      if (payload.affiliateCommissionRate !== undefined && payload.affiliateCommissionRate !== null) {
        metaObj.affiliateCommissionRate = payload.affiliateCommissionRate
      }
      if (payload.escrowPlatformFeeRate !== undefined && payload.escrowPlatformFeeRate !== null) {
        metaObj.escrowPlatformFeeRate = payload.escrowPlatformFeeRate
      }
      if (payload.inspectionFee !== undefined && payload.inspectionFee !== null) {
        metaObj.inspectionFee = payload.inspectionFee
      }

      const category = await Category.create({
        name: payload.name,
        type: payload.type,
        description: payload.description ?? null,
        status: payload.status || 'active',
        sortOrder: payload.sortOrder ?? 0,
        image: payload.image ?? null,
        meta: Object.keys(metaObj).length > 0 ? JSON.stringify(metaObj) : null,
      })

      await CategoriesController.invalidateCategoriesCache()
      await AdminAuditService.record({
        ctx,
        action: 'category.created',
        entityType: 'category',
        entityId: category.id,
        summary: `Created ${category.type} category "${category.name}"`,
        afterState: category.toJSON(),
      })

      return response.created({
        success: true,
        message: 'Category created successfully',
        data: CategoriesController.serializeCategory(category.toJSON()),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async update(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'categories.manage')

      const category = await Category.findOrFail(params.id)
      const beforeState = category.toJSON()
      const payload = await request.validateUsing(updateCategoryValidator)

      const existingMeta = parseJsonObject(category.meta)
      if (payload.affiliateCommissionRate !== undefined) {
        if (payload.affiliateCommissionRate === null) delete existingMeta.affiliateCommissionRate
        else existingMeta.affiliateCommissionRate = payload.affiliateCommissionRate
      }
      if (payload.escrowPlatformFeeRate !== undefined) {
        if (payload.escrowPlatformFeeRate === null) delete existingMeta.escrowPlatformFeeRate
        else existingMeta.escrowPlatformFeeRate = payload.escrowPlatformFeeRate
      }
      if (payload.inspectionFee !== undefined) {
        if (payload.inspectionFee === null) delete existingMeta.inspectionFee
        else existingMeta.inspectionFee = payload.inspectionFee
      }

      category.merge({
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.type !== undefined ? { type: payload.type } : {}),
        ...(payload.description !== undefined ? { description: payload.description } : {}),
        ...(payload.status !== undefined ? { status: payload.status } : {}),
        ...(payload.sortOrder !== undefined ? { sortOrder: payload.sortOrder } : {}),
        ...(payload.image !== undefined ? { image: payload.image } : {}),
        meta: Object.keys(existingMeta).length > 0 ? JSON.stringify(existingMeta) : null,
      })
      await category.save()

      await CategoriesController.invalidateCategoriesCache()
      await AdminAuditService.record({
        ctx,
        action: 'category.updated',
        entityType: 'category',
        entityId: category.id,
        summary: `Updated ${category.type} category "${category.name}"`,
        beforeState,
        afterState: category.toJSON(),
      })

      return response.ok({
        success: true,
        message: 'Category updated successfully',
        data: CategoriesController.serializeCategory(category.toJSON()),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async destroy(ctx: HttpContext) {
    const { auth, bouncer, params, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'categories.manage')

      const category = await Category.findOrFail(params.id)
      const beforeState = category.toJSON()

      const [propCountRow, prodCountRow] = await Promise.all([
        Property.query().where('categoryId', category.id).count('* as total').first(),
        Product.query().where('categoryId', category.id).count('* as total').first(),
      ])

      const totalRefs =
        Number(propCountRow?.$extras?.total || 0) + Number(prodCountRow?.$extras?.total || 0)

      if (totalRefs > 0) {
        category.status = 'inactive'
        await category.save()
        await CategoriesController.invalidateCategoriesCache()

        await AdminAuditService.record({
          ctx,
          action: 'category.deactivated',
          entityType: 'category',
          entityId: category.id,
          summary: `Deactivated category "${category.name}" (${totalRefs} active/historical listings linked)`,
          beforeState,
          afterState: category.toJSON(),
        })

        return response.ok({
          success: true,
          message: `Category has ${totalRefs} linked listing(s) and was deactivated instead of deleted.`,
          data: { softDeactivated: true, category: category.toJSON() },
        })
      }

      await Subcategory.query().where('categoryId', category.id).delete()
      await category.delete()
      await CategoriesController.invalidateCategoriesCache()

      await AdminAuditService.record({
        ctx,
        action: 'category.deleted',
        entityType: 'category',
        entityId: params.id,
        summary: `Deleted category "${beforeState.name}"`,
        beforeState,
      })

      return response.ok({
        success: true,
        message: 'Category deleted successfully',
        data: { softDeactivated: false },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async storeSubcategory(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'categories.manage')

      const body = {
        ...request.all(),
        ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      }
      const payload = await createSubcategoryValidator.validate(body)

      const parentCategory = await Category.findOrFail(payload.categoryId)

      const duplicate = await Subcategory.query()
        .where('categoryId', parentCategory.id)
        .whereRaw('LOWER(name) = ?', [payload.name.toLowerCase()])
        .first()

      if (duplicate) {
        return response.conflict({
          success: false,
          message: `Subcategory "${payload.name}" already exists under ${parentCategory.name}.`,
        })
      }

      const subcategory = await Subcategory.create({
        categoryId: parentCategory.id,
        name: payload.name,
        description: payload.description ?? null,
        status: payload.status || 'active',
        sortOrder: payload.sortOrder ?? 0,
        image: payload.image ?? null,
      })

      await CategoriesController.invalidateCategoriesCache()
      await AdminAuditService.record({
        ctx,
        action: 'subcategory.created',
        entityType: 'subcategory',
        entityId: subcategory.id,
        summary: `Created subcategory "${subcategory.name}" under "${parentCategory.name}"`,
        afterState: subcategory.toJSON(),
      })

      return response.created({
        success: true,
        message: 'Subcategory created successfully',
        data: subcategory.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async updateSubcategory(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'categories.manage')

      const subcategory = await Subcategory.findOrFail(params.id)
      const beforeState = subcategory.toJSON()
      const payload = await request.validateUsing(updateSubcategoryValidator)

      if (payload.categoryId) {
        await Category.findOrFail(payload.categoryId)
      }

      subcategory.merge({
        ...(payload.categoryId !== undefined ? { categoryId: payload.categoryId } : {}),
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.description !== undefined ? { description: payload.description } : {}),
        ...(payload.status !== undefined ? { status: payload.status } : {}),
        ...(payload.sortOrder !== undefined ? { sortOrder: payload.sortOrder } : {}),
        ...(payload.image !== undefined ? { image: payload.image } : {}),
      })
      await subcategory.save()

      await CategoriesController.invalidateCategoriesCache()
      await AdminAuditService.record({
        ctx,
        action: 'subcategory.updated',
        entityType: 'subcategory',
        entityId: subcategory.id,
        summary: `Updated subcategory "${subcategory.name}"`,
        beforeState,
        afterState: subcategory.toJSON(),
      })

      return response.ok({
        success: true,
        message: 'Subcategory updated successfully',
        data: subcategory.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async destroySubcategory(ctx: HttpContext) {
    const { auth, bouncer, params, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'categories.manage')

      const subcategory = await Subcategory.findOrFail(params.id)
      const beforeState = subcategory.toJSON()

      const prodCountRow = await Product.query()
        .where('subcategoryId', subcategory.id)
        .count('* as total')
        .first()
      const totalRefs = Number(prodCountRow?.$extras?.total || 0)

      if (totalRefs > 0) {
        subcategory.status = 'inactive'
        await subcategory.save()
        await CategoriesController.invalidateCategoriesCache()

        await AdminAuditService.record({
          ctx,
          action: 'subcategory.deactivated',
          entityType: 'subcategory',
          entityId: subcategory.id,
          summary: `Deactivated subcategory "${subcategory.name}" (${totalRefs} product(s) linked)`,
          beforeState,
          afterState: subcategory.toJSON(),
        })

        return response.ok({
          success: true,
          message: `Subcategory has ${totalRefs} linked product(s) and was deactivated instead of deleted.`,
          data: { softDeactivated: true, subcategory: subcategory.toJSON() },
        })
      }

      await subcategory.delete()
      await CategoriesController.invalidateCategoriesCache()

      await AdminAuditService.record({
        ctx,
        action: 'subcategory.deleted',
        entityType: 'subcategory',
        entityId: params.id,
        summary: `Deleted subcategory "${beforeState.name}"`,
        beforeState,
      })

      return response.ok({
        success: true,
        message: 'Subcategory deleted successfully',
        data: { softDeactivated: false },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }
}
