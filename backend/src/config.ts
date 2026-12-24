import { z } from 'zod'
import pricing from './shared/config/pricing.json'

const flag = (fallback: boolean) => z.enum(['true', 'false']).default(fallback ? 'true' : 'false').transform((value) => value === 'true')
const int = (fallback: number, min: number, max: number) => z.coerce.number().int().min(min).max(max).default(fallback)
const url = (fallback: string) => z.url({ protocol: /^https?$/ }).default(fallback).transform((value) => value.replace(/\/+$/, ''))
const optional = z.string().trim().min(1).optional()

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  HOST: z.string().default('0.0.0.0'),
  PORT: int(8787, 0, 65535),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
  /** Comma-separated proxy addresses or CIDRs, or a hop count. Empty means the socket address is the client. */
  TRUST_PROXY: z.string().default(''),
  CORS_ORIGINS: z.string().default('').transform((value) => value.split(',').map((item) => item.trim()).filter(Boolean)),

  DATABASE_URL: z.string().min(1),
  DB_POOL_MAX: int(10, 1, 200),

  JWT_SECRET: z.string().min(1),
  /** The secret being rotated out. Still accepted for verification, never used to sign. */
  JWT_SECRET_PREVIOUS: optional,
  JWT_ISSUER: z.string().min(1).default('heavyops-api'),
  JWT_AUDIENCE: z.string().min(1).default('heavyops-app'),
  ACCESS_TTL_SECONDS: int(900, 60, 3600),
  REFRESH_TTL_DAYS: int(14, 1, 90),
  COOKIE_SECURE: flag(true),

  RATE_LIMIT_IP_PER_MIN: int(600, 1, 100_000),
  RATE_LIMIT_TENANT_PER_MIN: int(6000, 1, 1_000_000),
  RATE_LIMIT_AI_PER_MIN: int(30, 1, 10_000),

  STORAGE: z.enum(['s3', 'memory']).default('s3'),
  S3_BUCKET: optional,
  S3_REGION: z.string().default('us-west-2'),
  /** Only for MinIO, R2, and similar. Leave empty on AWS. This is the address the browser uses. */
  S3_ENDPOINT: z.url().optional(),
  /** Address the API itself uses, when it differs from the browser's (docker compose). */
  S3_INTERNAL_ENDPOINT: z.url().optional(),
  S3_FORCE_PATH_STYLE: flag(false),
  UPLOAD_URL_TTL_SECONDS: int(300, 30, 3600),
  DOWNLOAD_URL_TTL_SECONDS: int(120, 30, 3600),
  ALLOW_CAD_UPLOADS: flag(false),
  AV_SCANNER: z.enum(['clamav', 'none']).default('clamav'),
  CLAMAV_HOST: z.string().default('127.0.0.1'),
  CLAMAV_PORT: int(3310, 1, 65535),
  /** Production refuses AV_SCANNER=none unless somebody signs off on it here. */
  ACCEPT_UNSCANNED_UPLOADS: flag(false),

  XAI_API_KEY: optional,
  XAI_BASE_URL: url('https://api.x.ai/v1'),
  XAI_MODEL_FAST: z.string().default('grok-4.3'),
  XAI_MODEL_REASONING: z.string().default('grok-4.7'),

  STT_PROVIDER: z.enum(['xai', 'whisper', 'deepgram', 'none']).default('xai'),
  STT_MODEL: optional,
  STT_USD_PER_AUDIO_HOUR: z.coerce.number().min(0).max(100).default(pricing.stt.perAudioHour),
  WHISPER_BASE_URL: z.url({ protocol: /^https?$/ }).optional(),
  WHISPER_API_KEY: optional,
  DEEPGRAM_API_KEY: optional,

  TWILIO_ACCOUNT_SID: optional,
  TWILIO_AUTH_TOKEN: optional,
  TWILIO_FROM: optional,

  WEATHER_BASE_URL: url('https://api.open-meteo.com'),
  WEATHER_API_KEY: optional,

  DEFAULT_DAILY_CAP_USD: z.coerce.number().min(0).default(25),
  DEFAULT_MONTHLY_CAP_USD: z.coerce.number().min(0).default(400),
})

