import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createS3Storage } from '../src/evidence/s3'
import { stripper } from '../src/evidence/strip'
import { createWorld, type Client, type World } from './helpers'

const segment = (marker: number, body: Buffer) => Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body])
const GPS = 'GPSLatitude 32.4368'
/** JPEG with EXIF, XMP, a comment, a scan, and a second image hidden after the end. */
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8]), segment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')), segment(0xe1, Buffer.from(`Exif\0\0MM\0*${GPS}`, 'latin1')), segment(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0${GPS}`, 'latin1')), segment(0xfe, Buffer.from(GPS)),
  segment(0xdb, Buffer.alloc(65, 1)), segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]), Buffer.from([0xff, 0xd9]), Buffer.from(`trailer ${GPS}`),
])
const chunk = (type: string, body: Buffer) => {
  const size = Buffer.alloc(4)
  size.writeUInt32BE(body.length)
  return Buffer.concat([size, Buffer.from(type, 'latin1'), body, Buffer.alloc(4)])
}
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.alloc(13)), chunk('eXIf', Buffer.from(GPS)), chunk('tEXt', Buffer.from(GPS)), chunk('IDAT', Buffer.from('pixels')), chunk('IEND', Buffer.alloc(0))])
const webp = (() => {
  const part = (type: string, body: Buffer) => {
    const size = Buffer.alloc(4)
    size.writeUInt32LE(body.length)
    return Buffer.concat([Buffer.from(type, 'latin1'), size, body, Buffer.alloc(body.length % 2)])
  }
  const body = Buffer.concat([part('VP8X', Buffer.from([0x0c, 0, 0, 0, 1, 0, 0, 1, 0, 0])), part('VP8 ', Buffer.from('pixels')), part('EXIF', Buffer.from(GPS)), part('XMP ', Buffer.from(GPS))])
  const head = Buffer.alloc(12)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(body.length + 4, 4)
  head.write('WEBP', 8, 'latin1')
  return Buffer.concat([head, body])
})()

const hash = (body: Buffer) => createHash('sha256').update(body).digest('hex')

let world: World
let worker: Client, boss: Client, other: Client
beforeAll(async () => {
  world = await createWorld()
  ;[worker, boss, other] = await Promise.all([world.login('sonoran', 'worker'), world.login('sonoran', 'boss'), world.login('copperstate', 'admin')])
})

const spec = (body: Buffer, extra: object = {}) => ({ name: 'west wall.jpg', mime: 'image/jpeg', bytes: body.length, sha256: hash(body), links: { jobId: 'job-marana', taskId: 'tk-lat5' }, capturedAt: new Date().toISOString(), ...extra })
const path = (url: string) => url.replace('http://storage.test', '')

async function upload(client: Client, body: Buffer, extra: object = {}, sent = body) {
  const slot = await client.post('/v1/evidence/presign', spec(body, extra))
  if (slot.status !== 200) return { slot, put: 0, done: null }
  const put = await world.app.server.inject({ method: 'PUT', url: path(slot.body.upload.url), headers: slot.body.upload.headers, payload: sent })
  return { slot, put: put.statusCode, done: await client.post(`/v1/evidence/${slot.body.evidenceId}/complete`, {}) }
}
const download = async (client: Client, id: string, variant = '') => {
  const link = await client.get(`/v1/evidence/${id}/url${variant}`)
  return { status: link.status, code: link.body.error?.code, file: link.status === 200 ? await world.app.server.inject({ method: 'GET', url: path(link.body.url) }) : null }
}

