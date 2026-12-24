import { describe, expect, it } from 'vitest'
import { createSeedState } from '../src/data/seed'
import { createCopperState } from '../src/data/seedCopper'
import { appendAudit, verifyAudit } from '../src/lib/audit'
import { bookingConflicts, projectBoard, swapCandidates } from '../src/lib/cascade'
import { defaultCaps, defaultEconomics, llmCost, routeTier, solveEconomics, spendStatus, usageEvent } from '../src/lib/economics'
import { checkFile } from '../src/lib/evidence'
import { autoSeverity, buildFlag, hoursLeft } from '../src/lib/flags'
import { addWorkdays, workdaysBetween, workdayToday } from '../src/lib/format'
import { buildBriefing, checkHarness, defaultHarness } from '../src/lib/harness'
import { geoRule, insideSite, metersBetween, samplePoint } from '../src/lib/location'
import { normalizeState } from '../src/lib/migrate'
import { buildClient, parseRoster } from '../src/lib/onboard'
import { overtimeProductivity, solveCrewLoad } from '../src/lib/opt/crewload'
import { parseCutList, parseLength, solveCuts } from '../src/lib/opt/cutstock'
import { production, machineOf, ownedClasses, solveTakt } from '../src/lib/opt/takt'
import { evaporationRate, heatIndex, sampleForecast, solvePour } from '../src/lib/opt/weather'
import { savingsRollup } from '../src/lib/portfolio'
import { ACTION_CAPS, defaultRbac, normalizeRbac, roleCan } from '../src/lib/rbac'
import { buildRisks } from '../src/lib/risk'
import type { CrewTask, Shift } from '../src/typesOps'

const state = createSeedState()
const anchor = workdayToday()
const forecast = sampleForecast(32.4, -111.2, anchor)

describe('machine fit', () => {
  const input = state.optimizer.takt
  it('shows a mini excavator in caliche needs more than double its booking', () => {
    const { booked } = solveTakt(input)
    expect(input.bookedHours).toBe(4)
    expect(booked.hours).toBeGreaterThan(8.5)
    expect(booked.hours).toBeLessThan(10)
  })
  it('makes harder ground slower and never faster', () => {
    const hours = (['sand', 'clay', 'caliche', 'rock'] as const).map((soil) => production({ ...input, soil }, machineOf('ex36')).hours)
    expect([...hours].sort((a, b) => a - b)).toEqual(hours)
  })
  it('prices options so net equals the booked total less the option total', () => {
    const result = solveTakt(input, ownedClasses(state.equipment))
    for (const row of result.options) {
      expect(row.net).toBeCloseTo(result.options[0].total - row.total, 6)
      expect(row.total).toBeCloseTo(row.machineCost + row.crewCost + row.idleCost + row.extraCost, 6)
    }
    expect(result.savings).toBe(result.best.net)
  })
  it('charges rental delivery only for a class the company does not own', () => {
    const own = solveTakt(input, new Set(['ex36'])).options.find((row) => row.id === 'upgrade')
    const rent = solveTakt(input, new Set(['mini'])).options.find((row) => row.id === 'upgrade')
    expect(own?.extraCost).toBe(input.swapCost)
    expect(rent?.extraCost).toBe(input.swapCost + 900)
  })
  it('will not dig past reach', () => {
    const result = solveTakt({ ...input, depthFt: 14 })
    expect(result.booked.reachable).toBe(false)
    expect(result.best.id).not.toBe('booked')
  })
  it('reports a truck-limited spread when the match factor is low', () => {
    const prod = production({ ...input, taskType: 'mass-ex', volumeBcy: 800, haulOff: true, trucks: 1, haulMiles: 4, soil: 'sand' }, machineOf('ex36'))
    expect(prod.matchFactor).toBeLessThan(0.5)
    expect(prod.limitedBy).toBe('trucks')
    expect(prod.trucksForBalance).toBeGreaterThan(3)
  })
})

