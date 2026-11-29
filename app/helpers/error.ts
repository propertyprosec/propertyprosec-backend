import logger from '@adonisjs/core/services/logger'

export const getErrorStatus = (error: any, defaultStatus: number = 400): number => {
  if (error?.code === 'E_UNAUTHORIZED_ACCESS' || error?.status === 401) {
    return 401
  }
  if (error?.code === 'E_AUTHORIZATION_FAILURE' || error?.status === 403) {
    return 403
  }
  if (error?.code === 'E_ROW_NOT_FOUND' || error?.status === 404) {
    return 404
  }
  return defaultStatus
}

export const getErrorObject = (
  error: any,
  options?: {
    controller: string
    message?: string
    consoleLog?: boolean
    [key: string]: any
  }
) => {
  const { message, consoleLog = false, ...others } = options || {}

  logger.error(error, (message || 'ERROR: Something went wrong') + ` from ${options?.controller}`)

  if (consoleLog) {
    console.log(error)
  }

  let userMessage = message || 'Something went wrong. Please try again.'
  let extractedValidationMsg = false

  const validationErrors = Array.isArray(error?.messages)
    ? error.messages
    : Array.isArray(error?.messages?.errors)
      ? error.messages.errors
      : null

  if (validationErrors && validationErrors.length > 0 && validationErrors[0]?.message) {
    userMessage = validationErrors[0].message
    extractedValidationMsg = true
  }

  if (error.code === '23505') {
    const constraint = error.constraint || ''
    const detail = error.detail || ''

    if (constraint.includes('phone_number') || detail.includes('phone_number')) {
      userMessage = 'This phone number is already registered. Please use a different one.'
    } else if (constraint.includes('email') || detail.includes('email')) {
      userMessage = 'This email address is already registered. Please use a different one.'
    } else {
      userMessage = 'This information is already in use. Please provide different details.'
    }
  }

  if (
    !extractedValidationMsg &&
    error.message &&
    typeof error.message === 'string' &&
    error.message !== 'ERROR: Something went wrong' &&
    error.message !== 'Validation failure'
  ) {
    if (!error.message.includes('SQLSTATE') && !error.message.includes('duplicate key')) {
      userMessage = error.message
    }
  }

  return {
    message: userMessage,
    success: false,
    ...(process.env.NODE_ENV === 'development' && {
      error: error.messages?.errors ?? error.body?.errors,
      errorInfo: error.message,
      errorData: error,
    }),
    requestFail: true,
    ...others,
  }
}

export const errorResponse = (message: string) => {
  return {
    success: false,
    message: message || 'An error occurred',
  }
}
