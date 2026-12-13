import { createFileRoute } from '@tanstack/react-router'
import { StoringScreen } from '../cooking/StoringScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/cuisiner/session/$id/ranger')({
  component: StoringScreen,
  head: () => ({ meta: [{ title: navigation.titreRanger }] }),
  errorComponent: ErreurRoute,
})
