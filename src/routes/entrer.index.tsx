import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { moiOptions } from '../api/ressources/moi'
import { ErreurRoute } from '../etats/ErreurRoute'
import { sessionVueIci } from '../etats/session-vue'
import { Porte } from '../entrer/Porte'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/entrer/')({
  // Une session déjà ouverte (le « retour » du navigateur après être entré, un favori) n'a rien à faire à la porte : elle va où elle
  // allait. Seule une `moi` relue le dit, et seulement si une session a été vue ici (`session-vue.ts`) : pas celle du cache, qui survit
  // un instant à « Me déconnecter ». Tout échec (`401`, panne, pas de réseau) montre la porte, sans reprise : on y entre sans l'API. Une
  // API endormie fait attendre, comme devant la garde des écrans, et l'écran de réveil le dit.
  beforeLoad: async ({ context, search }) => {
    if (!sessionVueIci()) return
    const ouverte = await context.queryClient.fetchQuery({ ...moiOptions, staleTime: 0, retry: false, networkMode: 'always' }).then(
      () => true,
      () => false,
    )
    if (ouverte) throw redirect({ href: search.retour ?? '/', replace: true })
  },
  component: PorteDeLaRoute,
  head: () => ({ meta: [{ title: navigation.titrePorte }] }),
  errorComponent: ErreurRoute,
})

function PorteDeLaRoute() {
  const { retour, raison } = Route.useSearch()
  const { capacite } = Route.useRouteContext()
  const naviguer = useNavigate()
  // La raison ne vit pas dans l'adresse : elle est dite une fois, puis retirée (un rechargement, un lien copié ne la rejouent pas). Gardée ici, elle reste à l'écran.
  const [raisonDite] = useState(raison)
  useEffect(() => {
    if (raison !== undefined) void naviguer({ to: '/entrer', search: { retour }, replace: true })
  }, [raison, retour, naviguer])
  return <Porte retour={retour} raison={raisonDite} capacite={capacite} />
}
