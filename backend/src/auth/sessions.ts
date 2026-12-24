import { randomUUID } from 'node:crypto'
import type { Db, Sql } from '../db/types'
import { ApiError, unauthorized } from '../http/errors'
import type { UserRole } from '../shared/types'
import { audit } from '../workspace/audit'
import { checkPassword } from './passwords'
import { newRefreshToken, refreshTenant, sha256, type TokenService } from './tokens'

export interface SessionUser {
  id: string
  name: string
  role: UserRole
  tenantId: string
  tenantName: string
  employeeId: string
}

export interface Session {
  accessToken: string
  refreshToken: string
  user: SessionUser
}

export interface SessionService {
  login(input: { tenant: string; email: string; password: string; ip: string }): Promise<Session>
  refresh(token: string | undefined): Promise<Session>
  logout(token: string | undefined): Promise<void>
}

const WINDOW_SECONDS = 15 * 60
/** Per account from one address, per account from anywhere, and per address. */
const LIMITS = [5, 30, 200]

export async function findUser(sql: Sql, userId: string): Promise<SessionUser | null> {
  const { rows } = await sql.query<SessionUser>(
    `SELECT u.id, u.name, m.role, t.id AS "tenantId", t.name AS "tenantName", u.employee_id AS "employeeId"
     FROM users u JOIN memberships m ON m.tenant_id = u.tenant_id AND m.user_id = u.id JOIN tenants t ON t.id = u.tenant_id
     WHERE u.id = $1 AND m.active AND t.active`,
    [userId],
  )
  return rows[0] ?? null
}

export async function revokeUserSessions(sql: Sql, userId: string): Promise<void> {
  await sql.query('UPDATE refresh_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId])
}

export function createSessions(deps: { db: Db; tokens: TokenService; refreshTtlDays: number }): SessionService {
  const { db, tokens } = deps

  async function issue(sql: Sql, user: SessionUser, familyId: string): Promise<Session> {
    const refreshToken = newRefreshToken(user.tenantId)
    await sql.query(
      `INSERT INTO refresh_sessions (tenant_id, user_id, family_id, token_hash, expires_at) VALUES ($1, $2, $3, $4, now() + make_interval(days => $5))`,
      [user.tenantId, user.id, familyId, sha256(refreshToken), deps.refreshTtlDays],
    )
    const accessToken = await tokens.sign({ sub: user.id, tid: user.tenantId, role: user.role, sid: familyId })
    return { accessToken, refreshToken, user }
  }

  return {
    async login({ tenant, email, password, ip }) {
      const account = `${tenant}|${email.toLowerCase()}`
      const keys = [sha256(`pair|${account}|${ip}`), sha256(`account|${account}`), sha256(`ip|${ip}`)]
      const [allowed, found] = await db.anonymous(async (sql) => {
        const gate = await sql.query<{ ok: boolean }>('SELECT auth_throttle($1::text[], $2::int[], $3) AS ok', [keys, LIMITS, WINDOW_SECONDS])
        const user = await sql.query<{ user_id: string; password_hash: string }>('SELECT * FROM auth_find_login($1, $2)', [tenant, email])
        return [gate.rows[0].ok, user.rows[0]] as const
      })
      if (!allowed) throw new ApiError(429, 'too_many_attempts', 'Too many sign-in attempts. Try again in 15 minutes.', { 'retry-after': String(WINDOW_SECONDS) })
      const matches = await checkPassword(password, found?.password_hash ?? null)
      // One message for a wrong tenant, a wrong email, and a wrong password.
      if (!found || !matches) throw new ApiError(401, 'invalid_login', 'The company, email, or password is wrong.')
      await db.anonymous((sql) => sql.query('SELECT auth_throttle_clear($1)', [keys[0]]))
      return db.tenant(tenant, async (sql) => {
        const user = await findUser(sql, found.user_id)
        if (!user) throw unauthorized()
        await sql.query(`DELETE FROM refresh_sessions WHERE user_id = $1 AND expires_at < now()`, [user.id])
        const session = await issue(sql, user, randomUUID())
        await audit(sql, user, 'auth.login', 'Signed in')
        return session
      })
    },

    async refresh(token) {
      const tenantId = token ? refreshTenant(token) : null
      if (!token || !tenantId) throw unauthorized()
      // The outcome is returned, not thrown, so a revoked family is committed instead of rolled back with the error.
      const session = await db.tenant(tenantId, async (sql) => {
        const { rows } = await sql.query<{ user_id: string; family_id: string; used: boolean; dead: boolean }>(
          `SELECT user_id, family_id, used_at IS NOT NULL AS used, (revoked_at IS NOT NULL OR expires_at < now()) AS dead
           FROM refresh_sessions WHERE token_hash = $1 FOR UPDATE`,
          [sha256(token)],
        )
        const row = rows[0]
        if (!row || row.dead) return null
        const user = await findUser(sql, row.user_id)
        if (row.used || !user) {
          await sql.query('UPDATE refresh_sessions SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL', [row.family_id])
          if (user) await audit(sql, user, 'auth.refresh_reuse', 'A used refresh token came back, so the session was ended')
          return null
        }
        await sql.query('UPDATE refresh_sessions SET used_at = now() WHERE token_hash = $1', [sha256(token)])
        return issue(sql, user, row.family_id)
      })
      if (!session) throw unauthorized()
      return session
    },

    async logout(token) {
      const tenantId = token ? refreshTenant(token) : null
      if (!token || !tenantId) return
      await db.tenant(tenantId, (sql) =>
        sql.query(
          `UPDATE refresh_sessions SET revoked_at = now()
           WHERE revoked_at IS NULL AND family_id = (SELECT family_id FROM refresh_sessions WHERE token_hash = $1)`,
          [sha256(token)],
        ),
      )
    },
  }
}
