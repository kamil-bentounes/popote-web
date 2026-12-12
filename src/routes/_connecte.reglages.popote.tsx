import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { SettingsSubject } from '../settings/SettingsSubject'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages/popote')({
  component: () => <SettingsSubject topic="popote" />,
  head: () => ({ meta: [{ title: navigation.titrePopote }] }),
  errorComponent: ErreurRoute,
})
