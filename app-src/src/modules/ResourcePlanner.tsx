import { useMemo, useState } from 'react'
import { addDays, startOfWeek, todayIso, uid, weekDates, weekdayLabel } from '../lib/format'
import { useStore } from '../store/context'
import { Button, Field, Panel, Select } from '../components/ui'
import type { DispatchAssignment, DispatchKind, DispatchShift } from '../types'

export function ResourcePlanner() {
  const { state, dispatch } = useStore()
  const [weekStart, setWeekStart] = useState(startOfWeek())
  const [selected, setSelected] = useState<string | null>(null)
  const [kind, setKind] = useState<DispatchKind>('equipment')
  const [resourceId, setResourceId] = useState(state.equipment[0]?.id ?? '')
  const [jobId, setJobId] = useState(state.jobs[0]?.id ?? '')
  const [date, setDate] = useState(todayIso())
  const [shift, setShift] = useState<DispatchShift>('Day')
  const [filterJob, setFilterJob] = useState('')
  const [filterKind, setFilterKind] = useState('')
  const dates = weekDates(weekStart)
  const crews = state.crews.map((row) => ({ id: row.id, name: `${row.code} ${row.name}` }))

  const visible = state.dispatch.filter((row) => {
    if (!dates.includes(row.date)) return false
    if (filterJob && row.jobId !== filterJob) return false
    if (filterKind && row.kind !== filterKind) return false
    return true
  })

  const conflicts = useMemo(() => {
    const map = new Map<string, DispatchAssignment[]>()
    for (const row of state.dispatch) {
      const key = `${row.date}|${row.shift}|${row.kind}|${row.resourceId}`
      map.set(key, [...(map.get(key) ?? []), row])
    }
    return [...map.values()].filter((rows) => new Set(rows.map((row) => row.jobId)).size > 1)
  }, [state.dispatch])

  const conflictIds = new Set(conflicts.flat().map((row) => row.id))
  const downIds = new Set(state.equipment.filter((unit) => unit.status === 'Down' || unit.status === 'Retired').map((unit) => unit.id))

  const foremen = state.rateBook.employees.filter((row) => row.active && row.role === 'Foreman')
  const resourceOptions =
    kind === 'foreman'
      ? foremen.map((row) => ({ id: row.id, name: row.name }))
      : kind === 'crew'
        ? crews
        : state.equipment.filter((row) => row.status !== 'Retired').map((row) => ({ id: row.id, name: `${row.code} · ${row.name}` }))

  const jobs = filterJob ? state.jobs.filter((job) => job.id === filterJob) : state.jobs

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Resource Planner</h1>
          <p className="text-sm text-[#526170]">Daily and weekly crew and equipment dispatch. Drag a card or reassign it from the board. Tagged-out machines cannot be added.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setWeekStart(addDays(weekStart, -7))}>Previous Week</Button>
          <Button onClick={() => setWeekStart(startOfWeek())}>This Week</Button>
          <Button onClick={() => setWeekStart(addDays(weekStart, 7))}>Next Week</Button>
          <Button
            tone="amber"
            onClick={() => {
              const fromDate = addDays(date, -1)
              dispatch({ type: 'copyDispatchDay', fromDate, toDate: date })
            }}
          >
            Copy Previous Day&apos;s Dispatch
          </Button>
        </div>
      </div>

      {conflicts.length ? (
        <div className="rounded border border-[#b42318] bg-[#fdecea] px-3 py-2 text-sm text-[#b42318]">
          Double-booking: {conflicts.length} resource{conflicts.length === 1 ? '' : 's'} assigned to more than one job on the same date and shift.
        </div>
      ) : (
        <div className="rounded border border-[#1f7a4d] bg-[#e8f6ee] px-3 py-2 text-sm text-[#1f7a4d]">No double-bookings on the dispatch board.</div>
      )}

      {state.equipment.some((unit) => unit.status === 'Down') ? (
        <div className="rounded border border-[#b86e00] bg-[#fff4d6] px-3 py-2 text-sm text-[#b86e00]">
          Down equipment: {state.equipment.filter((unit) => unit.status === 'Down').map((unit) => unit.code).join(', ')}. These units are highlighted if dispatched.
        </div>
      ) : null}

      <Panel title="Assign Resource">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <Field label="Type">
            <Select
              value={kind}
              onChange={(e) => {
                const next = e.target.value as DispatchKind
                setKind(next)
                setResourceId(next === 'foreman' ? foremen[0]?.id ?? '' : next === 'crew' ? crews[0]?.id ?? '' : state.equipment[0]?.id ?? '')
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
          <Field label="Date">
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Shift">
            <Select value={shift} onChange={(e) => setShift(e.target.value as DispatchShift)}>
              <option>Day</option>
              <option>Night</option>
            </Select>
          </Field>
          <div className="flex items-end">
            <Button
              tone="amber"
              onClick={() => {
                if (!resourceId || !jobId) return
                const name = resourceOptions.find((row) => row.id === resourceId)?.name ?? resourceId
                dispatch({
                  type: 'saveDispatch',
                  assignment: { id: uid('dp'), date, day: weekdayLabel(date), shift, jobId, kind, resourceId, resourceName: name },
                })
              }}
            >
              Add to Board
            </Button>
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <Field label="Filter Job">
            <Select value={filterJob} onChange={(e) => setFilterJob(e.target.value)}>
              <option value="">All jobs</option>
              {state.jobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.number}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Filter Type">
            <Select value={filterKind} onChange={(e) => setFilterKind(e.target.value)}>
              <option value="">All resources</option>
              <option value="foreman">Foreman</option>
              <option value="crew">Crew</option>
              <option value="equipment">Equipment</option>
            </Select>
          </Field>
        </div>
      </Panel>

      {state.jobs.length === 0 ? (
        <div className="rounded border border-[#cbd3db] bg-white px-3 py-6 text-center text-sm text-[#526170]">
          No jobs to dispatch. Convert a won bid or create a HeavyJob project first.
        </div>
      ) : (
      <div className="overflow-x-auto">
        <div className="grid min-w-[980px] grid-cols-[140px_repeat(6,1fr)] gap-2">
          <div />
          {dates.map((item) => (
            <div key={item} className="text-center text-[11px] font-semibold uppercase tracking-wide text-[#526170]">
              {weekdayLabel(item)} {item.slice(5)}
            </div>
          ))}
          {jobs.map((job) => (
            <JobRow
              key={job.id}
              jobId={job.id}
              label={job.number}
              dates={dates}
              rows={visible}
              selected={selected}
              conflictIds={conflictIds}
              downIds={downIds}
              onSelect={setSelected}
            />
          ))}
        </div>
      </div>
      )}

      {selected ? (
        <Panel title="Reassign or Delete Selected Card">
          <div className="flex flex-wrap gap-2">
            {state.jobs.map((job) =>
              dates.map((item) => (
                <Button
                  key={`${job.id}-${item}`}
                  onClick={() => {
                    dispatch({ type: 'moveDispatch', id: selected, jobId: job.id, date: item })
                    setSelected(null)
                  }}
                >
                  {job.number} · {weekdayLabel(item)}
                </Button>
              )),
            )}
            <Button
              onClick={() => {
                dispatch({ type: 'deleteDispatch', id: selected })
                setSelected(null)
              }}
            >
              Delete Assignment
            </Button>
          </div>
        </Panel>
      ) : null}
    </div>
  )
}

