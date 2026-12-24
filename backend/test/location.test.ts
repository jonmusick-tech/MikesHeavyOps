import { beforeEach, describe, expect, it } from 'vitest'
import { runRetention } from '../src/jobs/retention'
import { createWorld, geo, newFlag, uid, type Client, type World } from './helpers'

let world: World
let admin: Client, boss: Client, worker: Client
beforeEach(async () => {
  world = await createWorld()
  ;[admin, boss, worker] = await Promise.all([world.login('sonoran', 'admin'), world.login('sonoran', 'boss'), world.login('sonoran', 'worker')])
})

const policy = (mode: string, extra: object = {}) => admin.change({ collection: 'settings', id: 'locationPolicy', value: { mode, geofenceRadiusM: 250, breadcrumbMinutes: 10, retentionDays: 90, ...extra } })
const clockIn = (extra: object = {}) => worker.post('/v1/shifts/clock-in', { jobId: 'job-marana', consent: true, ...extra })
const flagWithGeo = async (client: Client, extra: object = {}) => {
  const id = uid('fg')
  return { id, reply: await client.change({ collection: 'flags', id, value: newFlag(id, { geo: geo(), ...extra }) }) }
}
const photo = (extra: object = {}) => ({ name: 'a.jpg', mime: 'image/jpeg', bytes: 5000, sha256: 'a'.repeat(64), links: {}, capturedAt: new Date().toISOString(), geo: geo(), ...extra })

describe('location exists only inside a shift', () => {
  it('is refused before clock-in, accepted during, and refused after clock-out', async () => {
    expect((await flagWithGeo(worker)).reply.body.rejected[0].code).toBe('not_clocked_in')
    expect((await worker.post('/v1/evidence/presign', photo())).body.error.code).toBe('not_clocked_in')

    const shift = await clockIn({ geo: geo() })
    expect(shift.body).toMatchObject({ employeeId: 'emp-mateo', insideSite: true, clockOut: '', mode: 'geofence-ping' })
    const during = await flagWithGeo(worker)
    expect(during.reply.body.rejected).toEqual([])
    expect((await worker.post('/v1/evidence/presign', photo())).status).toBe(200)
    expect((await clockIn()).body.error.code).toBe('already_clocked_in')

    expect((await worker.post('/v1/shifts/clock-out', { geo: geo() })).body.clockOut).toBeTruthy()
    expect((await flagWithGeo(worker)).reply.body.rejected[0].code).toBe('not_clocked_in')
    expect((await worker.post('/v1/evidence/presign', photo())).body.error.code).toBe('not_clocked_in')
    // The same report without a position always goes through.
    expect((await flagWithGeo(worker, { geo: null })).reply.body.applied).toBe(1)
  })

  it('lands in typed columns and never inside the stored record', async () => {
    await clockIn({ geo: geo() })
    const { id } = await flagWithGeo(worker)
    const { evidenceId } = (await worker.post('/v1/evidence/presign', photo())).body
    await world.db.tenant('sonoran', async (sql) => {
      const place = await sql.query<Record<string, unknown>>('SELECT latitude, longitude, accuracy_m, captured_at FROM capture_locations WHERE record_id = $1', [id])
      expect(place.rows[0]).toMatchObject({ latitude: 32.4368, longitude: -111.2256, accuracy_m: 9 })
      const record = await sql.query<{ value: { geo: unknown } }>(`SELECT value FROM workspace_records WHERE collection = 'flags' AND id = $1`, [id])
      expect(record.rows[0].value.geo).toBeNull()
      const file = await sql.query<Record<string, unknown>>('SELECT latitude, longitude, accuracy_m, captured_at FROM evidence WHERE id = $1', [evidenceId])
      expect(file.rows[0]).toMatchObject({ latitude: 32.4368, accuracy_m: 9 })
      expect(file.rows[0].captured_at).toBeTruthy()
    })
  })

  it('cannot be backdated, sent without consent, or out of range', async () => {
    await clockIn({ consent: false })
    expect((await flagWithGeo(worker)).reply.body.rejected[0].code).toBe('location_policy')
    await worker.post('/v1/shifts/clock-out', {})
    expect((await clockIn({ consent: false, geo: geo() })).status).toBe(400)
    await clockIn()
    expect((await flagWithGeo(worker, { geo: geo({ capturedAt: '2026-01-01T00:00:00.000Z' }) })).reply.body.rejected[0].code).toBe('not_clocked_in')
    expect((await flagWithGeo(worker, { geo: geo({ latitude: 123 }) })).reply.body.rejected[0].code).toBe('invalid')
  })

  it('is refused by the database itself when the API is bypassed', async () => {
    await clockIn({ geo: geo() })
    const shift = (await worker.get('/v1/shifts/me')).body.current.id
    const { id } = await flagWithGeo(worker, { geo: null })
    await worker.post('/v1/shifts/clock-out', {})
    await expect(world.db.tenant('sonoran', (sql) =>
      sql.query(`INSERT INTO capture_locations (tenant_id, collection, record_id, shift_id, captured_at, latitude, longitude, accuracy_m, source) VALUES ('sonoran', 'flags', $1, $2, now(), 1, 1, 1, 'device')`, [id, shift]))).rejects.toThrow(/outside an open shift/)
    await expect(world.db.tenant('sonoran', (sql) => sql.query('UPDATE shifts SET clock_out = NULL WHERE id = $1', [shift]))).rejects.toThrow(/closed shift/)
  })
})

