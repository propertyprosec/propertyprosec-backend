import { getErrorObject, getErrorStatus } from '#helpers/error'
import { mergeJsonMeta, parseJsonObject } from '#helpers/general'
import { buildFileMetaWithCaption, updateExistingFilesCaptions } from '#helpers/file'
import Product from '#models/product'
import Order from '#models/order'
import Subscription from '#models/subscription'
import User from '#models/user'
import { createProductValidator, updateProductValidator } from '#validators/product'
import type { HttpContext } from '@adonisjs/core/http'
import FilesService from '#services/files'
import ProductFile from '#models/product_file'
import { MultipartFile } from '@adonisjs/core/bodyparser'
import { NIGERIA_COUNTRY_ID } from '#constants/general'
import ProductService from '#services/product'
import SubscriptionLifecycleService from '#services/subscription_lifecycle'
import vine from '@vinejs/vine'
import aws from '#services/aws'
import mail from '@adonisjs/mail/services/main'
import PropertyPublishedNotification from '#mails/property_published_notification'
import PropertyRejectedNotification from '#mails/property_rejected_notification'

export default class ProductsController {
  private resolveFileType(mimeType?: string): 'image' | 'video' | 'other' {
    if (!mimeType) return 'image'
    if (mimeType === 'image' || mimeType.startsWith('image/')) return 'image'
    if (mimeType === 'video' || mimeType.startsWith('video/')) return 'video'
    return 'other'
  }

  async index({ response, request, logger, auth }: HttpContext) {
    try {
      const page = Number(request.input('page', 1)) || 1
      const limit = Number(request.input('limit', 20)) || 20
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
        aff,
        affiliateId,
        shop,
        frontPage,
      } = request.qs()

      const isLoggedIn = await auth.check()
      const user = isLoggedIn ? auth.user! : null
      const isAdmin = user?.role === 'admin'

      const responseData = await ProductService.fetchProducts({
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
          affiliateId: affiliateId || aff,
          shopOnly: shop === 'true' || shop === '1',
          frontPage: frontPage === 'true' || frontPage === '1',
        },
        isAdmin: !!isAdmin,
      })

