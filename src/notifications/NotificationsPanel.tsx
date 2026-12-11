import { useId, type Ref } from 'react'
import type { PushWorld } from '../api/ressources/push'
import type { NotificationState } from '../push/state'
import { notifications as textes } from '../textes/notifications'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { Coche } from '../ui/icones'

export type NotificationGesture = 'enable' | 'test' | 'disable'

const SENTENCES: Record<Exclude<NotificationState, 'denied'>, string> = {
  'install-first': textes.installFirst,
  unsupported: textes.unsupported,
  unavailable: textes.unavailable,
  ask: textes.ask,
  'active-here': textes.activeHere,
  repair: textes.repair,
}

const MAIN_GESTURES: Partial<Record<NotificationState, { gesture: NotificationGesture; label: string }>> = {
  ask: { gesture: 'enable', label: textes.enable },
  repair: { gesture: 'enable', label: textes.reenable },
  'active-here': { gesture: 'test', label: textes.test },
}

// Un monde que l'API ajouterait sans libellé ici ne compile pas
const WORLD_LABELS: Record<PushWorld, string> = textes.worldLabels

export interface NotificationsPanelProps {
  /** L'id du titre de l'écran, qui fait du bloc une région nommée ; le banc, sans titre d'écran, n'en passe pas. */
  labelledBy?: string
  state: NotificationState
  ios: boolean
  /** Le geste en cours : son bouton tourne, les autres attendent. */
  pending?: NotificationGesture
  testSent: boolean
  onGesture: (gesture: NotificationGesture) => void
  /** Le bouton du geste principal : le focus y revient quand le bouton qui l'avait disparaît. */
  mainButton?: Ref<HTMLButtonElement>
}

/**
 * Ce que l'on voit des notifications de cet appareil, dans un état donné. Le bouton du geste principal reste le même élément d'un
 * état à l'autre : après « Activer », le focus reste dessus et il devient « Envoyer une notification d'essai ».
 */
export function NotificationsPanel({ labelledBy, state, ios, pending, testSent, onGesture, mainButton }: NotificationsPanelProps) {
  const main = MAIN_GESTURES[state]
  const hold = (gesture: NotificationGesture) => ({ busy: pending === gesture, pause: pending !== undefined && pending !== gesture })
  return (
    <Block as="section" aria-labelledby={labelledBy} className="flex flex-col gap-4 px-6 py-5">
      <p>{state === 'denied' ? (ios ? textes.deniedIos : textes.denied) : SENTENCES[state]}</p>
      {state === 'install-first' && (
        <ol className="flex list-decimal flex-col gap-1 pl-6">
          {textes.installSteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      {main && (
        <Button ref={mainButton} {...hold(main.gesture)} onClick={() => onGesture(main.gesture)}>
          {main.label}
        </Button>
      )}
      {state === 'active-here' && testSent && <p className="text-gris">{textes.testNothing}</p>}
      {state === 'active-here' && (
        <Button variant="blanc" {...hold('disable')} onClick={() => onGesture('disable')}>
          {textes.disable}
        </Button>
      )}
    </Block>
  )
}

export interface WorldSetting {
  world: PushWorld
  enabled: boolean
}

export interface WorldSwitchesProps {
  settings: readonly WorldSetting[]
  /** Le monde dont le réglage part. */
  pending?: PushWorld
  onToggle: (setting: WorldSetting) => void
}

/** Un interrupteur par monde réglable ; l'écran définitif de ces réglages appartient au monde « Foyer et réglages ». */
export function WorldSwitches({ settings, pending, onToggle }: WorldSwitchesProps) {
  const headingId = useId()
  return (
    <Block as="section" aria-labelledby={headingId} className="flex flex-col gap-4 px-6 py-5">
      <h2 id={headingId} className="titre text-titre-s">
        {textes.worldsHeading}
      </h2>
      {settings.length === 0 ? (
        <p>{textes.nothingToSet}</p>
      ) : (
        <ul className="flex flex-wrap gap-3">
          {settings.map((setting) => (
            <li key={setting.world}>
              {/* La coche dit l'état autant que la couleur (WCAG 1.4.1) */}
              <Button
                role="switch"
                aria-checked={setting.enabled}
                size="petit"
                variant={setting.enabled ? 'principal' : 'blanc'}
                busy={pending === setting.world}
                pause={pending !== undefined && pending !== setting.world}
                onClick={() => onToggle(setting)}
              >
                {setting.enabled && <Coche />}
                {WORLD_LABELS[setting.world]}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Block>
  )
}
