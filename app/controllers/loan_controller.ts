import { NIGERIA_COUNTRY_ID } from '#constants/general'
import { LOAN_FLOW_CONFIG } from '#constants/loan_config'
import PlatformSettingsService from '#services/platform_settings'
import { errorResponse, getErrorObject } from '#helpers/error'
import { calculateLoanDetails, calculateOutstandingBalance, parseLoanDuration } from '#helpers/loan'
import { ILoanAmount, ILoanDuration, ILoanFileType } from '#interfaces/loan'
import Loan from '#models/loan'
import LoanFile from '#models/loan_file'
import LoanRepayment from '#models/loan_repayment'
import User from '#models/user'
import Employment from '#models/employment'
import Landlord from '#models/landlord'
import Guarantor from '#models/guarantor'
import LoanRequest from '#models/loan_request'
import { ImageUploadInterface } from '#services/azure'
import FilesService from '#services/files'
import {
  personalInfoValidator,
  bankInfoValidator,
  officeInfoValidator,
  loanDetailsValidator,
  landlordInfoValidator,
  guarantorInfoValidator,
} from '#validators/loan'
import type { HttpContext } from '@adonisjs/core/http'
import Bank from '#models/bank'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import LoanApprovedNotification from '#mails/loan_approved_notification'
import LoanRejectedNotification from '#mails/loan_rejected_notification'
import LoanDisbursedNotification from '#mails/loan_disbursed_notification'

export default class LoansController {
  async processLoanStep({ auth, request, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const step = request.input('step')

      switch (step) {
        case '1':
          return await this.handlePersonalInfo({ request, response, user: auth.user! })
        case '2':
          return await this.handleBankInfo({ request, response, user: auth.user! })
        case '3':
          return await this.handleOfficeInfo({ request, response, user: auth.user! })
        case '4':
          return await this.handleLoanDetails({ request, response, user: auth.user! })
        case '5':
          return await this.handleLandlordInfo({ request, response, user: auth.user! })
        case '6':
          return await this.handleGuarantorInfo({ request, response, user: auth.user! })
        default:
          return response.badRequest(errorResponse('Invalid step'))
      }
    } catch (error) {
      logger.error(getErrorObject(error))
      return response.badRequest({
        status: 'error',
        message: 'Failed to process loan application step',
        error: getErrorObject(error),
      })
    }
  }

  private async getActiveLoanRequest(userId: string) {
    return await LoanRequest.query()
      .where('userId', userId)
      .where('status', 'ongoing')
      .orderBy('createdAt', 'desc')
      .first()
  }

  async getOngoingLoanRequest({ auth, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const loanSettings = (await PlatformSettingsService.getAll()).loans

      const [existingActiveLoan, loanRequest] = await Promise.all([
        Loan.query()
          .where('userId', user.id)
          .whereIn('loanStatus', ['pending', 'approved', 'disbursed', 'overdue'])
          .orderBy('createdAt', 'desc')
          .first(),
        this.getActiveLoanRequest(user.id),
      ])

      let draft: Record<string, any> | null = null
      let previousData: Record<string, any> | null = null

      if (loanRequest) {
        const [bank, employment, landlord, guarantor, files] = await Promise.all([
          Bank.query().where('contextId', loanRequest.id).where('contextType', 'loan').first(),
          Employment.query()
            .where('contextId', loanRequest.id)
            .where('contextType', 'loan')
            .first(),
          Landlord.query().where('contextId', loanRequest.id).where('contextType', 'loan').first(),
          Guarantor.query()
            .where('contextId', loanRequest.id)
            .where('contextType', 'loan')
            .first(),
          LoanFile.query().where('loanId', loanRequest.id),
        ])

        const completedSteps: number[] = []
        if (
          loanRequest.amount &&
          loanRequest.duration &&
          (!loanSettings.simplifiedMode || Boolean(loanRequest.reasonForLoanRequest))
        ) {
          completedSteps.push(1)
        }
        if (bank && files.some((file) => file.fileType === 'bank_statement')) {
          completedSteps.push(2)
        }
        if (employment) {
          completedSteps.push(3)
        }
        if (loanRequest.reasonForLoanRequest) {
          completedSteps.push(4)
        }
        if (landlord) {
          completedSteps.push(5)
        }
        if (guarantor) {
          completedSteps.push(6)
        }

        draft = {
          loanRequest: loanRequest.serialize(),
          bank: bank ? bank.serialize() : null,
          employment: employment ? employment.serialize() : null,
          landlord: landlord ? landlord.serialize() : null,
          guarantor: guarantor ? guarantor.serialize() : null,
          files: files.map((file) => file.serialize()),
          completedSteps,
        }
      } else {
        const [prevBank, prevEmployment, prevLandlord, prevGuarantor] = await Promise.all([
          Bank.query().where('userId', user.id).orderBy('createdAt', 'desc').first(),
          Employment.query().where('userId', user.id).orderBy('createdAt', 'desc').first(),
          Landlord.query().where('userId', user.id).orderBy('createdAt', 'desc').first(),
          Guarantor.query().where('userId', user.id).orderBy('createdAt', 'desc').first(),
        ])

        previousData = {
          bank: prevBank ? prevBank.serialize() : null,
          employment: prevEmployment ? prevEmployment.serialize() : null,
          landlord: prevLandlord ? prevLandlord.serialize() : null,
          guarantor: prevGuarantor ? prevGuarantor.serialize() : null,
        }
      }

      return response.ok({
        success: true,
        message: 'Ongoing loan draft fetched successfully',
        data: {
          hasActiveLoan: Boolean(existingActiveLoan),
          activeLoan: existingActiveLoan ? existingActiveLoan.serialize() : null,
          draft,
          previousData,
          config: {
            simplifiedMode: loanSettings.simplifiedMode,
            disbursementTarget: loanSettings.disbursementTarget,
            interestRatePercent: loanSettings.interestRatePercent,
            allowedAmounts: loanSettings.allowedAmounts,
            allowedDurations: loanSettings.allowedDurations,
          },
        },
      })
    } catch (error) {
      logger.error(getErrorObject(error))
      return response.badRequest(errorResponse('Failed to fetch ongoing loan draft'))
    }
  }

