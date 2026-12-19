import { getErrorObject, getErrorStatus } from '#helpers/error'
import { resolveAdminPermissions, resolveAdminSubRole } from '#helpers/admin_permissions'
import User from '#models/user'
import Otp from '#models/otp'
import UserService from '#services/user'
import FilesService from '#services/files'
import ProfileFile from '#models/profile_file'
import { updateProfileValidator } from '#validators/user_profile'
import type { HttpContext } from '@adonisjs/core/http'
import hash from '@adonisjs/core/services/hash'
import { FILE_CATEGORY_ENUM } from '#interfaces/file'
import db from '@adonisjs/lucid/services/db'
import PropertyPurchase from '#models/property_purchase'
import InspectionDetail from '#models/inspection_detail'
import Product from '#models/product'
import Property from '#models/property'
import SubscriptionLifecycleService from '#services/subscription_lifecycle'
import { DateTime } from 'luxon'

export default class UsersController {
  async me({ auth, response, logger }: HttpContext) {
    try {
      await auth.check()
      if (!auth.user) {
        return response.unauthorized({
          success: false,
          message: 'User not authenticated',
        })
      }

      await SubscriptionLifecycleService.processExpiredSubscriptions(auth.user.id)

      const user = await User.query()
        .where('id', auth.user.id)
        .preload('properties', (query) => {
          query.select('id', 'title', 'status', 'availability', 'price', 'createdAt')
        })
        .preload('propertyAccessRequests')
        .preload('profileFiles')
        .preload('subscription', (query) => {
          query.preload('plan')
        })
        .first()

      const activePlan = user?.subscriptionStatus === 'active' ? user.subscription?.plan : null
      const resolvedPostLimit =
        user?.role === 'admin'
          ? Infinity
          : await SubscriptionLifecycleService.resolveEffectivePostLimit(activePlan)
      const productCountResult = user
        ? await Product.query().where('userId', user.id).count('* as total')
        : []
      const productCount = Number(productCountResult[0]?.$extras?.total ?? 0)
      const propertyCount = user?.properties?.length ?? 0

      const serializedUser = user
        ? {
            ...user.toJSON(),
            uploadLimits: {
              propertyCount,
              productCount,
              postLimit: Number.isFinite(resolvedPostLimit) ? resolvedPostLimit : null,
              canUploadVideo:
                user.role === 'admin' ||
                SubscriptionLifecycleService.canUploadVideo(
                  activePlan,
                  user.subscriptionStatus === 'active'
                ),
            },
            ...(user.role === 'admin'
              ? {
                  resolvedAdminRole: resolveAdminSubRole(user),
                  resolvedAdminPermissions: resolveAdminPermissions(user),
                }
              : {}),
          }
        : null

      return response.ok({
        success: true,
        message: 'User data fetched successfully',
        data: serializedUser,
      })
    } catch (error) {
      logger.error(error)
      return response.badRequest({
        success: false,
        message: 'Failed to fetch user data',
      })
    }
  }

  async requestChangeOtp({ auth, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      await UserService.verifyEmail(user)

      return response.ok({
        success: true,
        message: 'Verification OTP sent to your registered email.',
      })
    } catch (error) {
      logger.error(error)
      return response.badRequest(getErrorObject(error))
    }
  }

  async updateProfile({ auth, request, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      const payload = await request.validateUsing(updateProfileValidator, {
        meta: {
          userId: user.id,
          currentPhone: user.phoneNumber,
          currentBankAccountNumber: user.bankAccountNumber,
        },
      })

      if (payload.password && payload.oldPassword) {
        await this.verifyAndUpdatePassword(user, payload.oldPassword, payload.password)
      }

      const updatedUser = await this.updateUserInfo(user, payload)

      await this.handleFileUploads(payload, user.id)

      await updatedUser.load('profileFiles')

      logger.info(`Profile updated for user ${user.id}`)

      return response.ok({
        success: true,
        message: 'Profile updated successfully',
        data: updatedUser,
      })
    } catch (error) {
      logger.error(error)
      return response.badRequest(getErrorObject(error))
    }
  }

