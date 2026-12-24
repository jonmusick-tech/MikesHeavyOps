import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { createBlankState } from '../data/seed'
import { appendAudit, describeAction, shouldCoalesce } from '../lib/audit'
import {
  costCodeFromBidItem,
  crewHoursFromProd,
  estimateTotals,
  pmDue,
  prodRateFromHours,
  scaleCrewResources,
} from '../lib/calc'
import { todayIso, uid, weekdayLabel } from '../lib/format'
import { loadTenant, saveTenant, seedTenant } from '../lib/platform'
import { reporterOf } from '../lib/flags'
import { geoRule } from '../lib/location'
import { ACTION_CAPS, roleCan } from '../lib/rbac'
import { toast } from '../lib/toast'
import type { Activity, AppState, BidItem, Estimate, Job, Resource, ResourceKind } from '../types'
import type { Capability } from '../typesOps'
import type { StoreAction } from './actions'
import { StoreContext, usePlatform, type StoreValue } from './context'
import { keepEvidence, opsReducer } from './opsReducer'

function mapEstimate(state: AppState, estimateId: string, fn: (estimate: Estimate) => Estimate): AppState {
  return {
    ...state,
    estimates: state.estimates.map((estimate) => (estimate.id === estimateId ? fn(estimate) : estimate)),
  }
}

function mapActivity(
  estimate: Estimate,
  bidItemId: string,
  activityId: string,
  fn: (activity: Activity) => Activity,
): Estimate {
  return {
    ...estimate,
    bidItems: estimate.bidItems.map((item) =>
      item.id !== bidItemId
        ? item
        : {
            ...item,
            activities: item.activities.map((activity) => (activity.id === activityId ? fn(activity) : activity)),
          },
    ),
  }
}

function cloneEstimate(estimate: Estimate): Estimate {
  const bidItems: BidItem[] = estimate.bidItems.map((item) => {
    const itemId = uid('bi')
    return {
      ...item,
      id: itemId,
      activities: item.activities.map((activity) => ({
        ...activity,
        id: uid('ac'),
        resources: activity.resources.map((resource) => ({ ...resource, id: uid('rs') })),
      })),
    }
  })
  return {
    ...estimate,
    id: uid('est'),
    number: `${estimate.number}-COPY`,
    name: `${estimate.name} (Copy)`,
    status: 'Bidding',
    convertedJobId: undefined,
    bidItems,
  }
}

function resourceFromRateBook(state: AppState, kind: ResourceKind, rateBookId?: string): Resource {
  if (rateBookId) {
    const labor = state.rateBook.laborClasses.find((row) => row.id === rateBookId)
    if (labor) {
      return {
        id: uid('rs'),
        code: labor.code,
        description: labor.name,
        kind: 'Labor',
        qty: 1,
        unit: 'HR',
        unitCost: labor.baseRate,
        burdenPct: labor.burdenPct,
        ownershipRate: 0,
        operatingRate: 0,
        crewTied: true,
        rateBookId,
      }
    }
    const equip = state.rateBook.equipmentClasses.find((row) => row.id === rateBookId)
    if (equip) {
      return {
        id: uid('rs'),
        code: equip.code,
        description: equip.name,
        kind: 'Equipment',
        qty: 1,
        unit: 'HR',
        unitCost: equip.ownershipRate + equip.operatingRate,
        burdenPct: 0,
        ownershipRate: equip.ownershipRate,
        operatingRate: equip.operatingRate,
        crewTied: true,
        rateBookId,
      }
    }
    const material = state.rateBook.materials.find((row) => row.id === rateBookId)
    if (material) {
      return {
        id: uid('rs'),
        code: material.code,
        description: material.description,
        kind: material.kind,
        qty: 1,
        unit: material.unit,
        unitCost: material.unitCost,
        burdenPct: 0,
        ownershipRate: 0,
        operatingRate: 0,
        crewTied: false,
        rateBookId,
      }
    }
    const sub = state.rateBook.subcontractors.find((row) => row.id === rateBookId)
    if (sub) {
      return {
        id: uid('rs'),
        code: sub.code,
        description: sub.name,
        kind: 'Subcontract',
        qty: 1,
        unit: sub.unit,
        unitCost: sub.unitCost,
        burdenPct: 0,
        ownershipRate: 0,
        operatingRate: 0,
        crewTied: false,
        rateBookId,
      }
    }
  }
  return {
    id: uid('rs'),
    code: kind === 'Labor' ? 'L-NEW' : kind === 'Equipment' ? 'E-NEW' : 'M-NEW',
    description: `New ${kind}`,
    kind,
    qty: 1,
    unit: kind === 'Labor' || kind === 'Equipment' ? 'HR' : 'EA',
    unitCost: kind === 'Labor' ? 28 : 50,
    burdenPct: kind === 'Labor' ? 35 : 0,
    ownershipRate: kind === 'Equipment' ? 40 : 0,
    operatingRate: kind === 'Equipment' ? 30 : 0,
    crewTied: kind === 'Labor' || kind === 'Equipment',
  }
}

