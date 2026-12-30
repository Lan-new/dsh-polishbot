// T-45 test fixtures: minimal structurally valid PNG / JPEG / WebP buffers.
// These are crafted so the engine's real magic/structure validation accepts
// them; host routes and engine tests reuse the same bytes.

const PNG_1X1_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

/** A minimal PNG; `totalBytes` adds a padding chunk before IEND (for size-limit tests). */
export function makePng(totalBytes = 0) {
  const base = Buffer.from(PNG_1X1_BASE64, 'base64')
  if (!totalBytes || totalBytes <= base.length) return Buffer.from(base)
  const extra = totalBytes - base.length
  if (extra < 12) return Buffer.from(base)
  const dataLen = extra - 12
  const chunk = Buffer.alloc(12 + dataLen)
  chunk.writeUInt32BE(dataLen, 0)
  chunk.write('tEXt', 4, 'ascii')
  // data + CRC left as zero bytes: the T-45 validator only checks structure.
  return Buffer.concat([base.subarray(0, base.length - 12), chunk, base.subarray(base.length - 12)])
}

/** A minimal JPEG: SOI + APP0 + optional pad + SOF0 + EOI. */
export function makeJpeg(pad = 0) {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00])
  const sof0 = Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00])
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, Buffer.alloc(pad), sof0, Buffer.from([0xff, 0xd9])])
}

/** A minimal WebP: RIFF + size + WEBP + VP8 chunk. */
export function makeWebp(dataLength = 10) {
  const payload = Buffer.alloc(Math.max(1, dataLength), 0x11)
  const total = 20 + payload.length
  const header = Buffer.alloc(20)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(total - 8, 4)
  header.write('WEBP', 8, 'ascii')
  header.write('VP8 ', 12, 'ascii')
  header.writeUInt32LE(payload.length, 16)
  return Buffer.concat([header, payload])
}

export const TINY_PNG = makePng()
export const TINY_JPEG = makeJpeg()
export const TINY_WEBP = makeWebp()
