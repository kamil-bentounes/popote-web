import { useEffect, useRef, useState } from 'react'
import { ErreurReseau } from '../api/erreurs'
import { releaseHandsFree, takeHandsFree, type HandsFreeLease } from '../api/ressources/cooking-kitchen'

/** `waiting` : ni tenue ni prise ailleurs, pour l'instant (pas encore de réponse, ou plus de réseau) ; le micro reste fermé. */
export type ListeningLease = { kind: 'waiting' } | HandsFreeLease

const WAITING: ListeningLease = { kind: 'waiting' }
/** L'API tient le bail 60 s et demande de le reprendre toutes les 20 s : une reprise ratée laisse encore le temps d'une autre. */
const RENEW_EVERY_MS = 20_000
const NETWORK_FAILURES_TOLERATED = 1

/**
 * L'écoute mains libres de la session (critère 52) : un seul appareil à la fois, sinon deux téléphones dans la même pièce se
 * répondraient. Tant que `wanted` et que l'écran est au premier plan, cet appareil la prend, puis la reprend avant que le bail ne tombe ;
 * caché, éteint ou quitté, il la rend, après la réponse de la prise en cours s'il y en a une, pour ne pas la laisser prise derrière lui.
 * C'est la réponse à la prise qui décide, jamais l'écran relu : une lecture en retard ferait clignoter le micro.
 */
export function useHandsFreeLease(sessionId: string, wanted: boolean): ListeningLease {
  const [lease, setLease] = useState<ListeningLease>(WAITING)
  // La libération de la prise d'avant : une prise qui partirait avant elle serait aussitôt rendue.
  const released = useRef<Promise<void>>(Promise.resolve())
  const visible = useVisible()
  const active = wanted && visible

  useEffect(() => {
    if (!active) return
    const previous = released.current
    // `sent` : une prise est partie, à rendre ; `taking` : la prise en vol, une à la fois.
    const run: { stopped: boolean; sent: boolean; taking: Promise<void> | null; networkFailures: number } = {
      stopped: false,
      sent: false,
      taking: null,
      networkFailures: 0,
    }

    const take = async () => {
      await previous
      if (run.stopped) return
      run.sent = true
      try {
        const answer = await takeHandsFree(sessionId)
        run.networkFailures = 0
        if (!run.stopped) setLease(answer)
      } catch (error) {
        run.networkFailures = error instanceof ErreurReseau ? run.networkFailures + 1 : Number.POSITIVE_INFINITY
        if (!run.stopped && run.networkFailures > NETWORK_FAILURES_TOLERATED) setLease(WAITING)
      }
    }
    const renew = () => {
      run.taking ??= take().finally(() => {
        run.taking = null
      })
    }

    renew()
    const renewing = window.setInterval(renew, RENEW_EVERY_MS)
    return () => {
      run.stopped = true
      window.clearInterval(renewing)
      setLease(WAITING)
      // Une libération ratée n'est pas grave : le bail tombe seul au bout d'une minute.
      released.current = (run.taking ?? Promise.resolve())
        .then(() => (run.sent ? releaseHandsFree(sessionId) : undefined))
        .then(
          () => undefined,
          () => undefined,
        )
    }
  }, [sessionId, active])

  return active ? lease : WAITING
}

function useVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden')
  useEffect(() => {
    const follow = () => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', follow)
    return () => document.removeEventListener('visibilitychange', follow)
  }, [])
  return visible
}
