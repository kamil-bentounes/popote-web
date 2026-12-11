import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ErreurRoute } from '../etats/ErreurRoute'
import { Porte } from '../entrer/Porte'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/entrer/')({
  component: PorteDeLaRoute,
  head: () => ({ meta: [{ title: navigation.titrePorte }] }),
  errorComponent: ErreurRoute,
})

function PorteDeLaRoute() {
  const { retour, raison } = Route.useSearch()
  const { capacite } = Route.useRouteContext()
  const naviguer = useNavigate()
  // La raison ne vit pas dans l'adresse : elle est dite une fois, puis retirée (un rechargement, un lien copié ne la rejouent pas). Gardée ici, elle reste à l'écran.
  const [expiree] = useState(raison === 'expiree')
  useEffect(() => {
    if (raison !== undefined) void naviguer({ to: '/entrer', search: { retour }, replace: true })
  }, [raison, retour, naviguer])
  return <Porte retour={retour} expiree={expiree} capacite={capacite} />
}
