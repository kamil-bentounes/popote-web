import { describe, expect, it } from 'vitest'
import { encodeWav, WAV_RATE } from './wav'

async function read(blob: Blob) {
  const view = new DataView(await blob.arrayBuffer())
  const text = (offset: number) => String.fromCharCode(...new Uint8Array(view.buffer, offset, 4))
  return { view, text }
}

describe('encodeWav', () => {
  it('écrit un WAV PCM 16 bits mono à 16 kHz, l’en-tête que l’API lit', async () => {
    const blob = encodeWav([new Float32Array(WAV_RATE)], WAV_RATE)
    const { view, text } = await read(blob)
    expect(blob.type).toBe('audio/wav')
    expect(text(0)).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(36 + WAV_RATE * 2)
    expect(text(8)).toBe('WAVE')
    expect(text(12)).toBe('fmt ')
    expect(view.getUint32(16, true)).toBe(16)
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(WAV_RATE)
    expect(view.getUint32(28, true)).toBe(WAV_RATE * 2)
    expect(view.getUint16(32, true)).toBe(2)
    expect(view.getUint16(34, true)).toBe(16)
    expect(text(36)).toBe('data')
    expect(view.getUint32(40, true)).toBe(WAV_RATE * 2)
    expect(blob.size).toBe(44 + WAV_RATE * 2)
  })

  it('met les paquets bout à bout et borne chaque échantillon à [-1, 1]', async () => {
    const { view } = await read(encodeWav([new Float32Array([0, 1, -1]), new Float32Array([2, -2, 0.5])], WAV_RATE))
    const samples = Array.from({ length: 6 }, (_, index) => view.getInt16(44 + index * 2, true))
    expect(samples).toEqual([0, 32767, -32768, 32767, -32768, 16384])
  })

  it('ramène 48 kHz à 16 kHz en moyennant chaque groupe de trois : une seconde reste une seconde', async () => {
    const input = new Float32Array(48_000)
    for (let index = 0; index < input.length; index += 3) input.set([0.3, 0.6, 0.9], index)
    const { view } = await read(encodeWav([input], 48_000))
    expect(view.getUint32(24, true)).toBe(WAV_RATE)
    expect(view.getUint32(40, true)).toBe(WAV_RATE * 2)
    expect(view.getInt16(44, true)).toBe(Math.round(0.6 * 32767))
  })

  it('ramène 44,1 kHz à 16 kHz sans perdre ni ajouter de durée, d’un paquet à l’autre', async () => {
    const { view } = await read(encodeWav([new Float32Array(44_100 / 2).fill(0.5), new Float32Array(44_100 / 2).fill(0.5)], 44_100))
    expect(view.getUint32(40, true)).toBe(WAV_RATE * 2)
    const samples = Array.from({ length: WAV_RATE }, (_, index) => view.getInt16(44 + index * 2, true))
    expect(new Set(samples)).toEqual(new Set([Math.round(0.5 * 32767)]))
  })

  it('garde tel quel un micro plus lent que 16 kHz (l’API lit de 8 à 48 kHz)', async () => {
    const { view } = await read(encodeWav([new Float32Array(8_000)], 8_000))
    expect(view.getUint32(24, true)).toBe(8_000)
    expect(view.getUint32(40, true)).toBe(16_000)
  })
})
