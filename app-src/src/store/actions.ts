import type {
  Activity,
  AppState,
  BidItem,
  ChangeOrder,
  DispatchAssignment,
  Equipment,
  Estimate,
  PcoStatus,
  ProdMode,
  Resource,
  ResourceKind,
  SafetyLog,
  TimeCard,
  WorkOrder,
} from '../types'

export type StoreAction =
  | { type: 'reset' }
  | { type: 'hydrate'; state: AppState }
  | { type: 'selectEstimate'; id: string }
  | { type: 'selectJob'; id: string }
  | { type: 'selectBidItem'; bidItemId: string; activityId?: string }
  | { type: 'updateEstimate'; id: string; patch: Partial<Estimate> }
  | { type: 'updateBidItem'; estimateId: string; bidItemId: string; patch: Partial<BidItem> }
  | { type: 'addBidItem'; estimateId: string }
  | { type: 'updateActivity'; estimateId: string; bidItemId: string; activityId: string; patch: Partial<Activity> }
  | { type: 'setProdRate'; estimateId: string; bidItemId: string; activityId: string; prodRate: number; prodMode?: ProdMode }
  | { type: 'setCrewHours'; estimateId: string; bidItemId: string; activityId: string; crewHours: number }
  | { type: 'updateResource'; estimateId: string; bidItemId: string; activityId: string; resourceId: string; patch: Partial<Resource> }
  | { type: 'addResource'; estimateId: string; bidItemId: string; activityId: string; kind: ResourceKind }
  | { type: 'removeResource'; estimateId: string; bidItemId: string; activityId: string; resourceId: string }
  | { type: 'pushEstimate'; estimateId: string }
  | { type: 'submitTimecard'; card: TimeCard }
  | { type: 'addChangeOrder'; order: ChangeOrder }
  | { type: 'setChangeStatus'; id: string; status: PcoStatus }
  | { type: 'moveDispatch'; id: string; jobId: string; day: string }
  | { type: 'addDispatch'; assignment: DispatchAssignment }
  | { type: 'updateEquipment'; id: string; patch: Partial<Equipment> }
  | { type: 'addWorkOrder'; order: WorkOrder }
  | { type: 'setWorkOrderStatus'; id: string; status: WorkOrder['status'] }
  | { type: 'addSafety'; log: SafetyLog }
