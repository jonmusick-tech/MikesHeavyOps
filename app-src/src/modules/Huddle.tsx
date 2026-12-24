import { ArrowRight, Check, Clock, Flag, OctagonX, Play, RotateCcw, Wrench } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Notice, Stat, StatBand } from '../components/bits'
import { PushSheets } from '../components/PushSheets'
import { ShiftCard } from '../components/ShiftCard'
import { Button, PageHeader, Panel, Select } from '../components/ui'
import { useUi } from '../components/uiContext'
import { clockLabel, swapCandidates, type Projection } from '../lib/cascade'
import { crewMembers } from '../lib/crew'
import { isOpen, reporterOf, slaLabel } from '../lib/flags'
import { addWorkdays, clock, money, num, shortDate } from '../lib/format'
import { tasksOn } from '../lib/harness'
import { lockState } from '../lib/opt/fleet'
import { toast } from '../lib/toast'
import { useOps } from '../services/useOps'
import { useStore } from '../store/context'
import type { CrewTask, TaskStatus } from '../typesOps'

const AGENDA = ['Safety', 'What slipped', 'Today by crew', 'What is in the way', 'Who does what by when']
const DELAY_REASONS = ['Ground harder than booked', 'Waiting on material', 'Machine trouble', 'Short on people', 'Inspector hold', 'Unmarked utility', 'Weather']

const CARD: Record<TaskStatus, string> = {
  ready: 'border-l-[#8aa0b5]',
  'in-progress': 'border-l-[#1f6fb2]',
  paused: 'border-l-amber',
  delayed: 'border-l-warn',
  blocked: 'border-l-bad',
  done: 'border-l-good',
}

