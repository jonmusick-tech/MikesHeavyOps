import { useMemo } from 'react'
import { BankButton } from '../components/BankButton'
import { Notice, NumberInput, Stat, StatBand } from '../components/bits'
import { Button, Field, PageHeader, Panel, Select } from '../components/ui'
import { useUi } from '../components/uiContext'
import { crewLaborBurn } from '../lib/crew'
import { money, num } from '../lib/format'
import { MACHINES, machineOf, ownedClasses, soilOf, SOILS, solveTakt, TASK_TYPES, type TaktOption } from '../lib/opt/takt'
import { savingsKey } from '../lib/portfolio'
import { toast } from '../lib/toast'
import { useStore } from '../store/context'
import type { SoilId, TaktInputs, TaskType } from '../typesOps'

export function TaktOptimizer() {
  const { state, dispatch } = useStore()
  const { go } = useUi()
  const input = state.optimizer.takt
  const owned = useMemo(() => ownedClasses(state.equipment), [state.equipment])
  const result = useMemo(() => solveTakt(input, owned), [input, owned])
  const { booked, best, options } = result
  const set = (patch: Partial<TaktInputs>) => dispatch({ type: 'setOptimizer', patch: { takt: { ...input, ...patch } } })
  const task = state.tasks.find((row) => row.id === input.taskId)
  const soil = soilOf(input.soil)
  const trenching = input.taskType === 'trench'
  const machines = MACHINES.filter((row) => row.tasks.includes(input.taskType))
  const over = result.overrunHours

  const pickTask = (id: string) => {
    const next = state.tasks.find((row) => row.id === id)
    if (!next) {
      set({ taskId: '' })
      return
    }
    const unit = state.equipment.find((row) => next.equipmentIds.includes(row.id))
    const machine = unit ? MACHINES.find((row) => row.match.test(unit.makeModel) || row.match.test(unit.name)) : undefined
    const taskType: TaskType = next.weather === 'trench' ? 'trench' : /haul|cut/i.test(next.title) ? 'mass-ex' : input.taskType
    set({
      taskId: id,
      taskType,
      machineId: machine && machine.tasks.includes(taskType) ? machine.id : (MACHINES.find((row) => row.tasks.includes(taskType))?.id ?? input.machineId),
      bookedHours: next.hours,
      downstreamBurn: Math.round(crewLaborBurn(state, next.crewId)),
      haulOff: taskType === 'mass-ex',
    })
  }

  const apply = (option: TaktOption): boolean => {
    if (!task) return true
    const patch: { hours: number; equipmentIds?: string[]; delayHrs: number; delayReason: string } = { hours: Math.max(1, Math.ceil(option.hours * 2) / 2), delayHrs: 0, delayReason: '' }
    if (option.id === 'upgrade') {
      const machine = machineOf(option.machineId)
      const unit = state.equipment.find((row) => (machine.match.test(row.makeModel) || machine.match.test(row.name)) && row.status !== 'Down' && row.status !== 'Retired')
      if (unit) {
        const current = machineOf(input.machineId)
        patch.equipmentIds = [unit.id, ...task.equipmentIds.filter((id) => id !== unit.id && !current.match.test(state.equipment.find((row) => row.id === id)?.makeModel ?? ''))]
      } else {
        toast('You do not own that class, so set up the rental. The hours are updated.', 'warn')
      }
    }
    return dispatch({ type: 'patchTask', id: task.id, patch, reason: `${option.label}, ${patch.hours} hrs` })
  }

  const top = Math.max(...options.map((row) => (Number.isFinite(row.total) ? row.total : 0)), 1)

  return (
    <div className="space-y-4">
      <PageHeader title="Machine Fit & Takt" subtitle="Does the iron you booked move that dirt in the hours you booked?" />

      <div data-testid="takt-stats">
        <StatBand>
          <Stat label="Booked" value={`${num(input.bookedHours, 1)} hrs`} hint={booked.machine.label} />
          <Stat label="It will take" value={booked.reachable ? `${num(booked.hours, 1)} hrs` : 'Cannot reach'} hint={booked.reachable ? `${num(booked.bcyPerHour, 1)} bank CY an hour` : booked.note} tone={over > 0.25 || !booked.reachable ? 'bad' : 'good'} />
          <Stat label="Loss if you say nothing" value={money(options[0].idleCost)} hint={`${num(Math.min(10, over), 1)} hrs of a crew standing`} tone={options[0].idleCost > 0 ? 'bad' : 'good'} />
          <Stat label="Best move saves" value={money(result.savings)} hint={best.id === 'booked' ? 'You booked it right' : best.label} tone="good" />
        </StatBand>
      </div>

      {over > 0.25 ? (
        <Notice tone="bad">
          <b>
            {input.bookedHours} hours booked, {num(booked.hours, 1)} needed.
          </b>{' '}
          The {booked.machine.label} gets {Math.round(result.achievedShare * 100)}% of the way in {soil.label.toLowerCase()}, then the crew behind it stands at {money(input.downstreamBurn)} an hour.
        </Notice>
      ) : booked.reachable ? (
        <Notice tone="good">This booking holds, with {num(input.bookedHours - booked.hours, 1)} hours to spare.</Notice>
      ) : (
        <Notice tone="bad">
          {booked.machine.label}: {booked.note.toLowerCase()}, and this is {input.depthFt} ft.
        </Notice>
      )}

      <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <Panel title="The job">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Field label="Task on the board">
                <Select value={input.taskId} onChange={(event) => pickTask(event.target.value)} className="min-h-10">
                  <option value="">Just a what-if</option>
                  {state.tasks
                    .filter((row) => row.status !== 'done' && (row.weather === 'trench' || row.weather === 'earthwork'))
                    .map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.title}
                      </option>
                    ))}
                </Select>
              </Field>
            </div>
            <Field label="Work type">
              <Select
                value={input.taskType}
                className="min-h-10"
                onChange={(event) => {
                  const taskType = event.target.value as TaskType
                  set({ taskType, haulOff: taskType === 'mass-ex' || taskType === 'haul', machineId: machineOf(input.machineId).tasks.includes(taskType) ? input.machineId : (MACHINES.find((row) => row.tasks.includes(taskType))?.id ?? input.machineId) })
                }}
              >
                {TASK_TYPES.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Ground">
              <Select value={input.soil} onChange={(event) => set({ soil: event.target.value as SoilId })} className="min-h-10" data-testid="takt-soil">
                {SOILS.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="col-span-2">
              <Field label="Machine booked">
                <Select value={input.machineId} onChange={(event) => set({ machineId: event.target.value })} className="min-h-10" data-testid="takt-machine">
                  {machines.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}, ${row.rate}/hr{owned.has(row.id) ? '' : ' (rental)'}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="col-span-2">
              <NumberInput slider label="Hours booked" value={input.bookedHours} min={1} max={20} step={0.5} onChange={(bookedHours) => set({ bookedHours })} />
            </div>
            {trenching ? (
              <>
                <div className="col-span-2">
                  <NumberInput slider label="Trench length" unit="ft" value={input.lengthFt} min={10} max={600} step={5} onChange={(lengthFt) => set({ lengthFt })} />
                </div>
                <NumberInput label="Width" unit="ft" value={input.widthFt} min={1} max={14} step={0.25} onChange={(widthFt) => set({ widthFt })} />
              </>
            ) : (
              <div className="col-span-2">
                <NumberInput slider label="Volume" unit="bank CY" value={input.volumeBcy} min={20} max={5000} step={20} onChange={(volumeBcy) => set({ volumeBcy })} />
              </div>
            )}
            {trenching || input.taskType === 'mass-ex' ? <NumberInput label="Depth" unit="ft" value={input.depthFt} min={1} max={30} step={0.5} onChange={(depthFt) => set({ depthFt })} /> : null}
            <NumberInput label="Dig crew" unit="$/hr" value={input.crewBurn} onChange={(crewBurn) => set({ crewBurn })} />
            <NumberInput label="Crew waiting" unit="$/hr" value={input.downstreamBurn} onChange={(downstreamBurn) => set({ downstreamBurn })} />
            <NumberInput label="Cost to swap" unit="$" value={input.swapCost} onChange={(swapCost) => set({ swapCost })} />
            <label className="col-span-2 flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" className="h-5 w-5 accent-amber" checked={input.haulOff || input.taskType === 'haul'} disabled={input.taskType === 'haul'} onChange={(event) => set({ haulOff: event.target.checked })} />
              Haul spoil off with trucks
            </label>
            {input.haulOff || input.taskType === 'haul' ? (
              <>
                <NumberInput label="Trucks" value={input.trucks} min={1} max={30} onChange={(trucks) => set({ trucks: Math.round(trucks) })} />
                <NumberInput label="Truck body" unit="loose CY" value={input.truckCy} min={5} max={40} onChange={(truckCy) => set({ truckCy })} />
                <div className="col-span-2">
                  <NumberInput slider label="Haul, one way" unit="miles" value={input.haulMiles} min={0.1} max={20} step={0.1} onChange={(haulMiles) => set({ haulMiles })} />
                </div>
              </>
            ) : null}
          </div>
        </Panel>

        <div className="min-w-0 space-y-4">
          <Panel title="Your options">
            <div className="space-y-2" data-testid="takt-options">
              {options.map((option) => {
                const win = option.id === best.id
                return (
                  <div key={option.id} className={`rounded-md border-2 p-3 ${win ? 'border-good bg-[#f3fbf6]' : 'border-line bg-white'}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <div className="font-bold text-navy">
                        {option.label}
                        {win ? <span className="ml-2 text-[13px] text-good">Cheapest</span> : null}
                      </div>
                      <div className="tabular text-sm">
                        {Number.isFinite(option.hours) ? `${num(option.hours, 1)} hrs, ` : ''}
                        <b>{Number.isFinite(option.total) ? money(option.total) : 'Will not finish'}</b>
                        {option.id !== 'booked' ? <b className={option.net >= 0 ? ' text-good' : ' text-bad'}>{option.net >= 0 ? `  saves ${money(option.net)}` : `  costs ${money(-option.net)} more`}</b> : null}
                      </div>
                    </div>
                    <p className="text-[13px] text-muted">{option.detail}</p>
                    {Number.isFinite(option.total) ? (
                      <svg viewBox="0 0 600 16" className="mt-2 h-4 w-full" preserveAspectRatio="none" role="img" aria-label={`${option.label}: machine ${money(option.machineCost)}, crew ${money(option.crewCost)}, standing ${money(option.idleCost)}, other ${money(option.extraCost)}`}>
                        {(() => {
                          let x = 0
                          return [
                            [option.machineCost, '#0b1c2c'],
                            [option.crewCost, '#6f8498'],
                            [option.idleCost, '#b42318'],
                            [option.extraCost, '#e0a01a'],
                          ].map(([value, fill]) => {
                            const w = (Number(value) / top) * 600
                            const node = <rect key={String(fill)} x={x} y={0} width={w} height={16} fill={String(fill)} />
                            x += w
                            return node
                          })
                        })()}
                      </svg>
                    ) : null}
                  </div>
                )
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
              {[
                ['Machine', '#0b1c2c'],
                ['Dig crew', '#6f8498'],
                ['Crew standing', '#b42318'],
                ['Swap, rental, overtime', '#e0a01a'],
              ].map(([label, fill]) => (
                <span key={label} className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-sm" style={{ background: fill }} /> {label}
                </span>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3">
              {best.id !== 'booked' ? <BankButton module="takt" savingsKey={savingsKey.takt(state)} jobId={task?.jobId ?? state.jobs[0]?.id ?? ''} title={`${task?.title ?? 'Scenario'}: ${best.label.toLowerCase()}`} amount={result.savings} detail={`${num(best.hours, 1)} hrs instead of ${num(booked.hours, 1)}`} onApply={() => apply(best)} label={task ? 'Change the board and book it' : 'Book it'} /> : null}
              {task ? (
                <Button className="min-h-11" onClick={() => go('huddle')}>
                  See it in the huddle
                </Button>
              ) : null}
            </div>
          </Panel>

          <Panel title="How the hours add up">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm sm:grid-cols-3 lg:grid-cols-4">
              <Fact label="In the ground" value={`${num(booked.bankCy, 1)} bank CY`} />
              <Fact label="On the pile" value={`${num(booked.bankCy * (1 + soil.swell), 1)} loose CY`} note={`${Math.round(soil.swell * 100)}% swell`} />
              <Fact label="Bucket that fits" value={`${booked.bucketCy.toFixed(2)} CY`} note={`${Math.round(soil.fill * 100)}% full`} />
              <Fact label="Cycle" value={`${num(booked.cycleSec, 0)} sec`} note={`${booked.machine.cycleSec} in easy dirt`} />
              <Fact label="Working cycles" value={`${num(booked.cyclesPerHour, 0)} an hour`} note={trenching ? '45-min hour' : '50-min hour'} />
              <Fact label="Output" value={`${num(booked.machineBcyHr, 1)} bank CY/hr`} />
              {booked.matchFactor !== null ? (
                <>
                  <Fact label="Passes per truck" value={String(booked.passesPerTruck)} note={`${num(booked.truckLcy, 1)} loose CY a load`} />
                  <Fact label="Truck cycle" value={`${num(booked.truckCycleMin, 1)} min`} note={`${num(booked.loadMin, 1)} min loading`} />
                </>
              ) : null}
            </dl>
            {booked.matchFactor !== null ? <MatchGauge value={booked.matchFactor} balance={booked.trucksForBalance} trucks={input.trucks} /> : null}
            <p className="mt-3 text-[13px] text-muted">Rates, cycle times, and soil factors are typical planning values, not your history. Once you log real cycles, replace them.</p>
          </Panel>
        </div>
      </div>
    </div>
  )
}

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="tabular font-bold text-navy">{value}</dd>
      {note ? <dd className="text-[12px] text-muted">{note}</dd> : null}
    </div>
  )
}

function MatchGauge({ value, balance, trucks }: { value: number; balance: number; trucks: number }) {
  const x = Math.min(1.8, value) / 1.8
  return (
    <div className="mt-4">
      <div className="mb-1 flex justify-between text-[13px]">
        <span>
          Match factor <b className="tabular">{value.toFixed(2)}</b>
        </span>
        <span className="text-muted">{value < 0.9 ? `Digger waits on trucks. ${balance} trucks would balance it` : value > 1.1 ? `Trucks queue. ${balance} would be enough, you have ${trucks}` : 'Balanced'}</span>
      </div>
      <svg viewBox="0 0 600 26" className="h-7 w-full" preserveAspectRatio="none" role="img" aria-label={`Match factor ${value.toFixed(2)}`}>
        <rect x="0" y="6" width="300" height="14" fill="#f2a79e" />
        <rect x="300" y="6" width="67" height="14" fill="#9cc9ae" />
        <rect x="367" y="6" width="233" height="14" fill="#ffe08a" />
        <rect x={x * 600 - 3} y="0" width="6" height="26" fill="#0b1c2c" />
      </svg>
    </div>
  )
}
