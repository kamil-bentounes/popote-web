import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PHOTO_MAX_BYTES, PhotoTooHeavy, PhotoUnreadable, shrinkPhoto } from './photo'

// happy-dom ne décode ni ne dessine d'image : un décodage à la taille voulue, et un canevas qui note ce qu'on y dessine et ce qu'il encode.
type Bitmap = { width: number; height: number; close: () => void }

let bitmap: Bitmap
let encoded: Blob | null
const decode = vi.fn<(file: Blob, options?: ImageBitmapOptions) => Promise<Bitmap>>()
const drawImage = vi.fn<(image: Bitmap, x: number, y: number, width: number, height: number) => void>()
const toBlob = vi.fn<(this: HTMLCanvasElement, callback: BlobCallback, type?: string, quality?: number) => void>()

beforeEach(() => {
  bitmap = { width: 4000, height: 3000, close: vi.fn<() => void>() }
  encoded = new Blob([new Uint8Array(1000)], { type: 'image/jpeg' })
  decode.mockImplementation(async () => bitmap)
  toBlob.mockImplementation(function (callback) {
    callback(encoded)
  })
  vi.stubGlobal('createImageBitmap', decode)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(toBlob)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

const taken = new File([new Uint8Array(10)], 'IMG_0001.HEIC', { type: 'image/heic' })

describe('la photo réduite sur l’appareil (§ 11.2)', () => {
  it('ramène le plus grand côté à 2 048 px, en gardant les proportions, et la ré-encode en JPEG : ses métadonnées ne passent pas', async () => {
    const photo = await shrinkPhoto(taken)

    expect(decode).toHaveBeenCalledWith(taken, { imageOrientation: 'from-image' })
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 2048, 1536)
    const canvas = toBlob.mock.contexts[0]!
    expect([canvas.width, canvas.height]).toEqual([2048, 1536])
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', expect.any(Number))
    expect(photo).toBe(encoded)
    expect(bitmap.close).toHaveBeenCalled()
  })

  it('une photo en hauteur est réduite par sa hauteur', async () => {
    bitmap = { ...bitmap, width: 3024, height: 4032 }
    await shrinkPhoto(taken)
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1536, 2048)
  })

  it('une petite photo garde sa taille, mais passe quand même par le ré-encodage', async () => {
    bitmap = { ...bitmap, width: 800, height: 600 }
    await shrinkPhoto(taken)
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 800, 600)
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', expect.any(Number))
  })

  it('un fichier que le navigateur ne sait pas lire est illisible, et n’est pas envoyé', async () => {
    decode.mockRejectedValue(new DOMException('', 'InvalidStateError'))
    await expect(shrinkPhoto(taken)).rejects.toBeInstanceOf(PhotoUnreadable)
    expect(toBlob).not.toHaveBeenCalled()
  })

  it('un canevas qui n’encode rien rend la photo illisible ; l’image décodée est rendue au navigateur quand même', async () => {
    encoded = null
    await expect(shrinkPhoto(taken)).rejects.toBeInstanceOf(PhotoUnreadable)
    expect(bitmap.close).toHaveBeenCalled()
  })

  it('trop lourde même réduite : au-delà de 4 Mio, elle n’est pas envoyée', async () => {
    encoded = new Blob([new Uint8Array(PHOTO_MAX_BYTES + 1)], { type: 'image/jpeg' })
    await expect(shrinkPhoto(taken)).rejects.toBeInstanceOf(PhotoTooHeavy)
    encoded = new Blob([new Uint8Array(PHOTO_MAX_BYTES)], { type: 'image/jpeg' })
    await expect(shrinkPhoto(taken)).resolves.toBe(encoded)
  })
})
