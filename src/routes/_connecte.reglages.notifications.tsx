import { createFileRoute } from '@tanstack/react-router'
import { pushConfigOptions, pushSettingsOptions, pushSubscriptionsOptions } from '../api/ressources/push'
import { ErreurRoute } from '../etats/ErreurRoute'
import { NotificationsScreen } from '../notifications/NotificationsScreen'
import { browserSubscriptionOptions } from '../push/subscription'
import { notifications } from '../textes/notifications'

// Provisoire : la navigation des réglages sera dessinée avec le monde « Foyer et réglages » ; l'adresse peut changer, l'écran non.
export const Route = createFileRoute('/_connecte/reglages/notifications')({
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(pushConfigOptions),
      queryClient.ensureQueryData(pushSubscriptionsOptions),
      queryClient.ensureQueryData(pushSettingsOptions),
      queryClient.ensureQueryData(browserSubscriptionOptions),
    ]),
  component: NotificationsScreen,
  head: () => ({ meta: [{ title: notifications.pageTitle }] }),
  errorComponent: ErreurRoute,
})
