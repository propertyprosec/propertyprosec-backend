import env from '#start/env'
import PlatformSettingsService from '#services/platform_settings'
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
  url = url || (env.get('FRONTEND_AUTH_URL') as string | undefined) || env.get('FRONT_END_URL')
  return `${String(url).replace(/\/+$/, '')}?${params}`
}

export const getAffiliateCommissionRate = (
  categoryId?: string | null,
  categoryName?: string | null,
  categoryMeta?: string | Record<string, any> | null,
  itemType: 'property' | 'product' = 'property'
): number => {
  return PlatformSettingsService.resolveAffiliateRateSync({
    itemType,
    categoryId,
    categoryName,
    categoryMeta,
  })
}

export const propertyCommission = (
  price: number,
  categoryId?: string | null,
  categoryName?: string | null,
  categoryMeta?: string | Record<string, any> | null
): number => {
  const rate = getAffiliateCommissionRate(categoryId, categoryName, categoryMeta, 'property')
  return Number(price || 0) * rate
}

export const productCommission = (
  price: number,
  categoryId?: string | null,
  categoryMeta?: string | Record<string, any> | null
): number => {
  const rate = getAffiliateCommissionRate(categoryId, null, categoryMeta, 'product')
  return Number(price || 0) * rate
}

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