      logger.info('Products fetched successfully')
      return response.ok({
        success: true,
        message: 'Products fetched successfully',
        data: responseData,
      })
    } catch (error) {
      logger.error(error)
      return response.badRequest(getErrorObject(error))
    }
  }

  async store({ auth, request, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const authenticatedUser = auth.user!

      if (!['admin', 'landlord', 'developer', 'lawyer'].includes(authenticatedUser.role)) {
        return response.forbidden({
          success: false,
          message: 'You are not authorized to upload products',
        })
      }

      // Check if admin is creating product for another user
      const targetUserId = request.input('userId')
      let targetUserIdForProduct = authenticatedUser.id
      let targetUserSubscriptionStatus = authenticatedUser.subscriptionStatus
      let targetUserSubscriptionId = authenticatedUser.subscriptionId

      if (targetUserId && authenticatedUser.role === 'admin') {
        const foundUser = await User.findOrFail(targetUserId)
        targetUserIdForProduct = foundUser.id
        targetUserSubscriptionStatus = foundUser.subscriptionStatus
        targetUserSubscriptionId = foundUser.subscriptionId
      }

      await SubscriptionLifecycleService.processExpiredSubscriptions(targetUserIdForProduct)
      const refreshedTargetUser = await User.find(targetUserIdForProduct)
      if (refreshedTargetUser) {
        targetUserSubscriptionStatus = refreshedTargetUser.subscriptionStatus
        targetUserSubscriptionId = refreshedTargetUser.subscriptionId
      }

      const currentProductCount = await Product.query()
        .where('userId', targetUserIdForProduct)
        .count('* as total')

      const userPlan =
        targetUserSubscriptionStatus === 'active' && targetUserSubscriptionId
          ? await Subscription.query().where('id', targetUserSubscriptionId).preload('plan').first()
          : null

      const productLimit =
        authenticatedUser.role === 'admin' && !targetUserId
          ? Infinity
          : await SubscriptionLifecycleService.resolveEffectivePostLimit(userPlan?.plan)

      if (Number(currentProductCount[0].$extras.total) >= productLimit) {
        return response.forbidden({
          success: false,
          message: `You have reached your product upload limit (${productLimit}). Please upgrade your subscription to upload more products.`,
        })
      }

      const isSubscribed =
        targetUserSubscriptionStatus === 'active' ||
        (authenticatedUser.role === 'admin' && !targetUserId)
      const canUploadVideo =
        (authenticatedUser.role === 'admin' && !targetUserId) ||
        SubscriptionLifecycleService.canUploadVideo(userPlan?.plan, isSubscribed)
      const { files, fileCaptions, existingFileCaptions: _, allowDuplicateTitle, ...payload } =
        await request.validateUsing(createProductValidator)
      const fileCaptionsMap = parseJsonObject(fileCaptions)

      if (!allowDuplicateTitle) {
        const productExists = await Product.query()
          .where('userId', targetUserIdForProduct)
          .andWhere('title', payload.title)
          .andWhere('categoryId', payload.categoryId)
          .first()

        if (productExists) {
          return response.conflict({
            success: false,
            code: 'DUPLICATE_TITLE_IN_CATEGORY',
            message: 'You have already created a product with this title in the same category.',
          })
        }
      }

      if (!files || !Array.isArray(files) || files.length < 2) {
        return response.badRequest({
          success: false,
          message: 'At least 2 product images or videos are required',
        })
      }

      for (const file of files) {
        if ((file.type === 'video' || file.type?.startsWith('video/')) && !canUploadVideo) {
          return response.forbidden({
            success: false,
            message: 'Your current subscription plan does not include video uploads.',
          })
        }
        if ((file.type === 'image' || file.type?.startsWith('image/')) && file.size > 10 * 1024 * 1024) {
          return response.badRequest({
            success: false,
            message: 'Image file size should not exceed 10MB',
          })
        }
      }

      const results = await FilesService.uploadFiles(files)
      const validResults = results.filter((r) => r.url && r.filename)

      if (validResults.length < 2) {
        return response.badRequest({
          success: false,
          message: 'Failed to upload at least 2 product images or videos',
        })
      }

      let product: Product | null = null
      try {
        product = await Product.create({
          ...payload,
          subcategoryId: payload.subcategoryId || null,
          address: payload.address || '',
          currency: payload.currency || 'NGN',
          meta: mergeJsonMeta(null, payload.meta),
          userId: targetUserIdForProduct,
          views: 0,
          countryId: NIGERIA_COUNTRY_ID,
          availability: 'available',
          negotiable: payload.negotiable ?? false,
          quantity: payload.quantity ?? 1,
          status: authenticatedUser.role === 'admin' ? 'published' : 'pending',
          defaultImageUrl:
            validResults.find((r) => this.resolveFileType(r.metaData.type) === 'image')?.url ||
            validResults[0].url,
        })

        const uploadedFiles = validResults.map(({ filename, url, metaData }, index) => ({
          fileName: filename,
          fileUrl: url,
          fileType: this.resolveFileType(metaData.type),
          productId: product!.id,
          meta: buildFileMetaWithCaption(metaData, fileCaptionsMap, {
            isMain: index === 0,
          }),
        }))

        try {
          for (const fileInfo of uploadedFiles) {
            await FilesService.createProductFile(fileInfo as ProductFile)
          }
        } catch (error) {
          if (product) {
            await product.delete()
          }
          return response.badRequest(getErrorObject(error))
        }

        await product.load('files')
        await product.load('category')
        if (product.subcategoryId) {
          await product.load('subcategory')
        }
        await product.load('state')
        if (product.cityId) {
          await product.load('city')
        }
        await product.load('user')

        logger.info('Product created successfully')
        return response.created({
          success: true,
          message: 'Product created successfully',
          data: product,
        })
      } catch (error) {
        if (product) {
          await product.delete()
        }
        throw error
      }
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async show({ logger, response, params, auth }: HttpContext) {
    try {
      let user = auth?.user
      try {
        user = await auth.authenticate()
      } catch {}

      const product = await Product.query()
        .where('id', params.id)
        .preload('files')
        .preload('user', (u) => {
          u.select([
            'id',
            'fullName',
            'email',
            'role',
            'avatarUrl',
            'businessName',
            'isVerified',
            'createdAt',
            'updatedAt',
          ])
        })
        .preload('category')
        .preload('subcategory')
        .preload('state')
        .preload('city')
        .firstOrFail()

      if (product.status === 'published' && product.userId !== user?.id) {
        await product.merge({ views: (product.views || 0) + 1 }).save()
      }

      const serialized = product.toJSON()
      const data = {
        ...serialized,
        defaultImageUrl:
          serialized.defaultImageUrl || serialized.files?.[0]?.fileUrl || null,
        subCategoryId: serialized.subcategoryId,
      }

      logger.info('Product fetched successfully')
      return response.ok({
        success: true,
        message: 'Product fetched successfully',
        data,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async update({ auth, logger, response, request, params }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const product = await Product.findOrFail(params.id)

      // Allow product owner or admin
      if (product.userId !== user.id && user.role !== 'admin') {
        return response.forbidden({
          success: false,
          message: 'Unauthorized to update this product',
        })
      }

      const rawBody = request.body() || {}
      if (user.role !== 'admin' && rawBody.status === 'published') {
        return response.forbidden({
          success: false,
          message: 'Only administrators can publish products',
        })
      }

      const isSubscribed = user.subscriptionStatus === 'active' || user.role === 'admin'
      const {
        files,
        removedImages,
        meta: incomingMeta,
        fileCaptions,
        existingFileCaptions,
        ...payload
      } = await request.validateUsing(updateProductValidator)

      if (user.role !== 'admin' && payload.status === 'published') {
        return response.forbidden({
          success: false,
          message: 'Only administrators can publish products',
        })
      }
      const fileCaptionsMap = parseJsonObject(fileCaptions)

      const existingFiles = await product.related('files').query()
      const newFiles: MultipartFile[] = []

      if (files && Array.isArray(files)) {
        for (const file of files) {
          if ((file.type === 'video' || file.type?.startsWith('video/')) && !isSubscribed) {
            return response.forbidden({
              success: false,
              message: 'Only subscribed users can upload videos.',
            })
          }
          if ((file.type === 'image' || file.type?.startsWith('image/')) && file.size > 10 * 1024 * 1024) {
            return response.badRequest({
              success: false,
              message: 'Image file size should not exceed 10MB',
            })
          }

          const fileExists = existingFiles.some(
            (existingFile) => existingFile.fileName === file.clientName
          )

          if (!fileExists) {
            newFiles.push(file)
          }
        }
      }

      // Handle removed images (from array or JSON string)
      let imagesToRemove: string[] = []
      if (Array.isArray(removedImages)) {
        imagesToRemove = removedImages
      } else {
        const rawRemoved = request.input('removedImages')
        if (typeof rawRemoved === 'string') {
          try {
            const parsed = JSON.parse(rawRemoved)
            if (Array.isArray(parsed)) {
              imagesToRemove = parsed
            }
          } catch {}
        }
      }

      const isMediaOrFullEdit =
        files !== undefined || imagesToRemove.length > 0 || payload.title !== undefined
      if (isMediaOrFullEdit) {
        const removableCount = existingFiles.filter((f) => imagesToRemove.includes(f.id)).length
        const projectedMediaCount = existingFiles.length - removableCount + newFiles.length
        if (projectedMediaCount < 2) {
          return response.badRequest({
            success: false,
            message: 'A product must have at least 2 images or videos',
          })
        }
      }

      if (newFiles.length > 0) {
        const results = await FilesService.uploadFiles(newFiles)
        const validResults = results.filter((r) => r.url && r.filename)

        const uploadedFiles = validResults.map(({ filename, url, metaData }) => ({
          fileName: filename,
          fileUrl: url,
          fileType: this.resolveFileType(metaData.type),
          productId: product.id,
          meta: buildFileMetaWithCaption(metaData, fileCaptionsMap),
        }))

        for (const fileInfo of uploadedFiles) {
          await FilesService.createProductFile(fileInfo as ProductFile)
        }

        if (validResults.length > 0 && !product.defaultImageUrl) {
          product.defaultImageUrl =
            validResults.find((r) => this.resolveFileType(r.metaData.type) === 'image')?.url ||
            validResults[0].url
        }
      }

      if (imagesToRemove.length > 0) {
        for (const imageId of imagesToRemove) {
          const imageToDelete = await ProductFile.find(imageId)
          if (imageToDelete && imageToDelete.productId === product.id) {
            try {
              await aws.deleteFile(imageToDelete.fileName)
            } catch (err) {
              logger.warn({ err }, 'Could not delete product file from storage')
            }
            await imageToDelete.delete()
          }
        }
      }

      await product
        .merge({
          ...payload,
          ...('brand' in rawBody ? { brand: (payload.brand || null) as any } : {}),
          ...('model' in rawBody ? { model: (payload.model || null) as any } : {}),
          ...('specifications' in rawBody
            ? { specifications: (payload.specifications || null) as any }
            : {}),
          ...(incomingMeta !== undefined
            ? { meta: mergeJsonMeta(product.meta, incomingMeta) }
            : {}),
          subcategoryId:
            payload.subcategoryId !== undefined || 'subcategoryId' in rawBody
              ? payload.subcategoryId || null
              : product.subcategoryId,
        })
        .save()

      await product.load('files')
      await updateExistingFilesCaptions(product.files, existingFileCaptions)
      if (product.files.length > 0) {
        const currentDefaultStillExists = product.files.some(
          (f) => f.fileUrl === product.defaultImageUrl
        )
        if (!currentDefaultStillExists) {
          product.defaultImageUrl = product.files[0].fileUrl
          await product.save()
        }
      } else {
        product.defaultImageUrl = null
        await product.save()
      }

      await product.load('category')
      if (product.subcategoryId) {
        await product.load('subcategory')
      }
      await product.load('state')
      if (product.cityId) {
        await product.load('city')
      }
      await product.load('user')

      logger.info('Product updated successfully')
      return response.ok({
        success: true,
        message: 'Product updated successfully',
        data: product,
      })
    } catch (error) {
      logger.error(error)
      return response.badRequest(getErrorObject(error))
    }
  }

  async myProducts({ auth, response, request, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      const page = Number(request.input('page', 1)) || 1
      const limit = Number(request.input('limit', 12)) || 12
      const { status, categories, locations, pricing, condition, search } = request.qs()

      const normalizedStatus = status?.toString().trim().toLowerCase()
      const effectiveStatus =
        normalizedStatus && normalizedStatus !== 'all' ? normalizedStatus : null

      const products = await Product.query()
        .where('userId', user.id)
        .if(effectiveStatus, (query) => {
          if (effectiveStatus === 'sold') {
            query.where('availability', 'sold')
          } else {
            query.where('status', effectiveStatus!)
            query.where('availability', '!=', 'sold')
          }
        })
        .if(search, (query) => {
          query.where((builder) => {
            builder.where('title', 'ilike', `%${search}%`)
            builder.orWhere('brand', 'ilike', `%${search}%`)
            builder.orWhere('model', 'ilike', `%${search}%`)
          })
        })
        .if(condition && condition !== 'all', (query) => {
          query.where('condition', condition)
        })
        .if(categories, (query) => {
          try {
            const parsed = JSON.parse(categories)
            if (Array.isArray(parsed) && parsed.length > 0) {
              query.whereIn('categoryId', parsed)
            }
          } catch {}
        })
        .if(locations, (query) => {
          try {
            const parsed = JSON.parse(locations)
            if (Array.isArray(parsed) && parsed.length > 0) {
              query.whereIn('stateId', parsed)
            }
          } catch {}
        })
        .if(pricing, (query) => {
          try {
            const parsedPricing = JSON.parse(pricing)
            const pricingArray = Array.isArray(parsedPricing) ? parsedPricing : [parsedPricing]
            pricingArray.forEach((priceFilter) => {
              if (typeof priceFilter !== 'string') return
              const match = priceFilter.match(/(\d+)([+-])/)
              if (match) {
                const [, priceValue, operator] = match
                const price = parseInt(priceValue, 10)
                if (operator === '+') {
                  query.where('price', '>=', price)
                } else if (operator === '-') {
                  query.where('price', '<=', price)
                }
              }
            })
          } catch {}
        })
        .preload('files')
        .preload('category')
        .preload('subcategory')
        .preload('state')
        .preload('city')
        .orderBy('created_at', 'desc')
        .paginate(page, limit)

      const serialized = products.toJSON() as { data: any[]; meta: any }
      const data = serialized.data.map((item) => {
        const product = typeof item.toJSON === 'function' ? item.toJSON() : item
        return {
          ...product,
          defaultImageUrl:
            product.defaultImageUrl || product.files?.[0]?.fileUrl || null,
          subCategoryId: product.subcategoryId,
        }
      })

      logger.info('User products fetched successfully')
      return response.ok({
        success: true,
        message: 'Products fetched successfully',
        data: {
          data,
          meta: serialized.meta,
        },
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async updateProductStatus({ auth, bouncer, logger, response, request, params }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const { status, reason } = await vine
        .compile(
          vine.object({
            status: vine.enum(['published', 'rejected', 'closed', 'pending', 'draft']),
            reason: vine.string().optional().requiredWhen('status', '=', 'rejected'),
          })
        )
        .validate(request.body())

      const product = await Product.findOrFail(params.id)
      const productOwner = await User.findOrFail(product.userId)
      const productMeta = product.meta ? JSON.parse(product.meta) : {}

      await product
        .merge({
          status,
          meta: JSON.stringify({
            ...productMeta,
            rejectedReason: status === 'rejected' ? reason : undefined,
          }),
        })
        .save()

      if (status === 'published') {
        await mail.send(
          new PropertyPublishedNotification({
            userEmail: productOwner.email,
            userName: productOwner.fullName || productOwner.email,
            propertyTitle: product.title,
            propertyId: product.id,
          })
        )
      } else if (status === 'rejected') {
        await mail.send(
          new PropertyRejectedNotification({
            userEmail: productOwner.email,
            userName: productOwner.fullName || productOwner.email,
            propertyTitle: product.title,
            propertyId: product.id,
            reason: reason || 'No reason provided',
          })
        )
      }

      logger.info('Product status updated successfully')
      return response.ok({
        success: true,
        message: 'Product status updated successfully',
        data: product,
      })
    } catch (error) {
      return response.status(getErrorStatus(error)).send(getErrorObject(error))
    }
  }

  async destroy({ auth, logger, response, params }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const product = await Product.findOrFail(params.id)

      // Allow product owner or admin
      if (product.userId !== user.id && user.role !== 'admin') {
        return response.forbidden({
          success: false,
          message: 'Unauthorized to delete this product',
        })
      }

      if (product.availability === 'sold') {
        return response.badRequest({
          success: false,
          message: 'Cannot delete a sold product',
        })
      }

      const existingOrder = await Order.query()
        .where('itemType', 'product')
        .where('itemId', product.id)
        .whereIn('status', ['IN_ESCROW', 'DELIVERED', 'DISPUTED', 'RELEASED', 'WITHHELD'])
        .first()

      if (existingOrder) {
        return response.badRequest({
          success: false,
          message: 'Cannot delete a product that has an active or completed escrow order',
        })
      }

      const files = await product.related('files').query()
      for (const file of files) {
        try {
          await FilesService.deleteProductFile(file.id)
        } catch (err) {
          logger.warn({ err, fileId: file.id }, 'Failed to delete product file')
          await file.delete()
        }
      }

      await product.delete()

      logger.info('Product deleted successfully')
      return response.ok({
        success: true,
        message: 'Product deleted successfully',
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }
}
