import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { loadPlatform, newTenantMeta, removeTenant, savePlatform, saveTenant, type PlatformIndex, type TenantMeta } from '../lib/platform'
import type { AppState } from '../types'
import { PlatformContext, type PlatformValue } from './context'

export function PlatformProvider({ children }: { children: ReactNode }) {
  const [index, setIndex] = useState<PlatformIndex>(loadPlatform)

  useEffect(() => {
    savePlatform(index)
  }, [index])

  const switchTenant = useCallback((id: string) => {
    setIndex((prev) => (prev.tenants.some((row) => row.id === id) ? { ...prev, activeTenantId: id } : prev))
  }, [])

  const createTenant = useCallback((state: AppState): TenantMeta | null => {
    const meta = newTenantMeta(state)
    if (!saveTenant(meta.id, state)) return null
    setIndex((prev) => ({ ...prev, activeTenantId: meta.id, tenants: [...prev.tenants, meta] }))
    return meta
  }, [])

  const deleteTenant = useCallback((id: string) => {
    removeTenant(id)
    setIndex((prev) => {
      const tenants = prev.tenants.filter((row) => row.id !== id)
      return tenants.length ? { ...prev, tenants, activeTenantId: prev.activeTenantId === id ? tenants[0].id : prev.activeTenantId } : prev
    })
  }, [])

  const updateMeta = useCallback((id: string, patch: Partial<TenantMeta>) => {
    setIndex((prev) => ({ ...prev, tenants: prev.tenants.map((row) => (row.id === id ? { ...row, ...patch } : row)) }))
  }, [])

  const value = useMemo<PlatformValue>(
    () => ({ index, tenant: index.tenants.find((row) => row.id === index.activeTenantId) ?? index.tenants[0], switchTenant, createTenant, deleteTenant, updateMeta }),
    [index, switchTenant, createTenant, deleteTenant, updateMeta],
  )
  return <PlatformContext.Provider value={value}>{children}</PlatformContext.Provider>
}
