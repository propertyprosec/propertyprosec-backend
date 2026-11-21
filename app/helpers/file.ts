import * as crypto from 'crypto'
import * as path from 'path'
import { parseJsonObject } from '#helpers/general'

export function sha256(text: string) {
  return crypto.createHash('sha256').update(text).digest('hex')
}

export function fileNameHash(filename: string, random = true) {
  const rand = random ? `${Date.now()}${Math.random()}` : ''
  const name = `${filename}-${rand}`
  return 'pro_sec_' + sha256(name) + path.extname(filename)
}

export function buildFileMetaWithCaption(
  metaData: Record<string, any>,
  captionsMap: Record<string, any>,
  extra?: Record<string, any>
): string {
  const rawCaption = captionsMap?.[metaData.clientName]
  const caption = typeof rawCaption === 'string' ? rawCaption.trim() : ''
  return JSON.stringify({
    ...metaData,
    ...(extra || {}),
    ...(caption ? { caption } : {}),
  })
}

export async function updateExistingFilesCaptions(
  files: Array<{ id: string; meta?: string | null; save: () => Promise<any> }>,
  existingCaptionsRaw?: string
): Promise<void> {
  if (!existingCaptionsRaw) return
  const captionsMap = parseJsonObject(existingCaptionsRaw)
  const keys = Object.keys(captionsMap)
  if (!keys.length) return

  for (const file of files) {
    if (typeof captionsMap[file.id] !== 'string') continue
    const nextCaption = captionsMap[file.id].trim()
    const currentMeta = parseJsonObject(file.meta)
    const prevCaption = typeof currentMeta.caption === 'string' ? currentMeta.caption.trim() : ''
    if (prevCaption === nextCaption) continue

    if (nextCaption) {
      currentMeta.caption = nextCaption
    } else {
      delete currentMeta.caption
    }
    file.meta = JSON.stringify(currentMeta)
    await file.save()
  }
}
