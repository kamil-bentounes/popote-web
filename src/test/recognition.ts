import { act } from '@testing-library/react'

type Result = ArrayLike<{ transcript: string }> & { isFinal: boolean }

/**
 * La reconnaissance de l'appareil : elle rend ce que le test lui fait entendre, et ne finit que quand le test le dit. Comme un
 * navigateur, chaque résultat d'une même écoute s'ajoute aux précédents, et `resultIndex` dit le premier nouveau.
 */
export class FakeRecognition {
  static all: FakeRecognition[] = []
  lang = ''
  continuous = true
  interimResults = true
  state: 'new' | 'listening' | 'stopped' | 'aborted' = 'new'
  onresult: ((event: { resultIndex: number; results: ArrayLike<Result> }) => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  private readonly results: Result[] = []

  start() {
    this.state = 'listening'
    FakeRecognition.all.push(this)
  }
  stop() {
    if (this.state === 'listening') this.state = 'stopped'
  }
  abort() {
    this.state = 'aborted'
  }
  hear(transcript: string) {
    this.results.push(Object.assign([{ transcript }], { isFinal: true }))
    act(() => this.onresult?.({ resultIndex: this.results.length - 1, results: [...this.results] }))
  }
  fail(error: string) {
    act(() => this.onerror?.({ error }))
  }
  /** Le navigateur a fini d'écouter : après le lâcher, ou seul, après la phrase. */
  end() {
    if (this.state === 'listening') this.state = 'stopped'
    act(() => this.onend?.())
  }
}
