import vine from '@vinejs/vine'
import { IUserRoleEnum } from '../interfaces/user.js'

const NonAdminUserRoleEnum = [
  'landlord',
  'buyer',
  'affiliate',
  'developer',
  'lawyer',
  'other',
] as const

export const registerUserValidator = vine.compile(
  vine.object({
    fullName: vine.string().trim().minLength(3),
    email: vine
      .string()
      .trim()
      .email()
      .unique(async (db, value) => {
        const user = await db
          .from('users')
          .whereRaw('LOWER(email) = ?', [value.trim().toLowerCase()])
          .first()
        return !user
      }),
    phoneNumber: vine
      .string()
      .trim()
      .minLength(11)
      .unique(async (db, value) => {
        const user = await db.from('users').where('phone_number', value).first()
        return !user
      }),
    role: vine.enum(IUserRoleEnum),
    password: vine.string().minLength(6),
  })
)

export const loginUserValidator = vine.compile(
  vine.object({
    email: vine.string().trim().email(),
    password: vine.string().minLength(6),
  })
)

export const emailValidator = vine.compile(
  vine.object({
    email: vine.string().trim().email(),
  })
)

export const verifyOtpValidator = vine.compile(
  vine.object({
    email: vine.string().trim().email(),
    otp: vine.string().trim().minLength(4),
  })
)

export const resetPasswordValidator = vine.compile(
  vine.object({
    email: vine.string().trim().email(),
    password: vine.string().minLength(6),
    token: vine.string().trim().minLength(1),
  })
)

export const completeRegistrationValidator = vine.compile(
  vine.object({
    phoneNumber: vine
      .string()
      .trim()
      .minLength(11)
      .unique(async (db, value) => {
        const user = await db.from('users').where('phone_number', value).first()
        return !user
      }),
    role: vine.enum(NonAdminUserRoleEnum),
    email: vine.string().trim().email(),
  })
)
