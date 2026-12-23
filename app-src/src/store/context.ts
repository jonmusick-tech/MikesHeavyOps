import { createContext, useContext, type Dispatch } from 'react'
import type { AppState, Estimate, Job } from '../types'
import type { StoreAction } from './actions'

export interface StoreValue {
  state: AppState
  dispatch: Dispatch<StoreAction>
  estimate: Estimate | undefined
  job: Job | undefined
}

export const StoreContext = createContext<StoreValue | null>(null)

export function useStore(): StoreValue {
  const value = useContext(StoreContext)
  if (!value) throw new Error('useStore must be used within AppStoreProvider')
  return value
}