function nextSelection(state: AppState): Pick<AppState, 'activeEstimateId' | 'activeJobId' | 'selectedBidItemId' | 'selectedActivityId'> {
  const estimate = state.estimates.find((row) => row.id === state.activeEstimateId) ?? state.estimates[0]
  const job = state.jobs.find((row) => row.id === state.activeJobId) ?? state.jobs[0]
  return {
    activeEstimateId: estimate?.id ?? '',
    activeJobId: job?.id ?? '',
    selectedBidItemId: estimate?.bidItems[0]?.id ?? '',
    selectedActivityId: estimate?.bidItems[0]?.activities[0]?.id ?? '',
  }
}

function reducer(state: AppState, action: StoreAction, tenantId: string): AppState {
  const ops = opsReducer(state, action)
  if (ops) return ops
  switch (action.type) {
    case 'reset':
      return keepEvidence(state, { ...seedTenant(tenantId), previewRole: state.previewRole })
    case 'blank':
      return keepEvidence(state, { ...createBlankState(), previewRole: state.previewRole })
    case 'hydrate':
      return keepEvidence(state, action.state)
    case 'updateCompany':
      return { ...state, company: { ...state.company, ...action.patch } }
    case 'selectEstimate': {
      const estimate = state.estimates.find((row) => row.id === action.id)
      const first = estimate?.bidItems[0]
      return {
        ...state,
        activeEstimateId: action.id,
        selectedBidItemId: first?.id ?? '',
        selectedActivityId: first?.activities[0]?.id ?? '',
      }
    }
    case 'selectJob':
      return { ...state, activeJobId: action.id }
    case 'selectBidItem': {
      const estimate = state.estimates.find((row) => row.id === state.activeEstimateId)
      const item = estimate?.bidItems.find((row) => row.id === action.bidItemId)
      return {
        ...state,
        selectedBidItemId: action.bidItemId,
        selectedActivityId: action.activityId ?? item?.activities[0]?.id ?? '',
      }
    }
    case 'createEstimate':
      return {
        ...state,
        estimates: [...state.estimates, action.estimate],
        activeEstimateId: action.estimate.id,
        selectedBidItemId: action.estimate.bidItems[0]?.id ?? '',
        selectedActivityId: action.estimate.bidItems[0]?.activities[0]?.id ?? '',
      }
    case 'updateEstimate':
      return mapEstimate(state, action.id, (estimate) => ({ ...estimate, ...action.patch }))
    case 'duplicateEstimate': {
      const source = state.estimates.find((row) => row.id === action.id)
      if (!source) return state
      const copy = cloneEstimate(source)
      return {
        ...state,
        estimates: [...state.estimates, copy],
        activeEstimateId: copy.id,
        selectedBidItemId: copy.bidItems[0]?.id ?? '',
        selectedActivityId: copy.bidItems[0]?.activities[0]?.id ?? '',
      }
    }
    case 'deleteEstimate': {
      const next = { ...state, estimates: state.estimates.filter((row) => row.id !== action.id) }
      return { ...next, ...nextSelection(next) }
    }
    case 'updateBidItem':
      return mapEstimate(state, action.estimateId, (estimate) => ({
        ...estimate,
        bidItems: estimate.bidItems.map((item) => (item.id === action.bidItemId ? { ...item, ...action.patch } : item)),
      }))
    case 'addBidItem': {
      const nextNumber = String((state.estimates.find((row) => row.id === action.estimateId)?.bidItems.length ?? 0) * 100 + 100)
      const bidItemId = uid('bi')
      const activityId = uid('ac')
      const next = mapEstimate(state, action.estimateId, (estimate) => ({
        ...estimate,
        bidItems: [
          ...estimate.bidItems,
          {
            id: bidItemId,
            number: nextNumber,
            description: 'New Bid Item',
            quantity: 1,
            unit: 'LS',
            unbalancedUnitPrice: null,
            activities: [
              {
                id: activityId,
                code: 'A',
                description: 'New Bid Item',
                quantity: 1,
                unit: 'LS',
                calendarHrs: 10,
                shiftHrs: 10,
                prodMode: 'UH',
                prodRate: 1,
                crewCode: 'EXC-01',
                crewHours: 1,
                crewSize: 4,
                productivity: 1,
                crewComplement: 'Foreman, operator, laborer',
                resources: [],
              },
            ],
          },
        ],
      }))
      return { ...next, selectedBidItemId: bidItemId, selectedActivityId: activityId }
    }
    case 'deleteBidItem': {
      const next = mapEstimate(state, action.estimateId, (estimate) => ({
        ...estimate,
        bidItems: estimate.bidItems.filter((item) => item.id !== action.bidItemId),
      }))
      return { ...next, ...nextSelection(next), activeEstimateId: action.estimateId }
    }
    case 'addActivity': {
      const activityId = uid('ac')
      const next = mapEstimate(state, action.estimateId, (estimate) => ({
        ...estimate,
        bidItems: estimate.bidItems.map((item) =>
          item.id !== action.bidItemId
            ? item
            : {
                ...item,
                activities: [
                  ...item.activities,
                  {
                    id: activityId,
                    code: String.fromCharCode(65 + item.activities.length),
                    description: 'New activity',
                    quantity: item.quantity,
                    unit: item.unit,
                    calendarHrs: 10,
                    shiftHrs: 10,
                    prodMode: 'UH',
                    prodRate: 1,
                    crewCode: 'EXC-01',
                    crewHours: item.quantity,
                    crewSize: 4,
                    productivity: 1,
                    crewComplement: '',
                    resources: [],
                  },
                ],
              },
        ),
      }))
      return { ...next, selectedBidItemId: action.bidItemId, selectedActivityId: activityId }
    }
    case 'updateActivity':
      return mapEstimate(state, action.estimateId, (estimate) =>
        mapActivity(estimate, action.bidItemId, action.activityId, (activity) => {
          const next = { ...activity, ...action.patch }
          if (action.patch.quantity != null && action.patch.quantity !== activity.quantity) {
            const crewHours = crewHoursFromProd(next.quantity, next.prodMode, next.prodRate, next.shiftHrs)
            return { ...next, crewHours, resources: scaleCrewResources(activity, crewHours) }
          }
          return next
        }),
      )
    case 'deleteActivity':
      return mapEstimate(state, action.estimateId, (estimate) =>
        ({
          ...estimate,
          bidItems: estimate.bidItems.map((item) =>
            item.id !== action.bidItemId ? item : { ...item, activities: item.activities.filter((row) => row.id !== action.activityId) },
          ),
        }),
      )
    case 'setProdRate':
      return mapEstimate(state, action.estimateId, (estimate) =>
        mapActivity(estimate, action.bidItemId, action.activityId, (activity) => {
          const prodMode = action.prodMode ?? activity.prodMode
          const crewHours = crewHoursFromProd(activity.quantity, prodMode, action.prodRate, activity.shiftHrs)
          return {
            ...activity,
            prodMode,
            prodRate: action.prodRate,
            productivity: action.prodRate,
            crewHours,
            resources: scaleCrewResources(activity, crewHours),
          }
        }),
      )
    case 'setCrewHours':
      return mapEstimate(state, action.estimateId, (estimate) =>
        mapActivity(estimate, action.bidItemId, action.activityId, (activity) => {
          const prodRate = prodRateFromHours(activity.quantity, activity.prodMode, action.crewHours, activity.shiftHrs)
          return {
            ...activity,
            crewHours: action.crewHours,
            prodRate,
            productivity: prodRate,
            resources: scaleCrewResources(activity, action.crewHours),
          }
        }),
      )
    case 'updateResource':
      return mapEstimate(state, action.estimateId, (estimate) =>
        mapActivity(estimate, action.bidItemId, action.activityId, (activity) => ({
          ...activity,
          resources: activity.resources.map((resource) => (resource.id === action.resourceId ? { ...resource, ...action.patch } : resource)),
        })),
      )
    case 'addResource':
      return mapEstimate(state, action.estimateId, (estimate) =>
        mapActivity(estimate, action.bidItemId, action.activityId, (activity) => ({
          ...activity,
          resources: [...activity.resources, resourceFromRateBook(state, action.kind, action.rateBookId)],
        })),
      )
    case 'removeResource':
      return mapEstimate(state, action.estimateId, (estimate) =>
        mapActivity(estimate, action.bidItemId, action.activityId, (activity) => ({
          ...activity,
          resources: activity.resources.filter((resource) => resource.id !== action.resourceId),
        })),
      )
    case 'convertWonBid': {
      const estimate = state.estimates.find((row) => row.id === action.estimateId)
      if (!estimate) return state
      const existing = state.jobs.find((job) => job.sourceEstimateId === estimate.id)
      const totals = estimateTotals(estimate)
      const job: Job = {
        id: existing?.id ?? uid('job'),
        number: existing?.number ?? `JOB-${estimate.number.replace('EST-', '')}`,
        name: estimate.name,
        owner: estimate.owner,
        location: estimate.location,
        contractValue: totals.bidTotal,
        startDate: existing?.startDate ?? todayIso(),
        status: 'Active',
        sourceEstimateId: estimate.id,
        costCodes: estimate.bidItems.map((item) => costCodeFromBidItem(item, estimate)),
      }
      return {
        ...state,
        estimates: state.estimates.map((row) =>
          row.id === estimate.id ? { ...row, status: 'Won', convertedJobId: job.id } : row,
        ),
        jobs: existing ? state.jobs.map((row) => (row.id === existing.id ? job : row)) : [...state.jobs, job],
        activeJobId: job.id,
      }
    }
    case 'createJob':
      return { ...state, jobs: [...state.jobs, action.job], activeJobId: action.job.id }
    case 'updateJob':
      return { ...state, jobs: state.jobs.map((job) => (job.id === action.id ? { ...job, ...action.patch } : job)) }
    case 'deleteJob': {
      const next = {
        ...state,
        jobs: state.jobs.filter((job) => job.id !== action.id),
        timecards: state.timecards.filter((card) => card.jobId !== action.id),
        fieldNotes: state.fieldNotes.filter((note) => note.jobId !== action.id),
        tmTickets: state.tmTickets.filter((ticket) => ticket.jobId !== action.id),
        changeOrders: state.changeOrders.filter((order) => order.jobId !== action.id),
        dispatch: state.dispatch.filter((row) => row.jobId !== action.id),
      }
      return { ...next, ...nextSelection(next) }
    }
    case 'addCostCode':
      return {
        ...state,
        jobs: state.jobs.map((job) => (job.id === action.jobId ? { ...job, costCodes: [...job.costCodes, action.costCode] } : job)),
      }
    case 'updateCostCode':
      return {
        ...state,
        jobs: state.jobs.map((job) =>
          job.id !== action.jobId
            ? job
            : { ...job, costCodes: job.costCodes.map((code) => (code.id === action.costCodeId ? { ...code, ...action.patch } : code)) },
        ),
      }
    case 'deleteCostCode':
      return {
        ...state,
        jobs: state.jobs.map((job) =>
          job.id !== action.jobId ? job : { ...job, costCodes: job.costCodes.filter((code) => code.id !== action.costCodeId) },
        ),
      }
    case 'saveTimecard': {
      const exists = state.timecards.some((card) => card.id === action.card.id)
      return {
        ...state,
        timecards: exists ? state.timecards.map((card) => (card.id === action.card.id ? action.card : card)) : [...state.timecards, action.card],
      }
    }
    case 'deleteTimecard':
      return { ...state, timecards: state.timecards.filter((card) => card.id !== action.id) }
    case 'saveFieldNote': {
      const exists = state.fieldNotes.some((note) => note.id === action.note.id)
      return {
        ...state,
        fieldNotes: exists ? state.fieldNotes.map((note) => (note.id === action.note.id ? action.note : note)) : [action.note, ...state.fieldNotes],
      }
    }
    case 'deleteFieldNote':
      return { ...state, fieldNotes: state.fieldNotes.filter((note) => note.id !== action.id) }
    case 'saveTmTicket': {
      const exists = state.tmTickets.some((ticket) => ticket.id === action.ticket.id)
      return {
        ...state,
        tmTickets: exists
          ? state.tmTickets.map((ticket) => (ticket.id === action.ticket.id ? action.ticket : ticket))
          : [action.ticket, ...state.tmTickets],
      }
    }
    case 'deleteTmTicket':
      return { ...state, tmTickets: state.tmTickets.filter((ticket) => ticket.id !== action.id) }
    case 'addChangeOrder':
      return { ...state, changeOrders: [...state.changeOrders, action.order] }
    case 'updateChangeOrder':
      return {
        ...state,
        changeOrders: state.changeOrders.map((order) => (order.id === action.id ? { ...order, ...action.patch } : order)),
      }
    case 'deleteChangeOrder':
      return { ...state, changeOrders: state.changeOrders.filter((order) => order.id !== action.id) }
    case 'setChangeStatus':
      return {
        ...state,
        changeOrders: state.changeOrders.map((order) => (order.id === action.id ? { ...order, status: action.status } : order)),
      }
    case 'saveDispatch': {
      const exists = state.dispatch.some((row) => row.id === action.assignment.id)
      return {
        ...state,
        dispatch: exists
          ? state.dispatch.map((row) => (row.id === action.assignment.id ? action.assignment : row))
          : [...state.dispatch, action.assignment],
      }
    }
    case 'deleteDispatch':
      return { ...state, dispatch: state.dispatch.filter((row) => row.id !== action.id) }
    case 'moveDispatch':
      return {
        ...state,
        dispatch: state.dispatch.map((row) =>
          row.id === action.id ? { ...row, jobId: action.jobId, date: action.date, day: weekdayLabel(action.date) } : row,
        ),
      }
    case 'copyDispatchDay': {
      const copies = state.dispatch
        .filter((row) => row.date === action.fromDate)
        .map((row) => ({
          ...row,
          id: uid('dp'),
          date: action.toDate,
          day: weekdayLabel(action.toDate),
        }))
      const remaining = state.dispatch.filter((row) => row.date !== action.toDate)
      return { ...state, dispatch: [...remaining, ...copies] }
    }
    case 'saveEquipment': {
      const exists = state.equipment.some((row) => row.id === action.unit.id)
      return {
        ...state,
        equipment: exists ? state.equipment.map((row) => (row.id === action.unit.id ? action.unit : row)) : [...state.equipment, action.unit],
      }
    }
    case 'updateEquipment':
      return {
        ...state,
        equipment: state.equipment.map((row) => {
          if (row.id !== action.id) return row
          const next = { ...row, ...action.patch }
          if (next.status !== 'Retired' && next.status !== 'Down' && pmDue(next)) next.status = 'PM Due'
          if (next.status === 'PM Due' && !pmDue(next)) next.status = 'Active'
          return next
        }),
      }
    case 'retireEquipment':
      return {
        ...state,
        equipment: state.equipment.map((row) => (row.id === action.id ? { ...row, status: 'Retired', assignedJobId: null } : row)),
      }
    case 'deleteEquipment':
      return { ...state, equipment: state.equipment.filter((row) => row.id !== action.id) }
    case 'addMeterReading': {
      const unit = state.equipment.find((row) => row.id === action.reading.equipmentId)
      return {
        ...state,
        meterReadings: [action.reading, ...state.meterReadings],
        equipment: state.equipment.map((row) =>
          row.id === action.reading.equipmentId
            ? {
                ...row,
                hourMeter: Math.max(row.hourMeter, action.reading.hours),
                mileMeter: Math.max(row.mileMeter, action.reading.miles),
                status: row.status === 'Retired' || row.status === 'Down' ? row.status : pmDue({ ...row, hourMeter: Math.max(row.hourMeter, action.reading.hours) }) ? 'PM Due' : 'Active',
              }
            : row,
        ),
        ...(unit ? {} : {}),
      }
    }
    case 'addFuelEntry':
      return { ...state, fuelEntries: [action.entry, ...state.fuelEntries] }
    case 'saveWorkOrder': {
      const exists = state.workOrders.some((row) => row.id === action.order.id)
      const workOrders = exists
        ? state.workOrders.map((row) => (row.id === action.order.id ? action.order : row))
        : [action.order, ...state.workOrders]
      const criticalOpen = action.order.priority === 'Critical' && action.order.status !== 'Closed'
      return {
        ...state,
        workOrders,
        equipment: state.equipment.map((unit) =>
          unit.id === action.order.equipmentId && criticalOpen ? { ...unit, status: 'Down' } : unit,
        ),
      }
    }
    case 'setWorkOrderStatus': {
      const order = state.workOrders.find((row) => row.id === action.id)
      if (!order) return state
      const workOrders = state.workOrders.map((row) => (row.id === action.id ? { ...row, status: action.status } : row))
      return {
        ...state,
        workOrders,
        equipment: state.equipment.map((unit) => {
          if (unit.id !== order.equipmentId) return unit
          if (action.status === 'Closed' && order.isPm) {
            return { ...unit, lastPmHours: unit.hourMeter, status: unit.status === 'Retired' ? 'Retired' : 'Active', preTrip: 'Pass' }
          }
          if (action.status === 'Closed') {
            const stillDown = workOrders.some(
              (row) => row.equipmentId === unit.id && row.status !== 'Closed' && (row.priority === 'Critical' || row.priority === 'High'),
            )
            return { ...unit, status: stillDown ? 'Down' : pmDue(unit) ? 'PM Due' : 'Active' }
          }
          if (order.priority === 'Critical' || order.priority === 'High') {
            return { ...unit, status: 'Down' }
          }
          return unit
        }),
      }
    }
    case 'deleteWorkOrder':
      return { ...state, workOrders: state.workOrders.filter((row) => row.id !== action.id) }
    case 'saveSafety': {
      const exists = state.safety.some((row) => row.id === action.record.id)
      return {
        ...state,
        safety: exists ? state.safety.map((row) => (row.id === action.record.id ? action.record : row)) : [action.record, ...state.safety],
        incidentFreeSince:
          (action.record.kind === 'Incident' || action.record.kind === 'Near Miss') && action.record.kind === 'Incident'
            ? action.record.date
            : state.incidentFreeSince,
      }
    }
    case 'deleteSafety':
      return { ...state, safety: state.safety.filter((row) => row.id !== action.id) }
    case 'closeSafety':
      return { ...state, safety: state.safety.map((row) => (row.id === action.id ? { ...row, status: 'Closed' } : row)) }
    case 'inspectionToWorkOrder': {
      const record = state.safety.find((row) => row.id === action.safetyId)
      if (!record?.equipmentId) return state
      const failed = (record.inspectionItems ?? []).filter((item) => !item.pass)
      const orderId = uid('wo')
      const order = {
        id: orderId,
        equipmentId: record.equipmentId,
        number: `WO-${4400 + state.workOrders.length + 1}`,
        description: `Failed pre-trip: ${failed.map((item) => item.label).join(', ') || record.topic}`,
        priority: 'High' as const,
        status: 'Open' as const,
        opened: todayIso(),
        hours: 0,
        partsCost: 0,
        laborCost: 0,
        isPm: false,
      }
      return {
        ...state,
        workOrders: [order, ...state.workOrders],
        safety: state.safety.map((row) => (row.id === record.id ? { ...row, workOrderId: orderId } : row)),
        equipment: state.equipment.map((unit) =>
          unit.id === record.equipmentId ? { ...unit, status: 'Down', preTrip: 'Fail' } : unit,
        ),
      }
    }
    case 'saveLaborClass': {
      const exists = state.rateBook.laborClasses.some((row) => row.id === action.row.id)
      return {
        ...state,
        rateBook: {
          ...state.rateBook,
          laborClasses: exists
            ? state.rateBook.laborClasses.map((row) => (row.id === action.row.id ? action.row : row))
            : [...state.rateBook.laborClasses, action.row],
        },
      }
    }
    case 'deleteLaborClass':
      return { ...state, rateBook: { ...state.rateBook, laborClasses: state.rateBook.laborClasses.filter((row) => row.id !== action.id) } }
    case 'saveEmployee': {
      const exists = state.rateBook.employees.some((row) => row.id === action.row.id)
      return {
        ...state,
        rateBook: {
          ...state.rateBook,
          employees: exists
            ? state.rateBook.employees.map((row) => (row.id === action.row.id ? action.row : row))
            : [...state.rateBook.employees, action.row],
        },
      }
    }
    case 'deleteEmployee':
      return { ...state, rateBook: { ...state.rateBook, employees: state.rateBook.employees.filter((row) => row.id !== action.id) } }
    case 'saveEquipmentClass': {
      const exists = state.rateBook.equipmentClasses.some((row) => row.id === action.row.id)
      return {
        ...state,
        rateBook: {
          ...state.rateBook,
          equipmentClasses: exists
            ? state.rateBook.equipmentClasses.map((row) => (row.id === action.row.id ? action.row : row))
            : [...state.rateBook.equipmentClasses, action.row],
        },
      }
    }
    case 'deleteEquipmentClass':
      return {
        ...state,
        rateBook: { ...state.rateBook, equipmentClasses: state.rateBook.equipmentClasses.filter((row) => row.id !== action.id) },
      }
    case 'saveMaterial': {
      const exists = state.rateBook.materials.some((row) => row.id === action.row.id)
      return {
        ...state,
        rateBook: {
          ...state.rateBook,
          materials: exists ? state.rateBook.materials.map((row) => (row.id === action.row.id ? action.row : row)) : [...state.rateBook.materials, action.row],
        },
      }
    }
    case 'deleteMaterial':
      return { ...state, rateBook: { ...state.rateBook, materials: state.rateBook.materials.filter((row) => row.id !== action.id) } }
    case 'saveSubcontractor': {
      const exists = state.rateBook.subcontractors.some((row) => row.id === action.row.id)
      return {
        ...state,
        rateBook: {
          ...state.rateBook,
          subcontractors: exists
            ? state.rateBook.subcontractors.map((row) => (row.id === action.row.id ? action.row : row))
            : [...state.rateBook.subcontractors, action.row],
        },
      }
    }
    case 'deleteSubcontractor':
      return {
        ...state,
        rateBook: { ...state.rateBook, subcontractors: state.rateBook.subcontractors.filter((row) => row.id !== action.id) },
      }
    case 'saveUser': {
      const exists = state.users.some((row) => row.id === action.row.id)
      return {
        ...state,
        users: exists ? state.users.map((row) => (row.id === action.row.id ? action.row : row)) : [...state.users, action.row],
      }
    }
    case 'deleteUser':
      return { ...state, users: state.users.filter((row) => row.id !== action.id) }
    case 'setPreviewRole':
      return { ...state, previewRole: action.role }
    case 'setModuleEnabled':
      return { ...state, enabledModules: { ...state.enabledModules, [action.moduleId]: action.enabled } }
    case 'updateAi':
      return { ...state, ai: { ...state.ai, ...action.patch } }
    default:
      return state
  }
}

