import { bidItemTotals, estimateTotals, jobRollup, tmTicketTotal } from './calc'
import { downloadCsv, downloadJson } from './format'
import type { AppState, Estimate, Job } from '../types'

export function exportBackup(state: AppState): void {
  downloadJson(`heavyops-backup-${new Date().toISOString().slice(0, 10)}.json`, state)
}

export function exportBidSummaryCsv(estimate: Estimate): void {
  const totals = estimateTotals(estimate)
  const rows: Array<Array<string | number>> = [
    ['Estimate', estimate.number, estimate.name],
    ['Owner', estimate.owner],
    ['Location', estimate.location],
    ['Bid Date', estimate.bidDate],
    ['Status', estimate.status],
    [],
    ['Item', 'Description', 'Qty', 'Unit', 'Direct', 'Unit Direct', 'Unit Bid', 'Bid Price'],
  ]
  for (const item of estimate.bidItems) {
    const row = bidItemTotals(estimate, item)
    rows.push([item.number, item.description, item.quantity, item.unit, row.direct, row.unitDirect, row.unitBid, row.bidPrice])
  }
  rows.push([])
  rows.push(['Direct Cost', totals.direct])
  rows.push(['Labor', totals.labor])
  rows.push(['Burden', totals.burden])
  rows.push(['Equipment', totals.equipOwn + totals.equipOp])
  rows.push(['Material', totals.permMat + totals.constMat])
  rows.push(['Subcontract', totals.subcontract])
  rows.push(['Trucking', totals.trucking])
  rows.push(['Overhead', totals.overhead])
  rows.push(['Bond', totals.bond])
  rows.push(['Tax', totals.tax])
  rows.push(['Profit', totals.profit])
  rows.push(['Bid Total', totals.bidTotal])
  downloadCsv(`${estimate.number}-bid-summary.csv`, rows)
}

export function exportJobCostCsv(state: AppState, job: Job): void {
  const rollup = jobRollup(job, state)
  const rows: Array<Array<string | number>> = [
    ['Code', 'Description', 'Budget Qty', 'Installed', 'Budget $', 'Actual $', '% Complete', 'Budget Unit', 'Actual Unit', 'CAC', 'Variance'],
  ]
  for (const code of job.costCodes) {
    const row = rollup.actuals.get(code.id)
    rows.push([
      code.code,
      code.description,
      code.budgetQty,
      row?.qtyInstalled ?? 0,
      code.budgetCost,
      row?.actualCost ?? 0,
      (row?.pctComplete ?? 0) * 100,
      row?.budgetUnitCost ?? 0,
      row?.actualUnitCost ?? 0,
      row?.projectedCost ?? code.budgetCost,
      row?.costVariance ?? 0,
    ])
  }
  downloadCsv(`${job.number}-job-cost.csv`, rows)
}

export function exportTimecardsCsv(state: AppState): void {
  const rows: Array<Array<string | number>> = [
    ['Date', 'Job', 'Foreman', 'Shift', 'Cost Code', 'Employee', 'Reg', 'OT', 'DT', 'Equip Hrs', 'Qty'],
  ]
  for (const card of state.timecards) {
    const job = state.jobs.find((row) => row.id === card.jobId)
    for (const line of card.lines) {
      const code = job?.costCodes.find((item) => item.id === line.costCodeId)
      const employee = state.rateBook.employees.find((row) => row.id === line.employeeId)
      rows.push([
        card.date,
        job?.number ?? card.jobId,
        card.foreman,
        card.shift,
        code?.code ?? line.costCodeId,
        employee?.name ?? line.employeeId,
        line.regularHrs,
        line.otHrs,
        line.dtHrs,
        line.equipHrs,
        line.qtyInstalled,
      ])
    }
  }
  downloadCsv('heavyjob-timecards.csv', rows)
}

export function exportModuleCsv(state: AppState, module: string): void {
  if (module === 'estimates') {
    const rows: Array<Array<string | number>> = [['Number', 'Name', 'Owner', 'Bid Date', 'Status', 'Bid Total']]
    for (const estimate of state.estimates) {
      rows.push([estimate.number, estimate.name, estimate.owner, estimate.bidDate, estimate.status, estimateTotals(estimate).bidTotal])
    }
    downloadCsv('heavybid-estimates.csv', rows)
    return
  }
  if (module === 'jobs') {
    const rows: Array<Array<string | number>> = [['Number', 'Name', 'Owner', 'Contract', 'Status', 'Start']]
    for (const job of state.jobs) rows.push([job.number, job.name, job.owner, job.contractValue, job.status, job.startDate])
    downloadCsv('heavyjob-jobs.csv', rows)
    return
  }
  if (module === 'timecards') {
    exportTimecardsCsv(state)
    return
  }
  if (module === 'dispatch') {
    const rows: Array<Array<string | number>> = [['Date', 'Shift', 'Job', 'Type', 'Resource']]
    for (const row of state.dispatch) {
      const job = state.jobs.find((item) => item.id === row.jobId)
      rows.push([row.date, row.shift, job?.number ?? row.jobId, row.kind, row.resourceName])
    }
    downloadCsv('dispatch-board.csv', rows)
    return
  }
  if (module === 'fleet') {
    const rows: Array<Array<string | number>> = [['Unit', 'Name', 'Class', 'Hours', 'Status', 'Hourly Rate']]
    for (const unit of state.equipment) {
      rows.push([unit.code, unit.name, unit.klass, unit.hourMeter, unit.status, unit.hourlyRate])
    }
    downloadCsv('equipment360-fleet.csv', rows)
    return
  }
  if (module === 'safety') {
    const rows: Array<Array<string | number>> = [['Date', 'Job', 'Kind', 'Status', 'Topic', 'Foreman', 'Signed', 'Crew']]
    for (const row of state.safety) {
      const job = state.jobs.find((item) => item.id === row.jobId)
      rows.push([row.date, job?.number ?? row.jobId, row.kind, row.status, row.topic, row.foreman, row.crewSigned, row.crewSize])
    }
    downloadCsv('safety-log.csv', rows)
    return
  }
  if (module === 'tm') {
    const rows: Array<Array<string | number>> = [['Number', 'Date', 'Job', 'Title', 'Status', 'Total']]
    for (const ticket of state.tmTickets) {
      const job = state.jobs.find((item) => item.id === ticket.jobId)
      rows.push([ticket.number, ticket.date, job?.number ?? ticket.jobId, ticket.title, ticket.status, tmTicketTotal(ticket)])
    }
    downloadCsv('tm-tickets.csv', rows)
  }
}
