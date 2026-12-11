import { defineConfig } from '@adonisjs/cors'

/**
 * Configuration options to tweak the CORS policy. The following
 * options are documented on the official documentation website.
 *
 * https://docs.adonisjs.com/guides/security/cors
 */
const normalizeOrigin = (url?: string) => url?.trim().replace(/\/+$/, '')

const corsConfig = defineConfig({
  enabled: true,
  origin: (requestOrigin) => {
    const envOrigins = (process.env.FRONT_END_URL || '')
      .split(',')
      .map((item) => normalizeOrigin(item))
      .filter(Boolean) as string[]

    const allowedOrigins = new Set([
      ...envOrigins,
      'https://propertyprosec.com',
      'https://www.propertyprosec.com',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
    ])

    return Boolean(requestOrigin && allowedOrigins.has(normalizeOrigin(requestOrigin)!))
  },
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'PATCH'],
  headers: true,
  exposeHeaders: [],
  credentials: true,
  maxAge: 90,
})

export default corsConfig
