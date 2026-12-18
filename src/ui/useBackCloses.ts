import { useLocation, useNavigate, useRouter, type AnyRouter, type HistoryState } from '@tanstack/react-router'
import { useEffect, useEffectEvent, useRef } from 'react'

type BackSheet = NonNullable<HistoryState['sheet']>

/**
 * Le retour qui retire l'entrée d'une feuille fermée, pas encore fait (le navigateur le joue plus tard) : la feuille suivante l'attend
 * avant de poser la sienne, sinon ce retour la retirerait à sa place (« … » puis le rattrapage qu'il ouvre).
 */
let leaving: Promise<void> = Promise.resolve()

function leave(router: AnyRouter): Promise<void> {
  return new Promise((resolve) => {
    const stop = router.history.subscribe(() => {
      stop()
      resolve()
    })
    router.history.back()
  })
}

/**
 * Quitter l'écran depuis sa feuille, en remplaçant son adresse (une recette supprimée) ou en en ouvrant une autre (un brouillon lu) :
 * l'entrée de la feuille part d'abord, sinon le remplacement la prendrait, ou le retour encore à jouer de la feuille fermée retirerait
 * l'adresse ouverte, et l'on reviendrait sur l'écran quitté.
 */
export async function leaveSheet(router: AnyRouter, sheet: BackSheet): Promise<void> {
  await leaving
  if (router.history.location.state.sheet === sheet) await leave(router)
}

/**
 * Une feuille ouverte a son entrée d'historique, comme la fiche d'un plat du frigo a son adresse : le retour arrière du navigateur (le
 * geste d'Android, Alt+←) la ferme et laisse sur l'écran. Fermée autrement, elle retire cette entrée : le retour suivant quitte l'écran.
 * « Suivant » ne la rouvre pas : ce qu'elle montrait a pu changer depuis. Chaque feuille a son nom : le retour qui retire l'entrée
 * d'une autre ne la ferme pas.
 */
export function useBackCloses(sheet: BackSheet, open: boolean, close: () => void) {
  const marked = useLocation({ select: (location) => location.state.sheet === sheet })
  const navigate = useNavigate()
  const router = useRouter()

  // L'historique, pas `marked` : l'état du routeur suit la navigation d'un temps, une feuille fermée aussitôt ouverte garderait son entrée.
  const holdsEntry = () => router.history.location.state.sheet === sheet
  const opened = useEffectEvent(async (stillOpen: () => boolean) => {
    await leaving
    if (stillOpen() && !holdsEntry()) void navigate({ to: '.', search: true, hash: true, resetScroll: false, state: (before) => ({ ...before, sheet }) })
  })
  const closed = useEffectEvent(() => {
    if (holdsEntry()) leaving = leave(router)
  })
  // Fermée ou démontée (la fiche d'un produit part avec sa feuille), elle retire son entrée. Montée fermée sur une entrée marquée
  // (« Suivant », un rechargement), elle n'a rien à retirer.
  useEffect(() => {
    if (!open) return
    let stillOpen = true
    void opened(() => stillOpen)
    return () => {
      stillOpen = false
      closed()
    }
  }, [open])

  // Seul le départ de l'entrée ferme : une feuille montée ouverte n'a pas encore la sienne. Une feuille posée par-dessus (« … » pendant
  // un déplacement) a son entrée après la sienne : elle la laisse derrière elle, sans la quitter.
  const at = useLocation({ select: (location) => location.state.__TSR_index })
  const markedAt = useRef(marked ? at : null)
  const leftEntry = useEffectEvent(() => {
    if (open) close()
  })
  useEffect(() => {
    if (marked) {
      markedAt.current = at
      return
    }
    if (markedAt.current === null || at > markedAt.current) return
    markedAt.current = null
    leftEntry()
  }, [marked, at])
}
