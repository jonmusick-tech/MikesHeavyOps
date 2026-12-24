// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type {
  Activity,
  AiSettings,
  AppState,
  BidItem,
  ChangeOrder,
  CompanySettings,
  CostCode,
  DispatchAssignment,
  Employee,
  Equipment,
  EquipmentClassRate,
  Estimate,
  FieldNote,
  FuelEntry,
  Job,
  LaborClass,
  MaterialRate,
  MeterReading,
  PcoStatus,
  ProdMode,
  Resource,
  ResourceKind,
  SafetyRecord,
  SubcontractorRate,
  TimeCard,
  TmTicket,
  UserAccount,
  UserRole,
  WorkOrder,
} from '../types'
import type {
  Attachment,
  Briefing,
  Capability,
  CrewNotice,
  CrewTask,
  EconomicsInputs,
  FlagResolution,
  FlagStatus,
  HarnessConfig,
  GeoStamp,
  HaulTicket,
  Lang,
  LocationPolicy,
  OptimizerInputs,
  QualityFlag,
  ReadinessGate,
  RemoteRow,
  SavingsEntry,
  Shift,
  SpendCaps,
  TaskStatus,
  UsageEvent,
  VoiceDecision,
  VoiceRecord,
} from '../typesOps'

export type StoreAction =
  | { type: 'reset' }
  | { type: 'blank' }
  | { type: 'hydrate'; state: AppState; source?: string }
  | { type: 'updateCompany'; patch: Partial<CompanySettings> }
  | { type: 'selectEstimate'; id: string }
  | { type: 'selectJob'; id: string }
  | { type: 'selectBidItem'; bidItemId: string; activityId?: string }
  | { type: 'createEstimate'; estimate: Estimate }
  | { type: 'updateEstimate'; id: string; patch: Partial<Estimate> }
  | { type: 'duplicateEstimate'; id: string }
  | { type: 'deleteEstimate'; id: string }
  | { type: 'updateBidItem'; estimateId: string; bidItemId: string; patch: Partial<BidItem> }
  | { type: 'addBidItem'; estimateId: string }
  | { type: 'deleteBidItem'; estimateId: string; bidItemId: string }
  | { type: 'addActivity'; estimateId: string; bidItemId: string }
  | { type: 'updateActivity'; estimateId: string; bidItemId: string; activityId: string; patch: Partial<Activity> }
  | { type: 'deleteActivity'; estimateId: string; bidItemId: string; activityId: string }
  | { type: 'setProdRate'; estimateId: string; bidItemId: string; activityId: string; prodRate: number; prodMode?: ProdMode }
  | { type: 'setCrewHours'; estimateId: string; bidItemId: string; activityId: string; crewHours: number }
  | { type: 'updateResource'; estimateId: string; bidItemId: string; activityId: string; resourceId: string; patch: Partial<Resource> }
  | { type: 'addResource'; estimateId: string; bidItemId: string; activityId: string; kind: ResourceKind; rateBookId?: string }
  | { type: 'removeResource'; estimateId: string; bidItemId: string; activityId: string; resourceId: string }
  | { type: 'convertWonBid'; estimateId: string }
  | { type: 'createJob'; job: Job }
  | { type: 'updateJob'; id: string; patch: Partial<Job> }
  | { type: 'deleteJob'; id: string }
  | { type: 'addCostCode'; jobId: string; costCode: CostCode }
  | { type: 'updateCostCode'; jobId: string; costCodeId: string; patch: Partial<CostCode> }
  | { type: 'deleteCostCode'; jobId: string; costCodeId: string }
  | { type: 'saveTimecard'; card: TimeCard }
  | { type: 'deleteTimecard'; id: string }
  | { type: 'saveFieldNote'; note: FieldNote }
  | { type: 'deleteFieldNote'; id: string }
  | { type: 'saveTmTicket'; ticket: TmTicket }
  | { type: 'deleteTmTicket'; id: string }
  | { type: 'addChangeOrder'; order: ChangeOrder }
  | { type: 'updateChangeOrder'; id: string; patch: Partial<ChangeOrder> }
  | { type: 'deleteChangeOrder'; id: string }
  | { type: 'setChangeStatus'; id: string; status: PcoStatus }
  | { type: 'saveDispatch'; assignment: DispatchAssignment }
  | { type: 'deleteDispatch'; id: string }
  | { type: 'moveDispatch'; id: string; jobId: string; date: string }
  | { type: 'copyDispatchDay'; fromDate: string; toDate: string }
  | { type: 'saveEquipment'; unit: Equipment }
  | { type: 'updateEquipment'; id: string; patch: Partial<Equipment> }
  | { type: 'retireEquipment'; id: string }
  | { type: 'deleteEquipment'; id: string }
  | { type: 'addMeterReading'; reading: MeterReading }
  | { type: 'addFuelEntry'; entry: FuelEntry }
  | { type: 'saveWorkOrder'; order: WorkOrder }
  | { type: 'setWorkOrderStatus'; id: string; status: WorkOrder['status'] }
  | { type: 'deleteWorkOrder'; id: string }
  | { type: 'saveSafety'; record: SafetyRecord }
  | { type: 'deleteSafety'; id: string }
  | { type: 'closeSafety'; id: string }
  | { type: 'inspectionToWorkOrder'; safetyId: string }
  | { type: 'saveLaborClass'; row: LaborClass }
  | { type: 'deleteLaborClass'; id: string }
  | { type: 'saveEmployee'; row: Employee }
  | { type: 'deleteEmployee'; id: string }
  | { type: 'saveEquipmentClass'; row: EquipmentClassRate }
  | { type: 'deleteEquipmentClass'; id: string }
  | { type: 'saveMaterial'; row: MaterialRate }
  | { type: 'deleteMaterial'; id: string }
  | { type: 'saveSubcontractor'; row: SubcontractorRate }
  | { type: 'deleteSubcontractor'; id: string }
  | { type: 'saveUser'; row: UserAccount }
  | { type: 'deleteUser'; id: string }
  | { type: 'setPreviewRole'; role: UserRole }
  | { type: 'setModuleEnabled'; moduleId: string; enabled: boolean }
  | { type: 'updateAi'; patch: Partial<AiSettings> }
  | { type: 'saveTask'; task: CrewTask }
  | { type: 'patchTask'; id: string; patch: Partial<CrewTask>; reason?: string }
  | { type: 'setTaskStatus'; id: string; status: TaskStatus; at: string }
  | { type: 'deleteTask'; id: string }
  | { type: 'addGate'; gate: ReadinessGate }
  | { type: 'patchGate'; id: string; patch: Partial<ReadinessGate> }
  | { type: 'patchTicket'; id: string; patch: Partial<HaulTicket> }
  | { type: 'appendVoice'; record: VoiceRecord }
  | { type: 'resolveVoice'; recordId: string; resolution: FlagResolution }
  | { type: 'decideVoice'; recordId: string; decision: VoiceDecision }
  | { type: 'addNotices'; notices: CrewNotice[] }
  | { type: 'bankSavings'; entry: SavingsEntry }
  | { type: 'removeSavings'; id: string }
  | { type: 'setOptimizer'; patch: Partial<OptimizerInputs> }
  | { type: 'signJsa'; key: string; at: string }
  | { type: 'setActing'; employeeId: string }
  | { type: 'setWorkerLang'; lang: Lang }
  | { type: 'setRbac'; role: UserRole; capability: Capability; allowed: boolean }
  | { type: 'resetRbac' }
  | { type: 'ackSync'; seq: number }
  | { type: 'raiseFlag'; flag: QualityFlag }
  | { type: 'moveFlag'; id: string; status: FlagStatus; by: string; note: string; at: string }
  | { type: 'linkFlag'; id: string; patch: Partial<Pick<QualityFlag, 'taskRef' | 'changeOrderRef'>> }
  | { type: 'addAttachment'; attachment: Attachment }
  | { type: 'linkAttachment'; id: string; links: Attachment['links'] }
  | { type: 'saveHarness'; config: HarnessConfig; note: string; by: string; at: string }
  | { type: 'addBriefing'; briefing: Briefing }
  | { type: 'meter'; events: UsageEvent[] }
  | { type: 'setSpendCaps'; caps: SpendCaps }
  | { type: 'setEconomics'; patch: Partial<EconomicsInputs> }
  | { type: 'clockIn'; shift: Shift }
  | { type: 'clockOut'; id: string; at: string; geo: GeoStamp | null }
  | { type: 'breadcrumb'; id: string; point: GeoStamp }
  | { type: 'setLocationPolicy'; policy: LocationPolicy }
  | { type: 'setSite'; lat: number; lon: number }
  | { type: 'mergeRemote'; rows: RemoteRow[] }
