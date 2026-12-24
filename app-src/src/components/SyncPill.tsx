import { CloudOff, HardDriveDownload, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from '../lib/toast'
import { adapters, apiMode } from '../services/adapters'
import { usePlatform, useStore } from '../store/context'

function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

/** Counts audited changes the sync adapter has not acknowledged. In this build the adapter is a local loopback. */
export function SyncPill() {
  const { state, dispatch, saveFailed } = useStore()
  const { tenant } = usePlatform()
  const online = useOnline()
  const last = state.audit[state.audit.length - 1]?.seq ?? 0
  const queued = Math.max(0, last - state.syncedSeq)
  const wasOffline = useRef(false)
  useEffect(() => {
    if (!online) wasOffline.current = true
  }, [online])

  useEffect(() => {
    if (!online || queued === 0) return
    let live = true
    const id = window.setTimeout(() => {
      void adapters.erp.push(tenant.id, state.syncedSeq, last).then((seq) => {
        if (!live) return
        dispatch({ type: 'ackSync', seq })
        if (wasOffline.current) toast(`Back online. ${queued} queued change${queued === 1 ? '' : 's'} cleared.`)
        wasOffline.current = false
      })
    }, 400)
    return () => {
      live = false
      window.clearTimeout(id)
    }
  }, [online, queued, last, state.syncedSeq, tenant.id, dispatch])

  if (saveFailed) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-bad px-2 py-1 text-[11px] font-semibold text-white" title="Browser storage is full. Export a backup and remove old snapshots.">
        <TriangleAlert size={13} /> Not saved
      </span>
    )
  }
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold ${online ? 'bg-white/10 text-[#d7e2ec]' : 'bg-amber text-[#1a1406]'}`}
      title={online ? (apiMode ? 'Changes sync to your company workspace.' : 'Everything is stored in this browser. This demo has no cloud copy.') : 'You can keep working. Changes are saved here and queued.'}
      data-testid="sync-pill"
    >
      {online ? <HardDriveDownload size={13} /> : <CloudOff size={13} />}
      <span className="tabular">{online ? (queued > 2 ? `Clearing ${queued}` : apiMode ? 'Synced' : 'Saved here') : `Offline · ${queued} queued`}</span>
    </span>
  )
}
