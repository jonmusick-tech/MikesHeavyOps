import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig, weakSecret } from '../src/config'
import { createWorld, EMAIL, newFlag, PASSWORD, uid } from './helpers'

const cookieOf = (reply: { headers: Record<string, unknown> }) => String(reply.headers['set-cookie']).split(';')[0]

describe('sign-in', () => {
  it('sets a locked-down cookie and gives the same answer for every kind of wrong login', async () => {
    const world = await createWorld()
    const login = (payload: object) => world.send({ method: 'POST', url: '/v1/auth/login', payload })
    const good = await login({ tenant: 'sonoran', email: EMAIL.sonoran.pm, password: PASSWORD })
    expect(good.status).toBe(200)
    expect(good.body.user).toMatchObject({ role: 'Project Manager', tenantId: 'sonoran' })
    const cookie = String(good.headers['set-cookie'])
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/v1/auth']) expect(cookie).toContain(part)
    const wrong = await Promise.all([
      login({ tenant: 'sonoran', email: EMAIL.sonoran.pm, password: 'not it at all' }),
      login({ tenant: 'sonoran', email: 'nobody@sonorancivil.example', password: PASSWORD }),
      login({ tenant: 'copperstate', email: EMAIL.sonoran.pm, password: PASSWORD }),
      login({ tenant: 'no-such-company', email: EMAIL.sonoran.pm, password: PASSWORD }),
    ])
    for (const reply of wrong) {
      expect(reply.status).toBe(401)
      expect(reply.body.error.message).toBe(wrong[0].body.error.message)
    }
  })

  it('slows down guessing on one account', async () => {
    const world = await createWorld()
    const guess = () => world.send({ method: 'POST', url: '/v1/auth/login', payload: { tenant: 'sonoran', email: EMAIL.sonoran.admin, password: 'wrong guess here' } })
    const seen = []
    for (let i = 0; i < 7; i += 1) seen.push((await guess()).status)
    expect(seen.slice(0, 5)).toEqual([401, 401, 401, 401, 401])
    expect(seen.at(-1)).toBe(429)
    // The right password does not get past the limit either, so an attacker learns nothing.
    expect((await world.send({ method: 'POST', url: '/v1/auth/login', payload: { tenant: 'sonoran', email: EMAIL.sonoran.admin, password: PASSWORD } })).status).toBe(429)
  })

  it('rotates refresh tokens and ends the session when an old one comes back', async () => {
    const world = await createWorld()
    const first = await world.send({ method: 'POST', url: '/v1/auth/login', payload: { tenant: 'sonoran', email: EMAIL.sonoran.boss, password: PASSWORD } })
    const refresh = (cookie: string) => world.send({ method: 'POST', url: '/v1/auth/refresh', headers: { cookie } })
    const second = await refresh(cookieOf(first))
    expect(second.status).toBe(200)
    expect(cookieOf(second)).not.toBe(cookieOf(first))
    expect((await refresh(cookieOf(first))).status).toBe(401)
    // The thief's reuse also kills the token the real person holds, and any access token from the family.
    expect((await refresh(cookieOf(second))).status).toBe(401)
    expect((await world.client(second.body.accessToken).get('/v1/me')).status).toBe(401)
  })

  it('ends access tokens at sign-out and refuses a sibling origin', async () => {
    const world = await createWorld()
    const session = await world.send({ method: 'POST', url: '/v1/auth/login', payload: { tenant: 'sonoran', email: EMAIL.sonoran.super, password: PASSWORD } })
    const cookie = cookieOf(session)
    expect((await world.send({ method: 'POST', url: '/v1/auth/refresh', headers: { cookie, origin: 'https://evil.heavyops.example' } })).status).toBe(403)
    expect((await world.send({ method: 'POST', url: '/v1/auth/logout', headers: { cookie } })).status).toBe(204)
    expect((await world.client(session.body.accessToken).get('/v1/me')).status).toBe(401)
  })
})

