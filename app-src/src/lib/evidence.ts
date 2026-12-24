import type { Attachment, AttachmentKind, EvidenceLinks, GeoStamp } from '../typesOps'
import { uid } from './format'

const DB = 'heavyops-evidence'
const STORE = 'files'

/** Browser demo caps. The hosted API sets its own. */
export const LIMITS: Record<AttachmentKind, number> = { photo: 15_000_000, video: 60_000_000, pdf: 25_000_000, plan: 25_000_000, file: 10_000_000 }

const TYPES: Record<string, { kind: AttachmentKind; ext: string[] }> = {
  'image/jpeg': { kind: 'photo', ext: ['jpg', 'jpeg'] },
  'image/png': { kind: 'photo', ext: ['png'] },
  'image/webp': { kind: 'photo', ext: ['webp'] },
  'image/heic': { kind: 'photo', ext: ['heic'] },
  'video/mp4': { kind: 'video', ext: ['mp4', 'm4v'] },
  'video/quicktime': { kind: 'video', ext: ['mov'] },
  'video/webm': { kind: 'video', ext: ['webm'] },
  'application/pdf': { kind: 'pdf', ext: ['pdf'] },
}

export const ACCEPT = Object.keys(TYPES).join(',')

/** The type a browser reports and the file extension both have to be on the list, and they have to agree. */
export function checkFile(name: string, mime: string, bytes: number): { kind: AttachmentKind } | { error: string } {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const type = TYPES[mime]
  if (!type || !type.ext.includes(ext)) return { error: `${name}: use a photo, video, or PDF.` }
  const kind = type.kind === 'pdf' && /plan|sheet|dwg|\bC-?\d/i.test(name) ? 'plan' : type.kind
  if (bytes === 0) return { error: `${name} is empty.` }
  if (bytes > LIMITS[kind]) return { error: `${name} is ${Math.round(bytes / 1e6)} MB. The limit here is ${LIMITS[kind] / 1e6} MB.` }
  return { kind }
}

export async function sha256(data: ArrayBuffer): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null
  const hash = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function store(id: string, blob: Blob): Promise<boolean> {
  try {
    const db = await open()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(blob, id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
    db.close()
    return true
  } catch {
    return false
  }
}

const session = new Map<string, Blob>()

export async function readBlob(id: string): Promise<Blob | null> {
  const held = session.get(id)
  if (held) return held
  try {
    const db = await open()
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).get(id)
      request.onsuccess = () => resolve((request.result as Blob | undefined) ?? null)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return blob
  } catch {
    return null
  }
}

const THUMB = 220

function draw(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, THUMB / Math.max(width, height, 1))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.62)
}

async function thumbnail(blob: Blob, kind: AttachmentKind): Promise<string> {
  try {
    if (kind === 'photo') {
      const bitmap = await createImageBitmap(blob)
      const data = draw(bitmap, bitmap.width, bitmap.height)
      bitmap.close()
      return data
    }
    if (kind === 'video') {
      const url = URL.createObjectURL(blob)
      try {
        const video = document.createElement('video')
        video.muted = true
        video.preload = 'auto'
        video.src = url
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('timeout')), 4000)
          video.onloadeddata = () => {
            clearTimeout(timer)
            resolve()
          }
          video.onerror = () => {
            clearTimeout(timer)
            reject(new Error('decode'))
          }
        })
        return draw(video, video.videoWidth, video.videoHeight)
      } finally {
        URL.revokeObjectURL(url)
      }
    }
  } catch {
    // HEIC and some codecs cannot be decoded here. The file is still stored and hashed.
  }
  return ''
}

/** Hash the original bytes, keep them on this device, and return metadata for the workspace record. */
export async function captureFile(file: File, by: { name: string; role: string }, links: EvidenceLinks, geo: GeoStamp | null): Promise<Attachment | { error: string }> {
  const check = checkFile(file.name, file.type, file.size)
  if ('error' in check) return check
  const id = uid('at')
  const [hash, thumb, saved] = await Promise.all([file.arrayBuffer().then(sha256), thumbnail(file, check.kind), store(id, file)])
  if (!saved) session.set(id, file)
  return {
    id,
    name: file.name.slice(0, 120),
    mime: file.type,
    bytes: file.size,
    kind: check.kind,
    sha256: hash,
    capturedAt: new Date().toISOString(),
    addedBy: by.name,
    addedRole: by.role,
    links,
    thumb,
    storage: saved ? 'device' : 'session',
    geo,
  }
}

export function sizeLabel(bytes: number): string {
  return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`
}

/** Re-encodes a photo from its pixels, which leaves EXIF, GPS, and device details behind. For anything sent to a client. */
export async function clientCopy(blob: Blob): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
    bitmap.close()
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
  } catch {
    return null
  }
}