  private async verifyAndUpdatePassword(user: User, oldPassword: string, newPassword: string) {
    const isPasswordValid = await hash.verify(user.password, oldPassword)
    if (!isPasswordValid) {
      throw new Error('Old password is incorrect')
    }
    user.password = newPassword
  }

  private async updateUserInfo(user: User, payload: any) {
    const incomingPhone =
      typeof payload.phoneNumber === 'string' ? payload.phoneNumber.trim() : payload.phoneNumber
    const incomingBankName =
      typeof payload.bankName === 'string' ? payload.bankName.trim() : payload.bankName
    const incomingBankNumber =
      typeof payload.bankAccountNumber === 'string'
        ? payload.bankAccountNumber.trim()
        : payload.bankAccountNumber
    const incomingBankAccountName =
      typeof payload.bankAccountName === 'string'
        ? payload.bankAccountName.trim()
        : payload.bankAccountName

    const isPhoneChanging =
      incomingPhone !== undefined &&
      incomingPhone !== null &&
      incomingPhone !== '' &&
      incomingPhone !== (user.phoneNumber || '')

    const isBankChanging =
      (incomingBankNumber !== undefined &&
        incomingBankNumber !== null &&
        incomingBankNumber !== '' &&
        incomingBankNumber !== (user.bankAccountNumber || '')) ||
      (incomingBankName !== undefined &&
        incomingBankName !== null &&
        incomingBankName !== '' &&
        incomingBankName !== (user.bankName || '')) ||
      (incomingBankAccountName !== undefined &&
        incomingBankAccountName !== null &&
        incomingBankAccountName !== '' &&
        incomingBankAccountName !== (user.bankAccountName || ''))

    const hasExistingBank = Boolean(user.bankAccountNumber || user.bankName || user.bankAccountName)

    if (isPhoneChanging && user.phoneNumber) {
      const lastPhoneUpdate = user.phoneUpdatedAt || user.createdAt
      if (DateTime.now().diff(lastPhoneUpdate, 'days').days < 365) {
        throw new Error('Phone number can only be changed after 1 year from your last update.')
      }
    }

    if (isBankChanging && hasExistingBank) {
      const lastBankUpdate = user.bankUpdatedAt || user.createdAt
      if (DateTime.now().diff(lastBankUpdate, 'days').days < 365) {
        throw new Error(
          'Bank account details can only be changed after 1 year from your last update.'
        )
      }
    }

    if ((isPhoneChanging && user.phoneNumber) || (isBankChanging && hasExistingBank)) {
      const storedOtp = await Otp.findBy('userId', user.id)
      const providedOtp = payload.changeOtp ? String(payload.changeOtp).trim() : ''
      if (!storedOtp || !providedOtp || storedOtp.code !== providedOtp || storedOtp.expiresAt <= DateTime.now()) {
        throw new Error(
          'A valid OTP sent to your registered email is required to change your phone number or bank details.'
        )
      }
      await storedOtp.delete()
    }

    const rawFields: Record<string, any> = {
      fullName: payload.fullName,
      phoneNumber: incomingPhone || undefined,
      businessName: payload.businessName,
      businessRegNo: payload.businessRegNo,
      businessAddress: payload.businessAddress,
      nationality: payload.nationality,
      stateOfResidence: payload.stateOfResidence,
      cityOfResidence: payload.cityOfResidence,
      homeAddress: payload.homeAddress,
      stateOfOrigin: payload.stateOfOrigin,
      nin: payload.nin,
      bvn: payload.bvn,
      nextOfKinName: payload.nextOfKinName ?? payload.nextOfKin,
      religion: payload.religion,
      monthlySalary: payload.monthlySalary,
      bankName: incomingBankName || undefined,
      bankAccountNumber: incomingBankNumber || undefined,
      bankAccountName: incomingBankAccountName || undefined,
      ...(user.role === 'admin' && payload.meta !== undefined ? { meta: payload.meta } : {}),
    }

    const updatableFields = Object.fromEntries(
      Object.entries(rawFields).filter(([_, value]) => value !== undefined)
    )

    if (isPhoneChanging) {
      updatableFields.phoneUpdatedAt = DateTime.now()
    }
    if (isBankChanging || (!user.bankAccountNumber && incomingBankNumber)) {
      updatableFields.bankUpdatedAt = DateTime.now()
    }

    user.merge(updatableFields)

    if (user.fullName && user.phoneNumber && (user.homeAddress || user.businessAddress)) {
      user.hasCompletedProfile = true
    }

    return await user.save()
  }

