import { bidItemTotals, estimateTotals, jobRollup, pmDue } from '../lib/calc'
import { money, pct } from '../lib/format'
import { roleCan } from '../lib/rbac'
import { projectBoard } from '../lib/cascade'
import { isOpen, slaLabel } from '../lib/flags'
import type { AppState, DispatchAssignment, Estimate } from '../types'
import type { CopilotAnswer, DiagnosticFinding } from './aiProvider'

function finding(partial: DiagnosticFinding): DiagnosticFinding {
  return partial
}

export function auditBids(state: AppState): DiagnosticFinding[] {
  const findings: DiagnosticFinding[] = []
  for (const estimate of state.estimates) {
    if (estimate.status === 'Lost' || estimate.status === 'Won') continue
    const totals = estimateTotals(estimate)
    const margin = totals.bidTotal > 0 ? (totals.profit / totals.bidTotal) * 100 : 0
    if (estimate.profitPct < 5 || margin < 4) {
      findings.push(
        finding({
          id: `bid-margin-${estimate.id}`,
          area: 'bid',
          severity: 'alert',
          title: `${estimate.number} thin profit margin`,
          detail: `${estimate.name} is carrying ${pct(estimate.profitPct)} profit (${money(totals.profit)} on a ${money(totals.bidTotal)} bid).`,
          action: 'Review markup before this bid is submitted.',
          link: { label: 'Open bid', route: 'bid-summary', estimateId: estimate.id },
        }),
      )
    }
    if (estimate.bondPct <= 0 || estimate.overheadPct <= 0) {
      findings.push(
        finding({
          id: `bid-markup-${estimate.id}`,
          area: 'bid',
          severity: 'alert',
          title: `${estimate.number} missing bond or overhead`,
          detail: `Bond is ${pct(estimate.bondPct)} and overhead is ${pct(estimate.overheadPct)}. A civil bid without both will under-recover company cost.`,
          action: 'Set bond and overhead on Bid Summary.',
          link: { label: 'Open markup', route: 'bid-summary', estimateId: estimate.id },
        }),
      )
    }
    if (estimate.bidItems.length === 0) {
      findings.push(
        finding({
          id: `bid-empty-${estimate.id}`,
          area: 'bid',
          severity: 'watch',
          title: `${estimate.number} has no bid items`,
          detail: `${estimate.name} is still an empty estimate.`,
          link: { label: 'Open estimate', route: 'bid-entry', estimateId: estimate.id },
        }),
      )
      continue
    }
    const itemRows = estimate.bidItems.map((item) => ({ item, totals: bidItemTotals(estimate, item) }))
    const direct = itemRows.reduce((sum, row) => sum + row.totals.direct, 0) || 1
    for (const row of itemRows) {
      const share = row.totals.direct / direct
      if (share >= 0.4 && estimate.bidItems.length > 1) {
        findings.push(
          finding({
            id: `bid-conc-${estimate.id}-${row.item.id}`,
            area: 'bid',
            severity: 'watch',
            title: `${estimate.number} item ${row.item.number} is ${pct(share * 100)} of direct cost`,
            detail: `${row.item.description} dominates this estimate. A miss on that item moves the whole bid.`,
            action: 'Confirm quantity, production, and crew on the concentrated item.',
            link: { label: 'Open estimate', route: 'bid-entry', estimateId: estimate.id },
          }),
        )
      }
    }
    const unitBids = itemRows.map((row) => row.totals.unitBid).filter((value) => value > 0).sort((a, b) => a - b)
    const median = unitBids[Math.floor(unitBids.length / 2)] ?? 0
    if (median > 0) {
      for (const row of itemRows) {
        if (row.totals.unitBid > median * 8 || (row.totals.unitBid > 0 && row.totals.unitBid < median / 8)) {
          findings.push(
            finding({
              id: `bid-unit-${estimate.id}-${row.item.id}`,
              area: 'bid',
              severity: 'watch',
              title: `${estimate.number} item ${row.item.number} unit price looks extreme`,
              detail: `Unit bid ${money(row.totals.unitBid)} vs median ${money(median)} on this estimate.`,
              action: 'Check quantity, unit, and unbalanced pricing.',
              link: { label: 'Open bid summary', route: 'bid-summary', estimateId: estimate.id },
            }),
          )
        }
      }
    }
  }
  return findings
}

