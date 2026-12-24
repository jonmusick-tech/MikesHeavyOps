import { Gateway, gatewayAdapters } from './gateway'
import { localBriefings, localErp, localEvidence, localIntelligence, localNotify, localShifts, localTenants, openMeteo, simulatedGps } from './local'
import { webSpeechAdapter } from './speech'
import type { Adapters } from './types'

const local: Adapters = {
  speech: webSpeechAdapter,
  intelligence: localIntelligence,
  weather: openMeteo,
  gps: simulatedGps,
  tenants: localTenants,
  notify: localNotify,
  erp: localErp,
  shifts: localShifts,
  evidence: localEvidence,
  briefings: localBriefings,
}

/** Set VITE_API_BASE_URL at build time to run against the hosted backend. The public demo leaves it empty. */
export const gateway: Gateway | null = import.meta.env.VITE_API_BASE_URL ? new Gateway(String(import.meta.env.VITE_API_BASE_URL)) : null
export const apiMode = gateway !== null

/** The one place that decides which implementation the app runs on. */
export const adapters: Adapters = gateway ? gatewayAdapters(gateway, local) : local

export type * from './types'
