import { beforeAll, describe, expect, it } from 'vitest'
import { createWorld, newFlag, newVoice, uid, type Client, type World } from './helpers'

let world: World
let a: Client
let b: Client
beforeAll(async () => {
  world = await createWorld()
  a = await world.login('sonoran', 'admin')
  b = await world.login('copperstate', 'admin')
})

describe('one tenant never reaches another through the API', () => {
  it('lists only its own records', async () => {
    const mine = await a.pull()
    const theirs = await b.pull()
    expect(mine.ids('jobs').length).toBeGreaterThan(0)
    expect(theirs.ids('jobs').length).toBeGreaterThan(0)
    expect(mine.ids('jobs').filter((id) => theirs.ids('jobs').includes(id))).toEqual([])
    expect(JSON.stringify(theirs.raw)).not.toContain('Marisol')
  })

  it('cannot read or change another tenant’s job, flag, or voice note by id', async () => {
    const flag = uid('fg')
    const voice = uid('vx')
    const made = await a.change({ collection: 'flags', id: flag, value: newFlag(flag, { title: 'Sonoran only' }) }, { collection: 'voiceLog', id: voice, value: newVoice(voice) })
    expect(made.body).toMatchObject({ applied: 2, rejected: [] })
    const jobId = (await a.pull()).ids('jobs')[0]
    const job = (await a.pull()).find('jobs', jobId)!

    // Same ids, sent by the other tenant. They land in that tenant's own space, or are refused. The original never moves.
    await b.change({ collection: 'jobs', id: jobId, value: { ...job, name: 'Taken over' } }, { collection: 'flags', id: flag, op: 'delete' }, { collection: 'jobs', id: jobId, op: 'delete' })
    const after = await a.pull()
    expect(after.find('jobs', jobId)).toEqual(job)
    expect(after.find('flags', flag)?.title).toBe('Sonoran only')
    expect((await b.pull()).find('voiceLog', voice)).toBeUndefined()
    expect((await b.post('/v1/approvals', { voiceId: voice, fieldId: 'f1', status: 'accepted', values: {} })).status).toBe(404)
  })

  it('ignores a tenant id in the body, query, or headers', async () => {
    const forged = await b.post('/v1/workspace/changes', { tenantId: 'sonoran', changes: [{ collection: 'fieldNotes', id: 'x', op: 'delete' }] })
    expect(forged.status).toBe(400)
    const { body } = await world.send({ method: 'GET', url: '/v1/workspace?tenant_id=sonoran', headers: { authorization: `Bearer ${b.token}`, 'x-tenant-id': 'sonoran' } })
    expect(JSON.stringify(body)).not.toContain('Marisol')
  })

  it('refuses a token whose tenant was edited', async () => {
    const [head, payload, signature] = b.token.split('.')
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString())
    const edited = Buffer.from(JSON.stringify({ ...claims, tid: 'sonoran' })).toString('base64url')
    expect((await world.client([head, edited, signature].join('.')).get('/v1/me')).status).toBe(401)
    const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
    expect((await world.client(`${none}.${edited}.`).get('/v1/me')).status).toBe(401)
    expect((await world.client(`${none}.${edited}.x`).get('/v1/me')).status).toBe(401)
  })

  it('keeps usage, briefings, harnesses, and shifts apart', async () => {
    await a.post('/v1/briefings/generate', { harnessId: 'pm', cadence: 'manual' })
    await a.put('/v1/usage/caps', { dailyUsd: 3, monthlyUsd: 33, softAlertPct: 50, hardAlertPct: 80 })
    expect((await a.get('/v1/briefings')).body.briefings.length).toBeGreaterThan(0)
    expect((await b.get('/v1/briefings')).body.briefings).toEqual([])
    expect((await b.get('/v1/usage/summary')).body.caps.monthlyUsd).not.toBe(33)
    const worker = await world.login('sonoran', 'worker')
    expect((await worker.post('/v1/shifts/clock-in', { jobId: 'job-marana', consent: false })).status).toBe(200)
    expect((await a.get('/v1/shifts')).body.shifts.length).toBe(1)
    expect((await b.get('/v1/shifts')).body.shifts).toEqual([])
    await worker.post('/v1/shifts/clock-out', {})
  })
})

