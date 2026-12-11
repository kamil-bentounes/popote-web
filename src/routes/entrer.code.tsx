import { createFileRoute, redirect } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { demandeDeCode } from '../entrer/demande-de-code'
import { PageCode } from '../entrer/PageCode'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/entrer/code')({
  // Sans demande en mémoire (la page a été rechargée, ou ouverte telle quelle) il n'y a pas de code à saisir : retour à la porte.
  beforeLoad: ({ search }) => {
    if (demandeDeCode() === undefined) throw redirect({ to: '/entrer', search: { retour: search.retour }, replace: true })
  },
  component: PageDuCode,
  head: () => ({ meta: [{ title: navigation.titreCode }] }),
  errorComponent: ErreurRoute,
})

function PageDuCode() {
  const { retour } = Route.useSearch()
  const { capacite } = Route.useRouteContext()
  const demande = demandeDeCode()
  // Le garde de `beforeLoad` a déjà renvoyé à la porte : ceci n'arrive qu'à une page qui perdrait sa demande entre deux rendus.
  if (demande === undefined) return null
  return <PageCode demande={demande} retour={retour} capacite={capacite} />
}
