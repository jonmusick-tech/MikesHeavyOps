import { costCodeFromBidItem, crewHoursFromProd, estimateTotals } from '../lib/calc'
import { addDays, startOfWeek, todayIso, weekdayLabel, workdayToday } from '../lib/format'
import { defaultRbac } from '../lib/rbac'
import { blankCompany, blankUsers, defaultAiSettings, defaultCompany, defaultUsers } from './defaults'
import { defaultEnabledModules } from '../modules/registry'
import { createSeedRateBook } from './rateBook'
import { emptyOps, seedVoice, sonoranOps, sonoranPeople } from './seedOps'
import type {
  Activity,
  AppState,
  BidItem,
  ChangeOrder,
  DispatchAssignment,
  Equipment,
  Estimate,
  FieldNote,
  Job,
  ProdMode,
  Resource,
  ResourceKind,
  SafetyRecord,
  TimeCard,
  TimeCardLine,
  TmTicket,
  WorkOrder,
} from '../types'
import { SCHEMA_VERSION } from '../types'
import type { JobSite } from '../typesOps'

export function res(
  id: string,
  code: string,
  description: string,
  kind: ResourceKind,
  qty: number,
  unit: string,
  unitCost: number,
  extra: Partial<Resource> = {},
): Resource {
  return {
    id,
    code,
    description,
    kind,
    qty,
    unit,
    unitCost,
    burdenPct: extra.burdenPct ?? 0,
    ownershipRate: extra.ownershipRate ?? 0,
    operatingRate: extra.operatingRate ?? 0,
    crewTied: extra.crewTied ?? (kind === 'Labor' || kind === 'Equipment'),
  }
}

export function labor(id: string, code: string, description: string, hours: number, rate: number, burden: number): Resource {
  return res(id, code, description, 'Labor', hours, 'HR', rate, { burdenPct: burden })
}

export function equip(
  id: string,
  code: string,
  description: string,
  hours: number,
  own: number,
  op: number,
): Resource {
  return res(id, code, description, 'Equipment', hours, 'HR', own + op, {
    ownershipRate: own,
    operatingRate: op,
  })
}

export function activity(
  id: string,
  code: string,
  description: string,
  quantity: number,
  unit: string,
  crewCode: string,
  prodMode: ProdMode,
  prodRate: number,
  complement: string,
  resources: Resource[],
  shiftHrs = 10,
): Activity {
  const crewHours = crewHoursFromProd(quantity, prodMode, prodRate, shiftHrs)
  return {
    id,
    code,
    description,
    quantity,
    unit,
    calendarHrs: 10,
    shiftHrs,
    prodMode,
    prodRate,
    crewCode,
    crewHours,
    crewSize: 6,
    productivity: prodRate,
    crewComplement: complement,
    resources,
  }
}

export function item(
  id: string,
  number: string,
  description: string,
  quantity: number,
  unit: string,
  activities: Activity[],
): BidItem {
  return { id, number, description, quantity, unit, activities, unbalancedUnitPrice: null }
}

