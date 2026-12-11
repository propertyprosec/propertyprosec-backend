import { getErrorObject } from '#helpers/error'
import type { HttpContext } from '@adonisjs/core/http'
import InspectionDetail from '#models/inspection_detail'
import Transaction from '#models/transaction'
import User from '#models/user'
import Property from '#models/property'
import vine from '@vinejs/vine'
import mail from '@adonisjs/mail/services/main'
import InspectionApprovedNotification from '#mails/inspection_approved_notification'
import InspectionRejectedNotification from '#mails/inspection_rejected_notification'
import InspectionCompletedNotification from '#mails/inspection_completed_notification'

export default class InspectionDetailsController {
  async store({ request, auth, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const payload = await request.validateUsing(
        vine.compile(
          vine.object({
            inspectionReport: vine.string(),
            propertyId: vine.string(),
            name: vine.string().minLength(3),
            email: vine.string().email(),
            phoneNumber: vine.string().mobile().minLength(11),
            reference: vine.string().optional(),
          })
        )
      )

      const verifiedPayment = payload.reference
        ? await Transaction.query()
            .where('reference', payload.reference)
            .where('userId', user.id)
            .where('transactionType', 'PROPERTY_INSPECTION')
            .where('status', 'SUCCESS')
            .first()
        : null

      if (!verifiedPayment) {
        return response.paymentRequired({
          success: false,
          message: 'A verified inspection payment is required before creating an inspection booking.',
        })
      }

      const inspectionDetails = await InspectionDetail.create({
        ...payload,
        userId: user.id,
        inspectionStatus: 'PENDING',
      })

      return response.ok({
        success: true,
        message: 'Inspection details created successfully!',
        inspectionDetails,
      })
    } catch (error) {
      logger.error('Error creating inspection details', error)
      return response.badRequest(getErrorObject(error))
    }
  }

