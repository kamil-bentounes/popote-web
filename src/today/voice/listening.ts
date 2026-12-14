/** Le niveau (moyenne quadratique) au-dessus duquel un paquet du micro est de la voix ; le micro filtre déjà le bruit de fond. */
export const SPEECH_LEVEL = 0.02
/** Le silence qui suit la voix et finit la phrase. */
export const END_OF_SENTENCE_MS = 1_500
/** Spec § 7 : 8 secondes sans voix, l'écoute s'arrête. */
export const IDLE_MS = 8_000
/** Une phrase plus longue part sans attendre le silence : 30 s à 16 kHz tiennent dans le 1 Mio que la dictée accepte. */
export const LONGEST_SENTENCE_MS = 30_000
/** Ce qui précède la voix et part avec elle : le début du premier mot, sous le seuil, n'est pas coupé. */
export const PRE_ROLL_MS = 500

/** `sentence` : la phrase est finie, `take()` la rend ; `idle` : 8 s sans voix. */
export type Heard = 'listening' | 'sentence' | 'idle'

const level = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(1, samples.length))

/**
 * Ce que l'écoute entend, paquet par paquet : une phrase commence à la première voix et finit au silence qui la suit, ou à sa
 * longueur maximale. Les durées se comptent en échantillons, jamais à l'horloge : un paquet en retard ne raccourcit rien.
 */
export function createListener(sampleRate: number) {
  const samplesOf = (ms: number) => (ms * sampleRate) / 1000
  let chunks: Float32Array[] = []
  let kept = 0
  let spoke = false
  let silent = 0
  let sentence = 0

  return {
    hear(samples: Float32Array): Heard {
      chunks.push(samples)
      kept += samples.length
      const voiced = level(samples) >= SPEECH_LEVEL
      if (!spoke && !voiced) {
        silent += samples.length
        while (chunks.length > 1 && kept - (chunks[0]?.length ?? 0) >= samplesOf(PRE_ROLL_MS)) kept -= chunks.shift()?.length ?? 0
        return silent >= samplesOf(IDLE_MS) ? 'idle' : 'listening'
      }
      spoke = true
      sentence += samples.length
      silent = voiced ? 0 : silent + samples.length
      return silent >= samplesOf(END_OF_SENTENCE_MS) || sentence >= samplesOf(LONGEST_SENTENCE_MS) ? 'sentence' : 'listening'
    },
    /** La phrase entendue, une seule fois : l'écoute repart de zéro. */
    take(): Float32Array[] {
      const taken = chunks
      chunks = []
      kept = 0
      spoke = false
      silent = 0
      sentence = 0
      return taken
    },
  }
}
