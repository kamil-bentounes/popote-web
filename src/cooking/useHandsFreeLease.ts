import { useEffect, useRef, useState } from 'react'
import { ErreurReseau } from '../api/erreurs'
import { releaseHandsFree, takeHandsFree, type HandsFreeLease } from '../api/ressources/cooking-kitchen'

/**
 * `waiting` : ni tenue ni prise ailleurs, pour l'instant (pas encore de réponse, ou plus de réseau) ; `otherTab` : un autre onglet de ce
 * navigateur la tient. Le micro reste fermé dans les deux.
 */
export type ListeningLease = { kind: 'waiting' } | { kind: 'otherTab' } | HandsFreeLease

const WAITING: ListeningLease = { kind: 'waiting' }
const OTHER_TAB: ListeningLease = { kind: 'otherTab' }
/** L'API tient le bail 60 s et demande de le reprendre toutes les 20 s : une reprise ratée laisse encore le temps d'une autre. */
const RENEW_EVERY_MS = 20_000
const NETWORK_FAILURES_TOLERATED = 1
/** L'onglet qui passe derrière rend le verrou à la réponse de sa libération : un aller-retour, qui n'est pas une écoute ailleurs. */
const HANDOVER_MS = 2_000

/**
 * L'écoute mains libres de la session (critère 52) : un seul appareil à la fois, sinon deux téléphones dans la même pièce se
 * répondraient. Tant que `wanted` et que l'écran est au premier plan, cet appareil la prend, puis la reprend avant que le bail ne tombe ;
 * caché, éteint ou quitté, il la rend, après la réponse de la prise en cours s'il y en a une, pour ne pas la laisser prise derrière lui.
 * C'est la réponse à la prise qui décide, jamais l'écran relu : une lecture en retard ferait clignoter le micro.
 *
 * L'API reconnaît l'appareil à sa session de connexion, que les onglets d'un navigateur partagent : pour elle, deux onglets n'en font
 * qu'un, et le second reprendrait le bail du premier. Un verrou du navigateur (`handsFreeTabLock`) les départage : seul l'onglet qui le
 * tient demande l'écoute ; les autres attendent leur tour, et le disent. Il le garde jusqu'à la réponse de la libération, sans quoi
 * celle-ci rendrait le bail que l'onglet suivant vient de reprendre.
 */
export function useHandsFreeLease(sessionId: string, wanted: boolean): ListeningLease {
  const [lease, setLease] = useState<ListeningLease>(WAITING)
  // La libération de la prise d'avant : une prise qui partirait avant elle serait aussitôt rendue.
  const released = useRef<Promise<void>>(Promise.resolve())
  const visible = useVisible()
  const active = wanted && visible

  useEffect(() => {
    if (!active) return
    const stop = new AbortController()
    // Après la libération d'avant, qui rend aussi le verrou : sinon cet onglet se trouverait lui-même « ailleurs ».
    const tab = released.current.then(() =>
      lockThisTab(handsFreeTabLock(sessionId), stop.signal, () => {
        if (!stop.signal.aborted) setLease(OTHER_TAB)
      }),
    )
    // `sent` : une prise est partie, à rendre ; `taking` : la prise en vol, une à la fois.
    const run: { sent: boolean; taking: Promise<void> | null; networkFailures: number } = {
      sent: false,
      taking: null,
      networkFailures: 0,
    }

    const take = async () => {
      if (!(await (await tab).granted) || stop.signal.aborted) return
      run.sent = true
      try {
        const answer = await takeHandsFree(sessionId)
        run.networkFailures = 0
        if (!stop.signal.aborted) setLease(answer)
      } catch (error) {
        run.networkFailures = error instanceof ErreurReseau ? run.networkFailures + 1 : Number.POSITIVE_INFINITY
        if (!stop.signal.aborted && run.networkFailures > NETWORK_FAILURES_TOLERATED) setLease(WAITING)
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
      stop.abort()
      window.clearInterval(renewing)
      setLease(WAITING)
      // Une libération ratée n'est pas grave : le bail tombe seul au bout d'une minute.
      released.current = (run.taking ?? Promise.resolve())
        .then(() => (run.sent ? releaseHandsFree(sessionId) : undefined))
        .then(
          () => undefined,
          () => undefined,
        )
        .then(() => tab)
        .then(({ release }) => release())
    }
  }, [sessionId, active])

  return active ? lease : WAITING
}

/** Le nom du verrou que les onglets de ce navigateur se passent pour écouter une session. */
export const handsFreeTabLock = (sessionId: string) => `popote:mains-libres:${sessionId}`

/**
 * Prend le verrou `name` pour cet onglet : `granted` dit s'il l'a eu (faux si `stop` arrive avant), `onBusy` qu'un autre onglet le tient
 * encore après le temps d'un passage de main, et que celui-ci attend son tour ; `release` le rend. Un navigateur sans verrous (Safari
 * avant 15.4) le donne toujours, comme avant.
 */
function lockThisTab(name: string, stop: AbortSignal, onBusy: () => void): { granted: Promise<boolean>; release: () => void } {
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const locks = navigator.locks as LockManager | null | undefined
  if (locks == null) return { granted: Promise.resolve(true), release }

  let grant: (got: boolean) => void = () => {}
  const granted = new Promise<boolean>((resolve) => {
    grant = resolve
  })
  let busy: number | undefined
  const hold = () => {
    window.clearTimeout(busy)
    grant(true)
    return held
  }
  locks
    .request(name, { ifAvailable: true }, (lock) => {
      if (lock !== null) return hold()
      busy = window.setTimeout(onBusy, HANDOVER_MS)
      return locks.request(name, { signal: stop }, hold)
    })
    .catch(() => {
      window.clearTimeout(busy)
      grant(false)
    })
  return { granted, release }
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
