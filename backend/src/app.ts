import { createHash, randomUUID } from 'node:crypto'
import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from 'fastify'
import type { Fetch } from './adapters/http'
import { createXaiLlm } from './adapters/llm'
import { createTwilio } from './adapters/sms'
import { createDeepgramStt, createWhisperStt, createXaiStt, type SttAdapter } from './adapters/stt'
import { createOpenMeteo } from './adapters/weather'
import { createSessions } from './auth/sessions'
import { createTokens } from './auth/tokens'
import type { BriefingDeps } from './briefings'
import type { Config } from './config'
import type { Db } from './db/types'
import type { MemoryStorage } from './evidence/memory'
import { createClamav, noScanner, type AntivirusScanner } from './evidence/scanner'
import { createEvidence } from './evidence/service'
import type { Storage } from './evidence/storage'
import { stripper } from './evidence/strip'
import { createGateway } from './harnesses/gateway'
import { ApiError } from './http/errors'
import { buildOpenApi } from './http/openapi'
import { createRouter } from './http/route'
import { aiRoutes } from './routes/ai'
import { authRoutes } from './routes/auth'
import { evidenceRoutes } from './routes/evidence'
import { opsRoutes } from './routes/ops'
import { shiftRoutes } from './routes/shifts'
import { workspaceRoutes } from './routes/workspace'
import { createMeter } from './usage/meter'

export interface AppDeps {
  config: Config
  db: Db
  storage: Storage
  /** Set when storage is in-process, which adds the two routes its signed URLs point at. */
  devStorage?: MemoryStorage
  scanner?: AntivirusScanner
  fetch?: Fetch
  /** Where log lines go. Tests read them to prove nothing private is written. */
  logStream?: { write(line: string): void }
  wait?: (ms: number) => Promise<void>
}

export interface App {
  server: FastifyInstance
  briefings: BriefingDeps
  /** After this, /readyz answers 503 so the load balancer stops sending traffic. */
  drain(): void
}

/** Bodies, headers, and query strings are never logged, so this list is a second line of defense for anything logged by hand. */
const REDACT = ['authorization', 'cookie', 'password', 'accessToken', 'refreshToken', 'transcript', 'rawTranscript', 'body', 'phone', 'email', 'latitude', 'longitude', 'url'].flatMap((key) => [key, `*.${key}`, `*.*.${key}`])

/** Database and provider errors can quote row values, so only the parts that cannot are logged. */
function describeError(error: unknown) {
  const row = error as { name?: string; code?: string; constraint?: string; table?: string; stack?: string }
  return { name: row?.name, code: row?.code, constraint: row?.constraint, table: row?.table, at: row?.stack?.split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 6).map((line) => line.trim()) }
}

const DATABASE_REFUSALS: Record<string, ApiError> = {
  location_needs_open_shift: new ApiError(422, 'not_clocked_in', 'Location is only accepted while you are clocked in. Send it again without a location.'),
  location_policy: new ApiError(403, 'location_policy', 'Location is not recorded for this shift.'),
}

function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error
  const raw = error as { code?: string; statusCode?: number; constraint?: string }
  if (raw.constraint && Object.hasOwn(DATABASE_REFUSALS, raw.constraint)) return DATABASE_REFUSALS[raw.constraint]
  switch (raw.statusCode) {
    case 400: return new ApiError(400, 'invalid_request', 'The request could not be read.')
    case 413: return new ApiError(413, 'too_large', 'The request is too large.')
    case 415: return new ApiError(415, 'unsupported_media_type', 'Send JSON.')
    case 429: return new ApiError(429, 'rate_limited', 'Too many requests. Slow down and try again.')
    default: return null
  }
}

function trustProxy(value: string): FastifyServerOptions['trustProxy'] {
  if (!value) return false
  if (/^\d+$/.test(value)) return (_address, hop) => hop < Number(value)
  return value.split(',').map((item) => item.trim())
}

