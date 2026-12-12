import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { SettingsSubject } from '../settings/SettingsSubject'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/objectifs')({
  component: () => <SettingsSubject topic="goals" />,
  head: () => ({ meta: [{ title: navigation.titreObjectifs }] }),
  errorComponent: ErreurRoute,
})
