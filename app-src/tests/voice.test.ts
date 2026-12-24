import { describe, expect, it } from 'vitest'
import { createSeedState } from '../src/data/seed'
import { createCopperState } from '../src/data/seedCopper'
import { applyField, currentValues, pendingFlags } from '../src/lib/voice/apply'
import { demoScripts } from '../src/lib/voice/demos'
import { distill } from '../src/lib/voice/distill'
import { findNumbers, soundsLike } from '../src/lib/voice/numbers'
import { buildVoiceRecord } from '../src/lib/voice/record'
import type { AppState } from '../src/types'

const state = createSeedState()
const boss = 'emp-marisol'
const run = (transcript: string, taskId = '', on: AppState = state) => distill({ transcript, state: on, jobId: on.jobs[1]?.id ?? '', taskId, authorId: on.crews.find((row) => row.id === 'crew-pipe')?.foremanId ?? boss })
const kinds = (transcript: string, taskId = '') => run(transcript, taskId).fields.map((row) => row.kind)

describe('numbers', () => {
  const values = (text: string) => findNumbers(text).map((row) => row.value)
  it('reads English and Spanish number words', () => {
    expect(values('four hours and fifteen yards')).toEqual([4, 15])
    expect(values('two and a half hours')).toEqual([2.5])
    expect(values('thirty one hundred')).toEqual([3100])
    expect(values('one point four million')).toEqual([1_400_000])
    expect(values('one sixty an hour')).toEqual([160])
    expect(values('three thirty six')).toEqual([336])
    expect(values('ciento cuarenta y dos pies')).toEqual([142])
    expect(values('cuatro mil doscientas horas')).toEqual([4200])
    expect(values('a hundred and twenty feet')).toEqual([120])
    expect(values('two hundred')).toEqual([200])
  })
  it('does not mistake "once" and "one of" for numbers', () => {
    expect(values('once we get in there, one of the guys')).toEqual([])
  })
  it('knows which numbers get confused', () => {
    expect(soundsLike(15, false)).toBe(50)
    expect(soundsLike(50, false)).toBe(15)
    expect(soundsLike(40, false)).toBe(14)
    expect(soundsLike(60, true)).toBe(70)
    expect(soundsLike(22, false)).toBeNull()
  })
})

describe('scripted notes', () => {
  for (const [name, on] of [['Sonoran', state], ['Copper', createCopperState()]] as const) {
    it(`all distill for ${name}`, () => {
      const crew = on.crews.find((row) => row.id === on.tasks.find((task) => task.id === on.optimizer.takt.taskId)?.crewId)!
      const want: Record<string, string[]> = {
        caliche: ['task-update', 'equipment-assign', 'material-installed', 'diary'],
        horas: ['absence', 'hours', 'material-installed', 'material-need', 'diary'],
        spanglish: ['material-installed', 'material-need', 'diary'],
        utility: ['task-update', 'change-order', 'safety', 'diary'],
        pour: ['task-update', 'delay', 'diary'],
        alta: ['add-equipment', 'add-employee'],
        setup: ['add-equipment', 'add-employee', 'create-job', 'create-task'],
      }
      for (const script of demoScripts(on)) {
        const result = distill({ transcript: script.raw, state: on, jobId: on.jobs[0].id, taskId: script.id === 'pour' ? '' : on.optimizer.takt.taskId, authorId: crew.foremanId })
        const got = result.fields.map((row) => row.kind)
        expect(got, `${script.id}: ${JSON.stringify(result.fields)}`).toEqual(expect.arrayContaining(want[script.id]))
        expect(result.detectedLang, script.id).toBe(script.lang)
        for (const flag of result.flags) expect(script.raw.slice(flag.start, flag.end)).toBe(flag.heard)
      }
    })
  }
})

