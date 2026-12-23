import { useState } from 'react'
import { daysBetween, parseNum, todayIso, uid } from '../lib/format'
import { useStore } from '../store/context'
import { Button, Field, Kpi, Panel, ScrollTable, Select, TextInput } from '../components/ui'
import type { SafetyType } from '../types'

export function Safety() {
  const { state, dispatch, job } = useStore()
  const [type, setType] = useState<SafetyType>('JHA')
  const [topic, setTopic] = useState('')
  const [foreman, setForeman] = useState('Luis Herrera')
  const [crewSigned, setCrewSigned] = useState(8)
  const [crewSize, setCrewSize] = useState(8)
  const [hazards, setHazards] = useState('')
  const incidentFree = daysBetween(state.incidentFreeSince, todayIso())
  const signed = state.safety.reduce((sum, row) => sum + row.crewSigned, 0)
  const seats = state.safety.reduce((sum, row) => sum + row.crewSize, 0)

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">HeavyJob Safety</h1>
        <p className="text-sm text-[#5c6b78]">Daily JHA / toolbox talk log, crew sign-off, and incident-free days.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Incident-free days" value={String(incidentFree)} hint={`Since ${state.incidentFreeSince}`} tone="good" />
        <Kpi label="Meetings logged" value={String(state.safety.length)} />
        <Kpi label="Crew sign-off" value={`${signed} / ${seats}`} hint="Signed vs rostered" tone={signed < seats ? 'warn' : 'good'} />
      </div>

      <Panel title="Log JHA or Toolbox Talk">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value as SafetyType)}>
              <option>JHA</option>
              <option>Toolbox Talk</option>
            </Select>
          </Field>
          <Field label="Job">
            <TextInput value={job ? `${job.number} ${job.name}` : ''} readOnly />
          </Field>
          <Field label="Foreman">
            <TextInput value={foreman} onChange={(e) => setForeman(e.target.value)} />
          </Field>
          <Field label="Topic">
            <TextInput value={topic} onChange={(e) => setTopic(e.target.value)} />
          </Field>
          <Field label="Crew Signed">
            <TextInput className="tabular" value={crewSigned} onChange={(e) => setCrewSigned(parseNum(e.target.value))} />
          </Field>
          <Field label="Crew Size">
            <TextInput className="tabular" value={crewSize} onChange={(e) => setCrewSize(parseNum(e.target.value))} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Hazards / Controls">
              <TextInput value={hazards} onChange={(e) => setHazards(e.target.value)} />
            </Field>
          </div>
        </div>
        <div className="mt-3">
          <Button
            tone="amber"
            onClick={() => {
              if (!topic.trim() || !job) return
              dispatch({
                type: 'addSafety',
                log: {
                  id: uid('sf'),
                  jobId: job.id,
                  date: todayIso(),
                  type,
                  topic,
                  foreman,
                  crewSigned,
                  crewSize,
                  hazards,
                },
              })
              setTopic('')
              setHazards('')
            }}
          >
            Save Safety Log
          </Button>
        </div>
      </Panel>

      <Panel title="Safety Log">
        <ScrollTable>
          <table className="data min-w-[860px]">
            <thead>
              <tr>
                <th>Date</th>
                <th>Job</th>
                <th>Type</th>
                <th>Topic</th>
                <th>Foreman</th>
                <th>Sign-off</th>
                <th>Hazards</th>
              </tr>
            </thead>
            <tbody>
              {state.safety.map((log) => (
                <tr key={log.id}>
                  <td>{log.date}</td>
                  <td>{state.jobs.find((row) => row.id === log.jobId)?.number}</td>
                  <td>{log.type}</td>
                  <td>{log.topic}</td>
                  <td>{log.foreman}</td>
                  <td className="tabular">
                    {log.crewSigned}/{log.crewSize}
                  </td>
                  <td>{log.hazards}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </Panel>
    </div>
  )
}
