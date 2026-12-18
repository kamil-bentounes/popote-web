import { createFileRoute, redirect, useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ErreurRoute } from '../etats/ErreurRoute'
import { ecouteLesOuvertures, moiDeLaSession } from '../etats/session-vue'
import { Porte } from '../entrer/Porte'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/entrer/')({
  // Une session déjà ouverte (le « retour » du navigateur après être entré, un favori) n'a rien à faire à la porte : elle va où elle
  // allait. Tout échec de la relecture montre la porte : on y entre sans l'API. Une API endormie fait attendre, comme devant la garde
  // des écrans, et l'écran de réveil le dit.
  beforeLoad: async ({ context, search }) => {
    if ((await moiDeLaSession(context.queryClient)) !== null) throw redirect({ href: search.retour ?? '/', replace: true })
  },
  component: PorteDeLaRoute,
  head: () => ({ meta: [{ title: navigation.titrePorte }] }),
  errorComponent: ErreurRoute,
})

function PorteDeLaRoute() {
  const { retour, raison } = Route.useSearch()
  const { capacite } = Route.useRouteContext()
  const naviguer = useNavigate()
  const routeur = useRouter()
  // La raison ne vit pas dans l'adresse : elle est dite une fois, puis retirée (un rechargement, un lien copié ne la rejouent pas). Gardée ici, elle reste à l'écran.
  const [raisonDite] = useState(raison)
  useEffect(() => {
    if (raison !== undefined) void naviguer({ to: '/entrer', search: { retour }, replace: true })
  }, [raison, retour, naviguer])
  // Entré dans un autre onglet (ils partagent le cookie) : la porte repasse par `beforeLoad`, qui relit `moi` et mène où l'on allait.
  useEffect(() => ecouteLesOuvertures(() => void routeur.invalidate()), [routeur])
  return <Porte retour={retour} raison={raisonDite} capacite={capacite} />
}