export function auditJobs(state: AppState): DiagnosticFinding[] {
  const findings: DiagnosticFinding[] = []
  for (const job of state.jobs) {
    const rollup = jobRollup(job, state)
    if (rollup.projected > rollup.budget * 1.03) {
      findings.push(
        finding({
          id: `job-cac-${job.id}`,
          area: 'job',
          severity: 'alert',
          title: `${job.number} projected over budget`,
          detail: `Cost at completion ${money(rollup.projected)} vs budget ${money(rollup.budget)}. Profit variance ${money(rollup.profitVariance)}.`,
          action: 'Walk the red cost codes with the superintendent this week.',
          link: { label: 'Open job cost', route: 'job-cost', jobId: job.id },
        }),
      )
    }
    for (const code of job.costCodes) {
      const row = rollup.actuals.get(code.id)
      if (!row) continue
      if (row.flag === 'red' || row.projectedCost > code.budgetCost * 1.05) {
        const laborShare = row.actualCost > 0 ? row.laborCost / row.actualCost : 0
        const equipShare = row.actualCost > 0 ? row.equipCost / row.actualCost : 0
        const driver = laborShare >= equipShare ? 'labor hours / production' : 'equipment hours / rate'
        findings.push(
          finding({
            id: `job-code-${job.id}-${code.id}`,
            area: 'job',
            severity: row.flag === 'red' ? 'alert' : 'watch',
            title: `${job.number} · ${code.code} ${code.description}`,
            detail: `Actual ${money(row.actualCost)} · CAC ${money(row.projectedCost)} · budget ${money(code.budgetCost)} · ${pct(row.pctComplete * 100)} complete. Variance driver looks like ${driver}.`,
            action: 'Check crew size, production rate, and idle equipment on the next shift.',
            link: { label: 'Open job cost', route: 'job-cost', jobId: job.id },
          }),
        )
      }
    }
  }
  return findings
}

function dispatchConflicts(rows: DispatchAssignment[]): DispatchAssignment[][] {
  const map = new Map<string, DispatchAssignment[]>()
  for (const row of rows) {
    const key = `${row.date}|${row.shift}|${row.kind}|${row.resourceId}`
    map.set(key, [...(map.get(key) ?? []), row])
  }
  return [...map.values()].filter((group) => new Set(group.map((row) => row.jobId)).size > 1)
}

export function auditFleetAndDispatch(state: AppState): DiagnosticFinding[] {
  const findings: DiagnosticFinding[] = []
  const conflicts = dispatchConflicts(state.dispatch)
  for (const group of conflicts) {
    const first = group[0]
    findings.push(
      finding({
        id: `disp-conflict-${first.id}`,
        area: 'dispatch',
        severity: 'alert',
        title: `${first.resourceName} double-booked`,
        detail: `${first.resourceName} is on more than one job on ${first.date} ${first.shift} shift.`,
        action: 'Reassign one of the cards on the dispatch board.',
        link: { label: 'Open dispatch', route: 'dispatch' },
      }),
    )
  }

  const downIds = new Set(state.equipment.filter((unit) => unit.status === 'Down' || unit.status === 'Retired').map((unit) => unit.id))
  for (const row of state.dispatch) {
    if (row.kind === 'equipment' && downIds.has(row.resourceId)) {
      const unit = state.equipment.find((item) => item.id === row.resourceId)
      findings.push(
        finding({
          id: `disp-down-${row.id}`,
          area: 'dispatch',
          severity: 'alert',
          title: `${unit?.code ?? row.resourceName} is ${unit?.status ?? 'unavailable'} but still scheduled`,
          detail: `${row.resourceName} is dispatched on ${row.date} while the unit is not available.`,
          action: 'Pull the unit off the board or close the shop work order.',
          link: { label: 'Open dispatch', route: 'dispatch', equipmentId: row.resourceId },
        }),
      )
    }
  }

  for (const unit of state.equipment) {
    if (pmDue(unit)) {
      findings.push(
        finding({
          id: `fleet-pm-${unit.id}`,
          area: 'fleet',
          severity: 'watch',
          title: `${unit.code} PM overdue`,
          detail: `${unit.name} is at ${unit.hourMeter} hours; last PM was ${unit.lastPmHours} with a ${unit.pmInterval}-hour interval.`,
          action: 'Open a PM work order before the next dispatch.',
          link: { label: 'Open fleet', route: 'fleet', equipmentId: unit.id },
        }),
      )
    }
  }

  for (const record of state.safety) {
    if (record.kind !== 'Inspection') continue
    const failed = (record.inspectionItems ?? []).some((item) => !item.pass)
    if (failed && !record.workOrderId) {
      const unit = state.equipment.find((row) => row.id === record.equipmentId)
      findings.push(
        finding({
          id: `safety-insp-${record.id}`,
          area: 'safety',
          severity: 'alert',
          title: `Failed pre-trip on ${unit?.code ?? 'equipment'} has no work order`,
          detail: `${record.topic || 'Inspection'} on ${record.date} failed and has not been sent to the shop.`,
          action: 'Create the Equipment360 work order from Safety.',
          link: { label: 'Open safety', route: 'safety' },
        }),
      )
    }
  }

  return findings
}