describe('requests', () => {
  it('replays a repeated key once, and refuses the key for a different body', async () => {
    const world = await createWorld()
    const boss = await world.login('sonoran', 'boss')
    const id = uid('fg')
    const body = { changes: [{ collection: 'flags', id, op: 'upsert', value: newFlag(id) }] }
    const key = { 'idempotency-key': `key-${id}` }
    const one = await boss.post('/v1/workspace/changes', body, key)
    const two = await boss.post('/v1/workspace/changes', body, key)
    expect(one.body.applied).toBe(1)
    expect(two.body).toEqual(one.body)
    expect(two.headers['idempotency-replayed']).toBe('true')
    expect((await boss.post('/v1/workspace/changes', { changes: [{ collection: 'flags', id, op: 'delete' }] }, key)).status).toBe(409)
    const again = { 'idempotency-key': `key-${uid('race')}` }
    const race = await Promise.all([boss.post('/v1/briefings/generate', { harnessId: 'site-boss', cadence: 'x' }, again), boss.post('/v1/briefings/generate', { harnessId: 'site-boss', cadence: 'x' }, again)])
    expect(race.some((row) => row.status === 200)).toBe(true)
    expect(race.every((row) => row.status === 200 || row.status === 409)).toBe(true)
    expect((await boss.get('/v1/briefings')).body.briefings).toHaveLength(1)
  })

  it('rate limits by address and by tenant', async () => {
    const byIp = await createWorld({ RATE_LIMIT_IP_PER_MIN: '5' })
    const seen = []
    for (let i = 0; i < 8; i += 1) seen.push((await byIp.send({ method: 'GET', url: '/v1/me' })).status)
    expect(seen.filter((status) => status === 429)).toHaveLength(3)
    expect((await byIp.send({ method: 'GET', url: '/healthz' })).status).toBe(200)
    const byTenant = await createWorld({ RATE_LIMIT_TENANT_PER_MIN: '4' })
    const a = await byTenant.login('sonoran', 'boss')
    const b = await byTenant.login('copperstate', 'boss')
    for (let i = 0; i < 5; i += 1) await a.get('/v1/me')
    expect((await a.get('/v1/me')).status).toBe(429)
    expect((await b.get('/v1/me')).status).toBe(200)
  })

  it('sends security headers, allows only listed origins, and never leaks a stack', async () => {
    const world = await createWorld()
    const ok = await world.send({ method: 'GET', url: '/healthz', headers: { origin: 'https://app.heavyops.example' } })
    expect(ok.headers['access-control-allow-origin']).toBe('https://app.heavyops.example')
    expect(ok.headers['strict-transport-security']).toBeTruthy()
    expect(ok.headers['x-content-type-options']).toBe('nosniff')
    const evil = await world.send({ method: 'GET', url: '/healthz', headers: { origin: 'https://evil.example' } })
    expect(evil.headers['access-control-allow-origin']).toBeUndefined()
    const bad = await world.send({ method: 'POST', url: '/v1/auth/login', payload: '{"tenant":', headers: { 'content-type': 'application/json' } })
    expect(bad.status).toBe(400)
    expect(JSON.stringify(bad.body)).not.toMatch(/at |\.ts|node_modules/)
    expect(bad.body.error.requestId).toBeTruthy()
    const boss = await world.login('sonoran', 'boss')
    expect((await boss.post('/v1/voice/distill', { transcript: 'x'.repeat(1_100_000), jobId: '', taskId: '', authorId: '' })).status).toBe(413)
  })

  it('writes nothing private to the log', async () => {
    const world = await createWorld()
    const boss = await world.login('sonoran', 'boss')
    await boss.post('/v1/voice/distill', { transcript: 'Secret words about a grade beam', jobId: 'job-marana', taskId: '', authorId: '' })
    await world.send({ method: 'POST', url: '/v1/auth/login', payload: { tenant: 'sonoran', email: EMAIL.sonoran.pm, password: 'a-wrong-password' } })
    const log = world.logs.join('')
    expect(log).toContain('/v1/voice/distill')
    for (const secret of ['Secret words', 'a-wrong-password', PASSWORD, boss.token, EMAIL.sonoran.pm, world.config.JWT_SECRET]) expect(log).not.toContain(secret)
  })

  it('stops taking traffic while it drains', async () => {
    const world = await createWorld()
    expect((await world.send({ method: 'GET', url: '/readyz' })).status).toBe(200)
    world.app.drain()
    expect((await world.send({ method: 'GET', url: '/readyz' })).status).toBe(503)
    expect((await world.send({ method: 'GET', url: '/healthz' })).status).toBe(200)
  })

  it('publishes every contract route', async () => {
    const world = await createWorld()
    const { paths } = (await world.send({ method: 'GET', url: '/openapi.json' })).body
    for (const path of [
      '/v1/auth/login', '/v1/auth/refresh', '/v1/auth/logout', '/v1/me', '/v1/workspace', '/v1/workspace/changes', '/v1/evidence/presign', '/v1/evidence/{id}/complete', '/v1/evidence/{id}/url',
      '/v1/speech/transcribe', '/v1/voice/distill', '/v1/approvals', '/v1/briefings/generate', '/v1/briefings', '/v1/harnesses', '/v1/harnesses/{id}', '/v1/harnesses/{id}/versions', '/v1/usage/summary', '/v1/usage/caps',
      '/v1/dispatch/send', '/v1/weather', '/v1/fleet/latest', '/v1/erp/sync', '/v1/optimize/takt', '/v1/optimize/cutstock', '/v1/optimize/crewload', '/v1/shifts/clock-in', '/v1/shifts/clock-out', '/v1/shifts/breadcrumbs', '/v1/shifts/me', '/v1/shifts',
    ]) expect(paths, path).toHaveProperty(path)
  })
})

