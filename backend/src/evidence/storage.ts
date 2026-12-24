export interface UploadGrant {
  url: string
  headers: Record<string, string>
}

export interface UploadSpec {
  key: string
  mime: string
  bytes: number
  /** Hex. */
  sha256: string
  ttlSeconds: number
}

/** Object storage. Keys are always built by the server, start with t/<tenant>/, and never contain anything a client typed. */
export interface Storage {
  presignPut(spec: UploadSpec): Promise<UploadGrant>
  presignGet(key: string, options: { mime: string; disposition: string; ttlSeconds: number }): Promise<string>
  /** Null when nothing was uploaded. */
  size(key: string): Promise<number | null>
  read(key: string): Promise<AsyncIterable<Uint8Array>>
  put(key: string, body: Uint8Array, mime: string): Promise<void>
  remove(key: string): Promise<void>
}
