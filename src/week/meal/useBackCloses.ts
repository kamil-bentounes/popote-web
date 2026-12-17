import { useLocation, useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect, useEffectEvent, useRef } from 'react'

/**
 * La feuille d'un repas ouverte a son entrée d'historique, comme la fiche d'un plat du frigo a son adresse : le retour arrière du
 * navigateur (le geste d'Android, Alt+←) la ferme et laisse sur la semaine. Fermée autrement, elle retire cette entrée : le retour
 * suivant quitte la semaine. « Suivant » ne la rouvre pas : le repas qu'elle montrait a pu changer depuis.
 */
export function useBackCloses(open: boolean, close: () => void) {
  const marked = useLocation({ select: (location) => location.state.mealSheet === true })
  const navigate = useNavigate()
  const router = useRouter()

  const follow = useEffectEvent((opened: boolean) => {
    if (opened && !marked) void navigate({ to: '.', resetScroll: false, state: (before) => ({ ...before, mealSheet: true }) })
    else if (!opened && marked) router.history.back()
  })
  // Seul un changement compte : la semaine montée sur une entrée marquée (« Suivant », un rechargement) n'a rien à retirer.
  const wasOpen = useRef(open)
  useEffect(() => {
    if (open === wasOpen.current) return
    wasOpen.current = open
    follow(open)
  }, [open])

  const leftEntry = useEffectEvent(() => {
    if (open) close()
  })
  useEffect(() => {
    if (!marked) leftEntry()
  }, [marked])
}