describe('uploads', () => {
  it('stores a photo under a server-made key and returns it untouched', async () => {
    const { slot, put, done } = await upload(worker, jpeg)
    expect([put, done?.body.status]).toEqual([200, 'ready'])
    const { file } = await download(boss, slot.body.evidenceId)
    expect(file!.rawPayload.equals(jpeg)).toBe(true)
    for (const key of world.storage.objects.keys()) expect(key).toMatch(/^t\/sonoran\/(evidence|client)\/[0-9a-f-]{36}\.jpg$/)
  })

  it('refuses wrong types, disguised files, bad sizes, and path tricks', async () => {
    const code = async (extra: object) => (await worker.post('/v1/evidence/presign', spec(jpeg, extra))).status
    expect(await code({ name: 'a.exe', mime: 'application/x-msdownload' })).toBe(422)
    expect(await code({ name: 'a.svg', mime: 'image/svg+xml' })).toBe(422)
    expect(await code({ name: 'a.html', mime: 'image/jpeg' })).toBe(422)
    expect(await code({ name: 'a.dwg', mime: 'image/vnd.dwg' })).toBe(422)
    expect(await code({ bytes: 26_000_000 })).toBe(422)
    expect(await code({ bytes: -1 })).toBe(400)
    expect(await code({ sha256: 'nope' })).toBe(400)
    const sneaky = await worker.post('/v1/evidence/presign', spec(jpeg, { name: '../../copperstate/evil.jpg' }))
    expect(Buffer.from(path(sneaky.body.upload.url).split('/')[2].split('.')[0], 'base64url').toString()).not.toContain('copperstate')
    expect((await worker.post('/v1/evidence/presign', spec(jpeg, { links: { jobId: 'job-flo' } }))).status).toBe(400)
  })

  it('rejects and deletes a file whose contents are not what was promised', async () => {
    const script = Buffer.from('<script>alert(1)</script> padding padding')
    const { put, done, slot } = await upload(worker, script)
    expect([put, done?.body.status]).toEqual([200, 'rejected'])
    expect((await download(boss, slot.body.evidenceId)).code).toBe('not_ready')
    expect([...world.storage.objects.keys()].some((key) => key.includes(slot.body.evidenceId))).toBe(false)
  })

  it('binds the link to one file, one time', async () => {
    const slot = (await worker.post('/v1/evidence/presign', spec(jpeg))).body
    const send = (payload: Buffer, headers = slot.upload.headers) => world.app.server.inject({ method: 'PUT', url: path(slot.upload.url), headers, payload })
    expect((await send(Buffer.concat([jpeg, Buffer.from('x')]))).statusCode).toBe(403)
    expect((await send(jpeg, { ...slot.upload.headers, 'Content-Type': 'text/html' })).statusCode).toBe(403)
    expect((await send(jpeg)).statusCode).toBe(200)
    expect((await send(jpeg)).statusCode).toBe(412)
  })

  it('quarantines a file when the scanner finds something or does not answer', async () => {
    const infected = await createWorld({}, { scanner: { name: 'fake', scan: async () => ({ clean: false, threat: 'Eicar' }) } })
    const down = await createWorld({}, { scanner: { name: 'fake', scan: async () => { throw new Error('down') } } })
    for (const [place, want] of [[infected, 'rejected'], [down, 'scanning']] as const) {
      const client = await place.login('sonoran', 'worker')
      const slot = (await client.post('/v1/evidence/presign', spec(jpeg))).body
      await place.app.server.inject({ method: 'PUT', url: path(slot.upload.url), headers: slot.upload.headers, payload: jpeg })
      expect((await client.post(`/v1/evidence/${slot.evidenceId}/complete`, {})).body.status).toBe(want)
      expect((await client.get(`/v1/evidence/${slot.evidenceId}/url`)).status).toBe(409)
    }
  })
})

describe('access to files', () => {
  it('never crosses tenants, even for an administrator with the id', async () => {
    const { slot } = await upload(worker, jpeg)
    const id = slot.body.evidenceId
    expect((await other.get(`/v1/evidence/${id}/url`)).status).toBe(404)
    expect((await other.post(`/v1/evidence/${id}/complete`, {})).status).toBe(404)
    const { rows } = await world.db.tenant('copperstate', (sql) => sql.query('SELECT 1 FROM evidence WHERE id = $1', [id]))
    expect(rows).toEqual([])
  })
})

describe('client copies', () => {
  it('drop EXIF, XMP, comments, and anything after the image', () => {
    for (const [mime, body] of [['image/jpeg', jpeg], ['image/png', png], ['image/webp', webp]] as const) {
      expect(body.includes('GPSLatitude')).toBe(true)
      const clean = stripper.strip(body, mime)
      expect(clean.includes('GPSLatitude'), mime).toBe(false)
      expect(clean.length).toBeGreaterThan(20)
    }
    const clean = stripper.strip(jpeg, 'image/jpeg')
    expect(clean.includes(Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]))).toBe(true)
    expect(() => stripper.strip(jpeg.subarray(0, 60), 'image/jpeg')).toThrow()
  })

  it('are served without metadata, and refused for types that cannot be cleaned', async () => {
    const { slot } = await upload(worker, jpeg)
    const copy = await download(boss, slot.body.evidenceId, '?variant=client')
    expect(copy.file!.rawPayload.includes('GPSLatitude')).toBe(false)
    const pdf = Buffer.from('%PDF-1.7 plan sheet C-4')
    const plan = await upload(worker, pdf, { name: 'C-4.pdf', mime: 'application/pdf' })
    expect(plan.done?.body.status).toBe('ready')
    expect((await download(boss, plan.slot.body.evidenceId, '?variant=client')).code).toBe('no_client_copy')
    expect((await download(boss, plan.slot.body.evidenceId)).file!.headers['content-disposition']).toMatch(/^attachment/)
  })
})

describe('S3 links', () => {
  it('sign the type, length, hash, and write-once rule', async () => {
    const storage = createS3Storage({ bucket: 'evidence-bucket', region: 'us-west-2', forcePathStyle: false, credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'x' } })
    const { url, headers } = await storage.presignPut({ key: 't/sonoran/evidence/x.jpg', mime: 'image/jpeg', bytes: jpeg.length, sha256: hash(jpeg), ttlSeconds: 300 })
    const query = new URL(url).searchParams
    expect(query.get('X-Amz-SignedHeaders')?.split(';').sort()).toEqual(['content-length', 'content-type', 'host', 'if-none-match', 'x-amz-checksum-sha256'])
    expect(query.get('X-Amz-Expires')).toBe('300')
    expect(headers['x-amz-checksum-sha256']).toBe(createHash('sha256').update(jpeg).digest('base64'))
    expect(new URL(url).pathname).toBe('/t/sonoran/evidence/x.jpg')
  })
})
