import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { SettingsSubject } from '../settings/SettingsSubject'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/donnees')({
  component: () => <SettingsSubject topic="data" />,
  head: () => ({ meta: [{ title: navigation.titreDonnees }] }),
  errorComponent: ErreurRoute,
})
