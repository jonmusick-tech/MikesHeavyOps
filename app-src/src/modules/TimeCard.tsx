import { useMemo, useState } from 'react'
import { MicButton } from '../components/MicButton'
import { equipmentHourlyRate } from '../lib/calc'
import { exportTimecardsCsv } from '../lib/export'
import { parseNum, todayIso, uid } from '../lib/format'
import { useStore } from '../store/context'
import { Button, EmptyState, Field, Panel, ScrollTable, Select, TextInput } from '../components/ui'
import type { DispatchShift, TimeCard as TimeCardModel, TimeCardLine } from '../types'

function blankLine(costCodeId: string, employeeId: string, laborClassId: string, laborRate: number, burdenPct: number): TimeCardLine {
  return {
    id: uid('tl'),
    costCodeId,
    employeeId,
    laborClassId,
    regularHrs: 0,
    otHrs: 0,
    dtHrs: 0,
    equipmentId: '',
    equipHrs: 0,
    qtyInstalled: 0,
    laborRate,
    burdenPct,
    equipRate: 0,
  }
}

export function TimeCard() {
  const { state, dispatch, job } = useStore()
  const employees = state.rateBook.employees.filter((row) => row.active)
  const foremen = employees.filter((row) => row.role === 'Foreman')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [date, setDate] = useState(todayIso())
  const [foreman, setForeman] = useState(foremen[0]?.name ?? employees[0]?.name ?? '')
  const [weather, setWeather] = useState('Clear')
  const [shift, setShift] = useState<DispatchShift>('Day')
  const [diary, setDiary] = useState('')
  const [lines, setLines] = useState<TimeCardLine[]>([])
  const [message, setMessage] = useState('')

  const jobCards = useMemo(() => state.timecards.filter((card) => card.jobId === job?.id).slice().reverse(), [state.timecards, job?.id])

  if (!job) return <EmptyState title="No job selected" detail="Create or convert a HeavyJob project before posting time cards." />

  const defaultEmployee = employees[0]
  const defaultClass = state.rateBook.laborClasses.find((row) => row.id === defaultEmployee?.laborClassId) ?? state.rateBook.laborClasses[0]

  const startNew = () => {
    setEditingId(null)
    setDate(todayIso())
    setDiary('')
    setLines(job.costCodes[0] ? [blankLine(job.costCodes[0].id, defaultEmployee?.id ?? '', defaultClass?.id ?? '', defaultClass?.baseRate ?? 0, defaultClass?.burdenPct ?? 0)] : [])
    setMessage('')
  }

  const loadCard = (card: TimeCardModel) => {
    setEditingId(card.id)
    setDate(card.date)
    setForeman(card.foreman)
    setWeather(card.weather)
    setShift(card.shift)
    setDiary(card.diary)
    setLines(card.lines)
    setMessage('')
  }

  const updateLine = (id: string, patch: Partial<TimeCardLine>) => {
    setLines((prev) => prev.map((line) => (line.id === id ? { ...line, ...patch } : line)))
  }

  const save = () => {
    if (!lines.length) return
    const card: TimeCardModel = {
      id: editingId ?? uid('tc'),
      jobId: job.id,
      date,
      foreman,
      weather,
      shift,
      diary,
      crewSize: new Set(lines.map((line) => line.employeeId).filter(Boolean)).size || lines.length,
      laborRate: defaultClass?.baseRate ?? 32.5,
      burdenPct: defaultClass?.burdenPct ?? 36,
      equipRate: 0,
      lines,
    }
    dispatch({ type: 'saveTimecard', card })
    setMessage(editingId ? 'Time card updated. Job costing recalculated.' : 'Time card posted. Job costing, production, and dashboard updated.')
    setEditingId(card.id)
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Foreman Daily Time Card</h1>
          <p className="text-sm text-[#526170]">
            {job.number} · {job.name}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => exportTimecardsCsv(state)}>Export Payroll CSV</Button>
          <Button tone="amber" onClick={startNew}>
            New Time Card
          </Button>
        </div>
      </div>

      <Panel title={editingId ? 'Edit Time Card' : 'Daily Entry'}>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Job">
            <Select value={job.id} onChange={(e) => dispatch({ type: 'selectJob', id: e.target.value })}>
              {state.jobs.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.number} · {row.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date">
            <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Foreman">
            <Select value={foreman} onChange={(e) => setForeman(e.target.value)}>
              {(foremen.length ? foremen : employees).map((row) => (
                <option key={row.id}>{row.name}</option>
              ))}
              {!employees.length ? <option value={foreman}>{foreman || 'Foreman'}</option> : null}
            </Select>
          </Field>
          <Field label="Shift">
            <Select value={shift} onChange={(e) => setShift(e.target.value as DispatchShift)}>
              <option>Day</option>
              <option>Night</option>
            </Select>
          </Field>
          <Field label="Weather">
            <TextInput value={weather} onChange={(e) => setWeather(e.target.value)} />
          </Field>
          <div className="sm:col-span-2 lg:col-span-3">
            <Field label="Daily Diary">
              <TextInput value={diary} onChange={(e) => setDiary(e.target.value)} placeholder="What the crew installed, delays, inspections…" />
            </Field>
            <div className="mt-1.5">
              <MicButton label="daily diary" onText={(text) => setDiary((prev) => `${prev} ${text}`.trim())} />
            </div>
          </div>
        </div>

        <div className="mt-3">
          <div className="mb-2 flex justify-end">
            <Button
              onClick={() =>
                setLines([
                  ...lines,
                  blankLine(job.costCodes[0]?.id ?? '', defaultEmployee?.id ?? '', defaultClass?.id ?? '', defaultClass?.baseRate ?? 0, defaultClass?.burdenPct ?? 0),
                ])
              }
            >
              Add Crew Line
            </Button>
          </div>
          <ScrollTable>
            <table className="data min-w-[1100px]">
              <thead>
                <tr>
                  <th>Cost Code</th>
                  <th>Employee</th>
                  <th>Reg</th>
                  <th>OT</th>
                  <th>DT</th>
                  <th>Equipment</th>
                  <th>Equip Hrs</th>
                  <th>Qty</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.id}>
                    <td>
                      <Select value={line.costCodeId} onChange={(e) => updateLine(line.id, { costCodeId: e.target.value })}>
                        {job.costCodes.map((code) => (
                          <option key={code.id} value={code.id}>
                            {code.code} {code.description}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td>
                      <Select
                        value={line.employeeId}
                        onChange={(e) => {
                          const employee = employees.find((row) => row.id === e.target.value)
                          const labor = state.rateBook.laborClasses.find((row) => row.id === employee?.laborClassId)
                          updateLine(line.id, {
                            employeeId: e.target.value,
                            laborClassId: labor?.id ?? '',
                            laborRate: labor?.baseRate ?? line.laborRate,
                            burdenPct: labor?.burdenPct ?? line.burdenPct,
                          })
                        }}
                      >
                        <option value="">Crew / class</option>
                        {employees.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.name}
                          </option>
                        ))}
                      </Select>
                    </td>
                    {(['regularHrs', 'otHrs', 'dtHrs'] as const).map((key) => (
                      <td key={key}>
                        <TextInput className="tabular w-16" value={line[key]} onChange={(e) => updateLine(line.id, { [key]: parseNum(e.target.value) })} />
                      </td>
                    ))}
                    <td>
                      <Select
                        value={line.equipmentId}
                        onChange={(e) => {
                          const unit = state.equipment.find((row) => row.id === e.target.value)
                          updateLine(line.id, { equipmentId: e.target.value, equipRate: unit ? equipmentHourlyRate(unit) : 0 })
                        }}
                      >
                        <option value="">None</option>
                        {state.equipment
                          .filter((unit) => unit.status !== 'Retired')
                          .map((unit) => (
                            <option key={unit.id} value={unit.id}>
                              {unit.code} · {unit.name}
                            </option>
                          ))}
                      </Select>
                    </td>
                    <td>
                      <TextInput className="tabular w-16" value={line.equipHrs} onChange={(e) => updateLine(line.id, { equipHrs: parseNum(e.target.value) })} />
                    </td>
                    <td>
                      <TextInput className="tabular w-20" value={line.qtyInstalled} onChange={(e) => updateLine(line.id, { qtyInstalled: parseNum(e.target.value) })} />
                    </td>
                    <td>
                      <button type="button" className="text-[#b42318]" onClick={() => setLines(lines.filter((row) => row.id !== line.id))}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button tone="amber" onClick={save}>
            {editingId ? 'Save Time Card' : 'Submit Time Card'}
          </Button>
          {editingId ? (
            <Button
              onClick={() => {
                if (confirm('Delete this time card?')) {
                  dispatch({ type: 'deleteTimecard', id: editingId })
                  startNew()
                }
              }}
            >
              Delete Time Card
            </Button>
          ) : null}
          {message ? <span className="text-sm text-[#1f7a4d]">{message}</span> : null}
        </div>
      </Panel>

      <Panel title="Posted Time Cards">
        <ScrollTable>
          <table className="data min-w-[860px]">
            <thead>
              <tr>
                <th>Date</th>
                <th>Foreman</th>
                <th>Shift</th>
                <th>Diary</th>
                <th>Hours</th>
                <th>Qty</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {jobCards.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-sm text-[#526170]">
                    No time cards posted for this job yet. Fill the daily entry and submit to move job cost.
                  </td>
                </tr>
              ) : null}
              {jobCards.map((card) => (
                <tr key={card.id}>
                  <td>{card.date}</td>
                  <td>{card.foreman}</td>
                  <td>{card.shift}</td>
                  <td>{card.diary}</td>
                  <td className="tabular">{card.lines.reduce((sum, line) => sum + line.regularHrs + line.otHrs + line.dtHrs, 0).toFixed(1)}</td>
                  <td className="tabular">{card.lines.reduce((sum, line) => sum + line.qtyInstalled, 0).toFixed(1)}</td>
                  <td className="space-x-2">
                    <button type="button" className="text-[#0b1c2c] underline" onClick={() => loadCard(card)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="text-[#b42318]"
                      onClick={() => {
                        if (confirm('Delete this time card?')) dispatch({ type: 'deleteTimecard', id: card.id })
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </Panel>
    </div>
  )
}
