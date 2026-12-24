import type { AttachmentKind } from '../shared/typesOps'

const MB = 1_000_000

interface FileType {
  kind: AttachmentKind | 'audio'
  ext: string[]
  maxBytes: number
  magic: (head: Buffer) => boolean
  /** Can carry script or a macro, so the browser must save it and never open it in our origin. */
  download?: true
  cad?: true
}

const ascii = (head: Buffer, at: number, text: string) => head.subarray(at, at + text.length).toString('latin1') === text
const brand = (head: Buffer) => (ascii(head, 4, 'ftyp') ? head.subarray(8, 12).toString('latin1') : '')
const HEIC = ['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1']
const mp4 = (head: Buffer) => brand(head) !== '' && !HEIC.includes(brand(head)) && brand(head) !== 'qt  '
const ebml = (head: Buffer) => head.readUInt32BE(0) === 0x1a45dfa3

export const FILE_TYPES: Record<string, FileType> = {
  'image/jpeg': { kind: 'photo', ext: ['jpg', 'jpeg'], maxBytes: 25 * MB, magic: (head) => head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff },
  'image/png': { kind: 'photo', ext: ['png'], maxBytes: 25 * MB, magic: (head) => head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/webp': { kind: 'photo', ext: ['webp'], maxBytes: 25 * MB, magic: (head) => ascii(head, 0, 'RIFF') && ascii(head, 8, 'WEBP') },
  'image/heic': { kind: 'photo', ext: ['heic'], maxBytes: 25 * MB, magic: (head) => HEIC.includes(brand(head)) },
  'video/mp4': { kind: 'video', ext: ['mp4', 'm4v'], maxBytes: 250 * MB, magic: mp4 },
  'video/quicktime': { kind: 'video', ext: ['mov'], maxBytes: 250 * MB, magic: (head) => brand(head) === 'qt  ' || ['moov', 'mdat', 'wide', 'free'].some((atom) => ascii(head, 4, atom)) },
  'video/webm': { kind: 'video', ext: ['webm'], maxBytes: 250 * MB, magic: ebml },
  'application/pdf': { kind: 'pdf', ext: ['pdf'], maxBytes: 50 * MB, magic: (head) => ascii(head, 0, '%PDF-'), download: true },
  'audio/mp4': { kind: 'audio', ext: ['m4a', 'mp4'], maxBytes: 25 * MB, magic: mp4 },
  'audio/x-m4a': { kind: 'audio', ext: ['m4a'], maxBytes: 25 * MB, magic: mp4 },
  'audio/mpeg': { kind: 'audio', ext: ['mp3'], maxBytes: 25 * MB, magic: (head) => ascii(head, 0, 'ID3') || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) },
  'audio/wav': { kind: 'audio', ext: ['wav'], maxBytes: 25 * MB, magic: (head) => ascii(head, 0, 'RIFF') && ascii(head, 8, 'WAVE') },
  'audio/ogg': { kind: 'audio', ext: ['ogg', 'oga'], maxBytes: 25 * MB, magic: (head) => ascii(head, 0, 'OggS') },
  'audio/webm': { kind: 'audio', ext: ['webm'], maxBytes: 25 * MB, magic: ebml },
  'image/vnd.dwg': { kind: 'plan', ext: ['dwg'], maxBytes: 100 * MB, magic: (head) => ascii(head, 0, 'AC10'), download: true, cad: true },
  'image/vnd.dxf': { kind: 'plan', ext: ['dxf'], maxBytes: 100 * MB, magic: (head) => ascii(head, 0, 'AutoCAD Binary DXF') || /^\s*0\r?\n\s*SECTION/.test(head.toString('latin1')), download: true, cad: true },
}

/** Enough to recognize every type above. */
export const HEAD_BYTES = 64

export const magicMatches = (mime: string, head: Buffer): boolean => head.length >= 12 && (FILE_TYPES[mime]?.magic(head) ?? false)

export interface FileCheck {
  kind: FileType['kind']
  mime: string
  ext: string
  name: string
}

/** The declared type, the extension, and the size have to agree before a URL is signed. The bytes are checked on completion. */
export function checkUpload(input: { name: string; mime: string; bytes: number }, options: { cad: boolean }): FileCheck | { error: string } {
  // MediaRecorder reports audio/webm;codecs=opus. Only the base type is signed.
  const mime = input.mime.split(';')[0].trim().toLowerCase()
  const name = displayName(input.name)
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
  const type = Object.hasOwn(FILE_TYPES, mime) ? FILE_TYPES[mime] : undefined
  if (!type || (type.cad && !options.cad)) return { error: 'That file type is not accepted.' }
  if (!type.ext.includes(ext)) return { error: 'The file extension does not match its type.' }
  if (input.bytes < 12) return { error: 'The file is empty.' }
  if (input.bytes > type.maxBytes) return { error: `The limit for this type is ${type.maxBytes / MB} MB.` }
  return { kind: type.kind, mime, ext, name }
}

/** Shown to people and used in Content-Disposition. Never used to build a storage path. */
export function displayName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? ''
  return base.replace(/[\u0000-\u001f\u007f"<>|:*?\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/^\.+/, '').trim().slice(-120) || 'file'
}

export function contentDisposition(mime: string, name: string): string {
  const mode = FILE_TYPES[mime]?.download === undefined && Object.hasOwn(FILE_TYPES, mime) ? 'inline' : 'attachment'
  const plain = name.replace(/[^\w.\- ]/g, '_')
  return `${mode}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)}`
}
