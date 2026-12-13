import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { SettingsSubject } from '../settings/SettingsSubject'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/foyer')({
  component: () => <SettingsSubject topic="household" />,
  head: () => ({ meta: [{ title: navigation.titreReglagesFoyer }] }),
  errorComponent: ErreurRoute,
})