function i10Estimate(): Estimate {
  return {
    id: 'est-i10',
    number: 'EST-0418',
    name: 'I-10 Tangerine Rd Interchange & Widening — ADOT #2026-0418',
    owner: 'Arizona Department of Transportation',
    location: 'Marana / Tucson, AZ',
    bidDate: '2026-03-12',
    status: 'Won',
    bondPct: 1.2,
    overheadPct: 8.5,
    taxPct: 0,
    profitPct: 7.0,
    convertedJobId: 'job-i10',
    indirects: 486000,
    balanced: true,
    competitors: [
      { name: 'Sonoran Civil (this bid)', amount: 0 },
      { name: 'Desert Ridge Constructors', amount: 0 },
      { name: 'Pima Grade & Pavement', amount: 0 },
      { name: 'Southwest Bridge & Earth', amount: 0 },
    ],
    bidItems: [
      item('bi-100', '100', 'Mobilization', 1, 'LS', [
        activity('ac-100a', 'A', 'Mobilize crews, plant, and traffic control', 1, 'LS', 'MOB-01', 'US', 0.08, 'SUPT, 2 operators, 2 laborers, lowboy', [
          labor('r-100-1', 'L-SUPT', 'Superintendent', 80, 58, 38),
          labor('r-100-2', 'L-OP', 'Equipment Operator', 160, 36, 36),
          labor('r-100-3', 'L-LAB', 'Laborer', 160, 24, 34),
          equip('r-100-4', 'E-LB', 'Lowboy / Tractor', 80, 48, 36),
          res('r-100-5', 'S-MOT', 'Temporary traffic control package', 'Subcontract', 1, 'LS', 186000, { crewTied: false }),
        ]),
      ]),
      item('bi-200', '200', 'Clearing & Grubbing', 18.4, 'AC', [
        activity('ac-200a', 'A', 'Clear, grub, and haul debris', 18.4, 'AC', 'CLR-01', 'UD', 0.55, 'Foreman, dozer, excavator, 2 laborers, dump', [
          labor('r-200-1', 'L-FM', 'Foreman', 335, 42, 38),
          labor('r-200-2', 'L-OP', 'Equipment Operator', 670, 36, 36),
          labor('r-200-3', 'L-LAB', 'Laborer', 670, 24, 34),
          equip('r-200-4', 'E-D6', 'CAT D6 Dozer', 335, 72, 48),
          equip('r-200-5', 'E-336', 'CAT 336 Excavator', 335, 85, 62),
          res('r-200-6', 'T-DUMP', 'Dump truck haul-off', 'Trucking', 335, 'HR', 92, { crewTied: true }),
          res('r-200-7', 'S-DUMP', 'Landfill / green-waste fees', 'Subcontract', 18.4, 'AC', 1850, { crewTied: false }),
        ]),
      ]),
      item('bi-300', '300', 'Roadway Excavation', 86400, 'CY', [
        activity('ac-300a', 'A', 'Cut, haul, and place roadway excavation', 86400, 'CY', 'EXC-01', 'UH', 185, 'Foreman, 336, D6, 950, 4 trucks, 2 laborers', [
          labor('r-300-1', 'L-FM', 'Foreman', 467, 42, 38),
          labor('r-300-2', 'L-OP', 'Equipment Operator', 1401, 36, 36),
          labor('r-300-3', 'L-LAB', 'Laborer', 934, 24, 34),
          labor('r-300-4', 'L-TD', 'Truck Driver', 1868, 26, 34),
          equip('r-300-5', 'E-336', 'CAT 336 Excavator', 467, 85, 62),
          equip('r-300-6', 'E-D6', 'CAT D6 Dozer', 467, 72, 48),
          equip('r-300-7', 'E-950', 'CAT 950 Loader', 467, 58, 41),
          res('r-300-8', 'T-DUMP', 'Dump truck', 'Trucking', 1868, 'HR', 92, { crewTied: true }),
        ]),
      ]),
      item('bi-400', '400', '24" RCP Storm Drain', 2840, 'LF', [
        activity('ac-400a', 'A', 'Trench, lay, and backfill 24" RCP', 2840, 'LF', 'PIPE-02', 'UH', 18, 'Foreman, pipe layer, 336, loader, 3 laborers', [
          labor('r-400-1', 'L-FM', 'Foreman', 158, 42, 38),
          labor('r-400-2', 'L-PL', 'Pipe Layer', 158, 29, 35),
          labor('r-400-3', 'L-OP', 'Equipment Operator', 316, 36, 36),
          labor('r-400-4', 'L-LAB', 'Laborer', 474, 24, 34),
          equip('r-400-5', 'E-336', 'CAT 336 Excavator', 158, 85, 62),
          equip('r-400-6', 'E-950', 'CAT 950 Loader', 158, 58, 41),
          res('r-400-7', 'M-RCP', '24" Class III RCP', 'Permanent Material', 2840, 'LF', 48.5, { crewTied: false }),
          res('r-400-8', 'M-BED', 'Bedding aggregate', 'Construction Material', 1420, 'TN', 18.4, { crewTied: false }),
        ]),
      ]),
      item('bi-500', '500', 'Aggregate Base Course', 14200, 'TN', [
        activity('ac-500a', 'A', 'Place and compact ABC', 14200, 'TN', 'ABC-01', 'UH', 95, 'Foreman, blade, roller, water truck, 2 laborers', [
          labor('r-500-1', 'L-FM', 'Foreman', 149, 42, 38),
          labor('r-500-2', 'L-OP', 'Equipment Operator', 447, 36, 36),
          labor('r-500-3', 'L-LAB', 'Laborer', 298, 24, 34),
          equip('r-500-4', 'E-140', 'CAT 140 Motor Grader', 149, 68, 44),
          equip('r-500-5', 'E-RL', 'Smooth Drum Roller', 149, 32, 24),
          equip('r-500-6', 'E-WT', 'Water Truck', 149, 28, 22),
          res('r-500-7', 'M-ABC', 'Aggregate base course', 'Permanent Material', 14200, 'TN', 16.75, { crewTied: false }),
        ]),
      ]),
      item('bi-600', '600', 'Hot Mix Asphalt Paving', 9650, 'TN', [
        activity('ac-600a', 'A', 'Pave HMA surface and intermediate lifts', 9650, 'TN', 'PAVE-01', 'UH', 78, 'Paving foreman, paver, 2 rollers, MTV, 6 laborers', [
          labor('r-600-1', 'L-FM', 'Paving Foreman', 124, 46, 38),
          labor('r-600-2', 'L-OP', 'Equipment Operator', 496, 36, 36),
          labor('r-600-3', 'L-LAB', 'Laborer', 744, 24, 34),
          equip('r-600-4', 'E-PV', 'Asphalt Paver', 124, 95, 70),
          equip('r-600-5', 'E-RL', 'Steel / Pneumatic Rollers', 248, 34, 26),
          res('r-600-6', 'M-HMA', 'Hot mix asphalt 3/4"', 'Permanent Material', 9650, 'TN', 92.4, { crewTied: false }),
          res('r-600-7', 'T-HMA', 'HMA haul trucks', 'Trucking', 9650, 'TN', 8.6, { crewTied: false }),
        ]),
      ]),
      item('bi-700', '700', 'Concrete Curb & Gutter', 6420, 'LF', [
        activity('ac-700a', 'A', 'Form, place, and finish curb & gutter', 6420, 'LF', 'CURB-01', 'UH', 42, 'Foreman, curb machine, 4 finishers, loader', [
          labor('r-700-1', 'L-FM', 'Foreman', 153, 42, 38),
          labor('r-700-2', 'L-FN', 'Concrete Finisher', 612, 31, 35),
          labor('r-700-3', 'L-OP', 'Equipment Operator', 153, 36, 36),
          equip('r-700-4', 'E-CM', 'Curb Machine', 153, 54, 38),
          equip('r-700-5', 'E-950', 'CAT 950 Loader', 153, 58, 41),
          res('r-700-6', 'M-CON', 'Class S concrete', 'Permanent Material', 980, 'CY', 168, { crewTied: false }),
        ]),
      ]),
    ],
  }
}

