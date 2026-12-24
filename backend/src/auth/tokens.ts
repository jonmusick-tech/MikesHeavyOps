import { createHash, randomBytes } from 'node:crypto'
import { jwtVerify, SignJWT } from 'jose'
import { z } from 'zod'
import type { Config } from '../config'
import { USER_ROLES } from '../shared/types'

const ALGORITHM = 'HS256'

const claimsSchema = z.object({
  sub: z.string().min(1),
  tid: z.string().min(1),
  role: z.enum(USER_ROLES),
  sid: z.uuid(),
})

/** sid is the refresh family, so signing out also ends access tokens that have not expired yet. */
export type Claims = z.output<typeof claimsSchema>

export interface TokenService {
  sign(claims: Claims): Promise<string>
  verify(token: string): Promise<Claims | null>
}

export function createTokens(config: Pick<Config, 'JWT_SECRET' | 'JWT_SECRET_PREVIOUS' | 'JWT_ISSUER' | 'JWT_AUDIENCE' | 'ACCESS_TTL_SECONDS'>): TokenService {
  const encode = (secret: string) => new TextEncoder().encode(secret)
  const keys = [config.JWT_SECRET, config.JWT_SECRET_PREVIOUS].filter((item): item is string => Boolean(item)).map(encode)
  return {
    sign: ({ sub, ...rest }) =>
      new SignJWT(rest)
        .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
        .setSubject(sub)
        .setIssuer(config.JWT_ISSUER)
        .setAudience(config.JWT_AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(`${config.ACCESS_TTL_SECONDS}s`)
        .sign(keys[0]),
    async verify(token) {
      for (const key of keys) {
        try {
          const { payload } = await jwtVerify(token, key, {
            algorithms: [ALGORITHM],
            issuer: config.JWT_ISSUER,
            audience: config.JWT_AUDIENCE,
            requiredClaims: ['exp', 'iat', 'sub'],
            clockTolerance: 5,
          })
          const claims = claimsSchema.safeParse(payload)
          return claims.success ? claims.data : null
        } catch {
          // Try the key being rotated out, then give up.
        }
      }
      return null
    },
  }
}

export const sha256 = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex')

/** The tenant prefix only says where to look. The 256 random bits are what authenticates. */
export const newRefreshToken = (tenantId: string): string => `${tenantId}.${randomBytes(32).toString('base64url')}`

export const refreshTenant = (token: string): string | null => token.match(/^([a-z0-9][a-z0-9-]{1,40})\.[\w-]{43}$/)?.[1] ?? null
