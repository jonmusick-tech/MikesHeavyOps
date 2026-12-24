/**
 * Makes a copy of a photo that is safe to send outside the company. No pixels are decoded or changed. Only the parts of
 * the container that carry metadata are left out: EXIF (GPS, device, serial numbers), XMP, IPTC, comments, and anything
 * after the end of the image, which is where phones hide a second full copy with its own GPS.
 */
export interface MetadataStripper {
  supports(mime: string): boolean
  /** Throws when the file does not parse. The caller must refuse then, and never fall back to the original. */
  strip(file: Buffer, mime: string): Buffer
}

export const stripper: MetadataStripper = {
  supports: (mime) => Object.hasOwn(STRIP, mime),
  strip: (file, mime) => STRIP[mime](file),
}

const STRIP: Record<string, (file: Buffer) => Buffer> = { 'image/jpeg': stripJpeg, 'image/png': stripPng, 'image/webp': stripWebp }

const bad = (what: string) => new Error(`Not a readable ${what}`)

function stripJpeg(file: Buffer): Buffer {
  if (file.readUInt16BE(0) !== 0xffd8) throw bad('JPEG')
  const keep: Buffer[] = [file.subarray(0, 2)]
  let orientation = 1
  let at = 2
  while (at < file.length) {
    if (file[at] !== 0xff) throw bad('JPEG')
    let marker = file[at + 1]
    while (marker === 0xff) marker = file[(at += 1) + 1]
    if (marker === undefined) throw bad('JPEG')
    if (marker === 0xd9) {
      keep.push(Buffer.from([0xff, 0xd9]))
      if (orientation !== 1) keep.splice(1, 0, rotationTag(orientation))
      return Buffer.concat(keep)
    }
    const size = at + 4 <= file.length ? file.readUInt16BE(at + 2) : 0
    const end = at + 2 + size
    if (size < 2 || end > file.length) throw bad('JPEG')
    const segment = file.subarray(at, end)
    const label = segment.subarray(4, 18).toString('latin1')
    if (marker === 0xe1 && label.startsWith('Exif\0\0')) orientation = readOrientation(segment.subarray(10))
    // APP0 is the JFIF header, APP2 ICC is the color profile, and APP14 tells a decoder how color was encoded. The picture needs those.
    const needed = marker === 0xe0 || (marker === 0xe2 && label.startsWith('ICC_PROFILE\0')) || (marker === 0xee && label.startsWith('Adobe'))
    const metadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe
    if (!metadata || needed) keep.push(segment)
    at = end
    if (marker === 0xda) {
      // Compressed data runs to the next real marker. FF00 is an escaped byte and FFD0 to FFD7 are restart points.
      const start = at
      while (at + 1 < file.length && !(file[at] === 0xff && file[at + 1] !== 0 && !(file[at + 1] >= 0xd0 && file[at + 1] <= 0xd7))) at += 1
      if (at + 1 >= file.length) throw bad('JPEG')
      keep.push(file.subarray(start, at))
    }
  }
  throw bad('JPEG')
}

/** Reads one number: how the camera was held. */
function readOrientation(tiff: Buffer): number {
  try {
    const little = tiff.toString('latin1', 0, 2) === 'II'
    const u16 = (offset: number) => (little ? tiff.readUInt16LE(offset) : tiff.readUInt16BE(offset))
    const ifd = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4)
    for (let i = 0; i < u16(ifd); i += 1) {
      const entry = ifd + 2 + i * 12
      if (u16(entry) === 0x0112) return u16(entry + 8) >= 1 && u16(entry + 8) <= 8 ? u16(entry + 8) : 1
    }
  } catch {
    // A broken EXIF block is being thrown away anyway.
  }
  return 1
}

/** A new EXIF block holding rotation and nothing else. Without it, most phone photos would open sideways. */
function rotationTag(orientation: number): Buffer {
  return Buffer.from([
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
    0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ])
}

/** Everything the picture itself needs. Anything not listed, known or not, is left out. */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT'])

function stripPng(file: Buffer): Buffer {
  const keep: Buffer[] = [file.subarray(0, 8)]
  for (let at = 8; at + 12 <= file.length; ) {
    const end = at + 12 + file.readUInt32BE(at)
    if (end > file.length) throw bad('PNG')
    const type = file.toString('latin1', at + 4, at + 8)
    if (PNG_KEEP.has(type)) keep.push(file.subarray(at, end))
    if (type === 'IEND') return Buffer.concat(keep)
    at = end
  }
  throw bad('PNG')
}

const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP'])

function stripWebp(file: Buffer): Buffer {
  if (file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WEBP') throw bad('WebP')
  const total = Math.min(file.length, 8 + file.readUInt32LE(4))
  const keep: Buffer[] = []
  let picture = false
  for (let at = 12; at + 8 <= total; ) {
    const type = file.toString('latin1', at, at + 4)
    const size = file.readUInt32LE(at + 4)
    const end = at + 8 + size + (size % 2)
    if (at + 8 + size > total) throw bad('WebP')
    if (WEBP_KEEP.has(type)) {
      const chunk = Buffer.from(file.subarray(at, end))
      // Clears the two header bits that announce EXIF and XMP.
      if (type === 'VP8X') chunk[8] &= ~0x0c
      keep.push(chunk)
      picture ||= type === 'VP8 ' || type === 'VP8L' || type === 'ANMF'
    }
    at = end
  }
  if (!picture) throw bad('WebP')
  const body = Buffer.concat(keep)
  const header = Buffer.from(file.subarray(0, 12))
  header.writeUInt32LE(body.length + 4, 4)
  return Buffer.concat([header, body])
}
