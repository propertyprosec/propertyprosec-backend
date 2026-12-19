import { ACCEPTED_IMAGE_TYPES } from '#constants/general'
import vine from '@vinejs/vine'

export const updateProfileValidator = vine.compile(
  vine.object({
    phoneNumber: vine
      .string()
      .minLength(11)
      .unique(async (db, value, field) => {
        if (field.meta?.currentPhone && value.trim() === field.meta.currentPhone) {
          return true
        }
        const query = db.from('users').where('phone_number', value)
        if (field.meta?.userId) {
          query.whereNot('id', field.meta.userId)
        }
        const user = await query.first()
        return !user
      })
      .optional(),
    password: vine.string().minLength(6).nullable().optional(),
    oldPassword: vine.string().minLength(6).nullable().optional().requiredIfExists('password'),
    fullName: vine.string().trim().minLength(3).optional(),

    businessName: vine.string().nullable().optional(),
    businessRegNo: vine.string().nullable().optional(),
    businessAddress: vine.string().nullable().optional(),

    nationality: vine.string().nullable().optional(),
    stateOfResidence: vine.string().nullable().optional(),
    cityOfResidence: vine.string().nullable().optional(),
    homeAddress: vine.string().nullable().optional(),
    stateOfOrigin: vine.string().nullable().optional(),
    nin: vine.string().nullable().optional(),
    bvn: vine.string().nullable().optional(),
    nextOfKin: vine.string().nullable().optional(),
    nextOfKinName: vine.string().nullable().optional(),
    religion: vine.string().nullable().optional(),

    monthlySalary: vine.number().nullable().optional(),
    bankName: vine.string().nullable().optional(),
    bankAccountNumber: vine
      .string()
      .trim()
      .nullable()
      .optional()
      .use(
        vine.createRule(async (value, _opts, field) => {
          if (!value || typeof value !== 'string') return
          if (
            field.meta?.currentBankAccountNumber &&
            value.trim() === field.meta.currentBankAccountNumber
          ) {
            return
          }
          const { default: db } = await import('@adonisjs/lucid/services/db')
          const q = db.from('users').where('bank_account_number', value)
          if (field.meta?.userId) q.whereNot('id', field.meta.userId)
          if (await q.first()) {
            field.report(
              'This bank account number is already linked to another account.',
              'unique',
              field
            )
          }
        })()
      ),
    changeOtp: vine.string().trim().nullable().optional(),
    bankAccountName: vine.string().nullable().optional(),
    meta: vine.string().nullable().optional(),

    // files
    approvalAgreement: vine
      .array(
        vine.file({
          size: '10mb',
          extnames: [...ACCEPTED_IMAGE_TYPES, 'pdf'],
        })
      )
      .optional(),
    identificationCard: vine
      .array(
        vine.file({
          size: '10mb',
          extnames: [...ACCEPTED_IMAGE_TYPES, 'pdf'],
        })
      )
      .optional(),
    powerOfAttorney: vine
      .array(
        vine.file({
          size: '10mb',
          extnames: [...ACCEPTED_IMAGE_TYPES, 'pdf'],
        })
      )
      .optional(),
    profileImage: vine
      .array(
        vine.file({
          size: '10mb',
          extnames: ACCEPTED_IMAGE_TYPES,
        })
      )
      .optional(),
    idCard: vine
      .array(
        vine.file({
          size: '10mb',
          extnames: [...ACCEPTED_IMAGE_TYPES, 'pdf'],
        })
      )
      .optional(),
    passport: vine
      .array(
        vine.file({
          size: '10mb',
          extnames: [...ACCEPTED_IMAGE_TYPES, 'pdf'],
        })
      )
      .optional(),
  })
)