  private async handleFileUploads(payload: any, userId: string) {
    const fileCategories = {
      approvalAgreement: FILE_CATEGORY_ENUM.APPROVAL_AGREEMENT,
      identificationCard: FILE_CATEGORY_ENUM.ID_CARD,
      idCard: FILE_CATEGORY_ENUM.ID_CARD,
      powerOfAttorney: FILE_CATEGORY_ENUM.POWER_OF_ATTORNEY,
      profileImage: FILE_CATEGORY_ENUM.PROFILE_IMAGE,
      passport: FILE_CATEGORY_ENUM.PASSPORT,
    } as const

    for (const [field, category] of Object.entries(fileCategories)) {
      if (payload[field]) {
        const files = Array.isArray(payload[field]) ? payload[field] : [payload[field]]

        for (const file of files) {
          if (file.size > 10 * 1024 * 1024) {
            throw new Error(`File ${file.clientName} exceeds maximum size of 10MB`)
          }
        }

        const results = await FilesService.uploadFiles(files)

        if (!results.length) {
          throw new Error(`Failed to upload ${category} files`)
        }

        const uploadedFiles = results.map(({ filename, url, metaData }) => {
          const mimeType = String(metaData?.type || '').toLowerCase()
          const normalizedFileType = mimeType.startsWith('image')
            ? 'image'
            : mimeType.startsWith('video')
              ? 'video'
              : 'other'

          return {
            fileName: filename,
            fileUrl: url,
            fileType: normalizedFileType,
            userId,
            fileCategory: category,
            meta: JSON.stringify(metaData),
          }
        })

        await Promise.all(
          uploadedFiles.map((fileInfo) => FilesService.createProfileFile(fileInfo as ProfileFile))
        )
      }
    }
  }

