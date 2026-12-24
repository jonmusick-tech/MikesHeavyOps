import { describe, expect, it } from 'vitest'
import { createSeedState } from '../src/data/seed'
import type { WorkspaceRecord } from '../src/services/adapters/gateway'
import { applyRecords, diffStates, isArrival, stateFromRecords, toRows } from '../src/services/remoteStore'

const state = createSeedState()
const user = { id: 'u1', name: 'A', role: 'Site Boss' as const, tenantId: 't', tenantName: 'T', employeeId: 'emp-marisol' }

describe('record sync', () => {
  it('sends only what changed', () => {
    expect(diffStates(state, state)).toEqual([])
    const next = { ...state, tasks: state.tasks.map((row) => (row.id === 'tk-lat5' ? { ...row, delayHrs: 3 } : row)), savings: [] }
    expect(diffStates(state, next).map((row) => `${row.collection}/${row.id}/${row.op}`)).toEqual(['tasks/tk-lat5/upsert', 'savings/sv-1/delete'])
  })
  it('keeps personal view state off the wire', () => {
    expect(diffStates(state, { ...state, activeJobId: 'x', workerLang: 'es', previewRole: 'Admin' })).toEqual([])
  })
  it('rebuilds the same workspace from records', () => {
    const empty = stateFromRecords([], user)
    const records: WorkspaceRecord[] = diffStates(empty, state).filter((row) => row.op === 'upsert').map((row) => ({ collection: row.collection, id: row.id, value: row.value, version: 1, deleted: false }))
    const back = stateFromRecords(records, user)
    expect(back.tasks).toEqual(state.tasks)
    expect(back.rateBook).toEqual(state.rateBook)
    expect(back.jobs).toEqual(state.jobs)
    expect(back.voiceLog).toEqual(state.voiceLog)
    expect(back.company).toEqual(state.company)
    expect(back.previewRole).toBe('Site Boss')
  })
  it('survives masked numbers without NaN', () => {
    const job = JSON.parse(JSON.stringify(state.jobs[0])) as Record<string, unknown>
    delete job.contractValue
    for (const code of job.costCodes as Record<string, unknown>[]) delete code.budgetCost
    const back = stateFromRecords([{ collection: 'jobs', id: 'job-i10', value: job, version: 1, deleted: false }, { collection: 'laborClasses', id: 'lc-fm', value: { id: 'lc-fm', code: 'L-FM', name: 'Foreman' }, version: 1, deleted: false }], user)
    expect(back.jobs[0].contractValue).toBe(0)
    expect(back.jobs[0].costCodes[0].budgetCost).toBe(0)
    expect(back.rateBook.laborClasses[0].baseRate).toBe(0)
  })
  it('folds in other people’s changes without sending them back', () => {
    const lateral = state.tasks.find((row) => row.id === 'tk-lat5')!
    const rows = toRows([
      { collection: 'tasks', id: 'tk-lat5', value: { ...lateral, delayHrs: 4 }, version: 2, deleted: false },
      { collection: 'tasks', id: 'tk-new', value: { ...lateral, id: 'tk-new' }, version: 3, deleted: false },
      { collection: 'savings', id: 'sv-1', value: null, version: 4, deleted: true },
      { collection: 'settings', id: 'company', value: { ...state.company, name: 'Renamed Co' }, version: 5, deleted: false },
    ] as WorkspaceRecord[])
    const shown = applyRecords(state, rows)
    expect(shown.tasks.find((row) => row.id === 'tk-lat5')?.delayHrs).toBe(4)
    expect(shown.tasks.at(-1)?.id).toBe('tk-new')
    expect(shown.savings.some((row) => row.id === 'sv-1')).toBe(false)
    expect(shown.company.name).toBe('Renamed Co')
    const arrivals = new Map(rows.map((row) => [`${row.collection}/${row.id}`, row]))
    const echoed = (next: typeof state) => diffStates(state, next).filter((row) => !isArrival(row, arrivals.get(`${row.collection}/${row.id}`))).map((row) => row.id)
    expect(echoed(shown)).toEqual([])
    const edited = { ...shown, company: { ...shown.company, city: 'Mesa' }, tasks: shown.tasks.map((row) => (row.id === 'tk-lat5' ? { ...row, delayHrs: 6 } : row)) }
    expect(echoed(edited)).toEqual(['tk-lat5', 'company'])
  })
  it('signs notes as the person signed in, and leaves hidden amounts in voice records alone', () => {
    const [first, ...rest] = state.users
    const me = rest.find((row) => row.role === first.role) ?? { ...first, id: 'usr-me', name: 'Me' }
    const record = { id: 'vx-1', distilledFields: [{ id: 'f1', kind: 'change-order', values: { amount: null } }], decisions: [] }
    const back = stateFromRecords(
      [first, me].map((value): WorkspaceRecord => ({ collection: 'users', id: value.id, value, version: 1, deleted: false })).concat({ collection: 'voiceLog', id: 'vx-1', value: record, version: 1, deleted: false }),
      { ...user, id: me.id },
    )
    expect(back.users[0].id).toBe(me.id)
    expect(back.voiceLog[0].distilledFields[0].values.amount).toBeNull()
  })
})