function maranaEstimate(): Estimate {
  return {
    id: 'est-marana',
    number: 'EST-0312',
    name: 'Marana Storm Drain & Box Culvert Phase II',
    owner: 'Town of Marana',
    location: 'Marana, AZ',
    bidDate: '2026-05-21',
    status: 'Won',
    bondPct: 1.1,
    overheadPct: 9,
    taxPct: 0,
    profitPct: 6.5,
    convertedJobId: 'job-marana',
    indirects: 142000,
    balanced: true,
    competitors: [
      { name: 'Sonoran Civil (this bid)', amount: 0 },
      { name: 'Santa Cruz Utility', amount: 0 },
      { name: 'Ironwood Civil', amount: 0 },
    ],
    bidItems: [
      item('mb-100', '100', 'Mobilization', 1, 'LS', [
        activity('ma-100', 'A', 'Mobilize pipe and structure crews', 1, 'LS', 'MOB-01', 'US', 0.12, 'SUPT, operators, laborers', [
          labor('mr-100-1', 'L-SUPT', 'Superintendent', 60, 58, 38),
          labor('mr-100-2', 'L-OP', 'Equipment Operator', 80, 36, 36),
          res('mr-100-3', 'S-MOT', 'Traffic control', 'Subcontract', 1, 'LS', 64000, { crewTied: false }),
        ]),
      ]),
      item('mb-200', '200', '36" RCP Storm Drain', 1860, 'LF', [
        activity('ma-200', 'A', 'Install 36" RCP', 1860, 'LF', 'PIPE-02', 'UH', 12, 'Pipe crew + 336', [
          labor('mr-200-1', 'L-FM', 'Foreman', 155, 42, 38),
          labor('mr-200-2', 'L-PL', 'Pipe Layer', 155, 29, 35),
          labor('mr-200-3', 'L-OP', 'Equipment Operator', 310, 36, 36),
          labor('mr-200-4', 'L-LAB', 'Laborer', 465, 24, 34),
          equip('mr-200-5', 'E-336', 'CAT 336 Excavator', 155, 85, 62),
          equip('mr-200-6', 'E-950', 'CAT 950 Loader', 155, 58, 41),
          res('mr-200-7', 'M-RCP', '36" Class III RCP', 'Permanent Material', 1860, 'LF', 92, { crewTied: false }),
        ]),
      ]),
      item('mb-300', '300', '8x6 Precast Box Culvert', 240, 'LF', [
        activity('ma-300', 'A', 'Set precast box sections', 240, 'LF', 'BOX-01', 'UH', 6, 'Foreman, crane, 336, 4 laborers', [
          labor('mr-300-1', 'L-FM', 'Foreman', 40, 42, 38),
          labor('mr-300-2', 'L-OP', 'Equipment Operator', 80, 36, 36),
          labor('mr-300-3', 'L-LAB', 'Laborer', 160, 24, 34),
          equip('mr-300-4', 'E-CR', 'Hydraulic Crane', 40, 110, 72),
          equip('mr-300-5', 'E-336', 'CAT 336 Excavator', 40, 85, 62),
          res('mr-300-6', 'M-BOX', '8x6 precast box', 'Permanent Material', 240, 'LF', 685, { crewTied: false }),
        ]),
      ]),
      item('mb-400', '400', 'Headwalls & Wingwalls', 8, 'EA', [
        activity('ma-400', 'A', 'Form and place headwalls', 8, 'EA', 'STR-01', 'UD', 0.7, 'Structure crew', [
          labor('mr-400-1', 'L-FM', 'Foreman', 114, 42, 38),
          labor('mr-400-2', 'L-FN', 'Concrete Finisher', 228, 31, 35),
          labor('mr-400-3', 'L-LAB', 'Laborer', 228, 24, 34),
          res('mr-400-4', 'M-CON', 'Structural concrete', 'Permanent Material', 96, 'CY', 178, { crewTied: false }),
          res('mr-400-5', 'M-REB', 'Rebar', 'Permanent Material', 18, 'TN', 1420, { crewTied: false }),
        ]),
      ]),
      item('mb-500', '500', 'Riprap Dumped', 860, 'CY', [
        activity('ma-500', 'A', 'Place dumped riprap', 860, 'CY', 'EXC-01', 'UH', 22, 'Excavator crew', [
          labor('mr-500-1', 'L-OP', 'Equipment Operator', 78, 36, 36),
          labor('mr-500-2', 'L-LAB', 'Laborer', 78, 24, 34),
          equip('mr-500-3', 'E-336', 'CAT 336 Excavator', 39, 85, 62),
          res('mr-500-4', 'M-RR', 'Dumped riprap', 'Permanent Material', 860, 'CY', 42, { crewTied: false }),
        ]),
      ]),
      item('mb-600', '600', 'Channel Excavation', 12400, 'CY', [
        activity('ma-600', 'A', 'Channel cut and haul', 12400, 'CY', 'EXC-01', 'UH', 140, 'Earthwork crew', [
          labor('mr-600-1', 'L-FM', 'Foreman', 89, 42, 38),
          labor('mr-600-2', 'L-OP', 'Equipment Operator', 178, 36, 36),
          labor('mr-600-3', 'L-TD', 'Truck Driver', 267, 26, 34),
          equip('mr-600-4', 'E-336', 'CAT 336 Excavator', 89, 85, 62),
          equip('mr-600-5', 'E-D6', 'CAT D6 Dozer', 89, 72, 48),
          res('mr-600-6', 'T-DUMP', 'Dump truck', 'Trucking', 267, 'HR', 92, { crewTied: true }),
        ]),
      ]),
    ],
  }
}