export async function buildApp(deps: AppDeps): Promise<App> {
  const { config, db, storage } = deps
  const fetcher: Fetch = deps.fetch ?? ((url, init) => fetch(url, init))
  let draining = false

  const server = Fastify({
    logger: { level: config.LOG_LEVEL, redact: { paths: REDACT, censor: '[redacted]' }, base: { service: 'heavyops-api' }, ...(deps.logStream ? { stream: deps.logStream } : {}) },
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: trustProxy(config.TRUST_PROXY),
    bodyLimit: 1_000_000,
    requestTimeout: 120_000,
    keepAliveTimeout: 65_000,
    routerOptions: { maxParamLength: 2000 },
    genReqId: (request) => {
      const given = request.headers['x-request-id']
      return typeof given === 'string' && /^[\w-]{8,64}$/.test(given) ? given : randomUUID()
    },
  })
  server.removeContentTypeParser('text/plain')

  await server.register(helmet, {
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } },
    referrerPolicy: { policy: 'no-referrer' },
    hsts: { maxAge: 31_536_000, includeSubDomains: true },
  })
  await server.register(cors, {
    origin: config.CORS_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'PUT'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Request-Id', ...(deps.devStorage ? ['x-amz-checksum-sha256', 'If-None-Match'] : [])],
    exposedHeaders: ['X-Request-Id', 'Idempotency-Replayed', 'Retry-After'],
    maxAge: 600,
  })
  await server.register(cookie)
  await server.register(multipart)
  await server.register(rateLimit, { max: config.RATE_LIMIT_IP_PER_MIN, timeWindow: 60_000, allowList: (request) => request.url === '/healthz' || request.url === '/readyz' })

  server.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id)
    if (request.url.startsWith('/v1')) reply.header('cache-control', 'no-store')
  })
  server.addHook('onResponse', async (request, reply) => {
    // The route pattern, not the URL. A query string or a signed token never reaches the log.
    request.log.info({ method: request.method, route: request.routeOptions.url ?? 'unmatched', status: reply.statusCode, ms: Math.round(reply.elapsedTime), tenant: request.claims?.tid, user: request.claims?.sub }, 'request')
  })
  server.setNotFoundHandler((request, reply) => reply.code(404).send({ error: { code: 'not_found', message: 'Not found.', requestId: request.id } }))
  server.setErrorHandler((error, request, reply) => {
    const known = toApiError(error)
    if (!known) request.log.error({ failure: describeError(error) }, 'unexpected error')
    const { status, code, message, headers } = known ?? new ApiError(500, 'internal', 'Something went wrong on our side. Try again.')
    return reply.code(status).headers(headers).send({ error: { code, message, requestId: request.id } })
  })

  const caps = { dailyUsd: config.DEFAULT_DAILY_CAP_USD, monthlyUsd: config.DEFAULT_MONTHLY_CAP_USD }
  const tokens = createTokens(config)
  const meter = createMeter(db, caps)
  const weather = createOpenMeteo({ fetch: fetcher, baseUrl: config.WEATHER_BASE_URL, apiKey: config.WEATHER_API_KEY })
  const gateway = createGateway({
    meter,
    llm: config.XAI_API_KEY ? createXaiLlm({ fetch: fetcher, baseUrl: config.XAI_BASE_URL, apiKey: config.XAI_API_KEY, models: { fast: config.XAI_MODEL_FAST, reasoning: config.XAI_MODEL_REASONING } }) : null,
    stt: createStt(config, fetcher),
    sttUsdPerHour: config.STT_USD_PER_AUDIO_HOUR,
    onFailure: (event) => server.log.warn({ provider: event.provider, model: event.model, reason: event.message }, 'provider call failed'),
    wait: deps.wait,
  })
  const sms = config.TWILIO_ACCOUNT_SID && config.TWILIO_AUTH_TOKEN && config.TWILIO_FROM ? createTwilio({ fetch: fetcher, accountSid: config.TWILIO_ACCOUNT_SID, authToken: config.TWILIO_AUTH_TOKEN, from: config.TWILIO_FROM }) : null
  const evidence = createEvidence({
    db, storage, meter, stripper,
    scanner: deps.scanner ?? (config.AV_SCANNER === 'clamav' ? createClamav(config.CLAMAV_HOST, config.CLAMAV_PORT) : noScanner),
    uploadTtlSeconds: config.UPLOAD_URL_TTL_SECONDS, downloadTtlSeconds: config.DOWNLOAD_URL_TTL_SECONDS, allowCad: config.ALLOW_CAD_UPLOADS,
    onScanError: (evidenceId) => server.log.error({ evidenceId }, 'virus scanner gave no answer'),
  })
  const briefings: BriefingDeps = { db, gateway, weather, caps }

  const router = createRouter({
    app: server, db, tokens, checkReplies: config.NODE_ENV !== 'production',
    limits: {
      tenant: server.createRateLimit({ max: config.RATE_LIMIT_TENANT_PER_MIN, timeWindow: 60_000, keyGenerator: (request) => `tenant:${request.claims?.tid}`, allowList: [] }),
      costly: server.createRateLimit({ max: config.RATE_LIMIT_AI_PER_MIN, timeWindow: 60_000, keyGenerator: (request) => `costly:${request.claims?.tid}:${request.claims?.sub}`, allowList: [] }),
    },
  })
  authRoutes(router, { sessions: createSessions({ db, tokens, refreshTtlDays: config.REFRESH_TTL_DAYS }), config })
  workspaceRoutes(router, { db })
  evidenceRoutes(router, { db, evidence })
  shiftRoutes(router, { db })
  aiRoutes(router, briefings)
  opsRoutes(router, { db, meter, sms, weather, caps })

  server.get('/healthz', async () => ({ status: 'ok' }))
  server.get('/readyz', async (_request, reply) => {
    const ready = !draining && (await db.ping().then(() => true, () => false))
    return reply.code(ready ? 200 : 503).send({ status: ready ? 'ready' : 'unavailable' })
  })
  const openapi = buildOpenApi(router.documented)
  server.get('/openapi.json', async () => openapi)
  if (deps.devStorage) devStorageRoutes(server, deps.devStorage)

  return {
    server,
    briefings,
    drain() {
      draining = true
    },
  }
}

