import { describe, expect, it } from 'vitest'
import { createListener, END_OF_SENTENCE_MS, IDLE_MS, LONGEST_SENTENCE_MS, PRE_ROLL_MS, SPEECH_LEVEL } from './listening'

const RATE = 16_000
const STEP_MS = 100
const chunk = (level: number) => new Float32Array((RATE * STEP_MS) / 1000).fill(level)
const voice = () => chunk(SPEECH_LEVEL * 4)
const silence = () => chunk(0)

/** Fait entendre `ms` de son au même niveau, et rend chaque verdict. */
function hear(listener: ReturnType<typeof createListener>, make: () => Float32Array, ms: number) {
  return Array.from({ length: ms / STEP_MS }, () => listener.hear(make()))
}

const durationMs = (chunks: Float32Array[]) => (chunks.reduce((total, part) => total + part.length, 0) / RATE) * 1000

describe('createListener', () => {
  it('8 s sans voix : l’écoute s’arrête, pas une miette avant', () => {
    const listener = createListener(RATE)
    const verdicts = hear(listener, silence, IDLE_MS)
    expect(verdicts.slice(0, -1).every((verdict) => verdict === 'listening')).toBe(true)
    expect(verdicts.at(-1)).toBe('idle')
  })

  it('un bruit sous le niveau de la voix reste du silence', () => {
    const listener = createListener(RATE)
    expect(hear(listener, () => chunk(SPEECH_LEVEL / 2), IDLE_MS).at(-1)).toBe('idle')
  })

  it('la phrase finit après 1,5 s de silence qui suit la voix, avec ce qui précède la voix borné à 0,5 s', () => {
    const listener = createListener(RATE)
    hear(listener, silence, 3_000)
    hear(listener, voice, 2_000)
    const verdicts = hear(listener, silence, END_OF_SENTENCE_MS)
    expect(verdicts.slice(0, -1).every((verdict) => verdict === 'listening')).toBe(true)
    expect(verdicts.at(-1)).toBe('sentence')
    expect(durationMs(listener.take())).toBe(PRE_ROLL_MS + 2_000 + END_OF_SENTENCE_MS)
  })

  it('une pause plus courte, au milieu de la phrase, ne la coupe pas ; et la voix éloigne l’arrêt des 8 s', () => {
    const listener = createListener(RATE)
    hear(listener, silence, IDLE_MS - 1_000)
    const verdicts = [...hear(listener, voice, 1_000), ...hear(listener, silence, END_OF_SENTENCE_MS - STEP_MS), ...hear(listener, voice, 1_000)]
    expect(verdicts.every((verdict) => verdict === 'listening')).toBe(true)
  })

  it('une phrase qui dure 30 s part sans attendre le silence : elle tient dans ce que l’API accepte', () => {
    const listener = createListener(RATE)
    const verdicts = hear(listener, voice, LONGEST_SENTENCE_MS)
    expect(verdicts.slice(0, -1).every((verdict) => verdict === 'listening')).toBe(true)
    expect(verdicts.at(-1)).toBe('sentence')
  })

  it('take rend la phrase une fois, et repart de zéro', () => {
    const listener = createListener(RATE)
    hear(listener, voice, 1_000)
    hear(listener, silence, END_OF_SENTENCE_MS)
    expect(durationMs(listener.take())).toBe(1_000 + END_OF_SENTENCE_MS)
    expect(listener.take()).toEqual([])
    expect(hear(listener, silence, IDLE_MS).at(-1)).toBe('idle')
  })
})
