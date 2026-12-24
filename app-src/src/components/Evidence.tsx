import { Camera, FileText, Film, Paperclip, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ACCEPT, captureFile, clientCopy, readBlob, sizeLabel } from '../lib/evidence'
import { reporterOf } from '../lib/flags'
import { stamp } from '../lib/format'
import { geoLabel } from '../lib/location'
import { toast } from '../lib/toast'
import { adapters } from '../services/adapters'
import { useStore } from '../store/context'
import type { Attachment, EvidenceLinks, GeoStamp } from '../typesOps'
import { Button } from './ui'

export function AttachButtons({ links, onAdded, geo, big, labels = ['Photo or video', 'File'] }: { links: EvidenceLinks; onAdded: (id: string) => void; geo: GeoStamp | null; big?: boolean; labels?: [string, string] }) {
  const { state, dispatch } = useStore()
  const camera = useRef<HTMLInputElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const add = async (list: FileList | null) => {
    if (!list?.length) return
    setBusy(true)
    for (const item of [...list].slice(0, 6)) {
      const result = await captureFile(item, reporterOf(state), links, geo)
      if ('error' in result) {
        toast(result.error, 'bad')
        continue
      }
      const stored = await adapters.evidence.upload(result, item).catch((error: unknown) => {
        toast(error instanceof Error ? `${item.name} is saved on this device. Upload failed: ${error.message}` : 'Upload failed', 'warn')
        return result
      })
      if (dispatch({ type: 'addAttachment', attachment: stored })) onAdded(stored.id)
    }
    setBusy(false)
  }

  const cls = big ? 'tap flex-1' : ''
  return (
    <div className="flex flex-wrap gap-2">
      <input ref={camera} type="file" accept="image/*,video/*" capture="environment" multiple className="hidden" onChange={(event) => { void add(event.target.files); event.target.value = '' }} data-testid="attach-camera" />
      <input ref={file} type="file" accept={ACCEPT} multiple className="hidden" onChange={(event) => { void add(event.target.files); event.target.value = '' }} data-testid="attach-file" />
      <Button className={cls} disabled={busy} onClick={() => camera.current?.click()}>
        <Camera size={big ? 20 : 14} /> {busy ? 'Adding…' : labels[0]}
      </Button>
      <Button className={cls} disabled={busy} onClick={() => file.current?.click()}>
        <Paperclip size={big ? 20 : 14} /> {labels[1]}
      </Button>
    </div>
  )
}

export function EvidenceStrip({ ids }: { ids: string[] }) {
  const { state } = useStore()
  const [open, setOpen] = useState<Attachment | null>(null)
  const rows = state.attachments.filter((row) => ids.includes(row.id))
  if (!rows.length) return null
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {rows.map((row) => (
          <button key={row.id} type="button" onClick={() => setOpen(row)} className="flex w-24 flex-col overflow-hidden rounded border border-line bg-white text-left" title={row.name}>
            <span className="grid h-16 w-full place-items-center bg-well text-muted">
              {row.thumb ? <img src={row.thumb} alt="" className="h-16 w-24 object-cover" /> : row.kind === 'video' ? <Film size={22} /> : <FileText size={22} />}
            </span>
            <span className="truncate px-1.5 py-1 text-[11px]">{row.name}</span>
          </button>
        ))}
      </div>
      {open ? <EvidenceViewer attachment={open} onClose={() => setOpen(null)} /> : null}
    </>
  )
}

function EvidenceViewer({ attachment, onClose }: { attachment: Attachment; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    let live = true
    let made = ''
    void readBlob(attachment.id).then(async (blob) => {
      if (blob) made = URL.createObjectURL(blob)
      const link = made || (await adapters.evidence.link(attachment, 'original').catch(() => null))
      if (!live) return
      if (link) setUrl(link)
      else setMissing(true)
    })
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [attachment])

  return (
    <div className="no-print fixed inset-0 z-[65] grid place-items-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label={attachment.name}>
      <button type="button" className="absolute inset-0" onClick={onClose} aria-label="Close preview" />
      <div className="relative max-h-full w-full max-w-2xl overflow-auto rounded-md bg-white">
        <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
          <div className="min-w-0 truncate text-sm font-semibold">{attachment.name}</div>
          <button type="button" className="grid h-10 w-10 shrink-0 place-items-center" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="grid min-h-40 place-items-center bg-navy p-2">
          {missing ? (
            <p className="p-6 text-sm text-white">The file is not on this device. Its record and hash are kept.</p>
          ) : !url ? (
            <p className="p-6 text-sm text-white">Opening…</p>
          ) : attachment.kind === 'photo' ? (
            <img src={url} alt={attachment.name} className="max-h-[60vh] max-w-full" />
          ) : attachment.kind === 'video' ? (
            <video src={url} controls className="max-h-[60vh] max-w-full" />
          ) : (
            <a className="btn btn-amber m-6" href={url} download={attachment.name}>
              Download {attachment.name}
            </a>
          )}
        </div>
        <dl className="grid gap-x-4 gap-y-1 p-3 text-[12px] sm:grid-cols-[110px_1fr]">
          <dt className="text-muted">Added</dt>
          <dd className="tabular">
            {stamp(attachment.capturedAt)} by {attachment.addedBy} ({attachment.capturedAt})
          </dd>
          <dt className="text-muted">Size</dt>
          <dd className="tabular">{sizeLabel(attachment.bytes)}</dd>
          <dt className="text-muted">Location</dt>
          <dd className="tabular">{geoLabel(attachment.geo)}</dd>
          <dt className="text-muted">SHA-256</dt>
          <dd className="break-all font-mono text-[11px]">{attachment.sha256 ?? 'Not available in this browser'}</dd>
        </dl>
        {attachment.kind === 'photo' && url ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-line p-3">
            <Button
              tone="amber"
              onClick={() => {
                void readBlob(attachment.id)
                  .then((blob) => (blob ? clientCopy(blob) : null))
                  .then((copy) => {
                    if (!copy) {
                      toast('This photo type cannot be cleaned here.', 'warn')
                      return
                    }
                    const link = document.createElement('a')
                    link.href = URL.createObjectURL(copy)
                    link.download = `${attachment.name.replace(/\.\w+$/, '')}-client.jpg`
                    link.click()
                    URL.revokeObjectURL(link.href)
                  })
              }}
            >
              Download client copy
            </Button>
            <span className="text-[12px] text-muted">Removes GPS and camera details. The original stays as evidence.</span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
