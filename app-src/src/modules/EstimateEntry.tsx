import { ChevronDown, ChevronRight, Copy, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CREWS } from '../data/seed'
import { activityBreakdown, bidItemTotals, resourceExtended } from '../lib/calc'
import { money, moneyExact, num, parseNum, qty, todayIso, uid } from '../lib/format'
import { useStore } from '../store/context'
import { Button, EmptyState, Field, Panel, ScrollTable, Select, TextInput } from '../components/ui'
import { UNITS, type EstimateStatus, type ProdMode, type ResourceKind } from '../types'

const KINDS: ResourceKind[] = ['Labor', 'Equipment', 'Permanent Material', 'Construction Material', 'Subcontract', 'Trucking']
const STATUSES: EstimateStatus[] = ['Bidding', 'Submitted', 'Won', 'Lost']

export function EstimateEntry() {
  const { state, dispatch, estimate } = useStore()
  const [filter, setFilter] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [addKind, setAddKind] = useState<ResourceKind>('Labor')
  const [rateBookId, setRateBookId] = useState('')

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const items = estimate?.bidItems ?? []
    if (!q) return items
    return items.filter(
      (row) =>
        row.number.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q) ||
        row.activities.some((act) => act.description.toLowerCase().includes(q) || act.crewCode.toLowerCase().includes(q)),
    )
  }, [estimate?.bidItems, filter])

  const createEstimate = () => {
    const id = uid('est')
    dispatch({
      type: 'createEstimate',
      estimate: {
        id,
        number: `EST-${String(state.estimates.length + 1200)}`,
        name: 'New Estimate',
        owner: '',
        location: '',
        bidDate: todayIso(),
        status: 'Bidding',
        bondPct: state.company.defaultBondPct ?? 1,
        overheadPct: state.company.defaultOverheadPct ?? 8,
        taxPct: state.company.defaultTaxPct ?? 0,
        profitPct: state.company.defaultProfitPct ?? 7,
        indirects: 0,
        balanced: true,
        competitors: [{ name: `${state.company.name || 'This bid'} (this bid)`, amount: 0 }],
        bidItems: [],
      },
    })
  }

  if (!estimate) {
    return (
      <div className="space-y-3">
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Estimate Entry</h1>
        <EmptyState title="No estimates" detail="Create a bid to start HeavyBid estimating." />
        <Button tone="amber" onClick={createEstimate}>
          <Plus size={12} /> New Estimate
        </Button>
      </div>
    )
  }

  const item = estimate.bidItems.find((row) => row.id === state.selectedBidItemId) ?? estimate.bidItems[0]
  const activity = item?.activities.find((row) => row.id === state.selectedActivityId) ?? item?.activities[0]
  const totals = item ? bidItemTotals(estimate, item) : null
  const actCost = activity ? activityBreakdown(activity) : null

  const rateOptions =
    addKind === 'Labor'
      ? state.rateBook.laborClasses.map((row) => ({ id: row.id, label: `${row.code} · ${row.name}` }))
      : addKind === 'Equipment'
        ? state.rateBook.equipmentClasses.map((row) => ({ id: row.id, label: `${row.code} · ${row.name}` }))
        : addKind === 'Subcontract'
          ? state.rateBook.subcontractors.map((row) => ({ id: row.id, label: `${row.code} · ${row.name}` }))
          : state.rateBook.materials
              .filter((row) => (addKind === 'Trucking' ? row.kind === 'Trucking' : row.kind === addKind || addKind === 'Permanent Material' || addKind === 'Construction Material'))
              .map((row) => ({ id: row.id, label: `${row.code} · ${row.description}` }))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Estimate Entry — Tree View</h1>
          <p className="text-sm text-[#526170]">
            {estimate.number} · {estimate.name}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button tone="amber" onClick={createEstimate}>
            <Plus size={12} /> New Estimate
          </Button>
          <Button onClick={() => dispatch({ type: 'duplicateEstimate', id: estimate.id })}>
            <Copy size={12} /> Duplicate
          </Button>
          <Button
            onClick={() => {
              if (confirm(`Delete estimate ${estimate.number}?`)) dispatch({ type: 'deleteEstimate', id: estimate.id })
            }}
          >
            <Trash2 size={12} /> Delete
          </Button>
        </div>
      </div>

      <Panel title="Estimate Header">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Number">
            <TextInput value={estimate.number} onChange={(e) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { number: e.target.value } })} />
          </Field>
          <Field label="Name">
            <TextInput value={estimate.name} onChange={(e) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { name: e.target.value } })} />
          </Field>
          <Field label="Owner / Agency">
            <TextInput value={estimate.owner} onChange={(e) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { owner: e.target.value } })} />
          </Field>
          <Field label="Location">
            <TextInput value={estimate.location} onChange={(e) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { location: e.target.value } })} />
          </Field>
          <Field label="Bid Date">
            <TextInput type="date" value={estimate.bidDate} onChange={(e) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { bidDate: e.target.value } })} />
          </Field>
          <Field label="Status">
            <Select value={estimate.status} onChange={(e) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { status: e.target.value as EstimateStatus } })}>
              {STATUSES.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </Select>
          </Field>
          <Field label="Overhead %">
            <TextInput className="tabular" value={estimate.overheadPct} onChange={(e) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { overheadPct: parseNum(e.target.value) } })} />
          </Field>
          <Field label="Bond %">
            <TextInput className="tabular" value={estimate.bondPct} onChange={(e) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { bondPct: parseNum(e.target.value) } })} />
          </Field>
          <Field label="Tax %">
            <TextInput className="tabular" value={estimate.taxPct} onChange={(e) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { taxPct: parseNum(e.target.value) } })} />
          </Field>
          <Field label="Target Profit %">
            <TextInput className="tabular" value={estimate.profitPct} onChange={(e) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { profitPct: parseNum(e.target.value) } })} />
          </Field>
        </div>
      </Panel>

      <div className="grid min-w-0 gap-3 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Panel
          title="Bid Items"
          actions={
            <Button tone="amber" onClick={() => dispatch({ type: 'addBidItem', estimateId: estimate.id })}>
              <Plus size={12} /> Add Item
            </Button>
          }
        >
          <TextInput placeholder="Filter bid items, crews…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="mt-2 max-h-[70vh] space-y-1 overflow-y-auto">
            {visible.length === 0 ? <div className="text-sm text-[#526170]">No bid items yet.</div> : null}
            {visible.map((row) => {
              const open = expanded[row.id] ?? row.id === item?.id
              const selected = row.id === item?.id
              return (
                <div key={row.id}>
                  <button
                    type="button"
                    onClick={() => {
                      dispatch({ type: 'selectBidItem', bidItemId: row.id })
                      setExpanded((prev) => ({ ...prev, [row.id]: true }))
                    }}
                    className={`flex w-full items-center gap-1 rounded px-1 py-1 text-left text-[12px] ${
                      selected ? 'bg-[#0b1c2c] text-white' : 'hover:bg-[#e4e9ee]'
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
                            act.id === activity?.id ? 'bg-[#e0a01a] font-semibold text-[#1a1406]' : 'text-[#526170] hover:bg-[#e4e9ee]'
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

        {!item || !activity || !totals || !actCost ? (
          <EmptyState title="No bid item selected" detail="Add a bid item to start building this estimate." />
        ) : (
          <div className="min-w-0 space-y-3">
            <Panel
              title="Bid Item Information"
              actions={
                <div className="flex gap-2">
                  <Button onClick={() => dispatch({ type: 'addActivity', estimateId: estimate.id, bidItemId: item.id })}>
                    <Plus size={12} /> Activity
                  </Button>
                  <Button
                    onClick={() => {
                      if (confirm('Delete this bid item?')) dispatch({ type: 'deleteBidItem', estimateId: estimate.id, bidItemId: item.id })
                    }}
                  >
                    <Trash2 size={12} /> Delete Item
                  </Button>
                </div>
              }
            >
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Item #">
                  <TextInput
                    value={item.number}
                    onChange={(e) => dispatch({ type: 'updateBidItem', estimateId: estimate.id, bidItemId: item.id, patch: { number: e.target.value } })}
                  />
                </Field>
                <Field label="Description">
                  <TextInput
                    value={item.description}
                    onChange={(e) => dispatch({ type: 'updateBidItem', estimateId: estimate.id, bidItemId: item.id, patch: { description: e.target.value } })}
                  />
                </Field>
                <Field label="Quantity">
                  <TextInput
                    className="tabular"
                    value={item.quantity}
                    onChange={(e) =>
                      dispatch({ type: 'updateBidItem', estimateId: estimate.id, bidItemId: item.id, patch: { quantity: parseNum(e.target.value) } })
                    }
                  />
                </Field>
                <Field label="Unit">
                  <Select
                    value={item.unit}
                    onChange={(e) => dispatch({ type: 'updateBidItem', estimateId: estimate.id, bidItemId: item.id, patch: { unit: e.target.value } })}
                  >
                    {UNITS.map((unit) => (
                      <option key={unit}>{unit}</option>
                    ))}
                    {!UNITS.includes(item.unit as (typeof UNITS)[number]) ? <option>{item.unit}</option> : null}
                  </Select>
                </Field>
                <Readout label="Direct Cost" value={moneyExact(totals.direct)} />
                <Readout label="Unit Direct Cost" value={moneyExact(totals.unitDirect)} />
                <Readout label="Bid Price" value={moneyExact(totals.bidPrice)} />
                <Readout label="Unit Bid Price" value={moneyExact(totals.unitBid)} />
                <Readout label="Manhours" value={num(totals.manhours, 1)} />
              </div>
            </Panel>

            <Panel
              title="Activity Information"
              actions={
                item.activities.length > 1 ? (
                  <Button
                    onClick={() => {
                      if (confirm('Delete this activity?')) {
                        dispatch({ type: 'deleteActivity', estimateId: estimate.id, bidItemId: item.id, activityId: activity.id })
                      }
                    }}
                  >
                    <Trash2 size={12} /> Delete Activity
                  </Button>
                ) : null
              }
            >
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Activity Code">
                  <TextInput
                    value={activity.code}
                    onChange={(e) =>
                      dispatch({ type: 'updateActivity', estimateId: estimate.id, bidItemId: item.id, activityId: activity.id, patch: { code: e.target.value } })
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
                    onChange={(e) =>
                      dispatch({
                        type: 'updateActivity',
                        estimateId: estimate.id,
                        bidItemId: item.id,
                        activityId: activity.id,
                        patch: { quantity: parseNum(e.target.value) },
                      })
                    }
                  />
                </Field>
                <Field label="Unit">
                  <TextInput
                    value={activity.unit}
                    onChange={(e) =>
                      dispatch({ type: 'updateActivity', estimateId: estimate.id, bidItemId: item.id, activityId: activity.id, patch: { unit: e.target.value } })
                    }
                  />
                </Field>
                <Field label="Shift Hours">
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
                <Field label="Crew Size">
                  <TextInput
                    className="tabular"
                    value={activity.crewSize}
                    onChange={(e) =>
                      dispatch({
                        type: 'updateActivity',
                        estimateId: estimate.id,
                        bidItemId: item.id,
                        activityId: activity.id,
                        patch: { crewSize: parseNum(e.target.value) },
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
                    {!CREWS.some((crew) => crew.code === activity.crewCode) ? <option>{activity.crewCode}</option> : null}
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
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={addKind} onChange={(e) => setAddKind(e.target.value as ResourceKind)} className="w-44">
                    {KINDS.map((kind) => (
                      <option key={kind}>{kind}</option>
                    ))}
                  </Select>
                  <Select value={rateBookId} onChange={(e) => setRateBookId(e.target.value)} className="w-56">
                    <option value="">Rate book…</option>
                    {rateOptions.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.label}
                      </option>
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
                        rateBookId: rateBookId || undefined,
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
              <div className="mt-2 text-[11px] text-[#526170]">
                Pick labor, equipment, material, and subcontract items from the Rate Book. Crew-tied quantities scale when production
                rate or crew hours change. Activity quantity {qty(activity.quantity)} {activity.unit}. Direct {money(actCost.direct)}.
              </div>
            </Panel>
          </div>
        )}
      </div>
    </div>
  )
}

function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#526170]">{label}</div>
      <div className="tabular rounded border border-[#cbd3db] bg-[#f7f2e8] px-2 py-1.5 text-sm font-semibold">{value}</div>
    </div>
  )
}
