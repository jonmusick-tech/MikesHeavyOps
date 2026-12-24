import type { CookieSerializeOptions } from '@fastify/cookie'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Session, SessionService } from '../auth/sessions'
import type { Config } from '../config'
import { ApiError } from '../http/errors'
import type { Router } from '../http/route'
import { ALL_CAPABILITIES } from '../shared/lib/rbac'
import type { Capability } from '../shared/typesOps'
import { capabilitiesOf } from '../workspace/scope'
import { empty, userSchema } from './schemas'

const COOKIE = 'heavyops_refresh'

export function authRoutes(router: Router, deps: { sessions: SessionService; config: Config }): void {
  const { sessions, config } = deps
  const cookie: CookieSerializeOptions = { httpOnly: true, secure: config.COOKIE_SECURE, sameSite: 'strict', path: '/v1/auth' }
  const reply = z.strictObject({ accessToken: z.string(), expiresIn: z.number(), user: userSchema })

  const answer = (response: FastifyReply, session: Session) => {
    response.setCookie(COOKIE, session.refreshToken, { ...cookie, maxAge: config.REFRESH_TTL_DAYS * 86_400 })
    return { accessToken: session.accessToken, expiresIn: config.ACCESS_TTL_SECONDS, user: session.user }
  }
  /** SameSite=Strict already stops other sites. This also stops a sibling subdomain, which counts as the same site. */
  const sameOrigin = (request: FastifyRequest) => {
    const { origin } = request.headers
    if (origin && !config.CORS_ORIGINS.includes(origin)) throw new ApiError(403, 'forbidden_origin', 'This origin is not allowed.')
  }

  router.open({
    method: 'POST', url: '/v1/auth/login', tag: 'Auth', summary: 'Sign in. Sets the refresh cookie.', bodyLimit: 4096,
    body: z.strictObject({ tenant: z.string().trim().toLowerCase().min(1).max(60), email: z.string().trim().min(3).max(254), password: z.string().min(1).max(200) }),
    reply,
    handler: async ({ body, request, reply: response }) => {
      sameOrigin(request)
      return answer(response, await sessions.login({ ...body, ip: request.ip }))
    },
  })

  router.open({
    method: 'POST', url: '/v1/auth/refresh', tag: 'Auth', summary: 'Trade the refresh cookie for a new pair. A used cookie ends the session.', bodyLimit: 4096,
    reply,
    handler: async ({ request, reply: response }) => {
      sameOrigin(request)
      try {
        return answer(response, await sessions.refresh(request.cookies[COOKIE]))
      } catch (error) {
        if (error instanceof ApiError) response.clearCookie(COOKIE, cookie)
        throw error
      }
    },
  })

  router.open({
    method: 'POST', url: '/v1/auth/logout', tag: 'Auth', summary: 'End this session, including access tokens already issued for it.', bodyLimit: 4096, status: 204,
    reply: empty,
    handler: async ({ request, reply: response }) => {
      sameOrigin(request)
      await sessions.logout(request.cookies[COOKIE])
      response.clearCookie(COOKIE, cookie)
      return null
    },
  })

  router.secure({
    method: 'GET', url: '/v1/me', tag: 'Auth', summary: 'Who is signed in and what they may do.',
    reply: z.strictObject({ user: userSchema, capabilities: z.array(z.enum(ALL_CAPABILITIES as [Capability, ...Capability[]])) }),
    handler: async ({ scope }) => {
      const { id, name, role, tenantId, tenantName, employeeId } = scope
      return { user: { id, name, role, tenantId, tenantName, employeeId }, capabilities: capabilitiesOf(scope) }
    },
  })
}