interface Envelope {
  action: StoreAction
  at: string
  tenantId: string
}

/** Every write goes through here, so nothing can change a record without leaving an audit entry. */
function auditedReducer(state: AppState, { action, at, tenantId }: Envelope): AppState {
  const next = reducer(state, action, tenantId)
  if (next === state) return state
  const summary = describeAction(action, state)
  if (!summary || shouldCoalesce(next.audit, action.type, summary, at)) return next
  const actor = state.previewRole === 'Day Worker' ? state.rateBook.employees.find((row) => row.id === state.actingEmployeeId)?.name : state.users.find((row) => row.role === state.previewRole && row.active)?.name
  return { ...next, audit: appendAudit(next.audit, { at, actor: actor ?? state.previewRole, role: state.previewRole, type: action.type, summary }) }
}

/** Unit code that must not be dispatched, when an action would send a tagged-out machine to work. */
function lockedUnit(state: AppState, action: StoreAction): string | null {
  const ids =
    action.type === 'saveDispatch' && action.assignment.kind === 'equipment'
      ? [action.assignment.resourceId]
      : action.type === 'patchTask' && action.patch.equipmentIds
        ? action.patch.equipmentIds.filter((id) => !state.tasks.find((row) => row.id === action.id)?.equipmentIds.includes(id))
        : action.type === 'saveTask' && !state.tasks.some((row) => row.id === action.task.id)
          ? action.task.equipmentIds
          : []
  return state.equipment.find((row) => ids.includes(row.id) && (row.status === 'Down' || row.status === 'Retired'))?.code ?? null
}

