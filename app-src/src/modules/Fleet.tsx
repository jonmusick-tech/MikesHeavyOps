import { useState } from 'react'
import { parseNum, todayIso, uid } from '../lib/format'
import { useStore } from '../store/context'
import { Button, Field, Kpi, Panel, ScrollTable, Select, TextInput } from '../components/ui'
import type { PreTripStatus, WorkOrder } from '../types'

export function Fleet() {
  const { state, dispatch } = useStore()
  const [equipmentId, setEquipmentId] = useState(state.equipment[0]?.id ?? '')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<WorkOrder['priority']>('Normal')
  const duePm = state.equipment.filter((row) => row.hourMeter - row.lastPmHours >= row.pmInterval).length
  const openWo = state.workOrders.filter((row) => row.status !== 'Complete').length

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">HCSS Fleet — Equipment360</h1>
        <p className="text-sm text-[#5c6b78]">Hour meters, PM intervals, shop work orders, and pre-trip inspection status.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Fleet units" value={String(state.equipment.length)} />
        <Kpi label="PM due" value={String(duePm)} tone={duePm ? 'warn' : 'good'} />
        <Kpi label="Open work orders" value={String(openWo)} tone={openWo ? 'warn' : 'good'} />
      </div>

      <Panel title="Fleet Roster">
        <ScrollTable>
          <table className="data min-w-[980px]">
            <thead>
              <tr>
                <th>Code</th>
                <th>Unit</th>
                <th>Hours</th>
                <th>PM Interval</th>
                <th>Hrs Since PM</th>
                <th>Status</th>
                <th>Pre-Trip</th>
                <th>Job</th>
              </tr>
            </thead>
            <tbody>
              {state.equipment.map((unit) => {
                const since = unit.hourMeter - unit.lastPmHours
                const due = since >= unit.pmInterval
                return (
                  <tr key={unit.id}>
                    <td className="font-semibold">{unit.code}</td>
                    <td>{unit.name}</td>
                    <td>
                      <TextInput
                        className="tabular w-24"
                        value={unit.hourMeter}
                        onChange={(e) => dispatch({ type: 'updateEquipment', id: unit.id, patch: { hourMeter: parseNum(e.target.value) } })}
                      />
                    </td>
                    <td className="tabular">{unit.pmInterval}</td>
                    <td className={`tabular ${due ? 'font-semibold text-[#b42318]' : ''}`}>{since}</td>
                    <td>{unit.status}</td>
                    <td>
                      <Select
                        value={unit.preTrip}
                        onChange={(e) => dispatch({ type: 'updateEquipment', id: unit.id, patch: { preTrip: e.target.value as PreTripStatus } })}
                      >
                        <option>Pass</option>
                        <option>Fail</option>
                        <option>Due</option>
                      </Select>
                    </td>
                    <td>{state.jobs.find((job) => job.id === unit.assignedJobId)?.number ?? 'Yard'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </ScrollTable>
      </Panel>

      <Panel title="Open Shop Work Order">
        <div className="grid gap-2 sm:grid-cols-3">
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
            <Select value={priority} onChange={(e) => setPriority(e.target.value as WorkOrder['priority'])}>
              <option>Low</option>
              <option>Normal</option>
              <option>High</option>
            </Select>
          </Field>
          <Field label="Description">
            <TextInput value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </div>
        <div className="mt-3">
          <Button
            tone="amber"
            onClick={() => {
              if (!description.trim()) return
              dispatch({
                type: 'addWorkOrder',
                order: {
                  id: uid('wo'),
                  equipmentId,
                  number: `WO-${4400 + state.workOrders.length + 1}`,
                  description,
                  priority,
                  status: 'Open',
                  opened: todayIso(),
                  hours: 0,
                },
              })
              dispatch({ type: 'updateEquipment', id: equipmentId, patch: { status: 'In Shop' } })
              setDescription('')
            }}
          >
            Create Work Order
          </Button>
        </div>
      </Panel>

      <Panel title="Shop Work Orders">
        <ScrollTable>
          <table className="data min-w-[760px]">
            <thead>
              <tr>
                <th>WO</th>
                <th>Unit</th>
                <th>Description</th>
                <th>Priority</th>
                <th>Opened</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {state.workOrders.map((order) => (
                <tr key={order.id}>
                  <td className="font-semibold">{order.number}</td>
                  <td>{state.equipment.find((unit) => unit.id === order.equipmentId)?.code}</td>
                  <td>{order.description}</td>
                  <td>{order.priority}</td>
                  <td>{order.opened}</td>
                  <td>
                    <Select
                      value={order.status}
                      onChange={(e) => {
                        const status = e.target.value as WorkOrder['status']
                        dispatch({ type: 'setWorkOrderStatus', id: order.id, status })
                        if (status === 'Complete') {
                          dispatch({ type: 'updateEquipment', id: order.equipmentId, patch: { status: 'Available', preTrip: 'Pass' } })
                        }
                      }}
                    >
                      <option>Open</option>
                      <option>In Progress</option>
                      <option>Complete</option>
                    </Select>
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