export function Huddle() {
  const { state, dispatch, can } = useStore()
  const { openFlag, go } = useUi()
  const { cascade } = useOps()
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [seconds, setSeconds] = useState<number | null>(null)
  const [step, setStep] = useState(0)
  const date = addWorkdays(cascade.anchor, offset)
  const day = offset * 10
  const showCost = can('see.cost')
  const crews = state.crews.map((crew) => ({ crew, tasks: tasksOn(state, cascade, crew.id, date) })).filter((row) => row.tasks.length)
  const today = crews.flatMap((row) => row.tasks)
  const done = today.filter((task) => task.status === 'done').length
  const openFlags = state.flags.filter(isOpen)
  const unitIds = new Set(today.flatMap((task) => task.equipmentIds))
  const units = state.equipment.filter((unit) => unitIds.has(unit.id) || unit.status === 'Down')
  const reporter = reporterOf(state)
  const jobId = today[0]?.jobId ?? state.jobs[0]?.id ?? ''

  useEffect(() => {
    if (seconds === null || seconds <= 0) return
    const id = window.setTimeout(() => setSeconds(seconds - 1), 1000)
    return () => window.clearTimeout(id)
  }, [seconds])

  const toggleUnit = (id: string, down: boolean) => {
    const open = state.workOrders.find((row) => row.equipmentId === id && row.status !== 'Closed')
    if (down) {
      if (open) dispatch({ type: 'setWorkOrderStatus', id: open.id, status: 'Closed' })
      dispatch({ type: 'updateEquipment', id, patch: { status: 'Active' } })
      return
    }
    if (dispatch({ type: 'updateEquipment', id, patch: { status: 'Down' } })) toast('Tagged out. The board has been recalculated.', 'warn')
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Daily Huddle"
        subtitle={`${shortDate(date)}. Change anything and every crew behind it moves.`}
        actions={
          <>
            <Select value={offset} onChange={(event) => setOffset(Number(event.target.value))} className="!w-auto min-h-11" aria-label="Huddle day">
              {[0, 1, 2, 3].map((value) => (
                <option key={value} value={value}>
                  {value === 0 ? 'Today' : value === 1 ? 'Tomorrow' : shortDate(addWorkdays(cascade.anchor, value))}
                </option>
              ))}
            </Select>
            {can('do.schedule') ? <PushSheets crewIds={state.crews.map((row) => row.id)} /> : null}
          </>
        }
      />

      <div data-testid="huddle-stats">
        <StatBand>
          {showCost ? <Stat label="Cost of what slipped" value={money(cascade.totalCost)} hint={`${money(cascade.idleCost)} standing, ${money(cascade.overrunCost)} running long`} tone={cascade.totalCost > 0 ? 'bad' : 'good'} /> : null}
          <Stat label="Crew hours standing" value={num(cascade.idleHours, 1)} hint={`${cascade.affectedCrewIds.length} of ${state.crews.length} crews`} tone={cascade.idleHours > 0 ? 'warn' : 'good'} />
          <Stat label="Tasks pushed" value={String(cascade.hits.length)} hint={`${cascade.affectedEmployeeIds.length} people see a change`} tone={cascade.hits.length ? 'warn' : 'good'} />
          <Stat label="Kept promises" value={today.length ? `${Math.round((done / today.length) * 100)}%` : '0%'} hint={`${done} of ${today.length} done`} />
          <Stat label="Open flags" value={String(openFlags.length)} hint={openFlags[0] ? slaLabel(openFlags[0]) : 'All clear'} tone={openFlags.length ? 'warn' : 'good'} />
        </StatBand>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-white p-2">
        <button type="button" onClick={() => { setSeconds(seconds === null ? 600 : null); setStep(0) }} className="btn btn-navy min-h-11">
          <Clock size={15} /> {seconds === null ? 'Start 10-minute huddle' : <span className="tabular">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>}
        </button>
        {seconds !== null ? (
          <>
            <span className="text-sm font-bold">{AGENDA[step]}</span>
            <Button className="min-h-11" onClick={() => setStep(Math.min(AGENDA.length - 1, step + 1))} disabled={step === AGENDA.length - 1}>
              Next <ArrowRight size={14} />
            </Button>
          </>
        ) : (
          <span className="text-[13px] text-muted">{AGENDA.join(', ').toLowerCase()}</span>
        )}
      </div>

      {openFlags.some((row) => row.severity === 'stop-work' || row.severity === 'high') ? (
        <Notice
          tone="bad"
          action={
            <Button onClick={() => go('quality')}>
              <Flag size={14} /> Open flags
            </Button>
          }
        >
          <b>Talk about this first:</b> {openFlags.filter((row) => row.severity === 'stop-work' || row.severity === 'high').map((row) => `${row.title} (${slaLabel(row)})`).join('. ')}
        </Notice>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-3">
          {crews.length === 0 ? <Notice>No tasks on the board for this day.</Notice> : null}
          {crews.map(({ crew, tasks }) => (
            <section key={crew.id} className="rounded-md border border-line bg-white" data-testid={`lane-${crew.id}`}>
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="h-4 w-4 rounded-sm" style={{ background: crew.color }} />
                  <span className="font-bold text-navy">{crew.name}</span>
                  <span className="text-[13px] text-muted">
                    {state.rateBook.employees.find((row) => row.id === crew.foremanId)?.name}, {crewMembers(state, crew).length} people
                  </span>
                </div>
              </header>
              <div className="grid gap-2 p-2 md:grid-cols-2 2xl:grid-cols-3">
                {tasks.map((task) => (
                  <TaskCard key={task.id} task={task} row={cascade.byTask.get(task.id)} day={day} anchor={cascade.anchor} open={selected === task.id} onOpen={() => setSelected(selected === task.id ? null : task.id)} showCost={showCost} onFlag={() => openFlag({ taskId: task.id })} />
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="space-y-3">
          <Panel title="Ripple">
            {cascade.hits.length === 0 ? (
              <p className="text-sm text-good">Everything is on plan.</p>
            ) : (
              <ol className="space-y-2.5" data-testid="ripple">
                {cascade.hits.slice(0, 8).map((row) => {
                  const task = state.tasks.find((item) => item.id === row.taskId)
                  return (
                    <li key={row.taskId} className="border-l-2 border-warn pl-2.5 text-[13px]">
                      <div className="font-bold">{task?.title}</div>
                      <div className="text-muted">
                        {row.causes[0]?.text}. Now {clockLabel(cascade.anchor, row.start)}, {num(row.slip, 1)} hrs late.
                        {showCost && row.idleCost + row.overrunCost > 0 ? <b className="tabular text-bad"> {money(row.idleCost + row.overrunCost)}</b> : null}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
            {cascade.hits.length ? (
              <p className="mt-3 border-t border-line pt-2 text-[13px] text-muted">
                Already updated: {cascade.affectedEmployeeIds.length} worker sheets, {cascade.affectedCrewIds.length} site boss boards, the 30-day lookahead, and {cascade.affectedJobIds.length} job forecast{cascade.affectedJobIds.length === 1 ? '' : 's'}.
              </p>
            ) : null}
          </Panel>

          <Panel title="Iron on today’s board">
            <ul className="divide-y divide-line">
              {units.map((unit) => {
                const down = unit.status === 'Down'
                const lock = lockState(unit, state.workOrders)
                return (
                  <li key={unit.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0 text-[13px]">
                      <b>{unit.code}</b> <span className="text-muted">{unit.name}</span>
                      <div className={lock.state === 'locked' ? 'text-bad' : lock.state === 'watch' ? 'text-warn' : 'text-muted'}>{lock.reason}</div>
                    </div>
                    {can('do.fleet') ? (
                      <Button className="min-h-11 shrink-0" onClick={() => toggleUnit(unit.id, down)} data-testid={`unit-${unit.id}`}>
                        {down ? <Check size={14} /> : <Wrench size={14} />} {down ? 'Back up' : 'Mark down'}
                      </Button>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </Panel>

          {state.previewRole === 'Site Boss' ? <ShiftCard employeeId={reporter.id} jobId={jobId} es={false} /> : null}
        </div>
      </div>
    </div>
  )
}

function TaskCard({ task, row, day, anchor, open, onOpen, showCost, onFlag }: { task: CrewTask; row: Projection | undefined; day: number; anchor: string; open: boolean; onOpen: () => void; showCost: boolean; onFlag: () => void }) {
  const { state, dispatch, can } = useStore()
  const [hours, setHours] = useState(2)
  const [reason, setReason] = useState(DELAY_REASONS[0])
  const canEdit = can('do.schedule')
  const at = (status: TaskStatus) => dispatch({ type: 'setTaskStatus', id: task.id, status, at: new Date().toISOString() })
  const down = state.equipment.filter((unit) => task.equipmentIds.includes(unit.id) && unit.status === 'Down')
  const units = state.equipment.filter((unit) => task.equipmentIds.includes(unit.id))
  const late = row && row.slip > 0.01
  const job = state.jobs.find((item) => item.id === task.jobId)

  return (
    <article className={`rounded-md border border-l-[6px] border-line bg-white p-2.5 ${CARD[task.status]} ${late ? 'bg-[#fffaf0]' : ''}`} data-testid={`card-${task.id}`}>
      <button type="button" onClick={onOpen} className="block w-full text-left" aria-expanded={open}>
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="tabular font-bold text-navy">
            {row ? clockLabel(anchor, Math.max(row.start, day)).replace(/^(today|tomorrow) /, '') : clock(task.startHour)}, {task.hours + task.delayHrs} hrs
          </span>
          <span className="font-bold capitalize text-muted">{task.status.replace('-', ' ')}</span>
        </div>
        <div className="mt-0.5 text-[14px] font-bold leading-snug">{task.title}</div>
        <div className="mt-0.5 text-[12px] text-muted">
          {job?.number} · {task.zone}
          {units.length ? ` · ${units.map((unit) => unit.code).join(', ')}` : ''}
        </div>
        {late ? (
          <div className="mt-1 text-[12px] font-semibold text-warn">
            {row.causes[0]?.text}: {num(row.slip, 1)} hrs{showCost && row.idleCost > 0 ? `, ${money(row.idleCost)} standing` : ''}
          </div>
        ) : null}
      </button>
      {canEdit ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {task.status !== 'in-progress' && task.status !== 'done' ? (
            <Button className="min-h-11 flex-1" onClick={() => at('in-progress')}>
              <Play size={14} /> Start
            </Button>
          ) : null}
          {task.status !== 'done' ? (
            <Button className="min-h-11 flex-1" onClick={() => at('done')}>
              <Check size={14} /> Done
            </Button>
          ) : (
            <Button className="min-h-11 flex-1" onClick={() => at('ready')}>
              <RotateCcw size={14} /> Reopen
            </Button>
          )}
          <Button className="min-h-11 flex-1" onClick={onOpen} data-testid={`slip-${task.id}`}>
            <Clock size={14} /> {open ? 'Close' : 'Slipping'}
          </Button>
        </div>
      ) : null}
      {open && canEdit ? (
        <div className="mt-2 space-y-2 border-t border-line pt-2">
          {down.map((unit) => {
            const swaps = swapCandidates(state, task, unit.id)
            return (
              <div key={unit.id} className="rounded bg-[#fdecea] p-2 text-[13px]">
                <b>{unit.code} is tagged out.</b>{' '}
                {swaps.length ? (
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {swaps.map((option) => (
                      <Button key={option.id} tone="navy" className="min-h-10" onClick={() => dispatch({ type: 'patchTask', id: task.id, patch: { equipmentIds: task.equipmentIds.map((id) => (id === unit.id ? option.id : id)) }, reason: `${option.code} swapped in for ${unit.code}` })}>
                        Use {option.code}
                      </Button>
                    ))}
                  </span>
                ) : (
                  'No spare in that class. Rent, or move this task.'
                )}
              </div>
            )
          })}
          <div className="text-[12px] font-bold text-muted">Extra hours needed</div>
          <div className="flex gap-1.5">
            {[1, 2, 3, 5, 8].map((value) => (
              <button key={value} type="button" aria-pressed={hours === value} onClick={() => setHours(value)} className={`tabular min-h-11 flex-1 rounded border-2 text-sm font-bold ${hours === value ? 'border-navy bg-navy text-white' : 'border-line bg-white'}`}>
                {value}
              </button>
            ))}
          </div>
          <Select value={reason} onChange={(event) => setReason(event.target.value)} className="min-h-11" aria-label="Reason">
            {DELAY_REASONS.map((row) => (
              <option key={row}>{row}</option>
            ))}
          </Select>
          <div className="flex flex-wrap gap-1.5">
            <Button tone="amber" className="min-h-11 flex-1" onClick={() => dispatch({ type: 'patchTask', id: task.id, patch: { status: 'delayed', delayHrs: hours, delayReason: reason }, reason: `${hours} hrs, ${reason}` })} data-testid={`apply-delay-${task.id}`}>
              Add {hours} hrs
            </Button>
            <Button className="min-h-11 flex-1" onClick={() => dispatch({ type: 'patchTask', id: task.id, patch: { status: 'blocked', delayReason: reason }, reason })}>
              <OctagonX size={14} /> Blocked
            </Button>
            {task.delayHrs > 0 || task.status === 'blocked' ? (
              <Button className="min-h-11 flex-1" onClick={() => dispatch({ type: 'patchTask', id: task.id, patch: { status: 'in-progress', delayHrs: 0, delayReason: '' }, reason: 'delay cleared' })}>
                Clear delay
              </Button>
            ) : null}
            <Button className="min-h-11" onClick={onFlag}>
              <Flag size={14} /> Flag
            </Button>
          </div>
        </div>
      ) : null}
    </article>
  )
}