function avraEstimate(): Estimate {
  return {
    id: 'est-avra',
    number: 'EST-1180',
    name: 'Avra Valley 12" Water Main Extension',
    owner: 'Marana Water / Pima County',
    location: 'Avra Valley, AZ',
    bidDate: '2026-12-18',
    status: 'Bidding',
    bondPct: 1.0,
    overheadPct: 8,
    taxPct: 5.6,
    profitPct: 8,
    indirects: 68000,
    balanced: true,
    competitors: [
      { name: 'Sonoran Civil (this bid)', amount: 0 },
      { name: 'Rillito Pipeline', amount: 0 },
      { name: 'Copper State Utilities', amount: 0 },
      { name: 'Old Pueblo Underground', amount: 0 },
    ],
    bidItems: [
      item('ab-100', '100', 'Mobilization', 1, 'LS', [
        activity('aa-100', 'A', 'Mobilize water crew and traffic control', 1, 'LS', 'MOB-01', 'US', 0.2, 'SUPT, pipe crew', [
          labor('ar-100-1', 'L-SUPT', 'Superintendent', 40, 58, 38),
          labor('ar-100-2', 'L-OP', 'Equipment Operator', 40, 36, 36),
          res('ar-100-3', 'S-MOT', 'Traffic control', 'Subcontract', 1, 'LS', 28000, { crewTied: false }),
        ]),
      ]),
      item('ab-200', '200', '12" C900 PVC Water Main', 6840, 'LF', [
        activity('aa-200', 'A', 'Trench, install, and backfill 12" C900', 6840, 'LF', 'PIPE-02', 'UH', 28, 'Foreman, pipe layer, 336, loader, 3 laborers', [
          labor('ar-200-1', 'L-FM', 'Foreman', 244, 42, 38),
          labor('ar-200-2', 'L-PL', 'Pipe Layer', 244, 29, 35),
          labor('ar-200-3', 'L-OP', 'Equipment Operator', 488, 36, 36),
          labor('ar-200-4', 'L-LAB', 'Laborer', 732, 24, 34),
          equip('ar-200-5', 'E-336', 'CAT 336 Excavator', 244, 85, 62),
          equip('ar-200-6', 'E-950', 'CAT 950 Loader', 244, 58, 41),
          res('ar-200-7', 'M-PVC', '12" C900 DR18 PVC', 'Permanent Material', 6840, 'LF', 28.6, { crewTied: false }),
          res('ar-200-8', 'M-BED', 'Pipe bedding', 'Construction Material', 2100, 'TN', 17.2, { crewTied: false }),
        ]),
      ]),
      item('ab-300', '300', '12" Gate Valves', 14, 'EA', [
        activity('aa-300', 'A', 'Install gate valves and boxes', 14, 'EA', 'PIPE-02', 'UD', 3.5, 'Pipe crew', [
          labor('ar-300-1', 'L-PL', 'Pipe Layer', 40, 29, 35),
          labor('ar-300-2', 'L-LAB', 'Laborer', 80, 24, 34),
          equip('ar-300-3', 'E-336', 'CAT 336 Excavator', 40, 85, 62),
          res('ar-300-4', 'M-GV', '12" gate valve assembly', 'Permanent Material', 14, 'EA', 2850, { crewTied: false }),
        ]),
      ]),
      item('ab-400', '400', 'Fire Hydrant Assemblies', 11, 'EA', [
        activity('aa-400', 'A', 'Install hydrants, valves, and laterals', 11, 'EA', 'PIPE-02', 'UD', 2.2, 'Pipe crew', [
          labor('ar-400-1', 'L-PL', 'Pipe Layer', 50, 29, 35),
          labor('ar-400-2', 'L-LAB', 'Laborer', 100, 24, 34),
          equip('ar-400-3', 'E-336', 'CAT 336 Excavator', 50, 85, 62),
          res('ar-400-4', 'M-FH', 'Fire hydrant assembly', 'Permanent Material', 11, 'EA', 4120, { crewTied: false }),
        ]),
      ]),
      item('ab-500', '500', 'Trench Excavation & Backfill', 9200, 'CY', [
        activity('aa-500', 'A', 'Trench excavation and native backfill', 9200, 'CY', 'EXC-01', 'UH', 55, 'Excavator crew', [
          labor('ar-500-1', 'L-FM', 'Foreman', 167, 42, 38),
          labor('ar-500-2', 'L-OP', 'Equipment Operator', 334, 36, 36),
          labor('ar-500-3', 'L-LAB', 'Laborer', 334, 24, 34),
          equip('ar-500-4', 'E-336', 'CAT 336 Excavator', 167, 85, 62),
          equip('ar-500-5', 'E-950', 'CAT 950 Loader', 167, 58, 41),
        ]),
      ]),
      item('ab-600', '600', 'Asphalt Pavement Patch', 1480, 'TN', [
        activity('aa-600', 'A', 'Patch trench with HMA', 1480, 'TN', 'PAVE-01', 'UH', 42, 'Patch crew', [
          labor('ar-600-1', 'L-FM', 'Foreman', 35, 42, 38),
          labor('ar-600-2', 'L-OP', 'Equipment Operator', 70, 36, 36),
          labor('ar-600-3', 'L-LAB', 'Laborer', 140, 24, 34),
          equip('ar-600-4', 'E-PV', 'Asphalt Paver', 35, 95, 70),
          equip('ar-600-5', 'E-RL', 'Roller', 35, 32, 24),
          res('ar-600-6', 'M-HMA', 'Hot mix asphalt', 'Permanent Material', 1480, 'TN', 94, { crewTied: false }),
        ]),
      ]),
      item('ab-700', '700', 'Disinfection & Pressure Testing', 1, 'LS', [
        activity('aa-700', 'A', 'Flush, chlorinate, and pressure test', 1, 'LS', 'PIPE-02', 'US', 0.1, 'Pipe crew + tester', [
          labor('ar-700-1', 'L-PL', 'Pipe Layer', 80, 29, 35),
          labor('ar-700-2', 'L-LAB', 'Laborer', 80, 24, 34),
          res('ar-700-3', 'S-TEST', 'Bac-T laboratory', 'Subcontract', 1, 'LS', 6400, { crewTied: false }),
        ]),
      ]),
    ],
  }
}

export function jobFromEstimate(estimate: Estimate, jobId: string, jobNumber: string, startDate: string, status: Job['status']): Job {
  const totals = estimateTotals(estimate)
  return {
    id: jobId,
    number: jobNumber,
    name: estimate.name,
    owner: estimate.owner,
    location: estimate.location,
    contractValue: totals.bidTotal,
    startDate,
    status,
    sourceEstimateId: estimate.id,
    costCodes: estimate.bidItems.map((bidItem) => costCodeFromBidItem(bidItem, estimate)),
  }
}

