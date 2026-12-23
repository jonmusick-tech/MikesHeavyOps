import type { RateBook } from '../types'

export function createSeedRateBook(): RateBook {
  return {
    laborClasses: [
      { id: 'lc-supt', code: 'L-SUPT', name: 'Superintendent', baseRate: 58, burdenPct: 38 },
      { id: 'lc-fm', code: 'L-FM', name: 'Foreman', baseRate: 42, burdenPct: 38 },
      { id: 'lc-op', code: 'L-OP', name: 'Equipment Operator', baseRate: 36, burdenPct: 36 },
      { id: 'lc-pl', code: 'L-PL', name: 'Pipe Layer', baseRate: 29, burdenPct: 35 },
      { id: 'lc-fn', code: 'L-FN', name: 'Concrete Finisher', baseRate: 31, burdenPct: 35 },
      { id: 'lc-lab', code: 'L-LAB', name: 'Laborer', baseRate: 24, burdenPct: 34 },
      { id: 'lc-td', code: 'L-TD', name: 'Truck Driver', baseRate: 26, burdenPct: 34 },
    ],
    employees: [
      { id: 'emp-luis', name: 'Luis Herrera', laborClassId: 'lc-fm', role: 'Foreman', active: true },
      { id: 'emp-marisol', name: 'Marisol Vega', laborClassId: 'lc-fm', role: 'Foreman', active: true },
      { id: 'emp-hank', name: 'Hank Draper', laborClassId: 'lc-fm', role: 'Foreman', active: true },
      { id: 'emp-supt', name: 'Rita Campos', laborClassId: 'lc-supt', role: 'Superintendent', active: true },
      { id: 'emp-op1', name: 'Jake Morales', laborClassId: 'lc-op', role: 'Operator', active: true },
      { id: 'emp-op2', name: 'Chris Nguyen', laborClassId: 'lc-op', role: 'Operator', active: true },
      { id: 'emp-pl1', name: 'Andre Walsh', laborClassId: 'lc-pl', role: 'Laborer', active: true },
      { id: 'emp-lab1', name: 'Sofia Ruiz', laborClassId: 'lc-lab', role: 'Laborer', active: true },
      { id: 'emp-lab2', name: 'Ben Carter', laborClassId: 'lc-lab', role: 'Laborer', active: true },
      { id: 'emp-td1', name: 'Omar Singh', laborClassId: 'lc-td', role: 'Driver', active: true },
    ],
    equipmentClasses: [
      { id: 'ec-336', code: 'E-336', name: 'CAT 336 Excavator', klass: 'Excavator', ownershipRate: 85, operatingRate: 62 },
      { id: 'ec-d6', code: 'E-D6', name: 'CAT D6 Dozer', klass: 'Dozer', ownershipRate: 72, operatingRate: 48 },
      { id: 'ec-950', code: 'E-950', name: 'CAT 950 Loader', klass: 'Loader', ownershipRate: 58, operatingRate: 41 },
      { id: 'ec-140', code: 'E-140', name: 'CAT 140 Motor Grader', klass: 'Grader', ownershipRate: 68, operatingRate: 44 },
      { id: 'ec-rl', code: 'E-RL', name: 'Smooth Drum Roller', klass: 'Roller', ownershipRate: 32, operatingRate: 24 },
      { id: 'ec-wt', code: 'E-WT', name: 'Water Truck', klass: 'Truck', ownershipRate: 28, operatingRate: 22 },
      { id: 'ec-pv', code: 'E-PV', name: 'Asphalt Paver', klass: 'Paver', ownershipRate: 95, operatingRate: 70 },
      { id: 'ec-cr', code: 'E-CR', name: 'Hydraulic Crane', klass: 'Crane', ownershipRate: 110, operatingRate: 72 },
      { id: 'ec-lb', code: 'E-LB', name: 'Lowboy / Tractor', klass: 'Truck', ownershipRate: 48, operatingRate: 36 },
      { id: 'ec-cm', code: 'E-CM', name: 'Curb Machine', klass: 'Paver', ownershipRate: 54, operatingRate: 38 },
    ],
    materials: [
      { id: 'mat-rcp24', code: 'M-RCP', description: '24" Class III RCP', unit: 'LF', unitCost: 48.5, kind: 'Permanent Material' },
      { id: 'mat-rcp36', code: 'M-RCP36', description: '36" Class III RCP', unit: 'LF', unitCost: 92, kind: 'Permanent Material' },
      { id: 'mat-pvc', code: 'M-PVC', description: '12" C900 DR18 PVC', unit: 'LF', unitCost: 28.6, kind: 'Permanent Material' },
      { id: 'mat-abc', code: 'M-ABC', description: 'Aggregate base course', unit: 'TN', unitCost: 16.75, kind: 'Permanent Material' },
      { id: 'mat-hma', code: 'M-HMA', description: 'Hot mix asphalt', unit: 'TN', unitCost: 92.4, kind: 'Permanent Material' },
      { id: 'mat-con', code: 'M-CON', description: 'Class S concrete', unit: 'CY', unitCost: 168, kind: 'Permanent Material' },
      { id: 'mat-bed', code: 'M-BED', description: 'Bedding aggregate', unit: 'TN', unitCost: 18.4, kind: 'Construction Material' },
      { id: 'mat-reb', code: 'M-REB', description: 'Rebar', unit: 'TN', unitCost: 1420, kind: 'Permanent Material' },
      { id: 'mat-rr', code: 'M-RR', description: 'Dumped riprap', unit: 'CY', unitCost: 42, kind: 'Permanent Material' },
      { id: 'trk-dump', code: 'T-DUMP', description: 'Dump truck haul', unit: 'HR', unitCost: 92, kind: 'Trucking' },
    ],
    subcontractors: [
      { id: 'sub-mot', code: 'S-MOT', name: 'Temporary traffic control', unit: 'LS', unitCost: 186000 },
      { id: 'sub-dump', code: 'S-DUMP', name: 'Landfill / green-waste fees', unit: 'AC', unitCost: 1850 },
      { id: 'sub-test', code: 'S-TEST', name: 'Bac-T laboratory', unit: 'LS', unitCost: 6400 },
    ],
  }
}

export function emptyRateBook(): RateBook {
  return {
    laborClasses: [],
    employees: [],
    equipmentClasses: [],
    materials: [],
    subcontractors: [],
  }
}
