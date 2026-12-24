import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Claims, TokenService } from '../auth/tokens'
import type { Db } from '../db/types'
import type { Capability } from '../shared/typesOps'
import { loadScope, type Scope } from '../workspace/scope'
import { ApiError, forbidden, unauthorized } from './errors'
import { fingerprint, once } from './idempotency'

declare module 'fastify' {
  interface FastifyRequest {
    claims?: Claims
  }
}

type Infer<S> = S extends z.ZodType ? z.output<S> : undefined

export interface Context<B, Q, P> {
  request: FastifyRequest
  reply: FastifyReply
  body: Infer<B>
  query: Infer<Q>
  params: Infer<P>
}

interface Common<B, Q, P> {
  method: 'GET' | 'POST' | 'PUT'
  url: string
  tag: string
  summary: string
  body?: B
  query?: Q
  params?: P
  status?: number
  bodyLimit?: number
}

export interface PublicRoute<B, Q, P, R extends z.ZodType> extends Common<B, Q, P> {
  reply: R
  handler: (context: Context<B, Q, P>) => Promise<z.input<R>>
}

export interface PrivateRoute<B, Q, P, R extends z.ZodType> extends Common<B, Q, P> {
  reply: R
  /** The caller needs at least one. Finer rules live in the handler. */
  caps?: Capability[]
  /** Counts against the caller's smaller limit for calls that cost money or CPU. */
  costly?: boolean
  handler: (context: Context<B, Q, P> & { scope: Scope }) => Promise<z.input<R>>
}

/** For routes that read their own body, such as an audio upload. */
export interface RawRoute<R extends z.ZodType> extends Pick<Common<undefined, undefined, undefined>, 'method' | 'url' | 'tag' | 'summary' | 'bodyLimit'> {
  reply: R
  caps?: Capability[]
  requestBody: Record<string, unknown>
  /** Reads the body, then returns what identifies it and what to run. */
  prepare: (context: { request: FastifyRequest; scope: Scope }) => Promise<{ hash: string; run: () => Promise<z.input<R>> }>
}

export interface Documented {
  method: string
  url: string
  tag: string
  summary: string
  status: number
  secured: boolean
  body?: z.ZodType
  query?: z.ZodType
  params?: z.ZodType
  requestBody?: Record<string, unknown>
  reply: z.ZodType
}

type Limiter = (request: FastifyRequest) => Promise<{ isAllowed: boolean } & Partial<{ isExceeded: boolean; ttlInSeconds: number }>>

export interface RouterDeps {
  app: FastifyInstance
  db: Db
  tokens: TokenService
  limits: { tenant: Limiter; costly: Limiter }
  /** Checks our own replies against the published schema. On everywhere except production. */
  checkReplies: boolean
}

export function createRouter(deps: RouterDeps) {
  const { app, db, tokens } = deps
  const documented: Documented[] = []

  function parse<S>(schema: S | undefined, value: unknown, where: string): Infer<S> {
    if (!schema) return undefined as Infer<S>
    const parsed = (schema as unknown as z.ZodType).safeParse(value ?? {})
    if (parsed.success) return parsed.data as Infer<S>
    // Paths and reasons only. The value is not echoed back.
    const detail = parsed.error.issues.slice(0, 5).map((issue) => `${[where, ...issue.path].join('.')}: ${issue.message}`).join('; ')
    throw new ApiError(400, 'invalid_request', detail.slice(0, 1000))
  }

  function output<R extends z.ZodType>(schema: R, value: unknown): unknown {
    if (deps.checkReplies) {
      const checked = schema.safeParse(value)
      if (!checked.success) throw new Error(`Reply does not match its schema: ${checked.error.issues.slice(0, 3).map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`)
    }
    return value
  }

  async function authenticate(request: FastifyRequest, caps: Capability[] | undefined, costly: boolean): Promise<Scope> {
    const token = request.headers.authorization?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/)?.[1]
    const claims = token ? await tokens.verify(token) : null
    if (!claims) throw unauthorized()
    request.claims = claims
    for (const limit of costly ? [deps.limits.tenant, deps.limits.costly] : [deps.limits.tenant]) {
      const result = await limit(request)
      if (!result.isAllowed && result.isExceeded) throw new ApiError(429, 'rate_limited', 'Too many requests. Slow down and try again.', { 'retry-after': String(result.ttlInSeconds ?? 60) })
    }
    const scope = await db.tenant(claims.tid, (sql) => loadScope(sql, claims))
    if (caps?.length && !scope.any(...caps)) throw forbidden()
    return scope
  }

  const keyOf = (request: FastifyRequest) => {
    const key = request.headers['idempotency-key']
    return Array.isArray(key) ? key[0] : key
  }

  return {
    documented,

    open<B, Q, P, R extends z.ZodType>(spec: PublicRoute<B, Q, P, R>): void {
      documented.push({ ...spec, status: spec.status ?? 200, secured: false } as unknown as Documented)
      app.route({
        method: spec.method,
        url: spec.url,
        bodyLimit: spec.bodyLimit,
        handler: async (request, reply) => {
          const context = { request, reply, body: parse(spec.body, request.body, 'body'), query: parse(spec.query, request.query, 'query'), params: parse(spec.params, request.params, 'params') }
          const result = output(spec.reply, await spec.handler(context))
          return reply.code(spec.status ?? 200).send(result)
        },
      })
    },

    secure<B, Q, P, R extends z.ZodType>(spec: PrivateRoute<B, Q, P, R>): void {
      documented.push({ ...spec, status: spec.status ?? 200, secured: true } as unknown as Documented)
      app.route({
        method: spec.method,
        url: spec.url,
        bodyLimit: spec.bodyLimit,
        handler: async (request, reply) => {
          const scope = await authenticate(request, spec.caps, spec.costly ?? false)
          const context = { request, reply, scope, body: parse(spec.body, request.body, 'body'), query: parse(spec.query, request.query, 'query'), params: parse(spec.params, request.params, 'params') }
          const run = async () => ({ status: spec.status ?? 200, body: output(spec.reply, await spec.handler(context)) })
          const done = await once(db, scope, spec.method === 'GET' ? undefined : keyOf(request), fingerprint([spec.method, request.url, scope.role, request.body]), run)
          if (done.replayed) reply.header('idempotency-replayed', 'true')
          return reply.code(done.status).send(done.body)
        },
      })
    },

    raw<R extends z.ZodType>(spec: RawRoute<R>): void {
      documented.push({ ...spec, status: 200, secured: true })
      app.route({
        method: spec.method,
        url: spec.url,
        bodyLimit: spec.bodyLimit,
        handler: async (request, reply) => {
          const scope = await authenticate(request, spec.caps, true)
          const { hash, run } = await spec.prepare({ request, scope })
          const done = await once(db, scope, keyOf(request), fingerprint([spec.method, request.url, scope.role, hash]), async () => ({ status: 200, body: output(spec.reply, await run()) }))
          if (done.replayed) reply.header('idempotency-replayed', 'true')
          return reply.code(done.status).send(done.body)
        },
      })
    },
  }
}

export type Router = ReturnType<typeof createRouter>
