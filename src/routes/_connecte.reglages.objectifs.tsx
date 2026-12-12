import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'
import { SoonScreen } from '../today/SoonScreen'

export const Route = createFileRoute('/_connecte/reglages/objectifs')({
  component: SoonScreen,
  head: () => ({ meta: [{ title: navigation.titreObjectifs }] }),
  errorComponent: ErreurRoute,
})
