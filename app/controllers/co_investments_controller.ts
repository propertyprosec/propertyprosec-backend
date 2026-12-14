import { getErrorObject } from '#helpers/error'
import CoInvestmentProject, {
  type CoInvestmentDocCategory,
  type CoInvestmentDocumentItem,
  type CoInvestmentProjectStatus,
} from '#models/co_investment_project'
import CoInvestmentShare from '#models/co_investment_share'
import Payment from '#models/payment'
import Property from '#models/property'
import FilesService from '#services/files'
import AdminOverviewService from '#services/admin_overview'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import vine from '@vinejs/vine'
import { DateTime } from 'luxon'
import { nanoid } from 'nanoid'
import { v4 as uuidv4 } from 'uuid'

const PUBLIC_VISIBLE_STATUSES: CoInvestmentProjectStatus[] = ['OPEN', 'FUNDED', 'ACTIVE', 'CLOSED']

const createProjectValidator = vine.compile(
  vine.object({
    title: vine.string().trim().minLength(3).maxLength(180),
    description: vine.string().trim().minLength(10),
    location: vine.string().trim().minLength(2).maxLength(180),
    targetAmount: vine.number().positive(),
    totalSlots: vine.number().min(2),
    expectedRoiPercent: vine.number().min(0).max(500).optional(),
    holdingPeriodMonths: vine.number().min(1).max(240).optional(),
    propertyId: vine.string().trim().optional(),
    currency: vine.string().trim().maxLength(3).optional(),
    imageUrl: vine.string().trim().optional(),

    // Extended early-disclosure & vendor due-diligence fields
    propertyType: vine.string().trim().maxLength(60).optional(),
    developmentStage: vine
      .enum(['COMPLETED', 'UNDER_CONSTRUCTION', 'OFF_PLAN', 'LAND'])
      .optional(),
    fullAddress: vine.string().trim().maxLength(500).optional(),
    propertyValuation: vine.number().positive().optional(),
    vendorEquityPercent: vine.number().min(0).max(95).optional(),
    returnType: vine.enum(['CAPITAL_APPRECIATION', 'RENTAL_INCOME', 'HYBRID']).optional(),
    roiBasis: vine.enum(['ANNUALIZED', 'TOTAL_PERIOD']).optional(),
    payoutFrequency: vine.enum(['MONTHLY', 'QUARTERLY', 'ANNUALLY', 'AT_MATURITY']).optional(),
    minSlotsPerInvestor: vine.number().min(1).optional(),
    maxSlotsPerInvestor: vine.number().min(1).optional(),
    fundingDeadline: vine.string().trim().optional(),
    minimumFundingRule: vine.enum(['ALL_OR_NOTHING', 'FLEXIBLE']).optional(),
    managementFeePercent: vine.number().min(0).max(50).optional(),
    legalStructure: vine
      .enum(['SPV_SHAREHOLDING', 'DEED_OF_CO_OWNERSHIP', 'TRUSTEE_MANAGED'])
      .optional(),
    exitStrategy: vine.string().trim().maxLength(2000).optional(),
    riskDisclosure: vine.string().trim().maxLength(2000).optional(),
    titleDocumentType: vine.string().trim().maxLength(100).optional(),
    titleVerified: vine.boolean().optional(),
    galleryUrls: vine.array(vine.string().trim().minLength(1)).optional(),
  })
)

const investValidator = vine.compile(
  vine.object({
    slots: vine.number().min(1),
    paymentReference: vine.string().trim().optional(),
  })
)

function stripEmptyStrings(input: Record<string, any>): Record<string, any> {
  const cleaned: Record<string, any> = {}
  for (const [key, value] of Object.entries(input || {})) {
    if (value === '' || value === null || value === undefined) continue
    if (key === 'galleryUrls' && typeof value === 'string') {
      try {
        const parsed = JSON.parse(value)
        if (Array.isArray(parsed)) {
          cleaned[key] = parsed
          continue
        }
      } catch {
        // leave as-is if not JSON
      }
    }
    if (key === 'titleVerified' && typeof value === 'string') {
      cleaned[key] = value === 'true' || value === '1'
      continue
    }
    cleaned[key] = value
  }
  return cleaned
}

