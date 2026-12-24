import { beforeAll, describe, expect, it } from 'vitest'
import { defaultRbac } from '../src/shared/lib/rbac'
import type { Capability } from '../src/shared/typesOps'
import type { UserRole } from '../src/shared/types'
import { createWorld, newFlag, newTimecard, newVoice, uid, type Client, type World } from './helpers'

let world: World
let admin: Client, pm: Client, sup: Client, boss: Client, worker: Client, other: Client
beforeAll(async () => {
  world = await createWorld()
  ;[admin, pm, sup, boss, worker, other] = await Promise.all((['admin', 'pm', 'super', 'boss', 'worker', 'worker2'] as const).map((who) => world.login('sonoran', who)))
})

const setRbac = async (role: UserRole, change: (caps: Capability[]) => Capability[]) => {
  const rbac = defaultRbac()
  rbac[role] = change(rbac[role])
  expect((await admin.change({ collection: 'settings', id: 'rbac', value: rbac })).body.rejected).toEqual([])
}
const only = (reply: { body: any }) => reply.body.rejected[0]?.code

describe('hidden numbers', () => {
  it('masks pay, cost, and margin by role', async () => {
    const seen = async (client: Client) => {
      const pull = await client.pull()
      const job = pull.find('jobs', 'job-marana') as any
      return { masked: pull.masked, contract: job?.contractValue, budget: job?.costCodes[0]?.budgetCost, wage: (pull.find('laborClasses', 'lc-fm') as any)?.baseRate, estimates: pull.ids('estimates').length }
    }
    expect(await seen(worker)).toEqual({ masked: ['pay', 'margin', 'cost'], contract: null, budget: null, wage: null, estimates: 0 })
    expect(await seen(boss)).toMatchObject({ contract: null, budget: null, wage: null })
    const superView = await seen(sup)
    expect(superView.contract).toBeNull()
    expect(superView.budget).toBeGreaterThan(0)
    expect((await seen(pm)).contract).toBeGreaterThan(0)
    expect((await seen(pm)).wage).toBeGreaterThan(0)
  })

  it('ignores a masked field on the way back in', async () => {
    const before = (await admin.pull()).find('jobs', 'job-marana') as any
    await setRbac('Superintendent', (caps) => [...caps, 'do.jobs'])
    const theirs = (await sup.pull()).find('jobs', 'job-marana') as any
    expect(theirs.contractValue).toBeNull()
    const saved = await sup.change({ collection: 'jobs', id: 'job-marana', value: { ...theirs, name: 'Renamed by the super', contractValue: 1 } })
    expect(saved.body.rejected).toEqual([])
    const after = (await admin.pull()).find('jobs', 'job-marana') as any
    expect(after.name).toBe('Renamed by the super')
    expect(after.contractValue).toBe(before.contractValue)
    await setRbac('Superintendent', (caps) => caps)
  })

  it('prices a worker’s timecard from the rate book, whatever they send', async () => {
    const id = uid('tc')
    const posted = await worker.change({ collection: 'timecards', id, value: newTimecard(id, 'emp-mateo', {}, { laborRate: 500 }) })
    expect(posted.body.rejected).toEqual([])
    const line = ((await admin.pull()).find('timecards', id) as any).lines[0]
    const rate = ((await admin.pull()).find('laborClasses', 'lc-lab') as any).baseRate
    expect(line.laborRate).toBe(rate)
  })
})

describe('who may write', () => {
  it('lets a worker move only the status of their own crew’s task', async () => {
    const task = (await worker.pull()).find('tasks', 'tk-lat5') as any
    expect((await worker.change({ collection: 'tasks', id: 'tk-lat5', value: { ...task, status: 'done', finishedAt: new Date().toISOString() } })).body.applied).toBe(1)
    expect(only(await worker.change({ collection: 'tasks', id: 'tk-lat5', value: { ...task, hours: 1 } }))).toBe('field_forbidden')
    expect(only(await worker.change({ collection: 'tasks', id: uid('tk'), value: { ...task, id: 'zz' } }))).toBeTruthy()
    const elsewhere = (await admin.pull()).raw.find((row: any) => row.collection === 'tasks' && row.value.crewId !== task.crewId).value
    expect(only(await worker.change({ collection: 'tasks', id: elsewhere.id, value: { ...elsewhere, status: 'done' } }))).toBe('forbidden')
  })

  it('refuses hours for somebody else, and every office record', async () => {
    const id = uid('tc')
    expect(only(await worker.change({ collection: 'timecards', id, value: newTimecard(id, 'emp-lab2') }))).toBe('forbidden')
    const order = { id: 'pco-x', jobId: 'job-marana', number: 'PCO-1', title: 'x', costCodeId: '', amount: 1, status: 'Approved', tm: false, notes: '' }
    expect(only(await boss.change({ collection: 'changeOrders', id: 'pco-x', value: order }))).toBe('forbidden')
    expect(only(await boss.change({ collection: 'laborClasses', id: 'lc-fm', op: 'delete' }))).toBe('forbidden')
    expect(only(await pm.change({ collection: 'settings', id: 'rbac', value: defaultRbac() }))).toBe('forbidden')
    expect((await boss.put('/v1/usage/caps', { dailyUsd: 1, monthlyUsd: 1, softAlertPct: 70, hardAlertPct: 90 })).status).toBe(403)
  })

  it('keeps at least one administrator', async () => {
    const owner = (await admin.pull()).find('users', 'usr-owner') as any
    expect(only(await admin.change({ collection: 'users', id: 'usr-owner', value: { ...owner, role: 'Day Worker' } }))).toBe('last_admin')
  })

  it('cuts off a deactivated person at once', async () => {
    const user = (await admin.pull()).find('users', 'usr-wk2') as any
    expect((await other.get('/v1/me')).status).toBe(200)
    await admin.change({ collection: 'users', id: 'usr-wk2', value: { ...user, active: false } })
    expect((await other.get('/v1/me')).status).toBe(401)
    await admin.change({ collection: 'users', id: 'usr-wk2', value: user })
  })
})

