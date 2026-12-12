import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { SettingsSubject } from '../settings/SettingsSubject'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/a-propos')({
  component: () => <SettingsSubject topic="about" />,
  head: () => ({ meta: [{ title: navigation.titreAPropos }] }),
  errorComponent: ErreurRoute,
})
