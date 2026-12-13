import { describe, expect, it } from 'vitest'
import { checkImage, IMAGE_MAX_BYTES } from './image'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG = [0xff, 0xd8, 0xff, 0xe0]
const file = (bytes: number[], name: string, type: string, size = bytes.length) =>
  new File([new Uint8Array(bytes), new Uint8Array(Math.max(0, size - bytes.length))], name, { type })

describe('l’image jointe à un signalement (spec « Foyer et réglages », § 10.1)', () => {
  it('admet un PNG et un JPEG, et en dit le type lu dans le contenu, pas dans le nom ni dans le type annoncé', async () => {
    expect(await checkImage([file(PNG, 'capture.jpg', 'image/jpeg')])).toEqual({ ok: true, type: 'image/png' })
    expect(await checkImage([file(JPEG, 'photo', '')])).toEqual({ ok: true, type: 'image/jpeg' })
  })

  it('refuse ce qui n’est ni JPEG ni PNG, même nommé comme tel', async () => {
    expect(await checkImage([file([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 'anime.png', 'image/png')])).toEqual({ ok: false, reason: 'type' })
    expect(await checkImage([file([0x3c, 0x73, 0x76, 0x67], 'dessin.png', 'image/svg+xml')])).toEqual({ ok: false, reason: 'type' })
    expect(await checkImage([file(PNG.slice(0, 7), 'coupee.png', 'image/png')])).toEqual({ ok: false, reason: 'type' })
    expect(await checkImage([file([], 'vide.png', 'image/png')])).toEqual({ ok: false, reason: 'type' })
  })

  it('admet 2 Mio tout juste, refuse un octet de plus', async () => {
    expect(IMAGE_MAX_BYTES).toBe(2 * 1024 * 1024)
    expect(await checkImage([file(PNG, 'juste.png', 'image/png', IMAGE_MAX_BYTES)])).toMatchObject({ ok: true })
    expect(await checkImage([file(PNG, 'lourde.png', 'image/png', IMAGE_MAX_BYTES + 1)])).toEqual({ ok: false, reason: 'size' })
  })

  it('une seule image', async () => {
    expect(await checkImage([file(PNG, 'a.png', 'image/png'), file(JPEG, 'b.jpg', 'image/jpeg')])).toEqual({ ok: false, reason: 'count' })
    expect(await checkImage([])).toEqual({ ok: false, reason: 'count' })
  })
})