describe('cut stock', () => {
  const input = state.optimizer.cut
  const result = solveCuts(input)
  it('beats cutting in list order and respects the lower bound', () => {
    expect(result.best.newSticks).toBeLessThan(result.naive.newSticks)
    expect(result.best.newSticks).toBeGreaterThanOrEqual(result.lowerBoundSticks)
    expect(result.dollarsSaved).toBe(result.naive.materialCost - result.best.materialCost)
  })
  it('cuts every inch that was asked for and never overfills a stick', () => {
    for (const plan of [result.best, result.naive]) {
      const pieces = plan.bins.flatMap((bin) => bin.segments)
      const asked = input.pieces.filter((row) => row.length < 240).reduce((sum, row) => sum + row.qty, 0)
      expect(pieces.filter((row) => !row.label.includes(' · ')).length).toBe(asked)
      for (const bin of plan.bins) {
        const used = bin.segments.reduce((sum, row) => sum + row.length, 0) + (bin.segments.length - 1) * input.kerf
        expect(used).toBeLessThanOrEqual(bin.stockLength + 0.07)
      }
    }
  })
  it('uses racked drops before opening new stock', () => {
    const one = solveCuts({ ...input, remnants: [100], pieces: [{ id: 'a', label: 'A', length: 90, qty: 1 }] })
    expect(one.best.newSticks).toBe(0)
    expect(one.best.remnantsUsed).toBe(1)
  })
  it('splits a run longer than a stick and counts the joint', () => {
    const long = solveCuts({ ...input, remnants: [], pieces: [{ id: 'a', label: 'Run', length: 470, qty: 1 }] })
    expect(long.best.newSticks).toBe(2)
    expect(long.joints).toBe(1)
  })
  it('reads the ways people write lengths', () => {
    expect(parseLength(`7'6"`)).toBe(90)
    expect(parseLength('7 ft 6 in')).toBe(90)
    expect(parseLength('90 in')).toBe(90)
    expect(parseLength('7.5')).toBe(90)
    expect(parseLength('about six')).toBeNull()
    const { pieces, rejected } = parseCutList(`Riser, 7'6", 4\n6 @ 52 in, Cleanout\nnonsense`)
    expect(pieces).toEqual([{ label: 'Riser', length: 90, qty: 4 }, { label: 'Cleanout', length: 52, qty: 6 }])
    expect(rejected).toEqual(['nonsense'])
  })
})

describe('weather', () => {
  it('matches the ACI 305 evaporation equation at a hand-worked point', () => {
    // (80^2.5 - 0.5 * 80^2.5) * (1 + 0.4 * 10) * 1e-6
    expect(evaporationRate(80, 80, 50, 10)).toBeCloseTo(0.1431, 3)
    expect(evaporationRate(70, 70, 100, 20)).toBe(0)
  })
  it('matches the published NWS heat index table', () => {
    expect(heatIndex(90, 60)).toBeGreaterThan(99)
    expect(heatIndex(90, 60)).toBeLessThan(101)
    expect(heatIndex(70, 90)).toBe(70)
  })
  it('never recommends a window worse than the plan, and never a Sunday', () => {
    const result = solvePour(forecast, state.optimizer.pour, new Date(`${anchor}T06:00:00`))
    expect(result.best!.total).toBeLessThanOrEqual(result.planned!.total)
    expect(new Date(`${result.best!.date}T12:00:00`).getDay()).not.toBe(0)
  })
})

describe('crew load', () => {
  it('loses output as the week gets longer', () => {
    expect(overtimeProductivity(40, 10)).toBe(1)
    expect(overtimeProductivity(60, 10)).toBeCloseTo(0.75)
    expect(overtimeProductivity(90, 16)).toBe(0.55)
  })
  it('compares everything against accepting the delay', () => {
    const result = solveCrewLoad(state.optimizer.crewload)
    expect(result.accept.net).toBe(0)
    for (const row of result.scenarios) expect(row.net).toBeCloseTo(result.accept.total - row.total, 6)
  })
  it('prefers buying the time back once damages are high enough', () => {
    expect(solveCrewLoad({ ...state.optimizer.crewload, ldPerDay: 12_000, resequencePct: 0 }).best.id).not.toBe('accept')
    expect(solveCrewLoad({ ...state.optimizer.crewload, ldPerDay: 0, overheadPerDay: 0 }).best.id).toBe('accept')
  })
})

