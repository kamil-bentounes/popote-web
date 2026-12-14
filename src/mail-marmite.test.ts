import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

const RGBA = 6
const BYTES_PER_PIXEL = 4

/** Le prédicteur d'un octet filtré (RFC 2083, § 6) : 0 aucun, 1 à gauche, 2 au-dessus, 3 la moyenne, 4 Paeth. */
function predictor(filter: number, left: number, up: number, upLeft: number): number {
  switch (filter) {
    case 0:
      return 0
    case 1:
      return left
    case 2:
      return up
    case 3:
      return (left + up) >> 1
    case 4: {
      const estimate = left + up - upLeft
      const [toLeft, toUp, toUpLeft] = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - upLeft)]
      if (toLeft <= toUp && toLeft <= toUpLeft) return left
      return toUp <= toUpLeft ? up : upLeft
    }
    default:
      throw new Error(`filtre PNG inconnu : ${filter}`)
  }
}

/** L'opacité de chaque pixel d'un PNG RGBA 8 bits, sans dépendance : les blocs `IDAT` décompressés, puis chaque ligne défiltrée. */
function decodeRgba(png: Buffer): { width: number; height: number; alphaAt: (x: number, y: number) => number } {
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  expect({ bitDepth: png.readUInt8(24), colorType: png.readUInt8(25), interlace: png.readUInt8(28) }).toEqual({ bitDepth: 8, colorType: RGBA, interlace: 0 })
  const data: Buffer[] = []
  for (let offset = 8; offset < png.length; ) {
    const length = png.readUInt32BE(offset)
    if (png.toString('latin1', offset + 4, offset + 8) === 'IDAT') data.push(png.subarray(offset + 8, offset + 8 + length))
    offset += 12 + length
  }
  const filtered = inflateSync(Buffer.concat(data))
  const stride = width * BYTES_PER_PIXEL
  const pixels = Buffer.alloc(stride * height)
  const decoded = (y: number, i: number) => (y >= 0 && i >= 0 ? pixels.readUInt8(y * stride + i) : 0)
  for (let y = 0; y < height; y++) {
    const filter = filtered.readUInt8(y * (stride + 1))
    for (let i = 0; i < stride; i++) {
      const raw = filtered.readUInt8(y * (stride + 1) + 1 + i)
      const left = decoded(y, i - BYTES_PER_PIXEL)
      pixels.writeUInt8((raw + predictor(filter, left, decoded(y - 1, i), decoded(y - 1, i - BYTES_PER_PIXEL))) & 0xff, y * stride + i)
    }
  }
  return { width, height, alphaAt: (x, y) => pixels.readUInt8(y * stride + x * BYTES_PER_PIXEL + 3) }
}

// Les mails de l'API (`<origine>/mails/marmite.png`) chargent cette image : même adresse pour tous, sans paramètre.
describe('l’image des mails', () => {
  const octets = readFileSync('public/mails/marmite.png')

  it('est un PNG de 240 × 240 pixels', () => {
    expect(octets.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    expect(octets.readUInt32BE(16)).toBe(240)
    expect(octets.readUInt32BE(20)).toBe(240)
  })

  it('reste légère : un mail ne pèse pas', () => {
    expect(octets.length).toBeLessThan(20_000)
  })

  it('n’a pas de fond : ses coins sont transparents, elle se pose sur le bandeau rose ou jaune du mail', () => {
    const { width, height, alphaAt } = decodeRgba(octets)
    const corners = [alphaAt(0, 0), alphaAt(width - 1, 0), alphaAt(0, height - 1), alphaAt(width - 1, height - 1)]
    expect(corners).toEqual([0, 0, 0, 0])
  })

  it('remplit le carré : le dessin en couvre presque toute la largeur', () => {
    const { width, height, alphaAt } = decodeRgba(octets)
    const drawnColumns = Array.from({ length: width }, (_, x) => x).filter((x) =>
      Array.from({ length: height }, (_, y) => y).some((y) => alphaAt(x, y) > 0),
    )
    expect((drawnColumns.at(-1) ?? 0) - (drawnColumns.at(0) ?? width) + 1).toBeGreaterThanOrEqual(width * 0.9)
  })
})