function auditSchedule(state: AppState): DiagnosticFinding[] {
  const board = projectBoard(state)
  const slips = board.hits
    .filter((row) => row.causes.some((cause) => cause.kind === 'delay' || cause.kind === 'machine' || cause.kind === 'blocked'))
    .map((row) => {
      const task = state.tasks.find((item) => item.id === row.taskId)
      return finding({ id: `slip-${row.taskId}`, area: 'dispatch', severity: 'alert', title: `${task?.title} is ${row.slip.toFixed(1)} hrs late`, detail: `${row.causes[0]?.text}. ${board.hits.length - 1} other task(s) move with it.`, action: 'Settle it in the huddle.', link: { label: 'Open huddle', route: 'huddle' } })
    })
  const flags = state.flags.filter((row) => isOpen(row) && (row.severity === 'high' || row.severity === 'stop-work')).map((row) => finding({ id: `flag-${row.id}`, area: 'safety', severity: 'alert', title: `${row.number} ${row.title}`, detail: `${slaLabel(row)}. Owner: ${row.ownerName}.`, link: { label: 'Open flags', route: 'quality' } }))
  return [...slips, ...flags]
}

/** Money findings only go to roles that are allowed to see money. */
export function runDiagnostics(state: AppState): DiagnosticFinding[] {
  const can = (cap: 'see.margin' | 'see.cost') => roleCan(state, state.previewRole, cap)
  return [...(can('see.margin') ? [...auditBids(state), ...auditJobs(state)] : []), ...auditSchedule(state), ...auditFleetAndDispatch(state)]
}

function listJobsOverBudget(state: AppState): string {
  const rows = state.jobs
    .map((job) => ({ job, rollup: jobRollup(job, state) }))
    .filter((row) => row.rollup.projected > row.rollup.budget)
  if (rows.length === 0) return 'No active jobs are projecting over budget. Cost at completion is inside the current budgets.'
  return rows
    .map(
      (row) =>
        `${row.job.number} ${row.job.name}: CAC ${money(row.rollup.projected)} vs budget ${money(row.rollup.budget)} (${pct(row.rollup.pctComplete * 100)} complete).`,
    )
    .join('\n')
}

function summarizeBids(state: AppState): string {
  const open = state.estimates.filter((row) => row.status === 'Bidding' || row.status === 'Submitted')
  if (open.length === 0) return 'There are no open estimates in the pipeline.'
  return open
    .map((estimate) => {
      const totals = estimateTotals(estimate)
      return `${estimate.number} ${estimate.name} · ${estimate.status} · ${money(totals.bidTotal)} · profit ${pct(estimate.profitPct)} · bid ${estimate.bidDate}`
    })
    .join('\n')
}

function summarizeFleet(state: AppState): string {
  const down = state.equipment.filter((row) => row.status === 'Down')
  const pm = state.equipment.filter((row) => pmDue(row))
  const openWo = state.workOrders.filter((row) => row.status !== 'Closed')
  const failed = state.safety.filter(
    (row) => row.kind === 'Inspection' && (row.inspectionItems ?? []).some((item) => !item.pass) && !row.workOrderId,
  )
  const lines = [
    `${state.equipment.filter((row) => row.status !== 'Retired').length} units on the roster.`,
    down.length ? `Down: ${down.map((row) => row.code).join(', ')}.` : 'No units currently down.',
    pm.length ? `PM due: ${pm.map((row) => row.code).join(', ')}.` : 'No overdue PMs.',
    `${openWo.length} open shop work orders.`,
    failed.length ? `${failed.length} failed pre-trip inspection(s) still need a work order.` : 'Failed inspections are tied to work orders.',
  ]
  return lines.join('\n')
}

