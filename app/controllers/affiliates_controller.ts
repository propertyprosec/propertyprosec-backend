import { getErrorObject } from '#helpers/error'
import { computeEscrowSplit } from '#helpers/escrow'
import Order from '#models/order'
import AffiliateProduct from '#models/affiliate_product'
import AffiliateProperty from '#models/affiliate_property'
import Product from '#models/product'
import Property from '#models/property'
import Transaction from '#models/transaction'
import Wallet from '#models/wallet'
import { addToAffiliateShopValidator } from '#validators/affiliate'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import { nanoid } from 'nanoid'

// Commission shown in the shop must match what escrow actually pays on release.
const propertyCommission = (p: any) =>
  computeEscrowSplit(Number(p?.price || 0), true, {
    itemType: 'property',
    categoryId: p?.categoryId,
    categoryName: p?.category?.name,
    categoryMeta: p?.category?.meta,
    propertyType: p?.type,
  }).affiliateAmount

const productCommission = (p: any) =>
  computeEscrowSplit(Number(p?.price || 0), true, {
    itemType: 'product',
    categoryId: p?.categoryId,
    categoryMeta: p?.category?.meta,
  }).affiliateAmount

const PENDING_ORDER_STATUSES = ['IN_ESCROW', 'DELIVERED', 'DISPUTED', 'WITHHELD']

export default class AffiliatesController {
  async saveToShop({ auth, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      if (user.role !== 'affiliate') {
        return response.forbidden({
          status: 'error',
          message: 'Only affiliates can save items to an affiliate shop',
        })
      }

      const { propertyId, productId } = await request.validateUsing(addToAffiliateShopValidator)

      if (productId) {
        const product = await Product.query().where('id', productId).preload('category').first()
        if (!product) {
          return response.notFound({
            status: 'error',
            message: 'Product not found',
          })
        }

        const existingAffiliateProduct = await AffiliateProduct.query()
          .where('affiliateUserId', user.id)
          .where('productId', productId)
          .first()

        const commission = productCommission(product)

        if (existingAffiliateProduct) {
          existingAffiliateProduct.isActive = true
          existingAffiliateProduct.commission = commission
          await existingAffiliateProduct.save()

          return response.ok({
            status: 'success',
            message: 'Product is in your shop',
            data: {
              product,
              commission,
            },
          })
        }

        await AffiliateProduct.create({
          affiliateUserId: user.id,
          productId,
          commission,
          isActive: true,
        })

        return response.created({
          status: 'success',
          message: 'Product saved to shop successfully',
          data: {
            product,
            commission,
          },
        })
      }

      const property = await Property.query()
        .where('id', propertyId!)
        .preload('category')
        .first()

      if (!property) {
        return response.notFound({
          status: 'error',
          message: 'Property not found',
        })
      }

      const existingAffiliate = await AffiliateProperty.query()
        .where('affiliateUserId', user.id)
        .where('propertyId', propertyId!)
        .first()

      const commission = propertyCommission(property)

      if (existingAffiliate) {
        existingAffiliate.isActive = true
        existingAffiliate.commission = commission
        await existingAffiliate.save()

        return response.ok({
          status: 'success',
          message: 'Property is in your shop',
          data: {
            property,
            commission,
          },
        })
      }

      await AffiliateProperty.create({
        affiliateUserId: user.id,
        propertyId: propertyId!,
        commission,
        isActive: true,
      })

      return response.created({
        status: 'success',
        message: 'Property saved to shop successfully',
        data: {
          property,
          commission,
        },
      })
    } catch (error) {
      console.error('Error in saveToShop:', error)
      return response.internalServerError(getErrorObject(error))
    }
  }

  async isPropertyInShop({ auth, response, params, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const { propertyId } = params

      const isInShop = await AffiliateProperty.query()
        .where('affiliateUserId', user.id)
        .where('propertyId', propertyId)
        .where('isActive', true)
        .first()

      logger.info(
        'AffiliatesController.isPropertyInShop - Checked if product is in shop successfully'
      )
      return response.ok({
        status: 'success',
        message: 'Checked if product is in shop successfully',
        data: isInShop,
      })
    } catch (error) {
      logger.error(
        error,
        'AffiliatesController.isPropertyInShop - - Error in checking if product is in shop'
      )
      return response.internalServerError(getErrorObject(error))
    }
  }

  async isProductInShop({ auth, response, params, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const { productId } = params

      const isInShop = await AffiliateProduct.query()
        .where('affiliateUserId', user.id)
        .where('productId', productId)
        .where('isActive', true)
        .first()

      logger.info(
        'AffiliatesController.isProductInShop - Checked if product is in shop successfully'
      )
      return response.ok({
        status: 'success',
        message: 'Checked if product is in shop successfully',
        data: isInShop,
      })
    } catch (error) {
      logger.error(
        error,
        'AffiliatesController.isProductInShop - Error in checking if product is in shop'
      )
      return response.internalServerError(getErrorObject(error))
    }
  }

