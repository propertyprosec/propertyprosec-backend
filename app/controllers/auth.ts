import User from '#models/user'
import emailService from '#services/email'
import {
  completeRegistrationValidator,
  emailValidator,
  loginUserValidator,
  registerUserValidator,
  resetPasswordValidator,
  verifyOtpValidator,
} from '#validators/auth'
import type { HttpContext } from '@adonisjs/core/http'
import redis from '@adonisjs/redis/services/main'
import { REDIS_RESET_PASSWORD_PREFIX } from '#constants/auth'
import { errorResponse, getErrorObject, getErrorStatus } from '#helpers/error'
import env from '#start/env'
import AuthToken from '#services/token'
import { setSearchParams } from '#helpers/general'
import UserService from '#services/user'
import Otp from '#models/otp'
import { DateTime } from 'luxon'
import emitter from '@adonisjs/core/services/emitter'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'

const MAX_RESET_ATTEMPTS = 5
const RESET_WINDOW_MS = 15 * 60 * 1000
const resetAttemptMap = new Map<string, { count: number; expiresAt: number }>()

function recordFailedResetAttempt(userId: string): number {
  const now = Date.now()
  const existing = resetAttemptMap.get(userId)
  if (!existing || existing.expiresAt <= now) {
    resetAttemptMap.set(userId, { count: 1, expiresAt: now + RESET_WINDOW_MS })
    return 1
  }
  existing.count += 1
  return existing.count
}

function getFailedResetAttempts(userId: string): number {
  const existing = resetAttemptMap.get(userId)
  if (!existing || existing.expiresAt <= Date.now()) {
    resetAttemptMap.delete(userId)
    return 0
  }
  return existing.count
}

export default class AuthController {
  async register({ request, response, auth }: HttpContext) {
    let meta
    let createdUser: User | null = null

    try {
      const payload = await request.validateUsing(registerUserValidator)
      const normalizedEmail = payload.email.trim().toLowerCase()

      await auth.check()
      if (auth.user) {
        const isAdmin = auth.user?.role === 'admin'
        if (!isAdmin) {
          return response.badRequest(errorResponse('You are not authorized to perform this action'))
        }
        meta = {
          addedByAdmin: true,
          addedBy: auth.user?.id,
        }
      } else if (payload.role === 'admin') {
        return response.forbidden(errorResponse('Cannot self-register as an administrator'))
      }
      const userExists = await User.query().whereRaw('LOWER(email) = ?', [normalizedEmail]).first()

      if (userExists) {
        return response.badRequest(errorResponse('User already exists'))
      }

      createdUser = await User.create({
        ...payload,
        email: normalizedEmail,
        // Temporarily disabled email verification until email is set up
        // emailVerified: false,
        emailVerified: true,
        hasCompletedProfile: false,
        hasCompletedRegistration: true,
        phoneUpdatedAt: payload.phoneNumber ? DateTime.now() : null,
        meta: JSON.stringify(meta),
      })

      // Temporarily disabled email verification until email is set up
      // await UserService.verifyEmail(createdUser, 'verify_email')

      try {
        await emitter.emit('user:registered', {
          userId: createdUser.id,
          email: createdUser.email,
        })
      } catch (error) {
        logger.error(
          {
            err: error,
            userId: createdUser?.id,
          },
          'Failed handling user:registered event after sign up'
        )
      }

      return response.ok({
        success: true,
        // Temporarily disabled email verification until email is set up
        // message: 'Please verify your email',
        message: 'Account created successfully! Please sign in.',
        data: createdUser,
      })
    } catch (error) {
      if (createdUser) {
        await Otp.query().where('userId', createdUser.id).delete()
        await createdUser.delete()
      }

      if (error && typeof error === 'object' && 'code' in error && error.code === 'ETIMEDOUT') {
        return response.status(503).send(
          errorResponse('Unable to send verification email at the moment. Please try again shortly.')
        )
      }

      return response.badRequest(
        getErrorObject(error, {
          controller: 'AuthController.register',
        })
      )
    }
  }

  async login({ request, response }: HttpContext) {
    const payload = await request.validateUsing(loginUserValidator)
    const normalizedEmail = payload.email.trim().toLowerCase()
    const user = await User.verifyCredentials(normalizedEmail, payload.password)

    try {
      // Temporarily disabled email verification check until email is set up
      // const isEmailVerified = user.emailVerified
      // if (!isEmailVerified) {
      //   return response.badRequest(errorResponse('Please verify your email'))
      // }

      const token = await AuthToken.generateAuthToken(user)

      response.ok({
        success: true,
        token,
      })
    } catch (error) {
      console.log(error)
      response.badRequest(getErrorObject(error))
    }
  }

  async verifyOtp({ request, response }: HttpContext) {
    try {
      const { email, otp } = await request.validateUsing(verifyOtpValidator)
      const normalizedEmail = email.trim().toLowerCase()

      const user = await User.query().whereRaw('LOWER(email) = ?', [normalizedEmail]).firstOrFail()

      const storedOtp = await Otp.findByOrFail('userId', user.id)

      const isOtpValid =
        (!storedOtp.purpose || storedOtp.purpose === 'verify_email') &&
        storedOtp.code === otp.trim() &&
        storedOtp.expiresAt > DateTime.now()

      if (!isOtpValid) {
        return response.badRequest(errorResponse('Invalid or expired OTP'))
      }

      await UserService.emailIsVerified(user)

      response.ok({
        success: true,
        message: 'OTP verified successfully',
      })
    } catch (error) {
      return response.badRequest(
        getErrorObject(error, {
          controller: 'AuthController.verifyOtp',
        })
      )
    }
  }