export function line(
  id: string,
  costCodeId: string,
  employeeId: string,
  laborClassId: string,
  laborRate: number,
  burdenPct: number,
  regularHrs: number,
  otHrs: number,
  equipmentId: string,
  equipHrs: number,
  equipRate: number,
  qtyInstalled: number,
): TimeCardLine {
  return {
    id,
    costCodeId,
    employeeId,
    laborClassId,
    regularHrs,
    otHrs,
    dtHrs: 0,
    equipmentId,
    equipHrs,
    qtyInstalled,
    laborRate,
    burdenPct,
    equipRate,
  }
}

function cardsForI10(job: Job): TimeCard[] {
  const byCode = Object.fromEntries(job.costCodes.map((c) => [c.code, c.id]))
  const mk = (id: string, date: string, diary: string, weather: string, lines: TimeCard['lines']): TimeCard => ({
    id,
    jobId: job.id,
    date,
    foreman: 'Luis Herrera',
    weather,
    shift: 'Day',
    diary,
    crewSize: 8,
    laborRate: 32.5,
    burdenPct: 36,
    equipRate: 118,
    lines,
  })
  return [
    mk('tc-i10-1', '2026-11-16', 'Night MOT in place. Cleared south ROW to Sta 214.', 'Clear, 68F', [
      line('tl-i10-1', byCode['200'], 'emp-luis', 'lc-fm', 42, 38, 64, 8, 'eq-d6', 28, 120, 2.4),
    ]),
    mk('tc-i10-2', '2026-11-18', 'Roadway excavation Sta 198-214. Haul to waste site 3.', 'Clear, 71F', [
      line('tl-i10-2', byCode['300'], 'emp-op1', 'lc-op', 36, 36, 80, 10, 'eq-336', 36, 147, 4120),
    ]),
    mk('tc-i10-3', '2026-11-20', 'Continued cut. Soft material slowed 336 production.', 'Windy, 64F', [
      line('tl-i10-3', byCode['300'], 'emp-op1', 'lc-op', 36, 36, 96, 24, 'eq-336', 52, 147, 2140),
    ]),
    mk('tc-i10-4', '2026-12-02', 'Started 24" RCP at lateral 4. Rock trench 40 LF.', 'Clear, 62F', [
      line('tl-i10-4', byCode['400'], 'emp-pl1', 'lc-pl', 29, 35, 88, 16, 'eq-336', 36, 147, 142),
    ]),
    mk('tc-i10-5', '2026-12-04', 'RCP production recovered after rock hammer mobilized.', 'Clear, 66F', [
      line('tl-i10-5', byCode['400'], 'emp-pl1', 'lc-pl', 29, 35, 72, 0, 'eq-336', 28, 147, 248),
    ]),
    mk('tc-i10-6', '2026-12-09', 'ABC on westbound frontage. Density tests passing.', 'Clear, 59F', [
      line('tl-i10-6', byCode['500'], 'emp-op2', 'lc-op', 36, 36, 60, 4, 'eq-140', 26, 112, 1680),
    ]),
    mk('tc-i10-7', '2026-12-11', 'ABC and fine grade. Water truck supporting compaction.', 'Clear, 61F', [
      line('tl-i10-7', byCode['500'], 'emp-op2', 'lc-op', 36, 36, 64, 0, 'eq-wt', 24, 50, 1540),
    ]),
    mk('tc-i10-8', '2026-12-16', 'HMA intermediate lift WB Sta 200-208. Plant delay 45 min.', 'Clear, 58F', [
      line('tl-i10-8', byCode['600'], 'emp-luis', 'lc-fm', 42, 38, 70, 6, 'eq-pv', 32, 165, 820),
    ]),
    mk('tc-i10-9', '2026-12-18', 'Curb & gutter east ramp. Stringline checked by ADOT.', 'Clear, 57F', [
      line('tl-i10-9', byCode['700'], 'emp-lab1', 'lc-lab', 24, 34, 56, 0, 'eq-950', 18, 99, 640),
    ]),
  ]
}

function cardsForMarana(job: Job): TimeCard[] {
  const byCode = Object.fromEntries(job.costCodes.map((c) => [c.code, c.id]))
  const mk = (id: string, date: string, diary: string, lines: TimeCard['lines']): TimeCard => ({
    id,
    jobId: job.id,
    date,
    foreman: 'Marisol Vega',
    weather: 'Clear, 63F',
    shift: 'Day',
    diary,
    crewSize: 7,
    laborRate: 31.8,
    burdenPct: 35,
    equipRate: 112,
    lines,
  })
  return [
    mk('tc-m-1', '2026-12-08', 'Channel excavation north of Grier. Export to basin.', [
      line('tl-m-1', byCode['600'], 'emp-op2', 'lc-op', 36, 36, 56, 4, 'eq-336b', 22, 147, 1860),
    ]),
    mk('tc-m-2', '2026-12-10', '36" RCP Sta 12+40 to 14+10. Bedding tight.', [
      line('tl-m-2', byCode['200'], 'emp-pl1', 'lc-pl', 29, 35, 63, 0, 'eq-336b', 24, 147, 168),
    ]),
    mk('tc-m-3', '2026-12-15', 'Set 6 box sections. Crane inspection complete.', [
      line('tl-m-3', byCode['300'], 'emp-marisol', 'lc-fm', 42, 38, 49, 6, 'eq-cr', 20, 182, 36),
    ]),
    mk('tc-m-4', '2026-12-17', 'Formed HW-2. Rebar inspection passed.', [
      line('tl-m-4', byCode['400'], 'emp-lab2', 'lc-lab', 24, 34, 42, 0, 'eq-950b', 8, 99, 1),
    ]),
    mk('tc-m-5', '2026-12-19', 'Riprap at outlet. Channel trim remaining.', [
      line('tl-m-5a', byCode['500'], 'emp-op2', 'lc-op', 36, 36, 28, 0, 'eq-336b', 12, 147, 140),
      line('tl-m-5b', byCode['600'], 'emp-lab1', 'lc-lab', 24, 34, 28, 0, 'eq-336b', 10, 147, 640),
    ]),
  ]
}

