/** La fréquence envoyée à la dictée : la voix y tient, et 32 s de son tiennent dans le 1 Mio que l'API accepte. */
export const WAV_RATE = 16_000

const HEADER_BYTES = 44

/**
 * Le son du micro en WAV PCM 16 bits mono, le seul format que la dictée lit (`POST /assistant/transcriptions`). Un micro plus rapide
 * que 16 kHz est ramené à 16 kHz en moyennant les échantillons de chaque intervalle (un filtre passe-bas suffisant pour la voix) ;
 * un micro plus lent est gardé tel quel. Le son n'existe qu'en mémoire : rien ne l'écrit ailleurs.
 */
export function encodeWav(chunks: Float32Array[], sampleRate: number): Blob {
  const samples = joined(chunks)
  const rate = Math.min(sampleRate, WAV_RATE)
  const ratio = sampleRate / rate
  const length = Math.floor(samples.length / ratio)
  const view = new DataView(new ArrayBuffer(HEADER_BYTES + length * 2))
  writeHeader(view, rate, length * 2)
  for (let index = 0; index < length; index += 1) {
    const sample = average(samples, Math.floor(index * ratio), Math.floor((index + 1) * ratio))
    const clamped = Math.max(-1, Math.min(1, sample))
    view.setInt16(HEADER_BYTES + index * 2, Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff), true)
  }
  return new Blob([view.buffer], { type: 'audio/wav' })
}

function joined(chunks: Float32Array[]): Float32Array {
  const samples = new Float32Array(chunks.reduce((total, chunk) => total + chunk.length, 0))
  let offset = 0
  for (const chunk of chunks) {
    samples.set(chunk, offset)
    offset += chunk.length
  }
  return samples
}

function average(samples: Float32Array, start: number, end: number): number {
  let sum = 0
  for (let index = start; index < end; index += 1) sum += samples[index] ?? 0
  return sum / (end - start)
}

function writeHeader(view: DataView, rate: number, dataBytes: number) {
  const text = (offset: number, value: string) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, dataBytes, true)
}
