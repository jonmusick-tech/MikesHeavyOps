import { useState } from 'react'
import { effectiveEquipmentStatus, pmDue } from '../lib/calc'
import { parseNum, todayIso, uid } from '../lib/format'
import { useStore } from '../store/context'
import { Button, Field, Kpi, Panel, ScrollTable, Select, TextInput } from '../components/ui'
import type { Equipment, EquipmentStatus, WorkOrder, WorkOrderPriority } from '../types'

export function Fleet() {
  const { state, dispatch, can } = useStore()
  const showCost = can('see.cost')
  const [equipmentId, setEquipmentId] = useState(state.equipment[0]?.id ?? '')
  const [editing, setEditing] = useState<Equipment | null>(null)
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<WorkOrderPriority>('Normal')
  const [partsCost, setPartsCost] = useState(0)
  const [laborCost, setLaborCost] = useState(0)
  const [isPm, setIsPm] = useState(false)
  const [meterHours, setMeterHours] = useState(0)
  const [meterMiles, setMeterMiles] = useState(0)
  const [gallons, setGallons] = useState(0)
  const [fuelCost, setFuelCost] = useState(0)

  const duePm = state.equipment.filter((row) => pmDue(row)).length
  const down = state.equipment.filter((row) => row.status === 'Down').length
  const openWo = state.workOrders.filter((row) => row.status !== 'Closed').length

  const blankUnit = (): Equipment => ({
    id: uid('eq'),
    code: '',
    name: '',
    makeModel: '',
    klass: '',
    hourMeter: 0,
    mileMeter: 0,
    pmInterval: 250,
    lastPmHours: 0,
    hourlyRate: 0,
    status: 'Active',
    assignedJobId: null,
    preTrip: 'Due',
    ownershipRate: 0,
    operatingRate: 0,
  })

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Equipment360 — Fleet</h1>
          <p className="text-sm text-[#526170]">Units, meter readings, fuel, PM, and shop work orders.</p>
        </div>
        {can('do.onboard') ? (
          <Button tone="amber" onClick={() => setEditing(blankUnit())}>
            Add Equipment
          </Button>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Kpi label="Fleet units" value={String(state.equipment.filter((row) => row.status !== 'Retired').length)} />
        <Kpi label="PM due" value={String(duePm)} tone={duePm ? 'warn' : 'good'} />
        <Kpi label="Down" value={String(down)} tone={down ? 'bad' : 'good'} />
        <Kpi label="Open work orders" value={String(openWo)} tone={openWo ? 'warn' : 'good'} />
      </div>

      {editing ? (
        <Panel title={state.equipment.some((row) => row.id === editing.id) ? 'Edit Equipment' : 'New Equipment'}>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Unit #">
              <TextInput value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} />
            </Field>
            <Field label="Name">
              <TextInput value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </Field>
            <Field label="Make / Model">
              <TextInput value={editing.makeModel} onChange={(e) => setEditing({ ...editing, makeModel: e.target.value })} />
            </Field>
            <Field label="Class">
              <TextInput value={editing.klass} onChange={(e) => setEditing({ ...editing, klass: e.target.value })} />
            </Field>
            <Field label="Hourly Rate">
              <TextInput className="tabular" value={editing.hourlyRate} onChange={(e) => setEditing({ ...editing, hourlyRate: parseNum(e.target.value) })} />
            </Field>
            <Field label="Hour Meter">
              <TextInput className="tabular" value={editing.hourMeter} onChange={(e) => setEditing({ ...editing, hourMeter: parseNum(e.target.value) })} />
            </Field>
            <Field label="Miles">
              <TextInput className="tabular" value={editing.mileMeter} onChange={(e) => setEditing({ ...editing, mileMeter: parseNum(e.target.value) })} />
            </Field>
            <Field label="Status">
              <Select value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as EquipmentStatus })}>
                <option>Active</option>
                <option>Down</option>
                <option>PM Due</option>
                <option>Retired</option>
              </Select>
            </Field>
            <Field label="Assigned Job">
              <Select
                value={editing.assignedJobId ?? ''}
                onChange={(e) => setEditing({ ...editing, assignedJobId: e.target.value || null })}
              >
                <option value="">Yard</option>
                {state.jobs.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.number}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="PM Interval">
              <TextInput className="tabular" value={editing.pmInterval} onChange={(e) => setEditing({ ...editing, pmInterval: parseNum(e.target.value) })} />
            </Field>
            <Field label="Ownership $/Hr">
              <TextInput className="tabular" value={editing.ownershipRate} onChange={(e) => setEditing({ ...editing, ownershipRate: parseNum(e.target.value) })} />
            </Field>
            <Field label="Operating $/Hr">
              <TextInput className="tabular" value={editing.operatingRate} onChange={(e) => setEditing({ ...editing, operatingRate: parseNum(e.target.value) })} />
            </Field>
          </div>
          <div className="mt-3 flex gap-2">
            <Button
              tone="amber"
              onClick={() => {
                if (!editing.code.trim()) return
                dispatch({
                  type: 'saveEquipment',
                  unit: { ...editing, hourlyRate: editing.hourlyRate || editing.ownershipRate + editing.operatingRate },
                })
                setEquipmentId(editing.id)
                setEditing(null)
              }}
            >
              Save Unit
            </Button>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
          </div>
        </Panel>
      ) : null}

      <Panel title="Fleet Roster">
        <ScrollTable>
          <table className="data min-w-[1100px]">
            <thead>
              <tr>
                <th>Unit</th>
                <th>Make / Model</th>
                <th>Class</th>
                <th>Hours</th>
                {showCost ? <th>Rate</th> : null}
                <th>Status</th>
                <th>Job</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {state.equipment.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-sm text-[#526170]">
                    No fleet units yet. Add equipment to start meters, fuel, and work orders.
                  </td>
                </tr>
              ) : null}
              {state.equipment.map((unit) => (
                <tr key={unit.id}>
                  <td className="font-semibold">{unit.code}</td>
                  <td>{unit.makeModel || unit.name}</td>
                  <td>{unit.klass}</td>
                  <td className="tabular">{unit.hourMeter}</td>
                  {showCost ? <td className="tabular">{unit.hourlyRate}</td> : null}
                  <td>
                    <Select value={unit.status} onChange={(e) => dispatch({ type: 'updateEquipment', id: unit.id, patch: { status: e.target.value as EquipmentStatus } })}>
                      <option>Active</option>
                      <option>Down</option>
                      <option>PM Due</option>
                      <option>Retired</option>
                    </Select>
                    {effectiveEquipmentStatus(unit) !== unit.status ? (
                      <div className="text-[10px] text-[#526170]">{effectiveEquipmentStatus(unit)}</div>
                    ) : null}
                  </td>
                  <td>{state.jobs.find((job) => job.id === unit.assignedJobId)?.number ?? 'Yard'}</td>
                  <td className="space-x-2">
                    {showCost ? (
                      <button type="button" className="underline" onClick={() => setEditing(unit)}>
                        Edit
                      </button>
                    ) : null}
                    <button type="button" onClick={() => dispatch({ type: 'retireEquipment', id: unit.id })}>
                      Retire
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </Panel>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Log Meter Reading">
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Unit">
              <Select value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)}>
                {state.equipment.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.code}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Hours">
              <TextInput className="tabular" value={meterHours} onChange={(e) => setMeterHours(parseNum(e.target.value))} />
            </Field>
            <Field label="Miles">
              <TextInput className="tabular" value={meterMiles} onChange={(e) => setMeterMiles(parseNum(e.target.value))} />
            </Field>
          </div>
          <div className="mt-3">
            <Button
              tone="amber"
              onClick={() => {
                if (!equipmentId) return
                dispatch({
                  type: 'addMeterReading',
                  reading: { id: uid('mr'), equipmentId, date: todayIso(), hours: meterHours, miles: meterMiles, notes: '' },
                })
              }}
            >
              Save Meter Reading
            </Button>
          </div>
        </Panel>
        <Panel title="Log Fuel">
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Gallons">
              <TextInput className="tabular" value={gallons} onChange={(e) => setGallons(parseNum(e.target.value))} />
            </Field>
            <Field label="Cost">
              <TextInput className="tabular" value={fuelCost} onChange={(e) => setFuelCost(parseNum(e.target.value))} />
            </Field>
            <Field label="Meter Hours">
              <TextInput className="tabular" value={meterHours} onChange={(e) => setMeterHours(parseNum(e.target.value))} />
            </Field>
          </div>
          <div className="mt-3">
            <Button
              tone="amber"
              onClick={() => {
                if (!equipmentId) return
                dispatch({
                  type: 'addFuelEntry',
                  entry: { id: uid('fl'), equipmentId, date: todayIso(), gallons, cost: fuelCost, meterHours, notes: '' },
                })
              }}
            >
              Save Fuel Entry
            </Button>
          </div>
        </Panel>
      </div>

      <Panel title="Open Shop Work Order">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Equipment">
            <Select value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)}>
              {state.equipment.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.code} · {unit.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={priority} onChange={(e) => setPriority(e.target.value as WorkOrderPriority)}>
              <option>Low</option>
              <option>Normal</option>
              <option>High</option>
              <option>Critical</option>
            </Select>
          </Field>
          {showCost ? (
            <>
              <Field label="Parts $">
                <TextInput className="tabular" value={partsCost} onChange={(e) => setPartsCost(parseNum(e.target.value))} />
              </Field>
              <Field label="Labor $">
                <TextInput className="tabular" value={laborCost} onChange={(e) => setLaborCost(parseNum(e.target.value))} />
              </Field>
            </>
          ) : null}
          <div className="lg:col-span-3">
            <Field label="Description">
              <TextInput value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
          </div>
          <Field label="PM Service">
            <Select value={isPm ? 'yes' : 'no'} onChange={(e) => setIsPm(e.target.value === 'yes')}>
              <option value="no">Repair</option>
              <option value="yes">PM Service</option>
            </Select>
          </Field>
        </div>
        <div className="mt-3">
          <Button
            tone="amber"
            onClick={() => {
              if (!description.trim() || !equipmentId) return
              const order: WorkOrder = {
                id: uid('wo'),
                equipmentId,
                number: `WO-${4400 + state.workOrders.length + 1}`,
                description,
                priority,
                status: 'Open',
                opened: todayIso(),
                hours: 0,
                partsCost,
                laborCost,
                isPm,
              }
              dispatch({ type: 'saveWorkOrder', order })
              if (priority === 'Critical' || priority === 'High') dispatch({ type: 'updateEquipment', id: equipmentId, patch: { status: 'Down' } })
              setDescription('')
            }}
          >
            Create Work Order
          </Button>
        </div>
      </Panel>

      <Panel title="Shop Work Orders">
        <ScrollTable>
          <table className="data min-w-[900px]">
            <thead>
              <tr>
                <th>WO</th>
                <th>Unit</th>
                <th>Description</th>
                <th>Priority</th>
                {showCost ? <th>Parts</th> : null}
                {showCost ? <th>Labor</th> : null}
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {state.workOrders.map((order) => (
                <tr key={order.id}>
                  <td className="font-semibold">{order.number}</td>
                  <td>{state.equipment.find((unit) => unit.id === order.equipmentId)?.code}</td>
                  <td>{order.description}</td>
                  <td>{order.priority}</td>
                  {showCost ? <td className="tabular">{order.partsCost}</td> : null}
                  {showCost ? <td className="tabular">{order.laborCost}</td> : null}
                  <td>
                    <Select value={order.status} onChange={(e) => dispatch({ type: 'setWorkOrderStatus', id: order.id, status: e.target.value as WorkOrder['status'] })}>
                      <option>Open</option>
                      <option>In Progress</option>
                      <option>Closed</option>
                    </Select>
                  </td>
                  <td>
                    <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'deleteWorkOrder', id: order.id })}>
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
