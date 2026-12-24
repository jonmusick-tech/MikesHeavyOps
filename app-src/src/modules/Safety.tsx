import { useState } from 'react'
import { daysBetween, downloadCsv, parseNum, todayIso, uid } from '../lib/format'
import { useStore } from '../store/context'
import { Button, EmptyState, Field, Kpi, Panel, ScrollTable, Select, TextArea, TextInput } from '../components/ui'
import type { InspectionItem, SafetyKind, SafetyRecord } from '../types'

const DEFAULT_ITEMS = ['Brakes / steering', 'Lights / backup alarm', 'Hydraulics / leaks', 'Fire extinguisher', 'Guards / glass', 'Tires / tracks']

export function Safety() {
  const { state, dispatch, job } = useStore()
  const [editing, setEditing] = useState<SafetyRecord | null>(null)
  const incidentFree = daysBetween(state.incidentFreeSince, todayIso())
  const signed = state.safety.reduce((sum, row) => sum + row.crewSigned, 0)
  const seats = state.safety.reduce((sum, row) => sum + row.crewSize, 0)
  const openItems = state.safety.filter((row) => row.status === 'Open').length
  const incidents = state.safety.filter((row) => row.kind === 'Incident' || row.kind === 'Near Miss').length

  const startNew = (kind: SafetyKind) => {
    setEditing({
      id: uid('sf'),
      jobId: job?.id ?? state.jobs[0]?.id ?? '',
      date: todayIso(),
      kind,
      status: 'Open',
      topic: '',
      foreman: state.rateBook.employees.find((row) => row.role === 'Foreman')?.name ?? '',
      crewSigned: 0,
      crewSize: 0,
      attendees: [],
      hazards: '',
      notes: '',
      equipmentId: kind === 'Inspection' ? state.equipment[0]?.id : undefined,
      inspectionItems:
        kind === 'Inspection'
          ? DEFAULT_ITEMS.map((label) => ({ id: uid('ii'), label, pass: true, notes: '' }))
          : undefined,
      severity: kind === 'Incident' || kind === 'Near Miss' ? 'Medium' : undefined,
    })
  }

  const exportCsv = () => {
    downloadCsv('safety-log.csv', [
      ['Date', 'Job', 'Kind', 'Status', 'Topic', 'Foreman', 'Signed', 'Crew', 'Hazards'],
      ...state.safety.map((row) => [
        row.date,
        state.jobs.find((jobRow) => jobRow.id === row.jobId)?.number ?? row.jobId,
        row.kind,
        row.status,
        row.topic,
        row.foreman,
        row.crewSigned,
        row.crewSize,
        row.hazards,
      ]),
    ])
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">HCSS Safety</h1>
          <p className="text-sm text-[#526170]">JHAs, pre-trip inspections, toolbox talks, and incident / near-miss reports.</p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <Button onClick={exportCsv}>Export CSV</Button>
          <Button onClick={() => window.print()}>Print</Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Incident-free days" value={String(incidentFree)} hint={`Since ${state.incidentFreeSince}`} tone="good" />
        <Kpi label="Open safety items" value={String(openItems)} tone={openItems ? 'warn' : 'good'} />
        <Kpi label="Crew sign-off" value={`${signed} / ${seats}`} hint="Signed vs rostered" tone={signed < seats ? 'warn' : 'good'} />
        <Kpi label="Incidents / near misses" value={String(incidents)} tone={incidents ? 'warn' : 'good'} />
      </div>

      <div className="no-print flex flex-wrap gap-2">
        <Button tone="amber" onClick={() => startNew('JHA')}>
          New JHA
        </Button>
        <Button onClick={() => startNew('Inspection')}>New Pre-Trip Inspection</Button>
        <Button onClick={() => startNew('Toolbox Talk')}>New Toolbox Talk</Button>
        <Button onClick={() => startNew('Incident')}>Incident Report</Button>
        <Button onClick={() => startNew('Near Miss')}>Near-Miss Report</Button>
      </div>

      {editing ? (
        <Panel title={`${editing.kind} Record`}>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Job">
              <Select value={editing.jobId} onChange={(e) => setEditing({ ...editing, jobId: e.target.value })}>
                {state.jobs.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.number}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Date">
              <TextInput type="date" value={editing.date} onChange={(e) => setEditing({ ...editing, date: e.target.value })} />
            </Field>
            <Field label="Foreman / Reporter">
              <TextInput value={editing.foreman} onChange={(e) => setEditing({ ...editing, foreman: e.target.value })} />
            </Field>
            <Field label="Topic">
              <TextInput value={editing.topic} onChange={(e) => setEditing({ ...editing, topic: e.target.value })} />
            </Field>
            <Field label="Crew Signed">
              <TextInput className="tabular" value={editing.crewSigned} onChange={(e) => setEditing({ ...editing, crewSigned: parseNum(e.target.value) })} />
            </Field>
            <Field label="Crew Size">
              <TextInput className="tabular" value={editing.crewSize} onChange={(e) => setEditing({ ...editing, crewSize: parseNum(e.target.value) })} />
            </Field>
            {editing.kind === 'Inspection' ? (
              <Field label="Equipment">
                <Select value={editing.equipmentId ?? ''} onChange={(e) => setEditing({ ...editing, equipmentId: e.target.value })}>
                  {state.equipment.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.code} · {unit.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            {editing.kind === 'Incident' || editing.kind === 'Near Miss' ? (
              <Field label="Severity">
                <Select
                  value={editing.severity ?? 'Medium'}
                  onChange={(e) => setEditing({ ...editing, severity: e.target.value as SafetyRecord['severity'] })}
                >
                  <option>Low</option>
                  <option>Medium</option>
                  <option>High</option>
                </Select>
              </Field>
            ) : null}
          </div>
          <div className="mt-2 grid gap-2 lg:grid-cols-2">
            <Field label="Hazards / Controls">
              <TextArea value={editing.hazards} onChange={(e) => setEditing({ ...editing, hazards: e.target.value })} />
            </Field>
            <Field label="Attendance / Notes">
              <TextArea
                value={editing.notes}
                onChange={(e) => setEditing({ ...editing, notes: e.target.value, attendees: e.target.value.split(',').map((item) => item.trim()).filter(Boolean) })}
                placeholder="Crew attendance, comma separated"
              />
            </Field>
          </div>
          {editing.inspectionItems ? (
            <div className="mt-3 space-y-2">
              {editing.inspectionItems.map((item) => (
                <InspectionRow
                  key={item.id}
                  item={item}
                  onChange={(next) =>
                    setEditing({
                      ...editing,
                      inspectionItems: editing.inspectionItems?.map((row) => (row.id === item.id ? next : row)),
                    })
                  }
                />
              ))}
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              tone="amber"
              onClick={() => {
                if (!editing.topic.trim() || !editing.jobId) return
                dispatch({ type: 'saveSafety', record: editing })
                const failed = (editing.inspectionItems ?? []).some((item) => !item.pass)
                if (editing.kind === 'Inspection' && failed && confirm('Inspection failed. Create an Equipment360 work order?')) {
                  dispatch({ type: 'inspectionToWorkOrder', safetyId: editing.id })
                }
                setEditing(null)
              }}
            >
              Save Record
            </Button>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
          </div>
        </Panel>
      ) : null}

      {state.safety.length === 0 ? <EmptyState title="No safety records" detail="Log a JHA, inspection, toolbox talk, or incident." /> : null}

      <Panel title="Safety Log">
        <ScrollTable>
          <table className="data min-w-[980px]">
            <thead>
              <tr>
                <th>Date</th>
                <th>Job</th>
                <th>Kind</th>
                <th>Topic</th>
                <th>Foreman</th>
                <th>Sign-off</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {state.safety.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-sm text-[#526170]">
                    No safety records yet. Log a JHA, inspection, toolbox talk, or incident.
                  </td>
                </tr>
              ) : null}
              {state.safety.map((log) => (
                <tr key={log.id}>
                  <td>{log.date}</td>
                  <td>{state.jobs.find((row) => row.id === log.jobId)?.number}</td>
                  <td>{log.kind}</td>
                  <td>
                    {log.topic}
                    <div className="text-[11px] text-[#526170]">{log.hazards}</div>
                    {log.workOrderId ? <div className="text-[11px] text-[#b42318]">Work order created</div> : null}
                  </td>
                  <td>{log.foreman}</td>
                  <td className="tabular">
                    {log.crewSigned}/{log.crewSize}
                  </td>
                  <td>{log.status}</td>
                  <td className="space-x-2 whitespace-nowrap">
                    <button type="button" className="underline" onClick={() => setEditing(log)}>
                      Edit
                    </button>
                    {log.status === 'Open' ? (
                      <button type="button" onClick={() => dispatch({ type: 'closeSafety', id: log.id })}>
                        Close
                      </button>
                    ) : null}
                    {log.kind === 'Inspection' && (log.inspectionItems ?? []).some((item) => !item.pass) && !log.workOrderId ? (
                      <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'inspectionToWorkOrder', safetyId: log.id })}>
                        Create WO
                      </button>
                    ) : null}
                    <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'deleteSafety', id: log.id })}>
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

function InspectionRow({ item, onChange }: { item: InspectionItem; onChange: (item: InspectionItem) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_120px_1fr]">
      <div className="self-center text-sm">{item.label}</div>
      <Select value={item.pass ? 'Pass' : 'Fail'} onChange={(e) => onChange({ ...item, pass: e.target.value === 'Pass' })}>
        <option>Pass</option>
        <option>Fail</option>
      </Select>
      <TextInput value={item.notes} onChange={(e) => onChange({ ...item, notes: e.target.value })} placeholder="Notes" />
    </div>
  )
}