function JobRow({
  jobId,
  label,
  dates,
  rows,
  selected,
  conflictIds,
  downIds,
  onSelect,
}: {
  jobId: string
  label: string
  dates: string[]
  rows: DispatchAssignment[]
  selected: string | null
  conflictIds: Set<string>
  downIds: Set<string>
  onSelect: (id: string) => void
}) {
  const { dispatch } = useStore()
  return (
    <>
      <div className="flex items-center rounded bg-[#0b1c2c] px-2 text-xs font-semibold text-white">{label}</div>
      {dates.map((date) => (
        <div
          key={`${jobId}-${date}`}
          className="min-h-28 rounded border border-[#cbd3db] bg-white p-1"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            const id = event.dataTransfer.getData('text/plain')
            if (id) dispatch({ type: 'moveDispatch', id, jobId, date })
          }}
        >
          {rows
            .filter((row) => row.jobId === jobId && row.date === date)
            .map((row) => (
              <button
                key={row.id}
                type="button"
                draggable
                onDragStart={(event) => event.dataTransfer.setData('text/plain', row.id)}
                onClick={() => onSelect(row.id)}
                className={`mb-1 block w-full rounded px-1.5 py-1 text-left text-[10px] ${
                  conflictIds.has(row.id) || (row.kind === 'equipment' && downIds.has(row.resourceId))
                    ? 'bg-[#fdecea] text-[#b42318]'
                    : selected === row.id
                      ? 'bg-[#e0a01a] text-[#1a1406]'
                      : 'bg-[#e4e9ee] text-[#1c2834]'
                }`}
              >
                <span className="font-semibold uppercase">{row.kind}</span> {row.resourceName} · {row.shift}
              </button>
            ))}
        </div>
      ))}
    </>
  )
}
