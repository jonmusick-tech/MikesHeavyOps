import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CREWS } from '../data/seed'
import { activityBreakdown, bidItemTotals, resourceExtended } from '../lib/calc'
import { money, moneyExact, num, parseNum, qty } from '../lib/format'
import { useStore } from '../store/context'
import { Button, Field, Panel, ScrollTable, Select, TextInput } from '../components/ui'
import type { ProdMode, ResourceKind } from '../types'

const KINDS: ResourceKind[] = [
  'Labor',
  'Equipment',
  'Permanent Material',
  'Construction Material',
  'Subcontract',
  'Trucking',
]

export function EstimateEntry() {
  const { state, dispatch, estimate } = useStore()
  const [filter, setFilter] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ [state.selectedBidItemId]: true })
  const [addKind, setAddKind] = useState<ResourceKind>('Labor')

  const item = estimate.bidItems.find((row) => row.id === state.selectedBidItemId) ?? estimate.bidItems[0]
  const activity = item?.activities.find((row) => row.id === state.selectedActivityId) ?? item?.activities[0]
  const totals = item ? bidItemTotals(estimate, item) : null
  const actCost = activity ? activityBreakdown(activity) : null

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return estimate.bidItems
    return estimate.bidItems.filter(
      (row) =>
        row.number.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q) ||
        row.activities.some((act) => act.description.toLowerCase().includes(q) || act.crewCode.toLowerCase().includes(q)),
    )
  }, [estimate.bidItems, filter])

  if (!item || !activity || !totals || !actCost) {
    return <div className="panel p-4">No biditems on this estimate.</div>
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Estimate Entry — Tree View</h1>
          <p className="text-sm text-[#5c6b78]">
            {estimate.number} · {estimate.name}
          </p>
        </div>
        <div className="text-right text-sm">
          <div className="text-[11px] uppercase tracking-wide text-[#5c6b78]">Biditem direct / bid</div>
          <div className="tabular font-semibold">
            {money(totals.direct)} · {money(totals.bidPrice)}
          </div>
        </div>
      </div>

      <div className="grid min-w-0 gap-3 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Panel
          title="Biditems"
          actions={
            <Button tone="amber" onClick={() => dispatch({ type: 'addBidItem', estimateId: estimate.id })}>
              <Plus size={12} /> Add Biditem
            </Button>
          }
        >
          <TextInput placeholder="Filter biditems, crews…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="mt-2 max-h-[70vh] space-y-1 overflow-y-auto">
            {visible.map((row) => {
              const open = expanded[row.id] ?? row.id === item.id
              const selected = row.id === item.id
              return (
                <div key={row.id}>
                  <button
                    type="button"
                    onClick={() => {
                      dispatch({ type: 'selectBidItem', bidItemId: row.id })
                      setExpanded((prev) => ({ ...prev, [row.id]: true }))
                    }}
                    className={`flex w-full items-center gap-1 rounded px-1 py-1 text-left text-[12px] ${
                      selected ? 'bg-[#0b1c2c] text-white' : 'hover:bg-[#efe9dc]'
                    }`}
                  >
                    <span
                      onClick={(event) => {
                        event.stopPropagation()
                        setExpanded((prev) => ({ ...prev, [row.id]: !open }))
                      }}
                    >
                      {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </span>
                    <span className="font-semibold">{row.number}</span>
                    <span className="truncate">{row.description}</span>
                  </button>
                  {open
                    ? row.activities.map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => dispatch({ type: 'selectBidItem', bidItemId: row.id, activityId: act.id })}
                          className={`ml-5 flex w-[calc(100%-1.25rem)] items-center gap-1 rounded px-1 py-1 text-left text-[11px] ${
                            act.id === activity.id ? 'bg-[#e0a01a] font-semibold text-[#1a1406]' : 'text-[#5c6b78] hover:bg-[#efe9dc]'
                          }`}
                        >
                          {act.code} · {act.description}
                        </button>
                      ))
                    : null}
                </div>
              )
            })}
          </div>
        </Panel>

        <div className="min-w-0 space-y-3">
          <Panel title="Biditem Information">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Biditem">
                <TextInput
                  value={item.number}
                  onChange={(e) => dispatch({ type: 'updateBidItem', estimateId: estimate.id, bidItemId: item.id, patch: { number: e.target.value } })}
                />
              </Field>
              <Field label="Description">
                <TextInput
                  value={item.description}
                  onChange={(e) =>
                    dispatch({ type: 'updateBidItem', estimateId: estimate.id, bidItemId: item.id, patch: { description: e.target.value } })
                  }
                />
              </Field>
              <Field label="Quantity">
                <TextInput
                  className="tabular"
                  value={item.quantity}
                  onChange={(e) =>
                    dispatch({
                      type: 'updateBidItem',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      patch: { quantity: parseNum(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="Unit">
                <TextInput
                  value={item.unit}
                  onChange={(e) => dispatch({ type: 'updateBidItem', estimateId: estimate.id, bidItemId: item.id, patch: { unit: e.target.value } })}
                />
              </Field>
              <Readout label="Direct Cost" value={moneyExact(totals.direct)} />
              <Readout label="Unit Direct Cost" value={moneyExact(totals.unitDirect)} />
              <Readout label="Bid Price" value={moneyExact(totals.bidPrice)} />
              <Readout label="Unit Bid Price" value={moneyExact(totals.unitBid)} />
              <Readout label="Manhours" value={num(totals.manhours, 1)} />
            </div>
          </Panel>

          <Panel title="Activity Information">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Activity Code">
                <TextInput
                  value={activity.code}
                  onChange={(e) =>
                    dispatch({
                      type: 'updateActivity',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      patch: { code: e.target.value },
                    })
                  }
                />
              </Field>
              <Field label="Description">
                <TextInput
                  value={activity.description}
                  onChange={(e) =>
                    dispatch({
                      type: 'updateActivity',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      patch: { description: e.target.value },
                    })
                  }
                />
              </Field>
              <Field label="Quantity">
                <TextInput
                  className="tabular"
                  value={activity.quantity}
                  onChange={(e) => {
                    dispatch({
                      type: 'updateActivity',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      patch: { quantity: parseNum(e.target.value) },
                    })
                  }}
                />
              </Field>
              <Field label="Unit">
                <TextInput
                  value={activity.unit}
                  onChange={(e) =>
                    dispatch({
                      type: 'updateActivity',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      patch: { unit: e.target.value },
                    })
                  }
                />
              </Field>
              <Field label="Calendar / Shift Hrs">
                <TextInput
                  className="tabular"
                  value={activity.shiftHrs}
                  onChange={(e) =>
                    dispatch({
                      type: 'updateActivity',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      patch: { shiftHrs: parseNum(e.target.value), calendarHrs: parseNum(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="Prod Mode">
                <Select
                  value={activity.prodMode}
                  onChange={(e) =>
                    dispatch({
                      type: 'setProdRate',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      prodRate: activity.prodRate,
                      prodMode: e.target.value as ProdMode,
                    })
                  }
                >
                  <option value="UH">UH · Units/Hr</option>
                  <option value="US">US · Units/Shift</option>
                  <option value="UD">UD · Units/Day</option>
                </Select>
              </Field>
              <Field label="Production Rate">
                <TextInput
                  className="tabular"
                  value={activity.prodRate}
                  onChange={(e) =>
                    dispatch({
                      type: 'setProdRate',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      prodRate: parseNum(e.target.value),
                    })
                  }
                />
              </Field>
              <Readout label="Activity Direct" value={moneyExact(actCost.direct)} />
            </div>
          </Panel>

          <Panel title="Crew Information">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Crew Code">
                <Select
                  value={activity.crewCode}
                  onChange={(e) =>
                    dispatch({
                      type: 'updateActivity',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      patch: { crewCode: e.target.value },
                    })
                  }
                >
                  {CREWS.map((crew) => (
                    <option key={crew.code} value={crew.code}>
                      {crew.code} · {crew.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Crew Hours">
                <TextInput
                  className="tabular"
                  value={Number(activity.crewHours.toFixed(2))}
                  onChange={(e) =>
                    dispatch({
                      type: 'setCrewHours',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      crewHours: parseNum(e.target.value),
                    })
                  }
                />
              </Field>
              <Field label="Productivity">
                <TextInput
                  className="tabular"
                  value={Number(activity.productivity.toFixed(3))}
                  onChange={(e) =>
                    dispatch({
                      type: 'setProdRate',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      prodRate: parseNum(e.target.value),
                    })
                  }
                />
              </Field>
              <div className="lg:col-span-2">
              <Field label="Crew Complement">
                <TextInput
                  value={activity.crewComplement}
                  onChange={(e) =>
                    dispatch({
                      type: 'updateActivity',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      patch: { crewComplement: e.target.value },
                    })
                  }
                />
              </Field>
              </div>
            </div>
          </Panel>

          <Panel
            title="Resource Detail"
            actions={
              <div className="flex items-center gap-2">
                <Select value={addKind} onChange={(e) => setAddKind(e.target.value as ResourceKind)} className="w-44">
                  {KINDS.map((kind) => (
                    <option key={kind}>{kind}</option>
                  ))}
                </Select>
                <Button
                  tone="amber"
                  onClick={() =>
                    dispatch({
                      type: 'addResource',
                      estimateId: estimate.id,
                      bidItemId: item.id,
                      activityId: activity.id,
                      kind: addKind,
                    })
                  }
                >
                  <Plus size={12} /> Add Resource
                </Button>
              </div>
            }
          >
            <ScrollTable>
              <table className="data min-w-[980px]">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Description</th>
                    <th>Type</th>
                    <th>Qty</th>
                    <th>Unit</th>
                    <th>Unit Cost</th>
                    <th>Burden %</th>
                    <th>Own $/Hr</th>
                    <th>Op $/Hr</th>
                    <th>Extended</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {activity.resources.map((resource) => (
                    <tr key={resource.id}>
                      <td>
                        <TextInput
                          value={resource.code}
                          onChange={(e) =>
                            dispatch({
                              type: 'updateResource',
                              estimateId: estimate.id,
                              bidItemId: item.id,
                              activityId: activity.id,
                              resourceId: resource.id,
                              patch: { code: e.target.value },
                            })
                          }
                        />
                      </td>
                      <td>
                        <TextInput
                          value={resource.description}
                          onChange={(e) =>
                            dispatch({
                              type: 'updateResource',
                              estimateId: estimate.id,
                              bidItemId: item.id,
                              activityId: activity.id,
                              resourceId: resource.id,
                              patch: { description: e.target.value },
                            })
                          }
                        />
                      </td>
                      <td>
                        <Select
                          value={resource.kind}
                          onChange={(e) =>
                            dispatch({
                              type: 'updateResource',
                              estimateId: estimate.id,
                              bidItemId: item.id,
                              activityId: activity.id,
                              resourceId: resource.id,
                              patch: { kind: e.target.value as ResourceKind },
                            })
                          }
                        >
                          {KINDS.map((kind) => (
                            <option key={kind}>{kind}</option>
                          ))}
                        </Select>
                      </td>
                      <td>
                        <TextInput
                          className="tabular w-20"
                          value={Number(resource.qty.toFixed(2))}
                          onChange={(e) =>
                            dispatch({
                              type: 'updateResource',
                              estimateId: estimate.id,
                              bidItemId: item.id,
                              activityId: activity.id,
                              resourceId: resource.id,
                              patch: { qty: parseNum(e.target.value) },
                            })
                          }
                        />
                      </td>
                      <td>
                        <TextInput
                          className="w-16"
                          value={resource.unit}
                          onChange={(e) =>
                            dispatch({
                              type: 'updateResource',
                              estimateId: estimate.id,
                              bidItemId: item.id,
                              activityId: activity.id,
                              resourceId: resource.id,
                              patch: { unit: e.target.value },
                            })
                          }
                        />
                      </td>
                      <td>
                        <TextInput
                          className="tabular w-20"
                          value={resource.unitCost}
                          onChange={(e) =>
                            dispatch({
                              type: 'updateResource',
                              estimateId: estimate.id,
                              bidItemId: item.id,
                              activityId: activity.id,
                              resourceId: resource.id,
                              patch: { unitCost: parseNum(e.target.value) },
                            })
                          }
                        />
                      </td>
                      <td>
                        <TextInput
                          className="tabular w-16"
                          value={resource.burdenPct}
                          onChange={(e) =>
                            dispatch({
                              type: 'updateResource',
                              estimateId: estimate.id,
                              bidItemId: item.id,
                              activityId: activity.id,
                              resourceId: resource.id,
                              patch: { burdenPct: parseNum(e.target.value) },
                            })
                          }
                        />
                      </td>
                      <td>
                        <TextInput
                          className="tabular w-16"
                          value={resource.ownershipRate}
                          onChange={(e) =>
                            dispatch({
                              type: 'updateResource',
                              estimateId: estimate.id,
                              bidItemId: item.id,
                              activityId: activity.id,
                              resourceId: resource.id,
                              patch: { ownershipRate: parseNum(e.target.value) },
                            })
                          }
                        />
                      </td>
                      <td>
                        <TextInput
                          className="tabular w-16"
                          value={resource.operatingRate}
                          onChange={(e) =>
                            dispatch({
                              type: 'updateResource',
                              estimateId: estimate.id,
                              bidItemId: item.id,
                              activityId: activity.id,
                              resourceId: resource.id,
                              patch: { operatingRate: parseNum(e.target.value) },
                            })
                          }
                        />
                      </td>
                      <td className="tabular font-semibold">{moneyExact(resourceExtended(resource))}</td>
                      <td>
                        <button
                          type="button"
                          className="text-[#b42318]"
                          onClick={() =>
                            dispatch({
                              type: 'removeResource',
                              estimateId: estimate.id,
                              bidItemId: item.id,
                              activityId: activity.id,
                              resourceId: resource.id,
                            })
                          }
                          aria-label="Remove resource"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollTable>
            <div className="mt-2 text-[11px] text-[#5c6b78]">
              Crew-tied labor and equipment quantities scale when production rate or crew hours change. Materials stay quantity-driven.
              Activity quantity {qty(activity.quantity)} {activity.unit}.
            </div>
          </Panel>
        </div>
      </div>
    </div>
  )
}

function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#5c6b78]">{label}</div>
      <div className="tabular rounded border border-[#d7d0c3] bg-[#f7f2e8] px-2 py-1.5 text-sm font-semibold">{value}</div>
    </div>
  )
}