  async discardOngoingLoanRequest({ auth, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      const loanRequest = await this.getActiveLoanRequest(user.id)
      if (!loanRequest) {
        return response.ok({
          success: true,
          message: 'No ongoing loan draft to discard',
        })
      }

      await Promise.all([
        LoanFile.query().where('loanId', loanRequest.id).delete(),
        Bank.query().where('contextId', loanRequest.id).where('contextType', 'loan').delete(),
        Employment.query()
          .where('contextId', loanRequest.id)
          .where('contextType', 'loan')
          .delete(),
        Landlord.query()
          .where('contextId', loanRequest.id)
          .where('contextType', 'loan')
          .delete(),
        Guarantor.query()
          .where('contextId', loanRequest.id)
          .where('contextType', 'loan')
          .delete(),
      ])

      await loanRequest.delete()

      return response.ok({
        success: true,
        message: 'Ongoing loan draft discarded successfully',
      })
    } catch (error) {
      logger.error(getErrorObject(error))
      return response.badRequest(errorResponse('Failed to discard ongoing loan draft'))
    }
  }

  private async handlePersonalInfo({ request, response, user }: HandleStepParams) {
    const existingActiveLoan = await Loan.query()
      .where('userId', user.id)
      .whereIn('loanStatus', ['pending', 'approved', 'disbursed', 'overdue'])
      .first()

    if (existingActiveLoan) {
      return response.badRequest(
        errorResponse(
          'You already have an active or pending loan application. Please complete or resolve your current loan before applying for a new one.'
        )
      )
    }

    const allFiles = request.allFiles() as Record<string, any>
    if (allFiles.personalImages && !Array.isArray(allFiles.personalImages)) {
      allFiles.personalImages = [allFiles.personalImages]
    }
    const payload = await request.validateUsing(personalInfoValidator)
    const loanSettings = (await PlatformSettingsService.getAll()).loans
    const numericAmount = Number(payload.amount)
    const amountAllowed =
      loanSettings.allowedAmounts.includes(String(payload.amount)) ||
      (Number.isFinite(numericAmount) &&
        numericAmount >= loanSettings.minAmount &&
        numericAmount <= loanSettings.maxAmount)
    if (!amountAllowed) {
      return response.badRequest(
        errorResponse(
          `Selected loan amount (${payload.amount}) is not within the currently active loan tiers.`
        )
      )
    }
    if (!loanSettings.allowedDurations.includes(String(payload.duration))) {
      return response.badRequest(
        errorResponse(`Selected loan duration (${payload.duration}) is not currently supported.`)
      )
    }
    const normalizedNationality =
      payload.nationality === NIGERIA_COUNTRY_ID ? 'Nigeria' : payload.nationality

    // Update user only with provided personal fields
    await user
      .merge({
        ...(payload.fullName ? { fullName: payload.fullName } : {}),
        // email can never be changed; phone only set when not yet set
        ...(user.phoneNumber || !payload.phoneNumber
          ? {}
          : { phoneNumber: payload.phoneNumber, phoneUpdatedAt: DateTime.now() }),
        ...(payload.stateOfOrigin ? { stateOfOrigin: payload.stateOfOrigin } : {}),
        ...(normalizedNationality ? { nationality: normalizedNationality } : {}),
        ...(payload.homeAddress ? { homeAddress: payload.homeAddress } : {}),
        ...(payload.religion ? { religion: payload.religion } : {}),
        ...(payload.nextOfKinName ? { nextOfKinName: payload.nextOfKinName } : {}),
      })
      .save()

    const ongoingLoanRequest = await LoanRequest.query()
      .where('userId', user.id)
      .orderBy('createdAt', 'desc')
      .first()

    let loanRequest

    if (!ongoingLoanRequest || ongoingLoanRequest.status === 'completed') {
      loanRequest = await LoanRequest.create({
        userId: user.id,
        amount: payload.amount,
        duration: payload.duration,
        status: 'ongoing',
        ...(payload.reasonForLoanRequest
          ? { reasonForLoanRequest: payload.reasonForLoanRequest }
          : {}),
      })

      if (payload.personalImages && payload.personalImages.length > 0) {
        const uploadFiles = await FilesService.uploadFiles(payload.personalImages)
        await this.saveLoanFiles(loanRequest.id, uploadFiles, 'personal_photo', user.id)
      }
    } else {
      loanRequest = await ongoingLoanRequest
        .merge({
          amount: payload.amount,
          duration: payload.duration,
          ...(payload.reasonForLoanRequest
            ? { reasonForLoanRequest: payload.reasonForLoanRequest }
            : {}),
        })
        .save()

      if (payload.personalImages && payload.personalImages.length > 0) {
        const uploadFiles = await FilesService.uploadFiles(payload.personalImages)
        await this.saveLoanFiles(loanRequest.id, uploadFiles, 'personal_photo', user.id)
      }
    }

    return response.created({
      status: 'success',
      message: 'Personal information saved successfully',
      data: loanRequest,
    })
  }

