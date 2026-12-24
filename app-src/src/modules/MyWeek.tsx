import { AlertTriangle, CloudRain, Wind } from 'lucide-react'
import { useState } from 'react'
import { Notice } from '../components/bits'
import { PushSheets } from '../components/PushSheets'
import { Button, PageHeader, Panel } from '../components/ui'
import { useUi } from '../components/uiContext'
import { bookingConflicts } from '../lib/cascade'
import { crewMembers } from '../lib/crew'
import { addWorkdays, shortDate } from '../lib/format'
import { tasksOn } from '../lib/harness'
import { lockState } from '../lib/opt/fleet'
import { summarizeDays } from '../lib/opt/weather'
import { useOps } from '../services/useOps'
import { useStore } from '../store/context'

export function MyWeek() {
  const { state, dispatch, can } = useStore()
  const { go } = useUi()
  const { cascade, forecast } = useOps()
  const [mode, setMode] = useState<'crews' | 'iron'>('crews')
  const [crewId, setCrewId] = useState('')
  const dates = Array.from({ length: 7 }, (_, i) => addWorkdays(cascade.anchor, i))
  const weather = new Map(summarizeDays(forecast).map((row) => [row.date, row]))
  const conflicts = bookingConflicts(state, dates[0], dates[6])
  const clash = new Set(conflicts.map((row) => `${row.resourceId}|${row.date}`))
  const clashTasks = new Set(conflicts.flatMap((row) => row.taskIds))
  const crews = state.crews.filter((row) => !crewId || row.id === crewId)
  const units = state.equipment.filter((row) => row.status !== 'Retired')

  return (
    <div className="space-y-4">
      <PageHeader title="My Week" subtitle="Seven workdays, every crew and machine" actions={can('do.schedule') ? <PushSheets crewIds={crews.map((row) => row.id)} /> : null} />

      {conflicts.length ? (
        <Panel title={`${conflicts.length} double booking${conflicts.length === 1 ? '' : 's'}`}>
          <ul className="space-y-2" data-testid="conflicts">
            {conflicts.slice(0, 5).map((row) => {
              const second = state.tasks.find((task) => task.id === row.taskIds[1])
              return (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="flex min-w-0 flex-1 basis-64 items-start gap-2">
                    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-bad" />
                    <span>
                      <b className="tabular">{shortDate(row.date)}</b> {row.text}.
                    </span>
                  </span>
                  {second && can('do.schedule') ? (
                    <Button className="min-h-10" onClick={() => dispatch({ type: 'patchTask', id: second.id, patch: { date: addWorkdays(second.date, 1) }, reason: `moved a day to free ${row.name}` })}>
                      Move “{second.title.slice(0, 26)}” one day
                    </Button>
                  ) : can('page.dispatch') ? (
                    <Button className="min-h-10" onClick={() => go('dispatch')}>
                      Open planner
                    </Button>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </Panel>
      ) : (
        <Notice tone="good">No double bookings in the next seven workdays.</Notice>
      )}

      <div className="flex flex-wrap gap-2">
        <div className="flex rounded-md border border-line bg-white p-0.5" role="tablist">
          {(['crews', 'iron'] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)} className={`min-h-10 rounded px-4 text-sm font-bold ${mode === id ? 'bg-navy text-white' : 'text-navy'}`}>
              {id === 'crews' ? 'Crews' : 'Equipment'}
            </button>
          ))}
        </div>
        {mode === 'crews' ? (
          <select className="input !w-auto min-h-10" value={crewId} onChange={(event) => setCrewId(event.target.value)} aria-label="Crew">
            <option value="">All crews</option>
            {state.crews.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <div className="scroll-x rounded-md border border-line bg-white">
        <table className="w-full min-w-[980px] table-fixed border-collapse text-left text-[12px]">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 w-32 bg-navy p-2 text-white">{mode === 'crews' ? 'Crew' : 'Unit'}</th>
              {dates.map((date) => {
                const day = weather.get(date)
                return (
                  <th key={date} className="border-l border-navy-3 bg-navy p-2 align-top font-semibold text-white">
                    <div>{shortDate(date)}</div>
                    <div className="tabular flex items-center gap-1 font-normal text-[#c6d3df]">
                      {day ? `${Math.round(day.high)}/${Math.round(day.low)}°` : 'past forecast'}
                      {day && day.rain >= 0.1 ? <CloudRain size={13} className="text-[#8fd0ff]" /> : null}
                      {day && day.wind >= 20 ? <Wind size={13} className="text-[#ffcf66]" /> : null}
                    </div>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {mode === 'crews'
              ? crews.map((crew) => (
                  <tr key={crew.id} className="border-t border-line align-top">
                    <th className="sticky left-0 z-10 border-l-[6px] bg-white p-2 text-navy" style={{ borderLeftColor: crew.color }}>
                      {crew.name}
                      <div className="font-normal text-muted">{crewMembers(state, crew).length} people</div>
                    </th>
                    {dates.map((date) => (
                      <td key={date} className="space-y-1 border-l border-line p-1.5">
                        {tasksOn(state, cascade, crew.id, date).map((task) => {
                          const row = cascade.byTask.get(task.id)
                          const late = row && row.slip > 0.01
                          return (
                            <div key={task.id} className={`rounded border px-1.5 py-1 leading-snug ${clashTasks.has(task.id) ? 'border-bad bg-[#fdecea]' : late ? 'border-warn bg-[#fff4d6]' : task.status === 'done' ? 'border-good bg-[#e8f6ee]' : 'border-line bg-paper'}`}>
                              <div className="font-semibold">{task.title}</div>
                              {late ? <div className="text-warn">{row.slip.toFixed(1)} hrs late</div> : null}
                            </div>
                          )
                        })}
                      </td>
                    ))}
                  </tr>
                ))
              : units.map((unit) => {
                  const lock = lockState(unit, state.workOrders)
                  return (
                    <tr key={unit.id} className="border-t border-line align-top">
                      <th className="sticky left-0 z-10 bg-white p-2 text-navy">
                        {unit.code}
                        <div className={`font-normal ${lock.state === 'locked' ? 'text-bad' : 'text-muted'}`}>{lock.state === 'locked' ? 'Tagged out' : unit.klass}</div>
                      </th>
                      {dates.map((date) => {
                        const tasks = state.crews.flatMap((crew) => tasksOn(state, cascade, crew.id, date)).filter((task) => task.equipmentIds.includes(unit.id))
                        const hot = clash.has(`${unit.id}|${date}`)
                        return (
                          <td key={date} className={`space-y-1 border-l border-line p-1.5 ${tasks.length === 0 ? 'hatch' : ''}`}>
                            {tasks.map((task) => (
                              <div key={task.id} className={`rounded border px-1.5 py-1 leading-snug ${hot ? 'border-bad bg-[#fdecea]' : lock.state === 'locked' ? 'border-warn bg-[#fff4d6]' : 'border-line bg-paper'}`}>
                                <span className="font-semibold">{task.title}</span>
                              </div>
                            ))}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
          </tbody>
        </table>
      </div>
      <p className="text-[13px] text-muted">Red is a double booking. Amber is running late. Hatched cells are idle iron.</p>
    </div>
  )
}
