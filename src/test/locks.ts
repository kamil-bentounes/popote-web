/**
 * Les verrous d'un navigateur (`navigator.locks`), partagés par ses onglets, réduits à ce que Popote en fait : exclusifs, avec
 * `ifAvailable` et `signal`. Un verrou rendu passe à la première demande qui l'attend. `otherTab` joue un autre onglet.
 */
export class FakeLocks {
  private readonly held = new Set<string>()
  private readonly waiting = new Map<string, (() => void)[]>()

  async request<T>(name: string, options: LockOptions, callback: (lock: Lock | null) => T | PromiseLike<T>): Promise<T> {
    if (this.held.has(name)) {
      if (options.ifAvailable === true) return callback(null)
      await this.turn(name, options.signal)
    } else {
      this.held.add(name)
    }
    try {
      return await callback({ name, mode: 'exclusive' })
    } finally {
      this.pass(name)
    }
  }

  /** Un autre onglet demande le verrou : `granted` quand il l'a, `release` le rend (ou retire sa demande). */
  otherTab(name: string) {
    const stop = new AbortController()
    let release = () => stop.abort()
    const granted = new Promise<void>((grant) => {
      this.request(name, { signal: stop.signal }, () => {
        grant()
        return new Promise<void>((resolve) => {
          release = resolve
        })
      }).catch(() => undefined)
    })
    return { granted, release: () => release() }
  }

  private turn(name: string, signal: AbortSignal | undefined) {
    return new Promise<void>((resolve, reject) => {
      const queue = this.waiting.get(name) ?? []
      this.waiting.set(name, queue)
      const abort = () => reject(new DOMException('La demande du verrou est retirée.', 'AbortError'))
      if (signal?.aborted === true) return abort()
      const granted = () => {
        signal?.removeEventListener('abort', withdraw)
        resolve()
      }
      const withdraw = () => {
        queue.splice(queue.indexOf(granted), 1)
        abort()
      }
      queue.push(granted)
      signal?.addEventListener('abort', withdraw, { once: true })
    })
  }

  private pass(name: string) {
    const next = this.waiting.get(name)?.shift()
    if (next === undefined) this.held.delete(name)
    else next()
  }
}