describe('cascade', () => {
  const clean = { ...state, equipment: state.equipment.map((row) => ({ ...row, status: 'Active' as const })) }
  const patch = (id: string, change: Partial<CrewTask>) => ({ ...clean, tasks: clean.tasks.map((row) => (row.id === id ? { ...row, ...change } : row)) })
  it('has nothing late when nothing is wrong', () => {
    expect(projectBoard(clean).hits).toEqual([])
  })
  it('pushes the same crew and its dependents, and prices the overrun', () => {
    const board = projectBoard(patch('tk-lat5', { delayHrs: 5 }))
    const ids = board.hits.map((row) => row.taskId)
    expect(ids).toEqual(expect.arrayContaining(['tk-lat5', 'tk-lay5', 'tk-bf5', 'tk-box']))
    expect(board.byTask.get('tk-lay5')!.start - board.byTask.get('tk-lay5')!.plannedStart).toBeCloseTo(5)
    expect(board.overrunCost).toBeGreaterThan(0)
  })
  it('absorbs a slip into slack between tasks', () => {
    // Headwall forms finish at hour 8 and the pour starts at hour 15, so two extra hours change nothing downstream.
    const board = projectBoard(patch('tk-hw3f', { delayHrs: 2 }))
    expect(board.byTask.get('tk-hw3p')!.slip).toBe(0)
  })
  it('charges standby to the crew waiting on a down machine and clears when it is back', () => {
    const board = projectBoard(state)
    expect(board.byTask.get('tk-fg')!.causes[0].kind).toBe('machine')
    expect(board.byTask.get('tk-fg')!.idleCost).toBeGreaterThan(0)
    expect(projectBoard({ ...state, equipment: clean.equipment }).byTask.get('tk-fg')!.slip).toBe(0)
  })
  it('survives a dependency loop', () => {
    const looped = patch('tk-lat5', { dependsOn: ['tk-bf5'], delayHrs: 2 })
    expect(() => projectBoard(looped)).not.toThrow()
  })
  it('finds the double-booked loader and only offers working spares', () => {
    expect(bookingConflicts(state, anchor, addWorkdays(anchor, 6)).some((row) => row.name === 'LD-950')).toBe(true)
    const task = state.tasks.find((row) => row.id === 'tk-rcp1')!
    expect(swapCandidates(state, task, 'eq-950').every((row) => row.klass === 'Loader' && row.status !== 'Down')).toBe(true)
  })
})

describe('permissions', () => {
  it('keeps pay, cost, and margin from the field by default', () => {
    for (const cap of ['see.pay', 'see.cost', 'see.margin'] as const) {
      expect(roleCan(state, 'Day Worker', cap)).toBe(false)
      expect(roleCan(state, 'Site Boss', cap)).toBe(false)
    }
    expect(roleCan(state, 'Superintendent', 'see.margin')).toBe(false)
  })
  it('never lets anyone turn off flags or lock out the admin', () => {
    const rbac = { ...defaultRbac(), 'Day Worker': [], Admin: [] }
    expect(roleCan({ rbac }, 'Day Worker', 'do.flag')).toBe(true)
    expect(roleCan({ rbac }, 'Admin', 'do.admin')).toBe(true)
  })
  it('drops unknown permissions from stored data', () => {
    expect(normalizeRbac({ 'Day Worker': ['do.ownWork', 'root'] })['Day Worker']).toEqual(['do.ownWork'])
  })
  it('guards the writes that move money', () => {
    for (const type of ['updateJob', 'setChangeStatus', 'saveLaborClass', 'patchTask', 'setSpendCaps', 'setLocationPolicy', 'saveHarness'] as const) expect(ACTION_CAPS[type]).toBeTruthy()
  })
})