  private async handleBankInfo({ request, response, user }: HandleStepParams) {
    const allFiles = request.allFiles() as Record<string, any>
    if (allFiles.bankStatement && !Array.isArray(allFiles.bankStatement)) {
      allFiles.bankStatement = [allFiles.bankStatement]
    }
    const payload = await request.validateUsing(bankInfoValidator)

    const loanRequest = await this.getActiveLoanRequest(user.id)
    if (!loanRequest) {
      return response.notFound(errorResponse('Loan request not found'))
    }

    const hasNewStatement = Boolean(payload.bankStatement && payload.bankStatement.length > 0)
    if (!hasNewStatement) {
      const existingBankStatement = await LoanFile.query()
        .where('loanId', loanRequest.id)
        .where('fileType', 'bank_statement')
        .first()
      if (!existingBankStatement) {
        return response.badRequest(errorResponse('Please upload your bank statement (PDF or image)'))
      }
    }

    if (hasNewStatement && payload.bankStatement) {
      const bankStatement = await FilesService.uploadFiles(payload.bankStatement)
      await this.saveLoanFiles(loanRequest.id, bankStatement, 'bank_statement', user.id)
    }

    const parsedSalary =
      parseFloat(String(payload.averageSalary || '').replace(/,/g, '')) || 0
    const hasLockedBank = Boolean(user.bankAccountNumber || user.bankName)

    // Update user with relevant bank information without bypassing vendor bank lock
    await user
      .merge({
        ...(payload.nin ? { nin: payload.nin } : {}),
        bvn: payload.bvn,
        ...(hasLockedBank
          ? {}
          : {
              bankName: payload.bankName,
              bankAccountNumber: String(payload.salaryAccountNumber),
              bankUpdatedAt: DateTime.now(),
            }),
        monthlySalary: parsedSalary || null,
      })
      .save()

    const bank = await Bank.updateOrCreate(
      { userId: user.id, contextId: loanRequest.id },
      {
        userId: user.id,
        averageSalary: parsedSalary,
        bankName: payload.bankName,
        salaryAccountNumber: String(payload.salaryAccountNumber),
        nin: payload.nin ?? user.nin ?? '',
        bvn: payload.bvn,
        contextId: loanRequest.id,
        contextType: 'loan',
      }
    )

    let employment: Employment | null = null
    if (payload.employerName || payload.positionInOffice || payload.officeName) {
      employment = await Employment.updateOrCreate(
        { userId: user.id, contextId: loanRequest.id },
        {
          userId: user.id,
          officeName: payload.officeName || payload.employerName || '',
          employerName: payload.employerName || payload.officeName || '',
          positionInOffice: payload.positionInOffice || '',
          officeContact: payload.officeContact || '',
          officeAddress: payload.officeAddress || '',
          contextId: loanRequest.id,
          contextType: 'loan',
        }
      )
    }

    const bankStatementFiles = await LoanFile.query()
      .where('loanId', loanRequest.id)
      .where('fileType', 'bank_statement')

    return response.ok({
      status: 'success',
      message: 'Bank information saved successfully',
      data: {
        ...bank.toJSON(),
        salaryAccountNumber: String(payload.salaryAccountNumber),
        employment: employment ? employment.toJSON() : null,
        bankStatementFiles: bankStatementFiles.map((file) => file.toJSON()),
      },
    })
  }

  private async handleOfficeInfo({ request, response, user }: HandleStepParams) {
    const payload = await request.validateUsing(officeInfoValidator)
    const loanRequest = await this.getActiveLoanRequest(user.id)
    if (!loanRequest) {
      return response.notFound(errorResponse('Loan request not found'))
    }

    const employment = await Employment.updateOrCreate(
      { userId: user.id, contextId: loanRequest.id },
      {
        userId: user.id,
        officeName: payload.officeName,
        employerName: payload.employerName,
        positionInOffice: payload.positionInOffice,
        officeContact: payload.officeContact,
        officeAddress: payload.officeAddress,
        contextId: loanRequest.id,
        contextType: 'loan',
      }
    )

    return response.ok({
      status: 'success',
      message: 'Office information saved successfully',
      data: employment,
    })
  }