describe('configuration', () => {
  const secret = randomBytes(32).toString('hex')
  const good = { NODE_ENV: 'production', DATABASE_URL: `postgres://heavyops_app:${randomBytes(18).toString('hex')}@db:5432/app`, JWT_SECRET: secret, S3_BUCKET: 'evidence', CORS_ORIGINS: 'https://app.heavyops.example' }
  const reason = (change: Record<string, string>) => {
    try {
      loadConfig({ ...good, ...change })
      return ''
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError)
      return (error as Error).message
    }
  }
  it('starts with strong values and refuses weak ones in production', () => {
    expect(reason({})).toBe('')
    expect(reason({ JWT_SECRET: 'changeme-changeme-changeme-changeme' })).toContain('JWT_SECRET')
    expect(reason({ JWT_SECRET: 'short' })).toContain('JWT_SECRET')
    expect(reason({ DATABASE_URL: 'postgres://postgres:postgres@db/app' })).toContain('DATABASE_URL')
    expect(reason({ CORS_ORIGINS: '*' })).toContain('CORS_ORIGINS')
    expect(reason({ CORS_ORIGINS: 'http://app.example.com' })).toContain('https')
    expect(reason({ COOKIE_SECURE: 'false' })).toContain('COOKIE_SECURE')
    expect(reason({ STORAGE: 'memory' })).toContain('STORAGE')
    expect(reason({ AV_SCANNER: 'none' })).toContain('AV_SCANNER')
    expect(reason({ XAI_MODEL_FAST: 'some-unpriced-model' })).toContain('no price')
  })
  it('never repeats the bad value back', () => {
    expect(reason({ JWT_SECRET: 'changeme-changeme-changeme-changeme' })).not.toContain('changeme-changeme')
    expect(weakSecret(secret)).toBeNull()
    expect(weakSecret('a'.repeat(64))).toBeTruthy()
  })
})