  async resendOtp({ request, response }: HttpContext) {
    try {
      const { email } = await request.validateUsing(emailValidator)
      const normalizedEmail = email.trim().toLowerCase()

      const user = await User.query().whereRaw('LOWER(email) = ?', [normalizedEmail]).firstOrFail()

      await UserService.verifyEmail(user, 'verify_email')

      response.ok({
        success: true,
        message: 'OTP sent successfully',
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async forgotPassword({ request, response }: HttpContext) {
    try {
      const { email } = await request.validateUsing(emailValidator)
      const normalizedEmail = email.trim().toLowerCase()
      const user = await User.query().whereRaw('LOWER(email) = ?', [normalizedEmail]).first()

      if (!user) {
        return response.ok({
          success: true,
          message: 'If an account with that email exists, a reset password link has been sent.',
        })
      }

      resetAttemptMap.delete(user.id)
      const token = await AuthToken.generateToken(user, 'reset_password')

      if (!token) {
        return response.badRequest(errorResponse('Error occured generating token'))
      }

      const params = {
        token,
        email: normalizedEmail,
      }

      const searchParams = setSearchParams(params)

      const resetLink = `${env.get('FRONT_END_URL')}/auth/reset-password?${searchParams}`

      await emailService.sendResetPasswordMail(normalizedEmail, resetLink)

      response.ok({
        success: true,
        message: 'Reset password link sent to your email!',
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async resetPassword({ request, response }: HttpContext) {
    try {
      const { email, password, token } = await request.validateUsing(resetPasswordValidator)
      const normalizedEmail = email.trim().toLowerCase()

      const user = await User.query().whereRaw('LOWER(email) = ?', [normalizedEmail]).firstOrFail()

      if (getFailedResetAttempts(user.id) >= MAX_RESET_ATTEMPTS) {
        return response.tooManyRequests(
          errorResponse('Too many invalid reset attempts. Please request a new reset token.')
        )
      }

      const otp = await Otp.findBy('userId', user.id)
      if (!otp) {
        const attempts = recordFailedResetAttempt(user.id)
        if (attempts >= MAX_RESET_ATTEMPTS) {
          return response.tooManyRequests(
            errorResponse('Too many invalid reset attempts. Please request a new reset token.')
          )
        }
        return response.badRequest(errorResponse('Invalid or expired token'))
      }

      if ((otp.attempts || 0) >= MAX_RESET_ATTEMPTS) {
        return response.tooManyRequests(
          errorResponse('Too many invalid reset attempts. Please request a new reset token.')
        )
      }

      if (otp.purpose && otp.purpose !== 'reset_password') {
        otp.attempts = (otp.attempts || 0) + 1
        await otp.save()
        const totalAttempts = recordFailedResetAttempt(user.id)
        if (totalAttempts >= MAX_RESET_ATTEMPTS || otp.attempts >= MAX_RESET_ATTEMPTS) {
          return response.tooManyRequests(
            errorResponse('Too many invalid reset attempts. Please request a new reset token.')
          )
        }
        return response.badRequest(errorResponse('Invalid token purpose'))
      }

      const isTokenValid = otp.code === token.trim() && otp.expiresAt > DateTime.now()

      if (!isTokenValid) {
        otp.attempts = (otp.attempts || 0) + 1
        await otp.save()
        const totalAttempts = recordFailedResetAttempt(user.id)
        if (totalAttempts >= MAX_RESET_ATTEMPTS || otp.attempts >= MAX_RESET_ATTEMPTS) {
          return response.tooManyRequests(
            errorResponse('Too many invalid reset attempts. Please request a new reset token.')
          )
        }
        return response.badRequest(errorResponse('Invalid or expired token'))
      }

      user.password = password
      await user.save()
      await otp.delete()
      resetAttemptMap.delete(user.id)

      await db.from('auth_access_tokens').where('tokenable_id', user.id).delete()

      try {
        await redis.del(`${REDIS_RESET_PASSWORD_PREFIX}${user.id}`)
      } catch {}

      return response.ok({
        success: true,
        message: 'Your password has been reset successfully!',
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async completeRegistration({ auth, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      const authUser = auth.user!

      const { role, phoneNumber, email } = await request.validateUsing(
        completeRegistrationValidator
      )
      const normalizedEmail = email.trim().toLowerCase()

      const user = await User.query().whereRaw('LOWER(email) = ?', [normalizedEmail]).firstOrFail()

      if (authUser.id !== user.id && authUser.role !== 'admin') {
        return response.forbidden(
          errorResponse('You are not authorized to complete registration for this account')
        )
      }

      if (user.hasCompletedRegistration) {
        return response.badRequest(errorResponse('Registration has already been completed'))
      }

      user.role = role
      user.phoneNumber = phoneNumber
      user.phoneUpdatedAt = phoneNumber ? DateTime.now() : user.phoneUpdatedAt
      user.hasCompletedRegistration = true
      await user.save()

      await emitter.emit('user:registered', {
        userId: user.id,
        email: user.email,
      })

      const token = await AuthToken.generateAuthToken(user)

      return response.ok({
        success: true,
        message: 'Registration completed successfully',
        data: token,
        token,
      })
    } catch (error) {
      return response.status(getErrorStatus(error)).send(getErrorObject(error))
    }
  }

  async logout({ logger, response, auth }: HttpContext) {
    try {
      await auth.authenticate()

      const user = auth.user!

      await AuthToken.revokeAuthToken(user)

      logger.info('User logged out successfully, from AuthController.logout')

      response.ok({
        success: true,
        message: 'Logged out successfully',
      })
    } catch (error) {
      return response.badRequest(
        getErrorObject(error, {
          controller: 'AuthController.logout',
        })
      )
    }
  }
}