/** Drops a person's location from a write unless they are on the clock and policy allows it, whatever the caller sent. */
function scrubLocation(state: AppState, action: StoreAction): StoreAction {
  const held = action.type === 'raiseFlag' ? action.flag.geo : action.type === 'addAttachment' ? action.attachment.geo : action.type === 'appendVoice' ? action.record.geo : null
  if (!held || geoRule(state, reporterOf(state).id).ok) return action
  if (action.type === 'raiseFlag') return { ...action, flag: { ...action.flag, geo: null } }
  if (action.type === 'addAttachment') return { ...action, attachment: { ...action.attachment, geo: null } }
  if (action.type === 'appendVoice') return { ...action, record: { ...action.record, geo: null } }
  return action
}

/** How a hosted workspace replaces browser storage. The demo passes nothing. */
export interface RemoteStore {
  initial: AppState
  onState: (state: AppState) => void
  onAction: (action: StoreAction) => void
  attach: (send: (action: StoreAction) => void) => () => void
}

/** Whole-workspace writes and role changes belong to the server when there is one. */
const LOCAL_ONLY = new Set<StoreAction['type']>(['setPreviewRole', 'reset', 'blank', 'hydrate'])

export function AppStoreProvider({ tenantId, remote, children }: { tenantId: string; remote?: RemoteStore; children: ReactNode }) {
  const { tenant, updateMeta } = usePlatform()
  const [state, send] = useReducer(auditedReducer, tenantId, (id) => remote?.initial ?? loadTenant(id))
  const [saveFailed, setSaveFailed] = useState(false)
  const stateRef = useRef(state)

  useEffect(() => {
    stateRef.current = state
    if (remote) {
      remote.onState(state)
      return
    }
    const ok = saveTenant(tenantId, state)
    setSaveFailed((prev) => (prev === !ok ? prev : !ok))
  }, [state, tenantId, remote])

  const { name, city, accent, initials } = state.company
  useEffect(() => {
    if (tenant.id === tenantId && (tenant.name !== name || tenant.city !== city || tenant.accent !== accent || tenant.initials !== initials)) {
      updateMeta(tenantId, { name, city, accent, initials })
    }
  }, [tenant, tenantId, name, city, accent, initials, updateMeta])

  const dispatch = useCallback(
    (action: StoreAction): boolean => {
      const current = stateRef.current
      if (remote && LOCAL_ONLY.has(action.type)) {
        if (action.type !== 'setPreviewRole') toast('Backups and resets run on the server for a hosted workspace.', 'warn')
        return false
      }
      const caps = ACTION_CAPS[action.type]
      if (caps && !caps.some((cap) => roleCan(current, current.previewRole, cap))) {
        toast(`The ${current.previewRole} role cannot make that change.`, 'bad')
        return false
      }
      const locked = lockedUnit(current, action)
      if (locked) {
        toast(`${locked} is tagged out. Close its work order before dispatching it.`, 'bad')
        return false
      }
      const clean = scrubLocation(current, action)
      send({ action: clean, at: new Date().toISOString(), tenantId })
      remote?.onAction(clean)
      return true
    },
    [tenantId, remote],
  )

  useEffect(() => remote?.attach((action) => send({ action, at: new Date().toISOString(), tenantId })), [remote, tenantId])

  const value = useMemo<StoreValue>(() => {
    const estimate = state.estimates.find((row) => row.id === state.activeEstimateId) ?? state.estimates[0]
    const job = state.jobs.find((row) => row.id === state.activeJobId) ?? state.jobs[0]
    return { state, dispatch, can: (cap: Capability) => roleCan(state, state.previewRole, cap), estimate, job, saveFailed }
  }, [state, dispatch, saveFailed])

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}
