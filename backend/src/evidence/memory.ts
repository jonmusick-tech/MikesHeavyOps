import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Storage, UploadGrant } from './storage'

interface Grant {
  method: 'PUT' | 'GET'
  key: string
  expires: number
  mime: string
  bytes?: number
  checksum?: string
  disposition?: string
}

export interface MemoryStorage extends Storage {
  readonly objects: Map<string, { body: Buffer; mime: string }>
  /** Checks what S3 would check from the signature. Returns an HTTP status. */
  acceptPut(token: string, headers: Record<string, string | undefined>, body: Buffer, sha256Base64: string): number
  acceptGet(token: string): { body: Buffer; mime: string; disposition: string } | null
}

/** For tests and `npm run dev`. Files live in this process and are gone when it stops. Its signed URLs point back at the API. */
export function createMemoryStorage(baseUrl: string): MemoryStorage {
  const secret = randomBytes(32)
  const objects = new Map<string, { body: Buffer; mime: string }>()
  const mac = (payload: string) => createHmac('sha256', secret).update(payload).digest('base64url')
  const sign = (grant: Grant) => {
    const payload = Buffer.from(JSON.stringify(grant)).toString('base64url')
    return `${payload}.${mac(payload)}`
  }
  const open = (token: string, method: Grant['method']): Grant | null => {
    const [payload = '', given = ''] = token.split('.')
    const want = Buffer.from(mac(payload))
    const have = Buffer.from(given)
    if (want.length !== have.length || !timingSafeEqual(want, have)) return null
    const grant = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Grant
    return grant.method === method && grant.expires > Date.now() ? grant : null
  }

  return {
    objects,
    async presignPut({ key, mime, bytes, sha256, ttlSeconds }): Promise<UploadGrant> {
      const checksum = Buffer.from(sha256, 'hex').toString('base64')
      const token = sign({ method: 'PUT', key, mime, bytes, checksum, expires: Date.now() + ttlSeconds * 1000 })
      return { url: `${baseUrl}/dev-storage/${token}`, headers: { 'Content-Type': mime, 'x-amz-checksum-sha256': checksum, 'If-None-Match': '*' } }
    },
    presignGet: async (key, { mime, disposition, ttlSeconds }) => `${baseUrl}/dev-storage/${sign({ method: 'GET', key, mime, disposition, expires: Date.now() + ttlSeconds * 1000 })}`,
    acceptPut(token, headers, body, sha256Base64) {
      const grant = open(token, 'PUT')
      if (!grant || headers['content-type'] !== grant.mime || headers['x-amz-checksum-sha256'] !== grant.checksum || body.length !== grant.bytes) return 403
      if (sha256Base64 !== grant.checksum) return 400
      if (objects.has(grant.key)) return 412
      objects.set(grant.key, { body, mime: grant.mime })
      return 200
    },
    acceptGet(token) {
      const grant = open(token, 'GET')
      const object = grant && objects.get(grant.key)
      return object ? { body: object.body, mime: grant.mime, disposition: grant.disposition ?? 'attachment' } : null
    },
    size: async (key) => objects.get(key)?.body.length ?? null,
    async read(key) {
      const object = objects.get(key)
      if (!object) throw new Error('No such object')
      return (async function* () {
        for (let at = 0; at < object.body.length; at += 65_536) yield object.body.subarray(at, at + 65_536)
      })()
    },
    async put(key, body, mime) {
      objects.set(key, { body: Buffer.from(body), mime })
    },
    async remove(key) {
      objects.delete(key)
    },
  }
}
