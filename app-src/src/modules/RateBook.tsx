import { useState } from 'react'
import { parseNum, uid } from '../lib/format'
import { useStore } from '../store/context'
import { Button, Field, Panel, ScrollTable, Select, TextInput } from '../components/ui'
import type { Employee, EquipmentClassRate, LaborClass, MaterialRate, SubcontractorRate } from '../types'

type Tab = 'company' | 'employees' | 'labor' | 'equipment' | 'materials' | 'subs'

export function RateBook() {
  const { state, dispatch } = useStore()
  const [tab, setTab] = useState<Tab>('labor')

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Rate Book & Settings</h1>
        <p className="text-sm text-[#526170]">Company labor, equipment, material, and subcontract rates flow into new estimates and time cards.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['company', 'Company'],
            ['employees', 'Employees'],
            ['labor', 'Labor Classes'],
            ['equipment', 'Equipment Classes'],
            ['materials', 'Materials'],
            ['subs', 'Subcontractors'],
          ] as const
        ).map(([id, label]) => (
          <Button key={id} tone={tab === id ? 'navy' : 'ghost'} onClick={() => setTab(id)}>
            {label}
          </Button>
        ))}
      </div>

      {tab === 'company' ? (
        <Panel title="Company Settings">
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Company Name">
              <TextInput value={state.company.name} onChange={(e) => dispatch({ type: 'updateCompany', patch: { name: e.target.value } })} />
            </Field>
            <Field label="City">
              <TextInput value={state.company.city} onChange={(e) => dispatch({ type: 'updateCompany', patch: { city: e.target.value } })} />
            </Field>
            <Field label="Location">
              <TextInput value={state.company.location} onChange={(e) => dispatch({ type: 'updateCompany', patch: { location: e.target.value } })} />
            </Field>
          </div>
          <p className="mt-2 text-[12px] text-[#526170]">Markup defaults, branding, users, and backups live in Admin & Accounts.</p>
        </Panel>
      ) : null}

      {tab === 'employees' ? <EmployeeTable /> : null}
      {tab === 'labor' ? <LaborTable /> : null}
      {tab === 'equipment' ? <EquipTable /> : null}
      {tab === 'materials' ? <MaterialTable /> : null}
      {tab === 'subs' ? <SubTable /> : null}
    </div>
  )
}

