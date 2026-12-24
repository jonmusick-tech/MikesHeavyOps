import { createContext, useContext } from 'react'
import type { RouteId } from '../types'

export interface VoiceRequest {
  /** Form field waiting for text. The note is still logged in full. */
  target?: { label: string; onText: (text: string) => void }
  taskId?: string
  jobId?: string
  /** Reopen an existing record for review. */
  recordId?: string
}

export interface FlagRequest {
  taskId?: string
  jobId?: string
}

export interface UiValue {
  openVoice: (request?: VoiceRequest) => void
  openFlag: (request?: FlagRequest) => void
  go: (route: RouteId, extras?: { estimateId?: string; jobId?: string }) => void
}

export const UiContext = createContext<UiValue | null>(null)

export function useUi(): UiValue {
  const value = useContext(UiContext)
  if (!value) throw new Error('useUi must be used within the app shell')
  return value
}
