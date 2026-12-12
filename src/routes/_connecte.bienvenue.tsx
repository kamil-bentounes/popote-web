import { createFileRoute } from '@tanstack/react-router'
import { PageBienvenue } from '../entrer/PageBienvenue'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/bienvenue')({
  component: PageBienvenue,
  head: () => ({ meta: [{ title: navigation.titreBienvenue }] }),
  errorComponent: ErreurRoute,
})
