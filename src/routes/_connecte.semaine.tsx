import { createFileRoute, Outlet, useMatch } from '@tanstack/react-router'
import { weekOptions } from '../api/ressources/week'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'
import { useWideScreen } from '../ui/useWideScreen'
import { WeekScreen } from '../week/WeekScreen'

/** La semaine, et sur PC le détail d'un jour en panneau par-dessus elle (§ 12) : elle reste montée sous le panneau, telle qu'on l'a laissée. */
export const Route = createFileRoute('/_connecte/semaine')({
  // Sans attendre : l'écran pose ses formes vides avant la réponse. « Réessayer » (qui recharge la route) relance aussi la lecture.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(weekOptions)
  },
  // Une fois l'écran monté, c'est lui qui tient la semaine à jour : rester sur elle (un panneau, la feuille d'un repas et le retour
  // arrière qui la ferme) ne la relit pas en plein changement.
  shouldReload: ({ cause }) => cause === 'enter',
  component: WeekRoute,
  head: () => ({ meta: [{ title: navigation.titreSemaine }] }),
  errorComponent: ErreurRoute,
})

function WeekRoute() {
  const wide = useWideScreen()
  const atWeek = useMatch({ from: '/_connecte/semaine/', shouldThrow: false }) !== undefined
  const atDay = useMatch({ from: '/_connecte/semaine/jour/$date', shouldThrow: false }) !== undefined
  // Au téléphone, le jour est une page à lui : la semaine n'est pas derrière.
  return (
    <>
      {(atWeek || (wide && atDay)) && <WeekScreen />}
      <Outlet />
    </>
  )
}
