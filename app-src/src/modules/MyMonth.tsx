import { CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { Notice, Stat, StatBand } from '../components/bits'
import { Button, PageHeader, Panel } from '../components/ui'
import { useUi } from '../components/uiContext'
import { bookingConflicts, clockLabel, SHIFT } from '../lib/cascade'
import { addWorkdays, money, shortDate, workdaysBetween } from '../lib/format'
import { summarizeDays } from '../lib/opt/weather'
import { useOps } from '../services/useOps'
import { useStore } from '../store/context'
import type { CrewTask, ReadinessGate } from '../typesOps'

const DAYS = 26
const COL = 38
const LEFT = 128
const ROW = 30

interface Bar {
  task: CrewTask
  x: number
  w: number
  lane: number
  plannedX: number
  late: number
}

export function MyMonth() {
  const { state, dispatch, can } = useStore()
  const { go } = useUi()
  const { cascade, forecast } = useOps()
  const [selectedId, setSelectedId] = useState('tk-pave1')
  const [drag, setDrag] = useState<{ id: string; from: number; dx: number } | null>(null)
  const moved = useRef(false)
  const dates = useMemo(() => Array.from({ length: DAYS }, (_, i) => addWorkdays(cascade.anchor, i)), [cascade.anchor])
  const weather = new Map(summarizeDays(forecast).map((row) => [row.date, row]))
  const conflicts = bookingConflicts(state, dates[0], dates[DAYS - 1])
  const canMove = can('do.schedule')
  const width = LEFT + DAYS * COL

  const rows = state.crews.map((crew) => {
    const bars: Bar[] = []
    const lanes: number[] = []
    for (const task of state.tasks.filter((item) => item.crewId === crew.id && item.status !== 'done')) {
      const row = cascade.byTask.get(task.id)
      if (!row || row.finish <= 0 || row.start >= DAYS * SHIFT) continue
      const x = (Math.max(0, row.start) / SHIFT) * COL
      const w = Math.max(10, ((Math.min(DAYS * SHIFT, row.finish) - Math.max(0, row.start)) / SHIFT) * COL - 2)
      let lane = lanes.findIndex((end) => end <= x + 0.5)
      if (lane < 0) lane = lanes.length
      lanes[lane] = x + w
      bars.push({ task, x, w, lane, plannedX: (Math.max(0, row.plannedStart) / SHIFT) * COL, late: row.slip })
    }
    return { crew, bars, lanes: Math.max(1, lanes.length) }
  })
  const tops: number[] = []
  let height = 0
  for (const row of rows) {
    tops.push(height)
    height += row.lanes * ROW + 10
  }

  const selected = state.tasks.find((row) => row.id === selectedId) ?? state.tasks.find((row) => cascade.byTask.get(row.id)?.slip)
  const projection = selected ? cascade.byTask.get(selected.id) : undefined

  const shift = (task: CrewTask, days: number) => {
    if (!days) return
    dispatch({ type: 'patchTask', id: task.id, patch: { date: addWorkdays(task.date, days) }, reason: `moved ${days > 0 ? '+' : ''}${days} workday${Math.abs(days) === 1 ? '' : 's'}` })
  }

  const swapNext = (task: CrewTask) => {
    const line = state.tasks.filter((row) => row.crewId === task.crewId && row.status !== 'done').sort((a, b) => a.date.localeCompare(b.date) || a.startHour - b.startHour)
    const next = line[line.findIndex((row) => row.id === task.id) + 1]
    if (!next) return
    dispatch({ type: 'patchTask', id: next.id, patch: { date: task.date, startHour: task.startHour }, reason: 'swapped order' })
    dispatch({ type: 'patchTask', id: task.id, patch: { date: next.date, startHour: next.startHour }, reason: 'swapped order' })
  }

  const onUp = (event: PointerEvent, task: CrewTask) => {
    if (!drag) return
    shift(task, Math.round((event.clientX - drag.from) / COL))
    setDrag(null)
  }

  // Contention: how many tasks want each machine class or crew per day, against how many exist.
  const classes = [...new Set(state.equipment.filter((row) => row.status !== 'Retired').map((row) => row.klass))]
  const heat = classes
    .map((klass) => {
      const units = state.equipment.filter((row) => row.klass === klass && row.status !== 'Retired')
      const ready = units.filter((row) => row.status !== 'Down').length
      const need = dates.map((_, i) => {
        const names = new Set<string>()
        for (const task of state.tasks) {
          const row = cascade.byTask.get(task.id)
          if (task.status === 'done' || !row || row.start >= (i + 1) * SHIFT || row.finish <= i * SHIFT) continue
          for (const unit of units) if (task.equipmentIds.includes(unit.id)) names.add(`${unit.id}|${task.id}`)
        }
        return names.size
      })
      return { klass, ready, need }
    })
    .filter((row) => row.need.some((value) => value > 0))

  const gates = [...state.gates].sort((a, b) => a.needBy.localeCompare(b.needBy))
  const late = gates.filter((row) => row.status === 'open' && workdaysBetween(cascade.anchor, row.needBy) < row.leadDays)

  return (
    <div className="space-y-4">
      <PageHeader title="My Month" subtitle="Thirty days by crew. Drag a bar to re-sequence it" />
      <StatBand>
        <Stat label="Finishing late" value={String(cascade.hits.length)} hint="tasks on the current plan" tone={cascade.hits.length ? 'warn' : 'good'} />
        <Stat label="Gates past lead time" value={String(late.length)} hint={late[0]?.title ?? 'All on time'} tone={late.length ? 'bad' : 'good'} />
        <Stat label="Double bookings" value={String(conflicts.length)} hint={conflicts[0] ? shortDate(conflicts[0].date) : 'None'} tone={conflicts.length ? 'warn' : 'good'} />
        {can('see.cost') ? <Stat label="Cost of slip so far" value={money(cascade.totalCost)} tone={cascade.totalCost ? 'bad' : 'good'} /> : null}
      </StatBand>

      <Panel title="Lookahead">
        <div className="scroll-x" data-testid="gantt">
          <svg width={width} height={height + 66} className="block select-none" role="img" aria-label="Thirty-day lookahead by crew">
            {dates.map((date, i) => {
              const day = weather.get(date)
              const x = LEFT + i * COL
              const tone = !day ? '#e4e9ee' : day.rain >= 0.1 ? '#8fc4ee' : day.level === 'stop' ? '#f2a79e' : day.level === 'watch' ? '#ffe08a' : '#bfe5cf'
              return (
                <g key={date}>
                  <rect x={x} y={0} width={COL} height={height + 66} fill={new Date(`${date}T12:00:00`).getDay() === 1 ? '#f4f7f9' : '#fff'} />
                  <line x1={x} y1={0} x2={x} y2={height + 66} stroke="#e4e9ee" />
                  <text x={x + COL / 2} y={13} textAnchor="middle" fontSize="10" fill="#526170">
                    {new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })}
                  </text>
                  <text x={x + COL / 2} y={27} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b1c2c">
                    {date.slice(5).replace('-', '/')}
                  </text>
                  <rect x={x + 1} y={34} width={COL - 2} height={12} fill={tone} rx="2">
                    <title>{day ? `${shortDate(date)}: ${day.checks.find((row) => row.level !== 'good')?.reason ?? 'Good working weather'}` : 'Beyond the 7-day forecast'}</title>
                  </rect>
                </g>
              )
            })}
            <text x={0} y={44} fontSize="11" fontWeight="600" fill="#526170">
              Weather
            </text>
            {rows.map(({ crew, bars }, r) => (
              <g key={crew.id} transform={`translate(0 ${56 + tops[r]})`}>
                <line x1={0} y1={-3} x2={width} y2={-3} stroke="#cbd3db" />
                <rect x={0} y={3} width={4} height={20} fill={crew.color} />
                <text x={10} y={18} fontSize="12" fontWeight="700" fill="#0b1c2c">
                  {crew.name}
                </text>
                {bars.map((bar) => {
                  const dx = drag?.id === bar.task.id ? drag.dx : 0
                  const active = selected?.id === bar.task.id
                  return (
                    <g key={bar.task.id} transform={`translate(${LEFT + dx} ${bar.lane * ROW})`}>
                      {bar.late > 0.5 ? <rect x={bar.plannedX} y={4} width={bar.w} height={20} fill="none" stroke="#b86e00" strokeDasharray="3 3" rx="3" /> : null}
                      <g
                        role="button"
                        tabIndex={0}
                        aria-label={`${bar.task.title}, ${shortDate(bar.task.date)}`}
                        style={{ cursor: canMove ? 'grab' : 'pointer', touchAction: 'pan-y' }}
                        onPointerDown={(event) => {
                          moved.current = false
                          setSelectedId(bar.task.id)
                          if (!canMove) return
                          event.currentTarget.setPointerCapture(event.pointerId)
                          setDrag({ id: bar.task.id, from: event.clientX, dx: 0 })
                        }}
                        onPointerMove={(event) => {
                          if (drag?.id === bar.task.id) setDrag({ ...drag, dx: event.clientX - drag.from })
                        }}
                        onPointerUp={(event) => onUp(event, bar.task)}
                        onPointerCancel={() => setDrag(null)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') setSelectedId(bar.task.id)
                          if (canMove && event.key === 'ArrowRight') shift(bar.task, 1)
                          if (canMove && event.key === 'ArrowLeft') shift(bar.task, -1)
                        }}
                      >
                        <rect x={bar.x} y={3} width={bar.w} height={22} rx="3" fill={bar.late > 0.01 ? '#b86e00' : crew.color} stroke={active ? '#e0a01a' : 'none'} strokeWidth={3} />
                        <svg x={bar.x} y={3} width={bar.w} height={22}>
                          <text x={6} y={15} fontSize="11" fontWeight="600" fill="#fff">
                            {bar.task.title}
                          </text>
                        </svg>
                        <title>{bar.task.title}</title>
                      </g>
                    </g>
                  )
                })}
              </g>
            ))}
          </svg>
        </div>
        <p className="mt-2 text-[13px] text-muted">Amber bars finish late, and the dashed outline is the original plan. Weather is a live forecast for seven days. Grey days are beyond it.</p>
      </Panel>

      {selected && projection ? (
        <section className="rounded-md border-2 border-amber bg-white p-3" data-testid="reseq">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold text-navy">{selected.title}</h2>
              <p className="text-sm text-muted">
                {clockLabel(cascade.anchor, projection.start)} to {clockLabel(cascade.anchor, projection.finish, true)}
                {projection.slip > 0.01 ? `, ${projection.slip.toFixed(1)} hrs late. ${projection.causes[0]?.text ?? ''}.` : ', on plan.'}
              </p>
            </div>
            {canMove ? (
              <div className="flex flex-wrap gap-2">
                <Button className="min-h-11" onClick={() => shift(selected, -1)}>
                  <ChevronLeft size={15} /> Day earlier
                </Button>
                <Button className="min-h-11" onClick={() => shift(selected, 1)} data-testid="day-later">
                  Day later <ChevronRight size={15} />
                </Button>
                <Button className="min-h-11" onClick={() => swapNext(selected)}>
                  Swap with next
                </Button>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Equipment contention">
          <div className="scroll-x">
            <svg width={110 + DAYS * 20} height={heat.length * 22 + 18} role="img" aria-label="Machines wanted against machines available, by day">
              {heat.map((row, r) => (
                <g key={row.klass} transform={`translate(0 ${r * 22})`}>
                  <text x={0} y={15} fontSize="11" fill="#1c2834">
                    {row.klass} ({row.ready})
                  </text>
                  {row.need.map((value, i) => {
                    const over = value > row.ready
                    return (
                      <g key={i}>
                        <rect x={108 + i * 20} y={2} width={18} height={18} rx="2" fill={value === 0 ? '#eef1f4' : over ? '#b42318' : value === row.ready ? '#e0a01a' : '#9cc9ae'}>
                          <title>{`${shortDate(dates[i])}: ${value} wanted, ${row.ready} working`}</title>
                        </rect>
                        {value ? (
                          <text x={117 + i * 20} y={15} textAnchor="middle" fontSize="10" fontWeight="700" fill={over ? '#fff' : '#1a1406'}>
                            {value}
                          </text>
                        ) : null}
                      </g>
                    )
                  })}
                </g>
              ))}
            </svg>
          </div>
          <p className="mt-2 text-[13px] text-muted">Number is how many tasks want that class each day. Red is more than you have running.</p>
        </Panel>

        <Panel title="Ready to start?">
          <ul className="divide-y divide-line">
            {gates.map((gate) => (
              <GateRow key={gate.id} gate={gate} anchor={cascade.anchor} canEdit={canMove} onConfirm={() => dispatch({ type: 'patchGate', id: gate.id, patch: { status: gate.status === 'open' ? 'confirmed' : 'open' } })} />
            ))}
          </ul>
          {can('page.risk') ? (
            <Button className="mt-2" onClick={() => go('risk')}>
              Open the full risk radar
            </Button>
          ) : null}
        </Panel>
      </div>
      {conflicts.length ? <Notice tone="warn">{conflicts.slice(0, 3).map((row) => `${shortDate(row.date)}: ${row.text}.`).join(' ')}</Notice> : null}
    </div>
  )
}

const KIND: Record<ReadinessGate['kind'], string> = { locate: '811', permit: 'Permit', traffic: 'Traffic', inspection: 'Inspection', delivery: 'Delivery', subcontractor: 'Sub' }

function GateRow({ gate, anchor, canEdit, onConfirm }: { gate: ReadinessGate; anchor: string; canEdit: boolean; onConfirm: () => void }) {
  const slack = workdaysBetween(anchor, gate.needBy) - gate.leadDays
  const tone = gate.status === 'confirmed' ? 'text-good' : slack < 0 ? 'text-bad' : slack <= 1 ? 'text-warn' : 'text-muted'
  return (
    <li className="flex items-center justify-between gap-2 py-2">
      <div className="min-w-0">
        <div className="text-[13px] font-semibold">
          <span className="mr-1.5 inline-block rounded bg-navy px-1.5 text-[11px] text-white">{KIND[gate.kind]}</span>
          {gate.title}
        </div>
        <div className={`text-[12px] ${tone}`}>
          {gate.status === 'confirmed' ? `Confirmed${gate.expires ? `, good through ${shortDate(gate.expires)}` : ''}` : `Need by ${shortDate(gate.needBy)}. ${slack < 0 ? `${-slack} workdays past lead time` : `${slack} workdays to start`}`}
        </div>
      </div>
      {canEdit ? (
        <Button className="min-h-10 shrink-0" onClick={onConfirm} aria-pressed={gate.status === 'confirmed'}>
          <CheckCircle2 size={14} className={gate.status === 'confirmed' ? 'text-good' : 'text-muted'} /> {gate.status === 'confirmed' ? 'Ready' : 'Confirm'}
        </Button>
      ) : null}
    </li>
  )
}
