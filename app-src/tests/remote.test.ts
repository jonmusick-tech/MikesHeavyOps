import { describe, expect, it } from 'vitest'
import { createSeedState } from '../src/data/seed'
import type { WorkspaceRecord } from '../src/services/adapters/gateway'
import { diffStates, stateFromRecords } from '../src/services/remoteStore'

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
})
