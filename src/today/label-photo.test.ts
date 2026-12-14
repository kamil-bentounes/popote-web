import { afterEach, describe, expect, it, vi } from 'vitest'
import { fitPhoto, MAX_PHOTO_BYTES } from './label-photo'

const heavy = () => new File([new Uint8Array(MAX_PHOTO_BYTES + 1)], 'etiquette.jpg', { type: 'image/jpeg' })

/** Un navigateur qui décode une image de `width` × `height` et la réencode en `encoded` octets ; ce qu'il dessine est gardé. */
function stubCanvas(width: number, height: number, encoded: number | null) {
  const drawn: { width: number; height: number; type?: string; quality?: unknown }[] = []
  const close = vi.fn<() => void>()
  vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width, height, close })))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return { drawImage: () => drawn.push({ width: this.width, height: this.height }) } as unknown as CanvasRenderingContext2D
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback, type, quality) {
    Object.assign(drawn.at(-1)!, { type, quality })
    callback(encoded === null ? null : new Blob([new Uint8Array(encoded)], { type }))
  })
  return { drawn, close }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('fitPhoto', () => {
  it('laisse telle quelle une photo de 4 Mio au plus', async () => {
    const decode = vi.fn<typeof createImageBitmap>()
    vi.stubGlobal('createImageBitmap', decode)
    const photo = new File([new Uint8Array(MAX_PHOTO_BYTES)], 'etiquette.png', { type: 'image/png' })
    await expect(fitPhoto(photo)).resolves.toBe(photo)
    expect(decode).not.toHaveBeenCalled()
  })

  it('réduit une photo plus lourde à 2048 px sur son grand côté, en JPEG, et libère l’image décodée', async () => {
    const { drawn, close } = stubCanvas(4000, 3000, 900_000)
    const fitted = await fitPhoto(heavy())
    expect(drawn).toEqual([{ width: 2048, height: 1536, type: 'image/jpeg', quality: 0.85 }])
    expect(fitted.size).toBe(900_000)
    expect(fitted.type).toBe('image/jpeg')
    expect(close).toHaveBeenCalledOnce()
  })

  it('n’agrandit jamais une petite image lourde', async () => {
    const { drawn } = stubCanvas(1200, 1600, 400_000)
    await fitPhoto(heavy())
    expect(drawn).toEqual([expect.objectContaining({ width: 1200, height: 1600 })])
  })

  it('refuse ce que le navigateur ne décode pas', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.reject(new DOMException('format inconnu', 'InvalidStateError'))))
    await expect(fitPhoto(heavy())).rejects.toThrow('format inconnu')
  })

  it('refuse une photo encore trop lourde une fois réduite, ou que le navigateur n’encode pas', async () => {
    stubCanvas(4000, 3000, MAX_PHOTO_BYTES + 1)
    await expect(fitPhoto(heavy())).rejects.toThrow('photo trop lourde, même réduite')
    vi.restoreAllMocks()
    stubCanvas(4000, 3000, null)
    await expect(fitPhoto(heavy())).rejects.toThrow('photo non encodée')
  })
})
