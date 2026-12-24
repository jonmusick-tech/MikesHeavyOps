import { beforeAll, describe, expect, it } from 'vitest'
import { solveCrewLoad } from '../src/shared/lib/opt/crewload'
import { solveCuts } from '../src/shared/lib/opt/cutstock'
import { ownedClasses, solveTakt } from '../src/shared/lib/opt/takt'
import type { CrewLoadInputs, CutInputs, TaktInputs } from '../src/shared/typesOps'
import { loadSeed } from '../src/seed/load'
import { newTenant } from '../src/seed/newTenant'
import { createWorld, PASSWORD, type Client, type World } from './helpers'

const takt: TaktInputs = { taskId: '', taskType: 'trench', soil: 'caliche', lengthFt: 110, widthFt: 2.5, depthFt: 5, volumeBcy: 400, machineId: 'mini', bookedHours: 4, crewBurn: 81, downstreamBurn: 210, haulMiles: 1.5, trucks: 1, truckCy: 14, haulOff: false, swapCost: 650 }
const cut: CutInputs = { jobId: '', material: 'PVC', stocks: [{ id: 's', length: 240, price: 168 }], remnants: [96], kerf: 0.125, jointAllowance: 6, reusableMin: 36, pieces: [{ id: 'a', label: 'A', length: 88, qty: 6 }, { id: 'b', label: 'B', length: 134, qty: 7 }] }
const crew: CrewLoadInputs = { jobId: '', slipHours: 24, crewSize: 5, baseRate: 31, burdenPct: 36, equipBurn: 147, otHoursPerDay: 2, weeklyHours: 50, floatDays: 1, ldPerDay: 1850, overheadPerDay: 1420, mobCost: 3200, supervisionPerDay: 620, resequencePct: 45, resequenceCost: 900 }
const json = (value: unknown) => JSON.parse(JSON.stringify(value))

let world: World
let pm: Client, boss: Client
beforeAll(async () => {
  world = await createWorld()
  ;[pm, boss] = await Promise.all([world.login('sonoran', 'pm'), world.login('sonoran', 'boss')])
})

describe('optimizers', () => {
  it('give the numbers the browser gives', async () => {
    const units = (await pm.pull()).raw.filter((row: any) => row.collection === 'equipment').map((row: any) => row.value)
    const result = (await pm.post('/v1/optimize/takt', takt)).body
    expect(result).toEqual(json(solveTakt(takt, ownedClasses(units))))
    // Worked by hand: 110 x 2.5 x 5 / 27 = 50.9 bank CY at about 5.7 an hour.
    expect(result.booked.hours).toBeCloseTo(9.0, 1)
    expect((await pm.post('/v1/optimize/cutstock', cut)).body).toEqual(json(solveCuts(cut)))
    expect((await pm.post('/v1/optimize/crewload', crew)).body).toEqual(json(solveCrewLoad(crew)))
  })
  it('refuse bad input, a list built to hang the server, and roles without access', async () => {
    expect((await pm.post('/v1/optimize/takt', { ...takt, soil: 'cheese' })).status).toBe(400)
    expect((await pm.post('/v1/optimize/cutstock', { ...cut, jointAllowance: 240 })).status).toBe(400)
    expect((await pm.post('/v1/optimize/cutstock', { ...cut, pieces: Array.from({ length: 30 }, (_, i) => ({ id: `${i}`, label: 'x', length: 100_000, qty: 500 })) })).status).toBe(400)
    expect((await boss.post('/v1/optimize/takt', takt)).status).toBe(403)
  })
})

describe('operations', () => {
  it('logs texts when no provider is set, and takes numbers only from the crew list', async () => {
    const { body } = await boss.post('/v1/dispatch/send', { notices: [{ id: 'n1', employeeId: 'emp-mateo', body: 'Mañana a las 6' }, { id: 'n2', employeeId: 'nobody', body: 'x' }] })
    expect(body.results).toMatchObject([{ id: 'n1', status: 'logged' }, { id: 'n2', status: 'failed' }])
    expect((await boss.post('/v1/dispatch/send', { notices: [{ id: 'n1', employeeId: 'emp-mateo', phone: '+15005550006', body: 'x' }] })).status).toBe(400)
  })
  it('says plainly what is not connected', async () => {
    const admin = await world.login('sonoran', 'admin')
    expect((await admin.get('/v1/fleet/latest')).status).toBe(501)
    expect((await admin.post('/v1/erp/sync', { fromSeq: 0, toSeq: 1 })).status).toBe(501)
    expect((await boss.get('/v1/weather?lat=32.4&lon=-111.2')).body.source).toBe('sample')
  })
  it('sends only what changed since the last sync', async () => {
    const before = await pm.pull()
    const task = before.find('tasks', 'tk-lat5') as any
    await pm.change({ collection: 'tasks', id: 'tk-lat5', value: { ...task, delayHrs: 3 } })
    const next = await pm.pull(before.version)
    expect(next.full).toBe(false)
    expect(next.raw.map((row: any) => row.id)).toEqual(['tk-lat5'])
    const stale = await pm.change({ collection: 'tasks', id: 'tk-lat5', value: { ...task, delayHrs: 9 }, baseVersion: before.version })
    expect(stale.body.rejected[0].code).toBe('conflict')
  })
})

describe('a new client company', () => {
  const input = { id: 'desert-civil', name: 'Desert Civil', timezone: 'America/Phoenix', adminName: 'Sam Example', adminEmail: 'sam@desertcivil.example' }
  it('starts with one admin, no sample data, and can hire people and add a job', async () => {
    expect(await loadSeed(world.owner, PASSWORD, [newTenant(input)])).toEqual(['desert-civil'])
    expect(await loadSeed(world.owner, 'Another-Password-77', [newTenant(input)])).toEqual([])
    const login = await world.send({ method: 'POST', url: '/v1/auth/login', payload: { tenant: 'desert-civil', email: input.adminEmail, password: PASSWORD } })
    const admin = world.client(login.body.accessToken)
    const start = await admin.pull()
    expect(start.ids('jobs')).toEqual([])
    expect(start.ids('users')).toEqual(['usr-admin'])
    const reply = await admin.change({ collection: 'users', id: 'usr-pm', value: { id: 'usr-pm', name: 'Pat Example', email: 'pat@desertcivil.example', role: 'Project Manager', title: '', active: true } })
    expect(reply.body).toMatchObject({ applied: 1, rejected: [] })
  })
  it('refuses a bad ID, email, or time zone', () => {
    expect(() => newTenant({ ...input, id: 'Desert Civil' })).toThrow('Company ID')
    expect(() => newTenant({ ...input, adminEmail: 'sam' })).toThrow('email')
    expect(() => newTenant({ ...input, timezone: 'Mars/Base' })).toThrow('time zone')
  })
})