export function answerQuestion(state: AppState, question: string): CopilotAnswer {
  const q = question.trim().toLowerCase()
  const findings = runDiagnostics(state)

  if (!q) {
    return {
      title: 'Ask about this workspace',
      body: 'Try “Which jobs are over budget?”, “Summarize our open bids”, or “Any fleet issues?” Answers are computed from the live HeavyOps data in this browser.',
      findings: findings.slice(0, 6),
      source: 'local-rules',
    }
  }

  if (/(slip|late|behind|ripple|today|tomorrow|this week|huddle)/.test(q)) {
    const board = projectBoard(state)
    return {
      title: 'What is slipping',
      body: board.hits.length
        ? board.hits.map((row) => `${state.tasks.find((task) => task.id === row.taskId)?.title}: ${row.slip.toFixed(1)} hrs late. ${row.causes[0]?.text ?? ''}`).join('\n')
        : 'Every task on the board is on plan.',
      findings: findings.filter((row) => row.area === 'dispatch'),
      source: 'local-rules',
    }
  }
  if (/(over budget|overrun|cac|job cost|losing money|open bid|pipeline|margin)/.test(q) && !roleCan(state, state.previewRole, 'see.margin')) {
    return { title: 'Not available to this role', body: 'Bid and margin numbers are turned off for your role.', findings: [], source: 'local-rules' }
  }
  if (/(quality|flag|rework|defect)/.test(q)) {
    const open = state.flags.filter(isOpen)
    return { title: 'Open flags', body: open.length ? open.map((row) => `${row.number} ${row.title}. ${slaLabel(row)}, ${row.ownerName}.`).join('\n') : 'No open flags.', findings: findings.filter((row) => row.area === 'safety'), source: 'local-rules' }
  }
  if (/(over budget|overrun|cac|job cost|losing money)/.test(q)) {
    return {
      title: 'Jobs vs budget',
      body: listJobsOverBudget(state),
      findings: findings.filter((row) => row.area === 'job'),
      source: 'local-rules',
    }
  }
  if (/(open bid|summarize.*bid|pipeline|estimate|margin)/.test(q)) {
    return {
      title: 'Open bid pipeline',
      body: summarizeBids(state),
      findings: findings.filter((row) => row.area === 'bid'),
      source: 'local-rules',
    }
  }
  if (/(fleet|equipment|pm|down|inspection|shop)/.test(q)) {
    return {
      title: 'Fleet health',
      body: summarizeFleet(state),
      findings: findings.filter((row) => row.area === 'fleet' || row.area === 'safety' || row.area === 'dispatch'),
      source: 'local-rules',
    }
  }
  if (/(dispatch|double.?book|conflict|schedule)/.test(q)) {
    const dispatchFindings = findings.filter((row) => row.area === 'dispatch')
    return {
      title: 'Dispatch check',
      body: dispatchFindings.length
        ? `${dispatchFindings.length} dispatch issue(s) found on the current board.`
        : 'No double-bookings or down units currently scheduled.',
      findings: dispatchFindings,
      source: 'local-rules',
    }
  }
  if (/(safety|incident|jha)/.test(q)) {
    const open = state.safety.filter((row) => row.status === 'Open')
    return {
      title: 'Safety snapshot',
      body: `${open.length} open safety items. Incident-free clock started ${state.incidentFreeSince}.`,
      findings: findings.filter((row) => row.area === 'safety'),
      source: 'local-rules',
    }
  }

  const hits = findings.filter(
    (row) => row.title.toLowerCase().includes(q) || row.detail.toLowerCase().includes(q),
  )
  return {
    title: 'Workspace readout',
    body: `${state.jobs.length} jobs · ${state.estimates.length} estimates · ${state.equipment.length} fleet units. ${findings.length} diagnostic finding(s) on the live data.`,
    findings: hits.length ? hits : findings.slice(0, 8),
    source: 'local-rules',
  }
}

export function bidPipeline(state: AppState): { label: string; value: number; color: string }[] {
  const colors: Record<Estimate['status'], string> = {
    Bidding: '#e0a01a',
    Submitted: '#1b364d',
    Won: '#1f7a4d',
    Lost: '#b42318',
  }
  return (['Bidding', 'Submitted', 'Won', 'Lost'] as const).map((status) => ({
    label: status,
    value: state.estimates.filter((row) => row.status === status).length,
    color: colors[status],
  }))
}
