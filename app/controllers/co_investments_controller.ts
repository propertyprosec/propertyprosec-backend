import { getErrorObject } from '#helpers/error'
import CoInvestmentProject from '#models/co_investment_project'
import CoInvestmentShare from '#models/co_investment_share'
import Payment from '#models/payment'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import vine from '@vinejs/vine'
import { nanoid } from 'nanoid'

const createProjectValidator = vine.compile(
  vine.object({
    title: vine.string().trim().minLength(3),
    description: vine.string().trim().minLength(10),
    location: vine.string().trim().minLength(2),
    targetAmount: vine.number().positive(),
    totalSlots: vine.number().min(2),
    expectedRoiPercent: vine.number().min(0).optional(),
    holdingPeriodMonths: vine.number().min(1).optional(),
    propertyId: vine.string().trim().optional(),
    currency: vine.string().trim().maxLength(3).optional(),
    imageUrl: vine.string().trim().optional(),
  })
)

const investValidator = vine.compile(
  vine.object({
    slots: vine.number().min(1),
    paymentReference: vine.string().trim().optional(),
  })
)

export default class CoInvestmentsController {
  async index({ request, response }: HttpContext) {
    try {
      const { page = 1, limit = 20, status } = request.qs()
      const query = CoInvestmentProject.query()
        .preload('creator', (u) => u.select('id', 'fullName', 'email', 'role'))
        .preload('property', (p) => p.select('id', 'title', 'address', 'defaultImageUrl'))
        .preload('shares')

      if (status && status !== 'ALL') {
        query.where('status', status)
      }

      const projects = await query.orderBy('createdAt', 'desc').paginate(page, limit)
      return response.ok({
        success: true,
        message: 'Co-investment projects fetched successfully',
        data: projects.toJSON(),
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async myInvestments({ auth, response }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      const [shares, createdProjects] = await Promise.all([
        CoInvestmentShare.query()
          .where('investorId', user.id)
          .preload('project', (p) => {
            p.preload('creator', (u) => u.select('id', 'fullName', 'email'))
          })
          .orderBy('createdAt', 'desc'),
        CoInvestmentProject.query()
          .where('createdBy', user.id)
          .preload('shares')
          .orderBy('createdAt', 'desc'),
      ])

      return response.ok({
        success: true,
        message: 'My co-investments fetched successfully',
        data: {
          shares,
          createdProjects,
        },
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async show({ params, response }: HttpContext) {
    try {
      const project = await CoInvestmentProject.query()
        .where('id', params.id)
        .preload('creator', (u) => u.select('id', 'fullName', 'email', 'role'))
        .preload('property')
        .preload('shares', (s) => {
          s.preload('investor', (u) => u.select('id', 'fullName', 'avatarUrl'))
        })
        .firstOrFail()

      const serialized = project.toJSON()
      if (Array.isArray(serialized.shares)) {
        serialized.shares = serialized.shares.map((share: any) => {
          const { amountPaid: _a, paymentReference: _p, ...publicShare } = share
          if (publicShare.investor) {
            const { email: _e, ...publicInvestor } = publicShare.investor
            publicShare.investor = publicInvestor
          }
          return publicShare
        })
      }

      return response.ok({
        success: true,
        message: 'Co-investment project fetched successfully',
        data: serialized,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async store({ auth, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      if (!['admin', 'landlord', 'developer', 'lawyer'].includes(user.role)) {
        return response.forbidden({
          success: false,
          message: 'Only landlords, developers, lawyers, or admins can create co-investment offerings.',
        })
      }

      const payload = await request.validateUsing(createProjectValidator)
      const totalSlots = Math.floor(payload.totalSlots)
      const targetAmount = Math.round(payload.targetAmount * 100) / 100
      const pricePerSlot = Math.round((targetAmount / totalSlots) * 100) / 100

      const project = await CoInvestmentProject.create({
        propertyId: payload.propertyId || null,
        createdBy: user.id,
        title: payload.title,
        description: payload.description,
        location: payload.location,
        currency: payload.currency || 'NGN',
        targetAmount,
        amountRaised: 0,
        totalSlots,
        availableSlots: totalSlots,
        pricePerSlot,
        expectedRoiPercent: payload.expectedRoiPercent ?? null,
        holdingPeriodMonths: payload.holdingPeriodMonths ?? null,
        status: 'OPEN',
        imageUrl: payload.imageUrl || null,
      })

      return response.created({
        success: true,
        message: 'Co-investment project created successfully',
        data: project,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  static async recordSlotInvestment(params: {
    projectId: string
    investorId: string
    slots: number
    paymentReference?: string
  }) {
    return db.transaction(async (trx) => {
      if (params.paymentReference) {
        const existingShare = await CoInvestmentShare.query({ client: trx })
          .where('paymentReference', params.paymentReference)
          .first()
        if (existingShare) {
          const existingProject = await CoInvestmentProject.query({ client: trx })
            .where('id', existingShare.projectId)
            .firstOrFail()
          return { share: existingShare, project: existingProject }
        }
      }

      const project = await CoInvestmentProject.query({ client: trx })
        .where('id', params.projectId)
        .forUpdate()
        .firstOrFail()

      if (project.status !== 'OPEN') {
        throw new Error(`Co-investment project is currently ${project.status}.`)
      }

      const slots = Math.floor(params.slots)
      if (!Number.isFinite(slots) || slots < 1) {
        throw new Error('Slots must be at least 1.')
      }

      if (slots > Number(project.availableSlots)) {
        throw new Error(`Only ${project.availableSlots} slots remain available.`)
      }

      const amountPaid = Math.round(Number(project.pricePerSlot) * slots * 100) / 100
      const ownershipPercent = Math.round((slots / Number(project.totalSlots)) * 10000) / 100

      const share = await CoInvestmentShare.create(
        {
          projectId: project.id,
          investorId: params.investorId,
          slots,
          amountPaid,
          ownershipPercent,
          paymentReference: params.paymentReference || `COINV-${nanoid(10)}`,
          status: 'ACTIVE',
        },
        { client: trx }
      )

      project.availableSlots = Number(project.availableSlots) - slots
      if (project.availableSlots <= 0) {
        project.availableSlots = 0
        project.amountRaised = Number(project.targetAmount)
        project.status = 'FUNDED'
      } else {
        project.amountRaised = Math.round((Number(project.amountRaised) + amountPaid) * 100) / 100
      }
      await project.useTransaction(trx).save()

      return { share, project }
    })
  }

  async invest({ auth, params, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const payload = await request.validateUsing(investValidator)

      if (!payload.paymentReference) {
        return response.paymentRequired({
          success: false,
          message: 'A verified payment reference is required to acquire co-ownership slots.',
        })
      }

      const verifiedPayment = await Payment.query()
        .where('reference', payload.paymentReference)
        .where('userId', user.id)
        .where('status', 'SUCCESS')
        .first()

      if (!verifiedPayment) {
        return response.paymentRequired({
          success: false,
          message: 'Payment has not been verified for this co-investment request.',
        })
      }

      const result = await CoInvestmentsController.recordSlotInvestment({
        projectId: params.id,
        investorId: user.id,
        slots: payload.slots,
        paymentReference: payload.paymentReference,
      })

      return response.created({
        success: true,
        message: 'Co-ownership slots acquired successfully',
        data: result,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }
}