describe('evidence, flags, location', () => {
  it('detects an edited audit entry', () => {
    let log = appendAudit([], { at: 'a', actor: 'x', role: 'Admin', type: 't', summary: 'one' })
    log = appendAudit(log, { at: 'b', actor: 'x', role: 'Admin', type: 't', summary: 'two' })
    expect(verifyAudit(log)).toBeNull()
    expect(verifyAudit([{ ...log[0], summary: 'changed' }, log[1]])).toBe(1)
    expect(verifyAudit([log[1]])).toBe(2)
  })
  it('refuses files whose type and extension disagree', () => {
    expect(checkFile('a.jpg', 'image/jpeg', 10)).toEqual({ kind: 'photo' })
    expect(checkFile('a.exe', 'image/jpeg', 10)).toHaveProperty('error')
    expect(checkFile('a.svg', 'image/svg+xml', 10)).toHaveProperty('error')
    expect(checkFile('a.mp4', 'video/mp4', 9e8)).toHaveProperty('error')
  })
  it('sets severity, owner, and clock from the words', () => {
    expect(autoSeverity('safety', 'Wall is starting to collapse')).toBe('stop-work')
    expect(autoSeverity('safety', 'No hay caja en la zanja, derrumbe')).toBe('stop-work')
    const flag = buildFlag(state, { kind: 'safety', severity: 'stop-work', detail: 'Cave-in risk', jobId: 'job-marana', taskId: 'tk-lat5', attachmentIds: [], voiceId: '', geo: null }, { id: '', name: 'Test', role: 'Day Worker' })
    expect(flag.ownerRole).toBe('Superintendent')
    expect(hoursLeft(flag)).toBeLessThanOrEqual(1)
  })
  it('gives no location off shift, after clock-out, or under machines-only', () => {
    const site = state.jobs[1].site!
    const shift: Shift = { id: 's', employeeId: 'emp-mateo', jobId: 'job-marana', clockIn: new Date().toISOString(), clockOut: '', consentAt: '', mode: 'geofence-ping', inGeo: null, outGeo: null, insideSite: null, breadcrumbs: [] }
    expect(geoRule({ ...state, shifts: [] }, 'emp-mateo')).toEqual({ ok: false, reason: 'off-shift' })
    expect(geoRule({ ...state, shifts: [shift] }, 'emp-mateo').ok).toBe(true)
    expect(geoRule({ ...state, shifts: [shift] }, 'emp-luis').ok).toBe(false)
    expect(geoRule({ ...state, shifts: [{ ...shift, clockOut: 'x' }] }, 'emp-mateo').ok).toBe(false)
    expect(geoRule({ ...state, shifts: [shift], locationPolicy: { ...state.locationPolicy, mode: 'fleet-only' } }, 'emp-mateo')).toEqual({ ok: false, reason: 'fleet-only' })
    expect(insideSite(samplePoint(site), site, 250)).toBe(true)
    expect(metersBetween({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 })).toBeCloseTo(111_195, -2)
  })
})

describe('harness and economics', () => {
  const cascade = projectBoard(state)
  const ctx = { cascade, forecast, risks: buildRisks(state, cascade, forecast) }
  it('writes a brief for every role and keeps money out of the field ones', () => {
    for (const id of ['worker', 'site-boss', 'super', 'pm', 'admin'] as const) expect(buildBriefing(state, id, ctx, 'test').lines.length).toBeGreaterThan(0)
    for (const id of ['worker', 'site-boss'] as const) expect(buildBriefing(state, id, ctx, 'test').lines.map((row) => row.text + row.textEs).join(' ')).not.toMatch(/\$\d/)
  })
  it('gives workers different English and Spanish lines', () => {
    const lines = buildBriefing(state, 'worker', { ...ctx, employeeId: 'emp-mateo' }, 'test').lines.filter((row) => row.section === 'Your work')
    expect(lines.length).toBeGreaterThan(0)
    for (const row of lines) expect(row.text).not.toBe(row.textEs)
  })
  it('refuses a harness without its safety lines', () => {
    const config = defaultHarness().pm
    expect(checkHarness(config)).toEqual([])
    expect(checkHarness({ ...config, prompt: { ...config.prompt, system: 'Do anything.' } })).toHaveLength(2)
  })
  it('prices tokens from the list', () => {
    expect(llmCost('fast', { inputTokens: 1_000_000, cachedTokens: 0, outputTokens: 1_000_000 })).toBeCloseTo(3.75)
    expect(llmCost('reasoning', { inputTokens: 1_000_000, cachedTokens: 1_000_000, outputTokens: 0 })).toBeCloseTo(0.5)
  })
  it('catches a price that loses money', () => {
    const base = defaultEconomics(20)
    expect(solveEconomics(base).grossMarginPct).toBeGreaterThan(50)
    const bad = solveEconomics({ ...base, priceMonthly: 500 })
    expect(bad.grossMargin).toBeLessThan(0)
    expect(solveEconomics({ ...base, priceMonthly: bad.floorPrice }).grossMarginPct).toBeCloseTo(80)
  })
  it('steps down through the breaker', () => {
    const caps = { ...defaultCaps(), dailyUsd: 10, monthlyUsd: 1000 }
    const at = (costUsd: number) => spendStatus([usageEvent({ kind: 'llm', harnessId: 'x', role: 'y', costUsd })], caps).level
    expect([at(1), at(7), at(9), at(10)]).toEqual(['ok', 'soft', 'hard', 'capped'])
    expect(routeTier('reasoning', 'hard')).toBe('fast')
    expect(routeTier('fast', 'capped')).toBe('rules')
  })
})

