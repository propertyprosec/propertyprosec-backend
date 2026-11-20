import env from '#start/env'
import { AFFILIATE_COMMISSION_RATES } from '#constants/general'
import encryption from '@adonisjs/core/services/encryption'
import { stringify } from 'querystring'

export const setSearchParams = (params: Record<string, any>): string => {
  return new URLSearchParams(params).toString()
}

export const generateAuthUrl = (payload: any, key: string, url?: string) => {
  const urlPayload = {
    [key]: encryption.encrypt(payload, '20minutes'),
    email: payload.email,
  }
  const params = stringify(urlPayload)
  url = url || env.get('FRONTEND_AUTH_URL')
  return `${url}?${params}`
}

export const getAffiliateCommissionRate = (
  categoryId?: string | null,
  categoryName?: string | null
): number => {
  void categoryId
  void categoryName
  return AFFILIATE_COMMISSION_RATES.SALE
}

export const propertyCommission = (
  price: number,
  categoryId?: string | null,
  categoryName?: string | null
): number => {
  const rate = getAffiliateCommissionRate(categoryId, categoryName)
  return Number(price || 0) * rate
}

export const productCommission = (price: number): number =>
  Number(price || 0) * AFFILIATE_COMMISSION_RATES.PRODUCT

export const parseJsonObject = (raw?: string | null): Record<string, any> => {
  if (!raw || typeof raw !== 'string') return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export const mergeJsonMeta = (
  existingMetaRaw?: string | null,
  incomingMetaRaw?: string | null
): string | undefined => {
  if (incomingMetaRaw === undefined || incomingMetaRaw === null || incomingMetaRaw === '') {
    return existingMetaRaw ?? undefined
  }
  const existing = parseJsonObject(existingMetaRaw)
  const incoming = parseJsonObject(incomingMetaRaw)
  const merged: Record<string, any> = {
    ...existing,
    ...incoming,
  }
  if (existing.rejectedReason !== undefined) {
    merged.rejectedReason = existing.rejectedReason
  }
  return Object.keys(merged).length > 0 ? JSON.stringify(merged) : undefined
}

