import { getErrorObject } from '#helpers/error'
import Country from '#models/country'
import State from '#models/state'
import { createCountryValidator, updateCountryValidator } from '#validators/location'
import type { HttpContext } from '@adonisjs/core/http'
import cache from '@adonisjs/cache/services/main'

const LOCATION_CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'

export default class CountriesController {
  public async index({ request, response, logger }: HttpContext) {
    try {
      const includeStates = request.qs().includeStates === 'true'
      const cacheKey = includeStates ? 'countries:with-states' : 'countries'

      const countries = await cache.getOrSet({
        key: cacheKey,
        factory: async () => {
          const query = Country.query()
            .select(['id', 'name', 'iso', 'emoji'])
            .orderBy('name', 'asc')

          if (includeStates) {
            query.preload('states', (q) =>
              q.select(['id', 'name', 'countryId', 'stateCode']).orderBy('name', 'asc')
            )
          }

          const result = await query
          return result.map((r) => r.toJSON())
        },
        ttl: '24h',
      })

      logger.info('Countries fetched successfully')
      response.header('Cache-Control', LOCATION_CACHE_CONTROL)

      return response.ok({
        success: true,
        message: 'Countries fetched successfully',
        data: countries,
      })
    } catch (error) {
      logger.error({ error }, 'Error fetching countries from CountriesController.index')
      return response.internalServerError(getErrorObject(error))
    }
  }

  public async store({ auth, request, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const { name } = await request.validateUsing(createCountryValidator)

      const country = await Country.create({
        name,
      })

      // Invalidate cache
      await Promise.all([
        cache.delete({ key: 'countries' }),
        cache.delete({ key: 'countries:with-states' }),
      ])

      logger.info(`Country created successfully with ID: ${country.id}`)

      return response.created({
        success: true,
        message: 'Country created successfully',
        data: { id: country.id },
      })
    } catch (error) {
      logger.error({ error }, 'Error creating country from CountriesController.store')
      return response.badRequest(getErrorObject(error))
    }
  }

  public async show({ params, response, logger }: HttpContext) {
    try {
      const country = await cache.getOrSet({
        key: `country:${params.id}`,
        factory: async () => {
          const result = await Country.query()
            .where('id', params.id)
            .preload('states', (statesQuery) => {
              statesQuery
                .select(['id', 'name', 'countryId', 'stateCode'])
                .orderBy('name')
                .preload('cities', (citiesQuery) => {
                  citiesQuery.select(['id', 'name', 'stateId']).orderBy('name')
                })
            })
            .firstOrFail()

          return result.toJSON()
        },
        ttl: '24h',
      })

      response.header('Cache-Control', LOCATION_CACHE_CONTROL)

      return response.ok({
        success: true,
        message: 'Country fetched successfully',
        data: country,
      })
    } catch (error) {
      logger.error(
        { error },
        `Error fetching country with ID: ${params.id} from CountriesController.show`
      )
      return response.notFound(getErrorObject(error))
    }
  }

  public async states({ params, request, response, logger }: HttpContext) {
    try {
      const includeCities = request.qs().includeCities === 'true'
      const cacheKey = includeCities
        ? `country:${params.id}:states:with-cities`
        : `country:${params.id}:states`

      const states = await cache.getOrSet({
        key: cacheKey,
        factory: async () => {
          const query = State.query()
            .where('countryId', params.id)
            .select(['id', 'name', 'countryId', 'stateCode'])
            .orderBy('name', 'asc')

          if (includeCities) {
            query.preload('cities', (q) => q.select(['id', 'name', 'stateId']).orderBy('name', 'asc'))
          }

          const result = await query
          return result.map((r) => r.toJSON())
        },
        ttl: '24h',
      })

      response.header('Cache-Control', LOCATION_CACHE_CONTROL)

      return response.ok({
        success: true,
        message: 'States fetched successfully',
        data: states,
      })
    } catch (error) {
      logger.error({ error }, 'Error fetching country states')
      return response.badRequest(getErrorObject(error))
    }
  }

  public async update({ auth, params, request, response, logger }: HttpContext) {
    try {
      await auth.authenticate()

      const country = await Country.findByOrFail('id', params.id)
      const { name } = await request.validateUsing(updateCountryValidator)

      await country.merge({ name }).save()

      // Invalidate cache
      await Promise.all([
        cache.delete({ key: 'countries' }),
        cache.delete({ key: 'countries:with-states' }),
      ])

      logger.info(`Country updated successfully with ID: ${params.id}`)

      return response.ok({
        success: true,
        message: 'Country updated successfully',
        data: { id: country.id },
      })
    } catch (error) {
      logger.error(
        { error },
        `Error updating country with ID: ${params.id} from CountriesController.update`
      )
      return response.badRequest(getErrorObject(error))
    }
  }

  public async destroy({ auth, params, response, logger }: HttpContext) {
    try {
      await auth.authenticate()
      const country = await Country.findByOrFail('id', params.id)

      await country.delete()

      // Invalidate cache
      await Promise.all([
        cache.delete({ key: 'countries' }),
        cache.delete({ key: 'countries:with-states' }),
      ])

      logger.info(`Country deleted successfully with ID: ${params.id}`)

      return response.ok({
        success: true,
        message: 'Country deleted successfully',
        data: { id: params.id },
      })
    } catch (error) {
      logger.error(
        { error },
        `Error deleting country with ID: ${params.id} from CountriesController.destroy`
      )
      return response.badRequest(getErrorObject(error))
    }
  }
}


