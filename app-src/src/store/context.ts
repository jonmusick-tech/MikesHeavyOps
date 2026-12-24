import { createContext, useContext } from 'react'
import type { PlatformIndex, TenantMeta } from '../lib/platform'
import type { AppState, Estimate, Job } from '../types'
import type { Capability } from '../typesOps'
import type { StoreAction } from './actions'

export interface StoreValue {
  state: AppState
  /** Returns false when the current role is not allowed to make the change, or the unit is tagged out. */
  dispatch: (action: StoreAction) => boolean
  can: (capability: Capability) => boolean
  estimate: Estimate | undefined
  job: Job | undefined
  saveFailed: boolean
}

export const StoreContext = createContext<StoreValue | null>(null)

export function useStore(): StoreValue {
  const value = useContext(StoreContext)
  if (!value) throw new Error('useStore must be used within AppStoreProvider')
  return value
}

export interface PlatformValue {
  index: PlatformIndex
  tenant: TenantMeta
  switchTenant: (id: string) => void
  createTenant: (state: AppState) => TenantMeta | null
  deleteTenant: (id: string) => void
  updateMeta: (id: string, patch: Partial<TenantMeta>) => void
}

export const PlatformContext = createContext<PlatformValue | null>(null)

export function usePlatform(): PlatformValue {
  const value = useContext(PlatformContext)
  if (!value) throw new Error('usePlatform must be used within PlatformProvider')
  return value
}
