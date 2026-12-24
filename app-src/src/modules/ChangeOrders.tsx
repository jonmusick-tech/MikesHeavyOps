import { useState } from 'react'
import { MicButton } from '../components/MicButton'
import { useUi } from '../components/uiContext'
import { money, parseNum, uid } from '../lib/format'
import { useStore } from '../store/context'
import { Button, EmptyState, Field, Kpi, Panel, ScrollTable, Select, TextInput } from '../components/ui'
import type { PcoStatus } from '../types'

export function ChangeOrders() {
  const { state, dispatch, job, can } = useStore()
  const { openVoice } = useUi()
  const showMargin = can('see.margin')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState(0)
  const [costCodeId, setCostCodeId] = useState(job?.costCodes[0]?.id ?? '')
  const [tm, setTm] = useState(false)
  const [notes, setNotes] = useState('')

  if (!job) return <EmptyState title="No job selected" detail="Select a HeavyJob project to manage change orders." />
  const orders = state.changeOrders.filter((row) => row.jobId === job.id)
  const approved = orders.filter((row) => row.status === 'Approved').reduce((sum, row) => sum + row.amount, 0)
  const pending = orders.filter((row) => row.status !== 'Approved').reduce((sum, row) => sum + row.amount, 0)

  const save = () => {
    if (!title.trim()) return
    if (editingId) {
      dispatch({ type: 'updateChangeOrder', id: editingId, patch: { title, amount, costCodeId, tm, notes } })
    } else {
      dispatch({
        type: 'addChangeOrder',
        order: {
          id: uid('pco'),
          jobId: job.id,
          number: `PCO-${String(orders.length + 20).padStart(3, '0')}`,
          title,
          costCodeId: costCodeId || job.costCodes[0]?.id || '',
          amount,
          status: 'Draft',
          tm,
          notes,
        },
      })
    }
    setEditingId(null)
    setTitle('')
    setAmount(0)
    setNotes('')
  }

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Change Orders</h1>
        <p className="text-sm text-[#526170]">
          {job.number} · {job.name}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {showMargin ? <Kpi label="Original Contract" value={money(job.contractValue)} /> : null}
        <Kpi label="Approved PCOs" value={money(approved)} />
        {showMargin ? <Kpi label="Revised Contract" value={money(job.contractValue + approved)} hint={`Pending ${money(pending)}`} /> : <Kpi label="Pending" value={money(pending)} />}
      </div>

      <Panel title={editingId ? 'Edit Change Order' : 'New Potential Change Order'}>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Title">
            <TextInput value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Cost Code">
            <Select value={costCodeId} onChange={(e) => setCostCodeId(e.target.value)}>
              {job.costCodes.map((code) => (
                <option key={code.id} value={code.id}>
                  {code.code} {code.description}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Amount">
            <TextInput className="tabular" value={amount} onChange={(e) => setAmount(parseNum(e.target.value))} />
          </Field>
          <Field label="Type">
            <Select value={tm ? 'tm' : 'ls'} onChange={(e) => setTm(e.target.value === 'tm')}>
              <option value="ls">Lump Sum PCO</option>
              <option value="tm">T&M</option>
            </Select>
          </Field>
          <div className="sm:col-span-2 lg:col-span-4">
            <Field label="Notes">
              <TextInput value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <MicButton label="change notes" onText={(text) => setNotes((prev) => `${prev} ${text}`.trim())} />
          <Button tone="amber" onClick={save}>
            {editingId ? 'Save Change Order' : 'Create Draft PCO'}
          </Button>
        </div>
      </Panel>

      <Panel title="PCO Log">
        <ScrollTable>
          <table className="data min-w-[860px]">
            <thead>
              <tr>
                <th>Number</th>
                <th>Title</th>
                <th>Code</th>
                <th>Type</th>
                <th>Amount</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-sm text-[#526170]">
                    No change orders on this job yet. Create a draft PCO above.
                  </td>
                </tr>
              ) : null}
              {orders.map((order) => (
                <tr key={order.id}>
                  <td className="font-semibold">{order.number}</td>
                  <td>
                    {order.title}
                    <div className="text-[11px] text-[#526170]">{order.notes}</div>
                    {order.voiceId ? (
                      <button type="button" className="text-[12px] font-semibold text-navy underline" onClick={() => openVoice({ recordId: order.voiceId })}>
                        Voice evidence
                      </button>
                    ) : null}
                  </td>
                  <td>{job.costCodes.find((code) => code.id === order.costCodeId)?.code}</td>
                  <td>{order.tm ? 'T&M' : 'LS'}</td>
                  <td className="tabular">{money(order.amount)}</td>
                  <td>
                    <Select value={order.status} onChange={(e) => dispatch({ type: 'setChangeStatus', id: order.id, status: e.target.value as PcoStatus })}>
                      <option>Draft</option>
                      <option>Submitted</option>
                      <option>Approved</option>
                    </Select>
                  </td>
                  <td className="space-x-2">
                    <button
                      type="button"
                      className="underline"
                      onClick={() => {
                        setEditingId(order.id)
                        setTitle(order.title)
                        setAmount(order.amount)
                        setCostCodeId(order.costCodeId)
                        setTm(order.tm)
                        setNotes(order.notes)
                      }}
                    >
                      Edit
                    </button>
                    <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'deleteChangeOrder', id: order.id })}>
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
