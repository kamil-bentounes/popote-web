import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Le son de l'alarme (§ 11.3, § 19) : le navigateur ne laisse sonner une page qu'après un appui. Le module garde son contexte audio d'un
// écran à l'autre (« C'est parti ! » le débloque, la cuisine s'en sert) : chaque test le relit à neuf.

class FakeAudioContext {
  static made: FakeAudioContext[] = []
  state: AudioContextState = 'suspended'
  currentTime = 12
  destination = {}
  started: number[] = []
  resume = vi.fn<() => Promise<void>>(async () => {
    this.state = 'running'
  })
  constructor() {
    FakeAudioContext.made.push(this)
  }
  createOscillator() {
    const node = {
      frequency: { value: 0 },
      connect: (next: unknown) => next,
      start: (at: number) => this.started.push(at),
      stop: vi.fn<(at: number) => void>(),
    }
    return node
  }
  createGain() {
    return {
      gain: {
        setValueAtTime: vi.fn<(value: number, at: number) => void>(),
        exponentialRampToValueAtTime: vi.fn<(value: number, at: number) => void>(),
      },
      connect: (next: unknown) => next,
    }
  }
}

const load = () => import('./alarmSound')

beforeEach(() => {
  vi.resetModules()
  FakeAudioContext.made = []
  vi.stubGlobal('AudioContext', FakeAudioContext)
})
afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'audioSession')
  Reflect.deleteProperty(navigator, 'vibrate')
})

describe('le son de l’alarme', () => {
  it('ne sonne pas avant un appui ; après, il sonne, à chaque fois', async () => {
    const { ringAlarm, unlockAlarmSound } = await load()
    ringAlarm()
    expect(FakeAudioContext.made).toEqual([])

    unlockAlarmSound()
    const [context] = FakeAudioContext.made
    expect(context?.resume).toHaveBeenCalledOnce()
    await Promise.resolve()
    ringAlarm()
    expect(context?.started.length).toBeGreaterThan(0)
    expect(context?.started.every((at) => at >= 12)).toBe(true)
    const once = context?.started.length ?? 0
    ringAlarm()
    expect(context?.started).toHaveLength(once * 2)
  })

  it('un second appui garde le même contexte ; un contexte que le téléphone a suspendu ne joue pas en retard', async () => {
    const { ringAlarm, unlockAlarmSound } = await load()
    unlockAlarmSound()
    unlockAlarmSound()
    expect(FakeAudioContext.made).toHaveLength(1)
    const [context] = FakeAudioContext.made
    await Promise.resolve()
    if (context !== undefined) context.state = 'interrupted' as AudioContextState
    ringAlarm()
    expect(context?.started).toEqual([])
  })

  it('sur iPhone, la session audio passe en lecture : l’alarme sonne même en mode silencieux', async () => {
    const audioSession = { type: 'auto' }
    Object.defineProperty(navigator, 'audioSession', { value: audioSession, configurable: true })
    const { unlockAlarmSound } = await load()
    unlockAlarmSound()
    expect(audioSession.type).toBe('playback')
  })

  it('vibre là où l’appareil le permet, même sans son', async () => {
    const vibrate = vi.fn<(pattern: VibratePattern) => boolean>(() => true)
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    const { ringAlarm } = await load()
    ringAlarm()
    expect(vibrate).toHaveBeenCalledOnce()
  })

  it('sans Web Audio ni vibration, l’alarme reste visuelle, sans erreur', async () => {
    vi.stubGlobal('AudioContext', undefined)
    const { ringAlarm, unlockAlarmSound } = await load()
    expect(() => {
      unlockAlarmSound()
      ringAlarm()
    }).not.toThrow()
  })
})