export type Config = z.output<typeof envSchema>

const WEAK = /change.?me|secret|password|example|default|heavyops|qwerty|letmein|12345|abcdef|dev[-_]|test[-_]/i

/** Rejects short, repetitive, and placeholder values. A random 32-byte key in hex or base64 passes. */
export function weakSecret(value: string): string | null {
  if (value.length < 32) return 'must be at least 32 characters'
  if (new Set(value).size < 10) return 'repeats too few characters'
  if (WEAK.test(value)) return 'looks like a placeholder'
  return null
}

export class ConfigError extends Error {}

export function loadConfig(env: Record<string, string | undefined>): Config {
  // An empty variable means unset. Compose files and secret managers often pass blanks.
  const given = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value !== ''))
  const parsed = envSchema.safeParse(given)
  if (!parsed.success) throw new ConfigError(`Invalid configuration:\n${parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`).join('\n')}`)
  const config = parsed.data
  const problems: string[] = []
  const need = (ok: unknown, message: string) => {
    if (!ok) problems.push(message)
  }

  const priced = new Set([pricing.llm.fast.model, pricing.llm.reasoning.model])
  for (const key of ['XAI_MODEL_FAST', 'XAI_MODEL_REASONING'] as const) need(priced.has(config[key]), `${key}: ${config[key]} has no price in pricing.json, so spend caps could not be enforced`)
  need(!config.CORS_ORIGINS.some((origin) => origin.includes('*')), 'CORS_ORIGINS: wildcards are not allowed')
  need(!config.CORS_ORIGINS.some((origin) => !/^https?:\/\/[^/]+$/.test(origin)), 'CORS_ORIGINS: use scheme and host only, with no path')
  need(config.STORAGE !== 's3' || config.S3_BUCKET, 'S3_BUCKET: required when STORAGE=s3')
  need(config.STT_PROVIDER !== 'whisper' || config.WHISPER_BASE_URL, 'WHISPER_BASE_URL: required when STT_PROVIDER=whisper')
  const twilio = [config.TWILIO_ACCOUNT_SID, config.TWILIO_AUTH_TOKEN, config.TWILIO_FROM].filter(Boolean).length
  need(twilio === 0 || twilio === 3, 'TWILIO_*: set all three values or none')

  if (config.NODE_ENV === 'production') {
    for (const key of ['JWT_SECRET', 'JWT_SECRET_PREVIOUS'] as const) {
      const value = config[key]
      const reason = value === undefined ? null : weakSecret(value)
      if (reason) problems.push(`${key}: ${reason}`)
    }
    let database: URL | undefined
    try {
      database = new URL(config.DATABASE_URL)
    } catch {
      problems.push('DATABASE_URL: is not a URL')
    }
    if (database) {
      const password = decodeURIComponent(database.password)
      need(password.length >= 16 && !WEAK.test(password), 'DATABASE_URL: the password is missing, short, or a placeholder')
      need(!['postgres', 'root', 'admin'].includes(database.username), 'DATABASE_URL: connect as the restricted heavyops_app role, not an administrator')
    }
    need(config.COOKIE_SECURE, 'COOKIE_SECURE: must be true')
    need(config.STORAGE === 's3', 'STORAGE: must be s3')
    need(config.CORS_ORIGINS.length > 0, 'CORS_ORIGINS: list the app origin')
    need(!config.CORS_ORIGINS.some((origin) => !origin.startsWith('https://')), 'CORS_ORIGINS: every origin must be https')
    need(config.AV_SCANNER !== 'none' || config.ACCEPT_UNSCANNED_UPLOADS, 'AV_SCANNER: use clamav, or set ACCEPT_UNSCANNED_UPLOADS=true to accept the risk')
  }
  // Values are never echoed, only names and reasons.
  if (problems.length) throw new ConfigError(`Refusing to start:\n${problems.map((line) => `  ${line}`).join('\n')}`)
  return config
}
