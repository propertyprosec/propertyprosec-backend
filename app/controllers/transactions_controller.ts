import { createHmac, timingSafeEqual } from 'node:crypto'
import env from '#start/env'
import { getErrorObject } from '#helpers/error'
import { parseJsonObject } from '#helpers/general'
import { koboToNaira } from '#helpers/currency'
import { calculateLoanDetails, calculateOutstandingBalance, parseLoanDuration } from '#helpers/loan'
import InspectionDetail from '#models/inspection_detail'
import Loan from '#models/loan'
import LoanRepayment from '#models/loan_repayment'
import Payment from '#models/payment'
import Plan from '#models/plan'
import Property from '#models/property'
import PropertyPurchase from '#models/property_purchase'
import Subscription from '#models/subscription'
import Transaction from '#models/transaction'
import User from '#models/user'
import PaymentService from '#services/payment'
import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import { nanoid } from 'nanoid'
import mail from '@adonisjs/mail/services/main'
import PropertyPurchaseNotification from '#mails/property_purchase_notification'
import PaystackService from '#services/paystack'
import Product from '#models/product'
import Order from '#models/order'
import EscrowService from '#services/escrow'
import SubscriptionLifecycleService from '#services/subscription_lifecycle'
import CoInvestmentProject from '#models/co_investment_project'
import CoInvestmentsController from '#controllers/co_investments_controller'
import { computeEscrowSplit } from '#helpers/escrow'
import PlatformSettingsService from '#services/platform_settings'
import { getDiscountAmount } from '#helpers/payment'
import Wallet from '#models/wallet'
import { TransactionMetadata, PaystackMetadata } from '../interfaces/payment.js'

