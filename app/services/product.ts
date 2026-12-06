import { productCommission } from '#helpers/general'
import AffiliateProduct from '#models/affiliate_product'
import Product from '#models/product'
import PlatformSettingsService from '#services/platform_settings'
import SubscriptionLifecycleService from '#services/subscription_lifecycle'

export interface ProductFilters {
  status?: string
  categories?: string
  categoryId?: string
  subcategoryId?: string
  locations?: string
  stateId?: string
  pricing?: string
  minPrice?: number | string
  maxPrice?: number | string
  condition?: string
  search?: string
  searchQuery?: string
  affiliateId?: string
  shopOnly?: boolean
  frontPage?: boolean
}

interface FetchProductsOptions {
  page: number
  limit: number
  filters: ProductFilters
  isAdmin: boolean
}

export default class ProductService {
  private static parseJson(value?: string) {
    if (!value) {
      return null
    }

    try {
      return JSON.parse(value)
    } catch {
      return null
    }
  }

  static async fetchProducts({ page, limit, filters, isAdmin }: FetchProductsOptions) {
    await PlatformSettingsService.getAll()
    try {
      await SubscriptionLifecycleService.processExpiredSubscriptions()
    } catch {}

    const {
      status: rawStatus,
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
      affiliateId,
      shopOnly,
      frontPage,
    } = filters

    let affiliateShopIds = new Set<string>()
    if (affiliateId) {
      const shopRows = await AffiliateProduct.query()
        .where('affiliateUserId', affiliateId)
        .where('isActive', true)
        .select('productId')
      affiliateShopIds = new Set(shopRows.map((row) => row.productId))
    }

    const normalizedStatus = rawStatus?.toString().trim().toLowerCase()
    const effectiveStatus =
      normalizedStatus && normalizedStatus !== 'all' ? normalizedStatus : null
    const statusIsSold = effectiveStatus === 'sold'
    const effectiveSearch = (search || searchQuery || '').trim()

    const products = await Product.query()
      .if(!isAdmin, (query) => {
        if (!statusIsSold) {
          query.where('availability', '!=', 'sold')
        }

        if (!effectiveStatus) {
          query.where('status', 'published')
        }
      })
      .if(shopOnly, (query) => {
        if (affiliateShopIds.size > 0) {
          query.whereIn('id', Array.from(affiliateShopIds))
        } else {
          query.whereRaw('1 = 0')
        }
      })
      .if(effectiveStatus, (query) => {
        if (statusIsSold) {
          query.where('availability', 'sold')
        } else {
          query.where('status', effectiveStatus!)
        }
      })
      .if(effectiveSearch, (query) => {
        query.where((builder) => {
          builder.where('title', 'ilike', `%${effectiveSearch}%`)
          builder.orWhere('brand', 'ilike', `%${effectiveSearch}%`)
          builder.orWhere('model', 'ilike', `%${effectiveSearch}%`)
          builder.orWhere('description', 'ilike', `%${effectiveSearch}%`)
        })
      })
      .if(categoryId, (query) => {
        query.where('categoryId', categoryId!)
      })
      .if(subcategoryId, (query) => {
        query.where('subcategoryId', subcategoryId!)
      })
      .if(categories, (query) => {
        const parsedCategories = this.parseJson(categories)
        if (Array.isArray(parsedCategories) && parsedCategories.length > 0) {
          query.whereIn('categoryId', parsedCategories)
        } else if (typeof categories === 'string' && !categories.startsWith('[')) {
          query.where('categoryId', categories)
        }
      })
      .if(stateId, (query) => {
        query.where('stateId', stateId!)
      })
      .if(locations, (query) => {
        const parsedLocations = this.parseJson(locations)
        if (Array.isArray(parsedLocations) && parsedLocations.length > 0) {
          query.whereIn('stateId', parsedLocations)
        }
      })
      .if(condition, (query) => {
        const parsedConditions = this.parseJson(condition)
        if (Array.isArray(parsedConditions) && parsedConditions.length > 0) {
          query.whereIn('condition', parsedConditions)
        } else if (typeof condition === 'string' && condition !== 'all') {
          query.where('condition', condition)
        }
      })
      .if(minPrice !== undefined && minPrice !== '', (query) => {
        const parsedMin = Number(minPrice)
        if (!Number.isNaN(parsedMin)) {
          query.where('price', '>=', parsedMin)
        }
      })
      .if(maxPrice !== undefined && maxPrice !== '', (query) => {
        const parsedMax = Number(maxPrice)
        if (!Number.isNaN(parsedMax)) {
          query.where('price', '<=', parsedMax)
        }
      })
      .if(pricing, (query) => {
        const parsedPricing = this.parseJson(pricing)
        const pricingArray = Array.isArray(parsedPricing)
          ? parsedPricing
          : parsedPricing
            ? [parsedPricing]
            : [pricing]

        pricingArray.forEach((priceFilter) => {
          if (typeof priceFilter !== 'string') {
            return
          }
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
      })
      .preload('files')
      .preload('category')
      .preload('subcategory')
      .preload('state')
      .preload('city')
      .preload('user', (userQuery) => {
        userQuery.preload('subscription', (subscriptionQuery) => {
          subscriptionQuery.preload('plan')
        })
      })
      .orderBy('created_at', 'desc')
      .paginate(page, limit)

    const productsJSON = products.toJSON() as { data: any[]; meta: any }

    const rankedData = productsJSON.data.map((item) => {
      const product = typeof item.toJSON === 'function' ? item.toJSON() : item
      const defaultImageUrl =
        product.defaultImageUrl || product.files?.[0]?.fileUrl || null

      const activePlan =
        product.user?.subscriptionStatus === 'active'
          ? product.user?.subscription?.plan || null
          : null
      const activePlanName = activePlan?.name?.toUpperCase?.() || null
      let rankScore = 4
      let isFrontPage = false

      if (activePlan) {
        if (typeof activePlan.rankPriority === 'number') {
          rankScore = activePlan.rankPriority
        } else if (activePlanName === 'BRONZE' || activePlanName === 'UNLIMITED') {
          rankScore = 1
        } else if (activePlanName === 'SILVER' || activePlanName === 'PLATINUM') {
          rankScore = 2
        } else if (activePlanName === 'GOLD') {
          rankScore = 3
        }

        if (typeof activePlan.frontPageEligible === 'boolean') {
          isFrontPage = activePlan.frontPageEligible
        } else if (activePlanName === 'BRONZE' || activePlanName === 'UNLIMITED') {
          isFrontPage = true
        }
      }

      const override = product.featuredOverride || null
      const untilValid =
        !product.featuredUntil || new Date(String(product.featuredUntil)).getTime() > Date.now()
      if (override === 'pinned' && untilValid) {
        isFrontPage = true
        rankScore = Math.min(rankScore, 0)
      } else if (override === 'excluded') {
        isFrontPage = false
      }

      const inAffiliateShop = affiliateShopIds.has(product.id)
      if (inAffiliateShop) {
        rankScore = Math.min(rankScore, 0)
      }

      const commission = productCommission(
        Number(product.price || 0),
        product.categoryId,
        product.category?.meta
      )

      return {
        ...product,
        defaultImageUrl,
        subCategoryId: product.subcategoryId,
        commission,
        inAffiliateShop,
        isFrontPage,
        _rank: rankScore,
      }
    })

    rankedData.sort((a, b) => {
      if (a._rank !== b._rank) {
        return a._rank - b._rank
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    })

    const frontPageItems = frontPage ? rankedData.filter((item) => item.isFrontPage) : []

    return {
      meta: productsJSON.meta,
      data: frontPage && frontPageItems.length > 0 ? frontPageItems : rankedData,
    }
  }
}
