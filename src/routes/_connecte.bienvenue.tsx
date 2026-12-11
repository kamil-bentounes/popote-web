import { createFileRoute } from '@tanstack/react-router'
import { PageBienvenue } from '../entrer/PageBienvenue'
import { ErreurRoute } from '../etats/ErreurRoute'
import { invitation } from '../textes/invitation'

export const Route = createFileRoute('/_connecte/bienvenue')({
  component: PageBienvenue,
  head: () => ({ meta: [{ title: invitation.titreBienvenue }] }),
  errorComponent: ErreurRoute,
})
