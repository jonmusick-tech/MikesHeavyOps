import { useMemo, useState } from 'react'
import { FOREMEN } from '../data/seed'
import { todayIso, uid, parseNum } from '../lib/format'
import { useStore } from '../store/context'
import { Button, Field, Panel, ScrollTable, Select, TextInput } from '../components/ui'
import type { TimeCardLine } from '../types'

export function TimeCard() {
  const { state, dispatch, job } = useStore()
  const [date, setDate] = useState(todayIso())
  const [foreman, setForeman] = useState(FOREMEN[0])
  const [weather, setWeather] = useState('Clear, 64F')
  const [diary, setDiary] = useState('')
  const [crewSize, setCrewSize] = useState(8)
  const [lines, setLines] = useState<TimeCardLine[]>([])
  const [message, setMessage] = useState('')

  const jobCards = useMemo(
    () => state.timecards.filter((card) => card.jobId === job?.id).slice().reverse(),
    [state.timecards, job?.id],
  )

  if (!job) return <div className="panel p-4">Select or create a HeavyJob project first.</div>

  const ensureLines = () => {
    if (lines.length) return lines
    return job.costCodes.slice(0, 2).map((code) => ({
      costCodeId: code.id,
      regularHrs: 0,
      otHrs: 0,
      dtHrs: 0,
      equipHrs: 0,
      qtyInstalled: 0,
    }))
  }

  const working = lines.length ? lines : ensureLines()

  const updateLine = (costCodeId: string, patch: Partial<TimeCardLine>) => {
    setLines(working.map((line) => (line.costCodeId === costCodeId ? { ...line, ...patch } : line)))
  }

  const downloadCsv = () => {
    const header = 'Date,Foreman,Job,Cost Code,Reg Hrs,OT Hrs,DT Hrs,Equip Hrs,Qty'
    const rows = state.timecards.flatMap((card) =>
      card.lines.map((line) => {
        const code = state.jobs.find((row) => row.id === card.jobId)?.costCodes.find((c) => c.id === line.costCodeId)
        const jobName = state.jobs.find((row) => row.id === card.jobId)?.number ?? card.jobId
        return [card.date, card.foreman, jobName, code?.code ?? line.costCodeId, line.regularHrs, line.otHrs, line.dtHrs, line.equipHrs, line.qtyInstalled].join(',')
      }),
    )
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'heavyjob-payroll-export.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Foreman Daily Time Card</h1>
          <p className="text-sm text-[#5c6b78]">
            {job.number} · {job.name}
          </p>
        </div>
        <Button onClick={downloadCsv}>Download Payroll CSV</Button>
      </div>

      <Panel title="Daily Entry">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Date">
            <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Foreman">
            <Select value={foreman} onChange={(e) => setForeman(e.target.value)}>
              {FOREMEN.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Job">
            <TextInput value={`${job.number} ${job.name}`} readOnly />
          </Field>
          <Field label="Crew Size">
            <TextInput className="tabular" value={crewSize} onChange={(e) => setCrewSize(parseNum(e.target.value))} />
          </Field>
          <Field label="Weather">
            <TextInput value={weather} onChange={(e) => setWeather(e.target.value)} />
          </Field>
          <div className="sm:col-span-2 lg:col-span-3">
            <Field label="Daily Diary">
              <TextInput value={diary} onChange={(e) => setDiary(e.target.value)} placeholder="What the crew installed, delays, inspections…" />
            </Field>
          </div>
        </div>

        <div className="mt-3">
          <div className="mb-2 flex flex-wrap gap-2">
            {job.costCodes.map((code) => {
              const on = working.some((line) => line.costCodeId === code.id)
              return (
                <button
                  key={code.id}
                  type="button"
                  className={`rounded border px-2 py-1 text-[11px] ${on ? 'border-[#0b1c2c] bg-[#0b1c2c] text-white' : 'border-[#d7d0c3] bg-white'}`}
                  onClick={() => {
                    if (on) setLines(working.filter((line) => line.costCodeId !== code.id))
                    else
                      setLines([
                        ...working,
                        { costCodeId: code.id, regularHrs: 0, otHrs: 0, dtHrs: 0, equipHrs: 0, qtyInstalled: 0 },
                      ])
                  }}
                >
                  {code.code} {code.description}
                </button>
              )
            })}
          </div>
          <ScrollTable>
            <table className="data min-w-[760px]">
              <thead>
                <tr>
                  <th>Cost Code</th>
                  <th>Reg Hrs</th>
                  <th>OT Hrs</th>
                  <th>DT Hrs</th>
                  <th>Equip Hrs</th>
                  <th>Qty Installed</th>
                </tr>
              </thead>
              <tbody>
                {working.map((line) => {
                  const code = job.costCodes.find((row) => row.id === line.costCodeId)
                  return (
                    <tr key={line.costCodeId}>
                      <td>
                        {code?.code} {code?.description}
                      </td>
                      {(['regularHrs', 'otHrs', 'dtHrs', 'equipHrs', 'qtyInstalled'] as const).map((key) => (
                        <td key={key}>
                          <TextInput
                            className="tabular w-20"
                            value={line[key]}
                            onChange={(e) => updateLine(line.costCodeId, { [key]: parseNum(e.target.value) })}
                          />
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </ScrollTable>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            tone="amber"
            onClick={() => {
              dispatch({
                type: 'submitTimecard',
                card: {
                  id: uid('tc'),
                  jobId: job.id,
                  date,
                  foreman,
                  weather,
                  diary: diary || 'Daily production posted from HeavyJob timecard.',
                  crewSize,
                  laborRate: 32.5,
                  burdenPct: 36,
                  equipRate: 118,
                  lines: working,
                },
              })
              setMessage('Timecard posted. Job costing, production history, and payroll export are updated.')
              setDiary('')
              setLines([])
            }}
          >
            Submit Timecard
          </Button>
          {message ? <span className="text-sm text-[#1f7a4d]">{message}</span> : null}
        </div>
      </Panel>

      <Panel title="Payroll Export Preview">
        <ScrollTable>
          <table className="data min-w-[860px]">
            <thead>
              <tr>
                <th>Date</th>
                <th>Foreman</th>
                <th>Diary</th>
                <th>Codes</th>
                <th>Hours</th>
                <th>Qty</th>
              </tr>
            </thead>
            <tbody>
              {jobCards.map((card) => (
                <tr key={card.id}>
                  <td>{card.date}</td>
                  <td>{card.foreman}</td>
                  <td>{card.diary}</td>
                  <td>{card.lines.map((line) => job.costCodes.find((c) => c.id === line.costCodeId)?.code).join(', ')}</td>
                  <td className="tabular">
                    {card.lines.reduce((sum, line) => sum + line.regularHrs + line.otHrs + line.dtHrs, 0).toFixed(1)}
                  </td>
                  <td className="tabular">{card.lines.reduce((sum, line) => sum + line.qtyInstalled, 0).toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </Panel>
    </div>
  )
}
