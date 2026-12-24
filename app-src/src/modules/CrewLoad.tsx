import { useMemo } from 'react'
import { BankButton } from '../components/BankButton'
import { Notice, NumberInput, Stat, StatBand } from '../components/bits'
import { Button, Field, PageHeader, Panel, Select } from '../components/ui'
import { crewMembers, taskUnits } from '../lib/crew'
import { equipmentHourlyRate } from '../lib/calc'
import { money, num, pct } from '../lib/format'
import { overtimeProductivity, solveCrewLoad } from '../lib/opt/crewload'
import { savingsKey } from '../lib/portfolio'
import { useOps } from '../services/useOps'
import { useStore } from '../store/context'
import type { CrewLoadInputs } from '../typesOps'

export function CrewLoad() {
  const { state, dispatch } = useStore()
  const { cascade } = useOps()
  const input = state.optimizer.crewload
  const result = useMemo(() => solveCrewLoad(input), [input])
  const set = (patch: Partial<CrewLoadInputs>) => dispatch({ type: 'setOptimizer', patch: { crewload: { ...input, ...patch } } })
  const job = state.jobs.find((row) => row.id === input.jobId)
  const top = Math.max(1, ...result.scenarios.map((row) => row.total))
  const tired = state.rateBook.employees.filter((row) => row.active && (row.weekHours ?? 0) > 50)
  const late = cascade.hits.find((row) => state.tasks.find((task) => task.id === row.taskId)?.jobId === input.jobId)
  const lateTask = state.tasks.find((row) => row.id === late?.taskId)

  const fromBoard = () => {
    if (!late || !lateTask) return
    const crew = crewMembers(state, state.crews.find((row) => row.id === lateTask.crewId))
    const classes = crew.map((row) => state.rateBook.laborClasses.find((item) => item.id === row.laborClassId))
    const base = classes.reduce((sum, row) => sum + (row?.baseRate ?? 30), 0) / Math.max(1, classes.length)
    set({ slipHours: Math.round(late.slip * 10) / 10, crewSize: crew.length || input.crewSize, baseRate: Math.round(base * 100) / 100, equipBurn: Math.round(taskUnits(state, lateTask).reduce((sum, row) => sum + equipmentHourlyRate(row), 0)), weeklyHours: Math.max(40, ...crew.map((row) => row.weekHours ?? 40)) })
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Overtime & Crew Load" subtitle="You are behind. What is the cheapest way back?" />
      <div data-testid="crewload-stats">
        <StatBand>
          <Stat label="Behind by" value={`${num(input.slipHours, 1)} hrs`} hint={`${num(input.slipHours / 10, 1)} shifts for ${input.crewSize} people`} tone="warn" />
          <Stat label="Doing nothing costs" value={money(result.accept.total)} hint={`${num(Math.max(0, result.accept.delayDays - input.floatDays), 1)} days past float`} tone="bad" />
          <Stat label="Best move" value={result.best.label} hint={`${money(result.best.total)} all in`} />
          <Stat label="Profit kept" value={money(result.savings)} hint="against accepting the delay" tone="good" />
        </StatBand>
      </div>
      {tired.length ? <Notice tone="warn">Already past 50 hours: {tired.map((row) => `${row.name} (${row.weekHours})`).join(', ')}. Overtime for them is slower and riskier than this math assumes.</Notice> : null}

      <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <Panel title="The slip">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Field label="Job">
                <Select
                  value={input.jobId}
                  className="min-h-10"
                  onChange={(event) => {
                    const next = state.jobs.find((row) => row.id === event.target.value)
                    set({ jobId: event.target.value, ...(next?.site ? { ldPerDay: next.site.ldPerDay, overheadPerDay: next.site.overheadPerDay } : {}) })
                  }}
                >
                  {state.jobs.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.number} · {row.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {late && lateTask ? (
                <Button className="mt-2 min-h-10 w-full" onClick={fromBoard}>
                  Use “{lateTask.title.slice(0, 28)}”, {num(late.slip, 1)} hrs late
                </Button>
              ) : null}
            </div>
            <div className="col-span-2">
              <NumberInput slider label="Hours behind" value={input.slipHours} min={1} max={120} step={1} onChange={(slipHours) => set({ slipHours })} />
            </div>
            <div className="col-span-2">
              <NumberInput slider label="Overtime per day" unit="hrs" value={input.otHoursPerDay} min={1} max={6} step={0.5} onChange={(otHoursPerDay) => set({ otHoursPerDay })} />
            </div>
            <div className="col-span-2">
              <NumberInput slider label="Hours already on the week" value={input.weeklyHours} min={30} max={70} step={1} onChange={(weeklyHours) => set({ weeklyHours })} />
            </div>
            <NumberInput label="Crew size" value={input.crewSize} min={1} onChange={(crewSize) => set({ crewSize: Math.round(crewSize) })} />
            <NumberInput label="Average wage" unit="$/hr" value={input.baseRate} step={0.5} onChange={(baseRate) => set({ baseRate })} />
            <NumberInput label="Burden" unit="%" value={input.burdenPct} onChange={(burdenPct) => set({ burdenPct })} />
            <NumberInput label="Iron" unit="$/hr" value={input.equipBurn} onChange={(equipBurn) => set({ equipBurn })} />
            <NumberInput label="Float left" unit="days" value={input.floatDays} step={0.5} onChange={(floatDays) => set({ floatDays })} />
            <NumberInput label="Damages" unit="$/day" value={input.ldPerDay} onChange={(ldPerDay) => set({ ldPerDay })} />
            <NumberInput label="Overhead" unit="$/day" value={input.overheadPerDay} onChange={(overheadPerDay) => set({ overheadPerDay })} />
            <NumberInput label="Second-crew mob" unit="$" value={input.mobCost} onChange={(mobCost) => set({ mobCost })} />
            <NumberInput label="Extra supervision" unit="$/day" value={input.supervisionPerDay} onChange={(supervisionPerDay) => set({ supervisionPerDay })} />
            <NumberInput label="Can re-sequence" unit="%" value={input.resequencePct} max={100} onChange={(resequencePct) => set({ resequencePct: Math.min(100, resequencePct) })} />
          </div>
        </Panel>

        <div className="min-w-0 space-y-4">
          <Panel title="Five ways back">
            <div className="space-y-3" data-testid="scenarios">
              {result.scenarios.map((row) => {
                const win = row.id === result.best.id
                return (
                  <div key={row.id} className={`rounded-md border-2 p-3 ${win ? 'border-good bg-[#f3fbf6]' : 'border-line'}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <b className="text-navy">{row.label}</b>
                      <span className="tabular text-sm">
                        <b>{money(row.total)}</b> {row.id === 'accept' ? '' : <b className={row.net >= 0 ? 'text-good' : 'text-bad'}>{row.net >= 0 ? `keeps ${money(row.net)}` : `loses ${money(-row.net)}`}</b>}
                      </span>
                    </div>
                    <p className="text-[13px] text-muted">
                      {row.detail}. {row.id === 'accept' ? '' : row.delayDays > 0 ? `${num(row.delayDays, 1)} days still late.` : `Caught up in ${num(row.daysToRecover, 1)} days.`}
                    </p>
                    <svg viewBox="0 0 600 14" className="mt-2 h-3.5 w-full" preserveAspectRatio="none" role="img" aria-label={`Added cost ${money(row.directCost)}, late cost ${money(row.delayCost)}`}>
                      <rect width={(row.directCost / top) * 600} height="14" fill="#0b1c2c" />
                      <rect x={(row.directCost / top) * 600} width={(row.delayCost / top) * 600} height="14" fill="#b42318" />
                    </svg>
                  </div>
                )
              })}
            </div>
            <p className="mt-2 text-[13px] text-muted">Dark is added cost above straight time. Red is damages and overhead for days past float. The straight-time cost of the missing work is the same in every row, so it is left out.</p>
            <div className="mt-3 border-t border-line pt-3">
              {result.best.id !== 'accept' ? <BankButton module="crewload" savingsKey={savingsKey.crewload(state)} jobId={input.jobId} title={`${job?.number ?? 'Job'} recovery: ${result.best.label.toLowerCase()}`} amount={result.savings} detail={result.best.detail} label="Choose this and book it" /> : <Notice tone="good">Take the delay. Every way of buying the time back costs more than it saves.</Notice>}
            </div>
          </Panel>
          <Panel title="What an overtime hour really gets you">
            <FatigueCurve now={input.weeklyHours + input.otHoursPerDay} daily={10 + input.otHoursPerDay} />
          </Panel>
        </div>
      </div>
    </div>
  )
}

function FatigueCurve({ now, daily }: { now: number; daily: number }) {
  const W = 560
  const H = 150
  const x = (hours: number) => 34 + ((hours - 40) / 40) * (W - 50)
  const y = (value: number) => 10 + (1 - value) * 2 * (H - 34)
  const points = Array.from({ length: 41 }, (_, i) => `${x(40 + i)},${y(overtimeProductivity(40 + i, daily))}`).join(' ')
  const mark = Math.min(80, Math.max(40, now))
  const value = overtimeProductivity(mark, daily)
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full max-w-2xl" role="img" aria-label={`Output per overtime hour at ${mark} hours a week is ${pct(value * 100, 0)}`}>
        {[1, 0.75, 0.55].map((row) => (
          <g key={row}>
            <line x1={34} x2={W - 16} y1={y(row)} y2={y(row)} stroke="#e4e9ee" />
            <text x={30} y={y(row) + 4} textAnchor="end" fontSize="11" fill="#526170">
              {row * 100}%
            </text>
          </g>
        ))}
        {[40, 50, 60, 70, 80].map((row) => (
          <text key={row} x={x(row)} y={H - 4} textAnchor="middle" fontSize="11" fill="#526170">
            {row} hrs
          </text>
        ))}
        <polyline points={points} fill="none" stroke="#0b1c2c" strokeWidth="3" />
        <circle cx={x(mark)} cy={y(value)} r="7" fill="#e0a01a" stroke="#0b1c2c" strokeWidth="2" />
        <text x={Math.min(W - 130, x(mark) + 12)} y={y(value) - 8} fontSize="13" fontWeight="700" fill="#0b1c2c">
          {pct(value * 100, 0)} output
        </text>
      </svg>
      <p className="text-[13px] text-muted">Planning rule: about 1.25% lost per weekly hour past 40, and 5% more per daily hour past 12. It is a rule of thumb, not a study of your crews.</p>
    </>
  )
}
