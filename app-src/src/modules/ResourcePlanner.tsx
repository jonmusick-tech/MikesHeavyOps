import { useMemo, useState } from 'react'
import { DISPATCH_CREWS, DISPATCH_FOREMEN } from '../data/seed'
import { uid, WEEK_DAYS } from '../lib/format'
import { useStore } from '../store/context'
import { Button, Field, Panel, Select } from '../components/ui'
import type { DispatchAssignment, DispatchKind } from '../types'

export function ResourcePlanner() {
  const { state, dispatch } = useStore()
  const [selected, setSelected] = useState<string | null>(null)
  const [kind, setKind] = useState<DispatchKind>('equipment')
  const [resourceId, setResourceId] = useState(state.equipment[0]?.id ?? '')
  const [jobId, setJobId] = useState(state.jobs[0]?.id ?? '')
  const [day, setDay] = useState<(typeof WEEK_DAYS)[number]>('Mon')

  const conflicts = useMemo(() => {
    const map = new Map<string, DispatchAssignment[]>()
    for (const row of state.dispatch) {
      const key = `${row.day}|${row.kind}|${row.resourceId}`
      map.set(key, [...(map.get(key) ?? []), row])
    }
    return [...map.values()].filter((rows) => new Set(rows.map((row) => row.jobId)).size > 1)
  }, [state.dispatch])

  const conflictIds = new Set(conflicts.flat().map((row) => row.id))

  const resourceOptions =
    kind === 'foreman'
      ? DISPATCH_FOREMEN
      : kind === 'crew'
        ? DISPATCH_CREWS
        : state.equipment.map((row) => ({ id: row.id, name: row.name }))

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Resource Planner</h1>
        <p className="text-sm text-[#5c6b78]">
          Weekly crew and heavy-iron dispatch board. Drag a card onto another job/day, or click a card and reassign it.
        </p>
      </div>

      {conflicts.length ? (
        <div className="rounded border border-[#b42318] bg-[#fdecea] px-3 py-2 text-sm text-[#b42318]">
          Double-booking: {conflicts.length} resource{conflicts.length === 1 ? '' : 's'} assigned to more than one job on the same day.
          Wednesday CAT 950 Loader is the seeded conflict — drag it to one job to clear the warning.
        </div>
      ) : (
        <div className="rounded border border-[#1f7a4d] bg-[#e8f6ee] px-3 py-2 text-sm text-[#1f7a4d]">No double-bookings on this week’s board.</div>
      )}

      <Panel title="Assign Resource">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Type">
            <Select
              value={kind}
              onChange={(e) => {
                const next = e.target.value as DispatchKind
                setKind(next)
                setResourceId(
                  next === 'foreman' ? DISPATCH_FOREMEN[0].id : next === 'crew' ? DISPATCH_CREWS[0].id : state.equipment[0]?.id ?? '',
                )
              }}
            >
              <option value="foreman">Foreman</option>
              <option value="crew">Crew</option>
              <option value="equipment">Equipment</option>
            </Select>
          </Field>
          <Field label="Resource">
            <Select value={resourceId} onChange={(e) => setResourceId(e.target.value)}>
              {resourceOptions.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Job">
            <Select value={jobId} onChange={(e) => setJobId(e.target.value)}>
              {state.jobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.number}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Day">
            <Select value={day} onChange={(e) => setDay(e.target.value as (typeof WEEK_DAYS)[number])}>
              {WEEK_DAYS.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end">
            <Button
              tone="amber"
              onClick={() => {
                const name = resourceOptions.find((row) => row.id === resourceId)?.name ?? resourceId
                dispatch({
                  type: 'addDispatch',
                  assignment: { id: uid('dp'), day, jobId, kind, resourceId, resourceName: name },
                })
              }}
            >
              Add to Board
            </Button>
          </div>
        </div>
      </Panel>

      <div className="overflow-x-auto">
        <div className="grid min-w-[980px] grid-cols-[140px_repeat(6,1fr)] gap-2">
          <div />
          {WEEK_DAYS.map((item) => (
            <div key={item} className="text-center text-[11px] font-semibold uppercase tracking-wide text-[#5c6b78]">
              {item}
            </div>
          ))}
          {state.jobs.map((job) => (
            <JobRow
              key={job.id}
              jobId={job.id}
              label={`${job.number}`}
              selected={selected}
              conflictIds={conflictIds}
              onSelect={setSelected}
            />
          ))}
        </div>
      </div>

      {selected ? (
        <Panel title="Reassign Selected Card">
          <div className="flex flex-wrap gap-2">
            {state.jobs.map((job) =>
              WEEK_DAYS.map((item) => (
                <Button
                  key={`${job.id}-${item}`}
                  onClick={() => {
                    dispatch({ type: 'moveDispatch', id: selected, jobId: job.id, day: item })
                    setSelected(null)
                  }}
                >
                  {job.number} · {item}
                </Button>
              )),
            )}
          </div>
        </Panel>
      ) : null}
    </div>
  )
}

function JobRow({
  jobId,
  label,
  selected,
  conflictIds,
  onSelect,
}: {
  jobId: string
  label: string
  selected: string | null
  conflictIds: Set<string>
  onSelect: (id: string) => void
}) {
  const { state, dispatch } = useStore()
  return (
    <>
      <div className="flex items-center rounded bg-[#0b1c2c] px-2 text-xs font-semibold text-white">{label}</div>
      {WEEK_DAYS.map((day) => (
        <div
          key={`${jobId}-${day}`}
          className="min-h-28 rounded border border-[#d7d0c3] bg-white p-1"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            const id = event.dataTransfer.getData('text/plain')
            if (id) dispatch({ type: 'moveDispatch', id, jobId, day })
          }}
        >
          {state.dispatch
            .filter((row) => row.jobId === jobId && row.day === day)
            .map((row) => (
              <button
                key={row.id}
                type="button"
                draggable
                onDragStart={(event) => event.dataTransfer.setData('text/plain', row.id)}
                onClick={() => onSelect(row.id)}
                className={`mb-1 block w-full rounded px-1.5 py-1 text-left text-[10px] ${
                  conflictIds.has(row.id)
                    ? 'bg-[#fdecea] text-[#b42318]'
                    : selected === row.id
                      ? 'bg-[#e0a01a] text-[#1a1406]'
                      : 'bg-[#efe9dc] text-[#1c2834]'
                }`}
              >
                <span className="font-semibold uppercase">{row.kind}</span> {row.resourceName}
              </button>
            ))}
        </div>
      ))}
    </>
  )
}