  async index({ auth, request, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const isAdmin = auth.user!.role === 'admin'

      const { page = 1, limit = 10, status, search } = request.qs()

      if (status && !['PENDING', 'COMPLETED'].includes(String(status).toUpperCase())) {
        return response.badRequest({
          success: false,
          message: 'Invalid inspection status. Allowed values are PENDING or COMPLETED.',
        })
      }

      const query = InspectionDetail.query()
        .preload('user', (userQuery) => {
          userQuery.select(['id', 'fullName', 'email', 'phoneNumber'])
        })
        .preload('property', (propertyQuery) => {
          propertyQuery.select(['id', 'title', 'address', 'price'])
        })
        .orderBy('createdAt', 'desc')

      // If not admin, show user's own inspections or inspections on properties owned by the user
      if (!isAdmin) {
        query.where((builder) => {
          builder
            .where('userId', auth.user!.id)
            .orWhereHas('property', (pq) => pq.where('userId', auth.user!.id))
        })
      }

      if (status) {
        query.where('inspectionStatus', String(status).toUpperCase())
      }

      if (search) {
        query.where((builder) => {
          builder
            .whereHas('user', (userQuery) => {
              userQuery
                .where('full_name', 'ILIKE', `%${search}%`)
                .orWhere('email', 'ILIKE', `%${search}%`)
            })
            .orWhereHas('property', (propertyQuery) => {
              propertyQuery
                .where('title', 'ILIKE', `%${search}%`)
                .orWhere('address', 'ILIKE', `%${search}%`)
            })
            .orWhere('name', 'ILIKE', `%${search}%`)
            .orWhere('email', 'ILIKE', `%${search}%`)
        })
      }

      let baseStatsQuery = InspectionDetail.query()

      if (!isAdmin) {
        baseStatsQuery = baseStatsQuery.where((builder) => {
          builder
            .where('userId', auth.user!.id)
            .orWhereHas('property', (pq) => pq.where('userId', auth.user!.id))
        })
      }

      const [inspections, totalResult, completedResult, approvedResult] = await Promise.all([
        query.paginate(page, limit),
        baseStatsQuery.clone().count('*').first(),
        baseStatsQuery.clone().where('inspectionStatus', 'COMPLETED').count('*').first(),
        baseStatsQuery
          .clone()
          .where('approval_status', 'approved')
          .count('*')
          .first()
          .catch(() => null),
      ])

      const formattedInspections = inspections.toJSON()

      const statistics = {
        totalInspections: Number(totalResult?.$extras.count) || 0,
        completedInspections: Number(completedResult?.$extras.count) || 0,
        approvedInspections: Number(approvedResult?.$extras.count) || 0,
      }

      const transformedData = formattedInspections.data.map((inspection) => {
        return {
          id: inspection.id,
          userId: inspection.userId,
          propertyId: inspection.propertyId,
          user: inspection.user,
          property: inspection.property,
          status: inspection.inspectionStatus === 'COMPLETED' ? 'Completed' : 'Pending',
          inspectionAmount: inspection.inspectionAmount,
          inspectionStatus: inspection.inspectionStatus,
          approvalStatus: inspection.approvalStatus || 'pending',
          inspectionReport: inspection.inspectionReport,
          paymentDate: inspection.createdAt,
          createdAt: inspection.createdAt,
          updatedAt: inspection.updatedAt,
          name: inspection.name,
          email: inspection.email,
          phoneNumber: inspection.phoneNumber,
          inspectionDate: inspection.inspectionDate,
        }
      })

      return response.ok({
        success: true,
        message: 'Inspection payments fetched successfully!',
        data: transformedData,
        statistics: statistics,
        meta: {
          total: formattedInspections.meta.total,
          per_page: formattedInspections.meta.per_page,
          current_page: formattedInspections.meta.current_page,
          last_page: formattedInspections.meta.last_page,
          first_page: formattedInspections.meta.first_page,
          first_page_url: formattedInspections.meta.first_page_url,
          last_page_url: formattedInspections.meta.last_page_url,
          next_page_url: formattedInspections.meta.next_page_url,
          previous_page_url: formattedInspections.meta.previous_page_url,
        },
      })
    } catch (error) {
      logger.error('Error fetching inspection payments', error)
      return response.badRequest(getErrorObject(error))
    }
  }

  async show({ auth, params, response, logger }: HttpContext) {
    try {
      await auth.authenticate()

      const { id } = params

      if (!id) {
        return response.badRequest({
          success: false,
          message: 'Inspection ID is required',
        })
      }

      const inspection = await InspectionDetail.query()
        .where('id', id)
        .preload('user', (userQuery) => {
          userQuery.select(['id', 'fullName', 'email', 'phoneNumber'])
        })
        .preload('property', (propertyQuery) => {
          propertyQuery.select(['id', 'title', 'address', 'price'])
        })
        .firstOrFail()

      // Check if user has permission to view this inspection
      const isAdmin = auth.user!.role === 'admin'
      if (!isAdmin && inspection.userId !== auth.user!.id) {
        return response.forbidden({
          success: false,
          message: 'You do not have permission to view this inspection',
        })
      }

      const transformedData = {
        id: inspection.id,
        userId: inspection.userId,
        propertyId: inspection.propertyId,
        user: inspection.user,
        property: inspection.property,
        status: inspection.inspectionStatus === 'COMPLETED' ? 'completed' : 'pending',
        amount: inspection.inspectionAmount,
        inspectionStatus: inspection.inspectionStatus,
        approvalStatus: inspection.approvalStatus || 'pending',
        inspectionReport: inspection.inspectionReport,
        paymentDate: inspection.createdAt,
        createdAt: inspection.createdAt,
        updatedAt: inspection.updatedAt,
        name: inspection.name,
        email: inspection.email,
        phoneNumber: inspection.phoneNumber,
        inspectionDate: inspection.inspectionDate,
      }

      return response.ok({
        success: true,
        message: 'Inspection payment fetched successfully!',
        data: transformedData,
      })
    } catch (error) {
      logger.error('Error fetching inspection payment', error)
      return response.badRequest(getErrorObject(error))
    }
  }

