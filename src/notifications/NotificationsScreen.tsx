import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle } from '../api/idempotence'
import {
  pushConfigOptions,
  usePushConfig,
  usePushSettings,
  usePushSubscriptions,
  useRegisterSubscription,
  useRemoveSubscription,
  useSendTestNotification,
  useSetPushSetting,
} from '../api/ressources/push'
import { phraseDErreur } from '../etats/phrase-erreur'
import { useAnnonce } from '../etats/useAnnonce'
import { readPermission, readPlatform, usePermission } from '../push/platform'
import { notificationState, type NotificationState } from '../push/state'
import { activate, browserSubscriptionOptions, PermissionDenied, unsubscribeThisDevice } from '../push/subscription'
import { notifications as textes } from '../textes/notifications'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { NotificationsPanel, WorldSwitches, type NotificationGesture, type WorldSetting } from './NotificationsPanel'

// Les refus de l'API qui ont une phrase à eux ; les autres prennent celle de leur classe d'erreur
const API_SENTENCES = new Map<string, string>([
  ['trop_d_abonnements_push', textes.tooManyDevices],
  ['quota_notifications_essai', textes.testLimit],
  ['push_indisponible', textes.unavailable],
])

/**
 * Les notifications de cet appareil : les activer, les essayer, les couper, et les régler par monde. Pendant un geste, l'écran garde
 * l'état d'avant (le bouton tourne) et ne montre le nouveau qu'une fois tout relu, sans passer par un état intermédiaire.
 */
export function NotificationsScreen() {
  const queryClient = useQueryClient()
  const { data: config } = usePushConfig()
  const { data: devices } = usePushSubscriptions()
  const { data: settings } = usePushSettings()
  const { data: browserSubscription } = useSuspenseQuery(browserSubscriptionOptions)
  const [device] = useState(readPlatform)
  const permission = usePermission()
  const register = useRegisterSubscription()
  const remove = useRemoveSubscription()
  const sendTest = useSendTestNotification()
  const setSetting = useSetPushSetting()
  // Une clé par intention : rejouée telle quelle après un échec (le serveur n'en garde rien), neuve après un succès
  const [enableKey, setEnableKey] = useState(nouvelleCle)
  const [testKey, setTestKey] = useState(nouvelleCle)
  const [pending, setPending] = useState<{ gesture: NotificationGesture; state: NotificationState }>()
  const [testSent, setTestSent] = useState(false)
  const [error, setError] = useState<string>()
  const [announcement, setAnnouncement] = useState('')
  const announced = useAnnonce(announcement)
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const mainButton = useRef<HTMLButtonElement>(null)
  const gestureEnded = useRef(false)

  const thisDevice = devices.items.find((subscription) => subscription.current)
  const state =
    pending?.state ?? notificationState({ platform: device, permission, config, browserSubscription, serverSubscriptions: devices.items })

  // Le bouton qui avait le focus peut disparaître avec l'état d'avant (« Désactiver », « Activer » après un refus)
  useEffect(() => {
    if (pending !== undefined || !gestureEnded.current) return
    gestureEnded.current = false
    ;(mainButton.current ?? heading.current)?.focus()
  }, [pending])

  const refreshBrowserSubscription = () => queryClient.invalidateQueries({ queryKey: browserSubscriptionOptions.queryKey })

  const gestures: Record<NotificationGesture, () => Promise<void>> = {
    // `activate` d'abord, sans `await` avant : Safari d'iPhone ne rattache la demande de permission qu'au geste lui-même
    enable: async () => {
      if (config.public_key === null) return
      const subscription = await activate(config.public_key)
      await register.mutateAsync({ cle: enableKey, subscription })
      setEnableKey(nouvelleCle())
      await refreshBrowserSubscription()
      setAnnouncement(textes.activeHere)
    },
    test: async () => {
      if (thisDevice === undefined) return
      await sendTest.mutateAsync({ cle: testKey, id: thisDevice.id })
      setTestKey(nouvelleCle())
      setTestSent(true)
      setAnnouncement(textes.testSent)
    },
    // Le navigateur d'abord : un abonnement laissé derrière un retrait réussi serait réenregistré par la réconciliation à l'ouverture
    disable: async () => {
      await unsubscribeThisDevice()
      if (thisDevice !== undefined) await remove.mutateAsync(thisDevice.id)
      await refreshBrowserSubscription()
      setTestSent(false)
      setAnnouncement(textes.disabled)
    },
  }

  function start(gesture: NotificationGesture) {
    setError(undefined)
    setAnnouncement('')
    setPending({ gesture, state })
    void gestures[gesture]()
      .catch(fail)
      .finally(() => {
        gestureEnded.current = true
        setPending(undefined)
      })
  }

  function toggle({ world, enabled }: WorldSetting) {
    setError(undefined)
    void setSetting.mutateAsync({ world, enabled: !enabled }).catch(fail)
  }

  function fail(cause: unknown) {
    if (cause instanceof PermissionDenied) {
      // Laissée sans réponse, la demande n'est pas un refus : il n'y a rien à dire
      if (readPermission() === 'denied') setAnnouncement(device.ios ? textes.deniedIos : textes.denied)
      return
    }
    const code = cause instanceof ErreurApi ? cause.code : undefined
    // La configuration a changé sous l'écran : relue, elle le fait passer à « pas encore disponibles »
    if (code === 'push_indisponible') void queryClient.invalidateQueries({ queryKey: pushConfigOptions.queryKey })
    setError((code !== undefined && API_SENTENCES.get(code)) || phraseDErreur(cause).phrase)
  }

  return (
    <Screen className="min-h-full">
      <div className="mx-auto flex max-w-md flex-col gap-6 px-4 py-8">
        <Pot etat="repos" className="size-24 self-center" />
        <h1 id={headingId} ref={heading} tabIndex={-1} className="titre text-titre-m">
          {textes.heading}
        </h1>
        <NotificationsPanel
          labelledBy={headingId}
          state={state}
          ios={device.ios}
          pending={pending?.gesture}
          testSent={testSent}
          onGesture={start}
          mainButton={mainButton}
        />
        {error !== undefined && (
          <p role="alert" className="text-erreur">
            {error}
          </p>
        )}
        <WorldSwitches settings={settings.items} pending={setSetting.isPending ? setSetting.variables.world : undefined} onToggle={toggle} />
        <output className="sr-seul">{announced}</output>
      </div>
    </Screen>
  )
}