describe('policy', () => {
  it('machines-only records nobody', async () => {
    await policy('fleet-only')
    expect((await clockIn({ geo: geo() })).status).toBe(403)
    expect((await clockIn()).status).toBe(200)
    expect((await flagWithGeo(worker)).reply.body.rejected[0].code).toBe('location_policy')
    expect((await worker.post('/v1/evidence/presign', photo())).status).toBe(403)
  })

  it('takes breadcrumbs only when chosen, only on shift, and only for a shift that began under that choice', async () => {
    const crumbs = (points = [geo()]) => worker.post('/v1/shifts/breadcrumbs', { points })
    await clockIn()
    expect((await crumbs()).body.error.code).toBe('location_policy')
    await policy('active-breadcrumbs')
    expect((await crumbs()).body.error.code).toBe('location_policy')
    await worker.post('/v1/shifts/clock-out', {})
    expect((await crumbs()).body.error.code).toBe('not_clocked_in')
    await clockIn()
    expect((await crumbs([geo(), geo({ capturedAt: '2026-01-01T00:00:00.000Z' })])).body.accepted).toBe(1)
  })

  it('can only be changed by an administrator', async () => {
    const value = { mode: 'active-breadcrumbs', geofenceRadiusM: 1, breadcrumbMinutes: 1, retentionDays: 1 }
    expect((await boss.change({ collection: 'settings', id: 'locationPolicy', value })).body.rejected[0].code).toBe('forbidden')
  })
})

describe('who sees a position', () => {
  it('the person, their site boss for flags, and only an administrator for trails, with the read logged', async () => {
    await policy('active-breadcrumbs')
    await clockIn({ geo: geo() })
    await worker.post('/v1/shifts/breadcrumbs', { points: [geo()] })
    const { id } = await flagWithGeo(worker)
    const mate = await world.login('sonoran', 'worker2')
    expect(((await mate.pull()).find('flags', id) as any)?.geo ?? null).toBeNull()
    expect(((await boss.pull()).find('flags', id) as any).geo.accuracyM).toBe(9)
    expect((await mate.get('/v1/shifts')).body.shifts).toEqual([])
    expect((await worker.get('/v1/shifts/me')).body.current.breadcrumbs).toHaveLength(1)
    expect((await boss.get('/v1/shifts')).body.shifts[0].breadcrumbs).toEqual([])
    expect((await admin.get('/v1/shifts')).body.shifts[0].breadcrumbs).toHaveLength(1)
    const { rows } = await world.db.tenant('sonoran', (sql) => sql.query<{ actor: string }>(`SELECT actor FROM audit_log WHERE type = 'location.breadcrumbs_read'`))
    expect(rows).toEqual([{ actor: 'Avery Stone' }])
  })
})

describe('retention', () => {
  it('erases old positions and keeps the evidence', async () => {
    await clockIn({ geo: geo() })
    const { evidenceId } = (await worker.post('/v1/evidence/presign', photo())).body
    expect((await runRetention(world.db)).erased).toBe(0)
    // Age the row as the owner, the only way to get an old one into a fresh database.
    await world.owner.exec('BEGIN')
    await world.owner.query(`SELECT set_config('app.tenant_id', 'sonoran', true)`)
    await world.owner.exec('ALTER TABLE evidence DISABLE TRIGGER append_only')
    await world.owner.query(`UPDATE evidence SET captured_at = now() - interval '200 days'`)
    await world.owner.exec('ALTER TABLE evidence ENABLE TRIGGER append_only')
    await world.owner.exec('COMMIT')
    expect((await runRetention(world.db)).erased).toBe(1)
    const { rows } = await world.db.tenant('sonoran', (sql) => sql.query('SELECT latitude, longitude, sha256 FROM evidence WHERE id = $1', [evidenceId]))
    expect(rows[0]).toEqual({ latitude: null, longitude: null, sha256: 'a'.repeat(64) })
  })
})