export function sanitizeCoInvestmentProject(
  rawProject: Record<string, any>,
  options: { includeAdminDocs?: boolean } = {}
) {
  const serialized =
    rawProject && typeof (rawProject as any).toJSON === 'function'
      ? (rawProject as any).toJSON()
      : rawProject
  const copy = { ...serialized }

  if (Array.isArray(copy.shares)) {
    copy.shares = copy.shares.map((share: any) => {
      const { amountPaid: _a, paymentReference: _p, ...publicShare } = share
      if (publicShare.investor) {
        const { email: _e, ...publicInvestor } = publicShare.investor
        publicShare.investor = publicInvestor
      }
      return publicShare
    })
  }

  const rawDocs: CoInvestmentDocumentItem[] = Array.isArray(copy.documents) ? copy.documents : []
  copy.verificationSummary = {
    titleVerified: Boolean(copy.titleVerified),
    titleDocumentType: copy.titleDocumentType || null,
    hasTitleDoc: rawDocs.some((d) => d.category === 'title_doc'),
    hasSurveyPlan: rawDocs.some((d) => d.category === 'survey_plan'),
    hasValuationReport: rawDocs.some((d) => d.category === 'valuation_report'),
    hasBuildingPermit: rawDocs.some((d) => d.category === 'building_permit'),
  }

  if (!options.includeAdminDocs) {
    copy.documents = rawDocs.filter((doc) => doc.visibility === 'public')
  } else {
    copy.documents = rawDocs
  }

  return copy
}

