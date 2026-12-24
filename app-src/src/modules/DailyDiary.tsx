import { useState } from 'react'
import { MicButton } from '../components/MicButton'
import { equipmentHourlyRate, tmTicketTotal } from '../lib/calc'
import { downloadCsv, money, parseNum, todayIso, uid } from '../lib/format'
import { useStore } from '../store/context'
import { Button, EmptyState, Field, Kpi, Panel, ScrollTable, Select, TextArea, TextInput } from '../components/ui'
import type { FieldNote, TmStatus, TmTicket } from '../types'

export function DailyDiary() {
  const { state, dispatch, job, can } = useStore()
  const showCost = can('see.cost')
  const [noteId, setNoteId] = useState<string | null>(null)
  const [noteDate, setNoteDate] = useState(todayIso())
  const [author, setAuthor] = useState(state.rateBook.employees.find((row) => row.role === 'Foreman')?.name ?? '')
  const [weather, setWeather] = useState('Clear')
  const [notes, setNotes] = useState('')
  const [ticket, setTicket] = useState<TmTicket | null>(null)

  if (!job) return <EmptyState title="No job selected" detail="Select a job to keep daily diaries and T&M tickets." />

  const jobNotes = state.fieldNotes.filter((row) => row.jobId === job.id)
  const tickets = state.tmTickets.filter((row) => row.jobId === job.id)
  const approvedTm = tickets.filter((row) => row.status === 'Approved').reduce((sum, row) => sum + tmTicketTotal(row), 0)

  const saveNote = () => {
    if (!notes.trim()) return
    const note: FieldNote = { id: noteId ?? uid('fn'), jobId: job.id, date: noteDate, author, weather, notes }
    dispatch({ type: 'saveFieldNote', note })
    setNoteId(null)
    setNotes('')
  }

  const newTicket = () => {
    setTicket({
      id: uid('tm'),
      jobId: job.id,
      number: `TM-${String(tickets.length + 1).padStart(3, '0')}`,
      date: todayIso(),
      title: '',
      costCodeId: job.costCodes[0]?.id ?? '',
      status: 'Draft',
      notes: '',
      labor: [],
      equipment: [],
      materials: [],
    })
  }

  const exportDiary = () => {
    downloadCsv(`${job.number}-diary.csv`, [
      ['Date', 'Author', 'Weather', 'Notes'],
      ...jobNotes.map((row) => [row.date, row.author, row.weather, row.notes]),
    ])
  }

  const exportTm = () => {
    downloadCsv(`${job.number}-tm-tickets.csv`, [
      ['Number', 'Date', 'Title', 'Status', 'Total'],
      ...tickets.map((row) => [row.number, row.date, row.title, row.status, tmTicketTotal(row)]),
    ])
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Daily Diary & T&M Tickets</h1>
          <p className="text-sm text-[#526170]">
            {job.number} · {job.name}
          </p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <Button onClick={exportDiary}>Export Diary CSV</Button>
          <Button onClick={exportTm}>Export T&M CSV</Button>
          <Button onClick={() => window.print()}>Print</Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Diary entries" value={String(jobNotes.length)} />
        <Kpi label="T&M tickets" value={String(tickets.length)} />
        {showCost ? <Kpi label="Approved T&M" value={money(approvedTm)} /> : null}
      </div>

      <Panel title={noteId ? 'Edit Field Note' : 'New Field Note'}>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Date">
            <TextInput type="date" value={noteDate} onChange={(e) => setNoteDate(e.target.value)} />
          </Field>
          <Field label="Author">
            <TextInput value={author} onChange={(e) => setAuthor(e.target.value)} />
          </Field>
          <Field label="Weather">
            <TextInput value={weather} onChange={(e) => setWeather(e.target.value)} />
          </Field>
        </div>
        <div className="mt-2">
          <Field label="Notes">
            <TextArea value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <MicButton label="field note" onText={(text) => setNotes((prev) => `${prev} ${text}`.trim())} />
          <Button tone="amber" onClick={saveNote}>
            Save Field Note
          </Button>
        </div>
      </Panel>

      <Panel title="Field Notes">
        <ScrollTable>
          <table className="data min-w-[760px]">
            <thead>
              <tr>
                <th>Date</th>
                <th>Author</th>
                <th>Weather</th>
                <th>Notes</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {jobNotes.map((row) => (
                <tr key={row.id}>
                  <td>{row.date}</td>
                  <td>{row.author}</td>
                  <td>{row.weather}</td>
                  <td>{row.notes}</td>
                  <td className="space-x-2">
                    <button
                      type="button"
                      className="underline"
                      onClick={() => {
                        setNoteId(row.id)
                        setNoteDate(row.date)
                        setAuthor(row.author)
                        setWeather(row.weather)
                        setNotes(row.notes)
                      }}
                    >
                      Edit
                    </button>
                    <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'deleteFieldNote', id: row.id })}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </Panel>

      <Panel
        title="T&M Extra-Work Tickets"
        actions={
          <Button tone="amber" onClick={newTicket}>
            New T&M Ticket
          </Button>
        }
      >
        {ticket ? (
          <div className="mb-4 space-y-2 rounded border border-[#cbd3db] p-3">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Number">
                <TextInput value={ticket.number} onChange={(e) => setTicket({ ...ticket, number: e.target.value })} />
              </Field>
              <Field label="Date">
                <TextInput type="date" value={ticket.date} onChange={(e) => setTicket({ ...ticket, date: e.target.value })} />
              </Field>
              <Field label="Title">
                <TextInput value={ticket.title} onChange={(e) => setTicket({ ...ticket, title: e.target.value })} />
              </Field>
              <Field label="Cost Code">
                <Select value={ticket.costCodeId} onChange={(e) => setTicket({ ...ticket, costCodeId: e.target.value })}>
                  {job.costCodes.map((code) => (
                    <option key={code.id} value={code.id}>
                      {code.code} {code.description}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Status">
                <Select value={ticket.status} onChange={(e) => setTicket({ ...ticket, status: e.target.value as TmStatus })}>
                  <option>Draft</option>
                  <option>Submitted</option>
                  <option>Approved</option>
                </Select>
              </Field>
            </div>
            <Field label="Notes">
              <TextArea value={ticket.notes} onChange={(e) => setTicket({ ...ticket, notes: e.target.value })} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  const employee = state.rateBook.employees[0]
                  const labor = state.rateBook.laborClasses.find((row) => row.id === employee?.laborClassId)
                  setTicket({
                    ...ticket,
                    labor: [...ticket.labor, { id: uid('tml'), employeeId: employee?.id ?? '', description: employee?.name ?? 'Labor', hours: 0, rate: labor?.baseRate ?? 0 }],
                  })
                }}
              >
                Add Labor
              </Button>
              <Button
                onClick={() => {
                  const unit = state.equipment[0]
                  setTicket({
                    ...ticket,
                    equipment: [
                      ...ticket.equipment,
                      { id: uid('tme'), equipmentId: unit?.id ?? '', description: unit?.name ?? 'Equipment', hours: 0, rate: unit ? equipmentHourlyRate(unit) : 0 },
                    ],
                  })
                }}
              >
                Add Equipment
              </Button>
              <Button
                onClick={() => {
                  const material = state.rateBook.materials[0]
                  setTicket({
                    ...ticket,
                    materials: [
                      ...ticket.materials,
                      {
                        id: uid('tmm'),
                        materialId: material?.id ?? '',
                        description: material?.description ?? 'Material',
                        qty: 0,
                        unit: material?.unit ?? 'EA',
                        unitCost: material?.unitCost ?? 0,
                      },
                    ],
                  })
                }}
              >
                Add Material
              </Button>
            </div>
            {ticket.labor.map((row) => (
              <div key={row.id} className="grid gap-2 sm:grid-cols-4">
                <TextInput value={row.description} onChange={(e) => setTicket({ ...ticket, labor: ticket.labor.map((item) => (item.id === row.id ? { ...item, description: e.target.value } : item)) })} />
                <TextInput className="tabular" value={row.hours} onChange={(e) => setTicket({ ...ticket, labor: ticket.labor.map((item) => (item.id === row.id ? { ...item, hours: parseNum(e.target.value) } : item)) })} />
                <TextInput className="tabular" value={row.rate} onChange={(e) => setTicket({ ...ticket, labor: ticket.labor.map((item) => (item.id === row.id ? { ...item, rate: parseNum(e.target.value) } : item)) })} />
                <div className="tabular self-center">{money(row.hours * row.rate)}</div>
              </div>
            ))}
            {ticket.equipment.map((row) => (
              <div key={row.id} className="grid gap-2 sm:grid-cols-4">
                <TextInput value={row.description} onChange={(e) => setTicket({ ...ticket, equipment: ticket.equipment.map((item) => (item.id === row.id ? { ...item, description: e.target.value } : item)) })} />
                <TextInput className="tabular" value={row.hours} onChange={(e) => setTicket({ ...ticket, equipment: ticket.equipment.map((item) => (item.id === row.id ? { ...item, hours: parseNum(e.target.value) } : item)) })} />
                <TextInput className="tabular" value={row.rate} onChange={(e) => setTicket({ ...ticket, equipment: ticket.equipment.map((item) => (item.id === row.id ? { ...item, rate: parseNum(e.target.value) } : item)) })} />
                <div className="tabular self-center">{money(row.hours * row.rate)}</div>
              </div>
            ))}
            {ticket.materials.map((row) => (
              <div key={row.id} className="grid gap-2 sm:grid-cols-4">
                <TextInput value={row.description} onChange={(e) => setTicket({ ...ticket, materials: ticket.materials.map((item) => (item.id === row.id ? { ...item, description: e.target.value } : item)) })} />
                <TextInput className="tabular" value={row.qty} onChange={(e) => setTicket({ ...ticket, materials: ticket.materials.map((item) => (item.id === row.id ? { ...item, qty: parseNum(e.target.value) } : item)) })} />
                <TextInput className="tabular" value={row.unitCost} onChange={(e) => setTicket({ ...ticket, materials: ticket.materials.map((item) => (item.id === row.id ? { ...item, unitCost: parseNum(e.target.value) } : item)) })} />
                <div className="tabular self-center">{money(row.qty * row.unitCost)}</div>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              <div className="font-semibold">Ticket total {money(tmTicketTotal(ticket))}</div>
              <Button
                tone="amber"
                onClick={() => {
                  if (!ticket.title.trim()) return
                  dispatch({ type: 'saveTmTicket', ticket })
                  setTicket(null)
                }}
              >
                Save Ticket
              </Button>
              <Button onClick={() => setTicket(null)}>Cancel</Button>
            </div>
          </div>
        ) : null}

        <ScrollTable>
          <table className="data min-w-[760px]">
            <thead>
              <tr>
                <th>Number</th>
                <th>Date</th>
                <th>Title</th>
                <th>Status</th>
                <th>Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((row) => (
                <tr key={row.id}>
                  <td className="font-semibold">{row.number}</td>
                  <td>{row.date}</td>
                  <td>{row.title}</td>
                  <td>{row.status}</td>
                  <td className="tabular">{showCost ? money(tmTicketTotal(row)) : 'Hidden'}</td>
                  <td className="space-x-2">
                    <button type="button" className="underline" onClick={() => setTicket(row)}>
                      Edit
                    </button>
                    <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'deleteTmTicket', id: row.id })}>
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