export default class TransactionsController {
  public async index({ auth, request, response, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      const { page, limit, type } = request.qs()
      const setLimit = limit || 10
      const user = auth.user!

      if (user.role === 'admin') {
        await bouncer.with('UserPolicy').authorize('isAdmin')
        const transactions = await Transaction.query()
          .preload('user', (userQuery) => userQuery.select('id', 'email')) // Preload only necessary columns
          .orderBy('createdAt', 'desc')
          .where('type', 'like', `%${type || ''}%`)
          .paginate(page || 1, setLimit)

        return response.ok({
          message: 'Transactions fetched successfully!',
          transactions,
        })
      }

      const transactions = await Transaction.query()
        .where('userId', user.id)
        .where('type', 'like', `%${type || ''}%`)
        .orderBy('createdAt', 'desc')
        .paginate(page || 1, setLimit)

      return response.ok({
        message: 'Transactions fetched successfully!',
        ...transactions.toJSON(),
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  public async show({ auth, request, response, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      const { reference } = request.params()

      const transaction = await Transaction.query()
        .where('reference', reference)
        .preload('invoice')
        .firstOrFail()

      await bouncer.with('TransactionPolicy').authorize('view', transaction)

      return response.ok({
        message: 'Transaction fetched successfully!',
        data: transaction,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async checkIfUserHasActiveSub({ user, plan }: { user: User; plan: Plan }) {
    const activeSub = await Subscription.query()
      .where('userId', user.id)
      .where('planId', plan.id)
      .where('endDate', '>', DateTime.now().toISO())
      .first()

    // trying to subscribe to a plan that is already active

    if (activeSub) {
      throw {
        message: 'You already have an active subscription for this plan.',
        description: 'Please pick a different plan',
      }
    }
  }

  async initializeTransaction({ auth, response, request, logger }: HttpContext) {
    try {
      await auth.authenticate()
      await PlatformSettingsService.getAll()
      const { type, callbackUrl, amount, metadata } = request.body()
      const user = auth.user!

      if (!type || !amount) {
        return response.badRequest({
          success: false,
          message: 'Type and amount are required',
        })
      }

      // Prepare metadata based on transaction type (spread caller metadata first so type & userId cannot be overwritten)
      let transactionMetadata: TransactionMetadata = {
        ...metadata,
        type,
        userId: user.id,
        email: metadata?.email || user.email,
        fullName: metadata?.fullName || user.fullName,
        phoneNumber: metadata?.phoneNumber || user.phoneNumber,
      }

      let finalAmount = Number(amount)

      // Add type-specific metadata
      switch (type) {
        case 'subscription': {
          if (!metadata?.planId) {
            return response.badRequest({
              success: false,
              message: 'Plan ID is required for subscription',
            })
          }
          const plan = await Plan.find(metadata.planId)
          if (!plan) {
            return response.notFound({
              success: false,
              message: 'Subscription plan not found',
            })
          }
          const expectedPlanAmount = getDiscountAmount(plan.price, plan.discountPercentage)
          if (!Number.isFinite(finalAmount) || finalAmount + 0.01 < expectedPlanAmount) {
            return response.badRequest({
              success: false,
              message: 'Amount is less than the selected subscription plan price',
            })
          }
          finalAmount = expectedPlanAmount
          transactionMetadata.planId = metadata.planId
          break
        }
        case 'inspection': {
          if (!metadata?.propertyId) {
            return response.badRequest({
              success: false,
              message: 'Property ID is required for inspection',
            })
          }
          const inspectionProperty = await Property.query()
            .where('id', metadata.propertyId)
            .preload('category')
            .first()
          if (!inspectionProperty) {
            return response.notFound({
              success: false,
              message: 'Property not found for inspection',
            })
          }
          const expectedInspectionFee = await PlatformSettingsService.resolveInspectionFee({
            propertyMeta: inspectionProperty.meta,
            categoryMeta: inspectionProperty.category?.meta,
            categoryId: inspectionProperty.categoryId,
          })
          finalAmount = expectedInspectionFee
          transactionMetadata.propertyId = metadata.propertyId
          if (metadata.inspectionDate) {
            transactionMetadata.inspectionDate = metadata.inspectionDate
          }
          break
        }
        case 'property_purchase': {
          if (user.role === 'buyer' && user.buyerApproved === false) {
            return response.forbidden({
              success: false,
              message: 'Your buyer account is pending approval.',
            })
          }
          if (!metadata?.propertyId || !metadata?.propertyTitle) {
            return response.badRequest({
              success: false,
              message: 'Property ID and title are required for property purchase',
            })
          }
          const targetProperty = await Property.query()
            .where('id', metadata.propertyId)
            .preload('category')
            .first()
          if (!targetProperty) {
            return response.notFound({
              success: false,
              message: 'Property not found',
            })
          }
          const propCurrency = (targetProperty.currency || metadata.currency || 'NGN').toUpperCase()
          if (propCurrency !== 'NGN') {
            return response.badRequest({
              success: false,
              message: 'Only NGN currency properties can be purchased through Paystack',
            })
          }
          if (targetProperty.availability === 'sold') {
            return response.badRequest({
              success: false,
              message: 'This property has already been sold',
            })
          }
          if (targetProperty.userId === user.id) {
            return response.badRequest({
              success: false,
              message: 'You cannot purchase your own property',
            })
          }
          finalAmount = computeEscrowSplit(Number(targetProperty.price), false, {
            itemType: 'property',
            categoryId: targetProperty.categoryId,
            categoryName: targetProperty.category?.name,
            categoryMeta: targetProperty.category?.meta,
            propertyType: targetProperty.type,
          }).total
          transactionMetadata.propertyId = metadata.propertyId
          transactionMetadata.propertyTitle = targetProperty.title || metadata.propertyTitle
          transactionMetadata.currency = 'NGN'
          break
        }
        case 'product_purchase': {
          if (!metadata?.productId) {
            return response.badRequest({
              success: false,
              message: 'Product ID is required for product purchase',
            })
          }
          const targetProduct = await Product.query()
            .where('id', metadata.productId)
            .preload('category')
            .first()
          if (!targetProduct || targetProduct.status !== 'published') {
            return response.notFound({ success: false, message: 'Product not found' })
          }
          if (targetProduct.availability === 'sold' || Number(targetProduct.quantity) < 1) {
            return response.badRequest({ success: false, message: 'Product is sold out' })
          }
          if (targetProduct.userId === user.id) {
            return response.badRequest({
              success: false,
              message: 'You cannot purchase your own product',
            })
          }
          const rawQty = metadata?.quantity !== undefined ? Number(metadata.quantity) : 1
          if (!Number.isFinite(rawQty) || rawQty < 1 || !Number.isInteger(rawQty)) {
            return response.badRequest({
              success: false,
              message: 'Quantity must be a whole number of at least 1',
            })
          }
          const productMeta = parseJsonObject(targetProduct.meta)
          const minOrderQuantity = Math.max(1, Math.floor(Number(productMeta.minOrderQuantity || 1)))
          if (rawQty < minOrderQuantity) {
            return response.badRequest({
              success: false,
              message: `Minimum order quantity for this product is ${minOrderQuantity}`,
            })
          }
          if (rawQty > Number(targetProduct.quantity)) {
            return response.badRequest({
              success: false,
              message: `Only ${targetProduct.quantity} unit(s) available in stock`,
            })
          }
          const totalBasePrice = Math.round(Number(targetProduct.price) * rawQty * 100) / 100
          finalAmount = computeEscrowSplit(totalBasePrice, false, {
            itemType: 'product',
            categoryId: targetProduct.categoryId,
            categoryMeta: targetProduct.category?.meta,
          }).total
          transactionMetadata.productId = metadata.productId
          transactionMetadata.productTitle =
            rawQty > 1 ? `${targetProduct.title} (x${rawQty})` : targetProduct.title
          transactionMetadata.currency = (targetProduct.currency as any) || 'NGN'
          transactionMetadata.quantity = rawQty
          transactionMetadata.deliveryAddress = metadata.deliveryAddress
          break
        }
        case 'co_investment': {
          if (!metadata?.projectId || !metadata?.slots) {
            return response.badRequest({
              success: false,
              message: 'Project ID and slots are required for co-investment',
            })
          }
          const project = await CoInvestmentProject.find(metadata.projectId)
          if (!project) {
            return response.notFound({
              success: false,
              message: 'Co-investment project not found',
            })
          }
          const requestedSlots = Math.floor(Number(metadata.slots))
          try {
            await CoInvestmentsController.validateSlotEligibility({
              project,
              investorId: user.id,
              slots: requestedSlots,
            })
          } catch (eligibilityErr: any) {
            return response.badRequest({
              success: false,
              message: eligibilityErr?.message || 'Invalid co-investment slot request',
            })
          }
          finalAmount = Math.round(Number(project.pricePerSlot) * requestedSlots * 100) / 100
          transactionMetadata.projectId = project.id
          transactionMetadata.slots = requestedSlots
          transactionMetadata.projectTitle = project.title
          transactionMetadata.currency = (project.currency as any) || 'NGN'
          break
        }
        case 'loan_repayment': {
          if (!metadata?.loanId) {
            return response.badRequest({
              success: false,
              message: 'Loan ID is required for loan repayment',
            })
          }
          const targetLoan = await Loan.query()
            .where('id', metadata.loanId)
            .preload('repayments')
            .first()

          if (!targetLoan) {
            return response.notFound({
              success: false,
              message: 'Loan not found',
            })
          }

          if (targetLoan.userId !== user.id) {
            return response.unauthorized({
              success: false,
              message: 'Unauthorized: You can only repay your own loan',
            })
          }

          if (targetLoan.loanStatus !== 'disbursed' && targetLoan.loanStatus !== 'overdue') {
            return response.badRequest({
              success: false,
              message: 'Only disbursed or overdue loans can be repaid',
            })
          }

          const loanPrincipal = parseFloat(targetLoan.loanAmount)
          const durationInMonths = parseLoanDuration(targetLoan.loanDuration)
          const parsedLoanMeta = targetLoan.meta ? JSON.parse(targetLoan.meta) : {}
          const disbursementDate = parsedLoanMeta.disbursement?.disbursedAt
            ? DateTime.fromISO(parsedLoanMeta.disbursement.disbursedAt)
            : targetLoan.createdAt

          const totalPaidSoFar = targetLoan.repayments
            .filter((r) => r.repaymentStatus === 'SUCCESS')
            .reduce((sum, r) => sum + Number(r.repaymentAmount), 0)

          const outstanding = calculateOutstandingBalance(
            loanPrincipal,
            totalPaidSoFar,
            targetLoan.interestRate,
            durationInMonths,
            disbursementDate
          )

          if (outstanding.totalOutstanding <= 0) {
            return response.badRequest({
              success: false,
              message: 'This loan has already been fully repaid',
            })
          }

          const requestedAmount = Number(metadata.repaymentAmount || amount)
          if (!requestedAmount || requestedAmount <= 0) {
            return response.badRequest({
              success: false,
              message: 'Repayment amount must be greater than zero',
            })
          }

          // Cap repayment amount at total outstanding balance (allowing up to 1 Naira rounding ceiling)
          finalAmount = Math.min(requestedAmount, Math.ceil(outstanding.totalOutstanding))
          transactionMetadata.loanId = metadata.loanId
          transactionMetadata.repaymentAmount = finalAmount
          transactionMetadata.repaymentType = metadata.repaymentType || 'FULL'
          break
        }
        default:
          return response.badRequest({
            success: false,
            message: 'Invalid transaction type',
          })
      }

      const config = {
        email: user.email,
        callbackUrl,
        amount: finalAmount,
        metadata: transactionMetadata,
      }

      const paystackResponse = await PaystackService.initializeTransaction(config)
      logger.info(paystackResponse, 'Paystack Init Response')

      if (!paystackResponse || !paystackResponse.data) {
        return response.badRequest({
          success: false,
          message: 'Failed to initialize transaction with payment provider',
        })
      }

      // Create a pending payment record
      const payment = await Payment.create({
        userId: user.id,
        reference: paystackResponse.data.reference,
        amount: finalAmount,
        status: 'PENDING',
        provider: 'PAYSTACK',
        paymentMethod: 'CARD',
        providerResponse: JSON.stringify(transactionMetadata),
      })

      return response.ok({
        success: true,
        message: 'Transaction initialized successfully',
        data: {
          ...paystackResponse.data,
          paymentId: payment.id,
        },
      })
    } catch (error) {
      logger.error(error)
      return response.badRequest(getErrorObject(error))
    }
  }

  async verifyTransaction({ auth, response, request, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const { reference, paymentReference } = request.body()
      const user = auth.user!

      // Use paymentReference if provided, otherwise use reference
      const paymentRef = paymentReference || reference

      if (!paymentRef) {
        return response.badRequest({
          success: false,
          message: 'Reference is required',
        })
      }

      const paystackResponse = await PaymentService.verifyTransaction({
        provider: 'paystack',
        reference: paymentRef,
      })

      logger.info('Paystack Verification Response', paystackResponse)

      if (!paystackResponse) {
        return response.badRequest({
          success: false,
          message: 'Transaction not found',
        })
      }

      if (paystackResponse.status !== 'success') {
        return response.badRequest({
          success: false,
          message: 'Transaction not successful',
        })
      }

      const amountInNaira = koboToNaira(paystackResponse.amount) || 0

      const payment = await Payment.query().where('reference', paymentRef).first()
      if (payment && payment.userId !== user.id) {
        return response.forbidden({
          success: false,
          message: 'You are not authorized to verify this payment reference',
        })
      }
      const storedPaymentMeta = parseJsonObject(payment?.providerResponse)

      if (payment) {
        payment.status = 'SUCCESS'
        payment.providerResponse = JSON.stringify(paystackResponse)
        await payment.save()
      }

      const rawPaystackMeta = paystackResponse.metadata as unknown
      const parsedPaystackMeta =
        typeof rawPaystackMeta === 'string'
          ? parseJsonObject(rawPaystackMeta)
          : rawPaystackMeta && typeof rawPaystackMeta === 'object'
            ? (rawPaystackMeta as Record<string, any>)
            : {}

      const fallbackStoredMeta = storedPaymentMeta?.type
        ? storedPaymentMeta
        : typeof storedPaymentMeta?.metadata === 'string'
          ? parseJsonObject(storedPaymentMeta.metadata)
          : storedPaymentMeta?.metadata && typeof storedPaymentMeta.metadata === 'object'
            ? storedPaymentMeta.metadata
            : {}

      const meta = (
        Object.keys(parsedPaystackMeta).length > 0 ? parsedPaystackMeta : fallbackStoredMeta
      ) as PaystackMetadata

      const existingTransaction = await Transaction.query().where('reference', paymentRef).first()

      if (existingTransaction) {
        if (existingTransaction.type === 'property_purchase') {
          const propertyId = meta?.propertyId || existingTransaction.transactionTypeId
          if (propertyId) {
            const property = await Property.query().where('id', propertyId).first()
            const buyer =
              existingTransaction.userId === user.id
                ? user
                : await User.find(existingTransaction.userId)
            if (property && buyer) {
              await this.ensurePropertyPurchaseAndOrder({
                user: buyer,
                property,
                amountInNaira: Number(existingTransaction.amount) || amountInNaira,
                reference: existingTransaction.reference,
                currency: existingTransaction.currency || meta?.currency || 'NGN',
                meta,
              })
            }
          }
        }

        return response.ok({
          success: true,
          message: 'Transaction already processed',
          data: {
            ...existingTransaction.toJSON(),
            type: existingTransaction.type,
            metadata: {
              ...(meta || {}),
              type: existingTransaction.type,
            },
          },
        })
      }

      if (!meta || !meta.type) {
        return response.badRequest({
          success: false,
          message: 'Transaction metadata not found',
        })
      }

      if (meta.userId && meta.userId !== user.id) {
        return response.forbidden({
          success: false,
          message: 'You are not authorized to verify this payment reference',
        })
      }

      // Handle different transaction types
      let transactionData: any = null

      switch (meta.type) {
        case 'subscription':
          transactionData = await this.handleSubscriptionTransaction(
            user,
            amountInNaira,
            payment,
            paymentRef,
            paystackResponse,
            meta
          )
          break
        case 'inspection':
          transactionData = await this.handleInspectionTransaction(
            user,
            amountInNaira,
            payment,
            paymentRef,
            paystackResponse,
            meta
          )
          break
        case 'property_purchase':
          transactionData = await this.handlePropertyPurchaseTransaction(
            user,
            amountInNaira,
            payment,
            paymentRef,
            paystackResponse,
            meta,
            logger
          )
          break
        case 'product_purchase':
          transactionData = await this.handleProductPurchaseTransaction(
            user,
            amountInNaira,
            paymentRef,
            paystackResponse,
            meta
          )
          break
        case 'co_investment':
          transactionData = await this.handleCoInvestmentTransaction(
            user,
            amountInNaira,
            payment,
            paymentRef,
            paystackResponse,
            meta
          )
          break
        case 'loan_repayment':
          transactionData = await this.handleLoanRepaymentTransaction(
            user,
            amountInNaira,
            payment,
            paymentRef,
            paystackResponse,
            meta
          )
          break
        default:
          return response.badRequest({
            success: false,
            message: 'Invalid transaction type',
          })
      }

      return response.ok({
        message: 'Transaction verified and processed successfully!',
        success: true,
        data: {
          ...paystackResponse,
          metadata: {
            ...meta,
            type: meta.type,
          },
          transactionData,
          type: meta.type,
        },
      })
    } catch (error) {
      logger.error(error)
      return response.badRequest(getErrorObject(error))
    }
  }

  private async handleSubscriptionTransaction(
    user: User,
    amountInNaira: number,
    payment: Payment | null,
    reference: string,
    paystackResponse: any,
    meta: PaystackMetadata
  ) {
    const plan = await Plan.query().where('id', meta.planId).firstOrFail()

    await Transaction.create({
      userId: user.id,
      transactionType: 'SUBSCRIPTION',
      amount: amountInNaira,
      paymentId: payment?.id,
      type: 'subscription',
      isVerified: true,
      status: 'SUCCESS',
      actualAmount: amountInNaira,
      date: DateTime.now().toISO(),
      currency: 'NGN',
      narration: `Subscription payment for ${plan.name}.`,
      providerStatus: 'success',
      provider: 'PAYSTACK',
      transactionTypeId: plan.id,
      reference,
      providerResponse: JSON.stringify(paystackResponse),
    })

    const sub = await Subscription.create({
      userId: user.id,
      planId: plan.id,
      startDate: DateTime.now().toISO(),
      endDate: DateTime.now().plus({ months: plan.duration }).toISO(),
      totalPrice: plan.price,
    })

    user.subscriptionId = sub.id
    user.subscriptionStatus = 'active'
    user.subscriptionEndDate = sub.endDate
    user.subscriptionStartDate = sub.startDate
    await user.save()

    await SubscriptionLifecycleService.restoreArchivedListings(user.id)
  }

  private async handleInspectionTransaction(
    user: User,
    amountInNaira: number,
    _payment: Payment | null,
    _reference: string,
    paystackResponse: any,
    meta: PaystackMetadata
  ) {
    const property = await Property.query()
      .where('id', meta.propertyId!)
      .preload('category')
      .firstOrFail()
    const expectedInspectionFee = await PlatformSettingsService.resolveInspectionFee({
      propertyMeta: property.meta,
      categoryMeta: property.category?.meta,
      categoryId: property.categoryId,
    })
    if (amountInNaira + 0.01 < expectedInspectionFee) {
      throw new Error('Paid inspection amount is less than the configured inspection fee')
    }

    const transaction = await Transaction.create({
      userId: user.id,
      transactionType: 'PROPERTY_INSPECTION',
      amount: amountInNaira,
      type: 'inspection',
      isVerified: true,
      status: 'SUCCESS',
      actualAmount: amountInNaira,
      date: DateTime.now().toISO(),
      currency: 'NGN',
      narration: `Inspection payment for property.`,
      providerStatus: 'success',
      provider: 'PAYSTACK',
      reference: _reference || paystackResponse.reference || 'INS-' + nanoid(),
      transactionTypeId: meta.propertyId,
      providerResponse: JSON.stringify(paystackResponse),
    })

    const inspection = await InspectionDetail.create({
      inspectionAmount: amountInNaira,
      inspectionStatus: 'PENDING',
      approvalStatus: 'pending',
      userId: meta.userId,
      name: meta.fullName,
      email: meta.email,
      phoneNumber: meta.phoneNumber,
      propertyId: meta.propertyId,
      inspectionDate: (meta as any).inspectionDate || DateTime.now().plus({ days: 2 }).toISODate(),
    })

    return {
      transaction,
      inspection,
      property,
    }
  }

  private async ensurePropertyPurchaseAndOrder(p: {
    user: User
    property: Property
    amountInNaira: number
    reference: string
    currency: string
    meta?: Partial<PaystackMetadata>
  }) {
    let purchase = await PropertyPurchase.query().where('transactionReference', p.reference).first()

    if (!purchase) {
      purchase = await PropertyPurchase.create({
        userId: p.user.id,
        propertyId: p.property.id,
        purchaseAmount: p.amountInNaira,
        currency: p.currency || 'NGN',
        purchaseStatus: 'PENDING', // held in escrow until released
        transactionReference: p.reference,
        buyerName: p.meta?.fullName || p.user.fullName || '',
        buyerEmail: p.meta?.email || p.user.email || '',
        buyerPhone: p.meta?.phoneNumber || p.user.phoneNumber || '',
      })
    }

    if (p.property.availability !== 'sold') {
      await Property.query().where('id', p.property.id).update({ availability: 'sold' })
    }

    // Affiliate commission is settled when escrow releases (see EscrowService.release).
    const order = await this.createEscrowOrder({
      buyer: p.user,
      vendorId: p.property.userId,
      itemType: 'property',
      itemId: p.property.id,
      itemTitle: p.property.title,
      price: Number(p.property.price),
      currency: p.currency || 'NGN',
      reference: p.reference,
      amountPaid: p.amountInNaira,
      affiliateId: p.meta?.affiliateId,
      deliveryAddress: p.property.address,
      buyerName: p.meta?.fullName || p.user.fullName,
      buyerEmail: p.meta?.email || p.user.email,
      buyerPhone: p.meta?.phoneNumber || p.user.phoneNumber,
    })

    return { purchase, order }
  }

  private async handlePropertyPurchaseTransaction(
    user: User,
    amountInNaira: number,
    _payment: Payment | null,
    _reference: string,
    paystackResponse: any,
    meta: PaystackMetadata,
    logger?: HttpContext['logger']
  ) {
    const property = await Property.query().where('id', meta.propertyId).preload('category').firstOrFail()

    if (property.availability === 'sold') {
      throw new Error('This property has already been sold')
    }

    const existingActiveOrder = await Order.query()
      .where('itemType', 'property')
      .where('itemId', property.id)
      .whereIn('status', ['IN_ESCROW', 'DELIVERED', 'DISPUTED', 'RELEASED', 'WITHHELD'])
      .first()
    if (existingActiveOrder) {
      throw new Error('This property has already been sold')
    }

    await PlatformSettingsService.getAll()
    await property.load('category').catch(() => null)
    const expectedPropertySplit = computeEscrowSplit(Number(property.price), false, {
      itemType: 'property',
      categoryId: property.categoryId,
      categoryName: property.category?.name,
      categoryMeta: property.category?.meta,
      propertyType: property.type,
    })
    if (amountInNaira + 0.01 < expectedPropertySplit.total) {
      throw new Error('Paid amount is less than the property price plus VAT')
    }

    const reference = _reference || paystackResponse.reference || 'PROP-' + nanoid()

    const transaction = await Transaction.create({
      userId: user.id,
      transactionType: 'PROPERTY_PURCHASE',
      amount: amountInNaira,
      type: 'property_purchase',
      isVerified: true,
      status: 'SUCCESS',
      actualAmount: amountInNaira,
      date: DateTime.now().toISO(),
      currency: meta.currency || 'NGN',
      narration: `Property purchase: ${meta.propertyTitle || property.title}`,
      providerStatus: 'success',
      provider: 'PAYSTACK',
      reference,
      transactionTypeId: meta.propertyId,
      providerResponse: JSON.stringify(paystackResponse),
    })

    const { purchase, order } = await this.ensurePropertyPurchaseAndOrder({
      user,
      property,
      amountInNaira,
      reference: transaction.reference,
      currency: meta.currency || 'NGN',
      meta,
    })

    try {
      await mail.send(
        new PropertyPurchaseNotification({
          buyerName: meta.fullName || user.fullName || '',
          buyerEmail: meta.email || user.email,
          propertyTitle: property.title,
          propertyAddress: property.address,
          purchaseAmount: amountInNaira,
          currency: meta.currency || 'NGN',
          transactionReference: transaction.reference,
          purchaseDate: DateTime.now().toFormat('dd/MM/yyyy'),
        })
      )
    } catch (mailError) {
      logger?.error(mailError, 'Failed to send property purchase notification email')
    }

    return {
      transaction,
      purchase,
      property,
      order,
    }
  }

  private async createEscrowOrder(p: {
    buyer: User
    vendorId: string
    itemType: 'property' | 'product'
    itemId: string
    itemTitle?: string
    price: number
    currency: string
    reference: string
    amountPaid: number
    affiliateId?: string
    deliveryAddress?: string
    buyerName?: string
    buyerEmail?: string
    buyerPhone?: string
  }) {
    const existing = await Order.query().where('paymentReference', p.reference).first()
    if (existing) return existing

    let affiliateId: string | null = null
    if (p.affiliateId && p.affiliateId !== p.buyer.id && p.affiliateId !== p.vendorId) {
      const aff = await User.query().where('id', p.affiliateId).first()
      if (aff && aff.role === 'affiliate') affiliateId = aff.id
    }

    await PlatformSettingsService.getAll()
    let categoryName: string | null = null
    let categoryId: string | null = null
    let categoryMeta: string | null = null
    let propertyType: string | null = null

    if (p.itemType === 'property') {
      const prop = await Property.query().where('id', p.itemId).preload('category').first()
      categoryName = prop?.category?.name ?? null
      categoryId = prop?.categoryId ?? null
      categoryMeta = prop?.category?.meta ?? null
      propertyType = prop?.type ?? null
    } else {
      const prod = await Product.query().where('id', p.itemId).preload('category').first()
      categoryName = prod?.category?.name ?? null
      categoryId = prod?.categoryId ?? null
      categoryMeta = prod?.category?.meta ?? null
    }

    const split = computeEscrowSplit(p.price, !!affiliateId, {
      itemType: p.itemType,
      categoryId,
      categoryName,
      categoryMeta,
      propertyType,
    })
    if (p.amountPaid + 0.01 < split.total) {
      throw new Error('Paid amount is less than the price plus VAT')
    }

    return Order.create({
      buyerId: p.buyer.id,
      vendorId: p.vendorId,
      affiliateId,
      itemType: p.itemType,
      itemId: p.itemId,
      itemTitle: p.itemTitle ?? null,
      currency: p.currency,
      price: split.price,
      vat: split.vat,
      total: split.total,
      platformFee: split.platformFee,
      vendorAmount: split.vendorAmount,
      affiliateAmount: split.affiliateAmount,
      status: 'IN_ESCROW',
      paymentReference: p.reference,
      buyerName: p.buyerName || p.buyer.fullName,
      buyerEmail: p.buyerEmail || p.buyer.email,
      buyerPhone: p.buyerPhone || p.buyer.phoneNumber,
      deliveryAddress: p.deliveryAddress ?? null,
      deliveryDeadline: EscrowService.deadlines(split.deliveryDays),
    })
  }

  private async handleProductPurchaseTransaction(
    user: User,
    amountInNaira: number,
    reference: string,
    paystackResponse: any,
    meta: PaystackMetadata
  ) {
    const product = await Product.findOrFail(meta.productId)
    const purchasedQty = Math.max(1, Math.floor(Number(meta.quantity || 1)))
    if (Number(product.quantity) < purchasedQty) {
      throw new Error(
        Number(product.quantity) < 1
          ? 'Product is sold out'
          : `Only ${product.quantity} unit(s) available in stock`
      )
    }

    await PlatformSettingsService.getAll()
    await product.load('category').catch(() => null)
    const totalBasePrice = Math.round(Number(product.price) * purchasedQty * 100) / 100
    const split = computeEscrowSplit(totalBasePrice, false, {
      itemType: 'product',
      categoryId: product.categoryId,
      categoryMeta: product.category?.meta,
    })
    if (amountInNaira + 0.01 < split.total) {
      throw new Error('Paid amount is less than the price plus VAT')
    }

    const orderTitle =
      purchasedQty > 1 ? `${product.title} (x${purchasedQty})` : product.title

    const transaction = await Transaction.create({
      userId: user.id,
      transactionType: 'PRODUCT_PURCHASE',
      amount: amountInNaira,
      type: 'product_purchase',
      isVerified: true,
      status: 'SUCCESS',
      actualAmount: amountInNaira,
      date: DateTime.now().toISO(),
      currency: (product.currency as any) || 'NGN',
      narration: `Product purchase (escrow): ${orderTitle}`,
      providerStatus: 'success',
      provider: 'PAYSTACK',
      reference: reference || paystackResponse.reference || 'PRD-' + nanoid(),
      transactionTypeId: product.id,
      providerResponse: JSON.stringify(paystackResponse),
    })

    const order = await this.createEscrowOrder({
      buyer: user,
      vendorId: product.userId,
      itemType: 'product',
      itemId: product.id,
      itemTitle: orderTitle,
      price: totalBasePrice,
      currency: product.currency || 'NGN',
      reference: transaction.reference,
      amountPaid: amountInNaira,
      affiliateId: meta.affiliateId,
      deliveryAddress: meta.deliveryAddress,
      buyerName: meta.fullName || user.fullName,
      buyerEmail: meta.email || user.email,
      buyerPhone: meta.phoneNumber || user.phoneNumber,
    })

    product.quantity = Math.max(0, Number(product.quantity) - purchasedQty)
    if (product.quantity <= 0) product.availability = 'sold'
    await product.save()

    return { transaction, order }
  }

  private async handleCoInvestmentTransaction(
    user: User,
    amountInNaira: number,
    payment: Payment | null,
    reference: string,
    paystackResponse: any,
    meta: PaystackMetadata
  ) {
    const slots = Math.floor(Number(meta.slots || 0))
    const project = await CoInvestmentProject.findOrFail(meta.projectId)
    const expectedAmount = Math.round(Number(project.pricePerSlot) * slots * 100) / 100

    if (amountInNaira + 0.01 < expectedAmount) {
      throw new Error('Paid amount is less than the cost of the selected co-ownership slots')
    }

    const result = await CoInvestmentsController.recordSlotInvestment({
      projectId: project.id,
      investorId: user.id,
      slots,
      paymentReference: reference || paystackResponse.reference,
    })

    let creatorWallet = await Wallet.query()
      .where('userId', project.createdBy)
      .where('type', 'main')
      .first()
    if (!creatorWallet) {
      creatorWallet = await Wallet.create({
        userId: project.createdBy,
        type: 'main',
        balance: 0,
        ledgerBalance: 0,
        totalBalance: 0,
        totalSpent: 0,
        currency: (project.currency as any) || 'NGN',
      })
    }
    creatorWallet.balance = Number(creatorWallet.balance || 0) + amountInNaira
    creatorWallet.totalBalance = Number(creatorWallet.totalBalance || 0) + amountInNaira
    await creatorWallet.save()

    const transaction = await Transaction.create({
      userId: user.id,
      transactionType: 'PROPERTY_PURCHASE',
      amount: amountInNaira,
      paymentId: payment?.id,
      type: 'co_investment',
      isVerified: true,
      status: 'SUCCESS',
      actualAmount: amountInNaira,
      date: DateTime.now().toISO(),
      currency: (project.currency as any) || 'NGN',
      narration: `Co-investment (${slots} slots): ${project.title}`,
      providerStatus: 'success',
      provider: 'PAYSTACK',
      reference: reference || paystackResponse.reference || 'COINV-' + nanoid(),
      transactionTypeId: project.id,
      providerResponse: JSON.stringify(paystackResponse),
    })

    return { transaction, ...result }
  }

  private async handleLoanRepaymentTransaction(
    user: User,
    amountInNaira: number,
    payment: Payment | null,
    reference: string,
    paystackResponse: any,
    meta: PaystackMetadata
  ) {
    const loan = await Loan.query().where('id', meta.loanId).preload('repayments').firstOrFail()

    await Transaction.create({
      userId: user.id,
      transactionType: 'LOAN_REPAYMENT',
      amount: amountInNaira,
      paymentId: payment?.id,
      type: 'loan_repayment',
      isVerified: true,
      status: 'SUCCESS',
      actualAmount: amountInNaira,
      date: DateTime.now().toISO(),
      currency: 'NGN',
      narration: `Loan repayment for loan ${loan.id}`,
      providerStatus: 'success',
      provider: 'PAYSTACK',
      transactionTypeId: loan.id,
      reference,
      providerResponse: JSON.stringify(paystackResponse),
    })

    const loanAmount = parseFloat(loan.loanAmount)
    const durationInMonths = parseLoanDuration(loan.loanDuration)
    const parsedMeta = loan.meta ? JSON.parse(loan.meta) : {}
    const disbursementDate = parsedMeta.disbursement?.disbursedAt
      ? DateTime.fromISO(parsedMeta.disbursement.disbursedAt)
      : loan.createdAt

    const priorPaid = loan.repayments
      .filter((r) => r.repaymentStatus === 'SUCCESS')
      .reduce((sum, r) => sum + Number(r.repaymentAmount), 0)

    const priorOutstanding = calculateOutstandingBalance(
      loanAmount,
      priorPaid,
      loan.interestRate,
      durationInMonths,
      disbursementDate
    )

    const loanDetails = calculateLoanDetails(loanAmount, loan.interestRate, durationInMonths)
    const totalInterest = loanDetails.totalInterest
    const totalPrincipal = loanAmount

    // Proportional calculation for principal/interest/penalty breakdown
    const priorPenaltyPaid = loan.repayments
      .filter((r) => r.repaymentStatus === 'SUCCESS')
      .reduce((sum, r) => sum + Number(r.penaltyAmount || 0), 0)
    const unpaidPenalty = Math.max(0, priorOutstanding.penaltyAmount - priorPenaltyPaid)
    const penaltyPaid = Math.min(amountInNaira, unpaidPenalty)
    const amountTowardsLoan = Math.max(0, amountInNaira - penaltyPaid)
    const interestPortion =
      loanDetails.totalAmount > 0 ? totalInterest / loanDetails.totalAmount : 0
    const principalPortion =
      loanDetails.totalAmount > 0 ? totalPrincipal / loanDetails.totalAmount : 0

    const newOutstandingBalance = Math.max(
      0,
      Math.round((priorOutstanding.totalOutstanding - amountInNaira) * 100) / 100
    )

    const loanRepayment = await LoanRepayment.create({
      loanId: loan.id,
      userId: user.id,
      repaymentAmount: amountInNaira,
      repaymentType: meta.repaymentType || 'FULL',
      paymentMethod: 'CARD',
      paymentReference: reference,
      paymentProvider: 'PAYSTACK',
      repaymentStatus: 'SUCCESS',
      outstandingBalance: newOutstandingBalance,
      principalAmount: Math.round(amountTowardsLoan * principalPortion * 100) / 100,
      interestAmount: Math.round(amountTowardsLoan * interestPortion * 100) / 100,
      penaltyAmount: Math.round(penaltyPaid * 100) / 100,
      repaymentDate: DateTime.now(),
    })

    if (newOutstandingBalance <= 0.5) {
      loan.loanStatus = 'completed'
      await loan.save()
    }

    return loanRepayment
  }

  async refundTransaction({ auth, response, request, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const { reference, amount, customerNote, merchantNote } = request.body()
      const user = auth.user!

      if (!reference) {
        return response.badRequest({
          success: false,
          message: 'Transaction reference is required',
        })
      }

      // Find the transaction
      const transaction = await Transaction.query()
        .where('reference', reference)
        .where('userId', user.id)
        .first()

      if (!transaction) {
        return response.badRequest({
          success: false,
          message: 'Transaction not found',
        })
      }

      // Check if transaction can be refunded (must be successful and not already refunded)
      if (transaction.status !== 'SUCCESS') {
        return response.badRequest({
          success: false,
          message: 'Only successful transactions can be refunded',
        })
      }

      const existingRefund = await Transaction.query()
        .where('reference', `REFUND-${reference}`)
        .first()

      if (existingRefund) {
        return response.badRequest({
          success: false,
          message: 'Transaction has already been refunded',
        })
      }

      const refundResponse = await PaystackService.refundTransaction(reference, {
        amount: amount ? amount : undefined,
        customer_note: customerNote,
        merchant_note: merchantNote,
      })

      if (!refundResponse) {
        return response.badRequest({
          success: false,
          message: 'Failed to process refund',
        })
      }

      const refundAmount = amount || transaction.amount

      await Transaction.create({
        userId: user.id,
        transactionType: 'REFUND',
        amount: -Math.abs(refundAmount), // Negative amount for refund
        type: 'wallet:credit', // Refund goes back to wallet
        isVerified: true,
        status: 'SUCCESS',
        actualAmount: -Math.abs(refundAmount),
        date: DateTime.now().toISO(),
        currency: transaction.currency,
        narration: `Refund for transaction ${reference}`,
        providerStatus: refundResponse.data.status,
        provider: 'PAYSTACK',
        reference: `REFUND-${reference}`,
        providerResponse: JSON.stringify(refundResponse),
      })

      // Update original transaction status
      transaction.status = 'REFUNDED'
      await transaction.save()

      return response.ok({
        success: true,
        message: 'Refund processed successfully',
        data: {
          refundReference: `REFUND-${reference}`,
          amount: refundAmount,
          status: refundResponse.data.status,
        },
      })
    } catch (error) {
      logger.error(error)
      return response.badRequest(getErrorObject(error))
    }
  }

  /**
   * Safety net for buyers who pay but never return to /verify (closed tab, lost
   * connection). Re-verifies with Paystack and creates the same records verifyTransaction
   * would. Skips anything already processed.
   */
  private async settleFromWebhook(reference: string, logger: HttpContext['logger']) {
    try {
      const existing = await Transaction.query().where('reference', reference).first()
      if (existing) return

      const paystackResponse = await PaymentService.verifyTransaction({
        provider: 'paystack',
        reference,
      })
      if (!paystackResponse || paystackResponse.status !== 'success') return

      const rawMeta = paystackResponse.metadata as unknown
      const meta = (
        typeof rawMeta === 'string'
          ? parseJsonObject(rawMeta)
          : rawMeta && typeof rawMeta === 'object'
            ? rawMeta
            : {}
      ) as PaystackMetadata
      if (!meta?.type || !meta.userId) return

      const user = await User.find(meta.userId)
      if (!user) return
      const amountInNaira = koboToNaira(paystackResponse.amount) || 0

      switch (meta.type) {
        case 'property_purchase':
          await this.handlePropertyPurchaseTransaction(
            user,
            amountInNaira,
            null,
            reference,
            paystackResponse,
            meta,
            logger
          )
          break
        case 'product_purchase':
          await this.handleProductPurchaseTransaction(
            user,
            amountInNaira,
            reference,
            paystackResponse,
            meta
          )
          break
        case 'inspection':
          await this.handleInspectionTransaction(
            user,
            amountInNaira,
            null,
            reference,
            paystackResponse,
            meta
          )
          break
        default:
          // Other types are still settled through /verify.
          break
      }
    } catch (error) {
      // The buyer may be verifying at the same moment; a duplicate or conflict is fine.
      logger.error(error, `Webhook settlement failed for ${reference}`)
    }
  }

  async webhook({ request, response, logger }: HttpContext) {
    try {
      const signature = request.header('x-paystack-signature')
      const rawBody = request.raw() || ''
      const expected = createHmac('sha512', env.get('PAYSTACK_SECRET_KEY'))
        .update(rawBody)
        .digest('hex')
      const signatureValid =
        !!signature &&
        signature.length === expected.length &&
        timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
      if (!signatureValid) {
        logger.warn('Paystack webhook rejected: invalid signature')
        return response.unauthorized({ success: false, message: 'Invalid signature' })
      }

      const { event, data } = request.body() || {}
      logger.info({ event }, 'Paystack webhook received')

      if (event === 'charge.success' && data?.reference) {
        const payment = await Payment.query().where('reference', data.reference).first()
        if (payment && payment.status !== 'SUCCESS') {
          payment.status = 'SUCCESS'
          await payment.save()
        }
        await this.settleFromWebhook(data.reference, logger)
      }

      return response.ok({
        success: true,
        message: 'Webhook processed successfully',
      })
    } catch (error) {
      logger.error(error)
      return response.badRequest(getErrorObject(error))
    }
  }
}