export default class CoInvestmentsController {
  async index({ request, response }: HttpContext) {
    try {
      const { page = 1, limit = 20, status } = request.qs()
      const query = CoInvestmentProject.query()
        .preload('creator', (u) => u.select('id', 'fullName', 'email', 'role'))
        .preload('property', (p) =>
          p.select('id', 'title', 'address', 'defaultImageUrl', 'type', 'bedrooms', 'bathrooms')
        )
        .preload('shares')

      const normalizedStatus = status ? String(status).toUpperCase() : null
      if (
        normalizedStatus &&
        normalizedStatus !== 'ALL' &&
        PUBLIC_VISIBLE_STATUSES.includes(normalizedStatus as CoInvestmentProjectStatus)
      ) {
        query.where('status', normalizedStatus)
      } else {
        query.whereIn('status', PUBLIC_VISIBLE_STATUSES)
      }

      const projects = await query.orderBy('createdAt', 'desc').paginate(Number(page), Number(limit))
      const json = projects.toJSON()
      json.data = (json.data || []).map((item: any) => sanitizeCoInvestmentProject(item))

      return response.ok({
        success: true,
        message: 'Co-investment projects fetched successfully',
        data: json,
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
          .preload('property', (p) => p.select('id', 'title', 'address', 'defaultImageUrl'))
          .preload('shares')
          .orderBy('createdAt', 'desc'),
      ])

      return response.ok({
        success: true,
        message: 'My co-investments fetched successfully',
        data: {
          shares,
          createdProjects: createdProjects.map((p) =>
            sanitizeCoInvestmentProject(p.toJSON(), { includeAdminDocs: true })
          ),
        },
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async show({ auth, params, response }: HttpContext) {
    try {
      await auth.check()
      const viewer = auth.user

      const project = await CoInvestmentProject.query()
        .where('id', params.id)
        .preload('creator', (u) => u.select('id', 'fullName', 'email', 'role'))
        .preload('property', (p) => p.preload('files'))
        .preload('shares', (s) => {
          s.preload('investor', (u) => u.select('id', 'fullName', 'avatarUrl'))
        })
        .firstOrFail()

      const isCreatorOrAdmin = Boolean(
        viewer && (viewer.role === 'admin' || viewer.id === project.createdBy)
      )

      if (!PUBLIC_VISIBLE_STATUSES.includes(project.status) && !isCreatorOrAdmin) {
        return response.notFound({
          success: false,
          message: 'Co-investment offering is not publicly available.',
        })
      }

      const serialized = sanitizeCoInvestmentProject(project.toJSON(), {
        includeAdminDocs: isCreatorOrAdmin,
      })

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

      const cleanedInput = stripEmptyStrings(request.all())
      const payload = await createProjectValidator.validate(cleanedInput)

      const totalSlots = Math.floor(payload.totalSlots)
      const minSlotsPerInvestor = payload.minSlotsPerInvestor
        ? Math.floor(payload.minSlotsPerInvestor)
        : 1
      const maxSlotsPerInvestor = payload.maxSlotsPerInvestor
        ? Math.floor(payload.maxSlotsPerInvestor)
        : null

      if (minSlotsPerInvestor > totalSlots) {
        return response.badRequest({
          success: false,
          message: 'Minimum slots per investor cannot exceed total slots.',
        })
      }
      if (maxSlotsPerInvestor !== null && maxSlotsPerInvestor < minSlotsPerInvestor) {
        return response.badRequest({
          success: false,
          message: 'Maximum slots per investor cannot be less than minimum slots per investor.',
        })
      }

      let parsedDeadline: DateTime | null = null
      if (payload.fundingDeadline) {
        const dt = DateTime.fromISO(payload.fundingDeadline)
        if (!dt.isValid) {
          return response.badRequest({
            success: false,
            message: 'Invalid funding deadline date format.',
          })
        }
        parsedDeadline = dt.endOf('day')
      }

      // Optional linked property lookup & ownership check
      let linkedProperty: Property | null = null
      if (payload.propertyId) {
        linkedProperty = await Property.query()
          .where('id', payload.propertyId)
          .preload('files')
          .first()
        if (!linkedProperty) {
          return response.notFound({
            success: false,
            message: 'Linked property was not found.',
          })
        }
        if (user.role !== 'admin' && linkedProperty.userId !== user.id) {
          return response.forbidden({
            success: false,
            message: 'You can only link a property owned by your account.',
          })
        }
      }

      // Process optional multipart gallery images
      const uploadedGalleryUrls: string[] = Array.isArray(payload.galleryUrls)
        ? [...payload.galleryUrls]
        : []

      const imageFiles = request.files('images', {
        size: '5mb',
        extnames: ['jpg', 'jpeg', 'png', 'webp', 'avif'],
      })
      if (imageFiles.length > 0) {
        for (const img of imageFiles) {
          if (!img.isValid) {
            return response.badRequest({
              success: false,
              message: img.errors[0]?.message || 'Invalid image file uploaded (max 5MB, JPG/PNG/WEBP).',
            })
          }
        }
        const uploadedImgs = await FilesService.uploadFiles(imageFiles)
        for (const item of uploadedImgs) {
          if (item.url) uploadedGalleryUrls.push(item.url)
        }
      }

      // Backfill gallery from linked property if no separate images were uploaded
      if (uploadedGalleryUrls.length === 0 && linkedProperty) {
        const propImages = (linkedProperty.files || [])
          .filter((f) => f.fileType === 'image' && f.fileUrl)
          .map((f) => f.fileUrl)
        if (propImages.length > 0) {
          uploadedGalleryUrls.push(...propImages)
        } else if (linkedProperty.defaultImageUrl) {
          uploadedGalleryUrls.push(linkedProperty.defaultImageUrl)
        }
      }

      // Process due-diligence & investor documents
      const docFieldSpecs: Array<{
        field: string
        category: CoInvestmentDocCategory
        label: string
        visibility: 'public' | 'admin_only'
      }> = [
        {
          field: 'titleDocumentFile',
          category: 'title_doc',
          label: 'Title Document',
          visibility: 'admin_only',
        },
        {
          field: 'surveyPlanFile',
          category: 'survey_plan',
          label: 'Registered Survey Plan',
          visibility: 'admin_only',
        },
        {
          field: 'valuationReportFile',
          category: 'valuation_report',
          label: 'Independent Valuation Report',
          visibility: 'admin_only',
        },
        {
          field: 'buildingPermitFile',
          category: 'building_permit',
          label: 'Building Approval / Permit',
          visibility: 'admin_only',
        },
        {
          field: 'brochureFile',
          category: 'brochure',
          label: 'Offering Memorandum / Brochure',
          visibility: 'public',
        },
        {
          field: 'agreementFile',
          category: 'co_ownership_agreement',
          label: 'Sample Co-Ownership Agreement',
          visibility: 'public',
        },
      ]

      const uploadedDocuments: CoInvestmentDocumentItem[] = []
      for (const spec of docFieldSpecs) {
        const docFile = request.file(spec.field, {
          size: '10mb',
          extnames: ['pdf', 'jpg', 'jpeg', 'png', 'webp'],
        })
        if (!docFile) continue
        if (!docFile.isValid) {
          return response.badRequest({
            success: false,
            message:
              docFile.errors[0]?.message ||
              `Invalid file for ${spec.label} (max 10MB, PDF/JPG/PNG).`,
          })
        }
        const [res] = await FilesService.uploadFiles([docFile])
        if (res?.url) {
          uploadedDocuments.push({
            id: uuidv4(),
            label: spec.label,
            category: spec.category,
            fileUrl: res.url,
            fileName: docFile.clientName || res.filename,
            visibility: spec.visibility,
          })
        }
      }

      const targetAmount = Math.round(payload.targetAmount * 100) / 100
      const pricePerSlot = Math.round((targetAmount / totalSlots) * 100) / 100
      const isAdminCreator = user.role === 'admin'
      const initialStatus: CoInvestmentProjectStatus = isAdminCreator ? 'OPEN' : 'PENDING_REVIEW'

      const primaryImageUrl =
        payload.imageUrl ||
        uploadedGalleryUrls[0] ||
        linkedProperty?.defaultImageUrl ||
        null

      const project = await CoInvestmentProject.create({
        propertyId: linkedProperty ? linkedProperty.id : null,
        createdBy: user.id,
        title: payload.title,
        description: payload.description,
        location: payload.location,
        currency: payload.currency || linkedProperty?.currency || 'NGN',
        targetAmount,
        amountRaised: 0,
        totalSlots,
        availableSlots: totalSlots,
        pricePerSlot,
        expectedRoiPercent: payload.expectedRoiPercent ?? null,
        holdingPeriodMonths: payload.holdingPeriodMonths ?? null,
        status: initialStatus,
        imageUrl: primaryImageUrl,

        propertyType: payload.propertyType || linkedProperty?.type || null,
        developmentStage: payload.developmentStage || null,
        fullAddress: payload.fullAddress || linkedProperty?.address || null,
        propertyValuation: payload.propertyValuation ?? null,
        vendorEquityPercent: payload.vendorEquityPercent ?? null,
        returnType: payload.returnType || null,
        roiBasis: payload.roiBasis || null,
        payoutFrequency: payload.payoutFrequency || null,
        minSlotsPerInvestor,
        maxSlotsPerInvestor,
        fundingDeadline: parsedDeadline,
        minimumFundingRule: payload.minimumFundingRule || 'ALL_OR_NOTHING',
        managementFeePercent: payload.managementFeePercent ?? null,
        legalStructure: payload.legalStructure || null,
        exitStrategy: payload.exitStrategy || null,
        riskDisclosure: payload.riskDisclosure || null,
        titleDocumentType: payload.titleDocumentType || null,
        titleVerified: isAdminCreator ? Boolean(payload.titleVerified) : false,
        reviewNote: null,
        galleryUrls: uploadedGalleryUrls.length > 0 ? uploadedGalleryUrls : null,
        documents: uploadedDocuments.length > 0 ? uploadedDocuments : null,
      })

      await AdminOverviewService.invalidateCache()

      return response.created({
        success: true,
        message: isAdminCreator
          ? 'Co-investment project published successfully'
          : 'Co-investment offering submitted for admin verification before going live',
        data: sanitizeCoInvestmentProject(project.toJSON(), { includeAdminDocs: true }),
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  static async validateSlotEligibility(params: {
    project: CoInvestmentProject
    investorId: string
    slots: number
    trx?: any
  }) {
    const { project, investorId, slots, trx } = params

    if (project.status !== 'OPEN') {
      throw new Error(`Co-investment project is currently ${project.status}.`)
    }

    if (project.fundingDeadline && project.fundingDeadline.toMillis() < Date.now()) {
      throw new Error('The funding deadline for this co-investment offering has passed.')
    }

    if (!Number.isFinite(slots) || slots < 1) {
      throw new Error('Slots must be at least 1.')
    }

    if (slots > Number(project.availableSlots)) {
      throw new Error(`Only ${project.availableSlots} slots remain available.`)
    }

    const effectiveMin = Math.min(
      Math.max(1, Number(project.minSlotsPerInvestor || 1)),
      Number(project.availableSlots)
    )
    if (slots < effectiveMin) {
      throw new Error(`Minimum investment for this offering is ${effectiveMin} slot(s).`)
    }

    if (project.maxSlotsPerInvestor && Number(project.maxSlotsPerInvestor) > 0) {
      const shareQuery = trx
        ? CoInvestmentShare.query({ client: trx })
        : CoInvestmentShare.query()
      const existingRows = await shareQuery
        .where('projectId', project.id)
        .where('investorId', investorId)
        .whereNot('status', 'EXITED')
      const existingSlots = existingRows.reduce((acc, s) => acc + Number(s.slots || 0), 0)
      const cap = Number(project.maxSlotsPerInvestor)
      if (existingSlots + slots > cap) {
        throw new Error(
          `Maximum allowed per investor is ${cap} slot(s) (you already hold ${existingSlots}).`
        )
      }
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

      const slots = Math.floor(params.slots)
      await CoInvestmentsController.validateSlotEligibility({
        project,
        investorId: params.investorId,
        slots,
        trx,
      })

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
