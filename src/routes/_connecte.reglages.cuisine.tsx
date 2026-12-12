import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { SettingsSubject } from '../settings/SettingsSubject'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/cuisine')({
  component: () => <SettingsSubject topic="kitchen" />,
  head: () => ({ meta: [{ title: navigation.titreCuisine }] }),
  errorComponent: ErreurRoute,
})