function equipmentFleet(): Equipment[] {
  const unit = (
    id: string,
    code: string,
    name: string,
    klass: string,
    hourMeter: number,
    lastPmHours: number,
    assignedJobId: string | null,
    preTrip: Equipment['preTrip'],
    ownershipRate: number,
    operatingRate: number,
    status: Equipment['status'] = 'Active',
    pmInterval = 250,
  ): Equipment => ({
    id,
    code,
    name,
    makeModel: name,
    klass,
    hourMeter,
    mileMeter: Math.round(hourMeter * 0.4),
    pmInterval,
    lastPmHours,
    hourlyRate: ownershipRate + operatingRate,
    status,
    assignedJobId,
    preTrip,
    ownershipRate,
    operatingRate,
  })
  return [
    unit('eq-336', 'EX-336', 'CAT 336 Excavator', 'Excavator', 6842, 6620, 'job-i10', 'Pass', 85, 62),
    unit('eq-336b', 'EX-336B', 'CAT 336 Excavator', 'Excavator', 4210, 4188, 'job-marana', 'Pass', 85, 62),
    unit('eq-d6', 'DZ-D6', 'CAT D6 Dozer', 'Dozer', 9124, 9010, 'job-i10', 'Pass', 72, 48),
    unit('eq-950', 'LD-950', 'CAT 950 Loader', 'Loader', 7730, 7510, 'job-i10', 'Due', 58, 41, 'PM Due'),
    unit('eq-950b', 'LD-950B', 'CAT 950 Loader', 'Loader', 5102, 4980, 'job-marana', 'Pass', 58, 41),
    unit('eq-wt', 'WT-04', 'Water Truck 4,000 gal', 'Truck', 3888, 3610, 'job-i10', 'Pass', 28, 22, 'Active', 300),
    unit('eq-pv', 'PV-01', 'Asphalt Paver', 'Paver', 2944, 2860, 'job-i10', 'Pass', 95, 70, 'Active', 200),
    unit('eq-rl', 'RL-02', 'Smooth Drum Roller', 'Roller', 4550, 4480, null, 'Pass', 32, 24),
    unit('eq-140', 'MG-140', 'CAT 140 Motor Grader', 'Grader', 8011, 7760, null, 'Fail', 68, 44, 'Down'),
    unit('eq-mini', 'MX-305', 'CAT 305 Mini Excavator', 'Mini Excavator', 1986, 1810, 'job-marana', 'Pass', 38, 30),
    unit('eq-cr', 'CR-90', 'Hydraulic Crane 90T', 'Crane', 2660, 2580, 'job-marana', 'Pass', 110, 72, 'Active', 200),
  ]
}

function workOrders(): WorkOrder[] {
  return [
    {
      id: 'wo-1',
      equipmentId: 'eq-140',
      number: 'WO-4418',
      description: 'Circle drive leak and moldboard wear edges',
      priority: 'High',
      status: 'In Progress',
      opened: '2026-12-14',
      hours: 18,
      partsCost: 2400,
      laborCost: 1260,
      isPm: false,
    },
    {
      id: 'wo-2',
      equipmentId: 'eq-950',
      number: 'WO-4421',
      description: 'PM 250-hr service and hydraulic filter',
      priority: 'Normal',
      status: 'Open',
      opened: '2026-12-18',
      hours: 4,
      partsCost: 380,
      laborCost: 280,
      isPm: true,
    },
    {
      id: 'wo-3',
      equipmentId: 'eq-d6',
      number: 'WO-4390',
      description: 'Undercarriage inspection — completed',
      priority: 'Normal',
      status: 'Closed',
      opened: '2026-12-03',
      hours: 6,
      partsCost: 150,
      laborCost: 420,
      isPm: false,
    },
  ]
}

function dispatchBoard(): DispatchAssignment[] {
  const weekStart = startOfWeek()
  const days = Array.from({ length: 6 }, (_, index) => addDays(weekStart, index))
  const rows: DispatchAssignment[] = []
  const push = (date: string, jobId: string, kind: DispatchAssignment['kind'], resourceId: string, resourceName: string) => {
    rows.push({
      id: `dp-${rows.length + 1}`,
      date,
      day: weekdayLabel(date),
      shift: 'Day',
      jobId,
      kind,
      resourceId,
      resourceName,
    })
  }
  for (const date of days) {
    push(date, 'job-i10', 'foreman', 'emp-luis', 'Luis Herrera')
    push(date, 'job-marana', 'foreman', 'emp-marisol', 'Marisol Vega')
    push(date, 'job-i10', 'crew', 'crew-exc', 'EXC-01 Earthwork')
    push(date, 'job-marana', 'crew', 'crew-pipe', 'PIPE-02 Pipe')
    push(date, 'job-i10', 'equipment', 'eq-336', 'CAT 336 Excavator')
    push(date, 'job-i10', 'equipment', 'eq-d6', 'CAT D6 Dozer')
    push(date, 'job-marana', 'equipment', 'eq-336b', 'CAT 336 Excavator B')
    push(date, 'job-marana', 'equipment', 'eq-cr', 'Hydraulic Crane 90T')
  }
  const wed = days[2]
  const thu = days[3]
  const fri = days[4]
  push(wed, 'job-i10', 'equipment', 'eq-950', 'CAT 950 Loader')
  push(wed, 'job-marana', 'equipment', 'eq-950', 'CAT 950 Loader')
  push(thu, 'job-i10', 'crew', 'crew-pave', 'PAVE-01 Paving')
  push(fri, 'job-i10', 'equipment', 'eq-pv', 'Asphalt Paver')
  push(fri, 'job-i10', 'equipment', 'eq-wt', 'Water Truck')
  return rows
}

