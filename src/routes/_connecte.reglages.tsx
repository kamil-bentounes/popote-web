import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { SettingsLayout } from '../settings/SettingsLayout'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/reglages')({
  component: Layout,
  head: () => ({ meta: [{ title: navigation.titreReglages }] }),
  errorComponent: ErreurRoute,
})

function Layout() {
  const { inHousehold } = Route.useRouteContext()
  return <SettingsLayout inHousehold={inHousehold} />
}