  async myShop({ auth, response, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAffiliate')

      const user = auth.user!

      const [affiliateProperties, affiliateProducts] = await Promise.all([
        AffiliateProperty.query()
          .where('affiliateUserId', user.id)
          .where('isActive', true)
          .preload('property', (query) => {
            query.preload('files').preload('category').preload('state').preload('city')
          })
          .orderBy('created_at', 'desc'),
        AffiliateProduct.query()
          .where('affiliateUserId', user.id)
          .where('isActive', true)
          .preload('product', (query) => {
            query
              .preload('files')
              .preload('category')
              .preload('subcategory')
              .preload('state')
              .preload('city')
          })
          .orderBy('created_at', 'desc'),
      ])

      const properties = affiliateProperties
        .filter((ap) => Boolean(ap.property))
        .map((ap) => {
          const propJson = ap.property.toJSON()
          const expectedCommission = propertyCommission(propJson)
          return {
            ...propJson,
            commission: expectedCommission,
            defaultImageUrl: propJson.files?.[0]?.fileUrl || propJson.defaultImageUrl || null,
          }
        })

      const products = affiliateProducts
        .filter((ap) => Boolean(ap.product))
        .map((ap) => {
          const prodJson = ap.product.toJSON()
          const expectedCommission = productCommission(prodJson)
          return {
            ...prodJson,
            commission: expectedCommission,
            defaultImageUrl: prodJson.files?.[0]?.fileUrl || prodJson.defaultImageUrl || null,
          }
        })

      return response.ok({
        success: true,
        message: 'Shop items fetched successfully',
        data: {
          properties,
          products,
          totalItems: properties.length + products.length,
        },
      })
    } catch (error) {
      console.error('Error in myShop:', error)
      return response.internalServerError(getErrorObject(error))
    }
  }

  async removeFromShop({ auth, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      const productId = request.input('productId') || request.qs()?.productId
      const itemId =
        request.input('itemId') ||
        request.input('propertyId') ||
        productId ||
        request.qs()?.itemId
      const itemType =
        request.input('itemType') ||
        request.qs()?.itemType ||
        (productId ? 'product' : 'property')

      if (!itemId) {
        return response.badRequest({
          status: 'error',
          message: 'Item ID is required',
        })
      }

      if (itemType === 'property') {
        await AffiliateProperty.query()
          .where('affiliateUserId', user.id)
          .where('propertyId', itemId)
          .delete()
      } else if (itemType === 'product' || Boolean(productId)) {
        await AffiliateProduct.query()
          .where('affiliateUserId', user.id)
          .where('productId', itemId)
          .delete()
      } else {
        return response.badRequest({
          status: 'error',
          message: 'Invalid item type',
        })
      }

      return response.ok({
        status: 'success',
        message: 'Item removed from shop successfully',
      })
    } catch (error) {
      console.error('Error in removeFromShop:', error)
      return response.internalServerError(getErrorObject(error))
    }
  }

  async commisionSummary({ auth, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      let affiliateWallet = await Wallet.query()
        .where('userId', user.id)
        .where('type', 'affiliate')
        .first()

      if (!affiliateWallet) {
        affiliateWallet = await Wallet.create({
          userId: user.id,
          type: 'affiliate',
          balance: 0,
          ledgerBalance: 0,
          totalBalance: 0,
          totalSpent: 0,
          currency: 'NGN',
        })
      }

      const [
        salesCountResult,
        propertyShopCountResult,
        productShopCountResult,
        pendingResult,
      ] = await Promise.all([
        db
          .from('transactions')
          .where('user_id', user.id)
          .andWhere((q) => {
            q.where('reference', 'like', 'AFF-%').orWhere('type', 'commission')
          })
          .count('* as total')
          .first(),
        db
          .from('affiliate_properties')
          .where('affiliate_user_id', user.id)
          .where('is_active', true)
          .count('* as total')
          .first(),
        db
          .from('affiliate_products')
          .where('affiliate_user_id', user.id)
          .where('is_active', true)
          .count('* as total')
          .first(),
        db
          .from('orders')
          .where('affiliate_id', user.id)
          .whereIn('status', PENDING_ORDER_STATUSES)
          .select(
            db.raw('COUNT(*) as total'),
            db.raw('COALESCE(SUM(affiliate_amount), 0) as amount')
          )
          .first(),
      ])

      const noOfSales = Number(salesCountResult?.total || 0)
      const shopItemsCount =
        Number(propertyShopCountResult?.total || 0) + Number(productShopCountResult?.total || 0)

      logger.info('AffiliatesController.commisionSummary - Commision summary fetched successfully')
      return response.ok({
        status: 'success',
        message: 'Commision summary fetched successfully',
        data: {
          affiliateWallet,
          noOfSales,
          shopItemsCount,
          pendingCommission: Number(pendingResult?.amount || 0),
          pendingSalesCount: Number(pendingResult?.total || 0),
        },
      })
    } catch (error) {
      logger.error(
        error,
        'AffiliatesController.commisionSummary - Error in fetching commision summary'
      )
      return response.internalServerError(getErrorObject(error))
    }
  }

