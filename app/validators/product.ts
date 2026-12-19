import vine from '@vinejs/vine'
import {
  PRODUCT_AVAILABILITY_ENUMS,
  PRODUCT_CONDITION_ENUMS,
  PRODUCT_STATUS_ENUMS,
} from '#interfaces/product'
import { ACCEPTED_IMAGE_TYPES, ACCEPTED_VIDEO_TYPES } from '#constants/general'

export const createProductValidator = vine.compile(
  vine.object({
    // Basic Product Information
    title: vine.string().minLength(3).maxLength(150),
    description: vine.string().minLength(10),
    price: vine.number().positive(),
    currency: vine.string().maxLength(10).optional(),
    condition: vine.enum(PRODUCT_CONDITION_ENUMS),

    // Optional Product Details
    brand: vine.string().maxLength(100).nullable().optional(),
    model: vine.string().maxLength(100).nullable().optional(),
    specifications: vine.string().nullable().optional(),
    meta: vine.string().optional(),
    fileCaptions: vine.string().optional(),
    existingFileCaptions: vine.string().optional(),
    allowDuplicateTitle: vine.boolean().optional(),

    // Inventory
    negotiable: vine.boolean().optional(),
    quantity: vine.number().min(1).optional(),

    // Location Information
    stateId: vine.string().exists(async (db, value) => {
      const exists = await db.from('states').where('id', value).first()
      return !!exists
    }),
    cityId: vine.string().exists(async (db, value) => {
      const exists = await db.from('cities').where('id', value).first()
      return !!exists
    }),
    address: vine.string().maxLength(255).optional(),

    // Category References
    categoryId: vine.string().exists(async (db, value) => {
      const exists = await db.from('categories').where('id', value).first()
      return !!exists
    }),
    subcategoryId: vine
      .string()
      .exists(async (db, value) => {
        if (!value) return true
        const exists = await db.from('subcategories').where('id', value).first()
        return !!exists
      })
      .optional(),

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

export const updateProductValidator = vine.compile(
  vine.object({
    // Basic Product Information
    title: vine.string().minLength(3).maxLength(150).optional(),
    description: vine.string().minLength(10).optional(),
    price: vine.number().positive().optional(),
    currency: vine.string().maxLength(10).optional(),
    condition: vine.enum(PRODUCT_CONDITION_ENUMS).optional(),
    status: vine.enum(PRODUCT_STATUS_ENUMS).optional(),
    availability: vine.enum(PRODUCT_AVAILABILITY_ENUMS).optional(),

    // Optional Product Details
    brand: vine.string().maxLength(100).nullable().optional(),
    model: vine.string().maxLength(100).nullable().optional(),
    specifications: vine.string().nullable().optional(),
    meta: vine.string().optional(),
    fileCaptions: vine.string().optional(),
    existingFileCaptions: vine.string().optional(),

    // Inventory
    negotiable: vine.boolean().optional(),
    quantity: vine.number().min(0).optional(),

    // Location Information
    stateId: vine
      .string()
      .exists(async (db, value) => {
        const exists = await db.from('states').where('id', value).first()
        return !!exists
      })
      .optional(),
    cityId: vine
      .string()
      .exists(async (db, value) => {
        const exists = await db.from('cities').where('id', value).first()
        return !!exists
      })
      .optional(),
    address: vine.string().maxLength(255).optional(),

    // Category References
    categoryId: vine
      .string()
      .exists(async (db, value) => {
        const exists = await db.from('categories').where('id', value).first()
        return !!exists
      })
      .optional(),
    subcategoryId: vine
      .string()
      .exists(async (db, value) => {
        if (!value) return true
        const exists = await db.from('subcategories').where('id', value).first()
        return !!exists
      })
      .optional(),

    // Files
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
)