function safetyLogs(): SafetyRecord[] {
  return [
    {
      id: 'sf-1',
      jobId: 'job-i10',
      date: '2026-12-16',
      kind: 'JHA',
      status: 'Open',
      topic: 'Night paving adjacent to live traffic',
      foreman: 'Luis Herrera',
      crewSigned: 11,
      crewSize: 11,
      attendees: ['Luis Herrera', 'Jake Morales'],
      hazards: 'Backing trucks, hot mix burns, MOT intrusion',
      notes: '',
    },
    {
      id: 'sf-2',
      jobId: 'job-i10',
      date: '2026-12-18',
      kind: 'Toolbox Talk',
      status: 'Closed',
      topic: 'Trench access and spoil pile setback',
      foreman: 'Luis Herrera',
      crewSigned: 8,
      crewSize: 8,
      attendees: ['Luis Herrera', 'Sofia Ruiz'],
      hazards: 'Cave-in, utilities, swing radius',
      notes: '',
    },
    {
      id: 'sf-3',
      jobId: 'job-marana',
      date: '2026-12-15',
      kind: 'JHA',
      status: 'Open',
      topic: 'Precast box pick with 90T crane',
      foreman: 'Marisol Vega',
      crewSigned: 7,
      crewSize: 7,
      attendees: ['Marisol Vega'],
      hazards: 'Suspended load, pinch points, overhead lines',
      notes: '',
    },
    {
      id: 'sf-4',
      jobId: 'job-marana',
      date: '2026-12-19',
      kind: 'Toolbox Talk',
      status: 'Open',
      topic: 'Silica and concrete washout',
      foreman: 'Marisol Vega',
      crewSigned: 6,
      crewSize: 7,
      attendees: ['Marisol Vega', 'Ben Carter'],
      hazards: 'Silica dust, washout containment',
      notes: '',
    },
  ]
}

function fieldNotes(): FieldNote[] {
  return [
    {
      id: 'fn-1',
      jobId: 'job-i10',
      date: '2026-12-18',
      author: 'Luis Herrera',
      weather: 'Clear, 57F',
      notes: 'ADOT inspector accepted curb stringline on east ramp. Night MOT remains in place.',
    },
    {
      id: 'fn-2',
      jobId: 'job-marana',
      date: '2026-12-19',
      author: 'Marisol Vega',
      weather: 'Clear, 63F',
      notes: 'Outlet riprap placed. Channel trim remaining after first storm.',
    },
  ]
}

function tmTickets(): TmTicket[] {
  return [
    {
      id: 'tm-1',
      jobId: 'job-i10',
      number: 'TM-017',
      date: '2026-12-03',
      title: 'Rock trench 24" RCP lateral 4',
      costCodeId: 'cc-bi-400',
      status: 'Submitted',
      notes: 'Rock hammer and extra bedding directed by ADOT.',
      labor: [{ id: 'tml-1', employeeId: 'emp-op1', description: 'Operator rock hammer', hours: 16, rate: 36 }],
      equipment: [{ id: 'tme-1', equipmentId: 'eq-336', description: 'CAT 336 with hammer', hours: 16, rate: 147 }],
      materials: [{ id: 'tmm-1', materialId: 'mat-bed', description: 'Extra bedding', qty: 40, unit: 'TN', unitCost: 18.4 }],
    },
  ]
}

function changeOrders(): ChangeOrder[] {
  return [
    { id: 'pco-1', jobId: 'job-i10', number: 'PCO-014', title: 'Unsuitable material Sta 206 — extra excavation', costCodeId: 'cc-bi-300', amount: 86400, status: 'Approved', tm: false, notes: 'ADOT directed undercut and ABC replacement.' },
    { id: 'pco-2', jobId: 'job-i10', number: 'PCO-017', title: 'Rock trench 24" RCP lateral 4', costCodeId: 'cc-bi-400', amount: 41250, status: 'Submitted', tm: true, notes: 'T&M rock hammer and extra bedding.' },
    { id: 'pco-3', jobId: 'job-marana', number: 'PCO-006', title: 'Additional riprap at outlet structure', costCodeId: 'cc-mb-500', amount: 18600, status: 'Draft', tm: false, notes: 'Town requested thicker apron after first storm.' },
  ]
}