  /** Orders attributed to the signed-in affiliate, with commission status. */
  async mySales({ auth, request, response, bouncer }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAffiliate')
      const user = auth.user!

      const page = Math.max(1, Number(request.input('page', 1)) || 1)
      const limit = Math.min(50, Math.max(1, Number(request.input('limit', 10)) || 10))

      const orders = await Order.query()
        .where('affiliateId', user.id)
        .orderBy('created_at', 'desc')
        .paginate(page, limit)

      const json = orders.toJSON()
      return response.ok({
        success: true,
        message: 'Referred sales fetched successfully',
        data: json.data.map((o: any) => ({
          id: o.id,
          itemType: o.itemType,
          itemTitle: o.itemTitle,
          price: Number(o.price),
          currency: o.currency,
          commission: Number(o.affiliateAmount),
          status: o.status,
          createdAt: o.createdAt,
          resolvedAt: o.resolvedAt,
        })),
        meta: json.meta,
      })
    } catch (error) {
      return response.internalServerError(getErrorObject(error))
    }
  }

  async requestWithdrawal({ auth, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!

      const rawAmount = Number(request.input('amount', 0))
      if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
        return response.badRequest({
          status: 'error',
          message: 'Please enter a valid withdrawal amount greater than 0.',
        })
      }

      if (!user.bankAccountNumber || !user.bankName) {
        return response.badRequest({
          status: 'error',
          message:
            'Please add your bank account details in Profile Settings before requesting a payout.',
        })
      }

      // Affiliates are paid into the affiliate wallet; vendors (landlord, developer, lawyer)
      // are paid into the main wallet by EscrowService.release.
      const walletType = user.role === 'affiliate' ? 'affiliate' : 'main'
      if (!['affiliate', 'landlord', 'developer', 'lawyer'].includes(user.role)) {
        return response.forbidden({
          status: 'error',
          message: 'Your account type cannot request payouts.',
        })
      }

      const result = await db.transaction(async (trx) => {
        const wallet = await Wallet.query({ client: trx })
          .where('userId', user.id)
          .where('type', walletType)
          .forUpdate()
          .first()

        const availableBalance = Number(wallet?.balance || 0)
        if (!wallet || availableBalance < rawAmount) {
          throw new Error('Insufficient available wallet balance for this withdrawal.')
        }

        wallet.balance = Math.max(0, availableBalance - rawAmount)
        wallet.totalSpent = Number(wallet.totalSpent || 0) + rawAmount
        await wallet.useTransaction(trx).save()

        const withdrawalTx = await Transaction.create(
          {
            userId: user.id,
            transactionType: user.role === 'affiliate' ? 'AFFILIATE' : 'ESCROW_RELEASE',
            amount: rawAmount,
            actualAmount: rawAmount,
            type: 'wallet:debit',
            isVerified: true,
            status: 'PENDING',
            date: DateTime.now().toISO(),
            currency: (wallet.currency as any) || 'NGN',
            narration: `Withdrawal payout to ${user.bankName} (${user.bankAccountNumber})`,
            providerStatus: 'pending',
            provider: 'PAYSTACK',
            reference: 'WDR-' + nanoid(10),
            providerResponse: JSON.stringify({
              withdrawal: true,
              bankName: user.bankName,
              accountNumber: user.bankAccountNumber,
              accountName: user.bankAccountName || user.fullName,
            }),
          },
          { client: trx }
        )

        return { wallet, withdrawalTx }
      })

      return response.ok({
        status: 'success',
        message: 'Withdrawal request submitted successfully.',
        data: result,
      })
    } catch (error: any) {
      return response.badRequest({
        status: 'error',
        message: error?.message || 'Failed to submit withdrawal request.',
      })
    }
  }

  async getMyWallet({ auth, response }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const walletType = user.role === 'affiliate' ? 'affiliate' : 'main'

      let wallet = await Wallet.query()
        .where('userId', user.id)
        .where('type', walletType)
        .first()

      if (!wallet) {
        wallet = await Wallet.create({
          userId: user.id,
          type: walletType,
          balance: 0,
          ledgerBalance: 0,
          totalBalance: 0,
          totalSpent: 0,
          currency: 'NGN',
        })
      }

      return response.ok({
        success: true,
        message: 'Wallet fetched successfully',
        data: wallet,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }
}