  async updateApprovalStatus({ auth, params, request, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      if (user.role !== 'admin') {
        return response.forbidden({
          success: false,
          message: 'Only administrators can approve or reject inspection requests',
        })
      }

      const { id } = params
      if (!id) {
        return response.badRequest({
          success: false,
          message: 'Inspection ID is required',
        })
      } // Validate request body
      const payload = await request.validateUsing(
        vine.compile(
          vine.object({
            approvalStatus: vine.string().in(['approved', 'rejected']),
          })
        )
      )

      const inspection = await InspectionDetail.findOrFail(id)

      inspection.approvalStatus = payload.approvalStatus as 'approved' | 'rejected'

      await inspection.save()

      // Send email notification to the inspection requester
      const inspectionUser = await User.findOrFail(inspection.userId)
      const property = await Property.findOrFail(inspection.propertyId)

        if (payload.approvalStatus === 'approved') {
          await mail.send(
            new InspectionApprovedNotification({
              userEmail: inspectionUser.email,
              userName: inspectionUser.fullName || inspectionUser.email,
              propertyTitle: property.title,
              inspectionId: inspection.id,
              inspectionAmount: Number(inspection.inspectionAmount || 0),
            })
          )
      } else {
          await mail.send(
            new InspectionRejectedNotification({
              userEmail: inspectionUser.email,
              userName: inspectionUser.fullName || inspectionUser.email,
              propertyTitle: property.title,
              inspectionId: inspection.id,
              reason: 'Inspection request was not approved',
            })
          )
      }

      return response.ok({
        success: true,
        message: `Inspection request ${payload.approvalStatus} successfully!`,
        data: {
          id: inspection.id,
          inspectionStatus: inspection.inspectionStatus,
        },
      })
    } catch (error) {
      logger.error('Error updating inspection approval status', error)
      return response.badRequest(getErrorObject(error))
    }
  }

  async updateInspectionStatus({ auth, params, request, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      // Verify user is admin
      if (user.role !== 'admin') {
        return response.forbidden({
          success: false,
          message: 'Only administrators can update inspection status',
        })
      }

      const { id } = params
      if (!id) {
        return response.badRequest({
          success: false,
          message: 'Inspection ID is required',
        })
      }

      console.log('ID:', id)

      // Validate request body
      const payload = await request.validateUsing(
        vine.compile(
          vine.object({
            inspectionStatus: vine.string().in(['PENDING', 'COMPLETED']),
            inspectionReport: vine.string().optional(),
            inspectionDate: vine.string().optional(),
          })
        )
      )

      const inspection = await InspectionDetail.findOrFail(id)
      inspection.inspectionStatus = payload.inspectionStatus as 'PENDING' | 'COMPLETED'
      if (payload.inspectionReport !== undefined) {
        inspection.inspectionReport = payload.inspectionReport
      }
      if (payload.inspectionDate !== undefined) {
        inspection.inspectionDate = payload.inspectionDate
      }
      await inspection.save()

      // Send email notification if inspection is completed and has a report
      if (payload.inspectionStatus === 'COMPLETED' && inspection.inspectionReport) {
        const inspectionUser = await User.findOrFail(inspection.userId)
        const property = await Property.findOrFail(inspection.propertyId)

          await mail.send(
            new InspectionCompletedNotification({
              userEmail: inspectionUser.email,
              userName: inspectionUser.fullName || inspectionUser.email,
              propertyTitle: property.title,
              inspectionId: inspection.id,
              inspectionReport: inspection.inspectionReport,
            })
          )
      }

      return response.ok({
        success: true,
        message: `Inspection status updated to ${payload.inspectionStatus} successfully!`,
        data: {
          id: inspection.id,
          inspectionStatus: inspection.inspectionStatus,
        },
      })
    } catch (error) {
      logger.error('Error updating inspection status', error)
      return response.badRequest(getErrorObject(error))
    }
  }
}