function createStt(config: Config, fetcher: Fetch): SttAdapter | null {
  if (config.STT_PROVIDER === 'xai' && config.XAI_API_KEY) return createXaiStt({ fetch: fetcher, baseUrl: config.XAI_BASE_URL, apiKey: config.XAI_API_KEY, model: config.STT_MODEL })
  if (config.STT_PROVIDER === 'whisper' && config.WHISPER_BASE_URL) return createWhisperStt({ fetch: fetcher, baseUrl: config.WHISPER_BASE_URL, apiKey: config.WHISPER_API_KEY, model: config.STT_MODEL })
  if (config.STT_PROVIDER === 'deepgram' && config.DEEPGRAM_API_KEY) return createDeepgramStt({ fetch: fetcher, apiKey: config.DEEPGRAM_API_KEY, model: config.STT_MODEL })
  return null
}

/** Stands in for S3 in development. The body arrives as raw bytes and the token in the path carries its own signature. */
function devStorageRoutes(server: FastifyInstance, storage: MemoryStorage): void {
  server.register(async (scope) => {
    scope.removeAllContentTypeParsers()
    scope.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: 260_000_000 }, (_request, body, done) => done(null, body))
    scope.put<{ Params: { token: string } }>('/dev-storage/:token', { bodyLimit: 260_000_000 }, async (request, reply) => {
      const body = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0)
      const headers = { 'content-type': request.headers['content-type'], 'x-amz-checksum-sha256': request.headers['x-amz-checksum-sha256'] as string | undefined }
      return reply.code(storage.acceptPut(request.params.token, headers, body, createHash('sha256').update(body).digest('base64'))).send()
    })
    scope.get<{ Params: { token: string } }>('/dev-storage/:token', async (request, reply) => {
      const file = storage.acceptGet(request.params.token)
      if (!file) return reply.code(403).send()
      return reply.header('cross-origin-resource-policy', 'cross-origin').header('content-disposition', file.disposition).type(file.mime).send(file.body)
    })
  })
}
