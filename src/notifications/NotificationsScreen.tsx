import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle } from '../api/idempotence'
import {
  pushConfigOptions,
  pushSubscriptionsOptions,
  usePushConfig,
  usePushSettings,
  usePushSubscriptions,
  useRegisterSubscription,
  useRemoveSubscription,
  useSendTestNotification,
} from '../api/ressources/push'
import { phraseDErreur } from '../etats/phrase-erreur'
import { useAnnonce } from '../etats/useAnnonce'
import { readPermission, readPlatform, usePermission } from '../push/platform'
import { notificationState, type NotificationState } from '../push/state'
import { activate, browserSubscriptionOptions, PermissionDenied, unsubscribeThisDevice } from '../push/subscription'
import { notifications as textes } from '../textes/notifications'
import { Bubble } from '../ui/Bubble'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { SUBJECT_SCREEN } from '../settings/SettingsSubject'
import { Deliveries } from './Deliveries'
import { HowToSheet, type HowToTopic } from './HowToSheet'
import { NotificationsPanel, refusal, type NotificationGesture } from './NotificationsPanel'
import { QuietHours, Subjects } from './Subjects'

// Les refus de l'API qui ont une phrase à eux ; les autres prennent celle de leur classe d'erreur
const API_SENTENCES = new Map<string, string>([
  ['trop_d_abonnements_push', textes.tooManyDevices],
  ['quota_notifications_essai', textes.testLimit],
  ['push_indisponible', textes.unavailable],
])

/**
 * Les notifications (spec § 6) : cet appareil (les activer, les essayer, les couper), les sujets, la plage de silence et les derniers
 * envois. Pendant un geste, la carte garde l'état d'avant (le bouton tourne) et ne montre le nouveau qu'une fois tout relu, sans passer
 * par un état intermédiaire.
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
  // Une clé par intention : rejouée telle quelle après un échec (le serveur n'en garde rien), neuve après un succès
  const [enableKey, setEnableKey] = useState(nouvelleCle)
  const [testKey, setTestKey] = useState(nouvelleCle)
  const [pending, setPending] = useState<{ gesture: NotificationGesture; state: NotificationState }>()
  const [askReceived, setAskReceived] = useState(false)
  const [howTo, setHowTo] = useState<{ open: boolean; topic: HowToTopic }>({ open: false, topic: 'denied' })
  const [error, setError] = useState<string>()
  const [announcement, setAnnouncement] = useState('')
  const announced = useAnnonce(announcement)
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const mainButton = useRef<HTMLButtonElement>(null)
  const howToButton = useRef<HTMLButtonElement>(null)
  const gestureEnded = useRef(false)

  const thisDevice = devices.items.find((subscription) => subscription.current)
  const state =
    pending?.state ?? notificationState({ platform: device, permission, config, browserSubscription, serverSubscriptions: devices.items })
  // Une permission accordée dit qu'elle avait accepté : sans appareil qui reçoit, ses rappels ne partent plus nulle part, ni par mail
  const noDeviceLeft = permission === 'granted' && devices.items.length === 0 && (state === 'ask' || state === 'repair')

  // Le bouton qui avait le focus peut disparaître avec l'état d'avant (« Désactiver », « Activer » après un refus)
  useEffect(() => {
    if (pending !== undefined || !gestureEnded.current) return
    gestureEnded.current = false
    ;(mainButton.current ?? howToButton.current ?? heading.current)?.focus()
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
      setAskReceived(true)
      setAnnouncement(textes.testSent)
    },
    // Le navigateur d'abord : un abonnement laissé derrière un retrait réussi serait réenregistré par la réconciliation à l'ouverture
    disable: async () => {
      await unsubscribeThisDevice()
      if (thisDevice !== undefined) await remove.mutateAsync(thisDevice.id)
      await refreshBrowserSubscription()
      setAskReceived(false)
      setAnnouncement(textes.disabled)
    },
  }

  function start(gesture: NotificationGesture) {
    if (pending !== undefined) return
    setError(undefined)
    setAnnouncement('')
    setAskReceived(false)
    setPending({ gesture, state })
    void gestures[gesture]()
      .catch(fail)
      .finally(() => {
        gestureEnded.current = true
        setPending(undefined)
      })
  }

  function received(yes: boolean) {
    setAskReceived(false)
    if (yes) mainButton.current?.focus()
    else setHowTo({ open: true, topic: 'focus' })
  }

  async function fail(cause: unknown) {
    if (cause instanceof PermissionDenied) {
      // Laissée sans réponse, la demande n'est pas un refus : il n'y a rien à dire
      if (readPermission() === 'denied') setAnnouncement(refusal(device.ios))
      return
    }
    const code = cause instanceof ErreurApi ? cause.code : undefined
    // L'appareil a été retiré côté serveur depuis l'ouverture (refusé par le service de notifications) : relu avant la fin du geste,
    // il passe à « À réactiver » sans montrer l'état d'avant
    if (code === 'abonnement_push_introuvable') {
      await queryClient.invalidateQueries({ queryKey: pushSubscriptionsOptions.queryKey })
      setAnnouncement(textes.repair)
      return
    }
    // La configuration a changé sous l'écran : relue, elle le fait passer à « pas encore disponibles »
    if (code === 'push_indisponible') void queryClient.invalidateQueries({ queryKey: pushConfigOptions.queryKey })
    setError((code !== undefined && API_SENTENCES.get(code)) || phraseDErreur(cause).phrase)
  }

  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 id={headingId} ref={heading} tabIndex={-1} className="titre text-titre-m">
        {textes.heading}
      </h1>
      <div className="flex items-center gap-2">
        <Pot etat="repos" className="size-21 shrink-0" />
        <Bubble className="min-w-0 flex-auto">
          <strong>{textes.noMoney.strong}</strong>
          {textes.noMoney.rest}
        </Bubble>
      </div>
      <NotificationsPanel
        labelledBy={headingId}
        state={state}
        ios={device.ios}
        pending={pending?.gesture}
        noDeviceLeft={noDeviceLeft}
        askReceived={askReceived}
        onGesture={start}
        onHowTo={() => setHowTo({ open: true, topic: state === 'install-first' ? 'install' : 'denied' })}
        onReceived={received}
        mainButton={mainButton}
        howToButton={howToButton}
      />
      {error !== undefined && (
        <p role="alert" className="text-erreur">
          {error}
        </p>
      )}
      <Subjects settings={settings.items} />
      <QuietHours />
      {state === 'active-here' && thisDevice !== undefined && <Deliveries subscriptionId={thisDevice.id} />}
      <output className="sr-seul">{announced}</output>
      <HowToSheet
        open={howTo.open}
        topic={howTo.topic}
        ios={device.ios}
        onClose={() => setHowTo((current) => ({ ...current, open: false }))}
        // « Non, rien » a disparu avec la bulle : le focus revient à l'essai plutôt qu'au début de la page
        afterClose={() => {
          if (howTo.topic === 'focus') mainButton.current?.focus()
        }}
      />
    </Screen>
  )
}
