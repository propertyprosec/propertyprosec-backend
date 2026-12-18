import { parseJsonObject, propertyCommission } from '#helpers/general'
import AffiliateProperty from '#models/affiliate_property'
import Property from '#models/property'
import PlatformSettingsService from '#services/platform_settings'
import SubscriptionLifecycleService from '#services/subscription_lifecycle'

interface PropertyFilters {
  status?: string
  categories?: string
  locations?: string
  pricing?: string
  search?: string
  affiliateId?: string
  shopOnly?: boolean
  frontPage?: boolean
}

interface FetchPropertiesOptions {
  page: number
  limit: number
  filters: PropertyFilters
  isAdmin: boolean
}

export default class PropertyService {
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

  static async fetchProperties({ page, limit, filters, isAdmin }: FetchPropertiesOptions) {
    const settings = await PlatformSettingsService.getAll()
    if (!isAdmin) {
      SubscriptionLifecycleService.maybeProcessExpiredSubscriptions()
    }

    const {
      status: rawStatus,
      categories,
      locations,
      pricing,
      search,
      affiliateId,
      shopOnly,
      frontPage,
    } = filters

    let affiliateShopIds = new Set<string>()
    if (affiliateId) {
      const shopRows = await AffiliateProperty.query()
        .where('affiliateUserId', affiliateId)
        .where('isActive', true)
        .select('propertyId')
      affiliateShopIds = new Set(shopRows.map((row) => row.propertyId))
    }

    const normalizedStatus = rawStatus?.toString().trim().toLowerCase()
    const effectiveStatus = normalizedStatus && normalizedStatus !== 'all' ? normalizedStatus : null
    const statusIsSold = effectiveStatus === 'sold'

    const safePage = Math.max(1, Number(page) || 1)
    const safeLimit = Math.max(1, Number(limit) || 20)
    const paginateInSql = isAdmin && !frontPage && !shopOnly

    const baseQuery = Property.query()
      .if(!isAdmin, (query) => {
        if (!statusIsSold) {
          query.where('availability', '!=', 'sold')
        }

        if (!effectiveStatus) {
          query.where('status', 'published')
        } else if (!['published', 'sold'].includes(effectiveStatus)) {
          query.whereRaw('1 = 0')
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
      .if(search, (query) => {
        query.where((builder) => {
          builder.where('title', 'ilike', `%${search}%`)
          builder.orWhere('address', 'ilike', `%${search}%`)
        })
      })
      .if(categories, (query) => {
        const parsedCategories = this.parseJson(categories)
        if (Array.isArray(parsedCategories)) {
          query.whereIn('categoryId', parsedCategories)
        }
      })
      .if(locations, (query) => {
        const parsedLocations = this.parseJson(locations)
        if (Array.isArray(parsedLocations)) {
          query.whereIn('stateId', parsedLocations)
        }
      })
      .if(pricing, (query) => {
        const parsedPricing = this.parseJson(pricing)
        const pricingArray = Array.isArray(parsedPricing)
          ? parsedPricing
          : parsedPricing
            ? [parsedPricing]
            : []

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
      .preload('state')
      .preload('city')
      .preload('user', (userQuery) => {
        userQuery.preload('subscription', (subscriptionQuery) => {
          subscriptionQuery.preload('plan')
        })
      })
      .orderBy('created_at', 'desc')

    let paginatedMeta: any = null
    let allPropertiesJSON: any[] = []

    if (paginateInSql) {
      const paginated = await baseQuery.paginate(safePage, safeLimit)
      const json = paginated.toJSON() as { data: any[]; meta: any }
      paginatedMeta = json.meta
      allPropertiesJSON = json.data
    } else {
      const properties = await baseQuery
      allPropertiesJSON = properties.map((p) => p.toJSON())
    }

    const rankedData = allPropertiesJSON.map((property) => {
      const cleanProperty = {
        id: property.id,
        userId: property.userId,
        affiliateId: property.affiliateId,
        countryId: property.countryId,
        stateId: property.stateId,
        cityId: property.cityId,
        address: property.address,
        title: property.title,
        categoryId: property.categoryId,
        type: property.type,
        bedrooms: property.bedrooms,
        bathrooms: property.bathrooms,
        toilets: property.toilets,
        street: property.street,
        price: property.price,
        currency: property.currency,
        append: property.append,
        description: property.description,
        views: property.views,
        availability: property.availability,
        status: property.status,
        defaultImageUrl: property.defaultImageUrl,
        meta: property.meta,
        createdAt: property.createdAt,
        updatedAt: property.updatedAt,
        files: property.files
          ? property.files.map((file: any) => ({
              id: file.id,
              propertyId: file.propertyId,
              fileName: file.fileName,
              fileUrl: file.fileUrl || file.url,
              fileType: file.fileType || file.type,
              url: file.fileUrl || file.url,
              type: file.fileType || file.type,
              size: file.size,
              mimeType: file.mimeType,
              isDefault: file.isDefault,
              meta: file.meta,
              createdAt: file.createdAt,
              updatedAt: file.updatedAt,
            }))
          : [],
        user: property.user
          ? {
              id: property.user.id,
              email: property.user.email,
              emailVerified: property.user.emailVerified,
              authProvider: property.user.authProvider,
              role: property.user.role,
              fullName: property.user.fullName,
              slug: property.user.slug,
              phoneNumber: property.user.phoneNumber,
              avatarUrl: property.user.avatarUrl,
              isVerified: property.user.isVerified,
              hasCompletedProfile: property.user.hasCompletedProfile,
              hasCompletedRegistration: property.user.hasCompletedRegistration,
              createdAt: property.user.createdAt,
              updatedAt: property.user.updatedAt,
              subscriptionId: property.user.subscriptionId,
              subscriptionStatus: property.user.subscriptionStatus,
              subscriptionStartDate: property.user.subscriptionStartDate,
              subscriptionEndDate: property.user.subscriptionEndDate,
              subscription: property.user.subscription
                ? {
                    id: property.user.subscription.id,
                    userId: property.user.subscription.userId,
                    planId: property.user.subscription.planId,
                    status: property.user.subscription.status,
                    startDate: property.user.subscription.startDate,
                    endDate: property.user.subscription.endDate,
                    plan: property.user.subscription.plan
                      ? {
                          id: property.user.subscription.plan.id,
                          name: property.user.subscription.plan.name,
                          description: property.user.subscription.plan.description,
                          price: property.user.subscription.plan.price,
                          currency: property.user.subscription.plan.currency,
                          features: property.user.subscription.plan.features,
                          postLimit: property.user.subscription.plan.postLimit,
                          rankPriority: property.user.subscription.plan.rankPriority,
                          frontPageEligible: property.user.subscription.plan.frontPageEligible,
                          allowVideo: property.user.subscription.plan.allowVideo,
                          isActive: property.user.subscription.plan.isActive,
                          createdAt: property.user.subscription.plan.createdAt,
                          updatedAt: property.user.subscription.plan.updatedAt,
                        }
                      : null,
                  }
                : null,
            }
          : null,
        category: property.category
          ? {
              id: property.category.id,
              name: property.category.name,
              meta: property.category.meta,
            }
          : null,
        state: property.state
          ? {
              id: property.state.id,
              name: property.state.name,
            }
          : null,
        city: property.city
          ? {
              id: property.city.id,
              name: property.city.name,
            }
          : null,
      }

      const activePlan =
        cleanProperty.user?.subscriptionStatus === 'active'
          ? cleanProperty.user?.subscription?.plan || null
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

      // Apply admin front-page merchandising overrides
      const override = property.featuredOverride || null
      const untilValid =
        !property.featuredUntil || new Date(String(property.featuredUntil)).getTime() > Date.now()
      if (override === 'pinned' && untilValid) {
        isFrontPage = true
        rankScore = Math.min(rankScore, 0)
      } else if (override === 'excluded') {
        isFrontPage = false
      }

      const inAffiliateShop = affiliateShopIds.has(cleanProperty.id)
      if (inAffiliateShop) {
        rankScore = Math.min(rankScore, 0)
      }

      const commission = propertyCommission(
        Number(cleanProperty.price || 0),
        cleanProperty.categoryId,
        cleanProperty.category?.name,
        cleanProperty.category?.meta
      )

      const propMeta = parseJsonObject(cleanProperty.meta)
      const catMeta = parseJsonObject(cleanProperty.category?.meta)
      const inspectionFee =
        Number(propMeta.inspectionFee) > 0
          ? Number(propMeta.inspectionFee)
          : Number(catMeta.inspectionFee) > 0
            ? Number(catMeta.inspectionFee)
            : Number(settings.inspection.categoryOverrides?.[cleanProperty.categoryId]) > 0
              ? Number(settings.inspection.categoryOverrides[cleanProperty.categoryId])
              : settings.inspection.defaultFeeNgn

      return {
        ...cleanProperty,
        featuredOverride: override,
        featuredUntil: property.featuredUntil ?? null,
        inspectionFee,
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

    if (paginateInSql) {
      return {
        meta: paginatedMeta,
        data: rankedData,
      }
    }

    const frontPageItems = frontPage ? rankedData.filter((item) => item.isFrontPage) : []
    const effectiveList = frontPage && frontPageItems.length > 0 ? frontPageItems : rankedData

    const total = effectiveList.length
    const lastPage = Math.max(1, Math.ceil(total / safeLimit))
    const startIndex = (safePage - 1) * safeLimit
    const paginatedSlice = effectiveList.slice(startIndex, startIndex + safeLimit)

    return {
      meta: {
        total,
        perPage: safeLimit,
        currentPage: safePage,
        lastPage,
        firstPage: 1,
        firstPageUrl: '/?page=1',
        lastPageUrl: `/?page=${lastPage}`,
        nextPageUrl: safePage < lastPage ? `/?page=${safePage + 1}` : null,
        previousPageUrl: safePage > 1 ? `/?page=${safePage - 1}` : null,
      },
      data: paginatedSlice,
    }
  }
}
