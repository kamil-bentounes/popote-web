import { afterEach, describe, expect, it, vi } from 'vitest'
import { sayWithDeviceVoice, silenceDeviceVoice } from './deviceVoice'

/** Une voix d'appareil simulée : elle garde ses phrases, et `cancel` interrompt celle qui parle, comme les navigateurs. */
function deviceVoice() {
  const utterances: { text: string; onend: (() => void) | null; onerror: (() => void) | null }[] = []
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      lang = ''
      voice: unknown = null
      onend: (() => void) | null = null
      onerror: (() => void) | null = null
      readonly text: string
      constructor(text: string) {
        this.text = text
      }
    },
  )
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [],
    cancel: vi.fn<() => void>(() => utterances.at(-1)?.onerror?.()),
    speak: (utterance: (typeof utterances)[number]) => utterances.push(utterance),
  })
  return utterances
}
afterEach(() => vi.unstubAllGlobals())

describe('la voix de l’appareil', () => {
  it('rend la main quand elle a fini de dire', async () => {
    const utterances = deviceVoice()
    let done = false
    const said = sayWithDeviceVoice('Bonjour Sam !').then(() => (done = true))
    await Promise.resolve()
    expect(done).toBe(false)
    utterances[0]!.onend!()
    await said
    expect(done).toBe(true)
  })

  it('rend la main aussi quand on la fait taire', async () => {
    deviceVoice()
    const said = sayWithDeviceVoice('Une longue phrase')
    silenceDeviceVoice()
    await expect(said).resolves.toBeUndefined()
    expect(speechSynthesis.cancel).toHaveBeenCalled()
  })
})
