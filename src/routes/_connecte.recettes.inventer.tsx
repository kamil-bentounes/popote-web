import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { InventScreen } from '../recipes/InventScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/recettes/inventer')({
  component: InventScreen,
  head: () => ({ meta: [{ title: navigation.titreInventerRecette }] }),
  errorComponent: ErreurRoute,
})
