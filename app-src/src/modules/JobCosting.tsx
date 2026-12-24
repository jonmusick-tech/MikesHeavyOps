import { useState } from 'react'
import { jobRollup } from '../lib/calc'
import { exportJobCostCsv } from '../lib/export'
import { money, moneyExact, num, parseNum, pct, todayIso, uid } from '../lib/format'
import { useStore } from '../store/context'
import { GroupedColumnChart, VarianceChart } from '../components/Charts'
import { Button, EmptyState, Field, Flag, Kpi, PageHeader, Panel, PrintBanner, ScrollTable, Select, TextInput } from '../components/ui'
import type { JobStatus } from '../types'

export function JobCosting() {
  const { state, dispatch, job, can } = useStore()
  const showMargin = can('see.margin')
  const canEdit = can('do.jobs')
  const [code, setCode] = useState('')
  const [description, setDescription] = useState('')
  const [unit, setUnit] = useState('CY')
  const [budgetQty, setBudgetQty] = useState(0)
  const [laborBudget, setLaborBudget] = useState(0)
  const [equipBudget, setEquipBudget] = useState(0)
  const [matBudget, setMatBudget] = useState(0)
  const [subBudget, setSubBudget] = useState(0)

  const createJob = () => {
    const id = uid('job')
    dispatch({
      type: 'createJob',
      job: {
        id,
        number: `JOB-${String(state.jobs.length + 100).padStart(4, '0')}`,
        name: 'New Job',
        owner: '',
        location: '',
        contractValue: 0,
        startDate: todayIso(),
        status: 'Active',
        costCodes: [],
      },
    })
  }

  if (!job) {
    return (
      <div className="space-y-3">
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Job Costing Dashboard</h1>
        <EmptyState title="No HeavyJob project" detail="Convert a won bid or create a job to start costing." />
        <Button tone="amber" onClick={createJob}>
          Create Job
        </Button>
      </div>
    )
  }

  const rollup = jobRollup(job, state)
  const approved = state.changeOrders.filter((row) => row.jobId === job.id && row.status === 'Approved').reduce((sum, row) => sum + row.amount, 0)
  const cards = state.timecards.filter((row) => row.jobId === job.id)

  return (
    <div className="space-y-3">
      <PrintBanner
        company={state.company.name}
        location={state.company.location || state.company.city}
        title="Job Cost Report"
        meta={`${job.number} · ${job.name} · ${job.owner} · ${job.location}`}
      />
      <div className="flex flex-wrap items-end justify-between gap-2">
        <PageHeader title="Job Costing Dashboard" subtitle={`${job.number} · ${job.name}`} />
        <div className="no-print flex flex-wrap gap-2">
          {canEdit ? (
            <Button tone="amber" onClick={createJob}>
              New Job
            </Button>
          ) : null}
          <Button onClick={() => exportJobCostCsv(state, job)}>Export Job Cost CSV</Button>
          <Button onClick={() => window.print()}>Print / PDF Job Cost Report</Button>
          {canEdit ? (
            <Button
              onClick={() => {
                if (confirm(`Delete job ${job.number}?`)) dispatch({ type: 'deleteJob', id: job.id })
              }}
            >
              Delete Job
            </Button>
          ) : null}
        </div>
      </div>

      <Panel title="Job Header">
        <fieldset disabled={!canEdit} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Job Number">
            <TextInput value={job.number} onChange={(e) => dispatch({ type: 'updateJob', id: job.id, patch: { number: e.target.value } })} />
          </Field>
          <Field label="Name">
            <TextInput value={job.name} onChange={(e) => dispatch({ type: 'updateJob', id: job.id, patch: { name: e.target.value } })} />
          </Field>
          <Field label="Owner">
            <TextInput value={job.owner} onChange={(e) => dispatch({ type: 'updateJob', id: job.id, patch: { owner: e.target.value } })} />
          </Field>
          <Field label="Location">
            <TextInput value={job.location} onChange={(e) => dispatch({ type: 'updateJob', id: job.id, patch: { location: e.target.value } })} />
          </Field>
          {showMargin ? (
            <Field label="Contract Value">
              <TextInput
                className="tabular"
                value={job.contractValue}
                onChange={(e) => dispatch({ type: 'updateJob', id: job.id, patch: { contractValue: parseNum(e.target.value) } })}
              />
            </Field>
          ) : null}
          <Field label="Start Date">
            <TextInput type="date" value={job.startDate} onChange={(e) => dispatch({ type: 'updateJob', id: job.id, patch: { startDate: e.target.value } })} />
          </Field>
          <Field label="Status">
            <Select value={job.status} onChange={(e) => dispatch({ type: 'updateJob', id: job.id, patch: { status: e.target.value as JobStatus } })}>
              <option>Active</option>
              <option>Closeout</option>
            </Select>
          </Field>
        </fieldset>
      </Panel>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {showMargin ? <Kpi label="Contract" value={money(job.contractValue)} hint={`Revised ${money(job.contractValue + approved)}`} /> : null}
        <Kpi label="% Complete" value={pct(rollup.pctComplete * 100)} hint="Earned value / budget" />
        <Kpi label="Actual Cost" value={money(rollup.actual)} hint={`${cards.length} timecards posted`} />
        <Kpi
          label="Projected CAC"
          value={money(rollup.projected)}
          tone={rollup.projected > rollup.budget * 1.03 ? 'bad' : rollup.projected > rollup.budget ? 'warn' : 'good'}
        />
        {showMargin ? (
          <Kpi label="Profit Variance" value={money(rollup.profitVariance)} hint="Contract − projected cost" tone={rollup.profitVariance < 0 ? 'bad' : 'good'} />
        ) : null}
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Budget vs Actual vs Projected">
          <GroupedColumnChart
            keys={[
              { name: 'Budget', color: '#0b1c2c' },
              { name: 'Actual', color: '#e0a01a' },
              { name: 'Projected', color: '#1f7a4d' },
            ]}
            rows={job.costCodes.map((row) => {
              const actual = rollup.actuals.get(row.id)
              return {
                label: row.code,
                values: [row.budgetCost, actual?.actualCost ?? 0, actual?.projectedCost ?? row.budgetCost],
              }
            })}
          />
        </Panel>
        <Panel title="Cost Variance by Cost Code">
          <VarianceChart
            rows={job.costCodes.map((row) => ({
              label: `${row.code} ${row.description}`,
              variance: rollup.actuals.get(row.id)?.costVariance ?? 0,
            }))}
          />
        </Panel>
      </div>

      {canEdit ? <Panel title="Add Cost Code">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Code">
            <TextInput value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Field label="Description">
            <TextInput value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <Field label="Budget Qty">
            <TextInput className="tabular" value={budgetQty} onChange={(e) => setBudgetQty(parseNum(e.target.value))} />
          </Field>
          <Field label="Unit">
            <TextInput value={unit} onChange={(e) => setUnit(e.target.value)} />
          </Field>
          <Field label="Labor $">
            <TextInput className="tabular" value={laborBudget} onChange={(e) => setLaborBudget(parseNum(e.target.value))} />
          </Field>
          <Field label="Equipment $">
            <TextInput className="tabular" value={equipBudget} onChange={(e) => setEquipBudget(parseNum(e.target.value))} />
          </Field>
          <Field label="Material $">
            <TextInput className="tabular" value={matBudget} onChange={(e) => setMatBudget(parseNum(e.target.value))} />
          </Field>
          <Field label="Subcontract $">
            <TextInput className="tabular" value={subBudget} onChange={(e) => setSubBudget(parseNum(e.target.value))} />
          </Field>
        </div>
        <div className="mt-3">
          <Button
            tone="amber"
            onClick={() => {
              if (!code.trim()) return
              const budgetCost = laborBudget + equipBudget + matBudget + subBudget
              dispatch({
                type: 'addCostCode',
                jobId: job.id,
                costCode: {
                  id: uid('cc'),
                  code,
                  description,
                  unit,
                  budgetQty,
                  budgetCost,
                  budgetManhours: 0,
                  estProdRate: 0,
                  estCrew: '',
                  laborBudget,
                  burdenBudget: 0,
                  equipOwnBudget: equipBudget,
                  equipOpBudget: 0,
                  permMatBudget: matBudget,
                  constMatBudget: 0,
                  subBudget,
                  truckBudget: 0,
                },
              })
              setCode('')
              setDescription('')
            }}
          >
            Add Cost Code
          </Button>
        </div>
      </Panel> : null}

      <Panel title="Cost Code Performance">
        <fieldset disabled={!canEdit}>
        <ScrollTable>
          <table className="data min-w-[1200px]">
            <thead>
              <tr>
                <th>Code</th>
                <th>Description</th>
                <th>Budget Qty</th>
                <th>Budget</th>
                <th>Actual</th>
                <th>Budget Unit</th>
                <th>Actual Unit</th>
                <th>% Comp</th>
                <th>CAC</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {job.costCodes.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-6 text-center text-sm text-[#526170]">
                    No cost codes yet. Add a code above to start tracking budget vs actual.
                  </td>
                </tr>
              ) : null}
              {job.costCodes.map((row) => {
                const actual = rollup.actuals.get(row.id)
                return (
                  <tr key={row.id}>
                    <td>
                      <TextInput
                        value={row.code}
                        onChange={(e) => dispatch({ type: 'updateCostCode', jobId: job.id, costCodeId: row.id, patch: { code: e.target.value } })}
                      />
                    </td>
                    <td>
                      <TextInput
                        value={row.description}
                        onChange={(e) => dispatch({ type: 'updateCostCode', jobId: job.id, costCodeId: row.id, patch: { description: e.target.value } })}
                      />
                    </td>
                    <td>
                      <TextInput
                        className="tabular w-20"
                        value={row.budgetQty}
                        onChange={(e) => dispatch({ type: 'updateCostCode', jobId: job.id, costCodeId: row.id, patch: { budgetQty: parseNum(e.target.value) } })}
                      />
                    </td>
                    <td>
                      <TextInput
                        className="tabular w-24"
                        value={Number(row.budgetCost.toFixed(2))}
                        onChange={(e) => dispatch({ type: 'updateCostCode', jobId: job.id, costCodeId: row.id, patch: { budgetCost: parseNum(e.target.value) } })}
                      />
                    </td>
                    <td className="tabular">{money(actual?.actualCost ?? 0)}</td>
                    <td className="tabular">{moneyExact(actual?.budgetUnitCost ?? 0)}</td>
                    <td className="tabular">{moneyExact(actual?.actualUnitCost ?? 0)}</td>
                    <td className="tabular">{pct((actual?.pctComplete ?? 0) * 100)}</td>
                    <td className="tabular">{money(actual?.projectedCost ?? row.budgetCost)}</td>
                    <td>
                      <Flag flag={actual?.flag ?? 'green'} />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="text-[#b42318]"
                        onClick={() => dispatch({ type: 'deleteCostCode', jobId: job.id, costCodeId: row.id })}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </ScrollTable>
        </fieldset>
        <div className="mt-2 text-[11px] text-[#526170]">Installed qty to date: {num(rollup.qtyDone, 1)}. Cost variance {money(rollup.variance)}.</div>
      </Panel>
    </div>
  )
}
