import { useEffect, useMemo, useReducer, type ReactNode } from 'react'
import { costCodeFromBidItem, crewHoursFromProd, estimateTotals, prodRateFromHours, scaleCrewResources } from '../lib/calc'
import { uid } from '../lib/format'
import { createSeedState } from '../data/seed'
import type { Activity, AppState, Estimate, Job } from '../types'
import type { StoreAction } from './actions'
import { StoreContext, type StoreValue } from './context'

const STORAGE_KEY = 'heavyops-demo-v1'

function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return createSeedState()
    const parsed = JSON.parse(raw) as AppState
    if (!parsed.estimates?.length || !parsed.jobs?.length) return createSeedState()
    return parsed
  } catch {
    return createSeedState()
  }
}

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

function reducer(state: AppState, action: StoreAction): AppState {
  switch (action.type) {
    case 'reset':
      return createSeedState()
    case 'hydrate':
      return action.state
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
    case 'updateEstimate':
      return mapEstimate(state, action.id, (estimate) => ({ ...estimate, ...action.patch }))
    case 'updateBidItem':
      return mapEstimate(state, action.estimateId, (estimate) => ({
        ...estimate,
        bidItems: estimate.bidItems.map((item) =>
          item.id === action.bidItemId ? { ...item, ...action.patch } : item,
        ),
      }))
    case 'addBidItem': {
      const nextNumber = String(
        (state.estimates.find((row) => row.id === action.estimateId)?.bidItems.length ?? 0) * 100 + 100,
      )
      const bidItemId = uid('bi')
      const activityId = uid('ac')
      const next = mapEstimate(state, action.estimateId, (estimate) => ({
        ...estimate,
        bidItems: [
          ...estimate.bidItems,
          {
            id: bidItemId,
            number: nextNumber,
            description: 'New Biditem',
            quantity: 1,
            unit: 'LS',
            unbalancedUnitPrice: null,
            activities: [
              {
                id: activityId,
                code: 'A',
                description: 'New Biditem',
                quantity: 1,
                unit: 'LS',
                calendarHrs: 10,
                shiftHrs: 10,
                prodMode: 'UH',
                prodRate: 1,
                crewCode: 'EXC-01',
                crewHours: 1,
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
          resources: activity.resources.map((resource) =>
            resource.id === action.resourceId ? { ...resource, ...action.patch } : resource,
          ),
        })),
      )
    case 'addResource':
      return mapEstimate(state, action.estimateId, (estimate) =>
        mapActivity(estimate, action.bidItemId, action.activityId, (activity) => ({
          ...activity,
          resources: [
            ...activity.resources,
            {
              id: uid('rs'),
              code: action.kind === 'Labor' ? 'L-NEW' : action.kind === 'Equipment' ? 'E-NEW' : 'M-NEW',
              description: `New ${action.kind}`,
              kind: action.kind,
              qty: 1,
              unit: action.kind === 'Labor' || action.kind === 'Equipment' ? 'HR' : 'EA',
              unitCost: action.kind === 'Labor' ? 28 : 50,
              burdenPct: action.kind === 'Labor' ? 35 : 0,
              ownershipRate: action.kind === 'Equipment' ? 40 : 0,
              operatingRate: action.kind === 'Equipment' ? 30 : 0,
              crewTied: false,
            },
          ],
        })),
      )
    case 'removeResource':
      return mapEstimate(state, action.estimateId, (estimate) =>
        mapActivity(estimate, action.bidItemId, action.activityId, (activity) => ({
          ...activity,
          resources: activity.resources.filter((resource) => resource.id !== action.resourceId),
        })),
      )
    case 'pushEstimate': {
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
        startDate: existing?.startDate ?? new Date().toISOString().slice(0, 10),
        status: 'Active',
        sourceEstimateId: estimate.id,
        costCodes: estimate.bidItems.map((item) => costCodeFromBidItem(item, estimate)),
      }
      return {
        ...state,
        estimates: state.estimates.map((row) => (row.id === estimate.id ? { ...row, status: 'Pushed' } : row)),
        jobs: existing ? state.jobs.map((row) => (row.id === existing.id ? job : row)) : [...state.jobs, job],
        activeJobId: job.id,
      }
    }
    case 'submitTimecard':
      return { ...state, timecards: [...state.timecards, action.card] }
    case 'addChangeOrder':
      return { ...state, changeOrders: [...state.changeOrders, action.order] }
    case 'setChangeStatus':
      return {
        ...state,
        changeOrders: state.changeOrders.map((order) =>
          order.id === action.id ? { ...order, status: action.status } : order,
        ),
      }
    case 'moveDispatch':
      return {
        ...state,
        dispatch: state.dispatch.map((row) =>
          row.id === action.id ? { ...row, jobId: action.jobId, day: action.day } : row,
        ),
      }
    case 'addDispatch':
      return { ...state, dispatch: [...state.dispatch, action.assignment] }
    case 'updateEquipment':
      return {
        ...state,
        equipment: state.equipment.map((row) => (row.id === action.id ? { ...row, ...action.patch } : row)),
      }
    case 'addWorkOrder':
      return { ...state, workOrders: [action.order, ...state.workOrders] }
    case 'setWorkOrderStatus':
      return {
        ...state,
        workOrders: state.workOrders.map((row) => (row.id === action.id ? { ...row, status: action.status } : row)),
      }
    case 'addSafety':
      return { ...state, safety: [action.log, ...state.safety] }
    default:
      return state
  }
}

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, loadState)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  }, [state])

  const value = useMemo<StoreValue>(() => {
    const estimate = state.estimates.find((row) => row.id === state.activeEstimateId) ?? state.estimates[0]
    const job = state.jobs.find((row) => row.id === state.activeJobId) ?? state.jobs[0]
    return { state, dispatch, estimate, job }
  }, [state])

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}