  private async handleLoanDetails({ request, response, user }: HandleStepParams) {
    const allFiles = request.allFiles() as Record<string, any>
    if (allFiles.files && !Array.isArray(allFiles.files)) {
      allFiles.files = [allFiles.files]
    }
    const payload = await request.validateUsing(loanDetailsValidator)

    const loanRequest = await this.getActiveLoanRequest(user.id)
    if (!loanRequest) {
      return response.notFound(errorResponse('Loan request not found'))
    }

    const uploadFiles = await FilesService.uploadFiles(payload.files)

    await loanRequest
      .merge({
        noOfRooms: String(payload.noOfRooms),
        noOfYears: String(payload.noOfYears),
        reasonForLoanRequest: payload.reasonForLoanRequest,
      })
      .save()

    await LoanFile.query().where('loanId', loanRequest.id).where('fileType', 'other').delete()
    await this.saveLoanFiles(loanRequest.id, uploadFiles, 'other', user.id)

    return response.ok({
      status: 'success',
      message: 'Loan details saved successfully',
      data: loanRequest,
    })
  }

  private async handleLandlordInfo({ request, response, user }: HandleStepParams) {
    const payload = await request.validateUsing(landlordInfoValidator)
    const loanRequest = await this.getActiveLoanRequest(user.id)
    if (!loanRequest) {
      return response.notFound(errorResponse('Loan request not found'))
    }

    const landlord = await Landlord.updateOrCreate(
      { userId: user.id, contextId: loanRequest.id },
      {
        userId: user.id,
        name: payload.landlordName,
        bankName: payload.landlordBankName,
        accountNumber: payload.landlordAccountNumber,
        address: payload.landlordAddress,
        phoneNumber: payload.landlordPhoneNumber,
        contextId: loanRequest.id,
        contextType: 'loan',
      }
    )

    return response.ok({
      status: 'success',
      message: 'Landlord information saved successfully',
      data: landlord,
    })
  }

  private async handleGuarantorInfo({ request, response, user }: HandleStepParams) {
    const payload = await request.validateUsing(guarantorInfoValidator)
    const loanRequest = await this.getActiveLoanRequest(user.id)
    if (!loanRequest) {
      return response.notFound(errorResponse('Loan request not found'))
    }

    const [bankStep, employmentStep, landlordStep] = await Promise.all([
      Bank.query().where('contextId', loanRequest.id).where('contextType', 'loan').first(),
      Employment.query().where('contextId', loanRequest.id).where('contextType', 'loan').first(),
      Landlord.query().where('contextId', loanRequest.id).where('contextType', 'loan').first(),
    ])

    const loanSettings = (await PlatformSettingsService.getAll()).loans
    const requiresLandlord =
      !loanSettings.simplifiedMode || loanSettings.disbursementTarget === 'landlord'

    if (
      !bankStep ||
      !employmentStep ||
      (requiresLandlord && !landlordStep) ||
      !loanRequest.reasonForLoanRequest
    ) {
      return response.badRequest(
        errorResponse(
          'Please complete all previous loan application steps before submitting guarantor information'
        )
      )
    }

    const guarantor = await Guarantor.updateOrCreate(
      { userId: user.id, contextId: loanRequest.id },
      {
        userId: user.id,
        name: payload.guarantorName,
        email: payload.guarantorEmail || '',
        homeAddress: payload.guarantorHomeAddress || '',
        officeAddress: payload.guarantorOfficeAddress || '',
        phoneNumber: payload.guarantorPhoneNumber,
        contextId: loanRequest.id,
        contextType: 'loan',
      }
    )

    const loan = await Loan.create({
      userId: user.id,
      loanAmount: loanRequest.amount as ILoanAmount,
      loanDuration: loanRequest.duration as ILoanDuration,
      interestRate: loanSettings.interestRatePercent ?? LOAN_FLOW_CONFIG.interestRatePercent,
      loanStatus: 'pending',
      reasonForFunds: loanRequest.reasonForLoanRequest || '',
      hasCompletedForm: true,
      meta: JSON.stringify({
        loanRequestId: loanRequest.id,
        disbursementTarget: loanSettings.disbursementTarget,
        applicationMode: loanSettings.simplifiedMode ? 'simplified' : 'full',
      }),
    })

    await loanRequest.merge({ status: 'completed' }).save()

    return response.ok({
      status: 'success',
      message: 'Loan application submitted successfully',
      data: guarantor,
      loan,
    })
  }

  private async saveLoanFiles(
    loanId: string,
    files: ImageUploadInterface[],
    fileType: ILoanFileType,
    userId: string
  ): Promise<void> {
    const validFiles = files.filter((file) => file.url && file.filename)
    if (validFiles.length > 0) {
      await Promise.all(
        validFiles.map((file) =>
          LoanFile.create({
            loanId,
            userId,
            fileName: file.filename,
            fileUrl: file.url,
            mediaType: file.metaData.type.startsWith('image/') ? 'image' : 'other',
            fileType,
            meta: JSON.stringify(file.metaData),
          })
        )
      )
    }
  }