describe('one tenant never reaches another in SQL as the API’s own role', () => {
  const TABLES = ['users', 'memberships', 'workspace_records', 'shifts', 'audit_log', 'briefings', 'usage_periods', 'spend_caps', 'refresh_sessions']

  it('sees nothing at all with no tenant set', async () => {
    for (const table of [...TABLES, 'tenants']) {
      const { rows } = await world.db.anonymous((sql) => sql.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`))
      expect(rows[0].n, table).toBe(0)
    }
  })

  it('sees only its own rows even when the query asks for another tenant', async () => {
    for (const table of TABLES) {
      const { rows } = await world.db.tenant('copperstate', (sql) => sql.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = 'sonoran'`))
      expect(rows[0].n, table).toBe(0)
    }
  })

  it('cannot insert into, update, or delete from another tenant', async () => {
    await expect(world.db.tenant('copperstate', (sql) => sql.query(`INSERT INTO workspace_records (tenant_id, collection, id, value, version, created_by, updated_by) VALUES ('sonoran', 'jobs', 'planted', '{}', 1, 'x', 'x')`))).rejects.toThrow(/row-level security/)
    const { rowCount } = await world.db.tenant('copperstate', (sql) => sql.query(`UPDATE workspace_records SET deleted = true WHERE tenant_id = 'sonoran'`))
    expect(rowCount).toBe(0)
  })

  it('has RLS enabled and forced on every table that holds a tenant id', async () => {
    const { rows } = await world.owner.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id'
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT (c.relrowsecurity AND c.relforcerowsecurity)`)
    expect(rows).toEqual([])
  })

  it('cannot read password hashes or drop back to an administrator', async () => {
    await expect(world.db.tenant('sonoran', (sql) => sql.query('SELECT password_hash FROM users'))).rejects.toThrow(/permission denied/)
    await expect(world.db.tenant('sonoran', (sql) => sql.query('SELECT * FROM login_throttle'))).rejects.toThrow(/permission denied/)
    await expect(world.db.tenant('sonoran', (sql) => sql.query('ALTER TABLE workspace_records DISABLE ROW LEVEL SECURITY'))).rejects.toThrow()
  })
})

describe('append-only tables', () => {
  it('refuse the API role', async () => {
    await a.post('/v1/briefings/generate', { harnessId: 'admin', cadence: 'manual' })
    for (const table of ['audit_log', 'approvals', 'evidence', 'evidence_events', 'usage_ledger', 'ai_proposals', 'briefings', 'harness_versions']) {
      await expect(world.db.tenant('sonoran', (sql) => sql.query(`DELETE FROM ${table}`)), table).rejects.toThrow(/permission denied/)
      await expect(world.db.tenant('sonoran', (sql) => sql.query(`UPDATE ${table} SET tenant_id = tenant_id`)), table).rejects.toThrow(/permission denied/)
    }
  })

  it('refuse the owner too, and the audit chain verifies', async () => {
    await world.owner.exec('BEGIN')
    await world.owner.query(`SELECT set_config('app.tenant_id', 'sonoran', true)`)
    await expect(world.owner.query(`UPDATE audit_log SET summary = 'nothing happened'`)).rejects.toThrow(/append-only/)
    await world.owner.exec('ROLLBACK')
    const { rows } = await world.db.tenant('sonoran', (sql) => sql.query<{ bad: string | null; n: number }>('SELECT audit_first_break() AS bad, count(*)::int AS n FROM audit_log'))
    expect(rows[0].n).toBeGreaterThan(3)
    expect(rows[0].bad).toBeNull()
  })
})