export function createSeedState(): AppState {
  const i10 = i10Estimate()
  const marana = maranaEstimate()
  const avra = avraEstimate()
  const i10Totals = estimateTotals(i10)
  i10.competitors = [
    { name: 'Sonoran Civil (this bid)', amount: Math.round(i10Totals.bidTotal) },
    { name: 'Southwest Bridge & Earth', amount: Math.round(i10Totals.bidTotal * 1.028) },
    { name: 'Desert Ridge Constructors', amount: Math.round(i10Totals.bidTotal * 1.061) },
    { name: 'Pima Grade & Pavement', amount: Math.round(i10Totals.bidTotal * 1.094) },
  ]
  const maranaTotals = estimateTotals(marana)
  marana.competitors = [
    { name: 'Sonoran Civil (this bid)', amount: Math.round(maranaTotals.bidTotal) },
    { name: 'Ironwood Civil', amount: Math.round(maranaTotals.bidTotal * 1.041) },
    { name: 'Santa Cruz Utility', amount: Math.round(maranaTotals.bidTotal * 1.078) },
  ]
  const avraTotals = estimateTotals(avra)
  avra.competitors = [
    { name: 'Sonoran Civil (this bid)', amount: Math.round(avraTotals.bidTotal) },
    { name: 'Old Pueblo Underground', amount: Math.round(avraTotals.bidTotal * 1.019) },
    { name: 'Rillito Pipeline', amount: Math.round(avraTotals.bidTotal * 1.047) },
    { name: 'Copper State Utilities', amount: Math.round(avraTotals.bidTotal * 1.083) },
  ]

  const jobI10 = jobFromEstimate(i10, 'job-i10', 'JOB-0418', '2026-10-06', 'Active')
  const jobMarana = jobFromEstimate(marana, 'job-marana', 'JOB-0312', '2026-11-03', 'Active')

  const state: AppState = withSonoranOps({
    schemaVersion: SCHEMA_VERSION,
    ...emptyOps(workdayToday()),
    company: defaultCompany(),
    rateBook: createSeedRateBook(),
    estimates: [i10, marana, avra],
    jobs: [jobI10, jobMarana],
    timecards: [...cardsForI10(jobI10), ...cardsForMarana(jobMarana)],
    fieldNotes: fieldNotes(),
    tmTickets: tmTickets(),
    changeOrders: changeOrders(),
    dispatch: dispatchBoard(),
    equipment: equipmentFleet(),
    meterReadings: [
      { id: 'mr-1', equipmentId: 'eq-336', date: '2026-12-18', hours: 6842, miles: 2736, notes: 'End of shift' },
    ],
    fuelEntries: [
      { id: 'fl-1', equipmentId: 'eq-336', date: '2026-12-18', gallons: 86, cost: 318, meterHours: 6842, notes: 'Yard fill' },
    ],
    workOrders: workOrders(),
    safety: safetyLogs(),
    incidentFreeSince: '2026-04-12',
    activeEstimateId: 'est-i10',
    activeJobId: 'job-i10',
    selectedBidItemId: 'bi-300',
    selectedActivityId: 'ac-300a',
    users: defaultUsers(),
    previewRole: 'Project Manager',
    rbac: defaultRbac(),
    enabledModules: defaultEnabledModules(),
    ai: defaultAiSettings(),
  })
  return state
}

const SONORAN_SITES: Record<string, JobSite> = {
  'job-i10': {
    address: 'I-10 Frontage Rd at Tangerine Rd, Marana, AZ 85658',
    gate: 'Gate 2, west side. Flagger waves you in',
    gateEs: 'Puerta 2, lado oeste. El banderero te da el paso',
    parking: 'Gravel lot behind the ABC stockpile',
    parkingEs: 'Lote de grava atrás del material de base',
    superName: 'Rita Campos', superPhone: '520-555-0100', lat: 32.4245, lon: -111.1552, endDate: '2027-09-30', ldPerDay: 4200, overheadPerDay: 2650,
  },
  'job-marana': {
    address: 'W Grier Rd at N Sanders Rd, Marana, AZ 85653',
    gate: 'Gate 1 off Sanders. Code 4417',
    gateEs: 'Puerta 1 por Sanders. Código 4417',
    parking: 'East shoulder, nose out, hard hats on',
    parkingEs: 'Acotamiento este, de reversa, con casco puesto',
    superName: 'Rita Campos', superPhone: '520-555-0100', lat: 32.4367, lon: -111.2257, endDate: '2027-05-28', ldPerDay: 1850, overheadPerDay: 1420,
  },
}

/** Adds the v2 crews, tasks, gates, and evidence to a Sonoran workspace. Also upgrades one saved by v1. */
export function withSonoranOps(state: AppState): AppState {
  const anchor = workdayToday()
  const people = sonoranPeople(anchor)
  const known = new Set(state.rateBook.employees.map((row) => row.id))
  const fleet = new Set(state.equipment.map((row) => row.id))
  const next: AppState = {
    ...state,
    ...sonoranOps(anchor),
    rateBook: {
      ...state.rateBook,
      employees: [...state.rateBook.employees.map((row) => ({ ...people.patch[row.id], ...row })), ...people.add.filter((row) => !known.has(row.id))],
    },
    equipment: [...state.equipment, ...equipmentFleet().filter((row) => row.id === 'eq-mini' && !fleet.has(row.id))],
    jobs: state.jobs.map((job) => (SONORAN_SITES[job.id] ? { ...job, site: job.site ?? SONORAN_SITES[job.id] } : job)),
  }
  return seedVoice(next, anchor, 'emp-marisol', 'job-marana', 'tk-lat5')
}

export function createBlankState(): AppState {
  return {
    schemaVersion: SCHEMA_VERSION,
    ...emptyOps(workdayToday()),
    company: blankCompany(),
    rateBook: {
      laborClasses: [],
      employees: [],
      equipmentClasses: [],
      materials: [],
      subcontractors: [],
    },
    estimates: [],
    jobs: [],
    timecards: [],
    fieldNotes: [],
    tmTickets: [],
    changeOrders: [],
    dispatch: [],
    equipment: [],
    meterReadings: [],
    fuelEntries: [],
    workOrders: [],
    safety: [],
    incidentFreeSince: todayIso(),
    activeEstimateId: '',
    activeJobId: '',
    selectedBidItemId: '',
    selectedActivityId: '',
    users: blankUsers(),
    previewRole: 'Admin',
    rbac: defaultRbac(),
    enabledModules: defaultEnabledModules(),
    ai: defaultAiSettings(),
  }
}

export const CREWS = [
  { code: 'EXC-01', name: 'Earthwork crew' },
  { code: 'PIPE-02', name: 'Pipe crew' },
  { code: 'PAVE-01', name: 'Paving crew' },
  { code: 'CLR-01', name: 'Clearing crew' },
  { code: 'ABC-01', name: 'Base crew' },
  { code: 'CURB-01', name: 'Curb crew' },
  { code: 'MOB-01', name: 'Mobilization' },
  { code: 'BOX-01', name: 'Box culvert crew' },
  { code: 'STR-01', name: 'Structures crew' },
]