describe('quality flags', () => {
  it('can be raised by anyone, under their real name, and moved only by a site boss or higher', async () => {
    const id = uid('fg')
    expect((await worker.change({ collection: 'flags', id, value: newFlag(id, { reportedBy: 'Somebody Else', reportedRole: 'Admin' }) })).body.applied).toBe(1)
    const flag = (await boss.pull()).find('flags', id) as any
    expect(flag).toMatchObject({ reportedBy: 'Mateo Delgado', reportedRole: 'Day Worker', status: 'new' })
    const step = { at: new Date().toISOString(), by: 'x', status: 'fixed', note: '' }
    expect(only(await worker.change({ collection: 'flags', id, value: { ...flag, status: 'fixed', history: [...flag.history, step] } }))).toBe('field_forbidden')
    expect((await boss.change({ collection: 'flags', id, value: { ...flag, status: 'fixed', history: [...flag.history, step] } })).body.applied).toBe(1)
    expect(only(await boss.change({ collection: 'flags', id, value: { ...flag, detail: 'Never happened' } }))).toBeTruthy()
    expect(only(await admin.change({ collection: 'flags', id, op: 'delete' }))).toBe('append_only')
  })

  it('cannot be switched off for a role', async () => {
    await setRbac('Day Worker', () => ['page.myday'])
    const id = uid('fg')
    expect((await worker.change({ collection: 'flags', id, value: newFlag(id) })).body.applied).toBe(1)
    await setRbac('Day Worker', (caps) => caps)
  })
})

describe('transparency switches', () => {
  it('open the lookahead to workers on the server and close it again', async () => {
    const later = async () => {
      const pull = await worker.pull()
      return pull.raw.filter((row: any) => row.collection === 'tasks' && row.value.crewId !== 'crew-pipe').length
    }
    await setRbac('Day Worker', (caps) => caps.filter((cap) => !cap.startsWith('view.')))
    expect(await later()).toBe(0)
    const plain = (await worker.pull()).find('jobs', 'job-marana') as any
    expect(plain.owner).toBeNull()
    await setRbac('Day Worker', (caps) => [...caps, 'view.lookahead', 'view.crews'])
    expect(await later()).toBeGreaterThan(0)
    const open = (await worker.pull()).find('jobs', 'job-marana') as any
    expect(open.owner).toBeTruthy()
    // Seeing more of the job never means seeing pay or margin.
    expect(open.contractValue).toBeNull()
    await setRbac('Day Worker', (caps) => caps)
    expect(await later()).toBe(0)
  })

  it('gate higher-tier briefings and strip dollars from them', async () => {
    expect((await worker.post('/v1/briefings/generate', { harnessId: 'pm', cadence: 'x' })).status).toBe(403)
    await setRbac('Day Worker', (caps) => [...caps, 'view.lookahead'])
    const brief = await worker.post('/v1/briefings/generate', { harnessId: 'super', cadence: 'x' })
    expect(brief.status).toBe(200)
    expect(JSON.stringify(brief.body.lines)).not.toMatch(/\$\d/)
    await setRbac('Day Worker', (caps) => caps)
  })
})

describe('voice evidence', () => {
  it('can be added to and never rewritten', async () => {
    const id = uid('vx')
    await boss.change({ collection: 'voiceLog', id, value: newVoice(id) })
    const held = (await boss.pull()).find('voiceLog', id) as any
    expect(only(await boss.change({ collection: 'voiceLog', id, value: { ...held, rawTranscript: 'Something nicer' } }))).toBe('append_only')
    expect(only(await admin.change({ collection: 'voiceLog', id, op: 'delete' }))).toBe('append_only')
    const decision = { at: new Date().toISOString(), by: 'somebody', fieldId: 'f1', status: 'dismissed', values: {} }
    expect((await boss.change({ collection: 'voiceLog', id, value: { ...held, decisions: [decision] } })).body.rejected).toEqual([])
    const after = (await boss.pull()).find('voiceLog', id) as any
    expect(after.decisions[0].by).toBe('Marisol Vega')
    expect(only(await boss.change({ collection: 'voiceLog', id, value: { ...after, decisions: [{ ...after.decisions[0], status: 'accepted' }] } }))).toBe('append_only')
  })

  it('cannot become a change order without a recorded approval', async () => {
    const id = uid('vx')
    await boss.change({ collection: 'voiceLog', id, value: newVoice(id) })
    const order = (orderId: string) => ({ id: orderId, jobId: 'job-marana', number: 'PCO-30', title: 'Unmarked utility', costCodeId: '', amount: 900, status: 'Draft', tm: true, notes: '', voiceId: id })
    expect(only(await pm.change({ collection: 'changeOrders', id: 'pco-a', value: order('pco-a') }))).toBe('approval_required')
    const held = (await pm.pull()).find('voiceLog', id) as any
    const decision = { at: new Date().toISOString(), by: '', fieldId: 'f1', status: 'accepted', values: held.distilledFields[0].values }
    const both = await pm.change({ collection: 'changeOrders', id: 'pco-b', value: order('pco-b') }, { collection: 'voiceLog', id, value: { ...held, decisions: [decision] } })
    expect(both.body).toMatchObject({ applied: 2, rejected: [] })
    const { rows } = await world.db.tenant('sonoran', (sql) => sql.query('SELECT approver_role FROM approvals WHERE voice_id = $1', [id]))
    expect(rows).toEqual([{ approver_role: 'Project Manager' }])
  })
})
