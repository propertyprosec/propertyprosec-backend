import { ACCEPTED_IMAGE_TYPES } from '#constants/general'
import vine from '@vinejs/vine'
import { CURRENCIES_ENUM } from '#interfaces/payment'
import { ACCEPTED_VIDEO_TYPES } from '../constants/general.js'

export const createPropertyValidator = vine.compile(
  vine.object({
    title: vine.string().minLength(3),
    description: vine.string().minLength(10),
    type: vine.string().trim().minLength(2).maxLength(80),
    price: vine.number().positive().min(1),
    currency: vine.enum(CURRENCIES_ENUM),
    address: vine.string(),
    bedrooms: vine.number().min(0).optional(),
    bathrooms: vine.number().min(0).optional(),
    toilets: vine.number().min(0).optional(),
    street: vine.string(),
    append: vine.string().maxLength(50).optional(),
    meta: vine.string().optional(),
    fileCaptions: vine.string().optional(),
    existingFileCaptions: vine.string().optional(),
    allowDuplicateTitle: vine.boolean().optional(),

    stateId: vine.string().exists(async (db, value) => {
      const state = await db.from('states').where('id', value).first()
      return !!state
    }),
    cityId: vine.string().exists(async (db, value) => {
      const city = await db.from('cities').where('id', value).first()
      return !!city
    }),
    categoryId: vine.string().exists(async (db, value) => {
      const category = await db.from('categories').where('id', value).first()
      return !!category
    }),
    files: vine
      .array(
        vine.file({
          size: '20mb',
          extnames: [...ACCEPTED_IMAGE_TYPES, ...ACCEPTED_VIDEO_TYPES],
        })
      )
      .minLength(2),
  })
)

export const updatePropertyValidator = vine.compile(
  vine
    .object({
      title: vine.string().minLength(3),
      description: vine.string().minLength(10),
      type: vine.string().trim().minLength(2).maxLength(80),
      price: vine.number(),
      currency: vine.enum(CURRENCIES_ENUM),
      address: vine.string(),
      bedrooms: vine.number().min(0).optional(),
      bathrooms: vine.number().min(0).optional(),
      toilets: vine.number().min(0).optional(),
      street: vine.string(),
      append: vine.string().maxLength(50).optional(),
      meta: vine.string().optional(),
      fileCaptions: vine.string().optional(),
      existingFileCaptions: vine.string().optional(),

      stateId: vine.string().exists(async (db, value) => {
        const state = await db.from('states').where('id', value).first()
        return !!state
      }),
      cityId: vine.string().exists(async (db, value) => {
        const city = await db.from('cities').where('id', value).first()
        return !!city
      }),
      categoryId: vine.string().exists(async (db, value) => {
        const category = await db.from('categories').where('id', value).first()
        return !!category
      }),
      files: vine
        .array(
          vine.file({
            size: '20mb',
            extnames: [...ACCEPTED_IMAGE_TYPES, ...ACCEPTED_VIDEO_TYPES],
          })
        )
        .optional(),
      removedImages: vine.array(vine.string()).optional(),
    })
    .optional()
)
