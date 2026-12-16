import { createFileRoute } from '@tanstack/react-router'
import { StoringScreen } from '../cooking/StoringScreen'
import { SessionRouteError } from '../cooking/SessionRouteError'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/cuisiner/session/$id/ranger')({
  component: StoringScreen,
  head: () => ({ meta: [{ title: navigation.titreRanger }] }),
  errorComponent: SessionRouteError,
})