function EmployeeTable() {
  const { state, dispatch } = useStore()
  const add = () => {
    const row: Employee = {
      id: uid('emp'),
      name: 'New Employee',
      laborClassId: state.rateBook.laborClasses[0]?.id ?? '',
      role: 'Laborer',
      active: true,
    }
    dispatch({ type: 'saveEmployee', row })
  }
  return (
    <Panel title="Employees" actions={<Button tone="amber" onClick={add}>Add Employee</Button>}>
      <ScrollTable>
        <table className="data min-w-[760px]">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Labor Class</th>
              <th>Active</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {state.rateBook.employees.map((row) => (
              <tr key={row.id}>
                <td>
                  <TextInput value={row.name} onChange={(e) => dispatch({ type: 'saveEmployee', row: { ...row, name: e.target.value } })} />
                </td>
                <td>
                  <Select value={row.role} onChange={(e) => dispatch({ type: 'saveEmployee', row: { ...row, role: e.target.value as Employee['role'] } })}>
                    <option>Foreman</option>
                    <option>Operator</option>
                    <option>Laborer</option>
                    <option>Driver</option>
                    <option>Superintendent</option>
                    <option>Other</option>
                  </Select>
                </td>
                <td>
                  <Select value={row.laborClassId} onChange={(e) => dispatch({ type: 'saveEmployee', row: { ...row, laborClassId: e.target.value } })}>
                    {state.rateBook.laborClasses.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </td>
                <td>
                  <Select value={row.active ? 'yes' : 'no'} onChange={(e) => dispatch({ type: 'saveEmployee', row: { ...row, active: e.target.value === 'yes' } })}>
                    <option value="yes">Active</option>
                    <option value="no">Inactive</option>
                  </Select>
                </td>
                <td>
                  <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'deleteEmployee', id: row.id })}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollTable>
    </Panel>
  )
}

function LaborTable() {
  const { state, dispatch } = useStore()
  const add = () => {
    const row: LaborClass = { id: uid('lc'), code: 'L-NEW', name: 'New Class', baseRate: 25, burdenPct: 35 }
    dispatch({ type: 'saveLaborClass', row })
  }
  return (
    <Panel title="Labor Classes" actions={<Button tone="amber" onClick={add}>Add Labor Class</Button>}>
      <ScrollTable>
        <table className="data min-w-[640px]">
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Base Rate</th>
              <th>Burden %</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {state.rateBook.laborClasses.map((row) => (
              <tr key={row.id}>
                <td>
                  <TextInput value={row.code} onChange={(e) => dispatch({ type: 'saveLaborClass', row: { ...row, code: e.target.value } })} />
                </td>
                <td>
                  <TextInput value={row.name} onChange={(e) => dispatch({ type: 'saveLaborClass', row: { ...row, name: e.target.value } })} />
                </td>
                <td>
                  <TextInput className="tabular" value={row.baseRate} onChange={(e) => dispatch({ type: 'saveLaborClass', row: { ...row, baseRate: parseNum(e.target.value) } })} />
                </td>
                <td>
                  <TextInput className="tabular" value={row.burdenPct} onChange={(e) => dispatch({ type: 'saveLaborClass', row: { ...row, burdenPct: parseNum(e.target.value) } })} />
                </td>
                <td>
                  <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'deleteLaborClass', id: row.id })}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollTable>
    </Panel>
  )
}

function EquipTable() {
  const { state, dispatch } = useStore()
  const add = () => {
    const row: EquipmentClassRate = { id: uid('ec'), code: 'E-NEW', name: 'New Class', klass: '', ownershipRate: 40, operatingRate: 30 }
    dispatch({ type: 'saveEquipmentClass', row })
  }
  return (
    <Panel title="Equipment Classes / Rates" actions={<Button tone="amber" onClick={add}>Add Equipment Class</Button>}>
      <ScrollTable>
        <table className="data min-w-[760px]">
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Class</th>
              <th>Own $/Hr</th>
              <th>Op $/Hr</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {state.rateBook.equipmentClasses.map((row) => (
              <tr key={row.id}>
                <td>
                  <TextInput value={row.code} onChange={(e) => dispatch({ type: 'saveEquipmentClass', row: { ...row, code: e.target.value } })} />
                </td>
                <td>
                  <TextInput value={row.name} onChange={(e) => dispatch({ type: 'saveEquipmentClass', row: { ...row, name: e.target.value } })} />
                </td>
                <td>
                  <TextInput value={row.klass} onChange={(e) => dispatch({ type: 'saveEquipmentClass', row: { ...row, klass: e.target.value } })} />
                </td>
                <td>
                  <TextInput className="tabular" value={row.ownershipRate} onChange={(e) => dispatch({ type: 'saveEquipmentClass', row: { ...row, ownershipRate: parseNum(e.target.value) } })} />
                </td>
                <td>
                  <TextInput className="tabular" value={row.operatingRate} onChange={(e) => dispatch({ type: 'saveEquipmentClass', row: { ...row, operatingRate: parseNum(e.target.value) } })} />
                </td>
                <td>
                  <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'deleteEquipmentClass', id: row.id })}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollTable>
    </Panel>
  )
}

function MaterialTable() {
  const { state, dispatch } = useStore()
  const add = () => {
    const row: MaterialRate = { id: uid('mat'), code: 'M-NEW', description: 'New Material', unit: 'EA', unitCost: 0, kind: 'Permanent Material' }
    dispatch({ type: 'saveMaterial', row })
  }
  return (
    <Panel title="Materials" actions={<Button tone="amber" onClick={add}>Add Material</Button>}>
      <ScrollTable>
        <table className="data min-w-[760px]">
          <thead>
            <tr>
              <th>Code</th>
              <th>Description</th>
              <th>Kind</th>
              <th>Unit</th>
              <th>Unit Cost</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {state.rateBook.materials.map((row) => (
              <tr key={row.id}>
                <td>
                  <TextInput value={row.code} onChange={(e) => dispatch({ type: 'saveMaterial', row: { ...row, code: e.target.value } })} />
                </td>
                <td>
                  <TextInput value={row.description} onChange={(e) => dispatch({ type: 'saveMaterial', row: { ...row, description: e.target.value } })} />
                </td>
                <td>
                  <Select value={row.kind} onChange={(e) => dispatch({ type: 'saveMaterial', row: { ...row, kind: e.target.value as MaterialRate['kind'] } })}>
                    <option>Permanent Material</option>
                    <option>Construction Material</option>
                    <option>Trucking</option>
                  </Select>
                </td>
                <td>
                  <TextInput value={row.unit} onChange={(e) => dispatch({ type: 'saveMaterial', row: { ...row, unit: e.target.value } })} />
                </td>
                <td>
                  <TextInput className="tabular" value={row.unitCost} onChange={(e) => dispatch({ type: 'saveMaterial', row: { ...row, unitCost: parseNum(e.target.value) } })} />
                </td>
                <td>
                  <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'deleteMaterial', id: row.id })}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollTable>
    </Panel>
  )
}

function SubTable() {
  const { state, dispatch } = useStore()
  const add = () => {
    const row: SubcontractorRate = { id: uid('sub'), code: 'S-NEW', name: 'New Subcontractor', unit: 'LS', unitCost: 0 }
    dispatch({ type: 'saveSubcontractor', row })
  }
  return (
    <Panel title="Subcontractors" actions={<Button tone="amber" onClick={add}>Add Subcontractor</Button>}>
      <ScrollTable>
        <table className="data">
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Unit</th>
              <th>Unit Cost</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {state.rateBook.subcontractors.map((row) => (
              <tr key={row.id}>
                <td>
                  <TextInput value={row.code} onChange={(e) => dispatch({ type: 'saveSubcontractor', row: { ...row, code: e.target.value } })} />
                </td>
                <td>
                  <TextInput value={row.name} onChange={(e) => dispatch({ type: 'saveSubcontractor', row: { ...row, name: e.target.value } })} />
                </td>
                <td>
                  <TextInput value={row.unit} onChange={(e) => dispatch({ type: 'saveSubcontractor', row: { ...row, unit: e.target.value } })} />
                </td>
                <td>
                  <TextInput className="tabular" value={row.unitCost} onChange={(e) => dispatch({ type: 'saveSubcontractor', row: { ...row, unitCost: parseNum(e.target.value) } })} />
                </td>
                <td>
                  <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'deleteSubcontractor', id: row.id })}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollTable>
    </Panel>
  )
}
