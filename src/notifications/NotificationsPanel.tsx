import type { ReactNode, Ref } from 'react'
import type { NotificationState } from '../push/state'
import { notifications as textes } from '../textes/notifications'
import { Block } from '../ui/Block'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Switch } from '../ui/Switch'

export type NotificationGesture = 'enable' | 'test' | 'disable'

const emphasised = ({ strong, rest }: { strong: string; rest: string }) => (
  <>
    <strong>{strong}</strong>
    {rest}
  </>
)

const SENTENCES: Record<Exclude<NotificationState, 'active-here' | 'denied'>, ReactNode> = {
  'install-first': textes.installFirst,
  unsupported: textes.unsupported,
  unavailable: textes.unavailable,
  ask: emphasised(textes.ask),
  repair: textes.repair,
}

export const refusal = (ios: boolean) => (ios ? textes.deniedIos : textes.denied)

const MAIN_GESTURES: Partial<Record<NotificationState, { gesture: NotificationGesture; label: string }>> = {
  ask: { gesture: 'enable', label: textes.enable },
  repair: { gesture: 'enable', label: textes.reenable },
  'active-here': { gesture: 'test', label: textes.test },
}

/** Les états où l'appareil ne peut rien sans la personne : « Comment faire » lui dit quoi faire ailleurs. */
export const NEEDS_HOW_TO: ReadonlySet<NotificationState> = new Set(['denied', 'install-first'])

export interface NotificationsPanelProps {
  /** L'id du titre de l'écran, qui fait du bloc une région nommée ; le banc, sans titre d'écran, n'en passe pas. */
  labelledBy?: string
  state: NotificationState
  /** Sur iPhone, le refus est gardé par le téléphone ; ailleurs, par le navigateur. */
  ios: boolean
  /** Le geste en cours : son bouton tourne, les autres attendent. */
  pending?: NotificationGesture
  /** Plus aucun appareil de la personne ne reçoit, alors qu'elle avait accepté : ses rappels ne partent plus nulle part. */
  noDeviceLeft: boolean
  /** Un essai vient de partir : Popote demande s'il est arrivé. */
  askReceived: boolean
  onGesture: (gesture: NotificationGesture) => void
  onHowTo: () => void
  onReceived: (received: boolean) => void
  /** Le bouton du geste principal : le focus y revient quand le bouton qui l'avait disparaît. */
  mainButton?: Ref<HTMLButtonElement>
  /** « Comment faire » : le focus y va quand un refus fait disparaître « Activer ». */
  howToButton?: Ref<HTMLButtonElement>
}

/**
 * La carte de cet appareil (spec § 6). Le bouton du geste principal reste le même élément d'un état à l'autre : après « Activer », le
 * focus reste dessus et il devient « Envoyer un essai ».
 */
export function NotificationsPanel({
  labelledBy,
  state,
  ios,
  pending,
  noDeviceLeft,
  askReceived,
  onGesture,
  onHowTo,
  onReceived,
  mainButton,
  howToButton,
}: NotificationsPanelProps) {
  const main = MAIN_GESTURES[state]
  const hold = (gesture: NotificationGesture) => ({ busy: pending === gesture, pause: pending !== undefined && pending !== gesture })
  return (
    <Block as="section" aria-labelledby={labelledBy} className="flex flex-col gap-3 px-4 py-3">
      {state === 'active-here' ? (
        // Couper ici désabonne le navigateur : rien ne se reprend en route, d'où une attente sans « Annuler »
        <Switch label={textes.activeHere} checked pending={pending === 'disable'} onToggle={() => onGesture('disable')} />
      ) : (
        <p>{state === 'denied' ? refusal(ios) : SENTENCES[state]}</p>
      )}
      {noDeviceLeft && <p>{emphasised(textes.noDeviceLeft)}</p>}
      {main && (
        <Button ref={mainButton} variant={state === 'active-here' ? 'jaune' : 'principal'} {...hold(main.gesture)} onClick={() => onGesture(main.gesture)}>
          {main.label}
        </Button>
      )}
      {NEEDS_HOW_TO.has(state) && (
        <Button ref={howToButton} variant="blanc" onClick={onHowTo}>
          {textes.howTo}
        </Button>
      )}
      {state === 'active-here' && askReceived && (
        <div className="flex flex-wrap items-center gap-2">
          <Bubble className="mr-auto">{textes.received}</Bubble>
          <Button size="petit" onClick={() => onReceived(true)}>
            {textes.receivedYes}
          </Button>
          <Button size="petit" variant="blanc" onClick={() => onReceived(false)}>
            {textes.receivedNo}
          </Button>
        </div>
      )}
    </Block>
  )
}