  async deleteFile({ params, response, logger, auth }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      const { id } = params
      const file = await ProfileFile.findOrFail(id)

      if (file.userId !== user.id && user.role !== 'admin') {
        return response.forbidden({
          success: false,
          message: 'You are not authorized to delete this file',
        })
      }

      await FilesService.deleteProfileFile(id)
      await user.load('profileFiles')

      return response.ok({
        success: true,
        message: 'File deleted successfully',
        data: user,
      })
    } catch (error) {
      logger.error(error)
      return response.badRequest(getErrorObject(error))
    }
  }

  public async fetchAllUsers({ auth, response, request, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const page = Number(request.input('page', 1))
      const perPage = Number(request.input('per_page', 20))
      const sortBy = request.input('sort_by', 'created_at')
      const order = request.input('order', 'desc')
      const search = request.input('search', '')

      const orderDirection = order.toLowerCase() === 'asc' ? 'asc' : 'desc'

      const sortableColumns = ['created_at', 'updated_at', 'email', 'full_name', 'role']
      const mappedSortBy =
        sortBy === 'first_name' || sortBy === 'last_name' || sortBy === 'fullName'
          ? 'full_name'
          : sortBy
      const validSortBy = sortableColumns.includes(mappedSortBy) ? mappedSortBy : 'created_at'

      const users = await User.query()
        .if(search, (query) => {
          query.where((subQuery) => {
            subQuery
              .where('fullName', 'ilike', `%${search}%`)
              .orWhere('email', 'ilike', `%${search}%`)
              .orWhere('phoneNumber', 'ilike', `%${search}%`)
              .orWhere('stateOfResidence', 'ilike', `%${search}%`)
              .orWhere('role', 'ilike', `%${search}%`)
          })
        })
        .preload('profileFiles')
        .orderBy(validSortBy, orderDirection)
        .paginate(page, perPage)

      const totalUsersCount = await db.from('users').count('* as total').first()

      const activeUsersCount = await db
        .from('users')
        .where('email_verified', true)
        .count('* as total')
        .first()

      return response.ok({
        success: true,
        message: 'Users fetched successfully',
        data: {
          users: users.toJSON().data,
          meta: users.toJSON().meta,
          totalUsers: totalUsersCount?.total || 0,
          activeUsers: activeUsersCount?.total || 0,
        },
      })
    } catch (error) {
      return response.internalServerError(getErrorObject(error))
    }
  }

  public async showAUser({ auth, response, params }: HttpContext) {
    try {
      await auth.authenticate()
      const requester = auth.user!

      if (!params.id) {
        return response.badRequest({
          success: false,
          message: 'User ID is required',
        })
      }

      const isAdminOrOwner =
        requester.role === 'admin' || requester.id === params.id

      const user = await User.query()
        .where('id', params.id)
        .preload('profileFiles', (fileQuery) => {
          if (!isAdminOrOwner) {
            fileQuery.where('file_category', 'profile_image')
          }
        })
        .if(isAdminOrOwner, (q) => q.preload('banks'))
        .firstOrFail()

      const [userProperties, userProducts] = await Promise.all([
        Property.query()
          .where('user_id', user.id)
          .if(!isAdminOrOwner, (q) => q.where('status', 'published'))
          .preload('files')
          .preload('category')
          .preload('state')
          .preload('city')
          .orderBy('created_at', 'desc')
          .limit(12),
        Product.query()
          .where('user_id', user.id)
          .if(!isAdminOrOwner, (q) => q.where('status', 'published'))
          .preload('files')
          .preload('category')
          .preload('state')
          .preload('city')
          .orderBy('created_at', 'desc')
          .limit(12),
      ])

      if (!isAdminOrOwner) {
        return response.ok({
          success: true,
          message: 'User fetched successfully',
          data: {
            id: user.id,
            fullName: user.fullName,
            role: user.role,
            email: user.email,
            phoneNumber: user.phoneNumber,
            emailVerified: user.emailVerified,
            stateOfResidence: user.stateOfResidence,
            cityOfResidence: user.cityOfResidence,
            stateOfOrigin: user.stateOfOrigin,
            nationality: user.nationality,
            businessName: user.businessName,
            businessRegNo: user.businessRegNo,
            businessAddress: user.businessAddress,
            profileFiles: user.profileFiles,
            properties: userProperties,
            products: userProducts,
            createdAt: user.createdAt,
          },
        })
      }

      return response.ok({
        success: true,
        message: 'User fetched successfully',
        data: {
          ...user.serialize(),
          properties: userProperties,
          products: userProducts,
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 500)).send(getErrorObject(error))
    }
  }

  async adminUpdateUser({ auth, request, response, params, bouncer, logger }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const { userId } = params
      const user = await User.findOrFail(userId)

      const rawBody = request.body() || {}
      const payload = await request.validateUsing(updateProfileValidator, {
        meta: {
          userId: user.id,
          currentPhone: user.phoneNumber,
          currentBankAccountNumber: user.bankAccountNumber,
        },
      })

      // Update user fields
      if (payload.fullName) user.fullName = payload.fullName
      if (payload.phoneNumber) user.phoneNumber = payload.phoneNumber
      if (payload.nin !== undefined || 'nin' in rawBody) user.nin = (payload.nin ?? null) as any
      if (payload.bvn !== undefined || 'bvn' in rawBody) user.bvn = (payload.bvn ?? null) as any
      if (payload.stateOfResidence !== undefined || 'stateOfResidence' in rawBody) {
        user.stateOfResidence = (payload.stateOfResidence ?? null) as any
      }
      if (payload.nationality !== undefined || 'nationality' in rawBody) {
        user.nationality = (payload.nationality ?? null) as any
      }
      if (payload.bankAccountNumber !== undefined || 'bankAccountNumber' in rawBody) {
        user.bankAccountNumber = (payload.bankAccountNumber ?? null) as any
      }
      if (payload.bankAccountName !== undefined || 'bankAccountName' in rawBody) {
        user.bankAccountName = (payload.bankAccountName ?? null) as any
      }
      if (payload.businessName !== undefined || 'businessName' in rawBody) {
        user.businessName = (payload.businessName || null) as any
      }
      if (payload.businessRegNo !== undefined || 'businessRegNo' in rawBody) {
        user.businessRegNo = (payload.businessRegNo || null) as any
      }
      if (payload.businessAddress !== undefined || 'businessAddress' in rawBody) {
        user.businessAddress = (payload.businessAddress || null) as any
      }
      if (payload.cityOfResidence !== undefined || 'cityOfResidence' in rawBody) {
        user.cityOfResidence = (payload.cityOfResidence || null) as any
      }
      if (payload.homeAddress !== undefined || 'homeAddress' in rawBody) {
        user.homeAddress = (payload.homeAddress || null) as any
      }
      if (payload.stateOfOrigin !== undefined || 'stateOfOrigin' in rawBody) {
        user.stateOfOrigin = (payload.stateOfOrigin || null) as any
      }
      if (
        payload.nextOfKinName !== undefined ||
        payload.nextOfKin !== undefined ||
        'nextOfKinName' in rawBody ||
        'nextOfKin' in rawBody
      ) {
        user.nextOfKinName = ((payload.nextOfKinName ?? payload.nextOfKin) || null) as any
      }
      if (payload.religion !== undefined || 'religion' in rawBody) {
        user.religion = (payload.religion || null) as any
      }
      if (payload.monthlySalary !== undefined) user.monthlySalary = payload.monthlySalary
      if (payload.bankName !== undefined || 'bankName' in rawBody) {
        user.bankName = (payload.bankName || null) as any
      }

      await user.save()

      logger.info('User updated successfully by admin')
      return response.ok({
        success: true,
        message: 'User updated successfully',
        data: user,
      })
    } catch (error) {
      logger.error(error)
      return response.status(getErrorStatus(error, 500)).send(getErrorObject(error))
    }
  }

  async getMyPurchasedProperties({ auth, request, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      const page = request.input('page', 1)
      const perPage = request.input('per_page', 20)
      const sortBy = request.input('sort_by', 'created_at')
      const order = request.input('order', 'desc')

      const orderDirection = order.toLowerCase() === 'asc' ? 'asc' : 'desc'
      const sortableColumns = ['created_at', 'updated_at', 'purchaseAmount', 'purchaseStatus']
      const validSortBy = sortableColumns.includes(sortBy) ? sortBy : 'created_at'

      const purchases = await PropertyPurchase.query()
        .where('userId', user.id)
        .preload('property', (propertyQuery) =>
          propertyQuery
            .preload('files')
            .preload('user', (userQuery) =>
              userQuery.select('id', 'fullName', 'email', 'phoneNumber')
            )
            .select('id', 'title', 'address', 'price', 'currency', 'status', 'availability', 'userId')
        )
        .orderBy(validSortBy, orderDirection)
        .paginate(page, perPage)

      return response.ok({
        success: true,
        message: 'Purchased properties fetched successfully',
        data: {
          purchases: purchases.toJSON().data,
          meta: purchases.toJSON().meta,
        },
      })
    } catch (error) {
      logger.error(error)
      return response.internalServerError(getErrorObject(error))
    }
  }

  async getMyInspectedProperties({ auth, request, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      const page = request.input('page', 1)
      const perPage = request.input('per_page', 20)
      const sortBy = request.input('sort_by', 'created_at')
      const order = request.input('order', 'desc')

      const orderDirection = order.toLowerCase() === 'asc' ? 'asc' : 'desc'
      const sortableColumns = ['created_at', 'updated_at', 'inspectionAmount', 'inspectionStatus']
      const validSortBy = sortableColumns.includes(sortBy) ? sortBy : 'created_at'

      const inspections = await InspectionDetail.query()
        .where('userId', user.id)
        .preload('property', (propertyQuery) =>
          propertyQuery
            .preload('files')
            .preload('user', (userQuery) =>
              userQuery.select('id', 'fullName', 'email', 'phoneNumber')
            )
            .select('id', 'title', 'address', 'price', 'currency', 'status', 'availability', 'userId')
        )
        .orderBy(validSortBy, orderDirection)
        .paginate(page, perPage)

      return response.ok({
        success: true,
        message: 'Inspection payments fetched successfully',
        data: {
          inspections: inspections.toJSON().data,
          meta: inspections.toJSON().meta,
        },
      })
    } catch (error) {
      logger.error(error)
      return response.internalServerError(getErrorObject(error))
    }
  }
}
