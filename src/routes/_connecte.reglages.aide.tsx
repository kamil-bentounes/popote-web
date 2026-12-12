import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { SettingsSubject } from '../settings/SettingsSubject'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/aide')({
  component: () => <SettingsSubject topic="help" />,
  head: () => ({ meta: [{ title: navigation.titreAide }] }),
  errorComponent: ErreurRoute,
})
