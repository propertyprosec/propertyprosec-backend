import { getErrorObject, getErrorStatus } from '#helpers/error'
import { parseJsonObject } from '#helpers/general'
import City from '#models/city'
import Country from '#models/country'
import Product from '#models/product'
import Property from '#models/property'
import State from '#models/state'
import AdminAuditService from '#services/admin_audit'
import {
  createCityValidator,
  createStateValidator,
  updateCityValidator,
  updateStateValidator,
} from '#validators/location'
import cache from '@adonisjs/cache/services/main'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'

const DEFAULT_COUNTRY_ID = 161

export default class AdminLocationsController {
  static async invalidateLocationCaches(countryIds: Array<number | null | undefined> = []) {
    const uniqueCountryIds = Array.from(
      new Set([DEFAULT_COUNTRY_ID, ...countryIds.filter((id): id is number => Boolean(id))])
    )
    const keys = [
      'states',
      'countries',
      'countries:with-states',
      ...uniqueCountryIds.flatMap((id) => [
        `country:${id}`,
        `country:${id}:states`,
        `country:${id}:states:with-cities`,
      ]),
    ]
    await Promise.all(keys.map((key) => cache.delete({ key }).catch(() => null)))
  }

  async index({ auth, bouncer, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('isAdmin')

      const { countryId, search } = request.qs()

      const stateQuery = State.query()
        .preload('cities', (cq) => cq.orderBy('name', 'asc'))
        .orderBy('name', 'asc')

      if (countryId) {
        const parsedCountryId = Number(countryId)
        if (!Number.isNaN(parsedCountryId) && parsedCountryId > 0) {
          stateQuery.where('countryId', parsedCountryId)
        }
      }

      if (search && String(search).trim()) {
        const term = `%${String(search).trim()}%`
        stateQuery.where((builder) => {
          builder
            .whereILike('name', term)
            .orWhereILike('state_code', term)
            .orWhereHas('cities', (cq) => {
              cq.whereILike('name', term)
            })
        })
      }

      const [countries, states, statePropCounts, stateProdCounts, cityPropCounts, cityProdCounts] =
        await Promise.all([
          Country.query().orderBy('name', 'asc'),
          stateQuery.exec(),
          db
            .from('properties')
            .whereNotNull('state_id')
            .select('state_id')
            .count('* as total')
            .groupBy('state_id'),
          db
            .from('products')
            .whereNotNull('state_id')
            .select('state_id')
            .count('* as total')
            .groupBy('state_id'),
          db
            .from('properties')
            .whereNotNull('city_id')
            .select('city_id')
            .count('* as total')
            .groupBy('city_id'),
          db
            .from('products')
            .whereNotNull('city_id')
            .select('city_id')
            .count('* as total')
            .groupBy('city_id'),
        ])

      const statePropMap = new Map<number, number>(
        statePropCounts.map((r: any) => [Number(r.state_id), Number(r.total)])
      )
      const stateProdMap = new Map<number, number>(
        stateProdCounts.map((r: any) => [Number(r.state_id), Number(r.total)])
      )
      const cityPropMap = new Map<number, number>(
        cityPropCounts.map((r: any) => [Number(r.city_id), Number(r.total)])
      )
      const cityProdMap = new Map<number, number>(
        cityProdCounts.map((r: any) => [Number(r.city_id), Number(r.total)])
      )

      const dataStates = states.map((state) => {
        const raw = state.toJSON()
        const propertyCount = statePropMap.get(state.id) || 0
        const productCount = stateProdMap.get(state.id) || 0
        const cities = (raw.cities || []).map((city: any) => {
          const cProp = cityPropMap.get(Number(city.id)) || 0
          const cProd = cityProdMap.get(Number(city.id)) || 0
          const parsedMeta = parseJsonObject(city.meta)
          return {
            ...city,
            code: parsedMeta.code ?? null,
            propertyCount: cProp,
            productCount: cProd,
            totalListings: cProp + cProd,
          }
        })
        return {
          ...raw,
          propertyCount,
          productCount,
          totalListings: propertyCount + productCount,
          cityCount: cities.length,
          cities,
        }
      })

      return response.ok({
        success: true,
        message: 'Locations fetched successfully',
        data: {
          countries: countries.map((c) => c.toJSON()),
          states: dataStates,
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async storeState(ctx: HttpContext) {
    const { auth, bouncer, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'settings.manage')

      const payload = await request.validateUsing(createStateValidator)
      const countryId = payload.countryId ?? DEFAULT_COUNTRY_ID
      await Country.findOrFail(countryId)

      const existing = await State.query()
        .where('countryId', countryId)
        .whereILike('name', payload.name)
        .first()

      if (existing) {
        return response.badRequest({
          success: false,
          message: `State "${payload.name}" already exists for this country.`,
        })
      }

      const state = await State.create({
        name: payload.name,
        countryId,
        stateCode: payload.stateCode ?? null,
        latitude: payload.latitude ?? null,
        longitude: payload.longitude ?? null,
        meta: payload.meta ?? undefined,
      })

      await AdminLocationsController.invalidateLocationCaches([countryId])
      await AdminAuditService.record({
        ctx,
        action: 'location.state.created',
        entityType: 'state',
        entityId: String(state.id),
        summary: `Created state "${state.name}"`,
        afterState: state.toJSON(),
      })

      return response.created({
        success: true,
        message: 'State created successfully',
        data: {
          ...state.toJSON(),
          propertyCount: 0,
          productCount: 0,
          totalListings: 0,
          cityCount: 0,
          cities: [],
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async updateState(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'settings.manage')

      const state = await State.findOrFail(params.id)
      const beforeState = state.toJSON()
      const payload = await request.validateUsing(updateStateValidator)

      const targetCountryId = payload.countryId ?? state.countryId
      if (payload.countryId !== undefined) {
        await Country.findOrFail(targetCountryId)
      }

      const targetName = payload.name ?? state.name
      if (payload.name !== undefined || payload.countryId !== undefined) {
        const duplicate = await State.query()
          .where('countryId', targetCountryId)
          .whereILike('name', targetName)
          .whereNot('id', state.id)
          .first()
        if (duplicate) {
          return response.badRequest({
            success: false,
            message: `State "${targetName}" already exists for this country.`,
          })
        }
      }

      state.merge({
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.countryId !== undefined ? { countryId: payload.countryId } : {}),
        ...(payload.stateCode !== undefined ? { stateCode: payload.stateCode } : {}),
        ...(payload.latitude !== undefined ? { latitude: payload.latitude } : {}),
        ...(payload.longitude !== undefined ? { longitude: payload.longitude } : {}),
        ...(payload.meta !== undefined ? { meta: payload.meta ?? undefined } : {}),
      })
      await state.save()

      if (payload.stateCode !== undefined || payload.countryId !== undefined) {
        await City.query().where('stateId', state.id).update({
          stateCode: state.stateCode,
          countryId: state.countryId,
        })
      }

      await AdminLocationsController.invalidateLocationCaches([
        beforeState.countryId,
        state.countryId,
      ])
      await AdminAuditService.record({
        ctx,
        action: 'location.state.updated',
        entityType: 'state',
        entityId: String(state.id),
        summary: `Updated state "${state.name}"`,
        beforeState,
        afterState: state.toJSON(),
      })

      return response.ok({
        success: true,
        message: 'State updated successfully',
        data: state.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async destroyState(ctx: HttpContext) {
    const { auth, bouncer, params, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'settings.manage')

      const state = await State.findOrFail(params.id)
      const beforeState = state.toJSON()

      const childCities = await City.query().where('stateId', state.id).select('id')
      const childCityIds = childCities.map((c) => c.id)

      const [propCountRow, prodCountRow, cityPropRow, cityProdRow] = await Promise.all([
        Property.query().where('stateId', state.id).count('* as total').first(),
        Product.query().where('stateId', state.id).count('* as total').first(),
        childCityIds.length > 0
          ? Property.query().whereIn('cityId', childCityIds).count('* as total').first()
          : Promise.resolve(null),
        childCityIds.length > 0
          ? Product.query().whereIn('cityId', childCityIds).count('* as total').first()
          : Promise.resolve(null),
      ])

      const totalRefs =
        Number(propCountRow?.$extras?.total || 0) +
        Number(prodCountRow?.$extras?.total || 0) +
        Number(cityPropRow?.$extras?.total || 0) +
        Number(cityProdRow?.$extras?.total || 0)

      if (totalRefs > 0) {
        return response.badRequest({
          success: false,
          message: `Cannot delete state "${state.name}" because ${totalRefs} listing(s) reference it or its cities.`,
        })
      }

      await City.query().where('stateId', state.id).delete()
      await state.delete()

      await AdminLocationsController.invalidateLocationCaches([beforeState.countryId])
      await AdminAuditService.record({
        ctx,
        action: 'location.state.deleted',
        entityType: 'state',
        entityId: String(params.id),
        summary: `Deleted state "${beforeState.name}"`,
        beforeState,
      })

      return response.ok({
        success: true,
        message: 'State deleted successfully',
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async storeCity(ctx: HttpContext) {
    const { auth, bouncer, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'settings.manage')

      const payload = await request.validateUsing(createCityValidator)
      const state = await State.findOrFail(payload.stateId)
      const country = await Country.find(state.countryId)

      const existing = await City.query()
        .where('stateId', state.id)
        .whereILike('name', payload.name)
        .first()

      if (existing) {
        return response.badRequest({
          success: false,
          message: `City "${payload.name}" already exists in ${state.name}.`,
        })
      }

      const cityMeta = payload.code
        ? JSON.stringify({ code: payload.code })
        : (payload.meta ?? undefined)

      const city = await City.create({
        name: payload.name,
        stateId: state.id,
        stateCode: state.stateCode ?? null,
        countryId: state.countryId,
        countryName: country?.name ?? '',
        countryCode: country?.iso ?? '',
        type: payload.type ?? null,
        latitude: payload.latitude ?? null,
        longitude: payload.longitude ?? null,
        meta: cityMeta,
      })

      await AdminLocationsController.invalidateLocationCaches([state.countryId])
      await AdminAuditService.record({
        ctx,
        action: 'location.city.created',
        entityType: 'city',
        entityId: String(city.id),
        summary: `Created city "${city.name}" in state "${state.name}"`,
        afterState: city.toJSON(),
      })

      return response.created({
        success: true,
        message: 'City created successfully',
        data: {
          ...city.toJSON(),
          code: payload.code ?? null,
          propertyCount: 0,
          productCount: 0,
          totalListings: 0,
        },
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async updateCity(ctx: HttpContext) {
    const { auth, bouncer, params, request, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'settings.manage')

      const city = await City.findOrFail(params.id)
      const beforeState = city.toJSON()
      const payload = await request.validateUsing(updateCityValidator)

      const targetStateId = payload.stateId ?? city.stateId
      const targetState = await State.findOrFail(targetStateId)
      const targetCountry = await Country.find(targetState.countryId)

      const targetName = payload.name ?? city.name
      if (payload.name !== undefined || payload.stateId !== undefined) {
        const duplicate = await City.query()
          .where('stateId', targetState.id)
          .whereILike('name', targetName)
          .whereNot('id', city.id)
          .first()
        if (duplicate) {
          return response.badRequest({
            success: false,
            message: `City "${targetName}" already exists in ${targetState.name}.`,
          })
        }
      }

      const existingMeta = parseJsonObject(city.meta)
      if (payload.code !== undefined) {
        if (payload.code === null || payload.code === '') {
          delete existingMeta.code
        } else {
          existingMeta.code = payload.code
        }
      }

      city.merge({
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.stateId !== undefined
          ? {
              stateId: targetState.id,
              stateCode: targetState.stateCode ?? null,
              countryId: targetState.countryId,
              countryName: targetCountry?.name ?? '',
              countryCode: targetCountry?.iso ?? '',
            }
          : {}),
        ...(payload.type !== undefined ? { type: payload.type } : {}),
        ...(payload.latitude !== undefined ? { latitude: payload.latitude } : {}),
        ...(payload.longitude !== undefined ? { longitude: payload.longitude } : {}),
        ...(payload.code !== undefined
          ? {
              meta: Object.keys(existingMeta).length > 0 ? JSON.stringify(existingMeta) : undefined,
            }
          : payload.meta !== undefined
            ? { meta: payload.meta ?? undefined }
            : {}),
      })
      await city.save()

      await AdminLocationsController.invalidateLocationCaches([
        beforeState.countryId,
        targetState.countryId,
      ])
      await AdminAuditService.record({
        ctx,
        action: 'location.city.updated',
        entityType: 'city',
        entityId: String(city.id),
        summary: `Updated city "${city.name}"`,
        beforeState,
        afterState: city.toJSON(),
      })

      return response.ok({
        success: true,
        message: 'City updated successfully',
        data: city.toJSON(),
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }

  async destroyCity(ctx: HttpContext) {
    const { auth, bouncer, params, response } = ctx
    try {
      await auth.authenticate()
      await bouncer.with('UserPolicy').authorize('canAdmin', 'settings.manage')

      const city = await City.findOrFail(params.id)
      const beforeState = city.toJSON()

      const [propCountRow, prodCountRow] = await Promise.all([
        Property.query().where('cityId', city.id).count('* as total').first(),
        Product.query().where('cityId', city.id).count('* as total').first(),
      ])

      const totalRefs =
        Number(propCountRow?.$extras?.total || 0) + Number(prodCountRow?.$extras?.total || 0)

      if (totalRefs > 0) {
        return response.badRequest({
          success: false,
          message: `Cannot delete city "${city.name}" because ${totalRefs} listing(s) reference it.`,
        })
      }

      await city.delete()

      await AdminLocationsController.invalidateLocationCaches([beforeState.countryId])
      await AdminAuditService.record({
        ctx,
        action: 'location.city.deleted',
        entityType: 'city',
        entityId: String(params.id),
        summary: `Deleted city "${beforeState.name}"`,
        beforeState,
      })

      return response.ok({
        success: true,
        message: 'City deleted successfully',
      })
    } catch (error) {
      return response.status(getErrorStatus(error, 400)).send(getErrorObject(error))
    }
  }
}