  async fetchedLoanRequests({ response, request, auth, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')
      const { page = 1, limit = 10, search } = request.qs()

      let query = Loan.query().preload('user').preload('repayments').orderBy('created_at', 'desc')

      if (search) {
        query = query.whereHas('user', (userQuery) => {
          userQuery.where((subQuery) => {
            subQuery
              .where('fullName', 'ilike', `%${search}%`)
              .orWhere('email', 'ilike', `%${search}%`)
              .orWhere('phoneNumber', 'ilike', `%${search}%`)
          })
        })
      }

      const [loans, statusGroupRows] = await Promise.all([
        query.paginate(page, limit),
        db
          .from('loans')
          .select('loan_status')
          .count('* as total')
          .groupBy('loan_status'),
      ])

      const countByStatus: Record<string, number> = {}
      let totalCount = 0
      for (const row of statusGroupRows) {
        const statusKey = String(row.loan_status || '').toLowerCase()
        const c = Number(row.total || 0)
        countByStatus[statusKey] = c
        totalCount += c
      }

      const approvedCount = countByStatus.approved || 0
      const disbursedCount = countByStatus.disbursed || 0
      const overdueCount = countByStatus.overdue || 0

      return response.ok({
        success: true,
        message: 'Loan users fetched successfully',
        data: {
          ...loans.toJSON(),
          statistics: {
            totalLoans: totalCount,
            pendingLoans: countByStatus.pending || 0,
            approvedLoans: approvedCount,
            disbursedLoans: disbursedCount,
            overdueLoans: overdueCount,
            activeLoans: approvedCount + disbursedCount + overdueCount,
            completedLoans: countByStatus.completed || 0,
            rejectedLoans: countByStatus.rejected || 0,
          },
        },
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async loanStats({ response, auth, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const [loanStats, repaidLoanDetails, statusCounts] = await Promise.all([
        db
          .from('loans')
          .select(
            db.raw('COUNT(*) as totalloans'),
            db.raw('COALESCE(SUM(CAST(loan_amount AS NUMERIC)), 0) as totalamount'),
            db.raw(
              "COALESCE(SUM(CASE WHEN loan_status = 'approved' THEN CAST(loan_amount AS NUMERIC) ELSE 0 END), 0) as approvedamount"
            ),
            db.raw(
              "COALESCE(SUM(CASE WHEN loan_status IN ('disbursed', 'overdue', 'completed') THEN CAST(loan_amount AS NUMERIC) ELSE 0 END), 0) as disbursedamount"
            )
          )
          .first(),
        db
          .query()
          .from('loan_repayments')
          .where('repayment_status', 'SUCCESS')
          .select(
            db.raw('COUNT(*) as totalrepayments'),
            db.raw('COALESCE(SUM(CAST(repayment_amount AS NUMERIC)), 0) as totalrepaidamount'),
            db.raw('COALESCE(SUM(CAST(principal_amount AS NUMERIC)), 0) as totalprincipalrepaid'),
            db.raw('COALESCE(SUM(CAST(interest_amount AS NUMERIC)), 0) as totalinterestrepaid'),
            db.raw('COALESCE(AVG(CAST(repayment_amount AS NUMERIC)), 0) as averagerepaymentamount')
          )
          .first(),
        db
          .from('loans')
          .select('loan_status')
          .count('* as count')
          .select(db.raw('COALESCE(SUM(CAST(loan_amount AS NUMERIC)), 0) as "totalAmount"'))
          .groupBy('loan_status'),
      ])

      const totalRepaidAmount = Number(repaidLoanDetails?.totalrepaidamount || 0)

      return response.ok({
        success: true,
        message: 'Loan stats fetched successfully',
        data: {
          totalLoans: Number(loanStats?.totalloans || 0),
          totalAmount: Number(loanStats?.totalamount || 0),
          statusCounts,
          approvedLoans: Number(loanStats?.approvedamount || 0),
          disbursedLoans: Number(loanStats?.disbursedamount || 0),
          totalRepaid: totalRepaidAmount,
          repaidLoan: {
            totalRepayments: Number(repaidLoanDetails?.totalrepayments || 0),
            totalRepaidAmount,
            totalPrincipalRepaid: Number(repaidLoanDetails?.totalprincipalrepaid || 0),
            totalInterestRepaid: Number(repaidLoanDetails?.totalinterestrepaid || 0),
            averageRepaymentAmount: Number(repaidLoanDetails?.averagerepaymentamount || 0),
          },
        },
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async approveLoan({ auth, response, params }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      if (user.role !== 'admin') {
        return response.forbidden({
          success: false,
          message: 'Forbidden: Admin access required',
        })
      }

      const loanId = params.id
      const loan = await Loan.find(loanId)

      if (!loan) {
        return response.notFound({
          success: false,
          message: 'Loan not found',
        })
      }

      if (loan.loanStatus !== 'pending') {
        return response.badRequest({
          success: false,
          message: 'Only pending loans can be approved',
        })
      }

      loan.loanStatus = 'approved'
      await loan.save()

      // Send email notification to the loan applicant
      const loanUser = await User.findOrFail(loan.userId)
      await mail.send(
        new LoanApprovedNotification({
          userEmail: loanUser.email,
          userName: loanUser.fullName || loanUser.email,
          loanAmount: parseFloat(loan.loanAmount),
          loanId: loan.id,
          loanDuration: loan.loanDuration,
        })
      )

      return response.ok({
        success: true,
        message: 'Loan approved successfully',
        data: loan,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async rejectLoan({ auth, request, response, params }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      if (user.role !== 'admin') {
        return response.forbidden({
          success: false,
          message: 'Forbidden: Admin access required',
        })
      }

      const loanId = params.id
      const { reason } = request.only(['reason'])

      const loan = await Loan.find(loanId)

      if (!loan) {
        return response.notFound({
          success: false,
          message: 'Loan not found',
        })
      }

      if (loan.loanStatus !== 'pending') {
        return response.badRequest({
          success: false,
          message: 'Only pending loans can be rejected',
        })
      }

      loan.loanStatus = 'rejected'
      const existingMeta = loan.meta ? JSON.parse(loan.meta) : {}
      loan.meta = JSON.stringify({
        ...existingMeta,
        ...(reason ? { rejectionReason: reason } : {}),
      })
      await loan.save()

      // Send email notification to the loan applicant
      const loanUser = await User.findOrFail(loan.userId)
      await mail.send(
        new LoanRejectedNotification({
          userEmail: loanUser.email,
          userName: loanUser.fullName || loanUser.email,
          loanAmount: parseFloat(loan.loanAmount),
          loanId: loan.id,
          reason: reason || 'No specific reason provided',
        })
      )

      return response.ok({
        success: true,
        message: 'Loan rejected successfully',
        data: loan,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async getLoanById({ auth, response, params }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      const loanId = params.id
      const loan = await Loan.query()
        .where('id', loanId)
        .preload('user', (userQuery) => {
          userQuery
            .select([
              'id',
              'fullName',
              'email',
              'phoneNumber',
              'role',
              'homeAddress',
              'stateOfOrigin',
              'nationality',
              'religion',
              'nextOfKinName',
              'avatarUrl',
              'hasCompletedProfile',
              'createdAt',
              'updatedAt',
            ])
            .preload('profileFiles', (fileQuery) => {
              fileQuery.select([
                'id',
                'userId',
                'fileUrl',
                'fileName',
                'fileType',
                'fileCategory',
                'meta',
                'createdAt',
                'updatedAt',
              ])
            })
        })
        .preload('files')
        .preload('repayments')
        .first()

      if (!loan) {
        return response.notFound({
          success: false,
          message: 'Loan not found',
        })
      }

      // Check if user is admin or owns the loan
      if (user.role !== 'admin' && loan.userId !== user.id) {
        return response.forbidden({
          success: false,
          message: 'Forbidden: You can only access your own loans',
        })
      }

      // Find the loan request to get the context ID for related data
      let parsedMeta: Record<string, any> = {}
      if (loan.meta) {
        try {
          parsedMeta = JSON.parse(loan.meta)
        } catch {}
      }

      let loanRequest = null
      if (parsedMeta.loanRequestId) {
        loanRequest = await LoanRequest.query()
          .where('id', parsedMeta.loanRequestId)
          .preload('files')
          .first()
      }
      if (!loanRequest) {
        loanRequest = await LoanRequest.query()
          .where('userId', loan.userId)
          .where('status', 'completed')
          .preload('files')
          .orderBy('createdAt', 'desc')
          .first()
      }

      let relatedData: Record<string, any> = {}
      if (loanRequest) {
        // Fetch all related data using the loan request ID as context
        const [bank, employment, guarantor, landlord] = await Promise.all([
          Bank.query().where('contextId', loanRequest.id).where('contextType', 'loan').first(),
          Employment.query()
            .where('contextId', loanRequest.id)
            .where('contextType', 'loan')
            .first(),
          Guarantor.query().where('contextId', loanRequest.id).where('contextType', 'loan').first(),
          Landlord.query().where('contextId', loanRequest.id).where('contextType', 'loan').first(),
        ])

        const serializedRequest = loanRequest.serialize()
        relatedData = {
          loanRequest: serializedRequest,
          bank: bank ? bank.serialize() : null,
          employment: employment ? employment.serialize() : null,
          guarantor: guarantor ? guarantor.serialize() : null,
          landlord: landlord ? landlord.serialize() : null,
          files:
            loan.files && loan.files.length > 0
              ? loan.toJSON().files
              : serializedRequest.files || [],
        }
      }

      return response.ok({
        success: true,
        data: {
          ...loan.toJSON(),
          ...relatedData,
        },
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async getUserLoans({ auth, response, request }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const { page = 1, limit = 10 } = request.qs()

      const loans = await Loan.query()
        .where('userId', user.id)
        .preload('user', (userQuery) => {
          userQuery.select([
            'id',
            'fullName',
            'email',
            'phoneNumber',
            'role',
            'homeAddress',
            'stateOfOrigin',
            'nationality',
            'religion',
            'nextOfKinName',
            'avatarUrl',
            'hasCompletedProfile',
            'createdAt',
            'updatedAt',
          ])
        })
        .preload('files')
        .preload('repayments')
        .orderBy('createdAt', 'desc')
        .paginate(page, limit)

      // Calculate loan and repayment statistics for the user in parallel
      const [loanStats, userRepaidLoanDetails, activeLoanRepaid] = await Promise.all([
        db
          .from('loans')
          .where('user_id', user.id)
          .select(
            db.raw('COUNT(*) as totalloans'),
            db.raw('COALESCE(SUM(CAST(loan_amount AS NUMERIC)), 0) as totalamount'),
            db.raw(
              "COALESCE(SUM(CASE WHEN loan_status = 'approved' THEN CAST(loan_amount AS NUMERIC) ELSE 0 END), 0) as approvedamount"
            ),
            db.raw(
              "COALESCE(SUM(CASE WHEN loan_status = 'disbursed' THEN CAST(loan_amount AS NUMERIC) ELSE 0 END), 0) as disbursedamount"
            ),
            db.raw(
              "COALESCE(SUM(CASE WHEN loan_status = 'overdue' THEN CAST(loan_amount AS NUMERIC) ELSE 0 END), 0) as overdueamount"
            ),
            db.raw(
              "COALESCE(SUM(CASE WHEN loan_status = 'completed' THEN CAST(loan_amount AS NUMERIC) ELSE 0 END), 0) as completedamount"
            ),
            db.raw(
              "COALESCE(SUM(CASE WHEN loan_status = 'pending' THEN CAST(loan_amount AS NUMERIC) ELSE 0 END), 0) as pendingamount"
            ),
            db.raw(
              "COALESCE(SUM(CASE WHEN loan_status = 'rejected' THEN CAST(loan_amount AS NUMERIC) ELSE 0 END), 0) as rejectedamount"
            )
          )
          .first(),
        db
          .query()
          .from('loan_repayments')
          .where('user_id', user.id)
          .where('repayment_status', 'SUCCESS')
          .select(
            db.raw('COUNT(*) as totalrepayments'),
            db.raw('COALESCE(SUM(CAST(repayment_amount AS NUMERIC)), 0) as totalrepaidamount'),
            db.raw('COALESCE(SUM(CAST(principal_amount AS NUMERIC)), 0) as totalprincipalrepaid'),
            db.raw('COALESCE(SUM(CAST(interest_amount AS NUMERIC)), 0) as totalinterestrepaid'),
            db.raw('COALESCE(AVG(CAST(repayment_amount AS NUMERIC)), 0) as averagerepaymentamount')
          )
          .first(),
        db
          .query()
          .from('loan_repayments')
          .join('loans', 'loans.id', 'loan_repayments.loan_id')
          .where('loan_repayments.user_id', user.id)
          .where('loan_repayments.repayment_status', 'SUCCESS')
          .whereIn('loans.loan_status', ['disbursed', 'overdue'])
          .select(db.raw('COALESCE(SUM(CAST(loan_repayments.repayment_amount AS NUMERIC)), 0) as amount'))
          .first(),
      ])

      const userLoanFiles = await LoanFile.query().where('userId', user.id)
      const loansJson = loans.toJSON() as { data: any[]; meta: any }
      loansJson.data = loansJson.data.map((item) => {
        const l = typeof item.toJSON === 'function' ? item.toJSON() : item
        let reqId: string | null = null
        try {
          reqId = l.meta ? JSON.parse(l.meta).loanRequestId : null
        } catch {}
        const filesForLoan =
          Array.isArray(l.files) && l.files.length > 0
            ? l.files
            : userLoanFiles
                .filter((f) => (reqId ? f.loanId === reqId : true))
                .map((f) => f.toJSON())
        return {
          ...l,
          files: filesForLoan,
        }
      })

      return response.ok({
        success: true,
        message: 'User loans fetched successfully',
        data: {
          loans: loansJson,
          stats: {
            totalLoans: Number(loanStats?.totalloans || 0),
            totalAmount: Number(loanStats?.totalamount || 0),
            approvedAmount: Number(loanStats?.approvedamount || 0),
            disbursedAmount: Number(loanStats?.disbursedamount || 0),
            overdueAmount: Number(loanStats?.overdueamount || 0),
            completedAmount: Number(loanStats?.completedamount || 0),
            pendingAmount: Number(loanStats?.pendingamount || 0),
            rejectedAmount: Number(loanStats?.rejectedamount || 0),
            activeLoanRepaidAmount: Number(activeLoanRepaid?.amount || 0),
            repaidLoan: {
              totalRepayments: Number(userRepaidLoanDetails?.totalrepayments || 0),
              totalRepaidAmount: Number(userRepaidLoanDetails?.totalrepaidamount || 0),
              totalPrincipalRepaid: Number(userRepaidLoanDetails?.totalprincipalrepaid || 0),
              totalInterestRepaid: Number(userRepaidLoanDetails?.totalinterestrepaid || 0),
              averageRepaymentAmount: Number(userRepaidLoanDetails?.averagerepaymentamount || 0),
            },
          },
        },
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async disburseLoan({ auth, request, response, params }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      // Check if user is admin
      if (user.role !== 'admin') {
        return response.forbidden({
          success: false,
          message: 'Forbidden: Admin access required',
        })
      }

      const loanId = params.id
      const { disbursementMethod, disbursementDetails, disbursementAmount } = request.only([
        'disbursementMethod',
        'disbursementDetails',
        'disbursementAmount',
      ])

      const loan = await Loan.find(loanId)

      if (!loan) {
        return response.notFound({
          success: false,
          message: 'Loan not found',
        })
      }

      if (loan.loanStatus !== 'approved') {
        return response.badRequest({
          success: false,
          message: 'Only approved loans can be disbursed',
        })
      }

      // Validate disbursement amount matches loan amount
      if (disbursementAmount && parseFloat(disbursementAmount) !== parseFloat(loan.loanAmount)) {
        return response.badRequest({
          success: false,
          message: 'Disbursement amount must match the approved loan amount',
        })
      }

      // Update loan status to disbursed and store disbursement details
      const disbursementData = {
        disbursedBy: user.id,
        disbursedAt: new Date().toISOString(),
        disbursementMethod: disbursementMethod || 'bank_transfer',
        disbursementDetails: disbursementDetails || '',
        disbursementAmount: disbursementAmount || loan.loanAmount,
      }

      loan.loanStatus = 'disbursed'

      // Store disbursement metadata
      const existingMeta = loan.meta ? JSON.parse(loan.meta) : {}
      loan.meta = JSON.stringify({
        ...existingMeta,
        disbursement: disbursementData,
      })

      await loan.save()

      // Send email notification to the loan applicant
      const loanUser = await User.findOrFail(loan.userId)
      const disbursementDate = new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
      await mail.send(
        new LoanDisbursedNotification({
          userEmail: loanUser.email,
          userName: loanUser.fullName || loanUser.email,
          loanAmount: parseFloat(loan.loanAmount),
          loanId: loan.id,
          disbursementDate,
        })
      )

      return response.ok({
        success: true,
        message: 'Loan disbursed successfully',
        data: {
          ...loan.toJSON(),
          disbursementInfo: disbursementData,
        },
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async getLoanRepaymentDetails({ auth, response, params }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const loanId = params.id

      const loan = await Loan.query()
        .where('id', loanId)
        .preload('user')
        .preload('repayments')
        .first()

      if (!loan) {
        return response.notFound({
          success: false,
          message: 'Loan not found',
        })
      }

      // Check if user owns the loan or is admin
      if (user.role !== 'admin' && loan.userId !== user.id) {
        return response.forbidden({
          success: false,
          message: 'Forbidden: You can only access your own loans',
        })
      }

      if (
        loan.loanStatus !== 'disbursed' &&
        loan.loanStatus !== 'overdue' &&
        loan.loanStatus !== 'completed'
      ) {
        return response.badRequest({
          success: false,
          message: 'Repayment details are only available for disbursed, overdue, or completed loans',
        })
      }

      const loanAmount = parseFloat(loan.loanAmount)
      const interestRate = loan.interestRate
      const durationInMonths = parseLoanDuration(loan.loanDuration)

      const meta = loan.meta ? JSON.parse(loan.meta) : {}
      const disbursementDate = meta.disbursement?.disbursedAt
        ? DateTime.fromISO(meta.disbursement.disbursedAt)
        : loan.createdAt

      const totalPaid = loan.repayments
        .filter((repayment) => repayment.repaymentStatus === 'SUCCESS')
        .reduce((sum, repayment) => sum + Number(repayment.repaymentAmount), 0)

      const outstandingDetails = calculateOutstandingBalance(
        loanAmount,
        totalPaid,
        interestRate,
        durationInMonths,
        disbursementDate
      )

      const loanDetails = calculateLoanDetails(loanAmount, interestRate, durationInMonths)

      const expectedEndDate = disbursementDate.plus({ months: durationInMonths })
      const isOverdue =
        loan.loanStatus !== 'completed' &&
        DateTime.now() > expectedEndDate &&
        outstandingDetails.totalOutstanding > 0

      if (isOverdue && loan.loanStatus !== 'overdue') {
        loan.loanStatus = 'overdue'
        await loan.save()
      }

      const isCompleted = loan.loanStatus === 'completed'

      return response.ok({
        success: true,
        data: {
          loan: {
            id: loan.id,
            loanAmount: loanAmount,
            interestRate: interestRate,
            loanDuration: loan.loanDuration,
            loanStatus: loan.loanStatus,
            disbursementDate: disbursementDate.toISO(),
            expectedEndDate: expectedEndDate.toISO(),
            isOverdue,
          },
          repaymentDetails: {
            totalAmountDue: loanDetails.totalAmount,
            totalPaid,
            outstandingPrincipal: isCompleted ? 0 : outstandingDetails.outstandingPrincipal,
            outstandingInterest: isCompleted ? 0 : outstandingDetails.outstandingInterest,
            penaltyAmount: isCompleted ? 0 : outstandingDetails.penaltyAmount,
            totalOutstanding: isCompleted ? 0 : outstandingDetails.totalOutstanding,
            monthlyPayment: loanDetails.monthlyPayment,
          },
          repaymentHistory: loan.repayments.map((repayment) => ({
            id: repayment.id,
            amount: Number(repayment.repaymentAmount),
            type: repayment.repaymentType,
            status: repayment.repaymentStatus,
            paymentMethod: repayment.paymentMethod,
            paymentReference: repayment.paymentReference,
            repaymentDate: repayment.repaymentDate?.toISO(),
            createdAt: repayment.createdAt.toISO(),
          })),
        },
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  /**
   * Get user's loan repayment history
   */
  async getUserLoanRepayments({ auth, response, request }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const { page = 1, limit = 10, loanId } = request.qs()

      let query = LoanRepayment.query()
        .where('userId', user.id)
        .preload('loan', (loanQuery) => {
          loanQuery.select(['id', 'loanAmount', 'loanDuration', 'loanStatus'])
        })
        .orderBy('createdAt', 'desc')

      if (loanId) {
        query = query.where('loanId', loanId)
      }

      const repayments = await query.paginate(page, limit)

      return response.ok({
        success: true,
        message: 'Loan repayments fetched successfully',
        data: repayments,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }
}

interface HandleStepParams {
  request: HttpContext['request']
  response: HttpContext['response']
  user: User
}