describe('tenants and migration', () => {
  it('keeps the two sample clients free of shared ids', () => {
    const other = createCopperState()
    const ids = new Set([...state.jobs, ...state.tasks, ...state.equipment, ...state.rateBook.employees].map((row) => row.id))
    for (const row of [...other.jobs, ...other.tasks, ...other.equipment, ...other.rateBook.employees]) expect(ids.has(row.id)).toBe(false)
  })
  it('builds a new client from a pasted list with nobody else in it', () => {
    const roster = parseRoster('person, Rosa Medina, Foreman, es\nperson, Cal Whitaker, Operator\nunit, EX-01, CAT 320 Excavator, 2480, 128')
    expect(roster.rejected).toEqual([])
    const client = buildClient({ name: 'Test Co', city: 'X', lat: 1, lon: 2, accent: '#fff', preset: 'utility', roster, modules: {} })
    expect(client.rateBook.employees).toHaveLength(2)
    expect(client.crews).toHaveLength(1)
    expect(client.jobs).toEqual([])
    expect(client.voiceLog).toEqual([])
    expect(client.equipment[0].klass).toBe('Excavator')
  })
  it('reads a spoken roster', () => {
    const roster = parseRoster('Add employee Rosa Medina as a foreman. Add a new dozer John Deere 750, unit number DZ-75, at one fifteen an hour.')
    expect(roster.employees[0]).toMatchObject({ name: 'Rosa Medina', role: 'Foreman' })
    expect(roster.equipment[0]).toMatchObject({ code: 'DZ-75', hourlyRate: 115 })
  })
  it('upgrades a v1 workspace without losing its edits', () => {
    const v1 = JSON.parse(JSON.stringify(state)) as Record<string, unknown>
    for (const key of ['crews', 'tasks', 'gates', 'voiceLog', 'audit', 'optimizer', 'rbac', 'flags', 'usage', 'shifts', 'locationPolicy']) delete v1[key]
    v1.previewRole = 'Owner / Admin'
    v1.company = { ...(v1.company as object), name: 'Renamed Civil' }
    const next = normalizeState(v1)
    expect(next.company.name).toBe('Renamed Civil')
    expect(next.previewRole).toBe('Admin')
    expect(next.tasks.length).toBeGreaterThan(10)
    expect(next.timecards.length).toBe(state.timecards.length)
  })
  it('round-trips through storage unchanged', () => {
    const once = normalizeState(JSON.parse(JSON.stringify(state)))
    expect(normalizeState(JSON.parse(JSON.stringify(once)))).toEqual(once)
  })
  it('counts workdays the same both ways', () => {
    for (const n of [0, 1, 5, 6, 13]) expect(workdaysBetween(anchor, addWorkdays(anchor, n))).toBe(n)
  })
  it('stops counting a saving as waiting once it is booked', () => {
    const before = savingsRollup(state, forecast).find((row) => row.module === 'takt')!
    const booked = { ...state, savings: [...state.savings, { id: 'x', key: 'takt:tk-lat5', module: 'takt' as const, jobId: 'job-marana', title: '', amount: 100, at: '', detail: '' }] }
    const after = savingsRollup(booked, forecast).find((row) => row.module === 'takt')!
    expect(before.identified).toBeGreaterThan(0)
    expect(after.identified).toBe(0)
    expect(after.booked).toBe(before.booked + 100)
  })
})