describe('ambiguity flags', () => {
  it('catches the classic jobsite mishearings and keeps the raw words', () => {
    const raw = 'The mini ex is dying in this clutch on the bench, we poor concrete at four thousand pie, checking gray, travel for the bedding'
    const heard = run(raw).flags.filter((row) => row.kind === 'homophone').map((row) => [row.heard, row.suggestion])
    expect(heard).toEqual(expect.arrayContaining([['clutch', 'caliche'], ['bench', 'trench'], ['poor', 'pour'], ['pie', 'psi'], ['gray', 'grade'], ['travel', 'gravel']]))
  })
  it('asks about 15 against 50 and carries the answer into the entry', () => {
    const record = buildVoiceRecord({ state, transcript: 'We need fifteen yards of concrete tomorrow', jobId: 'job-marana', taskId: 'tk-lat5', authorId: boss, authorName: 'M', authorRole: 'Site Boss', noiseScore: 0.5, engine: 'test', timestampIso: new Date().toISOString() })
    const field = record.distilledFields.find((row) => row.kind === 'material-need')!
    const flag = record.flags.find((row) => row.kind === 'number')!
    expect(flag.options.map((row) => row.value)).toEqual([15, 50])
    expect(pendingFlags(record, field.id)).toContain(flag)
    const settled = { ...record, resolutions: [{ at: '', by: '', flagId: flag.id, value: 50 }] }
    expect(currentValues(settled, field).qty).toBe(50)
    expect(field.values.qty).toBe(15)
    expect(settled.rawTranscript).toBe('We need fifteen yards of concrete tomorrow')
  })
  it('doubts an 80-inch pipe and gravel by the yard', () => {
    const flags = run('Pusimos ocho palos of the eighty inch pipe. Necesitamos fifteen yards de grava tomorrow antes de las seven').flags
    expect(flags.find((row) => row.heard.includes('eighty'))?.suggestion).toBe('8')
    expect(flags.some((row) => row.kind === 'unit' && row.suggestion === 'tons')).toBe(true)
    expect(flags.some((row) => row.kind === 'meridiem')).toBe(true)
  })
  it('matches a garbled name and offers alternatives', () => {
    const result = run('Kris Nuyen worked ten hours')
    const flag = result.flags.find((row) => row.kind === 'name')
    expect(flag?.suggestion).toBe('Chris Nguyen')
    expect(flag?.confirm).toBe(true)
  })
  it('does not treat a clutch in a truck as caliche', () => {
    expect(run('The clutch went out on the flatbed this morning').flags.filter((row) => row.kind === 'homophone')).toEqual([])
  })
})

describe('posting', () => {
  const record = (transcript: string, taskId = 'tk-lat5') => buildVoiceRecord({ state, transcript, jobId: 'job-marana', taskId, authorId: boss, authorName: 'Marisol Vega', authorRole: 'Site Boss', noiseScore: 0.4, engine: 'test', timestampIso: '2026-12-24T18:00:00.000Z' })
  const apply = (transcript: string, kind: string) => {
    const row = record(transcript)
    const field = row.distilledFields.find((item) => item.kind === kind)!
    expect(field, JSON.stringify(row.distilledFields)).toBeTruthy()
    const result = applyField(state, row, field, currentValues(row, field))
    if (typeof result === 'string') throw new Error(result)
    return result.actions
  }
  it('turns a slower dig into a delay on the right task', () => {
    const [action] = apply('We booked four hours on this and it is gonna take more like nine, all caliche', 'task-update')
    expect(action).toMatchObject({ type: 'patchTask', id: 'tk-lat5', patch: { delayHrs: 5, status: 'delayed' } })
  })
  it('tags out a broken machine and opens a work order', () => {
    const actions = apply('The 336B broke down, hydraulic line', 'equipment-status')
    expect(actions.map((row) => row.type)).toEqual(['updateEquipment', 'saveWorkOrder'])
  })
  it('drafts a change order that quotes the exact words', () => {
    const raw = 'We hit an unmarked duct bank. Five guys and the 336 sat for two hours. The inspector told us verbally to dig around it, said they would pay'
    const [action] = apply(raw, 'change-order')
    if (action.type !== 'addChangeOrder') throw new Error('type')
    expect(action.order.notes).toContain(raw)
    expect(action.order.voiceId).toBeTruthy()
    expect(action.order.status).toBe('Draft')
    expect(action.order.amount).toBeGreaterThan(500)
  })
  it('refuses a duplicate unit number', () => {
    const row = record('Add a new excavator CAT 336, unit number EX-336, at one sixty an hour')
    const field = row.distilledFields.find((item) => item.kind === 'add-equipment')!
    expect(applyField(state, row, field, field.values)).toMatch(/already/)
  })
  it('does not read a time of day as a machine number', () => {
    const [action] = apply('It is one forty pm. We hit an unmarked duct bank. Five guys and the 336B sat for two hours, that is extra work', 'change-order')
    if (action.type !== 'addChangeOrder') throw new Error('type')
    expect(action.order.amount).toBeGreaterThan(700)
    expect(record('It is one forty pm and the grader is fine').flags.filter((row) => row.heard === 'one forty')).toEqual([])
  })
  it('keeps every item in a spoken list', () => {
    const needs = run('need twelve more couplings and 3 loads of gravel by 6 am tomorrow').fields.filter((row) => row.kind === 'material-need')
    expect(needs.map((row) => [row.values.qty, row.values.unit])).toEqual([[12, 'EA'], [3, 'LOADS']])
  })
  it('understands half hours in Spanish and full footage in English', () => {
    expect(run('La cuadrilla trabajó dos horas y media').fields.find((row) => row.kind === 'hours')?.values.hours).toBe(2.5)
    expect(run('we laid a hundred and twenty feet of pipe').fields.find((row) => row.kind === 'material-installed')?.values.qty).toBe(120)
  })
  it('does not turn "Andre was" into a last name', () => {
    const result = run('Andre was sick today')
    expect(result.fields.find((row) => row.kind === 'absence')?.values.employeeId).toBe('emp-pl1')
    expect(result.flags.filter((row) => row.kind === 'name')).toEqual([])
  })
  it('does not invent entries from small talk', () => {
    expect(kinds('Morning everybody, coffee is in the truck')).toEqual(['diary'])
  })
})
