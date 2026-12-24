import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, type S3ClientConfig } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { Storage } from './storage'

export interface S3Options {
  bucket: string
  region: string
  endpoint?: string
  internalEndpoint?: string
  forcePathStyle: boolean
  /** Tests only. In production the SDK finds the workload's own role. */
  credentials?: S3ClientConfig['credentials']
}

export function createS3Storage(options: S3Options): Storage {
  const { bucket } = options
  const client = (endpoint?: string) =>
    new S3Client({
      region: options.region, endpoint, forcePathStyle: options.forcePathStyle, credentials: options.credentials,
      // We sign a SHA-256 ourselves. The SDK's default CRC would describe an empty body in a presigned URL.
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
    })
  const signer = client(options.endpoint)
  const worker = options.internalEndpoint ? client(options.internalEndpoint) : signer

  return {
    async presignPut({ key, mime, bytes, sha256, ttlSeconds }) {
      const checksum = Buffer.from(sha256, 'hex').toString('base64')
      const url = await getSignedUrl(
        signer,
        // IfNoneMatch makes the URL work once. Evidence cannot be replaced while the link is still valid.
        new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: mime, ContentLength: bytes, ChecksumSHA256: checksum, IfNoneMatch: '*' }),
        {
          expiresIn: ttlSeconds,
          // Without these two sets the SDK leaves the type and length unsigned and moves the checksum into the query, where nothing enforces it.
          signableHeaders: new Set(['host', 'content-type', 'content-length', 'x-amz-checksum-sha256', 'if-none-match']),
          unhoistableHeaders: new Set(['x-amz-checksum-sha256']),
        },
      )
      return { url, headers: { 'Content-Type': mime, 'x-amz-checksum-sha256': checksum, 'If-None-Match': '*' } }
    },
    presignGet: (key, { mime, disposition, ttlSeconds }) =>
      getSignedUrl(signer, new GetObjectCommand({ Bucket: bucket, Key: key, ResponseContentType: mime, ResponseContentDisposition: disposition, ResponseCacheControl: 'private, no-store' }), { expiresIn: ttlSeconds }),
    async size(key) {
      try {
        const head = await worker.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
        return head.ContentLength ?? 0
      } catch (error) {
        if (error instanceof Error && ['NotFound', 'NoSuchKey'].includes(error.name)) return null
        throw error
      }
    },
    async read(key) {
      const object = await worker.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      return object.Body as unknown as AsyncIterable<Uint8Array>
    },
    async put(key, body, mime) {
      await worker.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: mime, ContentLength: body.byteLength }))
    },
    async remove(key) {
      await worker.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
    },
  }
}
