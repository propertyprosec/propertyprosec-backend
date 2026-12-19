import vine from '@vinejs/vine'


export const createCountryValidator = vine.compile(
    vine.object({
      name: vine.string(),
      meta: vine.string(),
    })
  )
  export const updateCountryValidator = vine.compile(
    vine.object({
      name: vine.string().optional(),
      meta: vine.string().optional(),
    })
  )

export const updateStateValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(1).maxLength(120).optional(),
    countryId: vine.number().positive().optional(),
    stateCode: vine.string().trim().maxLength(20).nullable().optional(),
    latitude: vine.string().trim().maxLength(40).nullable().optional(),
    longitude: vine.string().trim().maxLength(40).nullable().optional(),
    meta: vine.string().trim().maxLength(500).nullable().optional(),
  })
)

export const createStateValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(1).maxLength(120),
    countryId: vine.number().positive().optional(),
    stateCode: vine.string().trim().maxLength(20).nullable().optional(),
    latitude: vine.string().trim().maxLength(40).nullable().optional(),
    longitude: vine.string().trim().maxLength(40).nullable().optional(),
    meta: vine.string().trim().maxLength(500).nullable().optional(),
  })
)

export const updateCityValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(1).maxLength(120).optional(),
    stateId: vine.number().positive().optional(),
    type: vine.string().trim().maxLength(60).nullable().optional(),
    code: vine.string().trim().maxLength(30).nullable().optional(),
    latitude: vine.string().trim().maxLength(40).nullable().optional(),
    longitude: vine.string().trim().maxLength(40).nullable().optional(),
    meta: vine.string().trim().maxLength(500).nullable().optional(),
  })
)

export const createCityValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(1).maxLength(120),
    stateId: vine.number().positive(),
    type: vine.string().trim().maxLength(60).nullable().optional(),
    code: vine.string().trim().maxLength(30).nullable().optional(),
    latitude: vine.string().trim().maxLength(40).nullable().optional(),
    longitude: vine.string().trim().maxLength(40).nullable().optional(),
    meta: vine.string().trim().maxLength(500).nullable().optional(),
  })
)


